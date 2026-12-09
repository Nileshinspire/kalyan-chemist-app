/**
 * Pill reminder dispatch core.
 *
 * Every due dose is delivered by `deliverDueSlot`, whether it comes from the
 * exact-time scheduler (`pillReminders.fireDoseNow`) or from the every-minute
 * cron safety net (`pillReminders.processDue`). One code path means the two can
 * never disagree about the wording, the deep link, the push dedupe key or the
 * "already handled" rules, and a reminder can never notify twice.
 *
 * Pure-ish module: it only uses the small slice of the Convex db/scheduler it
 * needs, so the unit tests exercise the real logic instead of a copy.
 */
import {
  dueSlotForReminder,
  formatSlotTime,
  reminderCoversTimestamp,
  slotsForLocalDay,
  PILL_NOTIFY_WINDOW_MS,
} from "./pillScheduleCore";

/**
 * How late a dose may still be announced. A dose the backend could not deliver
 * on time (deployment, provider outage) is reported once as missed, instead of
 * disappearing without a word. After this the slot is history.
 */
export const PILL_MISSED_CATCHUP_MS = 6 * 60 * 60 * 1000;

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

export interface PillDeliverResult {
  /** An in-app notification was created for this dose. */
  delivered: boolean;
  /** The shared push pipeline accepted an event for this dose. */
  pushEnqueued: boolean;
  /** The customer already recorded this dose as taken/skipped. */
  alreadyRecorded: boolean;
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
  missed?: boolean;
}): string {
  const forWhom = input.memberName ? `${input.memberName}'s ` : "";
  const schedule = input.schedule ? ` (${input.schedule})` : "";
  const prefix = input.missed
    ? `Missed reminder — it was ${input.time}. `
    : input.snoozed
      ? `Snoozed reminder — it is ${input.time}. `
      : `It is ${input.time}. `;
  return `${prefix}Time for ${forWhom}${input.medicineName}${schedule}. Mark it Taken, Snoozed or Skipped in Pill Reminders.`;
}

/**
 * Deliver one scheduled dose, exactly once.
 *
 * Idempotent: the recorded-dose history and `lastNotifiedSlot` both stop a
 * second delivery, so the exact-time run and the cron can fire in any order.
 */
export async function deliverDueSlot(
  ctx: PillDispatchCtx,
  reminder: any,
  slot: number,
  now: number,
  enqueuePush: PillPushEnqueue,
  options: { missed?: boolean } = {},
): Promise<PillDeliverResult> {
  const recorded = await recordedDose(ctx, reminder._id, slot);
  if (recorded) {
    await ctx.db.patch(reminder._id, { lastNotifiedSlot: slot, updatedAt: now });
    return { delivered: false, pushEnqueued: false, alreadyRecorded: true };
  }
  if (reminder.lastNotifiedSlot !== undefined && slot <= reminder.lastNotifiedSlot) {
    return { delivered: false, pushEnqueued: false, alreadyRecorded: false };
  }

  const time = formatSlotTime(slot, reminder.timezoneOffsetMinutes);
  const member = reminder.memberId ? await ctx.db.get(reminder.memberId) : null;
  const title = `Pill reminder: ${reminder.medicineName}`;
  const body = reminderBody({
    medicineName: reminder.medicineName,
    memberName: member?.name ?? null,
    schedule: reminder.doctorSchedule ?? null,
    time,
    missed: options.missed,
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
      ...(options.missed ? { missed: true } : {}),
    }),
    createdAt: now,
  });

  // In-app record first, then the real device push. A push provider problem
  // must never lose the in-app reminder.
  let pushEnqueued = false;
  try {
    await enqueuePush({
      userId: reminder.userId,
      dedupeKey: options.missed
        ? `pill:${String(reminder._id)}:${slot}:missed`
        : `pill:${String(reminder._id)}:${slot}`,
      title,
      body,
      url: reminderUrl(reminder._id, slot),
      tag: options.missed
        ? `pill:${String(reminder._id)}:${slot}:missed`
        : `pill:${String(reminder._id)}:${slot}`,
      pushType: "pill_reminder",
    });
    pushEnqueued = true;
  } catch {
    // Queued separately; the delivery log reports any provider failure.
  }

  await ctx.db.patch(reminder._id, { lastNotifiedSlot: slot, updatedAt: now });
  return { delivered: true, pushEnqueued, alreadyRecorded: false };
}

/**
 * The most recent dose today that passed without any notification (backend was
 * down, cron could not run). Only the latest one is reported, never the whole
 * day, and only for a schedule that already existed when the dose was due.
 */
export function overdueSlotForReminder(reminder: any, now: number): number | null {
  if (!reminder.isActive) return null;
  if (!reminderCoversTimestamp(reminder, now)) return null;

  const past = slotsForLocalDay(reminder, now)
    .filter((slot: number) => slot <= now - PILL_NOTIFY_WINDOW_MS)
    .sort((a: number, b: number) => a - b);
  const latest = past[past.length - 1];
  if (latest === undefined) return null;
  if (now - latest > PILL_MISSED_CATCHUP_MS) return null;
  if (reminder.createdAt !== undefined && reminder.createdAt > latest) return null;
  if (reminder.lastNotifiedSlot !== undefined && latest <= reminder.lastNotifiedSlot) {
    return null;
  }
  return latest;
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
  notifiedReminderIds: any[];
}> {
  const reminders = await ctx.db
    .query("pill_reminders")
    .withIndex("by_isActive", (q: any) => q.eq("isActive", true))
    .collect();

  let notified = 0;
  let pushed = 0;
  const notifiedReminderIds: any[] = [];

  for (const reminder of reminders) {
    const due = dueSlotForReminder(reminder, now);
    const missed = due === null ? overdueSlotForReminder(reminder, now) : null;
    const slot = due ?? missed;
    if (slot === null) continue;

    const result = await deliverDueSlot(ctx, reminder, slot, now, enqueuePush, {
      missed: missed !== null,
    });
    if (result.delivered) {
      notified += 1;
      notifiedReminderIds.push(reminder._id);
    }
    if (result.pushEnqueued) pushed += 1;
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

  return { checked: reminders.length, notified, pushed, snoozedFired, notifiedReminderIds };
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
