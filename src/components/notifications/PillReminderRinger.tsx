import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Bell, Check, Clock, Loader2, SkipForward, Square } from "lucide-react";
import { toast } from "sonner";
import { formatSlotTime, todayDoseSlots } from "@/convex/pillScheduleCore";
import { resumePillAlarm, startPillAlarm, stopPillAlarm } from "@/lib/pillAlarm";

type RingTarget = {
  reminderId: string;
  scheduledFor: number;
};

const RUNG_PREFIX = "kc-pill-rung:";
/** A notification older than this is history, not something to start ringing. */
const MAX_AGE_MS = 15 * 60 * 1000;
/** How often the open app compares the saved schedule with the clock. */
const SCHEDULE_TICK_MS = 15 * 1000;

function rungKey(target: RingTarget) {
  return `${RUNG_PREFIX}${target.reminderId}:${target.scheduledFor}`;
}

function alreadyRung(target: RingTarget): boolean {
  try {
    return Boolean(localStorage.getItem(rungKey(target)));
  } catch {
    return false;
  }
}

function rememberRung(target: RingTarget) {
  try {
    localStorage.setItem(rungKey(target), String(Date.now()));
  } catch {
    // Private mode: ringing still works, it just cannot be de-duplicated.
  }
}

/** Reads reminder/dose out of an absolute HashRouter push URL. */
function targetFromPushUrl(rawUrl: string): RingTarget | null {
  if (!rawUrl) return null;
  const hashIndex = rawUrl.indexOf("#");
  const route = hashIndex >= 0 ? rawUrl.slice(hashIndex + 1) : rawUrl;
  const queryIndex = route.indexOf("?");
  if (queryIndex < 0) return null;
  const params = new URLSearchParams(route.slice(queryIndex + 1));
  const reminderId = params.get("reminder");
  const scheduledFor = Number(params.get("dose"));
  if (!reminderId || !Number.isFinite(scheduledFor)) return null;
  return { reminderId, scheduledFor };
}

/**
 * Rings the medicine's own sound while the PWA is open and shows the Taken /
 * Snooze / Stop actions. Mounted once globally so a reminder reaches the
 * customer on whatever page they are using — including when the push arrived
 * with the tab closed and the click just opened the app.
 *
 * Custom audio can only play in an open page; a closed app gets the operating
 * system's notification sound, which no website can replace.
 */
export default function PillReminderRinger() {
  const location = useLocation();
  const navigate = useNavigate();
  const notifications = useQuery(api.notifications.list, {});
  const reminders = useQuery(api.pillReminders.list, {});
  const doseHistory = useQuery(api.pillReminders.history, {});
  const recordDose = useMutation(api.pillReminders.recordDose);
  const snoozeDose = useMutation(api.pillReminders.snoozeDose);

  const [target, setTarget] = useState<RingTarget | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [busy, setBusy] = useState<"taken" | "snooze" | "skip" | null>(null);
  const handledActions = useRef(new Set<string>());
  const alarmKey = target ? `${target.reminderId}:${target.scheduledFor}` : null;

  const ringtone = useQuery(
    api.pillReminders.ringtoneFor,
    target ? { reminderId: target.reminderId as Id<"pill_reminders"> } : "skip",
  );

  // ── Deep link from a notification: ?reminder=…&dose=…[&action=taken] ──
  const params = new URLSearchParams(location.search);
  const reminderParam = params.get("reminder");
  const doseParam = params.get("dose");
  const actionParam = params.get("action");

  const clearQuery = useCallback(() => {
    if (!reminderParam && !doseParam && !actionParam) return;
    navigate({ pathname: location.pathname, search: "" }, { replace: true });
  }, [actionParam, doseParam, location.pathname, navigate, reminderParam]);

  useEffect(() => {
    if (!reminderParam || !doseParam) return;
    const scheduledFor = Number(doseParam);
    if (!Number.isFinite(scheduledFor)) return;
    const next = { reminderId: reminderParam, scheduledFor };

    if (actionParam === "taken" || actionParam === "snooze") {
      const actionKey = `${actionParam}:${rungKey(next)}`;
      if (handledActions.current.has(actionKey)) return;
      handledActions.current.add(actionKey);
      rememberRung(next);
      (async () => {
        try {
          if (actionParam === "taken") {
            await recordDose({
              reminderId: next.reminderId as Id<"pill_reminders">,
              scheduledFor,
              status: "taken",
            });
            toast.success("Marked as taken");
          } else {
            const result = await snoozeDose({
              reminderId: next.reminderId as Id<"pill_reminders">,
              scheduledFor,
              minutes: 10,
            });
            toast.success(`Snoozed for ${result?.minutes ?? 10} minutes`);
          }
        } catch (error: any) {
          toast.error(error?.message ?? "Could not update this dose");
        } finally {
          clearQuery();
        }
      })();
      return;
    }

    setTarget((current) => current ?? next);
    rememberRung(next);
  }, [actionParam, clearQuery, doseParam, recordDose, reminderParam, snoozeDose]);

  // ── Push arrived while the app is open: ring immediately ──
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data || {};
      if (data.type === "KC_PILL_REMINDER_STOP") {
        setTarget(null);
        return;
      }
      if (data.type !== "KC_PILL_REMINDER_PUSH") return;
      const next = targetFromPushUrl(String(data.payload?.url ?? ""));
      if (!next || alreadyRung(next)) return;
      rememberRung(next);
      setTarget(next);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  // ── The open app rings on its own clock, not on push latency ──
  // The backend books every dose at its exact timestamp, but a push can still
  // arrive a few seconds late (or not at all on a device whose notifications
  // are off). While this page is open the saved schedule is the source of
  // truth, so the selected sound starts at the configured minute.
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), SCHEDULE_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (target || !reminders || !doseHistory) return;
    const recorded = new Set(
      doseHistory.map((event: any) => `${event.reminderId}:${event.scheduledFor}`),
    );
    for (const reminder of reminders as any[]) {
      if (!reminder.isActive) continue;
      for (const dose of todayDoseSlots(reminder, clock)) {
        // Only a dose that is due and still unhandled: never ring ahead, never
        // ring an old one, and never ring what Taken/Skipped already covers.
        if (dose.scheduledFor > clock) continue;
        if (clock - dose.scheduledFor > MAX_AGE_MS) continue;
        const key = `${reminder._id}:${dose.scheduledFor}`;
        if (recorded.has(key)) continue;
        const next = { reminderId: String(reminder._id), scheduledFor: dose.scheduledFor };
        if (alreadyRung(next)) continue;
        rememberRung(next);
        setTarget(next);
        return;
      }
    }
  }, [clock, doseHistory, reminders, target]);

  // ── Fallback: a reminder stored while the customer was on another page ──
  useEffect(() => {
    if (!notifications || target) return;
    const now = Date.now();
    for (const notification of notifications) {
      if (now - notification.createdAt > MAX_AGE_MS) continue;
      let metadata: any = null;
      try {
        metadata = JSON.parse(notification.metadata ?? "{}");
      } catch {
        continue;
      }
      if (metadata?.kind !== "pill_reminder") continue;
      const next = {
        reminderId: String(metadata.pillReminderId),
        scheduledFor: Number(metadata.scheduledFor),
      };
      if (!next.reminderId || !Number.isFinite(next.scheduledFor)) continue;
      if (alreadyRung(next)) continue;
      rememberRung(next);
      setTarget(next);
      return;
    }
  }, [notifications, target]);

  // ── Ring the selected sound until the customer handles this dose ──
  // Playback lives in the alarm engine rather than in this effect, so a render,
  // a route change or a query update can never silence a ringing dose. The
  // engine restarts the tone at every file boundary (a plain `loop` flag can be
  // dropped by mobile browsers) and after any unintended pause, and it keeps a
  // single audio instance for each reminder.
  useEffect(() => {
    if (!alarmKey || !ringtone?.src) return;
    startPillAlarm({
      key: alarmKey,
      src: ringtone.src,
      onBlocked: () => setSoundBlocked(true),
      onPlaying: () => setSoundBlocked(false),
    });
    return () => stopPillAlarm(alarmKey);
  }, [alarmKey, ringtone?.src]);

  // Signing out or unmounting the app must not leave a tone running.
  useEffect(() => () => stopPillAlarm(), []);

  async function markTaken() {
    if (!target) return;
    setBusy("taken");
    try {
      await recordDose({
        reminderId: target.reminderId as Id<"pill_reminders">,
        scheduledFor: target.scheduledFor,
        status: "taken",
      });
      toast.success("Marked as taken");
      setTarget(null);
    } catch (error: any) {
      toast.error(error?.message ?? "Could not record this dose");
    } finally {
      setBusy(null);
    }
  }

  async function snooze(minutes: number) {
    if (!target) return;
    setBusy("snooze");
    try {
      const result = await snoozeDose({
        reminderId: target.reminderId as Id<"pill_reminders">,
        scheduledFor: target.scheduledFor,
        minutes,
      });
      toast.success(`Snoozed for ${result?.minutes ?? minutes} minutes`);
      setTarget(null);
    } catch (error: any) {
      toast.error(error?.message ?? "Could not snooze this dose");
    } finally {
      setBusy(null);
    }
  }

  async function skipDose() {
    if (!target) return;
    setBusy("skip");
    try {
      await recordDose({
        reminderId: target.reminderId as Id<"pill_reminders">,
        scheduledFor: target.scheduledFor,
        status: "skipped",
      });
      toast.success("Marked as skipped");
      setTarget(null);
    } catch (error: any) {
      toast.error(error?.message ?? "Could not skip this dose");
    } finally {
      setBusy(null);
    }
  }

  async function enableSound() {
    const started = await resumePillAlarm();
    if (started) setSoundBlocked(false);
    else toast.error("This browser is blocking sound until you interact with the page.");
  }

  if (!target) return null;

  const timeLabel =
    ringtone?.timezoneOffsetMinutes !== undefined
      ? formatSlotTime(target.scheduledFor, ringtone.timezoneOffsetMinutes)
      : null;

  return (
    <Dialog open onOpenChange={(open) => (!open ? setTarget(null) : undefined)}>
      {/* Closing the sheet is the only way to silence the alarm, so it must be
          an explicit Stop — never a stray tap outside or a Back key. */}
      <DialogContent
        className="sm:max-w-md"
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bell className="size-5 animate-pulse text-primary" />
            {ringtone?.medicineName ?? "Pill reminder"}
          </DialogTitle>
          <DialogDescription>
            {timeLabel ? `Scheduled for ${timeLabel}. ` : ""}
            {ringtone?.label ? `Sound: ${ringtone.label}.` : ""}
          </DialogDescription>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">
          {soundBlocked
            ? "Your browser blocked the ringtone. Tap below to play it, or use the buttons to record this dose."
            : "Ringing continuously until you choose Taken, Snooze, Skip or Stop."}
        </p>

        {soundBlocked && (
          <Button variant="outline" className="gap-2" onClick={enableSound}>
            <Bell className="size-4" /> Play ringtone
          </Button>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Button
            className="gap-2 gradient-primary text-white"
            onClick={markTaken}
            disabled={busy !== null}
          >
            {busy === "taken" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Check className="size-4" />
            )}
            Taken
          </Button>
          <Button
            variant="outline"
            className="gap-2"
            onClick={() => snooze(10)}
            disabled={busy !== null}
          >
            {busy === "snooze" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Clock className="size-4" />
            )}
            Snooze 10 min
          </Button>
          <Button
            variant="outline"
            className="gap-2"
            onClick={() => snooze(30)}
            disabled={busy !== null}
          >
            <Clock className="size-4" /> Snooze 30 min
          </Button>
          <Button
            variant="outline"
            className="gap-2"
            onClick={skipDose}
            disabled={busy !== null}
          >
            {busy === "skip" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <SkipForward className="size-4" />
            )}
            Skip
          </Button>
          <Button
            variant="ghost"
            className="col-span-2 gap-2 text-muted-foreground"
            onClick={() => setTarget(null)}
            disabled={busy !== null}
          >
            <Square className="size-4" /> Stop the sound
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
