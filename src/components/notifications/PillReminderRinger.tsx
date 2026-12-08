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
import { Bell, Check, Clock, Loader2, Square } from "lucide-react";
import { toast } from "sonner";
import { formatSlotTime } from "@/convex/pillScheduleCore";

type RingTarget = {
  reminderId: string;
  scheduledFor: number;
};

const RUNG_PREFIX = "kc-pill-rung:";
/** A notification older than this is history, not something to start ringing. */
const MAX_AGE_MS = 15 * 60 * 1000;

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
  const recordDose = useMutation(api.pillReminders.recordDose);
  const snoozeDose = useMutation(api.pillReminders.snoozeDose);

  const [target, setTarget] = useState<RingTarget | null>(null);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [busy, setBusy] = useState<"taken" | "snooze" | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const handledActions = useRef(new Set<string>());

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

  // ── Play the selected sound while the sheet is open ──
  useEffect(() => {
    if (!target || !ringtone?.src) return;
    let cancelled = false;
    const audio = new Audio(ringtone.src);
    audio.loop = true;
    audio.volume = 0.9;
    audioRef.current = audio;
    setSoundBlocked(false);
    audio
      .play()
      .then(() => {
        if (cancelled) audio.pause();
      })
      .catch(() => {
        // Autoplay policy: the customer must tap once to allow sound.
        if (!cancelled) setSoundBlocked(true);
      });
    return () => {
      cancelled = true;
      audio.pause();
      audioRef.current = null;
    };
  }, [ringtone?.src, target]);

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

  async function enableSound() {
    try {
      if (audioRef.current) {
        await audioRef.current.play();
        setSoundBlocked(false);
      }
    } catch {
      toast.error("This browser is blocking sound until you interact with the page.");
    }
  }

  if (!target) return null;

  const timeLabel =
    ringtone?.timezoneOffsetMinutes !== undefined
      ? formatSlotTime(target.scheduledFor, ringtone.timezoneOffsetMinutes)
      : null;

  return (
    <Dialog open onOpenChange={(open) => (!open ? setTarget(null) : undefined)}>
      <DialogContent className="sm:max-w-md">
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
            : "Ringing until you choose an action."}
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
            variant="ghost"
            className="gap-2 text-muted-foreground"
            onClick={() => setTarget(null)}
            disabled={busy !== null}
          >
            <Square className="size-4" /> Stop
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
