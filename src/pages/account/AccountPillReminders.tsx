import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { motion } from "framer-motion";
import {
  AlertCircle,
  Check,
  Clock,
  Info,
  Loader2,
  Music,
  Pencil,
  Pill,
  Play,
  Plus,
  SkipForward,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  todayDoseSlots,
  nextDoseAfter,
  formatSlotTime,
  localDayStartMs,
} from "@/convex/pillScheduleCore";
import {
  BUILT_IN_RINGTONES,
  DEFAULT_RINGTONE_ID,
  ringtoneById,
  ringtoneLabelFor,
  validateRingtoneFile,
} from "@/convex/pillRingtoneCore";
import { usePushNotifications } from "@/hooks/usePushNotifications";

const MAX_TIMES = 6;

type Reminder = {
  _id: Id<"pill_reminders">;
  memberId?: Id<"family_members">;
  memberName?: string | null;
  medicineName: string;
  doctorSchedule?: string;
  times: string[];
  startDate: number;
  endDate?: number;
  timezoneOffsetMinutes: number;
  isActive: boolean;
  ringtoneId?: string;
  ringtoneAudioFileName?: string;
  createdAt: number;
};

type EventRow = {
  _id: string;
  reminderId: string;
  scheduledFor: number;
  status: "taken" | "skipped";
  recordedAt: number;
  medicineName: string;
  timezoneOffsetMinutes: number;
};

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function todayInputValue() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** yyyy-mm-dd interpreted as local midnight in the reminder's UTC offset. */
function inputToTimestamp(value: string, offsetMinutes: number): number {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year, month - 1, day) + offsetMinutes * 60 * 1000;
}

function timestampToInput(value: number, offsetMinutes: number): string {
  const d = new Date(value - offsetMinutes * 60 * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function formatDate(value: number, offsetMinutes: number) {
  return new Date(value - offsetMinutes * 60 * 1000).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function to12Hour(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${pad(minute)} ${suffix}`;
}

type FormState = {
  memberId: string;
  medicineName: string;
  doctorSchedule: string;
  times: string[];
  startDate: string;
  endDate: string;
  ringtoneId: string;
  /**
   * undefined = keep the saved audio as it is, null = remove it,
   * object = a newly uploaded file waiting to be saved with the reminder.
   */
  audio: { fileId: string; fileName: string; previewUrl: string } | null | undefined;
};

const EMPTY_FORM = (memberId = ""): FormState => ({
  memberId,
  medicineName: "",
  doctorSchedule: "",
  times: ["09:00"],
  startDate: todayInputValue(),
  endDate: "",
  ringtoneId: DEFAULT_RINGTONE_ID,
  audio: undefined,
});

export default function AccountPillReminders() {
  const [searchParams] = useSearchParams();
  const reminders = useQuery(api.pillReminders.list, {});
  const history = useQuery(api.pillReminders.history, {});
  const familyMembers = useQuery(api.familyHealth.list);
  const createReminder = useMutation(api.pillReminders.create);
  const updateReminder = useMutation(api.pillReminders.update);
  const removeReminder = useMutation(api.pillReminders.remove);
  const recordDose = useMutation(api.pillReminders.recordDose);
  const snoozeDose = useMutation(api.pillReminders.snoozeDose);
  const generateRingtoneUploadUrl = useMutation(api.pillReminders.generateRingtoneUploadUrl);
  // Reminders outside the app are push notifications, so the customer must be
  // told when this device cannot receive them.
  const push = usePushNotifications();

  const [now, setNow] = useState(() => Date.now());
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Reminder | null>(null);
  // Sound of the reminder being edited (custom uploads need a signed URL).
  const editingRingtone = useQuery(
    api.pillReminders.ringtoneFor,
    editing ? { reminderId: editing._id } : "skip",
  );
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Reminder | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [recordingKey, setRecordingKey] = useState<string | null>(null);
  const [snoozingKey, setSnoozingKey] = useState<string | null>(null);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Keep "today" and due states current without refetching the schedule.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const eventMap = useMemo(() => {
    const map = new Map<string, EventRow>();
    for (const event of (history ?? []) as unknown as EventRow[]) {
      map.set(`${event.reminderId}:${event.scheduledFor}`, event);
    }
    return map;
  }, [history]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM(searchParams.get("member") ?? ""));
    setDialogOpen(true);
  }

  function openEdit(reminder: Reminder) {
    setEditing(reminder);
    setForm({
      memberId: reminder.memberId ?? "",
      medicineName: reminder.medicineName,
      doctorSchedule: reminder.doctorSchedule ?? "",
      times: reminder.times.length > 0 ? reminder.times : ["09:00"],
      startDate: timestampToInput(reminder.startDate, reminder.timezoneOffsetMinutes),
      endDate:
        reminder.endDate !== undefined
          ? timestampToInput(reminder.endDate, reminder.timezoneOffsetMinutes)
          : "",
      ringtoneId: reminder.ringtoneId ?? DEFAULT_RINGTONE_ID,
      audio: undefined,
    });
    setDialogOpen(true);
  }

  function stopPreview() {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    setPreviewing(null);
  }

  /** Preview is client-side only; nothing is saved until the reminder is saved. */
  function previewSound(key: string, src: string | null | undefined) {
    if (!src) {
      toast.error("That sound is not available on this device.");
      return;
    }
    if (previewing === key) {
      stopPreview();
      return;
    }
    stopPreview();
    const audio = new Audio(src);
    audio.onended = () => {
      previewAudioRef.current = null;
      setPreviewing(null);
    };
    audio
      .play()
      .then(() => {
        previewAudioRef.current = audio;
        setPreviewing(key);
      })
      .catch(() =>
        toast.error("This browser blocked the preview. Tap the play button again."),
      );
  }

  async function handleAudioUpload(file: File) {
    try {
      // Same limits the backend enforces, checked before a byte is uploaded.
      const validated = validateRingtoneFile({
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
      });
      setUploadingAudio(true);
      const uploadUrl = await generateRingtoneUploadUrl({});
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": validated.mimeType },
        body: file,
      });
      if (!response.ok) throw new Error("The audio upload failed. Please try again.");
      const { storageId } = (await response.json()) as { storageId: string };
      const previewUrl = URL.createObjectURL(file);
      setForm((prev) => {
        if (prev.audio?.previewUrl) URL.revokeObjectURL(prev.audio.previewUrl);
        return {
          ...prev,
          audio: { fileId: storageId, fileName: validated.fileName, previewUrl },
        };
      });
      toast.success("Audio uploaded — save the reminder to use it");
    } catch (error: any) {
      toast.error(error?.message ?? "Could not upload that audio file");
    } finally {
      setUploadingAudio(false);
    }
  }

  async function handleSave() {
    if (form.medicineName.trim().length < 2) {
      toast.error("Enter the medicine name as written on your prescription.");
      return;
    }
    if (form.times.length === 0) {
      toast.error("Add at least one reminder time.");
      return;
    }
    if (new Set(form.times).size !== form.times.length) {
      toast.error("Each reminder time must be different.");
      return;
    }
    if (form.endDate && form.endDate < form.startDate) {
      toast.error("End date cannot be before the start date.");
      return;
    }

    setSaving(true);
    try {
      // Editing keeps the reminder's original timezone so its existing slots do
      // not move if the customer is travelling.
      const offset = editing
        ? editing.timezoneOffsetMinutes
        : new Date().getTimezoneOffset();
      const startDate = inputToTimestamp(form.startDate, offset);
      const endDate = form.endDate ? inputToTimestamp(form.endDate, offset) : null;

      if (editing) {
        await updateReminder({
          reminderId: editing._id,
          medicineName: form.medicineName.trim(),
          doctorSchedule: form.doctorSchedule.trim(),
          times: form.times,
          startDate,
          endDate,
          memberId: form.memberId
            ? (form.memberId as Id<"family_members">)
            : null,
          ringtoneId: form.ringtoneId,
          // `undefined` keeps the saved audio; `null` removes it.
          ...(form.audio === undefined
            ? {}
            : {
                ringtoneAudioFileId: form.audio ? (form.audio.fileId as any) : null,
                ringtoneAudioFileName: form.audio?.fileName,
              }),
        });
        toast.success("Pill reminder updated");
      } else {
        await createReminder({
          medicineName: form.medicineName.trim(),
          doctorSchedule: form.doctorSchedule.trim() || undefined,
          times: form.times,
          startDate,
          endDate: endDate ?? undefined,
          timezoneOffsetMinutes: offset,
          memberId: form.memberId
            ? (form.memberId as Id<"family_members">)
            : undefined,
          ringtoneId: form.ringtoneId,
          ringtoneAudioFileId: form.audio ? (form.audio.fileId as any) : undefined,
          ringtoneAudioFileName: form.audio?.fileName,
        });
        toast.success("Pill reminder created");
      }
      stopPreview();
      if (form.audio?.previewUrl) URL.revokeObjectURL(form.audio.previewUrl);
      setDialogOpen(false);
    } catch (error: any) {
      toast.error(error?.message ?? "Could not save the reminder");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(reminder: Reminder, active: boolean) {
    setTogglingId(reminder._id);
    try {
      await updateReminder({ reminderId: reminder._id, isActive: active });
      toast.success(active ? "Reminder resumed" : "Reminder paused");
    } catch (error: any) {
      toast.error(error?.message ?? "Could not update the reminder");
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await removeReminder({ reminderId: deleteTarget._id });
      toast.success("Pill reminder deleted");
      setDeleteTarget(null);
    } catch (error: any) {
      toast.error(error?.message ?? "Could not delete the reminder");
    } finally {
      setDeleting(false);
    }
  }

  async function handleSnooze(reminder: Reminder, scheduledFor: number) {
    const key = `${reminder._id}:${scheduledFor}`;
    setSnoozingKey(key);
    try {
      const result = await snoozeDose({
        reminderId: reminder._id,
        scheduledFor,
        minutes: 10,
      });
      toast.success(`Snoozed for ${result?.minutes ?? 10} minutes`);
    } catch (error: any) {
      toast.error(error?.message ?? "Could not snooze this dose");
    } finally {
      setSnoozingKey(null);
    }
  }

  async function handleDose(
    reminder: Reminder,
    scheduledFor: number,
    status: "taken" | "skipped",
  ) {
    const key = `${reminder._id}:${scheduledFor}:${status}`;
    setRecordingKey(key);
    try {
      await recordDose({ reminderId: reminder._id, scheduledFor, status });
      toast.success(status === "taken" ? "Marked as taken" : "Marked as skipped");
    } catch (error: any) {
      toast.error(error?.message ?? "Could not record this dose");
    } finally {
      setRecordingKey(null);
    }
  }

  if (reminders === undefined) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-foreground">Pill Reminders</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Keep your medicine schedule in one place, private to your account.
          </p>
        </div>
        <Button className="gap-2 gradient-primary text-white" onClick={openCreate}>
          <Plus className="size-4" /> Add medicine
        </Button>
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-border/60 bg-muted/40 px-3 py-2.5">
        <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Enter the medicine and times exactly as your doctor prescribed them — we never
          suggest a medicine, dose or frequency. Reminders arrive as real push
          notifications on devices that allowed them, even with the tab closed on
          supported browsers. While Kalyan Chemist is open, the ringtone keeps looping
          until you choose Taken, Snooze, Skip or Stop; when the app is closed, your phone
          plays its normal notification sound.
        </p>
      </div>

      {push.status === "denied" && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-700" />
          <p className="text-xs leading-relaxed text-amber-900">
            Notifications are blocked for this site, so reminders cannot reach your
            notification panel. Allow notifications for Kalyan Chemist in your browser
            settings. The in-app alarm still works while this page is open.
          </p>
        </div>
      )}
      {(push.status === "off" || push.status === "unconfigured") && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-700" />
            <p className="text-xs leading-relaxed text-amber-900">
              {push.status === "off"
                ? "Notifications are off on this device, so a reminder only rings here while the app is open. Turn them on to get reminders when the app is closed."
                : "Push notifications are not configured on the server yet, so reminders only ring while the app is open."}
            </p>
          </div>
          {push.status === "off" && (
            <Button
              size="sm"
              variant="outline"
              disabled={push.busy}
              onClick={() => push.enable()}
            >
              {push.busy ? <Loader2 className="size-3.5 animate-spin" /> : "Turn on"}
            </Button>
          )}
        </div>
      )}
      {push.status === "unsupported" && (
        <div className="flex items-start gap-2 rounded-xl border border-border/60 bg-muted/40 px-3 py-2.5">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p className="text-xs leading-relaxed text-muted-foreground">
            This browser cannot receive push notifications. On iPhone, add Kalyan Chemist
            to the Home Screen first (iOS 16.4 or newer). The in-app alarm still works.
          </p>
        </div>
      )}

      {reminders.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-14 text-center">
            <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-muted/50">
              <Pill className="size-6 text-muted-foreground/50" />
            </div>
            <h3 className="text-base font-semibold text-foreground">No pill reminders yet</h3>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
              Add a medicine from your prescription and choose the times you were told
              to take it.
            </p>
            <Button className="mt-4 gap-2" variant="outline" onClick={openCreate}>
              <Plus className="size-4" /> Add your first medicine
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {reminders.map((reminder) => {
            const doses = todayDoseSlots(reminder, now);
            const nextDose = nextDoseAfter(reminder, now);
            const todayStart = localDayStartMs(now, reminder.timezoneOffsetMinutes);
            const windowEnded =
              reminder.endDate !== undefined &&
              todayStart > localDayStartMs(reminder.endDate, reminder.timezoneOffsetMinutes);

            return (
              <Card key={reminder._id} className="border-border/60">
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                        {reminder.medicineName}
                        {!reminder.isActive && (
                          <Badge variant="secondary" className="text-[10px]">
                            Paused
                          </Badge>
                        )}
                        {windowEnded && (
                          <Badge variant="outline" className="text-[10px]">
                            Schedule ended
                          </Badge>
                        )}
                      </CardTitle>
                      {reminder.memberName && (
                        <Badge variant="outline" className="mt-1 text-[10px]">
                          For {reminder.memberName}
                        </Badge>
                      )}
                      {reminder.doctorSchedule ? (
                        <CardDescription className="mt-1">
                          {reminder.doctorSchedule}
                        </CardDescription>
                      ) : null}
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatDate(reminder.startDate, reminder.timezoneOffsetMinutes)} —{" "}
                        {reminder.endDate !== undefined
                          ? formatDate(reminder.endDate, reminder.timezoneOffsetMinutes)
                          : "Ongoing"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-muted-foreground">
                          {reminder.isActive ? "Active" : "Paused"}
                        </span>
                        {togglingId === reminder._id ? (
                          <Loader2 className="size-4 animate-spin text-muted-foreground" />
                        ) : (
                          <Switch
                            checked={reminder.isActive}
                            onCheckedChange={(checked) => handleToggle(reminder, checked)}
                            aria-label={`Pause ${reminder.medicineName}`}
                          />
                        )}
                      </div>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Edit reminder"
                        onClick={() => openEdit(reminder)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Delete reminder"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => setDeleteTarget(reminder)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {reminder.times.map((time) => (
                      <span
                        key={time}
                        className="rounded-full bg-primary/[0.07] px-2.5 py-1 text-[11px] font-medium text-primary"
                      >
                        {to12Hour(time)}
                      </span>
                    ))}
                    <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Music className="size-3" />
                      {ringtoneLabelFor({
                        ringtoneId: reminder.ringtoneId,
                        ringtoneAudioFileName: reminder.ringtoneAudioFileName,
                      })}
                    </span>
                  </div>

                  {reminder.isActive && (
                    <div className="rounded-xl border border-border/50 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-foreground">Today</p>
                        {nextDose && (
                          <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                            <Clock className="size-3" />
                            Next {formatSlotTime(nextDose, reminder.timezoneOffsetMinutes)}
                          </p>
                        )}
                      </div>
                      {doses.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          This schedule is not active today.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {doses.map((dose) => {
                            const event = eventMap.get(`${reminder._id}:${dose.scheduledFor}`);
                            return (
                              <div
                                key={dose.scheduledFor}
                                className="flex flex-wrap items-center justify-between gap-2"
                              >
                                <span className="text-sm text-foreground">
                                  {to12Hour(dose.time)}
                                </span>
                                {event ? (
                                  <Badge
                                    variant="secondary"
                                    className={`gap-1 text-[10px] ${
                                      event.status === "taken"
                                        ? "text-emerald-700"
                                        : "text-amber-700"
                                    }`}
                                  >
                                    {event.status === "taken" ? (
                                      <Check className="size-3" />
                                    ) : (
                                      <SkipForward className="size-3" />
                                    )}
                                    {event.status === "taken" ? "Taken" : "Skipped"}
                                  </Badge>
                                ) : dose.isPast ? (
                                  <div className="flex gap-1.5">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 gap-1 px-2 text-xs"
                                      disabled={recordingKey !== null}
                                      onClick={() =>
                                        handleDose(reminder, dose.scheduledFor, "taken")
                                      }
                                    >
                                      {recordingKey ===
                                      `${reminder._id}:${dose.scheduledFor}:taken` ? (
                                        <Loader2 className="size-3 animate-spin" />
                                      ) : (
                                        <Check className="size-3" />
                                      )}
                                      Taken
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                                      disabled={snoozingKey !== null}
                                      onClick={() => handleSnooze(reminder, dose.scheduledFor)}
                                    >
                                      {snoozingKey === `${reminder._id}:${dose.scheduledFor}` ? (
                                        <Loader2 className="size-3 animate-spin" />
                                      ) : (
                                        <Clock className="size-3" />
                                      )}
                                      Snooze
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                                      disabled={recordingKey !== null}
                                      onClick={() =>
                                        handleDose(reminder, dose.scheduledFor, "skipped")
                                      }
                                    >
                                      {recordingKey ===
                                      `${reminder._id}:${dose.scheduledFor}:skipped` ? (
                                        <Loader2 className="size-3 animate-spin" />
                                      ) : (
                                        <SkipForward className="size-3" />
                                      )}
                                      Skipped
                                    </Button>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-muted-foreground">
                                    Upcoming
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Private reminder history */}
      <Card className="border-border/60">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm font-bold">
            <Clock className="size-4" /> Reminder history
          </CardTitle>
          <CardDescription>
            Your recent Taken and Skipped actions. Only you can see this.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {history === undefined ? (
            <div className="flex justify-center py-6">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : history.length === 0 ? (
            <p className="py-3 text-sm text-muted-foreground">
              No doses recorded yet. Use Taken or Skipped on a due dose to build your
              history.
            </p>
          ) : (
            <div className="space-y-2">
              {(history as unknown as EventRow[]).slice(0, 25).map((event) => (
                <div
                  key={event._id}
                  className="flex items-center justify-between gap-3 border-b border-border/40 pb-2 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {event.medicineName}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {new Date(
                        event.scheduledFor - event.timezoneOffsetMinutes * 60 * 1000,
                      ).toLocaleString("en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: "UTC",
                      })}
                    </p>
                  </div>
                  <Badge
                    variant="secondary"
                    className={`shrink-0 text-[10px] ${
                      event.status === "taken" ? "text-emerald-700" : "text-amber-700"
                    }`}
                  >
                    {event.status === "taken" ? "Taken" : "Skipped"}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add / edit */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit pill reminder" : "Add pill reminder"}</DialogTitle>
            <DialogDescription>
              Use the medicine name and times exactly as written on your prescription.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label>For family member</Label>
              <Select
                value={form.memberId || "self"}
                onValueChange={(value) =>
                  setForm((prev) => ({
                    ...prev,
                    memberId: value === "self" ? "" : value,
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="self">Myself</SelectItem>
                  {(familyMembers ?? [])
                    .filter((member: any) => member.relationship !== "self")
                    .map((member: any) => (
                      <SelectItem key={member._id} value={member._id}>
                        {member.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="pill-medicine">Medicine name</Label>
              <Input
                id="pill-medicine"
                value={form.medicineName}
                onChange={(e) => setForm((prev) => ({ ...prev, medicineName: e.target.value }))}
                placeholder="e.g. Metformin 500 mg"
                maxLength={80}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="pill-schedule">Doctor-prescribed schedule (optional)</Label>
              <Input
                id="pill-schedule"
                value={form.doctorSchedule}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, doctorSchedule: e.target.value }))
                }
                placeholder="e.g. 1 tablet after breakfast"
                maxLength={200}
              />
            </div>

            <div className="space-y-2">
              <Label>Reminder times</Label>
              <div className="space-y-2">
                {form.times.map((time, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <Input
                      type="time"
                      value={time}
                      onChange={(e) =>
                        setForm((prev) => {
                          const times = [...prev.times];
                          times[index] = e.target.value;
                          return { ...prev, times };
                        })
                      }
                      className="max-w-[160px]"
                    />
                    {form.times.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Remove time"
                        className="text-muted-foreground"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            times: prev.times.filter((_, i) => i !== index),
                          }))
                        }
                      >
                        <X className="size-4" />
                      </Button>
                    )}
                  </div>
                ))}
                {form.times.length < MAX_TIMES && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() =>
                      setForm((prev) => ({ ...prev, times: [...prev.times, "21:00"] }))
                    }
                  >
                    <Plus className="size-3.5" /> Add time
                  </Button>
                )}
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-border/60 p-3">
              <div className="space-y-1">
                <Label>Reminder sound</Label>
                <p className="text-[11px] text-muted-foreground">
                  Each medicine can have its own sound. It rings repeatedly while Kalyan
                  Chemist is open until you handle the reminder; with the app closed your
                  phone uses its normal notification sound.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Select
                  value={form.ringtoneId}
                  onValueChange={(value) =>
                    setForm((prev) => ({ ...prev, ringtoneId: value }))
                  }
                >
                  <SelectTrigger className="flex-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BUILT_IN_RINGTONES.map((ringtone) => (
                      <SelectItem key={ringtone.id} value={ringtone.id}>
                        {ringtone.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={`Preview ${ringtoneById(form.ringtoneId).label}`}
                  onClick={() => previewSound(form.ringtoneId, ringtoneById(form.ringtoneId).src)}
                >
                  {previewing === form.ringtoneId ? (
                    <Square className="size-4" />
                  ) : (
                    <Play className="size-4" />
                  )}
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {ringtoneById(form.ringtoneId).description}
              </p>

              <div className="rounded-xl border border-border/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">
                      Your own audio (optional)
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {form.audio === undefined
                        ? editing?.ringtoneAudioFileName
                          ? `${editing.ringtoneAudioFileName} — saved`
                          : "No uploaded audio"
                        : form.audio === null
                          ? "Uploaded audio will be removed when you save"
                          : form.audio.fileName}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {form.audio ? (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Preview uploaded audio"
                          onClick={() => previewSound("custom", form.audio!.previewUrl)}
                        >
                          {previewing === "custom" ? (
                            <Square className="size-4" />
                          ) : (
                            <Play className="size-4" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Remove uploaded audio"
                          onClick={() => {
                            if (form.audio?.previewUrl) {
                              URL.revokeObjectURL(form.audio.previewUrl);
                            }
                            stopPreview();
                            setForm((prev) => ({ ...prev, audio: null }));
                          }}
                        >
                          <X className="size-4" />
                        </Button>
                      </>
                    ) : form.audio === undefined && editingRingtone?.kind === "custom" ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Preview saved audio"
                        onClick={() => previewSound("saved", editingRingtone.src)}
                      >
                        {previewing === "saved" ? (
                          <Square className="size-4" />
                        ) : (
                          <Play className="size-4" />
                        )}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      disabled={uploadingAudio}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {uploadingAudio ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Upload className="size-3.5" />
                      )}
                      {form.audio ? "Replace" : "Upload"}
                    </Button>
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mp3,.m4a,.wav,.ogg,audio/mpeg,audio/mp4,audio/wav"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) handleAudioUpload(file);
                  }}
                />
                <p className="mt-2 text-[11px] text-muted-foreground">
                  MP3, M4A, WAV or OGG · up to 2 MB · private to your account.
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="pill-start">Start date</Label>
                <Input
                  id="pill-start"
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm((prev) => ({ ...prev, startDate: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pill-end">End date (optional)</Label>
                <Input
                  id="pill-end"
                  type="date"
                  value={form.endDate}
                  min={form.startDate}
                  onChange={(e) => setForm((prev) => ({ ...prev, endDate: e.target.value }))}
                />
              </div>
            </div>

            {form.endDate && form.endDate < form.startDate && (
              <p className="flex items-center gap-1.5 text-xs text-destructive">
                <AlertCircle className="size-3.5" /> End date must be on or after the start
                date.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving}
              className="gap-2 gradient-primary text-white"
            >
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
              {editing ? "Save changes" : "Create reminder"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this pill reminder?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.medicineName} and its Taken/Skipped history will be removed.
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                handleDelete();
              }}
              disabled={deleting}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deleting ? <Loader2 className="size-4 animate-spin" /> : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </motion.div>
  );
}
