/**
 * Web Push subscriptions — the device registry behind real push delivery.
 *
 * A row is a browser/device that granted the Notification permission and
 * created a PushManager subscription. The endpoint and its two encryption keys
 * are the only things needed to reach that device; they are stored server-side
 * and never exposed to the admin UI or other customers.
 *
 * All sending lives in `pushDelivery.ts` (a Node action). These functions are
 * the query/mutation side so they stay on the default Convex runtime.
 */
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { isValidEmail } from "./messageCenterCore";

const MAX_DEVICES_PER_CUSTOMER = 10;
const MAX_ENDPOINT_LENGTH = 1200;

/** Push endpoints are always https URLs issued by the browser's push service. */
export function isValidPushEndpoint(endpoint: string | null | undefined): boolean {
  if (!endpoint || typeof endpoint !== "string") return false;
  if (endpoint.length < 20 || endpoint.length > MAX_ENDPOINT_LENGTH) return false;
  try {
    return new URL(endpoint).protocol === "https:";
  } catch {
    return false;
  }
}

function isValidKey(value: string | null | undefined): boolean {
  return typeof value === "string" && value.length >= 16 && value.length <= 200;
}

/** Short, non-identifying device label for the customer's own device list. */
export function describeDevice(userAgent: string | null | undefined): string {
  const ua = String(userAgent ?? "");
  const isAndroid = /Android/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const browser = /Edg\//i.test(ua)
    ? "Edge"
    : /OPR\//i.test(ua)
      ? "Opera"
      : /Firefox\//i.test(ua)
        ? "Firefox"
        : /Chrome\//i.test(ua)
          ? "Chrome"
          : /Safari\//i.test(ua)
            ? "Safari"
            : "Browser";
  if (isIOS) return `${browser} on iPhone/iPad`;
  if (isAndroid) return `${browser} on Android`;
  if (/Windows/i.test(ua)) return `${browser} on Windows`;
  if (/Macintosh|Mac OS X/i.test(ua)) return `${browser} on Mac`;
  if (/Linux/i.test(ua)) return `${browser} on Linux`;
  return browser;
}

/**
 * Public half of the VAPID pair, plus whether push can work at all. The private
 * key never leaves the backend environment.
 */
export const getConfig = query({
  args: {},
  handler: async () => {
    const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || null;
    return {
      available: Boolean(publicKey),
      publicKey,
      note: publicKey
        ? "Push is configured on the server."
        : "Push is not configured yet: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be set in the Convex environment.",
    };
  },
});

/** The signed-in customer's own registered devices. */
export const myDevices = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return [];
    const rows = await ctx.db
      .query("push_subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return rows.map((row: any) => ({
      _id: row._id,
      deviceLabel: row.deviceLabel ?? "Browser",
      createdAt: row.createdAt,
      lastSuccessAt: row.lastSuccessAt ?? null,
    }));
  },
});

/**
 * Register (or refresh) this browser's subscription for the signed-in customer.
 * Idempotent: the endpoint is unique, so re-opening the app repairs a stale row
 * instead of creating another device.
 */
export const subscribe = mutation({
  args: {
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    userAgent: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) {
      throw new Error("Sign in to enable push notifications on this device.");
    }
    if (!isValidPushEndpoint(args.endpoint)) {
      throw new Error("This browser returned an invalid push subscription.");
    }
    if (!isValidKey(args.p256dh) || !isValidKey(args.auth)) {
      throw new Error("This browser returned an incomplete push subscription.");
    }

    const now = Date.now();
    const deviceLabel = describeDevice(args.userAgent);
    const existing = await ctx.db
      .query("push_subscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .first();

    if (existing) {
      // The same browser profile can sign into another account; the endpoint
      // then belongs to the account that is signed in now.
      await ctx.db.patch(existing._id, {
        userId,
        p256dh: args.p256dh,
        auth: args.auth,
        userAgent: args.userAgent?.slice(0, 400),
        deviceLabel,
        updatedAt: now,
        lastError: undefined,
        failureCount: 0,
      });
      return { success: true, deviceLabel, deviceId: existing._id };
    }

    const owned = await ctx.db
      .query("push_subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    if (owned.length >= MAX_DEVICES_PER_CUSTOMER) {
      // Drop the oldest device so a new phone still works; the customer can
      // always re-enable the old one (it is only a push endpoint).
      const oldest = owned.sort((a: any, b: any) => a.createdAt - b.createdAt)[0];
      if (oldest) await ctx.db.delete(oldest._id);
    }

    const deviceId = await ctx.db.insert("push_subscriptions", {
      userId,
      endpoint: args.endpoint,
      p256dh: args.p256dh,
      auth: args.auth,
      userAgent: args.userAgent?.slice(0, 400),
      deviceLabel,
      createdAt: now,
      updatedAt: now,
      failureCount: 0,
    });
    return { success: true, deviceLabel, deviceId };
  },
});

/** Remove this device (or every device) for the signed-in customer. */
export const unsubscribe = mutation({
  args: { endpoint: v.optional(v.string()), all: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Sign in to change push notifications.");

    const rows = await ctx.db
      .query("push_subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const targets = args.all
      ? rows
      : rows.filter((row: any) => row.endpoint === args.endpoint);
    for (const row of targets) await ctx.db.delete(row._id);
    return { success: true, removed: targets.length };
  },
});

/** Records a notification click so the campaign analytics can report clicks. */
export const recordClick = mutation({
  args: { pushId: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return { success: false };
    const id = ctx.db.normalizeId("push_events", args.pushId);
    if (!id) return { success: false };
    const event = await ctx.db.get(id);
    if (!event || event.userId !== userId) return { success: false };
    if (!event.clickedAt) {
      await ctx.db.patch(id, { clickedAt: Date.now(), updatedAt: Date.now() });
    }
    return { success: true };
  },
});

/** Admin-only aggregate used by the Message Center readiness cards. */
export const adminStats = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return { authorized: false, devices: 0, customers: 0 };
    const admin = await ctx.db.get(userId);
    if (!admin || admin.role !== "admin") {
      return { authorized: false, devices: 0, customers: 0 };
    }
    const rows = await ctx.db.query("push_subscriptions").collect();
    const customers = new Set(rows.map((row: any) => String(row.userId)));
    return {
      authorized: true,
      devices: rows.length,
      customers: customers.size,
      configured: Boolean(
        process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
      ),
    };
  },
});

/**
 * Called by the service worker when the browser rotates a subscription. Only an
 * endpoint the backend already knows can be replaced, which stops the public
 * HTTP route from being used to register arbitrary devices.
 */
export const replaceEndpoint = internalMutation({
  args: {
    oldEndpoint: v.optional(v.string()),
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
  },
  handler: async (ctx, args) => {
    if (!isValidPushEndpoint(args.endpoint)) return { updated: false };
    if (!isValidKey(args.p256dh) || !isValidKey(args.auth)) return { updated: false };
    if (!args.oldEndpoint) return { updated: false };
    const existing = await ctx.db
      .query("push_subscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.oldEndpoint as string))
      .first();
    if (!existing) return { updated: false };
    const duplicate = await ctx.db
      .query("push_subscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .first();
    if (duplicate && duplicate._id !== existing._id) {
      await ctx.db.delete(duplicate._id);
    }
    await ctx.db.patch(existing._id, {
      endpoint: args.endpoint,
      p256dh: args.p256dh,
      auth: args.auth,
      updatedAt: Date.now(),
      lastError: undefined,
      failureCount: 0,
    });
    return { updated: true };
  },
});

// ══════════════════════════════════════════════════════════════════
//  DISPATCH SUPPORT
// ══════════════════════════════════════════════════════════════════

/**
 * Queue a transactional push (order status, account event) for one customer.
 * `dedupeKey` makes repeated calls for the same event a no-op, so a retried
 * mutation or a re-sent status cannot notify twice.
 */
export const enqueueEventPush = internalMutation({
  args: {
    userId: v.id("users"),
    kind: v.union(
      v.literal("order"),
      v.literal("campaign"),
      v.literal("system"),
      v.literal("pill_reminder"),
      v.literal("restock"),
    ),
    dedupeKey: v.string(),
    title: v.string(),
    body: v.string(),
    url: v.string(),
    tag: v.optional(v.string()),
    orderId: v.optional(v.id("orders")),
    campaignId: v.optional(v.id("message_campaigns")),
    /** Service-worker hint, e.g. "pill_reminder" for reminder action buttons. */
    pushType: v.optional(v.string()),
    /** Restock request whose own pushStatus should follow this event. */
    availabilityNotificationId: v.optional(v.id("availability_notifications")),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("push_events")
      .withIndex("by_dedupe", (q) => q.eq("dedupeKey", args.dedupeKey))
      .first();
    if (existing) {
      return { queued: false, deduplicated: true, pushEventId: existing._id };
    }

    const devices = await ctx.db
      .query("push_subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(1);
    if (devices.length === 0) {
      return { queued: false, reason: "no_devices" as const };
    }

    const now = Date.now();
    const pushEventId = await ctx.db.insert("push_events", {
      userId: args.userId,
      kind: args.kind,
      dedupeKey: args.dedupeKey,
      title: args.title,
      body: args.body,
      url: args.url,
      tag: args.tag,
      orderId: args.orderId,
      campaignId: args.campaignId,
      pushType: args.pushType,
      availabilityNotificationId: args.availabilityNotificationId,
      status: "queued",
      sentCount: 0,
      failedCount: 0,
      skippedCount: 0,
      createdAt: now,
      updatedAt: now,
    });
    if (args.availabilityNotificationId) {
      const request = await ctx.db.get(args.availabilityNotificationId);
      if (request) {
        await ctx.db.patch(args.availabilityNotificationId, {
          pushStatus: "queued",
          pushEventId,
          pushRequestedAt: now,
        });
      }
    }
    await ctx.scheduler.runAfter(0, internal.pushDelivery.sendEventPush, {
      pushEventId,
    });
    return { queued: true, pushEventId };
  },
});

/** Everything the push worker needs for one queued event. */
export const getEventPushTarget = internalQuery({
  args: { pushEventId: v.id("push_events") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.pushEventId);
    if (!event) return null;
    if (event.status !== "queued") return null;
    const subscriptions = await ctx.db
      .query("push_subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", event.userId))
      .collect();
    return {
      pushEventId: event._id,
      userId: event.userId,
      title: event.title,
      body: event.body,
      url: event.url,
      tag: event.tag ?? null,
      pushType: event.pushType ?? null,
      campaignId: event.campaignId ?? null,
      subscriptions: subscriptions.map((row: any) => ({
        _id: row._id,
        endpoint: row.endpoint,
        p256dh: row.p256dh,
        auth: row.auth,
      })),
    };
  },
});

export const completeEventPush = internalMutation({
  args: {
    pushEventId: v.id("push_events"),
    sentCount: v.number(),
    failedCount: v.number(),
    skippedCount: v.number(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.pushEventId);
    if (!event) return { success: false };
    const status =
      args.sentCount > 0 ? "sent" : args.failedCount > 0 ? "failed" : "skipped";
    await ctx.db.patch(args.pushEventId, {
      status,
      sentCount: args.sentCount,
      failedCount: args.failedCount,
      skippedCount: args.skippedCount,
      error: args.error?.slice(0, 300),
      updatedAt: Date.now(),
    });

    // Restock requests follow the real provider result, so a created in-app
    // record is never mistaken for a delivered notification.
    if (event.availabilityNotificationId) {
      const request = await ctx.db.get(event.availabilityNotificationId);
      if (request) {
        const pushStatus =
          args.sentCount > 0
            ? "accepted"
            : args.failedCount > 0
              ? "failed"
              : args.skippedCount > 0
                ? "invalid_subscription"
                : "skipped";
        await ctx.db.patch(event.availabilityNotificationId, {
          pushStatus,
          pushCompletedAt: Date.now(),
          pushSentCount: args.sentCount,
          pushFailedCount: args.failedCount,
        });
      }
    }
    return { success: true };
  },
});

/** Campaign push payloads for the Node worker (one entry per delivery). */
export const campaignPushTargets = internalQuery({
  args: { deliveryIds: v.array(v.id("campaign_deliveries")) },
  handler: async (ctx, args) => {
    const out = [];
    for (const deliveryId of args.deliveryIds) {
      const delivery = await ctx.db.get(deliveryId);
      if (!delivery || delivery.channel !== "push") continue;
      const campaign = await ctx.db.get(delivery.campaignId);
      if (!campaign) continue;
      const content =
        delivery.variant === "B" && campaign.variantB
          ? campaign.variantB
          : { title: campaign.title, body: campaign.body };
      const subscriptions = await ctx.db
        .query("push_subscriptions")
        .withIndex("by_user", (q) => q.eq("userId", delivery.userId))
        .collect();
      out.push({
        deliveryId,
        campaignId: campaign._id,
        userId: delivery.userId,
        attempts: delivery.attempts,
        title: content.title,
        body: content.body,
        category: campaign.category,
        imageUrl: campaign.imageUrl ?? null,
        expiresAt: campaign.expiresAt ?? null,
        subscriptions: subscriptions.map((row: any) => ({
          _id: row._id,
          endpoint: row.endpoint,
          p256dh: row.p256dh,
          auth: row.auth,
        })),
      });
    }
    return out;
  },
});

/**
 * Per-device result. Invalid (404/410) subscriptions are deleted here so a dead
 * device cannot hold a campaign open or be retried forever.
 */
export const recordPushAttempt = internalMutation({
  args: {
    pushEventId: v.optional(v.id("push_events")),
    campaignId: v.optional(v.id("message_campaigns")),
    campaignDeliveryId: v.optional(v.id("campaign_deliveries")),
    userId: v.id("users"),
    subscriptionId: v.optional(v.id("push_subscriptions")),
    status: v.union(v.literal("sent"), v.literal("failed"), v.literal("skipped")),
    statusCode: v.optional(v.number()),
    error: v.optional(v.string()),
    removeSubscription: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.insert("push_delivery_log", {
      pushEventId: args.pushEventId,
      campaignId: args.campaignId,
      campaignDeliveryId: args.campaignDeliveryId,
      userId: args.userId,
      subscriptionId: args.subscriptionId,
      status: args.status,
      statusCode: args.statusCode,
      error: args.error?.slice(0, 300),
      createdAt: now,
    });

    if (args.subscriptionId) {
      const subscription = await ctx.db.get(args.subscriptionId);
      if (subscription) {
        if (args.removeSubscription) {
          await ctx.db.delete(args.subscriptionId);
        } else if (args.status === "sent") {
          await ctx.db.patch(args.subscriptionId, {
            lastSuccessAt: now,
            lastError: undefined,
            failureCount: 0,
            updatedAt: now,
          });
        } else if (args.status === "failed") {
          await ctx.db.patch(args.subscriptionId, {
            lastFailureAt: now,
            lastError: args.error?.slice(0, 300),
            failureCount: (subscription.failureCount ?? 0) + 1,
            updatedAt: now,
          });
        }
      }
    }
    return { success: true };
  },
});

/**
 * Real "can this customer be reached" check used by the composer preview and
 * dispatch: at least one live device subscription.
 */
export const customerDeviceCount = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("push_subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(11);
    return rows.length;
  },
});

/** Validated email shape kept alongside push so email rows are not touched. */
export const __emailGuard = isValidEmail;
