/**
 * Message Center dispatch worker.
 *
 * Reliable, batched execution:
 *  - `startCampaign` atomically claims a due scheduled campaign.
 *  - `materializeBatch` walks the audience in pages, creating one notification
 *    record and one delivery row per channel. A per-(campaign,user,channel)
 *    lookup makes retries idempotent.
 *  - Email/WhatsApp batches are node actions that claim each delivery before
 *    contacting the provider, so a retry can never send twice.
 *  - A cron acts as a safety net for scheduled campaigns and stuck batches.
 */
import { internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { recordAudit } from "./campaignAudit";
import {
  abVariantFor,
  campaignOutcome,
  channelEligibility,
  DEFAULT_QUIET_HOURS,
  formatStoreDateTime,
  isQuietHours,
  isRegisteredCustomer,
  MAX_DELIVERY_ATTEMPTS,
  nextAllowedSendTime,
  type CampaignAudienceInput,
  type QuietHoursSettings,
} from "./messageCenterCore";

const BATCH_SIZE = 40;
const NEW_CUSTOMER_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const FREQUENCY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Messaging policy (quiet hours + weekly promotional cap), singleton row. */
async function messagingSettings(ctx: any): Promise<QuietHoursSettings> {
  const row: any = await ctx.db
    .query("communication_settings")
    .withIndex("by_key", (q: any) => q.eq("key", "default"))
    .first();
  if (!row) return DEFAULT_QUIET_HOURS;
  return {
    quietHoursEnabled: row.quietHoursEnabled,
    quietStartHour: row.quietStartHour,
    quietEndHour: row.quietEndHour,
    maxPromotionalPerWeek: row.maxPromotionalPerWeek,
  };
}

/**
 * How many distinct promotional campaigns already reached this customer in the
 * last 7 days. Counts real sends only — never queued or failed attempts.
 */
async function recentPromotionalCampaigns(
  ctx: any,
  userId: any,
  excludeCampaignId: any
): Promise<number> {
  const since = Date.now() - FREQUENCY_WINDOW_MS;
  const rows = await ctx.db
    .query("campaign_deliveries")
    .withIndex("by_user_created", (q: any) =>
      q.eq("userId", userId).gt("createdAt", since)
    )
    .take(300);
  const campaigns = new Set<string>();
  for (const row of rows) {
    if (row.campaignId === excludeCampaignId) continue;
    if (!["sent", "delivered", "read"].includes(row.status)) continue;
    // Service announcements are not promotional and never consume the quota.
    if (row.category === "announcement") continue;
    campaigns.add(String(row.campaignId));
  }
  return campaigns.size;
}

function randomToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Records automatic dispatch events against the campaign's creator. */
async function auditDispatch(
  ctx: any,
  campaign: any,
  action: string,
  detail: string
) {
  await recordAudit(ctx, {
    campaignId: campaign._id,
    campaignTitle: campaign.title,
    action,
    actorId: campaign.createdBy,
    actorName: "System (automatic)",
    detail,
  });
}

function channelLabel(channel: string): string {
  switch (channel) {
    case "email":
      return "Email";
    case "whatsapp":
      return "WhatsApp";
    case "push":
      return "Push notification";
    case "popup":
      return "Login popup";
    default:
      return "Website notification";
  }
}

function missingProviderConfig(channels: any): string[] {
  const missing: string[] = [];
  if (
    channels?.email &&
    !process.env.RESEND_API_KEY &&
    !process.env.VLY_INTEGRATION_KEY
  ) {
    missing.push(
      "Email is not configured (needs RESEND_API_KEY or VLY_INTEGRATION_KEY)."
    );
  }
  if (channels?.whatsapp && !(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID)) {
    missing.push(
      "WhatsApp is not configured (missing WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID)."
    );
  }
  if (channels?.whatsapp && !process.env.WHATSAPP_CAMPAIGN_TEMPLATE_NAME) {
    missing.push(
      "WhatsApp campaign template is not configured (missing WHATSAPP_CAMPAIGN_TEMPLATE_NAME)."
    );
  }
  if (
    channels?.push &&
    !(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)
  ) {
    missing.push(
      "Push is not configured (missing VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY)."
    );
  }
  return missing;
}

async function prefsFor(ctx: any, userId: any) {
  return await ctx.db
    .query("communication_prefs")
    .withIndex("by_user", (q: any) => q.eq("userId", userId))
    .first();
}

/** Audience matching for a single batch. */
async function audienceSets(ctx: any, audience: CampaignAudienceInput) {
  const orderUserIds = new Set<string>();
  const categoryUserIds = new Set<string>();
  const creationTimes = new Map<string, number>();
  if (audience.type === "new_users" || audience.type === "existing_users") {
    const users = await ctx.db.query("users").collect();
    for (const user of users) {
      creationTimes.set(String(user._id), Number(user._creationTime ?? 0));
    }
    return { orderUserIds, categoryUserIds, creationTimes };
  }
  if (audience.type === "all" || audience.type === "selected") {
    return { orderUserIds, categoryUserIds, creationTimes };
  }
  const orders = await ctx.db.query("orders").collect();
  for (const order of orders) orderUserIds.add(String(order.userId));
  if (audience.type === "category_buyers" && audience.categoryId) {
    const products = await ctx.db.query("products").collect();
    const inCategory = new Set(
      products
        .filter((p: any) => String(p.categoryId) === String(audience.categoryId))
        .map((p: any) => String(p._id))
    );
    for (const order of orders) {
      if (order.items?.some((item: any) => inCategory.has(String(item.productId)))) {
        categoryUserIds.add(String(order.userId));
      }
    }
  }
  return { orderUserIds, categoryUserIds, creationTimes };
}

function matchesAudience(
  userId: string,
  audience: CampaignAudienceInput,
  sets: {
    orderUserIds: Set<string>;
    categoryUserIds: Set<string>;
    creationTimes: Map<string, number>;
  }
): boolean {
  switch (audience.type) {
    case "all":
      return true;
    case "with_orders":
      return sets.orderUserIds.has(userId);
    case "no_orders":
      return !sets.orderUserIds.has(userId);
    case "new_users": {
      const createdAt = sets.creationTimes.get(userId);
      return createdAt !== undefined && Date.now() - createdAt <= NEW_CUSTOMER_WINDOW_MS;
    }
    case "existing_users": {
      const createdAt = sets.creationTimes.get(userId);
      return createdAt !== undefined && Date.now() - createdAt > NEW_CUSTOMER_WINDOW_MS;
    }
    case "category_buyers":
      return sets.categoryUserIds.has(userId);
    case "selected":
      return (audience.userIds ?? []).some((id: any) => String(id) === userId);
    default:
      return false;
  }
}

function notificationTypeFor(category: string): "promo" | "system" {
  return category === "offer" ? "promo" : "system";
}

// ══════════════════════════════════════════════════════════════════
//  SCHEDULING
// ══════════════════════════════════════════════════════════════════

/** Cron + exact-time scheduler entry point. Idempotent by design. */
export const dispatchScheduled = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const due = await ctx.db
      .query("message_campaigns")
      .withIndex("by_status_scheduledAt", (q: any) =>
        q.eq("status", "scheduled").lte("scheduledAt", now)
      )
      .take(10);

    for (const campaign of due) {
      await startCampaignImpl(ctx, campaign._id, now);
    }
    return { checked: due.length };
  },
});

/** Claims a scheduled campaign and begins the batched audience walk. */
export const startCampaign = internalMutation({
  args: { campaignId: v.id("message_campaigns") },
  handler: async (ctx, args) => {
    return await startCampaignImpl(ctx, args.campaignId, Date.now());
  },
});

async function startCampaignImpl(ctx: any, campaignId: any, now: number) {
  const campaign = await ctx.db.get(campaignId);
  if (!campaign) return { started: false, reason: "not_found" };
  // Only a scheduled campaign can be claimed. Once processing, the claim has
  // already happened — a duplicate scheduled call returns here.
  if (campaign.status !== "scheduled") {
    return { started: false, reason: "not_scheduled" };
  }
  // Five seconds of tolerance for scheduler jitter; anything earlier waits for
  // the next cron tick so a campaign never goes out before its configured time.
  if (!campaign.scheduledAt || campaign.scheduledAt > now + 5_000) {
    return { started: false, reason: "not_due" };
  }
  if (campaign.expiresAt !== undefined && campaign.expiresAt <= now) {
    await ctx.db.patch(campaignId, {
      status: "cancelled",
      cancelledAt: now,
      updatedAt: now,
      errorSummary: "Expired before it could be sent. Nothing was delivered.",
      scheduledJobId: undefined,
    });
    return { started: false, reason: "expired" };
  }

  // Promotional campaigns never go out during the store's quiet hours. The
  // campaign stays scheduled and resumes at the first allowed minute — no
  // recipients are touched until then. Order/account notifications are separate
  // workflows and are not affected by this policy.
  const quietSettings = await messagingSettings(ctx);
  // Important announcements are operational/service messages, not promotional
  // campaigns, so they follow the same exemption as the promotional cap.
  if (campaign.category !== "announcement" && isQuietHours(now, quietSettings)) {
    const resumeAt = nextAllowedSendTime(now, quietSettings);
    const jobId = await ctx.scheduler.runAt(
      resumeAt,
      internal.messageDispatch.dispatchScheduled,
      {}
    );
    await ctx.db.patch(campaignId, {
      scheduledAt: resumeAt,
      scheduledJobId: jobId,
      updatedAt: now,
      errorSummary: `Deferred from ${formatStoreDateTime(
        campaign.scheduledAt ?? now
      )} to ${formatStoreDateTime(resumeAt)} by quiet hours.`,
    });
    await auditDispatch(
      ctx,
      campaign,
      "campaign_deferred",
      `Quiet hours deferred dispatch to ${formatStoreDateTime(resumeAt)}.`
    );
    return { started: false, reason: "quiet_hours", resumeAt };
  }
  const missing = missingProviderConfig(campaign.channels);
  if (missing.length > 0) {
    await ctx.db.patch(campaignId, {
      status: "failed",
      updatedAt: now,
      completedAt: now,
      errorSummary: missing.join(" "),
      scheduledJobId: undefined,
      claimedAt: now,
    });
    return { started: false, reason: "setup_required" };
  }
  if (campaign.audienceSize <= 0) {
    await ctx.db.patch(campaignId, {
      status: "failed",
      updatedAt: now,
      completedAt: now,
      errorSummary: "No eligible registered customers matched this audience.",
      scheduledJobId: undefined,
      claimedAt: now,
    });
    return { started: false, reason: "empty_audience" };
  }

  await ctx.db.patch(campaignId, {
    status: "processing",
    claimedAt: now,
    startedAt: now,
    updatedAt: now,
    materializationDone: false,
    scheduledJobId: undefined,
    errorSummary: undefined,
  });
  await auditDispatch(
    ctx,
    campaign,
    "campaign_dispatch_started",
    `Dispatch started for ${campaign.audienceSize} customers across ${Object.entries(
      campaign.channels ?? {}
    )
      .filter(([, enabled]) => enabled)
      .map(([key]) => channelLabel(key))
      .join(", ")}.`
  );
  await ctx.scheduler.runAfter(0, internal.messageDispatch.materializeBatch, {
    campaignId,
    cursor: null,
  });
  return { started: true };
}

// ══════════════════════════════════════════════════════════════════
//  RECIPIENT MATERIALISATION
// ══════════════════════════════════════════════════════════════════

export const materializeBatch = internalMutation({
  args: {
    campaignId: v.id("message_campaigns"),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    const campaign = await ctx.db.get(args.campaignId);
    if (!campaign || campaign.status !== "processing") {
      return { done: true, reason: "not_processing" };
    }
    if (campaign.materializationDone === true) {
      // A duplicate/recovery run must not recreate recipients after the final page.
      return { done: true, reason: "already_materialized" };
    }
    const now = Date.now();
    if (campaign.expiresAt !== undefined && campaign.expiresAt <= now) {
      await ctx.db.patch(campaign._id, {
        status: "cancelled",
        cancelledAt: now,
        updatedAt: now,
        completedAt: now,
        errorSummary: "Campaign expired while it was being sent. Remaining recipients were skipped.",
      });
      return { done: true, reason: "expired" };
    }

    const page = await ctx.db.query("users").paginate({
      numItems: BATCH_SIZE,
      cursor: args.cursor,
    });
    const sets = await audienceSets(ctx, campaign.audience as CampaignAudienceInput);
    const settings = await messagingSettings(ctx);
    const frequencyCap = Number(settings.maxPromotionalPerWeek) || 0;

    const emailIds: any[] = [];
    const whatsappIds: any[] = [];
    const pushIds: any[] = [];
    let processedThisBatch = 0;

    for (const user of page.page) {
      if (!isRegisteredCustomer(user)) continue;
      const userId = String(user._id);
      if (!matchesAudience(userId, campaign.audience as CampaignAudienceInput, sets)) {
        continue;
      }

      // Idempotency: one recipient row per campaign/customer.
      const existing = await ctx.db
        .query("campaign_recipients")
        .withIndex("by_campaign_user", (q: any) =>
          q.eq("campaignId", campaign._id).eq("userId", user._id)
        )
        .first();
      if (existing) continue;

      const prefs = await prefsFor(ctx, user._id);
      const eligibility = channelEligibility(user, prefs);

      // Deterministic A/B assignment: retries and re-runs keep the same variant.
      const variant: "A" | "B" | undefined = campaign.variantB
        ? abVariantFor(String(campaign._id), userId, campaign.abSplit ?? 50)
        : undefined;
      const content =
        variant === "B" && campaign.variantB
          ? campaign.variantB
          : { title: campaign.title, body: campaign.body };

      // Frequency cap: count real promotional sends in the last seven days. A
      // customer at the limit is skipped — never queued and never retried.
      if (frequencyCap > 0 && campaign.category !== "announcement") {
        const recent = await recentPromotionalCampaigns(ctx, user._id, campaign._id);
        if (recent >= frequencyCap) {
          await ctx.db.insert("campaign_recipients", {
            campaignId: campaign._id,
            userId: user._id,
            status: "skipped",
            variant,
            reason: `Promotional frequency limit reached (${recent} of ${frequencyCap} in the last 7 days).`,
            createdAt: now,
            updatedAt: now,
          });
          processedThisBatch += 1;
          continue;
        }
      }

      // Every promotional email needs a working one-click unsubscribe token,
      // even for customers who have never opened notification preferences.
      if (campaign.channels.email && eligibility.email && !prefs) {
        await ctx.db.insert("communication_prefs", {
          userId: user._id,
          inApp: true,
          popup: true,
          whatsapp: user.whatsappOptIn === true,
          email: true,
          promotional: true,
          unsubscribeToken: randomToken(),
          updatedAt: now,
        });
      }

      const recipientId = await ctx.db.insert("campaign_recipients", {
        campaignId: campaign._id,
        userId: user._id,
        status: "queued",
        variant,
        createdAt: now,
        updatedAt: now,
      });

      let sentAny = false;
      const skipReasons: string[] = [];

      // ── Website notification (persistent, independent of other channels) ──
      if (campaign.channels.inApp) {
        if (eligibility.inApp) {
          const duplicate = await ctx.db
            .query("notifications")
            .withIndex("by_campaign_user", (q: any) =>
              q.eq("campaignId", campaign._id).eq("userId", user._id)
            )
            .first();
          if (!duplicate) {
            await ctx.db.insert("notifications", {
              userId: user._id,
              type: notificationTypeFor(campaign.category),
              title: content.title,
              body: content.body,
              read: false,
              link: "/account/notifications",
              campaignId: campaign._id,
              category: campaign.category,
              imageUrl: campaign.imageUrl,
              expiresAt: campaign.expiresAt,
              createdAt: now,
            });
          }
          await ctx.db.insert("campaign_deliveries", {
            campaignId: campaign._id,
            userId: user._id,
            channel: "in_app",
            status: "sent",
            variant,
            category: campaign.category,
            attempts: 1,
            createdAt: now,
            updatedAt: now,
            sentAt: now,
          });
          sentAny = true;
        } else {
          skipReasons.push(eligibility.reasons.inApp ?? "Website notifications disabled");
        }
      }

      // ── Login popup (availability only; seen/dismissed tracked separately) ──
      if (campaign.channels.popup) {
        if (eligibility.popup) {
          await ctx.db.insert("campaign_deliveries", {
            campaignId: campaign._id,
            userId: user._id,
            channel: "popup",
            status: "sent",
            variant,
            category: campaign.category,
            attempts: 1,
            createdAt: now,
            updatedAt: now,
            sentAt: now,
          });
          sentAny = true;
        } else {
          skipReasons.push(eligibility.reasons.popup ?? "Login popups disabled");
        }
      }

      // ── External channels are queued for their own independent worker ──
      if (campaign.channels.whatsapp) {
        if (eligibility.whatsapp) {
          const id = await ctx.db.insert("campaign_deliveries", {
            campaignId: campaign._id,
            userId: user._id,
            channel: "whatsapp",
            status: "queued",
            variant,
            category: campaign.category,
            attempts: 0,
            createdAt: now,
            updatedAt: now,
          });
          whatsappIds.push(id);
          sentAny = true;
        } else {
          skipReasons.push(eligibility.reasons.whatsapp ?? "WhatsApp unavailable");
        }
      }

      // ── Real device push: needs a live subscription for this customer ──
      // A device-level permission cannot be granted server-side, so a customer
      // with no registered device is skipped rather than failed.
      // Push mirrors the website notification unless it was explicitly turned
      // off. Campaigns saved before the push channel existed have no `push`
      // flag, so they are treated as push-enabled too.
      const pushEnabled =
        campaign.channels.push === true ||
        (campaign.channels.push === undefined && campaign.channels.inApp === true);
      if (pushEnabled) {
        const devices = await ctx.db
          .query("push_subscriptions")
          .withIndex("by_user", (q: any) => q.eq("userId", user._id))
          .take(1);
        if (devices.length > 0 && eligibility.inApp) {
          const id = await ctx.db.insert("campaign_deliveries", {
            campaignId: campaign._id,
            userId: user._id,
            channel: "push",
            status: "queued",
            variant,
            category: campaign.category,
            attempts: 0,
            createdAt: now,
            updatedAt: now,
          });
          pushIds.push(id);
          sentAny = true;
        } else {
          skipReasons.push(
            devices.length === 0
              ? "No push-enabled device"
              : (eligibility.reasons.inApp ?? "Push notifications disabled")
          );
        }
      }

      if (campaign.channels.email) {
        if (eligibility.email) {
          const id = await ctx.db.insert("campaign_deliveries", {
            campaignId: campaign._id,
            userId: user._id,
            channel: "email",
            status: "queued",
            variant,
            category: campaign.category,
            attempts: 0,
            createdAt: now,
            updatedAt: now,
          });
          emailIds.push(id);
          sentAny = true;
        } else {
          skipReasons.push(eligibility.reasons.email ?? "Email unavailable");
        }
      }

      await ctx.db.patch(recipientId, {
        status: sentAny ? "processed" : "skipped",
        reason: sentAny ? undefined : skipReasons.join("; ").slice(0, 240),
        updatedAt: now,
      });
      processedThisBatch += 1;
    }

    if (emailIds.length > 0) {
      await ctx.scheduler.runAfter(0, internal.messageDelivery.sendEmailBatch, {
        campaignId: campaign._id,
        deliveryIds: emailIds,
      });
    }
    if (whatsappIds.length > 0) {
      await ctx.scheduler.runAfter(0, internal.messageDelivery.sendWhatsAppBatch, {
        campaignId: campaign._id,
        deliveryIds: whatsappIds,
      });
    }
    if (pushIds.length > 0) {
      await ctx.scheduler.runAfter(0, internal.pushDelivery.sendPushBatch, {
        campaignId: campaign._id,
        deliveryIds: pushIds,
      });
    }

    // Heartbeat so recovery only restarts materialisation when this run has
    // genuinely stopped making progress (large audiences span many pages).
    await ctx.db.patch(campaign._id, { updatedAt: Date.now() });

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.messageDispatch.materializeBatch, {
        campaignId: campaign._id,
        cursor: page.continueCursor,
      });
    } else {
      await ctx.db.patch(campaign._id, {
        materializationDone: true,
        updatedAt: Date.now(),
      });
      await finalizeCampaignImpl(ctx, campaign._id);
    }

    return { done: page.isDone, processed: processedThisBatch };
  },
});

// ══════════════════════════════════════════════════════════════════
//  DELIVERY SUPPORT USED BY NODE ACTIONS
// ══════════════════════════════════════════════════════════════════

/** Server-only payload for external delivery. Never exposed to customers. */
export const getDeliveryPayloads = internalQuery({
  args: { deliveryIds: v.array(v.id("campaign_deliveries")) },
  handler: async (ctx, args) => {
    const payloads = [];
    for (const deliveryId of args.deliveryIds) {
      const delivery = await ctx.db.get(deliveryId);
      if (!delivery) continue;
      const campaign = await ctx.db.get(delivery.campaignId);
      const user = await ctx.db.get(delivery.userId);
      if (!campaign || !user) continue;
      const prefs = await prefsFor(ctx, user._id);
      const content =
        delivery.variant === "B" && campaign.variantB ? campaign.variantB : campaign;
      payloads.push({
        deliveryId,
        campaignId: campaign._id,
        channel: delivery.channel,
        status: delivery.status,
        attempts: delivery.attempts,
        variant: delivery.variant ?? null,
        title: content.title,
        body: content.body,
        category: campaign.category,
        imageUrl: campaign.imageUrl ?? null,
        expiresAt: campaign.expiresAt ?? null,
        userEmail: user.email ?? null,
        userPhone: user.phone ?? null,
        userName: user.name ?? "Customer",
        whatsappOptIn: user.whatsappOptIn === true,
        prefs: prefs
          ? {
              email: prefs.email,
              promotional: prefs.promotional,
              whatsapp: prefs.whatsapp,
              unsubscribedAt: prefs.unsubscribedAt ?? null,
              unsubscribeToken: prefs.unsubscribeToken,
            }
          : null,
      });
    }
    return payloads;
  },
});

/** Claim a queued delivery. Returns false when it is not safe to send. */
export const beginDelivery = internalMutation({
  args: { deliveryId: v.id("campaign_deliveries") },
  handler: async (ctx, args) => {
    const delivery = await ctx.db.get(args.deliveryId);
    if (!delivery) return { claimed: false, reason: "missing" };
    if (delivery.status !== "queued") return { claimed: false, reason: "not_queued" };
    if (delivery.attempts >= MAX_DELIVERY_ATTEMPTS) {
      // Close the row so the campaign can finalize instead of staying queued
      // forever after repeated provider failures.
      await ctx.db.patch(args.deliveryId, {
        status: "failed",
        error: "Maximum delivery attempts reached.",
        updatedAt: Date.now(),
      });
      return { claimed: false, reason: "max_attempts" };
    }
    const campaign = await ctx.db.get(delivery.campaignId);
    if (!campaign || (campaign.status !== "processing" && campaign.status !== "completed")) {
      return { claimed: false, reason: "campaign_inactive" };
    }
    if (campaign.expiresAt !== undefined && campaign.expiresAt <= Date.now()) {
      await ctx.db.patch(args.deliveryId, {
        status: "skipped",
        error: "Campaign expired before delivery.",
        updatedAt: Date.now(),
      });
      return { claimed: false, reason: "expired" };
    }
    await ctx.db.patch(args.deliveryId, {
      status: "sending",
      attempts: delivery.attempts + 1,
      updatedAt: Date.now(),
    });
    return { claimed: true, attempt: delivery.attempts + 1 };
  },
});

/** Mark a delivery attempt as failed; `retryable` returns it to the queue. */
export const markDelivery = internalMutation({
  args: {
    deliveryId: v.id("campaign_deliveries"),
    status: v.union(
      v.literal("queued"),
      v.literal("sent"),
      v.literal("failed"),
      v.literal("skipped")
    ),
    providerMessageId: v.optional(v.string()),
    providerStatus: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const delivery = await ctx.db.get(args.deliveryId);
    if (!delivery) return { success: false };
    const now = Date.now();
    await ctx.db.patch(args.deliveryId, {
      status: args.status,
      providerMessageId: args.providerMessageId ?? delivery.providerMessageId,
      providerStatus: args.providerStatus,
      error: args.error?.slice(0, 300),
      updatedAt: now,
      sentAt: args.status === "sent" ? now : delivery.sentAt,
    });
    // The batch action calls finalizeCampaign once after its last delivery.
    // Doing it per row would rescan the whole campaign for every recipient.
    return { success: true };
  },
});

/** Finalise a campaign once every delivery has settled. */
export const finalizeCampaign = internalMutation({
  args: { campaignId: v.id("message_campaigns") },
  handler: async (ctx, args) => {
    return await finalizeCampaignImpl(ctx, args.campaignId);
  },
});

/** Safety net: resumes queued external deliveries and finalises stuck runs. */
export const resumeStuck = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const processing = await ctx.db
      .query("message_campaigns")
      .withIndex("by_status_scheduledAt", (q: any) => q.eq("status", "processing"))
      .take(20);

    let resumed = 0;
    for (const campaign of processing) {
      const lastProgress = campaign.updatedAt ?? campaign.startedAt ?? 0;
      if (now - lastProgress < 10 * 60_000) continue;

      // Audience pagination stopped: restart it from the beginning. Recipient
      // rows make this idempotent, and a campaign is never finalised before
      // every page has been processed.
      if (campaign.materializationDone !== true) {
        await ctx.scheduler.runAfter(0, internal.messageDispatch.materializeBatch, {
          campaignId: campaign._id,
          cursor: null,
        });
        resumed += 1;
        continue;
      }

      // A worker that died between claiming and recording a result leaves the
      // row in `sending`. It is never retried automatically (that could send
      // twice); it is closed as failed so the campaign can finalize honestly.
      const campaignDeliveries = await ctx.db
        .query("campaign_deliveries")
        .withIndex("by_campaign", (q: any) => q.eq("campaignId", campaign._id))
        .collect();
      for (const delivery of campaignDeliveries) {
        if (
          delivery.status === "sending" &&
          now - delivery.updatedAt > 15 * 60_000
        ) {
          await ctx.db.patch(delivery._id, {
            status: "failed",
            error:
              "Delivery attempt was interrupted. Not retried automatically to avoid sending twice.",
            updatedAt: now,
          });
        }
      }
      const queued = await ctx.db
        .query("campaign_deliveries")
        .withIndex("by_campaign_channel_status", (q: any) =>
          q.eq("campaignId", campaign._id).eq("channel", "email").eq("status", "queued")
        )
        .take(20);
      if (queued.length > 0) {
        await ctx.scheduler.runAfter(0, internal.messageDelivery.sendEmailBatch, {
          campaignId: campaign._id,
          deliveryIds: queued.map((d: any) => d._id),
        });
        resumed += 1;
      }
      const queuedWa = await ctx.db
        .query("campaign_deliveries")
        .withIndex("by_campaign_channel_status", (q: any) =>
          q.eq("campaignId", campaign._id).eq("channel", "whatsapp").eq("status", "queued")
        )
        .take(20);
      if (queuedWa.length > 0) {
        await ctx.scheduler.runAfter(0, internal.messageDelivery.sendWhatsAppBatch, {
          campaignId: campaign._id,
          deliveryIds: queuedWa.map((d: any) => d._id),
        });
        resumed += 1;
      }
      const queuedPush = await ctx.db
        .query("campaign_deliveries")
        .withIndex("by_campaign_channel_status", (q: any) =>
          q.eq("campaignId", campaign._id).eq("channel", "push").eq("status", "queued")
        )
        .take(20);
      if (queuedPush.length > 0) {
        await ctx.scheduler.runAfter(0, internal.pushDelivery.sendPushBatch, {
          campaignId: campaign._id,
          deliveryIds: queuedPush.map((d: any) => d._id),
        });
        resumed += 1;
      }
      await finalizeCampaignImpl(ctx, campaign._id);
    }
    return { resumed };
  },
});

// ══════════════════════════════════════════════════════════════════
//  STATS / FINALISATION
// ══════════════════════════════════════════════════════════════════

async function computeAndStoreStats(ctx: any, campaignId: any) {
  const rows = await ctx.db
    .query("campaign_deliveries")
    .withIndex("by_campaign", (q: any) => q.eq("campaignId", campaignId))
    .collect();

  const count = (channel: string, statuses: string[]) =>
    rows.filter((r: any) => r.channel === channel && statuses.includes(r.status)).length;

  const stats = {
    inAppSent: count("in_app", ["sent", "delivered", "read"]),
    inAppRead: count("in_app", ["read"]),
    popupSent: count("popup", ["sent", "delivered", "read"]),
    popupSeen: count("popup", ["read"]),
    whatsappQueued: count("whatsapp", ["queued", "sending"]),
    whatsappSent: count("whatsapp", ["sent", "delivered", "read"]),
    whatsappDelivered: count("whatsapp", ["delivered"]),
    whatsappFailed: count("whatsapp", ["failed"]),
    emailQueued: count("email", ["queued", "sending"]),
    emailSent: count("email", ["sent", "delivered"]),
    emailDelivered: count("email", ["delivered"]),
    emailFailed: count("email", ["failed"]),
    pushQueued: count("push", ["queued", "sending"]),
    // "sent" means the device's push service accepted the message.
    pushSent: count("push", ["sent", "delivered"]),
    pushFailed: count("push", ["failed"]),
    pushSkipped: count("push", ["skipped"]),
  };

  const recipients = await ctx.db
    .query("campaign_recipients")
    .withIndex("by_campaign", (q: any) => q.eq("campaignId", campaignId))
    .collect();

  await ctx.db.patch(campaignId, {
    stats,
    audienceSize: recipients.length,
    updatedAt: Date.now(),
  });
  return { stats, recipients: recipients.length };
}

async function finalizeCampaignImpl(ctx: any, campaignId: any) {
  const campaign = await ctx.db.get(campaignId);
  if (!campaign) return { finalized: false };
  if (campaign.status !== "processing") return { finalized: false, reason: "not_processing" };
  if (campaign.materializationDone !== true) {
    return { finalized: false, reason: "materialization_pending" };
  }

  const pendingRecipients = await ctx.db
    .query("campaign_recipients")
    .withIndex("by_campaign_status", (q: any) =>
      q.eq("campaignId", campaignId).eq("status", "queued")
    )
    .first();
  if (pendingRecipients) return { finalized: false, reason: "recipients_pending" };

  const deliveries = await ctx.db
    .query("campaign_deliveries")
    .withIndex("by_campaign", (q: any) => q.eq("campaignId", campaignId))
    .collect();
  if (deliveries.some((d: any) => d.status === "queued" || d.status === "sending")) {
    return { finalized: false, reason: "deliveries_pending" };
  }

  const { stats, recipients } = await computeAndStoreStats(ctx, campaignId);
  if (recipients === 0) {
    await ctx.db.patch(campaignId, {
      status: "failed",
      completedAt: Date.now(),
      updatedAt: Date.now(),
      stats,
      errorSummary:
        "No eligible registered customers matched this audience when the campaign ran.",
    });
    return { finalized: true, status: "failed" };
  }
  const counts = {
    queued: 0,
    sending: 0,
    sent: deliveries.filter((d: any) => d.status === "sent").length,
    delivered: deliveries.filter((d: any) => d.status === "delivered").length,
    read: deliveries.filter((d: any) => d.status === "read").length,
    failed: deliveries.filter((d: any) => d.status === "failed").length,
    skipped: deliveries.filter((d: any) => d.status === "skipped").length,
  };
  const outcome = campaignOutcome(counts);

  const errors = Array.from(
    new Set(
      deliveries
        .filter((d: any) => d.status === "failed" && d.error)
        .map((d: any) => `${channelLabel(d.channel)}: ${d.error}`)
    )
  ).slice(0, 3);

  // Nobody could be reached (e.g. every customer opted out). This is not a
  // provider failure, so the campaign is complete but the reason is recorded.
  const skippedRecipient = await ctx.db
    .query("campaign_recipients")
    .withIndex("by_campaign_status", (q: any) =>
      q.eq("campaignId", campaignId).eq("status", "skipped")
    )
    .first();
  const reached = counts.sent + counts.delivered + counts.read;
  const noReachNote =
    reached === 0 && (deliveries.length > 0 || skippedRecipient)
      ? "Completed, but no message was delivered. Every selected recipient was skipped because of consent, contact details, preferences or frequency limits."
      : undefined;
  const unreachableNote =
    deliveries.length === 0 && skippedRecipient
      ? "Completed, but no selected recipient could be contacted (eligibility, preferences or frequency limits)."
      : undefined;

  await ctx.db.patch(campaignId, {
    status: outcome,
    completedAt: Date.now(),
    updatedAt: Date.now(),
    errorSummary: errors.length
      ? errors.join(" · ").slice(0, 500)
      : (noReachNote ?? unreachableNote),
    stats,
  });
  await auditDispatch(
    ctx,
    campaign,
    outcome === "completed"
      ? "campaign_completed"
      : outcome === "partially_failed"
        ? "campaign_partially_failed"
        : "campaign_failed",
    `${deliveries.length} delivery attempts settled (sent ${
      counts.sent + counts.delivered + counts.read
    }, failed ${counts.failed}, skipped ${counts.skipped}).`
  );
  return { finalized: true, status: outcome };
}

