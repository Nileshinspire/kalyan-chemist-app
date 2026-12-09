import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import AdminLayout from "@/components/admin/AdminLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Activity,
  ArrowLeft,
  BookOpen,
  ClipboardList,
  BarChart3,
  CalendarDays,
  FileText,
  FlaskConical,
  HeartHandshake,
  Loader2,
  Pill,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";
import { FamilySlidePanel } from "@/components/family/FamilyScreens";
import { HealthPulseArt } from "@/components/family/FamilyUI";
import { CheckCircle2, CircleSlash, ChevronRight } from "lucide-react";

type MeasurementType = {
  key: string;
  label: string;
  unit: string;
  secondaryLabel?: string;
  secondaryUnit?: string;
  min: number;
  max: number;
  isActive?: boolean;
};

type AdminView = "members" | "readings" | "reports" | "customers" | null;

type PanelFilter =
  | { kind: "member"; value: string; label: string }
  | { kind: "customer"; value: string; label: string }
  | null;

type NewTypeForm = {
  label: string;
  unit: string;
  min: string;
  max: string;
  secondary: boolean;
  secondaryLabel: string;
  secondaryUnit: string;
};

const EMPTY_NEW_TYPE: NewTypeForm = {
  label: "",
  unit: "",
  min: "",
  max: "",
  secondary: false,
  secondaryLabel: "",
  secondaryUnit: "",
};

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function refillStatusTone(status: string) {
  if (status === "pending_verification") return "bg-rose-50 text-rose-600";
  if (status === "due_soon") return "bg-amber-50 text-amber-700";
  if (status === "confirmed" || status === "processed" || status === "completed") {
    return "bg-emerald-50 text-emerald-700";
  }
  return "bg-muted text-muted-foreground";
}

function formatDate(ms: number | null | undefined) {
  if (!ms) return "—";
  return new Date(ms).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function measurementKey(label: string, existing: MeasurementType[]) {
  const base =
    label
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32) || "custom";
  const keys = new Set(existing.map((type) => type.key));
  if (!keys.has(base)) return base;
  let index = 2;
  while (keys.has(`${base}_${index}`)) index += 1;
  return `${base}_${index}`;
}

type AdminSettings = {
  familyHealthEnabled: boolean;
  enabled: boolean;
  measurementTypes: MeasurementType[];
  educationalContent: string;
  updatedAt: number | null;
};

export default function AdminFamilyHealth() {
  const settings = useQuery(api.adminHealthTracker.getSettings);
  if (settings === undefined) {
    return (
      <AdminLayout>
        <div className="flex justify-center py-24">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      </AdminLayout>
    );
  }
  return <AdminFamilyHealthEditor settings={settings as AdminSettings} />;
}

function AdminFamilyHealthEditor({ settings }: { settings: AdminSettings }) {
  const navigateAdmin = useNavigate();
  const stats = useQuery(api.adminHealthTracker.getUsageStats);
  const refillInsights = useQuery(api.adminRefills.getAdminInsights);
  const refillQueue = useQuery(api.adminRefills.listAll);
  const pendingPrescriptions = useQuery(api.prescriptions.pendingCount);
  const updateSettings = useMutation(api.adminHealthTracker.updateSettings);
  const deleteMeasurementType = useMutation(
    api.adminHealthTracker.deleteMeasurementType,
  );

  const [view, setView] = useState<AdminView>(null);
  const [panelFilter, setPanelFilter] = useState<PanelFilter>(null);

  function openView(next: Exclude<AdminView, null>) {
    setPanelFilter(null);
    setView(next);
  }

  /** A member row opens that member's reading activity. */
  function openMemberReadings(memberName: string) {
    setPanelFilter({ kind: "member", value: memberName, label: memberName });
    setView("readings");
  }

  /** A customer row opens only that family's members. */
  function openCustomerMembers(customer: { ownerId: string; name: string }) {
    setPanelFilter({ kind: "customer", value: customer.ownerId, label: customer.name });
    setView("members");
  }

  function rowActionProps(label: string, action: () => void) {
    return {
      role: "button" as const,
      tabIndex: 0,
      onClick: action,
      onKeyDown: (event: { key: string; preventDefault: () => void }) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          action();
        }
      },
      "aria-label": label,
      className:
        "cursor-pointer transition-colors hover:bg-primary/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/30",
    };
  }
  const adminMembers = useQuery(
    api.adminHealthTracker.getMembers,
    view === "members" ? {} : "skip",
  );
  const adminReadings = useQuery(
    api.adminHealthTracker.getReadingsActivity,
    view === "readings" ? {} : "skip",
  );
  const adminReports = useQuery(
    api.adminHealthTracker.getReports,
    view === "reports" ? {} : "skip",
  );
  const adminCustomers = useQuery(
    api.adminHealthTracker.getActiveCustomers,
    view === "customers" ? {} : "skip",
  );

  const membersShown =
    panelFilter?.kind === "customer"
      ? (adminMembers ?? []).filter((member) => member.ownerId === panelFilter.value)
      : adminMembers;
  const readingsShown =
    panelFilter?.kind === "member"
      ? (adminReadings ?? []).filter((reading) => reading.memberName === panelFilter.value)
      : adminReadings;

  const [familyHealthEnabled, setFamilyHealthEnabled] = useState(
    settings.familyHealthEnabled,
  );
  const [enabled, setEnabled] = useState(settings.enabled);
  const [types, setTypes] = useState<MeasurementType[]>(settings.measurementTypes);
  const [educationalContent, setEducationalContent] = useState(
    settings.educationalContent,
  );
  const [saving, setSaving] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [newType, setNewType] = useState<NewTypeForm>(EMPTY_NEW_TYPE);
  const [adding, setAdding] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MeasurementType | null>(null);
  const [deleting, setDeleting] = useState(false);

  const labelByKey = useMemo(
    () => new Map(types.map((type) => [type.key, type.label])),
    [types],
  );

  const typePayload = (rows: MeasurementType[]) =>
    rows.map((type) => ({
      key: type.key,
      label: type.label.trim(),
      unit: type.unit.trim(),
      secondaryLabel: type.secondaryLabel?.trim() || undefined,
      secondaryUnit: type.secondaryUnit?.trim() || undefined,
      min: type.min,
      max: type.max,
      isActive: type.isActive !== false,
    }));

  function updateType(index: number, patch: Partial<MeasurementType>) {
    setTypes((prev) =>
      prev.map((type, i) => (i === index ? { ...type, ...patch } : type)),
    );
  }

  function validateTypes(rows: MeasurementType[]) {
    if (rows.length === 0) return "Keep at least one measurement type.";
    const labels = new Set<string>();
    for (const type of rows) {
      if (type.label.trim().length < 2 || type.label.trim().length > 40) {
        return "Every measurement needs a label of 2–40 characters.";
      }
      const label = type.label.trim().toLowerCase();
      if (labels.has(label)) return "Measurement names must be unique.";
      labels.add(label);
      if (!type.unit.trim()) return `Enter a unit for ${type.label}.`;
      if (!Number.isFinite(type.min) || !Number.isFinite(type.max) || type.min >= type.max) {
        return `Enter a valid minimum and maximum for ${type.label}.`;
      }
      if (
        (type.secondaryLabel?.trim() && !type.secondaryUnit?.trim()) ||
        (!type.secondaryLabel?.trim() && type.secondaryUnit?.trim())
      ) {
        return "A second value needs both a label and a unit.";
      }
    }
    return null;
  }

  async function persistTypes(rows: MeasurementType[], successMessage: string) {
    const problem = validateTypes(rows);
    if (problem) {
      toast.error(problem);
      return false;
    }
    if (educationalContent.trim().length < 20) {
      toast.error("Educational information must be at least 20 characters.");
      return false;
    }
    setSaving(true);
    try {
      const result = await updateSettings({
        familyHealthEnabled,
        enabled,
        measurementTypes: typePayload(rows),
        educationalContent,
      });
      setTypes(result.measurementTypes as MeasurementType[]);
      toast.success(successMessage);
      return true;
    } catch (error: unknown) {
      toast.error(errorText(error, "Could not save settings"));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    await persistTypes(types, "Family Health settings saved");
  }

  async function handleAddType() {
    const label = newType.label.trim();
    if (label.length < 2 || label.length > 40) {
      toast.error("Enter a measurement name of 2–40 characters.");
      return;
    }
    if (!newType.unit.trim()) {
      toast.error("Enter the unit for this measurement.");
      return;
    }
    const min = Number(newType.min);
    const max = Number(newType.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
      toast.error("Enter a valid minimum and maximum.");
      return;
    }
    if (
      types.some((type) => type.label.trim().toLowerCase() === label.toLowerCase())
    ) {
      toast.error("A measurement with this name already exists.");
      return;
    }
    if (
      newType.secondary &&
      (!newType.secondaryLabel.trim() || !newType.secondaryUnit.trim())
    ) {
      toast.error("Enter both a second-value label and unit.");
      return;
    }

    const candidate: MeasurementType = {
      key: measurementKey(label, types),
      label,
      unit: newType.unit.trim(),
      min,
      max,
      secondaryLabel: newType.secondary ? newType.secondaryLabel.trim() : undefined,
      secondaryUnit: newType.secondary ? newType.secondaryUnit.trim() : undefined,
      isActive: true,
    };
    setAdding(true);
    try {
      const result = await updateSettings({
        familyHealthEnabled,
        enabled,
        measurementTypes: typePayload([...types, candidate]),
        educationalContent,
      });
      setTypes(result.measurementTypes as MeasurementType[]);
      setNewType(EMPTY_NEW_TYPE);
      setAddOpen(false);
      toast.success(`${label} added to the Health Tracker`);
    } catch (error: unknown) {
      toast.error(errorText(error, "Could not add the measurement type"));
    } finally {
      setAdding(false);
    }
  }

  async function handleDeleteType() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const result = await deleteMeasurementType({ key: deleteTarget.key });
      setTypes(result.measurementTypes as MeasurementType[]);
      toast.success(
        result.archived
          ? `${deleteTarget.label} archived — ${result.readingCount} historical reading${result.readingCount === 1 ? "" : "s"} preserved`
          : `${deleteTarget.label} removed`,
      );
      setDeleteTarget(null);
    } catch (error: unknown) {
      toast.error(errorText(error, "Could not remove the measurement type"));
    } finally {
      setDeleting(false);
    }
  }

  const viewTitle =
    view === "members"
      ? "Family members"
      : view === "readings"
        ? "Recorded readings"
        : view === "reports"
          ? "Uploaded reports"
          : view === "customers"
            ? "Active customers"
            : "";

  const viewIcon =
    view === "members"
      ? Users
      : view === "readings"
        ? Activity
        : view === "reports"
          ? FileText
          : BarChart3;

  const ViewIcon = viewIcon;

  const reminderOrderDays = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const dayMs = 24 * 60 * 60 * 1000;
    const buckets = Array.from({ length: 7 }, (_, index) => {
      const from = startOfToday.getTime() - (6 - index) * dayMs;
      return {
        from,
        to: from + dayMs,
        label: new Date(from).toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
        count: 0,
      };
    });
    ((refillQueue ?? []) as unknown as { reminderId?: string; createdAt?: number }[]).forEach(
      (request) => {
        if (!request.reminderId || !request.createdAt) return;
        const bucket = buckets.find(
          (item) => request.createdAt! >= item.from && request.createdAt! < item.to,
        );
        if (bucket) bucket.count += 1;
      },
    );
    return buckets;
  }, [refillQueue]);
  const reminderOrderMax = Math.max(1, ...reminderOrderDays.map((day) => day.count));
  const reminderOrderTotal = reminderOrderDays.reduce((sum, day) => sum + day.count, 0);
  const reorderPct =
    refillInsights && refillInsights.totalRefillRequests > 0
      ? Math.round(
          (refillInsights.refilledAfterReminder / refillInsights.totalRefillRequests) * 100,
        )
      : 0;

  return (
    <AdminLayout>
      <div className="space-y-5 sm:space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-[18px] font-semibold tracking-tight text-foreground">
              Family Health · Admin
            </h1>
            <p className="mt-0.5 text-[10.5px] text-muted-foreground">
              Counts and queues only. Customer readings and report files stay private.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[9.5px] font-medium ring-1 ring-inset ${
                familyHealthEnabled
                  ? "bg-primary/[0.07] text-primary ring-primary/15"
                  : "bg-muted text-muted-foreground ring-border"
              }`}
            >
              {familyHealthEnabled ? <CheckCircle2 className="size-3" /> : <CircleSlash className="size-3" />}
              {familyHealthEnabled ? "Enabled" : "Disabled"}
            </span>
            <Button
              onClick={handleSave}
              disabled={saving}
              className="h-8 gap-1.5 rounded-lg bg-primary px-3 text-[10.5px] font-semibold text-primary-foreground hover:bg-primary/90"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
              Save settings
            </Button>
          </div>
        </header>

        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          {[
            {
              key: "families",
              label: "Families created",
              value: stats?.totalFamilies ?? 0,
              onClick: () => openView("customers"),
            },
            {
              key: "members",
              label: "Members added",
              value: stats?.totalMembers ?? 0,
              onClick: () => openView("members"),
            },
            {
              key: "refills",
              label: "Refill reminders sent",
              value: refillInsights?.totalRefillRequests ?? 0,
              onClick: () => navigateAdmin("/admin/refills"),
            },
          ].map((kpi) => (
            <button
              key={kpi.key}
              type="button"
              onClick={kpi.onClick}
              className="min-w-0 rounded-2xl border border-border/70 bg-card p-3.5 text-left transition-colors hover:border-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              <p className="truncate text-[21px] font-semibold leading-none tracking-tight tabular-nums text-foreground">
                {kpi.value.toLocaleString("en-IN")}
              </p>
              <p className="mt-1 truncate text-[9.5px] text-muted-foreground">{kpi.label}</p>
            </button>
          ))}
          <button
            type="button"
            onClick={() => navigateAdmin("/admin/refills")}
            className="min-w-0 rounded-2xl bg-[#0b4d3c] p-3.5 text-left text-white transition-colors hover:bg-[#0a4233] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <p className="text-[21px] font-semibold leading-none tracking-tight tabular-nums">
              {reorderPct}%
            </p>
            <p className="mt-1 truncate text-[9.5px] text-emerald-100/80">
              Reorders from reminders
            </p>
          </button>
        </div>

        <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <Card className="rounded-2xl border-border/70 py-0 shadow-none">
            <CardHeader className="px-3.5 py-2.5">
              <CardTitle className="text-[11.5px] font-semibold tracking-tight">
                Reminder-driven orders, last 7 days
              </CardTitle>
            </CardHeader>
            <CardContent className="px-3.5 pb-3">
              {refillQueue === undefined ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="size-5 animate-spin text-primary" />
                </div>
              ) : (
                <>
                  <div className="flex h-24 items-end gap-1.5">
                    {reminderOrderDays.map((day, index) => (
                      <div key={day.from} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                        <div
                          className={`w-full rounded-t-md ${
                            index === reminderOrderDays.length - 1
                              ? "bg-primary/40"
                              : "bg-primary"
                          }`}
                          style={{ height: `${Math.max(6, (day.count / reminderOrderMax) * 82)}px` }}
                          title={`${day.count} reminder-driven order${day.count === 1 ? "" : "s"}`}
                        />
                        <span className="truncate text-[8px] text-muted-foreground">{day.label}</span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-1 text-[9px] text-muted-foreground">
                    {reminderOrderTotal > 0
                      ? `${reminderOrderTotal} reminder-linked refill request${reminderOrderTotal === 1 ? "" : "s"} this week`
                      : "No reminder-linked refill requests yet."}
                  </p>
                </>
              )}

              <div className="mt-3 border-t border-border/60 pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-foreground">Refill queue today</p>
                  <button
                    type="button"
                    onClick={() => navigateAdmin("/admin/refills")}
                    className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold text-primary hover:underline"
                  >
                    Open queue
                    <ChevronRight className="size-3" />
                  </button>
                </div>
                {refillQueue === undefined ? null : refillQueue.length === 0 ? (
                  <p className="mt-2 text-[10px] text-muted-foreground">
                    No refill requests have been created yet.
                  </p>
                ) : (
                  <div className="mt-1.5">
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 px-0.5 pb-1 text-[8px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                      <span>Customer</span>
                      <span>Medicine</span>
                      <span>Status</span>
                    </div>
                    <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60">
                      {refillQueue.slice(0, 4).map(
                        (request: {
                          _id: string;
                          customer?: { name?: string } | null;
                          medicines: { productName: string }[];
                          status: string;
                        }) => (
                          <div
                            key={request._id}
                            className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 px-2 py-2"
                          >
                            <span className="truncate text-[10px] font-medium text-foreground">
                              {request.customer?.name ?? "Customer"}
                            </span>
                            <span className="truncate text-[10px] text-muted-foreground">
                              {request.medicines[0]?.productName ?? "—"}
                            </span>
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`whitespace-nowrap rounded-full px-1.5 py-0.5 text-[8.5px] font-medium capitalize ${refillStatusTone(request.status)}`}
                              >
                                {request.status.replace(/_/g, " ")}
                              </span>
                              <button
                                type="button"
                                onClick={() => navigateAdmin("/admin/refills")}
                                className="ml-auto h-5 shrink-0 rounded-md border border-border/70 px-1.5 text-[8.5px] font-semibold text-foreground transition-colors hover:bg-muted"
                              >
                                Review
                              </button>
                            </span>
                          </div>
                        ),
                      )}
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <div className="space-y-3">
            <Card className="rounded-2xl border-border/70 py-0 shadow-none">
              <CardHeader className="px-3.5 py-2.5">
                <CardTitle className="text-[11.5px] font-semibold tracking-tight">Needs action</CardTitle>
              </CardHeader>
              <CardContent className="px-3.5 pb-3">
                <p className="text-[19px] font-semibold leading-none tracking-tight text-foreground">
                  {pendingPrescriptions ?? 0} prescription{(pendingPrescriptions ?? 0) === 1 ? "" : "s"}
                </p>
                <p className="mt-1 text-[9.5px] font-medium text-amber-700">
                  {(pendingPrescriptions ?? 0) > 0
                    ? "Awaiting pharmacist review"
                    : "Nothing waiting for review"}
                </p>
                <Button
                  onClick={() => navigateAdmin("/admin/prescriptions")}
                  className="mt-2 h-7 rounded-lg bg-[#0b4d3c] px-2.5 text-[9.5px] font-semibold text-white hover:bg-[#0a4233]"
                >
                  Review queue
                </Button>
              </CardContent>
            </Card>

            <Card className="rounded-2xl border-border/70 py-0 shadow-none">
              <CardHeader className="px-3.5 py-2.5">
                <CardTitle className="text-[11.5px] font-semibold tracking-tight">Manage</CardTitle>
              </CardHeader>
              <CardContent className="divide-y divide-border/60 px-1.5 pb-1.5">
                <button
                  type="button"
                  onClick={() => navigateAdmin("/admin/lab-tests")}
                  className="flex w-full items-center gap-2 px-2 py-2 text-left transition-colors hover:bg-muted/50"
                >
                  <FlaskConical className="size-3.5 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[10.5px] font-semibold text-foreground">
                      Lab packages
                    </span>
                    <span className="block text-[8.5px] text-muted-foreground">
                      Basic, Complete, Senior
                    </span>
                  </span>
                  <ChevronRight className="size-3 shrink-0 text-muted-foreground/50" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    document.getElementById("health-guidance")?.scrollIntoView({
                      behavior: "smooth",
                      block: "center",
                    })
                  }
                  className="flex w-full items-center gap-2 px-2 py-2 text-left transition-colors hover:bg-muted/50"
                >
                  <BookOpen className="size-3.5 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[10.5px] font-semibold text-foreground">
                      Health tips
                    </span>
                    <span className="block text-[8.5px] text-muted-foreground">
                      Weekly schedule
                    </span>
                  </span>
                  <ChevronRight className="size-3 shrink-0 text-muted-foreground/50" />
                </button>
                <div className="flex flex-wrap items-center gap-1 px-2 pt-2">
                  {[
                    { label: "Readings", key: "readings" as const },
                    { label: "Reports", key: "reports" as const },
                    { label: "Customers", key: "customers" as const },
                  ].map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => openView(item.key)}
                      className="rounded-md bg-muted px-1.5 py-1 text-[8.5px] font-semibold text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        <p className="px-0.5 text-[9px] leading-relaxed text-muted-foreground">
          Admin sees counts and queues only. Customer readings and reports stay private.
          Every prescription action is logged (who, when).
        </p>

        {view && (
          <FamilySlidePanel key={view}>
          <Card className="overflow-hidden rounded-2xl border-primary/20 shadow-sm">
            <CardHeader className="border-b border-border/50 bg-gradient-to-r from-primary/[0.055] via-primary/[0.02] to-transparent pb-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2.5">
                  {view && (
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/[0.09] text-primary ring-1 ring-inset ring-primary/10">
                      <ViewIcon className="size-4" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <CardTitle className="flex flex-wrap items-center gap-2 text-base tracking-tight">
                      {viewTitle}
                      <span className="rounded-full bg-primary/[0.08] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-primary ring-1 ring-inset ring-primary/10">
                        {view === "members"
                          ? membersShown?.length ?? 0
                          : view === "readings"
                            ? readingsShown?.length ?? 0
                            : view === "reports"
                              ? adminReports?.length ?? 0
                              : adminCustomers?.length ?? 0}
                      </span>
                    </CardTitle>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {view === "readings"
                        ? "Reading activity is shown without values or notes to protect customer health data."
                        : view === "reports"
                          ? "Report metadata only. Private report files are never exposed to administrators."
                          : "Live records from the Family Health database."}
                    </p>
                    {panelFilter && (
                      <button
                        type="button"
                        onClick={() => setPanelFilter(null)}
                        className="mt-2 inline-flex max-w-full items-center gap-1 rounded-full bg-primary/[0.08] px-2 py-0.5 text-[10px] font-semibold text-primary ring-1 ring-inset ring-primary/15 transition-colors hover:bg-primary/[0.14]"
                        aria-label={`Clear filter for ${panelFilter.label}`}
                      >
                        <span className="truncate">
                          {panelFilter.kind === "member" ? "Readings for" : "Members of"}{" "}
                          {panelFilter.label}
                        </span>
                        <X className="size-3 shrink-0" />
                      </button>
                    )}
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 gap-1.5 rounded-xl border-border/70 text-[11px] transition-transform hover:-translate-x-0.5"
                  onClick={() => {
                    setView(null);
                    setPanelFilter(null);
                  }}
                >
                  <ArrowLeft className="size-3.5" /> Back
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {view === "members" &&
                (membersShown === undefined ? (
                  <div className="flex justify-center py-10">
                    <Loader2 className="size-5 animate-spin text-primary" />
                  </div>
                ) : membersShown.length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">
                    {panelFilter?.kind === "customer"
                      ? "This customer has not added any family members yet."
                      : "No family member profiles have been created yet."}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="border-border/60 bg-muted/40 hover:bg-muted/40">
                          <TableHead>Member</TableHead>
                          <TableHead>Customer</TableHead>
                          <TableHead>Readings</TableHead>
                          <TableHead>Reports</TableHead>
                          <TableHead>Last reading</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {membersShown.map((member) => (
                          <TableRow
                            key={member._id}
                            {...rowActionProps(`View readings for ${member.name}`, () =>
                              openMemberReadings(member.name),
                            )}
                          >
                            <TableCell>
                              <p className="text-sm font-medium">{member.name}</p>
                              <p className="text-[11px] capitalize text-muted-foreground">
                                {member.relationship}
                              </p>
                            </TableCell>
                            <TableCell>
                              <p className="text-sm">{member.ownerName}</p>
                              <p className="text-[11px] text-muted-foreground">
                                {member.ownerEmail || "—"}
                              </p>
                            </TableCell>
                            <TableCell>{member.readingsCount}</TableCell>
                            <TableCell>{member.reportsCount}</TableCell>
                            <TableCell className="text-sm">{formatDate(member.lastReadingAt)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ))}

              {view === "readings" &&
                (readingsShown === undefined ? (
                  <div className="flex justify-center py-10">
                    <Loader2 className="size-5 animate-spin text-primary" />
                  </div>
                ) : readingsShown.length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">
                    {panelFilter?.kind === "member"
                      ? "This member has not recorded any readings yet."
                      : "No readings recorded yet."}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="border-border/60 bg-muted/40 hover:bg-muted/40">
                          <TableHead>Date</TableHead>
                          <TableHead>Member</TableHead>
                          <TableHead>Measurement</TableHead>
                          <TableHead>Unit</TableHead>
                          <TableHead>Notes</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {readingsShown.map((reading) => (
                          <TableRow
                            key={reading._id}
                            {...rowActionProps(
                              `Filter readings by ${reading.memberName}`,
                              () => openMemberReadings(reading.memberName),
                            )}
                          >
                            <TableCell className="text-sm">{formatDate(reading.recordedAt)}</TableCell>
                            <TableCell>
                              <p className="text-sm">{reading.memberName}</p>
                              <p className="text-[11px] capitalize text-muted-foreground">
                                {reading.relationship}
                              </p>
                            </TableCell>
                            <TableCell className="text-sm">{reading.typeLabel}</TableCell>
                            <TableCell className="text-sm">{reading.unit}</TableCell>
                            <TableCell>
                              <Badge variant={reading.hasNotes ? "secondary" : "outline"}>
                                {reading.hasNotes ? "Note attached" : "No note"}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ))}

              {view === "reports" &&
                (adminReports === undefined ? (
                  <div className="flex justify-center py-10">
                    <Loader2 className="size-5 animate-spin text-primary" />
                  </div>
                ) : adminReports.length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">
                    No reports uploaded yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="border-border/60 bg-muted/40 hover:bg-muted/40">
                          <TableHead>Report</TableHead>
                          <TableHead>Member</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead>File</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {adminReports.map((report) => (
                          <TableRow key={report._id} className="transition-colors hover:bg-primary/[0.025]">
                            <TableCell>
                              <p className="text-sm font-medium">{report.title}</p>
                              <p className="text-[11px] text-muted-foreground">{report.fileName}</p>
                            </TableCell>
                            <TableCell>
                              <p className="text-sm">{report.memberName}</p>
                              <p className="text-[11px] capitalize text-muted-foreground">
                                {report.relationship}
                              </p>
                            </TableCell>
                            <TableCell className="text-sm">{formatDate(report.recordedAt)}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {report.fileType.split("/").pop()?.toUpperCase()} ·{" "}
                              {formatFileSize(report.fileSize)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ))}

              {view === "customers" &&
                (adminCustomers === undefined ? (
                  <div className="flex justify-center py-10">
                    <Loader2 className="size-5 animate-spin text-primary" />
                  </div>
                ) : adminCustomers.length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">
                    No customer has recorded a reading yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="border-border/60 bg-muted/40 hover:bg-muted/40">
                          <TableHead>Customer</TableHead>
                          <TableHead>Members</TableHead>
                          <TableHead>Readings</TableHead>
                          <TableHead>Reports</TableHead>
                          <TableHead>Last activity</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {adminCustomers.map((customer) => (
                          <TableRow
                            key={customer.ownerId}
                            {...rowActionProps(`View members of ${customer.name}`, () =>
                              openCustomerMembers(customer),
                            )}
                          >
                            <TableCell>
                              <p className="text-sm font-medium">{customer.name}</p>
                              <p className="text-[11px] text-muted-foreground">
                                {customer.email || "—"}
                              </p>
                            </TableCell>
                            <TableCell>{customer.membersCount}</TableCell>
                            <TableCell>{customer.readingsCount}</TableCell>
                            <TableCell>{customer.reportsCount}</TableCell>
                            <TableCell className="text-sm">
                              {formatDate(customer.lastActivityAt)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ))}
            </CardContent>
          </Card>
          </FamilySlidePanel>
        )}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <Card className="rounded-2xl border-border/60 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Feature availability</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border/60 p-3">
                <div>
                  <p className="text-sm font-medium">Family Health</p>
                  <p className="text-xs text-muted-foreground">
                    Show Family Health and member profiles.
                  </p>
                </div>
                <Switch checked={familyHealthEnabled} onCheckedChange={setFamilyHealthEnabled} />
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border/60 p-3">
                <div>
                  <p className="text-sm font-medium">Health Tracker</p>
                  <p className="text-xs text-muted-foreground">
                    Allow new readings. Existing history stays readable.
                  </p>
                </div>
                <Switch checked={enabled} onCheckedChange={setEnabled} />
              </div>
              <div className="flex items-start gap-2 rounded-xl bg-primary/[0.04] p-3">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Admins can inspect counts and activity metadata, but no reading
                  values, notes, private report files or diagnoses are exposed.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-2xl border-border/60 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Usage by measurement type</CardTitle>
            </CardHeader>
            <CardContent>
              {(stats?.byType ?? []).length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">No readings recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {(stats?.byType ?? []).map((row) => {
                    const max = Math.max(...(stats?.byType ?? []).map((r) => r.count), 1);
                    return (
                      <div key={row.typeKey} className="flex items-center gap-2 sm:gap-3">
                        <span className="w-28 shrink-0 truncate text-xs font-medium sm:w-40">
                          {labelByKey.get(row.typeKey) ?? row.typeKey}
                        </span>
                        <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full gradient-primary"
                            style={{ width: `${(row.count / max) * 100}%` }}
                          />
                        </div>
                        <span className="w-8 text-right text-xs text-muted-foreground">
                          {row.count}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
              <Separator className="my-4" />
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <CalendarDays className="size-3.5 text-primary" />
                  {stats?.readingsLast30Days ?? 0} readings in the last 30 days
                </span>
                <Button variant="ghost" size="sm" onClick={() => openView("readings")}>
                  View activity
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card className="rounded-2xl border-border/60 shadow-sm">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="text-base">Measurement types</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Configured types appear automatically in the customer Health Tracker.
                Supported formats include single values and two-value readings.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="size-4" /> Add type
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {types.map((type, index) => {
              const active = type.isActive !== false;
              return (
                <div
                  key={type.key}
                  className={`rounded-xl border p-3 transition-colors sm:p-4 ${
                    active
                      ? "border-border/60 bg-card hover:border-primary/20"
                      : "border-dashed border-border/70 bg-muted/20"
                  }`}
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Badge variant={active ? "default" : "secondary"}>
                        {active ? "Active" : "Archived"}
                      </Badge>
                      <code className="max-w-full truncate rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {type.key}
                      </code>
                      <span className="rounded-full bg-primary/[0.06] px-2 py-0.5 text-[10px] font-medium tabular-nums text-primary ring-1 ring-inset ring-primary/10">
                        {type.min}–{type.max} {type.unit}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-muted-foreground">
                        {active ? "Available for new readings" : "History only"}
                      </span>
                      <Switch
                        checked={active}
                        onCheckedChange={(checked) =>
                          updateType(index, { isActive: checked })
                        }
                        aria-label={`${active ? "Archive" : "Activate"} ${type.label || "measurement type"}`}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
                    <div className="space-y-1.5 xl:col-span-2">
                      <Label className="text-[11px]">Label</Label>
                      <Input
                        value={type.label}
                        onChange={(e) => updateType(index, { label: e.target.value })}
                        placeholder="e.g. Blood pressure"
                        maxLength={40}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-[11px]">Unit</Label>
                      <Input
                        value={type.unit}
                        onChange={(e) => updateType(index, { unit: e.target.value })}
                        placeholder="mmHg"
                        maxLength={20}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-[11px]">Min</Label>
                      <Input
                        type="number"
                        value={Number.isFinite(type.min) ? type.min : ""}
                        onChange={(e) => updateType(index, { min: Number(e.target.value) })}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-[11px]">Max</Label>
                      <Input
                        type="number"
                        value={Number.isFinite(type.max) ? type.max : ""}
                        onChange={(e) => updateType(index, { max: Number(e.target.value) })}
                      />
                    </div>
                    <div className="flex items-end justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => setDeleteTarget(type)}
                      >
                        <Trash2 className="size-4" /> Delete
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label className="text-[11px]">Second value label (optional)</Label>
                      <Input
                        value={type.secondaryLabel ?? ""}
                        onChange={(e) => updateType(index, { secondaryLabel: e.target.value })}
                        placeholder="e.g. Diastolic"
                        maxLength={40}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-[11px]">Second value unit (optional)</Label>
                      <Input
                        value={type.secondaryUnit ?? ""}
                        onChange={(e) => updateType(index, { secondaryUnit: e.target.value })}
                        placeholder="mmHg"
                        maxLength={20}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/60 shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Educational information</CardTitle>
            <p className="text-xs text-muted-foreground">
              Shown with the tracker. Do not include individual customer data.
            </p>
          </CardHeader>
          <CardContent>
            <Textarea
              rows={6}
              maxLength={4000}
              id="health-guidance"
              value={educationalContent}
              onChange={(e) => setEducationalContent(e.target.value)}
              placeholder="General guidance about keeping measurements and talking to a doctor."
            />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button onClick={handleSave} disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                Save settings
              </Button>
              <span className="text-xs text-muted-foreground">
                {educationalContent.length}/4000
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add measurement type</DialogTitle>
            <DialogDescription>
              The new type becomes available in the customer Health Tracker immediately.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="new-type-label">Measurement name *</Label>
              <Input
                id="new-type-label"
                value={newType.label}
                onChange={(e) => setNewType({ ...newType, label: e.target.value })}
                placeholder="e.g. Blood pressure"
                maxLength={40}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="new-type-unit">Unit *</Label>
                <Input
                  id="new-type-unit"
                  value={newType.unit}
                  onChange={(e) => setNewType({ ...newType, unit: e.target.value })}
                  placeholder="mmHg"
                  maxLength={20}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-type-min">Minimum *</Label>
                <Input
                  id="new-type-min"
                  type="number"
                  value={newType.min}
                  onChange={(e) => setNewType({ ...newType, min: e.target.value })}
                  placeholder="40"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-type-max">Maximum *</Label>
                <Input
                  id="new-type-max"
                  type="number"
                  value={newType.max}
                  onChange={(e) => setNewType({ ...newType, max: e.target.value })}
                  placeholder="300"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 rounded-xl border p-3 text-sm">
              <input
                type="checkbox"
                checked={newType.secondary}
                onChange={(e) => setNewType({ ...newType, secondary: e.target.checked })}
                className="size-4 accent-[var(--primary)]"
              />
              This reading has two values (for example systolic and diastolic)
            </label>
            {newType.secondary && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="new-secondary-label">Second value label *</Label>
                  <Input
                    id="new-secondary-label"
                    value={newType.secondaryLabel}
                    onChange={(e) =>
                      setNewType({ ...newType, secondaryLabel: e.target.value })
                    }
                    placeholder="e.g. Diastolic"
                    maxLength={40}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-secondary-unit">Second value unit *</Label>
                  <Input
                    id="new-secondary-unit"
                    value={newType.secondaryUnit}
                    onChange={(e) =>
                      setNewType({ ...newType, secondaryUnit: e.target.value })
                    }
                    placeholder="mmHg"
                    maxLength={20}
                  />
                </div>
              </div>
            )}
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" className="h-10" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button className="h-10" onClick={handleAddType} disabled={adding}>
              {adding && <Loader2 className="size-4 animate-spin" />}
              Add type
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteTarget?.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              If this type has historical readings, it will be archived instead of
              deleted so the customer history and original units remain intact.
              Unused types are removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault();
                handleDeleteType();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting && <Loader2 className="mr-1 size-4 animate-spin" />}
              Delete type
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
}
