import { describe, expect, it } from "vitest";
import {
  DEFAULT_RINGTONE_ID,
  MAX_RINGTONE_BYTES,
  BUILT_IN_RINGTONES,
  resolveRingtoneId,
  ringtoneLabelFor,
  validateRingtoneFile,
} from "@/convex/pillRingtoneCore";
import { resolveSnoozeMinutes } from "@/convex/pillScheduleCore";
import {
  deliverDueSlot,
  overdueSlotForReminder,
  runDuePillReminders,
  fireSnooze,
  PILL_MISSED_CATCHUP_MS,
} from "@/convex/pillReminderDispatchCore";

type Row = Record<string, any>;

/**
 * Minimal stand-in for the Convex db slice the reminder dispatcher uses:
 * get / insert / patch / query().withIndex(eq|lte).collect|first.
 */
function makeCtx(tables: Record<string, Row[]>) {
  let sequence = 0;
  const data: Record<string, Row[]> = Object.fromEntries(
    Object.entries(tables).map(([table, rows]) => [table, rows.map((row) => ({ ...row }))]),
  );

  const find = (id: string) => {
    for (const rows of Object.values(data)) {
      const row = rows.find((candidate) => candidate._id === id);
      if (row) return row;
    }
    return null;
  };

  const db = {
    get: async (id: string) => find(id),
    insert: async (table: string, doc: Row) => {
      const id = `${table}_${++sequence}`;
      data[table] ??= [];
      data[table].push({ _id: id, ...doc });
      return id;
    },
    patch: async (id: string, patch: Row) => {
      const row = find(id);
      if (!row) throw new Error(`missing row ${id}`);
      Object.assign(row, patch);
    },
    query: (table: string) => ({
      withIndex: (_name: string, build: (q: any) => any) => {
        const conditions: { field: string; value: unknown; op: "eq" | "lte" }[] = [];
        const q: any = {
          eq: (field: string, value: unknown) => {
            conditions.push({ field, value, op: "eq" });
            return q;
          },
          lte: (field: string, value: unknown) => {
            conditions.push({ field, value, op: "lte" });
            return q;
          },
        };
        build(q);
        const rows = () =>
          (data[table] ?? []).filter((row) =>
            conditions.every(({ field, value, op }) =>
              op === "eq"
                ? row[field] === value
                : Number(row[field]) <= Number(value),
            ),
          );
        return {
          collect: async () => rows(),
          first: async () => rows()[0] ?? null,
        };
      },
    }),
  };

  return { ctx: { db } as any, data };
}

const TZ = 0;
const START = Date.UTC(2026, 0, 1);

function reminder(overrides: Row = {}): Row {
  return {
    _id: "r1",
    userId: "u1",
    medicineName: "Metformin 500 mg",
    times: ["09:00"],
    startDate: START,
    timezoneOffsetMinutes: TZ,
    isActive: true,
    ringtoneId: "gentle",
    createdAt: START,
    updatedAt: START,
    ...overrides,
  };
}

const NOW = Date.UTC(2026, 0, 5, 9, 0, 30);

describe("pill reminder ringtones", () => {
  it("offers the built-in alarms with bundled audio", () => {
    expect(BUILT_IN_RINGTONES.map((ringtone) => ringtone.id)).toEqual([
      "classic",
      "gentle",
      "digital",
      "bell",
      "calm",
      "morning",
      "piano",
      "modern",
      "wake",
    ]);
    expect(BUILT_IN_RINGTONES.map((ringtone) => ringtone.label)).toEqual([
      "Classic Alarm",
      "Gentle Morning Alarm",
      "Soft Digital Alarm",
      "Premium Bell",
      "Calm Reminder",
      "Bright Morning Chime",
      "Soft Piano Reminder",
      "Modern Clock Alarm",
      "Pleasant Wake-up Tone",
    ]);
    for (const ringtone of BUILT_IN_RINGTONES) {
      expect(ringtone.src).toMatch(/^\/audio\/ringtones\/.+\.wav$/);
    }
  });

  it("ships every built-in tone as a loopable 8-second file", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    for (const ringtone of BUILT_IN_RINGTONES) {
      const file = resolve(process.cwd(), "public", ringtone.src.replace(/^\//, ""));
      const bytes = readFileSync(file);
      expect(bytes.subarray(0, 4).toString()).toBe("RIFF");
      const sampleRate = bytes.readUInt32LE(24);
      const dataBytes = bytes.readUInt32LE(40);
      const seconds = dataBytes / 2 / sampleRate;
      expect(seconds).toBeGreaterThanOrEqual(7.9);
      expect(seconds).toBeLessThanOrEqual(8.1);
    }
  });

  it("falls back to the default sound for unknown or missing ids", () => {
    expect(resolveRingtoneId(undefined)).toBe(DEFAULT_RINGTONE_ID);
    expect(resolveRingtoneId("does-not-exist")).toBe(DEFAULT_RINGTONE_ID);
    expect(resolveRingtoneId("bell")).toBe("bell");
    expect(resolveRingtoneId("piano")).toBe("piano");
    expect(ringtoneLabelFor({ ringtoneId: "calm" })).toBe("Calm Reminder");
    expect(ringtoneLabelFor({ ringtoneId: "wake" })).toBe("Pleasant Wake-up Tone");
    expect(ringtoneLabelFor({ ringtoneId: "calm", ringtoneAudioFileName: "my-alarm.mp3" })).toBe(
      "my-alarm.mp3",
    );
  });

  it("accepts supported audio and rejects wrong formats and oversized files", () => {
    expect(
      validateRingtoneFile({ fileName: "alarm.mp3", fileType: "audio/mpeg", fileSize: 1024 }),
    ).toMatchObject({ mimeType: "audio/mpeg" });
    expect(
      validateRingtoneFile({ fileName: "alarm.m4a", fileType: "audio/mp4", fileSize: 2048 }),
    ).toMatchObject({ fileName: "alarm.m4a" });

    expect(() =>
      validateRingtoneFile({ fileName: "note.txt", fileType: "text/plain", fileSize: 10 }),
    ).toThrow(/MP3, M4A, WAV or OGG/);
    expect(() =>
      validateRingtoneFile({ fileName: "alarm.mp3", fileType: "video/mp4", fileSize: 10 }),
    ).toThrow(/not a supported audio format/);
    expect(() =>
      validateRingtoneFile({
        fileName: "alarm.mp3",
        fileType: "audio/mpeg",
        fileSize: MAX_RINGTONE_BYTES + 1,
      }),
    ).toThrow(/2 MB or smaller/);
    expect(() =>
      validateRingtoneFile({ fileName: "alarm.wav", fileType: "audio/wav", fileSize: 0 }),
    ).toThrow(/empty/);
  });

  it("clamps snooze minutes into the supported range", () => {
    expect(resolveSnoozeMinutes(undefined)).toBe(10);
    expect(resolveSnoozeMinutes(480)).toBe(60);
    expect(resolveSnoozeMinutes(1)).toBe(5);
    expect(resolveSnoozeMinutes(20)).toBe(20);
  });
});

describe("pill reminder push dispatch", () => {
  it("delivers a due dose once through the shared push enqueue", async () => {
    const { ctx, data } = makeCtx({ pill_reminders: [reminder()], pill_reminder_events: [] });
    const pushes: any[] = [];

    const first = await runDuePillReminders(ctx, NOW, async (request) => {
      pushes.push(request);
    });

    expect(first.notified).toBe(1);
    expect(first.pushed).toBe(1);
    expect(pushes).toHaveLength(1);
    expect(pushes[0]).toMatchObject({
      dedupeKey: `pill:r1:${NOW - 30_000}`,
      pushType: "pill_reminder",
      tag: `pill:r1:${NOW - 30_000}`,
      url: `/account/pill-reminders?reminder=r1&dose=${NOW - 30_000}`,
    });

    const notification = data.notifications[0];
    expect(notification).toMatchObject({
      userId: "u1",
      title: "Pill reminder: Metformin 500 mg",
      link: `/account/pill-reminders?reminder=r1&dose=${NOW - 30_000}`,
    });
    expect(JSON.parse(notification.metadata)).toMatchObject({
      kind: "pill_reminder",
      pillReminderId: "r1",
      scheduledFor: NOW - 30_000,
    });

    // Repeated cron runs must not ring or notify again for the same slot.
    const second = await runDuePillReminders(ctx, NOW + 60_000, async (request) => {
      pushes.push(request);
    });
    expect(second.notified).toBe(0);
    expect(pushes).toHaveLength(1);
    expect(data.pill_reminders[0].lastNotifiedSlot).toBe(NOW - 30_000);
  });

  it("does not notify a dose the customer already recorded", async () => {
    const { ctx, data } = makeCtx({
      pill_reminders: [reminder()],
      pill_reminder_events: [
        { _id: "e1", userId: "u1", reminderId: "r1", scheduledFor: NOW - 30_000, status: "taken" },
      ],
    });
    const pushes: any[] = [];

    const result = await runDuePillReminders(ctx, NOW, async (request) => {
      pushes.push(request);
    });

    expect(result.notified).toBe(0);
    expect(pushes).toHaveLength(0);
    expect(data.notifications ?? []).toHaveLength(0);
  });

  it("delivers the same dose once even when the exact run and the cron both fire", async () => {
    const { ctx, data } = makeCtx({ pill_reminders: [reminder()], pill_reminder_events: [] });
    const pushes: any[] = [];
    const enqueue = async (request: any) => {
      pushes.push(request);
    };
    const slot = NOW - 30_000;

    const exact = await deliverDueSlot(ctx, data.pill_reminders[0], slot, NOW, enqueue);
    const cron = await runDuePillReminders(ctx, NOW + 40, enqueue);

    expect(exact.delivered).toBe(true);
    expect(cron.notified).toBe(0);
    expect(pushes).toHaveLength(1);
    expect(data.notifications).toHaveLength(1);
  });

  it("reports a dose that passed with no notification once, as a missed dose", async () => {
    // 09:00 dose, backend reachable again at 12:00: outside the notify window.
    const late = Date.UTC(2026, 0, 5, 12, 0, 0);
    const { ctx, data } = makeCtx({ pill_reminders: [reminder()], pill_reminder_events: [] });
    const pushes: any[] = [];
    const enqueue = async (request: any) => {
      pushes.push(request);
    };

    expect(overdueSlotForReminder(data.pill_reminders[0], late)).toBe(
      Date.UTC(2026, 0, 5, 9, 0, 0),
    );
    const first = await runDuePillReminders(ctx, late, enqueue);
    const second = await runDuePillReminders(ctx, late + 60_000, enqueue);

    expect(first.notified).toBe(1);
    expect(second.notified).toBe(0);
    expect(pushes).toHaveLength(1);
    expect(pushes[0].dedupeKey).toBe(`pill:r1:${Date.UTC(2026, 0, 5, 9, 0, 0)}:missed`);
    expect(pushes[0].body).toMatch(/^Missed reminder — it was 09:00/);
    expect(JSON.parse(data.notifications[0].metadata).missed).toBe(true);
  });

  it("does not report a dose as missed for a reminder created after it was due", async () => {
    const late = Date.UTC(2026, 0, 5, 12, 0, 0);
    const { ctx, data } = makeCtx({
      pill_reminders: [reminder({ createdAt: Date.UTC(2026, 0, 5, 10, 0, 0) })],
      pill_reminder_events: [],
    });
    const pushes: any[] = [];

    const result = await runDuePillReminders(ctx, late, async (request) => {
      pushes.push(request);
    });

    expect(result.notified).toBe(0);
    expect(pushes).toHaveLength(0);
  });

  it("stops catching up after the missed-dose limit", () => {
    const veryLate = Date.UTC(2026, 0, 5, 9, 0, 0) + PILL_MISSED_CATCHUP_MS + 60_000;
    const row = reminder();
    expect(overdueSlotForReminder(row, veryLate)).toBeNull();
  });

  it("fires a snoozed reminder once with its own tag and dedupe key", async () => {
    const originalSlot = NOW - 30 * 60 * 1000;
    const { ctx, data } = makeCtx({
      // 23:00 is not due at 09:00, so only the snooze can fire here.
      pill_reminders: [reminder({ times: ["23:00"] })],
      pill_reminder_events: [],
      pill_reminder_snoozes: [
        {
          _id: "s1",
          userId: "u1",
          reminderId: "r1",
          originalSlot,
          snoozedUntil: NOW - 1000,
          status: "pending",
          minutes: 10,
          createdAt: NOW - 20 * 60 * 1000,
        },
      ],
    });
    const pushes: any[] = [];

    const result = await runDuePillReminders(ctx, NOW, async (request) => {
      pushes.push(request);
    });

    expect(result.snoozedFired).toBe(1);
    expect(pushes).toHaveLength(1);
    expect(pushes[0]).toMatchObject({
      dedupeKey: "pill:snooze:s1",
      tag: `pill:r1:${originalSlot}:snooze`,
      pushType: "pill_reminder",
    });
    expect(data.pill_reminder_snoozes[0].status).toBe("fired");

    await runDuePillReminders(ctx, NOW + 60_000, async (request) => {
      pushes.push(request);
    });
    expect(pushes).toHaveLength(1);
  });

  it("cancels a snooze that the customer already took", async () => {
    const originalSlot = NOW - 30 * 60 * 1000;
    const { ctx, data } = makeCtx({
      pill_reminders: [reminder({ times: ["23:00"] })],
      pill_reminder_events: [
        { _id: "e1", userId: "u1", reminderId: "r1", scheduledFor: originalSlot, status: "taken" },
      ],
      pill_reminder_snoozes: [
        {
          _id: "s1",
          userId: "u1",
          reminderId: "r1",
          originalSlot,
          snoozedUntil: NOW - 1000,
          status: "pending",
          minutes: 10,
          createdAt: NOW,
        },
      ],
    });
    const pushes: any[] = [];

    const result = await runDuePillReminders(ctx, NOW, async (request) => {
      pushes.push(request);
    });

    expect(result.snoozedFired).toBe(0);
    expect(pushes).toHaveLength(0);
    expect(data.pill_reminder_snoozes[0].status).toBe("cancelled");
  });

  it("cancels a snooze for a paused or deleted medicine", async () => {
    const { ctx, data } = makeCtx({
      pill_reminders: [reminder({ times: ["23:00"], isActive: false })],
      pill_reminder_events: [],
      pill_reminder_snoozes: [
        {
          _id: "s1",
          userId: "u1",
          reminderId: "r1",
          originalSlot: NOW - 30 * 60 * 1000,
          snoozedUntil: NOW - 1000,
          status: "pending",
          minutes: 10,
          createdAt: NOW,
        },
      ],
    });

    const outcome = await fireSnooze(ctx, data.pill_reminder_snoozes[0], NOW, async () => {});
    expect(outcome).toBe("cancelled");
    expect(data.pill_reminder_snoozes[0].status).toBe("cancelled");
  });

  it("does not ring a snooze twice when the scheduler and cron both run", async () => {
    const { ctx, data } = makeCtx({
      pill_reminders: [reminder({ times: ["23:00"] })],
      pill_reminder_events: [],
      pill_reminder_snoozes: [
        {
          _id: "s1",
          userId: "u1",
          reminderId: "r1",
          originalSlot: NOW - 30 * 60 * 1000,
          snoozedUntil: NOW - 1000,
          status: "pending",
          minutes: 10,
          createdAt: NOW,
        },
      ],
    });
    const pushes: any[] = [];
    const enqueue = async (request: any) => {
      pushes.push(request);
    };

    const first = await fireSnooze(ctx, data.pill_reminder_snoozes[0], NOW, enqueue);
    const second = await fireSnooze(ctx, data.pill_reminder_snoozes[0], NOW, enqueue);

    expect(first).toBe("fired");
    expect(second).toBe("skipped");
    expect(pushes).toHaveLength(1);
  });
});
