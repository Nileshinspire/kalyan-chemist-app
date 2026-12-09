import { getAuthUserId } from "@convex-dev/auth/server";
import { query, mutation, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import {
  localDayStartMs,
  nextDoseAfter,
  normalizeDateBoundary,
  normalizePillTimes,
  reminderCoversTimestamp,
  resolveSnoozeMinutes,
  slotsForLocalDay,
  todayDoseSlots,
  validateTimezoneOffset,
} from "./pillScheduleCore";
import {
  fileNameForMimeType,
  resolveRingtoneId,
  ringtoneById,
  validateRingtoneFile,
} from "./pillRingtoneCore";
import {
  deliverDueSlot,
  fireSnooze,
  PILL_MISSED_CATCHUP_MS,
  runDuePillReminders,
  type PillPushEnqueue,
} from "./pillReminderDispatchCore";

const HISTORY_LIMIT = 200;

async function requireUser(ctx: { auth: any }) {
  const userId = await getAuthUserId(ctx as any);
  if (userId === null) throw new Error("Not authenticated");
  return userId;
}

function cleanMedicineName(name: string): string {
  const value = (name ?? "").trim();
  if (value.length < 2 || value.length > 80) {
    throw new Error("Medicine name must be between 2 and 80 characters.");
  }
  return value;
}

async function validateMember(ctx: any, userId: any, memberId: any) {
  if (memberId === undefined || memberId === null) return undefined;
  const member = await ctx.db.get(memberId);
  if (!member || member.ownerId !== userId) {
    throw new Error("Family member not found.");
  }
  return member._id;
}

function cleanDoctorSchedule(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 200) {
    throw new Error("Doctor-prescribed schedule must be 200 characters or fewer.");
  }
  return trimmed;
}

/**
 * Validate the selected reminder sound. Built-in ids are whitelisted (an
 * unknown value falls back to the default instead of ringing silence) and a
 * custom upload is checked against the file Convex actually stored — size and
 * content type — not the values the browser claimed.
 */
async function resolveRingtoneSelection(
  ctx: any,
  input: { ringtoneId?: string | null; audioFileId?: any; audioFileName?: string | null },
) {
  const ringtoneId = resolveRingtoneId(input.ringtoneId);
  if (!input.audioFileId) {
    return { ringtoneId, audio: null as null | { fileId: any; fileName: string; mimeType: string } };
  }

  const metadata = await ctx.db.system.get(input.audioFileId);
  if (!metadata) {
    throw new Error("The audio upload did not complete. Please upload the file again.");
  }
  const validated = validateRingtoneFile({
    fileName: input.audioFileName || fileNameForMimeType(metadata.contentType),
    fileType: metadata.contentType,
    fileSize: metadata.size,
  });
  return {
    ringtoneId,
    audio: {
      fileId: input.audioFileId,
      fileName: validated.fileName,
      mimeType: validated.mimeType,
    },
  };
}

/** A dose that is taken/skipped, a schedule edit or a pause silences snoozes. */
async function cancelPendingSnoozes(ctx: any, reminderId: any, originalSlot?: number) {
  const rows = await ctx.db
    .query("pill_reminder_snoozes")
    .withIndex("by_reminder", (q: any) => q.eq("reminderId", reminderId))
    .collect();
  for (const row of rows) {
    if (row.status !== "pending") continue;
    if (originalSlot !== undefined && row.originalSlot !== originalSlot) continue;
    await ctx.db.patch(row._id, { status: "cancelled" });
  }
}

/** The one shared push enqueue path used by due doses and snoozes. */
function enqueuePillPush(ctx: any): PillPushEnqueue {
  return (request) =>
    ctx.scheduler.runAfter(0, internal.pushSubscriptions.enqueueEventPush, {
      userId: request.userId,
      kind: "pill_reminder" as const,
      dedupeKey: request.dedupeKey,
      title: request.title,
      body: request.body,
      url: request.url,
      tag: request.tag,
      pushType: request.pushType,
    });
}

/**
 * Book the exact-time run for this reminder's next dose.
 *
 * The every-minute cron is the safety net, not the clock: without this the
 * reminder would fire on the next cron tick, up to a minute or more late (and
 * before this fix, up to 15 minutes late). The scheduled run reschedules the
 * following dose itself, so a daily schedule keeps chaining without a cron.
 */
async function scheduleNextDose(ctx: any, reminder: any): Promise<number | null> {
  const next = nextDoseAfter(reminder, Date.now() + 500);
  if (next === null) return null;
  await ctx.scheduler.runAt(next, internal.pillReminders.fireDoseNow, {
    reminderId: reminder._id,
    scheduledFor: next,
  });
  return next;
}

/** What this reminder will actually play, owner-only. */
async function describeRingtone(ctx: any, reminder: any) {
  const builtin = ringtoneById(reminder.ringtoneId);
  let url: string | null = null;
  if (reminder.ringtoneAudioFileId) {
    try {
      url = await ctx.storage.getUrl(reminder.ringtoneAudioFileId);
    } catch {
      // A deleted upload must fall back to the built-in sound, not fail.
      url = null;
    }
  }
  return {
    kind: url ? ("custom" as const) : ("builtin" as const),
    builtinId: builtin.id,
    label: url ? reminder.ringtoneAudioFileName ?? builtin.label : builtin.label,
    src: url ?? builtin.src,
    hasCustomAudio: Boolean(reminder.ringtoneAudioFileId),
    fallbackToBuiltin: Boolean(reminder.ringtoneAudioFileId && !url),
    medicineName: reminder.medicineName,
    timezoneOffsetMinutes: reminder.timezoneOffsetMinutes,
  };
}

// ── List the signed-in customer's own pill reminders ──
export const list = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return [];

    const reminders = await ctx.db
      .query("pill_reminders")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();

    const now = Date.now();
    const members = await ctx.db
      .query("family_members")
      .withIndex("by_owner", (q: any) => q.eq("ownerId", userId))
      .collect();
    const memberMap = new Map(members.map((m: any) => [m._id as string, m]));

    return reminders
      .map((reminder) => ({
        ...reminder,
        memberName: reminder.memberId
          ? (memberMap.get(reminder.memberId as string) as any)?.name ?? "Family member"
          : null,
        todayDoses: todayDoseSlots(reminder, now),
      }))
      .sort((a, b) => b.createdAt - a.createdAt);
  },
});

// ── Create a reminder ──
export const create = mutation({
  args: {
    medicineName: v.string(),
    doctorSchedule: v.optional(v.string()),
    times: v.array(v.string()),
    startDate: v.number(),
    endDate: v.optional(v.number()),
    timezoneOffsetMinutes: v.number(),
    notes: v.optional(v.string()),
    memberId: v.optional(v.id("family_members")),
    ringtoneId: v.optional(v.string()),
    ringtoneAudioFileId: v.optional(v.id("_storage")),
    ringtoneAudioFileName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);

    const offset = validateTimezoneOffset(args.timezoneOffsetMinutes);
    const times = normalizePillTimes(args.times);
    const startDate = normalizeDateBoundary(args.startDate, offset);
    const endDate =
      args.endDate === undefined || args.endDate === null
        ? undefined
        : normalizeDateBoundary(args.endDate, offset);

    if (endDate !== undefined && endDate < startDate) {
      throw new Error("End date cannot be before the start date.");
    }

    const memberId = await validateMember(ctx, userId, args.memberId);
    const ringtone = await resolveRingtoneSelection(ctx, {
      ringtoneId: args.ringtoneId,
      audioFileId: args.ringtoneAudioFileId,
      audioFileName: args.ringtoneAudioFileName,
    });
    const now = Date.now();
    const id = await ctx.db.insert("pill_reminders", {
      userId,
      memberId,
      medicineName: cleanMedicineName(args.medicineName),
      doctorSchedule: cleanDoctorSchedule(args.doctorSchedule),
      times,
      startDate,
      endDate,
      timezoneOffsetMinutes: offset,
      isActive: true,
      notes: args.notes?.trim() || undefined,
      ringtoneId: ringtone.ringtoneId,
      ringtoneAudioFileId: ringtone.audio?.fileId,
      ringtoneAudioFileName: ringtone.audio?.fileName,
      ringtoneAudioMimeType: ringtone.audio?.mimeType,
      createdAt: now,
      updatedAt: now,
    });

    // Exact-time run for the first due dose (the cron stays as the fallback).
    const created = await ctx.db.get(id);
    if (created) await scheduleNextDose(ctx, created);

    return { success: true, id };
  },
});

// ── Edit / pause / resume a reminder (ownership enforced) ──
export const update = mutation({
  args: {
    reminderId: v.id("pill_reminders"),
    medicineName: v.optional(v.string()),
    doctorSchedule: v.optional(v.string()),
    times: v.optional(v.array(v.string())),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.union(v.number(), v.null())),
    isActive: v.optional(v.boolean()),
    notes: v.optional(v.string()),
    memberId: v.optional(v.union(v.id("family_members"), v.null())),
    ringtoneId: v.optional(v.string()),
    ringtoneAudioFileId: v.optional(v.union(v.id("_storage"), v.null())),
    ringtoneAudioFileName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);

    const reminder = await ctx.db.get(args.reminderId);
    // A reminder that belongs to another customer must look like it does not
    // exist, so one customer can never probe another's schedule.
    if (!reminder || reminder.userId !== userId) {
      throw new Error("Reminder not found");
    }

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    const previousAudioFileId = reminder.ringtoneAudioFileId;
    let nextAudioFileId: any = previousAudioFileId;

    if (args.ringtoneId !== undefined) {
      patch.ringtoneId = resolveRingtoneId(args.ringtoneId);
    }
    if (args.ringtoneAudioFileId !== undefined) {
      if (args.ringtoneAudioFileId === null) {
        nextAudioFileId = undefined;
        patch.ringtoneAudioFileId = undefined;
        patch.ringtoneAudioFileName = undefined;
        patch.ringtoneAudioMimeType = undefined;
      } else {
        const ringtone = await resolveRingtoneSelection(ctx, {
          ringtoneId: args.ringtoneId ?? reminder.ringtoneId,
          audioFileId: args.ringtoneAudioFileId,
          audioFileName: args.ringtoneAudioFileName,
        });
        nextAudioFileId = ringtone.audio!.fileId;
        patch.ringtoneAudioFileId = ringtone.audio!.fileId;
        patch.ringtoneAudioFileName = ringtone.audio!.fileName;
        patch.ringtoneAudioMimeType = ringtone.audio!.mimeType;
        patch.ringtoneId = ringtone.ringtoneId;
      }
    }

    if (args.medicineName !== undefined) {
      patch.medicineName = cleanMedicineName(args.medicineName);
    }
    if (args.doctorSchedule !== undefined) {
      patch.doctorSchedule = cleanDoctorSchedule(args.doctorSchedule);
    }
    if (args.times !== undefined) {
      patch.times = normalizePillTimes(args.times);
      // The schedule changed, so a slot already notified under the old times
      // must not block the new ones.
      patch.lastNotifiedSlot = undefined;
    }
    if (args.times !== undefined || args.isActive === false) {
      // Editing or pausing a schedule must also silence pending snoozes.
      await cancelPendingSnoozes(ctx, args.reminderId);
    }
    if (args.startDate !== undefined) {
      patch.startDate = normalizeDateBoundary(args.startDate, reminder.timezoneOffsetMinutes);
    }
    if (args.endDate !== undefined) {
      patch.endDate =
        args.endDate === null
          ? undefined
          : normalizeDateBoundary(args.endDate, reminder.timezoneOffsetMinutes);
    }
    if (args.notes !== undefined) {
      patch.notes = args.notes.trim() || undefined;
    }
    if (args.isActive !== undefined) {
      patch.isActive = args.isActive;
    }
    if (args.memberId !== undefined) {
      patch.memberId = await validateMember(ctx, userId, args.memberId);
    }

    const nextStart = (patch.startDate as number | undefined) ?? reminder.startDate;
    const nextEnd = (patch.endDate as number | undefined) ?? (args.endDate === null ? undefined : reminder.endDate);
    if (nextEnd !== undefined && nextEnd < nextStart) {
      throw new Error("End date cannot be before the start date.");
    }

    await ctx.db.patch(args.reminderId, patch);
    // Times, dates or the pause switch can all move the next dose, so the
    // exact-time run is booked again from the saved row.
    const updated = await ctx.db.get(args.reminderId);
    if (updated) await scheduleNextDose(ctx, updated);
    if (previousAudioFileId && previousAudioFileId !== nextAudioFileId) {
      try {
        await ctx.storage.delete(previousAudioFileId);
      } catch {
        // Replacing the sound must not fail because the old object expired.
      }
    }
    return { success: true };
  },
});

// ── Delete a reminder and its private history ──
export const remove = mutation({
  args: { reminderId: v.id("pill_reminders") },
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);

    const reminder = await ctx.db.get(args.reminderId);
    if (!reminder || reminder.userId !== userId) {
      throw new Error("Reminder not found");
    }

    const events = await ctx.db
      .query("pill_reminder_events")
      .withIndex("by_reminder", (q) => q.eq("reminderId", args.reminderId))
      .collect();
    for (const event of events) {
      if (event.userId === userId) await ctx.db.delete(event._id);
    }

    const snoozes = await ctx.db
      .query("pill_reminder_snoozes")
      .withIndex("by_reminder", (q: any) => q.eq("reminderId", args.reminderId))
      .collect();
    for (const snooze of snoozes) {
      if (snooze.userId === userId) await ctx.db.delete(snooze._id);
    }

    if (reminder.ringtoneAudioFileId) {
      try {
        await ctx.storage.delete(reminder.ringtoneAudioFileId);
      } catch {
        // The reminder is still removed if its audio was already gone.
      }
    }

    await ctx.db.delete(args.reminderId);
    return { success: true };
  },
});

// ── Taken / Skipped for one scheduled dose ──
export const recordDose = mutation({
  args: {
    reminderId: v.id("pill_reminders"),
    scheduledFor: v.number(),
    status: v.union(v.literal("taken"), v.literal("skipped")),
  },
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);

    const reminder = await ctx.db.get(args.reminderId);
    if (!reminder || reminder.userId !== userId) {
      throw new Error("Reminder not found");
    }

    // The slot must be one this reminder actually schedules. A dose can be
    // marked before its scheduled time (taken early), but only on the local
    // day it belongs to — doses further ahead stay untouched.
    if (!Number.isFinite(args.scheduledFor)) throw new Error("Invalid dose time");
    const todayStart = localDayStartMs(Date.now(), reminder.timezoneOffsetMinutes);
    if (args.scheduledFor >= todayStart + 24 * 60 * 60 * 1000) {
      throw new Error("This dose is scheduled for another day.");
    }
    const validSlots = slotsForLocalDay(reminder, args.scheduledFor);
    if (!validSlots.includes(args.scheduledFor)) {
      throw new Error("That dose does not match this reminder's schedule.");
    }
    if (args.scheduledFor < localDayStartMs(reminder.startDate, reminder.timezoneOffsetMinutes)) {
      throw new Error("That dose is before the reminder start date.");
    }

    const existing = await ctx.db
      .query("pill_reminder_events")
      .withIndex("by_reminder_slot", (q) =>
        q.eq("reminderId", args.reminderId).eq("scheduledFor", args.scheduledFor),
      )
      .first();

    if (existing) {
      if (existing.userId !== userId) throw new Error("Reminder not found");
      await ctx.db.patch(existing._id, {
        status: args.status,
        recordedAt: Date.now(),
      });
      // A recorded dose must stop ringing: drop any snooze for this slot.
      await cancelPendingSnoozes(ctx, args.reminderId, args.scheduledFor);
      return { success: true, id: existing._id, updated: true };
    }

    const id = await ctx.db.insert("pill_reminder_events", {
      userId,
      reminderId: args.reminderId,
      scheduledFor: args.scheduledFor,
      status: args.status,
      recordedAt: Date.now(),
    });
    await cancelPendingSnoozes(ctx, args.reminderId, args.scheduledFor);
    return { success: true, id, updated: false };
  },
});

// ── Private dose history (the customer's own events only) ──
export const history = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return [];

    const events = await ctx.db
      .query("pill_reminder_events")
      .withIndex("by_user_recorded", (q) => q.eq("userId", userId))
      .order("desc")
      .take(HISTORY_LIMIT);

    const reminderInfo = new Map<string, { name: string; offset: number }>();
    return Promise.all(
      events.map(async (event) => {
        const key = event.reminderId as unknown as string;
        if (!reminderInfo.has(key)) {
          const reminder = await ctx.db.get(event.reminderId);
          reminderInfo.set(key, {
            name: reminder?.medicineName ?? "Medicine",
            offset: reminder?.timezoneOffsetMinutes ?? -330,
          });
        }
        const info = reminderInfo.get(key)!;
        return {
          ...event,
          medicineName: info.name,
          timezoneOffsetMinutes: info.offset,
        };
      }),
    );
  },
});

// ── Private preview of the sound this reminder will play (owner only) ──
export const ringtoneFor = query({
  args: { reminderId: v.id("pill_reminders") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const reminder = await ctx.db.get(args.reminderId);
    // Another customer's reminder must look like it does not exist.
    if (!reminder || reminder.userId !== userId) return null;
    return await describeRingtone(ctx, reminder);
  },
});

/** Secure upload URL for custom reminder audio (signed-in customer only). */
export const generateRingtoneUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireUser(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

// ── Snooze one dose by N minutes (5–60, default 10) ──
export const snoozeDose = mutation({
  args: {
    reminderId: v.id("pill_reminders"),
    scheduledFor: v.number(),
    minutes: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);

    const reminder = await ctx.db.get(args.reminderId);
    if (!reminder || reminder.userId !== userId) {
      throw new Error("Reminder not found");
    }
    if (!reminder.isActive) throw new Error("This reminder is paused.");
    if (!Number.isFinite(args.scheduledFor)) throw new Error("Invalid dose time");

    const validSlots = slotsForLocalDay(reminder, args.scheduledFor);
    if (!validSlots.includes(args.scheduledFor)) {
      throw new Error("That dose does not match this reminder's schedule.");
    }

    const recorded = await ctx.db
      .query("pill_reminder_events")
      .withIndex("by_reminder_slot", (q) =>
        q.eq("reminderId", args.reminderId).eq("scheduledFor", args.scheduledFor),
      )
      .first();
    if (recorded) {
      throw new Error("This dose is already recorded as taken or skipped.");
    }

    // One pending snooze per dose: a second tap replaces the first.
    await cancelPendingSnoozes(ctx, args.reminderId, args.scheduledFor);

    const minutes = resolveSnoozeMinutes(args.minutes);
    const now = Date.now();
    const snoozedUntil = now + minutes * 60 * 1000;
    const snoozeId = await ctx.db.insert("pill_reminder_snoozes", {
      userId,
      reminderId: args.reminderId,
      originalSlot: args.scheduledFor,
      snoozedUntil,
      status: "pending",
      minutes,
      createdAt: now,
    });

    // Exact-time alert; the every-15-minutes cron is the durable fallback.
    await ctx.scheduler.runAfter(minutes * 60 * 1000, internal.pillReminders.fireSnoozeNow, {
      snoozeId,
    });

    return { success: true, snoozeId, snoozedUntil, minutes };
  },
});

/** Exact-time snooze runner. Idempotent through the snooze row status. */
export const fireSnoozeNow = internalMutation({
  args: { snoozeId: v.id("pill_reminder_snoozes") },
  handler: async (ctx, args) => {
    const snooze = await ctx.db.get(args.snoozeId);
    if (!snooze) return { result: "skipped" as const };
    const now = Date.now();
    if (snooze.snoozedUntil > now + 5_000) return { result: "skipped" as const };
    const result = await fireSnooze(ctx, snooze, now, enqueuePillPush(ctx));
    return { result };
  },
});

// ── Exact-time run for one scheduled dose ──
// The scheduler books this at the dose's own timestamp. It re-checks the saved
// schedule first, so an edited or paused reminder can never ring from a stale
// booking, and `deliverDueSlot` makes a cron run at the same moment harmless.
export const fireDoseNow = internalMutation({
  args: { reminderId: v.id("pill_reminders"), scheduledFor: v.number() },
  handler: async (ctx, args) => {
    const now = Date.now();
    const reminder = await ctx.db.get(args.reminderId);
    if (!reminder || !reminder.isActive) return { result: "paused" as const };
    if (!Number.isFinite(args.scheduledFor)) return { result: "skipped" as const };
    if (!reminderCoversTimestamp(reminder, args.scheduledFor)) {
      return { result: "out_of_window" as const };
    }
    // The customer may have edited the times after this run was booked.
    if (!slotsForLocalDay(reminder, args.scheduledFor).includes(args.scheduledFor)) {
      return { result: "stale" as const };
    }
    // A very late run (deployment, paused backend) is already covered by the
    // cron's missed-dose path; do not announce an old slot twice.
    if (now - args.scheduledFor > PILL_MISSED_CATCHUP_MS) {
      return { result: "expired" as const };
    }

    const result = await deliverDueSlot(
      ctx,
      reminder,
      args.scheduledFor,
      now,
      enqueuePillPush(ctx),
    );

    if (result.delivered) {
      const refreshed = await ctx.db.get(args.reminderId);
      if (refreshed) await scheduleNextDose(ctx, refreshed);
    }

    return { result: result.delivered ? ("notified" as const) : ("already" as const) };
  },
});

// ── Cron safety net: deliver each due dose exactly once ──
// Creates the in-app notification and enqueues the real device push through
// the shared pipeline. Runs every minute and is idempotent: `lastNotifiedSlot`,
// the recorded-dose history and snooze statuses make repeated runs no-ops.
export const processDue = internalMutation({
  args: {},
  handler: async (ctx) => {
    const result = await runDuePillReminders(ctx, Date.now(), enqueuePillPush(ctx));
    // Keep the exact-time chain alive even when the cron is the one that
    // delivered the dose (e.g. the scheduled run was lost by a deployment).
    for (const reminderId of result.notifiedReminderIds) {
      const reminder = await ctx.db.get(reminderId);
      if (reminder) await scheduleNextDose(ctx, reminder);
    }
    const { notifiedReminderIds: _ids, ...summary } = result;
    return summary;
  },
});
