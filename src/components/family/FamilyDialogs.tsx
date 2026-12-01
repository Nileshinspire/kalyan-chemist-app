import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CheckCircle2, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/context/LanguageContext";
import type {
  FamilyMember,
  HealthReading,
  MeasurementType,
} from "@/components/family/types";
import {
  contextOptions,
  deltaOf,
  findPreviousReading,
  formatDeltaValue,
} from "@/components/family/analytics";
import { formatFamilyDateTime, readingDisplay } from "@/components/family/format";

const RELATIONSHIPS = ["self", "father", "mother", "child", "spouse", "other"] as const;

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function dateTimeInput(ms: number) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

function toInputDate(value?: number) {
  if (!value) return "";
  const d = new Date(value);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function fromInputDate(value: string) {
  if (!value) return undefined;
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).getTime();
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

type MemberFormState = {
  name: string;
  relationship: string;
  dateOfBirth: string;
  gender: string;
  bloodGroup: string;
  phone: string;
  notes: string;
};

const EMPTY_MEMBER_FORM: MemberFormState = {
  name: "",
  relationship: "father",
  dateOfBirth: "",
  gender: "",
  bloodGroup: "",
  phone: "",
  notes: "",
};

function formFor(member: FamilyMember | null, hasSelf: boolean): MemberFormState {
  if (!member) {
    return { ...EMPTY_MEMBER_FORM, relationship: hasSelf ? "father" : "self" };
  }
  return {
    name: member.name,
    relationship: member.relationship,
    dateOfBirth: toInputDate(member.dateOfBirth),
    gender: member.gender ?? "",
    bloodGroup: member.bloodGroup ?? "",
    phone: member.phone ?? "",
    notes: member.notes ?? "",
  };
}

/** Add or edit a family member. Shared by the dashboard and the members list. */
export function MemberFormDialog({
  open,
  onOpenChange,
  member,
  hasSelf,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  member: FamilyMember | null;
  hasSelf: boolean;
}) {
  const { t } = useLanguage();
  const createMember = useMutation(api.familyHealth.create);
  const updateMember = useMutation(api.familyHealth.update);
  const [form, setForm] = useState<MemberFormState>(EMPTY_MEMBER_FORM);
  const [saving, setSaving] = useState(false);
  const [todayInput] = useState(() => toInputDate(Date.now()));
  const memberId = member?._id ?? null;

  useEffect(() => {
    if (!open) return;
    setForm(formFor(member, hasSelf));
    // Reset only when the dialog opens or switches member, never while typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, memberId, hasSelf]);

  async function handleSave() {
    if (form.name.trim().length < 2) {
      toast.error("Enter the member's name.");
      return;
    }
    if (form.phone && !/^[6-9]\d{9}$/.test(form.phone)) {
      toast.error("Enter a 10-digit mobile number starting with 6-9.");
      return;
    }
    setSaving(true);
    try {
      const base = {
        name: form.name.trim(),
        relationship: form.relationship as (typeof RELATIONSHIPS)[number],
      };
      if (member) {
        await updateMember({
          memberId: member._id,
          ...base,
          dateOfBirth: form.dateOfBirth ? fromInputDate(form.dateOfBirth) : null,
          gender: form.gender ? (form.gender as "male" | "female" | "other") : null,
          bloodGroup: form.bloodGroup.trim(),
          phone: form.phone,
          notes: form.notes.trim(),
        });
      } else {
        await createMember({
          ...base,
          dateOfBirth: form.dateOfBirth ? fromInputDate(form.dateOfBirth) : undefined,
          gender: form.gender ? (form.gender as "male" | "female" | "other") : undefined,
          bloodGroup: form.bloodGroup.trim() || undefined,
          phone: form.phone || undefined,
          notes: form.notes.trim() || undefined,
        });
      }
      toast.success(t("memberSaved"));
      onOpenChange(false);
    } catch (error: unknown) {
      toast.error(errorText(error, t("somethingWentWrong")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl p-5 sm:max-w-lg sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-base">
            {member ? t("editFamilyMember") : t("addFamilyMember")}
          </DialogTitle>
          <DialogDescription>
            Each member has a separate profile and private health records.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="member-name">{t("memberProfile")} *</Label>
            <Input
              id="member-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Full name"
              maxLength={60}
            />
          </div>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{t("relationship")}</Label>
              <Select
                value={form.relationship}
                onValueChange={(value) => setForm({ ...form, relationship: value })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RELATIONSHIPS.map((rel) => (
                    <SelectItem key={rel} value={rel}>
                      {t(rel)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="member-dob">{t("dateOfBirth")}</Label>
              <Input
                id="member-dob"
                type="date"
                value={form.dateOfBirth}
                max={todayInput}
                onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t("gender")}</Label>
              <Select
                value={form.gender || "unset"}
                onValueChange={(value) =>
                  setForm({ ...form, gender: value === "unset" ? "" : value })
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder={t("selectPlaceholder")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unset">{t("none")}</SelectItem>
                  <SelectItem value="male">{t("male")}</SelectItem>
                  <SelectItem value="female">{t("female")}</SelectItem>
                  <SelectItem value="other">{t("other")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="member-blood">{t("bloodGroup")}</Label>
              <Input
                id="member-blood"
                value={form.bloodGroup}
                onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
                placeholder="e.g. B+"
                maxLength={8}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="member-phone">{t("phone")}</Label>
            <Input
              id="member-phone"
              inputMode="numeric"
              value={form.phone}
              onChange={(e) =>
                setForm({ ...form, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })
              }
              placeholder="10-digit mobile number"
              maxLength={10}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="member-notes">{t("memberNotes")}</Label>
            <Textarea
              id="member-notes"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              rows={3}
              maxLength={300}
              placeholder="Allergies, ongoing care or anything the family should remember"
            />
          </div>
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            variant="outline"
            className="h-10 w-full sm:w-auto"
            onClick={() => onOpenChange(false)}
          >
            {t("cancel")}
          </Button>
          <Button
            className="h-10 w-full gradient-primary text-white sm:w-auto"
            onClick={handleSave}
            disabled={saving}
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            {t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MemberDeleteDialog({
  member,
  onClose,
}: {
  member: FamilyMember | null;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const removeMember = useMutation(api.familyHealth.remove);
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    if (!member) return;
    setDeleting(true);
    try {
      await removeMember({ memberId: member._id });
      toast.success(t("memberRemoved"));
      onClose();
    } catch (error: unknown) {
      toast.error(errorText(error, t("somethingWentWrong")));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <AlertDialog open={!!member} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("remove")} {member?.name}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Health records, prescriptions and reminders must be removed or reassigned first, so
            nothing is deleted by accident.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={deleting}
            onClick={(e) => {
              e.preventDefault();
              handleDelete();
            }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {deleting && <Loader2 className="mr-1 size-4 animate-spin" />}
            {t("remove")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function SavedReadingPanel({
  saved,
  onClose,
  onAnother,
}: {
  saved: SavedComparison;
  onClose: () => void;
  onAnother: () => void;
}) {
  const { type, latest, previous } = saved;
  const context = contextOptions(type.key).find(
    (option) => option.key === latest.context,
  )?.label;
  const latestDisplay =
    latest.secondaryValue !== undefined
      ? `${latest.value}/${latest.secondaryValue} ${type.unit}`
      : `${latest.value} ${type.unit}`;
  const primary = previous ? deltaOf(latest.value, previous.value) : null;
  const secondary =
    previous &&
    latest.secondaryValue !== undefined &&
    previous.secondaryValue !== undefined
      ? deltaOf(latest.secondaryValue, previous.secondaryValue)
      : null;

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/[0.10] via-primary/[0.05] to-transparent p-4 shadow-[0_1px_2px_oklch(0_0_0/0.03)]">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-primary/80">
          <CheckCircle2 className="size-3.5" /> Latest reading
        </p>
        <p className="mt-0.5 break-words text-xl font-bold tabular-nums">{latestDisplay}</p>
        <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
          {formatFamilyDateTime(latest.recordedAt)}
          {context ? ` · ${context}` : ""}
        </p>
      </div>

      {previous ? (
        <div className="rounded-2xl border border-border/60 bg-muted/30 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Previous reading
          </p>
          <p className="mt-0.5 break-words text-lg font-bold tabular-nums">
            {readingDisplay(previous)}
          </p>
          <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
            {formatFamilyDateTime(previous.recordedAt)}
          </p>
          <div className="mt-2 space-y-1.5 text-[11px] leading-relaxed">
            {primary && (
              <p className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-foreground">{type.label}:</span>
                <span className="rounded bg-background px-1.5 py-0.5 font-semibold tabular-nums">
                  {formatDeltaValue(primary.value)} {type.unit}
                </span>
                {primary.percent !== null && (
                  <span className="text-muted-foreground">
                    ({formatDeltaValue(primary.percent)}%)
                  </span>
                )}
              </p>
            )}
            {secondary && (
              <p className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-foreground">{type.secondaryLabel}:</span>
                <span className="rounded bg-background px-1.5 py-0.5 font-semibold tabular-nums">
                  {formatDeltaValue(secondary.value)} {type.secondaryUnit ?? type.unit}
                </span>
                {secondary.percent !== null && (
                  <span className="text-muted-foreground">
                    ({formatDeltaValue(secondary.percent)}%)
                  </span>
                )}
              </p>
            )}
            <p className="text-muted-foreground">
              {primary && primary.value > 0
                ? "Higher"
                : primary && primary.value < 0
                  ? "Lower"
                  : "Same"}{" "}
              than the previous compatible reading.
            </p>
          </div>
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-border/70 px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
          This is the first {type.label.toLowerCase()} reading in this context. The next saved
          reading will be compared with it.
        </p>
      )}

      <DialogFooter className="gap-2 sm:gap-0">
        <Button
          variant="outline"
          className="h-10 w-full sm:w-auto"
          onClick={onClose}
        >
          Done
        </Button>
        <Button
          className="h-10 w-full gradient-primary text-white sm:w-auto"
          onClick={onAnother}
        >
          Add another
        </Button>
      </DialogFooter>
    </div>
  );
}

type ReadingFormState = {
  typeKey: string;
  value: string;
  secondaryValue: string;
  /** Measurement context (glucose fasting/post-meal/random, pulse context). */
  context: string;
  recordedAt: string;
  notes: string;
};

type SavedComparison = {
  type: MeasurementType;
  latest: {
    value: number;
    secondaryValue?: number;
    context?: string;
    recordedAt: number;
  };
  previous: HealthReading | null;
};

/** Add or edit a health reading for a member. */
export function ReadingDialog({
  open,
  onOpenChange,
  memberId,
  memberName,
  types,
  editing,
  defaultTypeKey,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  memberId: Id<"family_members">;
  memberName: string;
  types: MeasurementType[];
  editing: HealthReading | null;
  defaultTypeKey?: string;
  onSaved?: (typeKey: string) => void;
}) {
  const { t } = useLanguage();
  const addReading = useMutation(api.healthTracker.addReading);
  const updateReading = useMutation(api.healthTracker.updateReading);
  const activeTypes = types.filter((type) => type.isActive !== false);
  const [form, setForm] = useState<ReadingFormState>({
    typeKey: "",
    value: "",
    secondaryValue: "",
    context: "",
    recordedAt: dateTimeInput(Date.now()),
    notes: "",
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<SavedComparison | null>(null);
  const editingId = editing?._id ?? null;
  const maxReadingTime = dateTimeInput(Date.now());
  // Previous compatible readings of the selected type, used to show the
  // latest-vs-previous comparison immediately after saving a new reading.
  const previousReadings = useQuery(
    api.healthTracker.list,
    open && !editing && form.typeKey ? { memberId, typeKey: form.typeKey } : "skip",
  );

  useEffect(() => {
    if (!open) return;
    setSaved(null);
    if (editing) {
      setForm({
        typeKey: editing.typeKey,
        value: String(editing.value),
        secondaryValue:
          editing.secondaryValue !== undefined ? String(editing.secondaryValue) : "",
        context: editing.context ?? "",
        recordedAt: dateTimeInput(editing.recordedAt),
        notes: editing.notes ?? "",
      });
      return;
    }
    const first = types.find((type) => type.isActive !== false) ?? types[0];
    setForm({
      typeKey: defaultTypeKey || first?.key || "",
      value: "",
      secondaryValue: "",
      context: "",
      recordedAt: dateTimeInput(Date.now()),
      notes: "",
    });
    // Reset only when the dialog opens, never while the customer is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingId, defaultTypeKey]);

  const selectedType = types.find((type) => type.key === form.typeKey);

  async function handleSave() {
    const type = selectedType;
    if (!type) {
      toast.error(t("measurementType"));
      return;
    }
    const value = Number(form.value);
    const secondaryValue = form.secondaryValue
      ? Number(form.secondaryValue)
      : undefined;
    if (!Number.isFinite(value)) {
      toast.error(t("invalidReading"));
      return;
    }
    if (type.secondaryLabel && (!Number.isFinite(secondaryValue) || secondaryValue === undefined)) {
      toast.error(`${type.secondaryLabel} is required.`);
      return;
    }
    const recordedAt = new Date(form.recordedAt).getTime();
    if (!Number.isFinite(recordedAt)) {
      toast.error(t("dateTime"));
      return;
    }
    const context = form.context.trim() || undefined;
    setSaving(true);
    try {
      if (editing) {
        await updateReading({
          readingId: editing._id,
          value,
          secondaryValue: secondaryValue ?? null,
          context: context ?? null,
          recordedAt,
          notes: form.notes.trim() || undefined,
        });
        toast.success(t("readingUpdated"));
        onSaved?.(type.key);
        onOpenChange(false);
      } else {
        const previous = findPreviousReading((previousReadings ?? []) as HealthReading[], {
          typeKey: type.key,
          unit: type.unit,
          context,
        });
        await addReading({
          memberId,
          typeKey: type.key,
          value,
          secondaryValue,
          context,
          recordedAt,
          notes: form.notes.trim() || undefined,
        });
        toast.success(t("readingAdded"));
        onSaved?.(type.key);
        // Keep the dialog open with the automatic latest-vs-previous view.
        setSaved({
          type,
          latest: { value, secondaryValue, context, recordedAt },
          previous,
        });
      }
    } catch (error: unknown) {
      toast.error(errorText(error, t("somethingWentWrong")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {saved ? "Reading saved" : editing ? t("editReading") : t("addReading")}
          </DialogTitle>
          <DialogDescription>
            {memberName} · {t("memberProfile")}
          </DialogDescription>
        </DialogHeader>
        {saved ? (
          <SavedReadingPanel
            saved={saved}
            onClose={() => onOpenChange(false)}
            onAnother={() => {
              setSaved(null);
              setForm({
                ...form,
                value: "",
                secondaryValue: "",
                context: "",
                notes: "",
                recordedAt: dateTimeInput(Date.now()),
              });
            }}
          />
        ) : (
          <>
        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <Label>{t("measurementType")}</Label>
            <Select
              value={form.typeKey}
              onValueChange={(value) =>
                setForm({ ...form, typeKey: value, secondaryValue: "", context: "" })
              }
              disabled={!!editing}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(editing ? types : activeTypes).map((type) => (
                  <SelectItem key={type.key} value={type.key}>
                    {type.label}
                    {type.isActive === false ? " (archived)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="reading-value">{selectedType?.label ?? t("value")}</Label>
              <Input
                id="reading-value"
                inputMode="decimal"
                value={form.value}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
                placeholder="0"
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t("unit")}</Label>
              <Input value={selectedType?.unit ?? ""} readOnly className="bg-muted/40" />
            </div>
          </div>
          {selectedType?.secondaryLabel && (
            <div className="space-y-1.5">
              <Label htmlFor="reading-secondary">{selectedType.secondaryLabel}</Label>
              <Input
                id="reading-secondary"
                inputMode="decimal"
                value={form.secondaryValue}
                onChange={(e) => setForm({ ...form, secondaryValue: e.target.value })}
                placeholder="0"
              />
            </div>
          )}
          {selectedType && contextOptions(selectedType.key).length > 0 && (
            <div className="space-y-1.5">
              <Label>Measurement context</Label>
              <Select
                value={form.context || "unset"}
                onValueChange={(value) =>
                  setForm({ ...form, context: value === "unset" ? "" : value })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unset">Not specified</SelectItem>
                  {contextOptions(selectedType.key).map((option) => (
                    <SelectItem key={option.key} value={option.key}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[10px] leading-relaxed text-muted-foreground">
                Readings are compared only within the same context.
              </p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="reading-time">{t("dateTime")}</Label>
            <Input
              id="reading-time"
              type="datetime-local"
              max={maxReadingTime}
              value={form.recordedAt}
              onChange={(e) => setForm({ ...form, recordedAt: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="reading-notes">{t("notes")}</Label>
            <Textarea
              id="reading-notes"
              rows={2}
              maxLength={500}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Optional context for your doctor"
            />
          </div>
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            variant="outline"
            className="h-10 w-full sm:w-auto"
            onClick={() => onOpenChange(false)}
          >
            {t("cancel")}
          </Button>
          <Button
            className="h-10 w-full gradient-primary text-white sm:w-auto"
            onClick={handleSave}
            disabled={saving}
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            {t("save")}
          </Button>
        </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Upload a lab report for a member. */
export function ReportDialog({
  open,
  onOpenChange,
  memberId,
  memberName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  memberId: Id<"family_members">;
  memberName: string;
}) {
  const { t } = useLanguage();
  const generateUploadUrl = useMutation(api.healthTracker.generateReportUploadUrl);
  const addReport = useMutation(api.healthTracker.addReport);
  const fileInput = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setFile(null);
    setDate(new Date().toISOString().slice(0, 10));
  }, [open]);

  async function handleUpload() {
    if (!file) {
      toast.error(t("chooseFile"));
      return;
    }
    if (title.trim().length < 2) {
      toast.error(t("reportTitle"));
      return;
    }
    setUploading(true);
    try {
      const uploadUrl = await generateUploadUrl({});
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!response.ok) throw new Error("Upload failed. Please try again.");
      const { storageId } = await response.json();
      await addReport({
        memberId,
        title: title.trim(),
        fileId: storageId,
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
        recordedAt: new Date(`${date}T12:00:00`).getTime(),
      });
      toast.success(t("reportAdded"));
      onOpenChange(false);
    } catch (error: unknown) {
      toast.error(errorText(error, t("somethingWentWrong")));
    } finally {
      setUploading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("uploadReport")}</DialogTitle>
          <DialogDescription>
            {memberName} · {t("reportPrivacy")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="report-title">{t("reportTitle")}</Label>
            <Input
              id="report-title"
              value={title}
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Blood test — November"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="report-date">{t("date")}</Label>
            <Input
              id="report-date"
              type="date"
              max={new Date().toISOString().slice(0, 10)}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t("chooseFile")}</Label>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <Button
              type="button"
              variant="outline"
              className="w-full justify-start rounded-xl"
              onClick={() => fileInput.current?.click()}
            >
              <Upload className="size-4" />
              <span className="truncate">
                {file?.name ?? "JPG, PNG or PDF up to 10 MB"}
              </span>
            </Button>
          </div>
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            variant="outline"
            className="h-10 w-full sm:w-auto"
            onClick={() => onOpenChange(false)}
          >
            {t("cancel")}
          </Button>
          <Button
            className="h-10 w-full gradient-primary text-white sm:w-auto"
            onClick={handleUpload}
            disabled={uploading}
          >
            {uploading && <Loader2 className="size-4 animate-spin" />}
            {t("uploadReport")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
