/**
 * Pill reminder dispatch core.
 *
 * The cron (`pillReminders.processDue`) and the exact-time snooze scheduler
 * both run through these functions, so a reminder is delivered exactly once
 * whether it fires from the every-15-minutes safety net or from a scheduled
 * run. Everything stays on the existing shared push pipeline: the caller hands
 * in an `enqueuePush` callback that maps to
 * `pushSubscriptions.enqueueEventPush`.
 *
 * Pure-ish module: it only uses the small slice of the Convex db/scheduler it
 * needs, so the unit tests exercise the real logic instead of a copy.
 */
import {
  dueSlotForReminder,
  formatSlotTime,
  PILL_NOTIFY_WINDOW_MS,
} from "./pillScheduleCore";

export interface PillPushRequest {
  userId: any;
  dedupeKey: string;
  title: string;
  body: string;
  url: string;
  tag: string;
  pushType: "pill_reminder";
}

export type PillPushEnqueue = (request: PillPushRequest) => Promise<unknown>;

export interface PillDispatchCtx {
  db: any;
}

async function recordedDose(ctx: PillDispatchCtx, reminderId: any, slot: number) {
  return await ctx.db
    .query("pill_reminder_events")
    .withIndex("by_reminder_slot", (q: any) =>
      q.eq("reminderId", reminderId).eq("scheduledFor", slot),
    )
    .first();
}

function reminderUrl(reminderId: any, slot: number): string {
  return `/account/pill-reminders?reminder=${String(reminderId)}&dose=${slot}`;
}

function reminderBody(input: {
  medicineName: string;
  memberName?: string | null;
  schedule?: string | null;
  time: string;
  snoozed?: boolean;
}): string {
  const forWhom = input.memberName ? `${input.memberName}'s ` : "";
  const schedule = input.schedule ? ` (${input.schedule})` : "";
  const prefix = input.snoozed ? `Snoozed reminder — it is ` : `It is `;
  return `${prefix}${input.time} — time for ${forWhom}${input.medicineName}${schedule}. Mark it Taken, Snoozed or Skipped in Pill Reminders.`;
}

/**
 * Notify every due dose for the active reminders and fire any snoozes that have
 * come due. Idempotent: `lastNotifiedSlot`, the recorded-dose history and the
 * snooze row status all prevent a second delivery.
 */
export async function runDuePillReminders(
  ctx: PillDispatchCtx,
  now: number,
  enqueuePush: PillPushEnqueue,
): Promise<{
  checked: number;
  notified: number;
  pushed: number;
  snoozedFired: number;
}> {
  const reminders = await ctx.db
    .query("pill_reminders")
    .withIndex("by_isActive", (q: any) => q.eq("isActive", true))
    .collect();

  let notified = 0;
  let pushed = 0;

  for (const reminder of reminders) {
    const slot = dueSlotForReminder(reminder, now);
    if (slot === null) continue;

    const recorded = await recordedDose(ctx, reminder._id, slot);
    if (!recorded) {
      const time = formatSlotTime(slot, reminder.timezoneOffsetMinutes);
      const member = reminder.memberId ? await ctx.db.get(reminder.memberId) : null;
      const title = `Pill reminder: ${reminder.medicineName}`;
      const body = reminderBody({
        medicineName: reminder.medicineName,
        memberName: member?.name ?? null,
        schedule: reminder.doctorSchedule ?? null,
        time,
      });

      await ctx.db.insert("notifications", {
        userId: reminder.userId,
        type: "system",
        title,
        body,
        read: false,
        link: reminderUrl(reminder._id, slot),
        metadata: JSON.stringify({
          kind: "pill_reminder",
          pillReminderId: reminder._id,
          scheduledFor: slot,
        }),
        createdAt: now,
      });
      notified += 1;

      // In-app record first, then the real device push. A push provider problem
      // must never lose the in-app reminder.
      try {
        await enqueuePush({
          userId: reminder.userId,
          dedupeKey: `pill:${String(reminder._id)}:${slot}`,
          title,
          body,
          url: reminderUrl(reminder._id, slot),
          tag: `pill:${String(reminder._id)}:${slot}`,
          pushType: "pill_reminder",
        });
        pushed += 1;
      } catch {
        // Queued separately; the delivery log reports any provider failure.
      }
    }

    await ctx.db.patch(reminder._id, {
      lastNotifiedSlot: slot,
      updatedAt: now,
    });
  }

  const dueSnoozes = await ctx.db
    .query("pill_reminder_snoozes")
    .withIndex("by_status_until", (q: any) =>
      q.eq("status", "pending").lte("snoozedUntil", now),
    )
    .collect();

  let snoozedFired = 0;
  for (const snooze of dueSnoozes) {
    const fired = await fireSnooze(ctx, snooze, now, enqueuePush);
    if (fired === "fired") snoozedFired += 1;
  }

  return { checked: reminders.length, notified, pushed, snoozedFired };
}

/**
 * Deliver one snoozed dose. Cancels instead of ringing when the medicine is
 * paused/deleted or the customer already recorded the dose.
 */
export async function fireSnooze(
  ctx: PillDispatchCtx,
  snooze: any,
  now: number,
  enqueuePush: PillPushEnqueue,
): Promise<"fired" | "cancelled" | "skipped"> {
  if (!snooze || snooze.status !== "pending") return "skipped";

  const cancel = async () => {
    await ctx.db.patch(snooze._id, { status: "cancelled" });
    return "cancelled" as const;
  };

  const reminder = await ctx.db.get(snooze.reminderId);
  if (!reminder || !reminder.isActive || reminder.userId !== snooze.userId) {
    return await cancel();
  }

  const recorded = await recordedDose(ctx, snooze.reminderId, snooze.originalSlot);
  if (recorded) return await cancel();

  // A stale snooze (app/backend was down for hours) must not ring much later
  // than the dose it belongs to.
  if (now - snooze.originalSlot > PILL_NOTIFY_WINDOW_MS + 24 * 60 * 60 * 1000) {
    return await cancel();
  }

  const time = formatSlotTime(snooze.originalSlot, reminder.timezoneOffsetMinutes);
  const member = reminder.memberId ? await ctx.db.get(reminder.memberId) : null;
  const title = `Pill reminder: ${reminder.medicineName}`;
  const body = reminderBody({
    medicineName: reminder.medicineName,
    memberName: member?.name ?? null,
    schedule: reminder.doctorSchedule ?? null,
    time,
    snoozed: true,
  });

  await ctx.db.insert("notifications", {
    userId: reminder.userId,
    type: "system",
    title,
    body,
    read: false,
    link: reminderUrl(reminder._id, snooze.originalSlot),
    metadata: JSON.stringify({
      kind: "pill_reminder",
      pillReminderId: reminder._id,
      scheduledFor: snooze.originalSlot,
      snoozeId: snooze._id,
    }),
    createdAt: now,
  });

  try {
    await enqueuePush({
      userId: reminder.userId,
      dedupeKey: `pill:snooze:${String(snooze._id)}`,
      title,
      body,
      url: reminderUrl(reminder._id, snooze.originalSlot),
      tag: `pill:${String(reminder._id)}:${snooze.originalSlot}:snooze`,
      pushType: "pill_reminder",
    });
  } catch {
    // Same as above: the in-app reminder is already stored.
  }

  await ctx.db.patch(snooze._id, { status: "fired", firedAt: now });
  return "fired";
}
