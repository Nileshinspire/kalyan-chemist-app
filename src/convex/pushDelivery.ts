"use node";

/**
 * Web Push delivery worker.
 *
 * Sends real push messages through the browser's push service using VAPID +
 * aes128gcm payload encryption (web-push). Credentials are read from the Convex
 * environment only; the public key is exposed to the browser, the private key
 * never leaves the server.
 *
 * Delivery is recorded per device: "sent" means the push service accepted the
 * message, not that the device displayed it. Expired subscriptions (404/410)
 * are deleted immediately so they are never retried.
 */
import { sendNotification, setVapidDetails } from "web-push";
import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { MAX_DELIVERY_ATTEMPTS } from "./messageCenterCore";

const DEFAULT_SUBJECT = "mailto:support@kalyanchemist.com";
const MAX_PREVIEW_CHARS = 180;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type PushSubscriptionRow = {
  _id: any;
  endpoint: string;
  p256dh: string;
  auth: string;
};

type SendResult = {
  ok: boolean;
  statusCode?: number;
  /** 404/410: the device subscription no longer exists. */
  gone?: boolean;
  retryable?: boolean;
  error?: string;
};

function configurePush(): { publicKey: string } | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const subject = process.env.VAPID_SUBJECT?.trim() || DEFAULT_SUBJECT;
  setVapidDetails(subject, publicKey, privateKey);
  return { publicKey };
}

/** Sanitised provider error — never stores endpoints or keys. */
function sanitizeError(value: unknown): string {
  const text =
    typeof value === "string"
      ? value
      : value && typeof value === "object" && "message" in value
        ? String((value as any).message)
        : "Push delivery failed.";
  return text
    .replace(/https?:\/\/\S+/g, "[endpoint]")
    .slice(0, 280);
}

/**
 * Lock-screen copy: one line, capped. Detail (images, full message, medical
 * context) stays in the in-app notification centre.
 */
export function clipPreview(value: string): string {
  const clean = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= MAX_PREVIEW_CHARS) return clean;
  return `${clean.slice(0, MAX_PREVIEW_CHARS - 1).trimEnd()}…`;
}

function buildPayload(input: {
  title: string;
  body: string;
  url: string;
  tag?: string | null;
  image?: string | null;
  pushId?: string | null;
  type?: string | null;
}) {
  return JSON.stringify({
    title: clipPreview(input.title) || "Kalyan Chemist",
    body: clipPreview(input.body),
    // The service worker turns this route into an absolute HashRouter URL on
    // whatever origin received the notification (preview or production).
    url: input.url.startsWith("/") ? input.url : "/account/notifications",
    tag: input.tag || input.pushId || undefined,
    image: input.image || undefined,
    // Installed-app icon so Android shows the brand mark in the tray.
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    pushId: input.pushId || undefined,
    // "pill_reminder" makes the service worker add Taken/Snooze/Stop actions.
    type: input.type || undefined,
  });
}

async function sendOne(
  subscription: PushSubscriptionRow,
  payload: string,
  urgency: "high" | "normal"
): Promise<SendResult> {
  try {
    const response = await sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      },
      payload,
      { TTL: 12 * 60 * 60, urgency }
    );
    return { ok: true, statusCode: response?.statusCode ?? 201 };
  } catch (error: any) {
    const statusCode = Number(error?.statusCode ?? 0) || undefined;
    return {
      ok: false,
      statusCode,
      gone: statusCode === 404 || statusCode === 410,
      retryable: statusCode === 429 || (statusCode ?? 0) >= 500,
      error: sanitizeError(error),
    };
  }
}

// ══════════════════════════════════════════════════════════════════
//  TRANSACTIONAL EVENTS (order status, account events)
// ══════════════════════════════════════════════════════════════════

export const sendEventPush = internalAction({
  args: { pushEventId: v.id("push_events") },
  handler: async (ctx, args) => {
    const target: any = await ctx.runQuery(
      internal.pushSubscriptions.getEventPushTarget,
      { pushEventId: args.pushEventId }
    );
    // Not found, or already handled by a concurrent worker.
    if (!target) return { sent: 0, failed: 0, skipped: 0 };

    const config = configurePush();
    if (!config) {
      const missing =
        "Push is not configured. Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in the Convex environment.";
      await ctx.runMutation(internal.pushSubscriptions.recordPushAttempt, {
        pushEventId: args.pushEventId,
        userId: target.userId,
        status: "skipped",
        error: missing,
      });
      await ctx.runMutation(internal.pushSubscriptions.completeEventPush, {
        pushEventId: args.pushEventId,
        sentCount: 0,
        failedCount: 0,
        skippedCount: target.subscriptions.length,
        error: missing,
      });
      return {
        sent: 0,
        failed: 0,
        skipped: target.subscriptions.length,
        error: missing,
        configured: false as const,
      };
    }

    // No device means the customer will never see this outside the app. That is
    // a delivery failure with a concrete reason, so it is recorded as one
    // instead of looking like a delivered notification.
    if ((target.subscriptions as PushSubscriptionRow[]).length === 0) {
      const reason =
        "No push-enabled device is registered for this customer (notifications are off or permission was not granted).";
      await ctx.runMutation(internal.pushSubscriptions.recordPushAttempt, {
        pushEventId: args.pushEventId,
        userId: target.userId,
        status: "skipped",
        error: reason,
      });
      await ctx.runMutation(internal.pushSubscriptions.completeEventPush, {
        pushEventId: args.pushEventId,
        sentCount: 0,
        failedCount: 0,
        skippedCount: 0,
        error: reason,
      });
      return { sent: 0, failed: 0, skipped: 0, error: reason };
    }

    const urgency: "high" | "normal" =
      target.kind === "order" ||
      target.kind === "pill_reminder" ||
      target.kind === "restock"
        ? "high"
        : "normal";
    const payload = buildPayload({
      title: target.title,
      body: target.body,
      url: target.url,
      tag: target.tag,
      pushId: String(target.pushEventId),
      type: target.pushType,
    });

    let sent = 0;
    let failed = 0;
    let skipped = 0;
    let lastError: string | undefined;

    try {
      for (const subscription of target.subscriptions as PushSubscriptionRow[]) {
        const result = await sendOne(subscription, payload, urgency);
        if (result.ok) sent += 1;
        else failed += 1;
        if (!result.ok && result.gone) skipped += 1;
        if (!result.ok && result.error) lastError = result.error;

        await ctx.runMutation(internal.pushSubscriptions.recordPushAttempt, {
          pushEventId: args.pushEventId,
          userId: target.userId,
          subscriptionId: subscription._id,
          status: result.ok ? "sent" : "failed",
          statusCode: result.statusCode,
          error: result.error,
          removeSubscription: result.gone === true,
        });
        // Gentle pacing; push services rate limit per application server.
        await sleep(60);
      }
    } catch (error: any) {
      // An unexpected worker error must still close the event with its reason,
      // otherwise it stays "queued" and nobody can see why it never arrived.
      lastError = sanitizeError(error);
      await ctx.runMutation(internal.pushSubscriptions.completeEventPush, {
        pushEventId: args.pushEventId,
        sentCount: sent,
        failedCount: Math.max(1, failed),
        skippedCount: skipped,
        error: lastError,
      });
      return { sent, failed: Math.max(1, failed), skipped, error: lastError };
    }

    await ctx.runMutation(internal.pushSubscriptions.completeEventPush, {
      pushEventId: args.pushEventId,
      sentCount: sent,
      failedCount: Math.max(0, failed - skipped),
      skippedCount: skipped,
      error: sent > 0 ? undefined : (lastError ?? "The push service rejected the message."),
    });
    return { sent, failed, skipped, urgency };
  },
});

// ══════════════════════════════════════════════════════════════════
//  CAMPAIGN PUSH BATCHES
// ══════════════════════════════════════════════════════════════════

/**
 * Sends one batch of campaign push deliveries. Each delivery row is claimed
 * atomically first, so overlapping workers or scheduler retries cannot send the
 * same message twice.
 */
export const sendPushBatch = internalAction({
  args: {
    campaignId: v.id("message_campaigns"),
    deliveryIds: v.array(v.id("campaign_deliveries")),
  },
  handler: async (ctx, args) => {
    const config = configurePush();
    const targets: any[] = await ctx.runQuery(
      internal.pushSubscriptions.campaignPushTargets,
      { deliveryIds: args.deliveryIds }
    );

    let attempted = 0;

    for (const target of targets) {
      const claim: any = await ctx.runMutation(
        internal.messageDispatch.beginDelivery,
        { deliveryId: target.deliveryId }
      );
      if (!claim.claimed) continue;
      attempted += 1;

      if (!config) {
        await ctx.runMutation(internal.messageDispatch.markDelivery, {
          deliveryId: target.deliveryId,
          status: "failed",
          error:
            "Push is not configured (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY missing).",
        });
        continue;
      }

      const subscriptions = target.subscriptions as PushSubscriptionRow[];
      if (subscriptions.length === 0) {
        await ctx.runMutation(internal.messageDispatch.markDelivery, {
          deliveryId: target.deliveryId,
          status: "skipped",
          error: "No push-enabled device for this customer.",
        });
        continue;
      }

      const payload = buildPayload({
        title: target.title,
        body: target.body,
        url: "/account/notifications",
        tag: `campaign:${target.campaignId}`,
        image: target.imageUrl,
      });

      let sent = 0;
      let failed = 0;
      let goneCount = 0;
      let retryable = true;
      let lastError = "Push delivery failed.";

      for (const subscription of subscriptions) {
        const result = await sendOne(subscription, payload, "normal");
        if (result.ok) sent += 1;
        else {
          failed += 1;
          if (result.gone) goneCount += 1;
          if (!result.retryable) retryable = false;
          lastError = result.error ?? lastError;
        }
        await ctx.runMutation(internal.pushSubscriptions.recordPushAttempt, {
          campaignId: target.campaignId,
          campaignDeliveryId: target.deliveryId,
          userId: target.userId,
          subscriptionId: subscription._id,
          status: result.ok ? "sent" : "failed",
          statusCode: result.statusCode,
          error: result.error,
          removeSubscription: result.gone === true,
        });
        await sleep(60);
      }

      if (sent > 0) {
        // At least one device accepted the message. Per-device failures are
        // kept in push_delivery_log rather than failing the whole recipient.
        await ctx.runMutation(internal.messageDispatch.markDelivery, {
          deliveryId: target.deliveryId,
          status: "sent",
          providerStatus: "accepted",
          error:
            failed > 0
              ? `${failed} of ${subscriptions.length} devices failed: ${lastError}`
              : undefined,
        });
      } else if (goneCount === subscriptions.length) {
        await ctx.runMutation(internal.messageDispatch.markDelivery, {
          deliveryId: target.deliveryId,
          status: "skipped",
          error: "Every device subscription had expired and was removed.",
        });
      } else if (retryable && claim.attempt < MAX_DELIVERY_ATTEMPTS) {
        const waitMs = Math.min(60_000 * 2 ** (claim.attempt - 1), 5 * 60_000);
        await ctx.runMutation(internal.messageDispatch.markDelivery, {
          deliveryId: target.deliveryId,
          status: "queued",
          error: `${lastError} Retrying in ${Math.round(waitMs / 60_000)} min.`,
        });
        await ctx.scheduler.runAfter(waitMs, internal.pushDelivery.sendPushBatch, {
          campaignId: args.campaignId,
          deliveryIds: [target.deliveryId],
        });
      } else {
        await ctx.runMutation(internal.messageDispatch.markDelivery, {
          deliveryId: target.deliveryId,
          status: "failed",
          error: lastError,
        });
      }

      await sleep(120);
    }

    await ctx.runMutation(internal.messageDispatch.finalizeCampaign, {
      campaignId: args.campaignId,
    });
    return { attempted, total: targets.length };
  },
});

/**
 * Admin "send test push" — reaches only the signed-in admin's own devices, so a
 * test can never fan out to customers.
 */
export const sendTestPush = action({
  args: { title: v.string(), body: v.string() },
  handler: async (ctx, args) => {
    const identity: any = await ctx.runQuery(
      internal.messageCenter.adminIdentity,
      {}
    );
    if (!identity?.userId) throw new Error("Unauthorized: admin only");

    const title = args.title.trim() || "Kalyan Chemist test";
    const body = args.body.trim() || "Push notifications are working on this device.";

    const queued: any = await ctx.runMutation(
      internal.pushSubscriptions.enqueueEventPush,
      {
        userId: identity.userId,
        kind: "system",
        dedupeKey: `test:${Date.now()}:${Math.random().toString(36).slice(2)}`,
        title: `Test: ${title}`.slice(0, 120),
        body,
        url: "/account/notifications",
        tag: `test:${Date.now()}`,
      }
    );
    if (!queued.queued) {
      if (queued.deduplicated) throw new Error("Duplicate test ignored.");
      throw new Error(
        "No push-enabled device is registered for your admin account. Open the customer Notifications page on this device and enable push first."
      );
    }
    const result: any = await ctx.runAction(
      internal.pushDelivery.sendEventPush,
      { pushEventId: queued.pushEventId }
    );
    if (!result.sent) {
      throw new Error(
        result.error ??
          "The push service did not accept the test notification. Check the VAPID keys and the device subscription."
      );
    }
    return { success: true, devices: result.sent };
  },
});
