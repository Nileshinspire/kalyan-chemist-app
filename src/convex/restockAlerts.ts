import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";

/**
 * Shared restock notifier.
 *
 * Called by every admin path that can raise a product's stock from zero
 * (the Inventory adjustment, the batch receiving and the product editor). It
 * only ever touches rows that are still `waiting`, so running it twice — or
 * from two admin screens — cannot produce a second notification for the same
 * subscription.
 *
 * Each waiter gets the existing in-app notification *and* a real Web Push
 * through the shared pipeline (`pushSubscriptions.enqueueEventPush` →
 * `pushDelivery.sendEventPush`). The two states are tracked separately:
 * `status` records the in-app record, `pushStatus` records what the push
 * provider actually did.
 */
export async function notifyRestockWaiters(
  ctx: MutationCtx,
  productId: Id<"products">,
): Promise<{ notified: number; queued: number; noDevice: number }> {
  const product = await ctx.db.get(productId);
  if (!product || product.stockQuantity <= 0) {
    return { notified: 0, queued: 0, noDevice: 0 };
  }

  const waiting = await ctx.db
    .query("availability_notifications")
    .withIndex("by_product_status", (q) =>
      q.eq("productId", productId).eq("status", "waiting"),
    )
    .collect();

  if (waiting.length === 0) return { notified: 0, queued: 0, noDevice: 0 };

  const now = Date.now();
  const usersNotified = new Set<string>();
  const productName = product.name;
  const productLink = `/products/${product.slug}`;
  const title = `${productName} is back in stock`;
  const body = `Good news — ${productName} is available again at Kalyan Chemist. Order it before it sells out.`;

  let notified = 0;
  let queued = 0;
  let noDevice = 0;

  for (const subscription of waiting) {
    // Re-check inside the loop: a legacy duplicate row must not double-notify.
    if (subscription.status !== "waiting") continue;

    if (subscription.userId) {
      const userKey = subscription.userId as unknown as string;
      if (!usersNotified.has(userKey)) {
        usersNotified.add(userKey);
        await ctx.db.insert("notifications", {
          userId: subscription.userId,
          type: "system",
          title,
          body,
          read: false,
          link: productLink,
          metadata: JSON.stringify({
            kind: "restock_alert",
            productId,
            availabilityNotificationId: subscription._id,
          }),
          createdAt: now,
        });
      }
    }

    // Real device push. A customer with no registered device keeps the in-app
    // record and is reported as `no_device` — never as delivered.
    let pushStatus = "no_device";
    if (subscription.userId) {
      const devices = await ctx.db
        .query("push_subscriptions")
        .withIndex("by_user", (q) => q.eq("userId", subscription.userId as Id<"users">))
        .take(1);

      if (devices.length > 0) {
        pushStatus = "queued";
        try {
          await ctx.scheduler.runAfter(
            0,
            internal.pushSubscriptions.enqueueEventPush,
            {
              userId: subscription.userId,
              kind: "restock" as const,
              // One push per request row: a second restock of the same product
              // is a new event with its own key, so it still notifies.
              dedupeKey: `restock:${String(productId)}:${String(subscription._id)}`,
              title,
              body,
              url: productLink,
              tag: `restock:${String(productId)}:${String(subscription._id)}`,
              pushType: "restock",
              availabilityNotificationId: subscription._id,
            },
          );
          queued += 1;
        } catch {
          pushStatus = "failed";
        }
      } else {
        noDevice += 1;
      }
    }

    await ctx.db.patch(subscription._id, {
      status: "notified",
      notifiedAt: now,
      pushStatus,
      pushRequestedAt: pushStatus === "queued" ? now : undefined,
    });
    notified += 1;
  }

  return { notified, queued, noDevice };
}
