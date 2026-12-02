import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useParams, useSearchParams } from "react-router";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Activity,
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Clock,
  FileText,
  Image as ImageIcon,
  Loader2,
  Minus,
  Pencil,
  Pill,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Stethoscope,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  ZoomIn,
} from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/context/LanguageContext";
import { MemberAvatar } from "@/components/family/MemberPhoto";
import { FamilyPage } from "@/components/family/FamilyUI";
import { MemberFormDialog, ReadingDialog, ReportDialog } from "@/components/family/FamilyDialogs";
import { TrendChart } from "@/components/family/FamilyCharts";
import {
  directionText,
  formatDeltaValue,
  readingContextLabel,
} from "@/components/family/analytics";
import { familyPaths, useFamilyBack, useFamilyNavigate } from "@/components/family/FamilyScreens";
import {
  fileSizeLabel,
  formatFamilyDate,
  formatFamilyDateTime,
  memberAge,
  readingDisplay,
} from "@/components/family/format";
import type {
  FamilyMember,
  HealthReading,
  MeasurementType,
} from "@/components/family/types";

type MemberReport = {
  _id: Id<"health_reports">;
  title: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  recordedAt: number;
  url: string | null;
};

type MemberReminder = {
  _id: Id<"pill_reminders">;
  medicineName: string;
  memberId?: Id<"family_members">;
  doctorSchedule?: string;
  times?: string[];
  isActive: boolean;
  todayDoses?: { scheduledFor: number; time: string; isPast: boolean }[];
};

type DoseEvent = {
  reminderId: Id<"pill_reminders">;
  scheduledFor: number;
  status: "taken" | "skipped";
};

type AccountRefill = {
  _id: string;
  isActive: boolean;
  nextReminderAt: number;
  intervalDays: number;
  product?: { name?: string } | null;
};

type Appointment = {
  _id: string;
  doctorName: string;
  specialty: string;
  appointmentDate: string;
  appointmentTime: string;
  status: "pending" | "confirmed" | "completed" | "cancelled";
};

type TabKey = "overview" | "readings" | "reports" | "medicines";

const TABS: { key: TabKey; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "readings", label: "Readings" },
  { key: "reports", label: "Reports" },
  { key: "medicines", label: "Medicines" },
];

const DAY = 24 * 60 * 60 * 1000;

function timeLabel(ms: number) {
  return new Date(ms).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function isTab(value: string | null): value is TabKey {
  return value === "overview" || value === "readings" || value === "reports" || value === "medicines";
}

function profileCompletion(member: FamilyMember) {
  const fields = [
    Boolean(member.name?.trim()),
    Boolean(member.dateOfBirth),
    Boolean(member.gender),
    Boolean(member.bloodGroup),
    Boolean(member.phone),
    Boolean(member.photoUrl),
  ];
  return Math.round((fields.filter(Boolean).length / fields.length) * 100);
}

function SummaryCard({
  label,
  icon: Icon,
  value,
  hint,
  onClick,
}: {
  label: string;
  icon: typeof Activity;
  value: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex min-w-0 flex-col rounded-2xl border border-border/60 bg-card p-3 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
    >
      <div className="flex items-center justify-between gap-1">
        <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          {label}
        </span>
        <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary/[0.08] text-primary">
          <Icon className="size-3.5" />
        </span>
      </div>
      <p className="mt-1.5 truncate text-[15px] font-semibold leading-tight tracking-tight text-foreground">
        {value}
      </p>
      <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-muted-foreground">
        {hint}
      </p>
    </button>
  );
}

export default function FamilyMemberHealth() {
  const { memberId } = useParams<{ memberId: string }>();
  const navigate = useFamilyNavigate();
  const back = useFamilyBack(familyPaths.dashboard);
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const activeTab: TabKey = isTab(tabParam) ? tabParam : "overview";

  const members = useQuery(api.familyHealth.list);
  const config = useQuery(api.healthTracker.getConfig);
  const readings = useQuery(
    api.healthTracker.list,
    memberId ? { memberId: memberId as Id<"family_members"> } : "skip",
  );
  const reports = useQuery(
    api.healthTracker.listReports,
    memberId ? { memberId: memberId as Id<"family_members"> } : "skip",
  );
  const prescriptions = useQuery(
    api.prescriptions.listByMember,
    memberId ? { memberId: memberId as Id<"family_members"> } : "skip",
  );
  const reminders = useQuery(api.pillReminders.list);
  const doseHistory = useQuery(api.pillReminders.history);
  const refillReminders = useQuery(api.refills.listReminders);
  const orders = useQuery(
    api.orders.listByMember,
    memberId ? { memberId: memberId as Id<"family_members"> } : "skip",
  );
  const appointments = useQuery(api.appointments.myAppointments);

  const removeReading = useMutation(api.healthTracker.removeReading);
  const removeReport = useMutation(api.healthTracker.removeReport);
  const recordDose = useMutation(api.pillReminders.recordDose);

  const memberList = (members ?? []) as FamilyMember[];
  const member = memberList.find((item) => item._id === memberId);
  const types = (config?.measurementTypes ?? []) as MeasurementType[];
  const allReadings = (readings ?? []) as HealthReading[];
  const memberReports = [...((reports ?? []) as MemberReport[])].sort(
    (a, b) => b.recordedAt - a.recordedAt,
  );
  const memberPrescriptions = prescriptions ?? [];
  const memberOrders = orders ?? [];

  const isSelf = member?.relationship === "self";
  const memberReminders = ((reminders ?? []) as unknown as MemberReminder[]).filter(
    (reminder) =>
      reminder.memberId === memberId || (isSelf && !reminder.memberId),
  );
  const history = (doseHistory ?? []) as unknown as DoseEvent[];
  const doseStatus = useMemo(() => {
    const map = new Map<string, "taken" | "skipped">();
    history.forEach((event) => {
      map.set(`${event.reminderId}:${event.scheduledFor}`, event.status);
    });
    return map;
  }, [history]);

  const todayDoses = useMemo(() => {
    const slots = memberReminders.flatMap((reminder) =>
      (reminder.todayDoses ?? []).map((slot) => ({
        reminder,
        ...slot,
        status: doseStatus.get(`${reminder._id}:${slot.scheduledFor}`) ?? null,
      })),
    );
    return slots.sort((a, b) => a.scheduledFor - b.scheduledFor);
  }, [memberReminders, doseStatus]);

  const nextDose = todayDoses.find(
    (slot) => !slot.status && slot.scheduledFor >= Date.now() - 2 * 60 * 1000,
  ) ?? todayDoses.find((slot) => !slot.status) ?? null;
  const completedDoses = todayDoses.filter((slot) => slot.status === "taken").length;

  const activeTypes = types.filter((type) => type.isActive !== false);
  const visibleTypes = types.filter(
    (type) => type.isActive !== false || allReadings.some((r) => r.typeKey === type.key),
  );
  const [selectedType, setSelectedType] = useState<string>("");
  const activeType = selectedType || activeTypes[0]?.key || types[0]?.key || "";
  const type = types.find((item) => item.key === activeType);
  const typeReadings = useMemo(
    () => allReadings.filter((reading) => reading.typeKey === activeType),
    [allReadings, activeType],
  );
  const latest = typeReadings[0] ?? null;
  const previous = latest
    ? typeReadings.find(
        (reading) =>
          reading._id !== latest._id &&
          reading.unit === latest.unit &&
          (reading.context ?? "") === (latest.context ?? ""),
      ) ?? null
    : null;
  const delta = latest && previous ? Number((latest.value - previous.value).toFixed(1)) : null;
  const latestAny = allReadings[0] ?? null;

  const [profileOpen, setProfileOpen] = useState(false);
  const [readingOpen, setReadingOpen] = useState(false);
  const [editingReading, setEditingReading] = useState<HealthReading | null>(null);
  const [deleteReading, setDeleteReading] = useState<HealthReading | null>(null);
  const [deletingReading, setDeletingReading] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [viewingReport, setViewingReport] = useState<MemberReport | null>(null);
  const [zoom, setZoom] = useState(1);
  const [compareBaseId, setCompareBaseId] = useState("");
  const [compareLatestId, setCompareLatestId] = useState("");
  const [busyDose, setBusyDose] = useState<string | null>(null);

  useEffect(() => {
    setSelectedType("");
  }, [memberId]);

  function setTab(next: TabKey) {
    const params = new URLSearchParams(searchParams);
    if (next === "overview") params.delete("tab");
    else params.set("tab", next);
    setSearchParams(params, { replace: true });
  }

  function openReport(report: MemberReport) {
    setZoom(1);
    setViewingReport(report);
  }

  async function handleDeleteReading() {
    if (!deleteReading) return;
    setDeletingReading(true);
    try {
      await removeReading({ readingId: deleteReading._id });
      toast.success(t("readingDeleted"));
      setDeleteReading(null);
    } catch (error: unknown) {
      toast.error(errorText(error, t("somethingWentWrong")));
    } finally {
      setDeletingReading(false);
    }
  }

  async function handleRemoveReport(reportId: Id<"health_reports">) {
    try {
      await removeReport({ reportId });
      toast.success("Report removed");
    } catch (error: unknown) {
      toast.error(errorText(error, t("somethingWentWrong")));
    }
  }

  async function handleMarkTaken(reminderId: Id<"pill_reminders">, scheduledFor: number) {
    const key = `${reminderId}:${scheduledFor}`;
    setBusyDose(key);
    try {
      await recordDose({ reminderId, scheduledFor, status: "taken" });
      toast.success("Dose marked as taken");
    } catch (error: unknown) {
      toast.error(errorText(error, "Could not mark this dose as taken"));
    } finally {
      setBusyDose(null);
    }
  }

  if (members === undefined) {
    return (
      <FamilyPage>
        <div className="flex justify-center rounded-2xl border border-border/60 bg-card py-24 shadow-xs">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      </FamilyPage>
    );
  }

  if (!member) {
    return (
      <FamilyPage>
        <div className="flex flex-col items-center justify-center rounded-3xl border border-border/60 bg-card px-5 py-20 text-center shadow-xs">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/[0.08] text-primary ring-1 ring-inset ring-primary/10">
            <Activity className="size-6" />
          </span>
          <h1 className="mt-4 text-lg font-semibold">{t("selectMember")}</h1>
          <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
            This profile is no longer in your family list.
          </p>
          <Button
            className="mt-4 rounded-xl bg-primary px-4 text-primary-foreground"
            onClick={() => navigate(familyPaths.members)}
          >
            {t("familyMembers")}
          </Button>
        </div>
      </FamilyPage>
    );
  }

  const age = memberAge(member.dateOfBirth);
  const hasSelf = memberList.some((item) => item.relationship === "self");
  const completion = profileCompletion(member);
  const refills = ((refillReminders ?? []) as unknown as AccountRefill[])
    .filter((reminder) => reminder.isActive)
    .sort((a, b) => a.nextReminderAt - b.nextReminderAt);
  const nextRefill = refills[0] ?? null;
  const upcomingAppointments = ((appointments ?? []) as unknown as Appointment[])
    .filter(
      (appointment) =>
        appointment.status === "pending" || appointment.status === "confirmed",
    )
    .sort((a, b) =>
      `${a.appointmentDate}${a.appointmentTime}`.localeCompare(
        `${b.appointmentDate}${b.appointmentTime}`,
      ),
    );
  const nextAppointment = upcomingAppointments[0] ?? null;
  const latestReport = memberReports[0] ?? null;
  const reportsByDate = [...memberReports];
  const compareBase =
    reportsByDate.find((report) => report._id === compareBaseId) ?? reportsByDate[1] ?? null;
  const compareLatest =
    reportsByDate.find((report) => report._id === compareLatestId) ?? reportsByDate[0] ?? null;

  return (
    <FamilyPage>
      <div className="mx-auto w-full max-w-4xl">
        <section className="relative isolate overflow-hidden rounded-[26px] bg-gradient-to-br from-[#0b5c46] via-[#0a4c3a] to-[#073a2c] px-4 py-3.5 text-white shadow-[0_20px_50px_-30px_rgba(4,58,44,0.65)] sm:px-5">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <div className="absolute -right-14 -top-16 size-44 rounded-full bg-emerald-300/10 blur-3xl" />
            <div className="absolute -bottom-20 left-1/3 size-40 rounded-full bg-emerald-200/10 blur-3xl" />
          </div>
          <div className="relative">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={back}
                aria-label={t("back")}
                className="flex size-8 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-inset ring-white/20 transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <ArrowLeft className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => setProfileOpen(true)}
                aria-label={t("editFamilyMember")}
                className="flex size-8 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-inset ring-white/20 transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <Pencil className="size-3.5" />
              </button>
            </div>

            <div className="mt-2.5 flex items-center gap-3">
              <MemberAvatar
                name={member.name}
                photoUrl={member.photoUrl}
                className="size-14 rounded-full bg-white/15 text-base ring-2 ring-white/30 [&_span]:text-white"
              />
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-[19px] font-semibold leading-tight tracking-tight text-white">
                  {member.name}
                </h1>
                <p className="mt-0.5 truncate text-[11px] capitalize text-emerald-100/80">
                  {t(member.relationship)}
                  {age !== null ? ` · ${age} yrs` : ""}
                </p>
                <p className="mt-0.5 text-[10px] text-emerald-100/60">
                  {completion === 100
                    ? "Profile complete"
                    : `Profile ${completion}% complete`}
                </p>
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {member.gender && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9.5px] font-medium capitalize text-emerald-50 ring-1 ring-inset ring-white/15">
                  {t(member.gender)}
                </span>
              )}
              {member.bloodGroup && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9.5px] font-medium text-emerald-50 ring-1 ring-inset ring-white/15">
                  Blood group {member.bloodGroup}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[9.5px] font-medium text-emerald-50 ring-1 ring-inset ring-white/15">
                <ShieldCheck className="size-2.5" />
                Private profile
              </span>
            </div>
          </div>
        </section>

        <div className="mt-3 -mx-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div
            role="tablist"
            aria-label="Member health sections"
            className="flex min-w-max gap-1 rounded-2xl border border-border/60 bg-card p-1 shadow-xs"
          >
            {TABS.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(tab.key)}
                  className={`min-h-9 rounded-xl px-3.5 py-1.5 text-[11.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    active
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {activeTab === "overview" && (
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              <SummaryCard
                label="Latest reading"
                icon={Activity}
                value={
                  latestAny
                    ? `${readingDisplay(latestAny)}`
                    : "No readings"
                }
                hint={
                  latestAny
                    ? `${types.find((item) => item.key === latestAny.typeKey)?.label ?? latestAny.typeKey} · ${formatFamilyDate(latestAny.recordedAt)}`
                    : "Record a measurement in Readings"
                }
                onClick={() => setTab("readings")}
              />
              <SummaryCard
                label="Next dose"
                icon={Pill}
                value={nextDose ? timeLabel(nextDose.scheduledFor) : "None today"}
                hint={
                  nextDose
                    ? `${nextDose.reminder.medicineName}${nextDose.status ? ` · ${nextDose.status}` : ""}`
                    : `${completedDoses} completed today`
                }
                onClick={() => setTab("medicines")}
              />
              <SummaryCard
                label="Recent reports"
                icon={FileText}
                value={`${memberReports.length} saved`}
                hint={latestReport ? latestReport.title : "No reports uploaded yet"}
                onClick={() => setTab("reports")}
              />
              <SummaryCard
                label="Next appointment"
                icon={CalendarDays}
                value={nextAppointment ? nextAppointment.appointmentDate : "None"}
                hint={
                  nextAppointment
                    ? `${nextAppointment.doctorName} · ${nextAppointment.appointmentTime}`
                    : "Book from Doctor care"
                }
                onClick={() => navigate("/account/my-appointments")}
              />
            </div>

            <section className="rounded-2xl border border-border/60 bg-card p-3 shadow-xs sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-[13.5px] font-semibold tracking-tight text-foreground">
                    Recent measurements
                  </h2>
                  <p className="text-[10px] text-muted-foreground">
                    Latest saved readings for {member.name}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab("readings")}
                  className="inline-flex shrink-0 items-center gap-0.5 text-[10.5px] font-semibold text-primary hover:underline"
                >
                  View all
                  <ChevronRight className="size-3" />
                </button>
              </div>
              {allReadings.length === 0 ? (
                <p className="mt-2 rounded-xl border border-dashed border-border/70 px-3 py-5 text-center text-[11px] text-muted-foreground">
                  No measurements yet. Open Readings to record the first one.
                </p>
              ) : (
                <div className="mt-2 divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60">
                  {allReadings.slice(0, 4).map((reading) => (
                    <button
                      key={reading._id}
                      type="button"
                      onClick={() => {
                        setSelectedType(reading.typeKey);
                        setTab("readings");
                      }}
                      className="flex w-full min-w-0 items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-primary/[0.03]"
                    >
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/[0.07] text-primary">
                        <Activity className="size-3.5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-semibold text-foreground">
                          {readingDisplay(reading)}
                        </span>
                        <span className="block truncate text-[9.5px] text-muted-foreground">
                          {types.find((item) => item.key === reading.typeKey)?.label ??
                            reading.typeKey}{" "}
                          · {formatFamilyDateTime(reading.recordedAt)}
                        </span>
                      </span>
                      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/50" />
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setTab("medicines")}
                className="flex items-center gap-2.5 rounded-2xl border border-border/60 bg-card p-3 text-left shadow-xs transition-colors hover:border-primary/30"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/[0.08] text-primary">
                  <Pill className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                    Medicines
                  </span>
                  <span className="block truncate text-[12.5px] font-semibold text-foreground">
                    {memberReminders.filter((reminder) => reminder.isActive).length} active
                    schedule{memberReminders.length === 1 ? "" : "s"}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground/50" />
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate(familyPaths.section(member._id, "prescriptions"))
                }
                className="flex items-center gap-2.5 rounded-2xl border border-border/60 bg-card p-3 text-left shadow-xs transition-colors hover:border-primary/30"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/[0.08] text-primary">
                  <ClipboardList className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                    Prescriptions
                  </span>
                  <span className="block truncate text-[12.5px] font-semibold text-foreground">
                    {memberPrescriptions.length} uploaded
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground/50" />
              </button>
              <button
                type="button"
                onClick={() => navigate(familyPaths.section(member._id, "orders"))}
                className="flex items-center gap-2.5 rounded-2xl border border-border/60 bg-card p-3 text-left shadow-xs transition-colors hover:border-primary/30"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/[0.08] text-primary">
                  <ShoppingBag className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                    Orders
                  </span>
                  <span className="block truncate text-[12.5px] font-semibold text-foreground">
                    {memberOrders.length} linked
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground/50" />
              </button>
              <button
                type="button"
                onClick={() => navigate("/account/my-appointments")}
                className="flex items-center gap-2.5 rounded-2xl border border-border/60 bg-card p-3 text-left shadow-xs transition-colors hover:border-primary/30"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/[0.08] text-primary">
                  <Stethoscope className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                    Appointments
                  </span>
                  <span className="block truncate text-[12.5px] font-semibold text-foreground">
                    {upcomingAppointments.length} upcoming
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground/50" />
              </button>
            </section>

            <p className="flex items-start gap-1.5 px-1 text-[10px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary/70" />
              Personal health records, not medical advice. Consult a qualified doctor if a
              reading or report looks unusual.
            </p>
          </div>
        )}

        {activeTab === "readings" && (
          <div className="mt-3 space-y-3">
            <section className="rounded-2xl border border-border/60 bg-card p-3 shadow-xs sm:p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-[13.5px] font-semibold tracking-tight text-foreground">
                    Health tracker
                  </h2>
                  <p className="text-[10px] text-muted-foreground">
                    Actual saved measurements for {member.name}.
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => navigate(familyPaths.analytics(member._id))}
                    className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[10.5px] font-semibold text-primary transition-colors hover:bg-primary/[0.07]"
                  >
                    <TrendingUp className="size-3.5" />
                    Analytics
                  </button>
                  <Button
                    size="sm"
                    disabled={config?.enabled === false || activeTypes.length === 0}
                    onClick={() => {
                      setEditingReading(null);
                      setReadingOpen(true);
                    }}
                    className="h-8 gap-1 rounded-lg bg-primary px-2.5 text-[10.5px] font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    <Plus className="size-3.5" />
                    {t("addReading")}
                  </Button>
                </div>
              </div>

              {config?.enabled === false ? (
                <p className="mt-2 rounded-xl border border-border/60 bg-muted/30 p-3 text-[11px] text-muted-foreground">
                  {t("familyHealthDisabled")}
                </p>
              ) : (
                <>
                  <div className="-mx-1 mt-2.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    <div className="flex w-max gap-1 rounded-xl bg-muted/40 p-1 ring-1 ring-inset ring-border/40">
                      {visibleTypes.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => setSelectedType(item.key)}
                          className={`min-h-8 shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            activeType === item.key
                              ? "bg-background text-primary shadow-sm ring-1 ring-border/60"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {typeReadings.length === 0 ? (
                    <div className="mt-3 rounded-xl border border-dashed border-border/70 px-4 py-8 text-center">
                      <Activity className="mx-auto size-6 text-muted-foreground/60" />
                      <p className="mt-1.5 text-[12px] font-medium text-foreground">
                        No {type?.label ?? "readings"} yet
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                        Use Add reading to record the first measurement. Nothing is
                        overwritten — every entry stays in the history.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="mt-3 grid gap-2 min-[400px]:grid-cols-2">
                        <div className="rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/[0.08] to-transparent p-3">
                          <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-primary/80">
                            Latest reading
                          </p>
                          <p className="mt-0.5 break-words text-2xl font-bold leading-tight tracking-tight text-foreground">
                            {readingDisplay(latest!)}
                          </p>
                          <p className="mt-0.5 text-[10px] text-muted-foreground">
                            {formatFamilyDateTime(latest!.recordedAt)}
                            {readingContextLabel(latest!)
                              ? ` · ${readingContextLabel(latest!)}`
                              : ""}
                          </p>
                        </div>
                        <div className="rounded-2xl border border-border/60 bg-muted/25 p-3">
                          <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            Previous compatible reading
                          </p>
                          {previous && delta !== null ? (
                            <>
                              <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xl font-bold leading-tight">
                                {delta > 0 ? (
                                  <TrendingUp className="size-4 text-amber-600" />
                                ) : delta < 0 ? (
                                  <TrendingDown className="size-4 text-emerald-600" />
                                ) : null}
                                <span className="tabular-nums">
                                  {formatDeltaValue(delta)} {latest!.unit}
                                </span>
                              </p>
                              <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                                {readingDisplay(previous)} ·{" "}
                                {formatFamilyDate(previous.recordedAt)}
                              </p>
                              <p className="text-[9.5px] text-muted-foreground">
                                {directionText(delta > 0 ? "up" : delta < 0 ? "down" : "same")}
                              </p>
                            </>
                          ) : (
                            <p className="mt-1 text-[11px] text-muted-foreground">
                              A comparison appears after a second compatible reading.
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="mt-2.5 rounded-2xl border border-border/60 p-3">
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                            Trend
                          </p>
                          <span className="text-[9.5px] text-muted-foreground">
                            {typeReadings.length} readings
                          </span>
                        </div>
                        <TrendChart readings={typeReadings} />
                      </div>

                      <div className="mt-2.5">
                        <p className="mb-1.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                          Reading history
                        </p>
                        <div className="divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60">
                          {typeReadings.slice(0, 10).map((reading) => (
                            <div key={reading._id} className="flex min-w-0 items-start gap-1.5 px-2.5 py-2.5">
                              <div className="min-w-0 flex-1">
                                <p className="break-words text-[12px] font-semibold leading-snug text-foreground">
                                  {readingDisplay(reading)}
                                </p>
                                <p className="mt-0.5 text-[9.5px] leading-relaxed text-muted-foreground">
                                  {formatFamilyDateTime(reading.recordedAt)}
                                  {readingContextLabel(reading)
                                    ? ` · ${readingContextLabel(reading)}`
                                    : ""}
                                </p>
                                {reading.notes && (
                                  <p className="mt-0.5 break-words text-[10px] leading-relaxed text-muted-foreground">
                                    {reading.notes}
                                  </p>
                                )}
                              </div>
                              <div className="flex shrink-0">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-8"
                                  aria-label={t("editReading")}
                                  onClick={() => {
                                    setEditingReading(reading);
                                    setReadingOpen(true);
                                  }}
                                >
                                  <Pencil className="size-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-8 text-muted-foreground hover:text-destructive"
                                  aria-label={t("delete")}
                                  onClick={() => setDeleteReading(reading)}
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  <p className="mt-2.5 rounded-lg bg-amber-500/[0.07] px-2.5 py-2 text-[10px] leading-relaxed text-amber-800 dark:text-amber-300">
                    {t("disclaimer")}
                  </p>
                </>
              )}
            </section>
          </div>
        )}

        {activeTab === "reports" && (
          <div className="mt-3 space-y-3">
            <section className="rounded-2xl border border-border/60 bg-card p-3 shadow-xs sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-[13.5px] font-semibold tracking-tight text-foreground">
                    Medical reports
                  </h2>
                  <p className="text-[10px] text-muted-foreground">
                    {memberReports.length} document{memberReports.length === 1 ? "" : "s"} saved
                    for {member.name}
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => setReportOpen(true)}
                  className="h-8 gap-1 rounded-lg bg-primary px-2.5 text-[10.5px] font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  <Upload className="size-3.5" />
                  {t("uploadReport")}
                </Button>
              </div>

              {memberReports.length === 0 ? (
                <div className="mt-2.5 rounded-xl border border-dashed border-border/70 px-4 py-8 text-center">
                  <FileText className="mx-auto size-6 text-muted-foreground/60" />
                  <p className="mt-1.5 text-[12px] font-medium text-foreground">
                    No reports yet
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                    Upload a JPG, PNG or PDF lab report and it stays private to your account.
                  </p>
                </div>
              ) : (
                <div className="mt-2.5 space-y-2">
                  {memberReports.map((report) => (
                    <div
                      key={report._id}
                      className="flex min-w-0 items-center gap-2 rounded-xl border border-border/60 bg-background/60 p-2.5"
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/[0.07] text-primary">
                        {report.fileType.startsWith("image/") ? (
                          <ImageIcon className="size-3.5" />
                        ) : (
                          <FileText className="size-3.5" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11.5px] font-semibold text-foreground">
                          {report.title}
                        </p>
                        <p className="truncate text-[9.5px] text-muted-foreground">
                          {report.fileType.startsWith("image/") ? "Image" : "PDF document"} ·{" "}
                          {formatFamilyDate(report.recordedAt)} ·{" "}
                          {fileSizeLabel(report.fileSize)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openReport(report)}
                        className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-border/70 px-2 text-[10px] font-semibold text-foreground transition-colors hover:bg-muted"
                      >
                        View
                        <ChevronRight className="size-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveReport(report._id)}
                        aria-label={`Remove ${report.title}`}
                        className="flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/[0.08] hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {memberReports.length >= 2 && (
              <section className="rounded-2xl border border-border/60 bg-card p-3 shadow-xs sm:p-4">
                <h2 className="text-[13.5px] font-semibold tracking-tight text-foreground">
                  Compare reports
                </h2>
                <p className="text-[10px] text-muted-foreground">
                  Open two saved documents side by side. Values are never extracted or
                  invented.
                </p>
                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  <label className="block min-w-0">
                    <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      Earlier report
                    </span>
                    <select
                      value={compareBaseId || reportsByDate[1]?._id || ""}
                      onChange={(event) => setCompareBaseId(event.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-border/60 bg-background px-2 text-[11px] font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                      {reportsByDate.map((report) => (
                        <option key={report._id} value={report._id}>
                          {report.title} · {formatFamilyDate(report.recordedAt)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block min-w-0">
                    <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      Later report
                    </span>
                    <select
                      value={compareLatestId || reportsByDate[0]?._id || ""}
                      onChange={(event) => setCompareLatestId(event.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-border/60 bg-background px-2 text-[11px] font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                      {reportsByDate.map((report) => (
                        <option key={report._id} value={report._id}>
                          {report.title} · {formatFamilyDate(report.recordedAt)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  {[compareBase, compareLatest].map((report, index) =>
                    report ? (
                      <div
                        key={`${report._id}-${index}`}
                        className="flex min-w-0 flex-col rounded-xl border border-border/60 bg-muted/25 p-2.5"
                      >
                        <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                          {index === 0 ? "Earlier" : "Later"}
                        </p>
                        <p className="truncate text-[11.5px] font-semibold text-foreground">
                          {report.title}
                        </p>
                        <p className="truncate text-[9.5px] text-muted-foreground">
                          {formatFamilyDate(report.recordedAt)} ·{" "}
                          {fileSizeLabel(report.fileSize)}
                        </p>
                        <button
                          type="button"
                          onClick={() => openReport(report)}
                          className="mt-2 inline-flex h-7 w-fit items-center gap-0.5 rounded-lg border border-border/70 px-2 text-[10px] font-semibold text-foreground transition-colors hover:bg-background"
                        >
                          View report
                          <ChevronRight className="size-3" />
                        </button>
                      </div>
                    ) : null,
                  )}
                </div>
                <p className="mt-2 rounded-lg bg-muted/40 px-2.5 py-2 text-[9.5px] leading-relaxed text-muted-foreground">
                  Uploaded reports are stored as documents only, so printed test values are
                  not read automatically. Nothing is compared or invented here — open both
                  originals and check each report&apos;s own reference ranges.
                </p>
              </section>
            )}
          </div>
        )}

        {activeTab === "medicines" && (
          <div className="mt-3 space-y-3">
            <section className="rounded-2xl border border-border/60 bg-card p-3 shadow-xs sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-[13.5px] font-semibold tracking-tight text-foreground">
                    Today's medicines
                  </h2>
                  <p className="text-[10px] text-muted-foreground">
                    {completedDoses} of {todayDoses.length} dose
                    {todayDoses.length === 1 ? "" : "s"} completed
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/account/pill-reminders?member=${member._id}`)
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-2.5 text-[10.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  <Plus className="size-3.5" />
                  Add medicine
                </button>
              </div>

              {todayDoses.length === 0 ? (
                <div className="mt-2.5 rounded-xl border border-dashed border-border/70 px-4 py-8 text-center">
                  <Pill className="mx-auto size-6 text-muted-foreground/60" />
                  <p className="mt-1.5 text-[12px] font-medium text-foreground">
                    No doses scheduled today
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                    Add a medicine reminder to build a daily schedule for {member.name}.
                  </p>
                </div>
              ) : (
                <ol className="mt-2.5 space-y-2">
                  {todayDoses.map((dose) => {
                    const key = `${dose.reminder._id}:${dose.scheduledFor}`;
                    const due = dose.scheduledFor <= Date.now() + 2 * 60 * 1000;
                    const status = dose.status;
                    return (
                      <li
                        key={key}
                        className="relative flex min-w-0 items-start gap-2.5 rounded-xl border border-border/60 bg-background/60 p-2.5 pl-3"
                      >
                        <span
                          aria-hidden="true"
                          className={`absolute inset-y-2 left-0 w-[3px] rounded-full ${
                            status === "taken"
                              ? "bg-primary"
                              : status === "skipped"
                                ? "bg-muted-foreground/30"
                                : due
                                  ? "bg-amber-400"
                                  : "bg-primary/20"
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-[11.5px] font-semibold leading-tight text-foreground">
                              {dose.reminder.medicineName}
                            </p>
                            <Badge
                              variant={status === "taken" ? "secondary" : "outline"}
                              className="h-4 px-1.5 text-[9px] capitalize"
                            >
                              {status ?? (due ? "due" : "upcoming")}
                            </Badge>
                          </div>
                          <p className="mt-0.5 text-[9.5px] text-muted-foreground">
                            {timeLabel(dose.scheduledFor)}
                            {dose.reminder.doctorSchedule
                              ? ` · ${dose.reminder.doctorSchedule}`
                              : ""}
                          </p>
                        </div>
                        {!status && (
                          <button
                            type="button"
                            disabled={!due || busyDose === key}
                            onClick={() =>
                              handleMarkTaken(dose.reminder._id, dose.scheduledFor)
                            }
                            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-primary/25 bg-primary/[0.06] px-2 text-[9.5px] font-semibold text-primary transition-colors hover:bg-primary/[0.12] disabled:cursor-not-allowed disabled:border-border/60 disabled:bg-muted disabled:text-muted-foreground"
                          >
                            {busyDose === key ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : due ? (
                              "Mark taken"
                            ) : (
                              "Upcoming"
                            )}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}

              <button
                type="button"
                onClick={() => navigate(`/account/pill-reminders?member=${member._id}`)}
                className="mt-2 inline-flex items-center gap-0.5 text-[10px] font-semibold text-primary hover:underline"
              >
                Manage reminders and history
                <ChevronRight className="size-3" />
              </button>
            </section>

            <section className="rounded-2xl border border-border/60 bg-card p-3 shadow-xs sm:p-4">
              <div className="flex items-center gap-2">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/[0.08] text-primary">
                  <Clock className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[13px] font-semibold tracking-tight text-foreground">
                    Refill alerts
                  </h2>
                  <p className="text-[10px] text-muted-foreground">
                    Account refill reminders for regular medicines.
                  </p>
                </div>
              </div>
              {nextRefill ? (
                <div className="mt-2 space-y-2">
                  {refills.slice(0, 3).map((refill) => {
                    const days = Math.ceil((refill.nextReminderAt - Date.now()) / DAY);
                    return (
                      <div
                        key={refill._id}
                        className="flex min-w-0 items-center gap-2 rounded-xl border border-border/60 px-2.5 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[11.5px] font-semibold text-foreground">
                            {refill.product?.name ?? "Regular medicine"}
                          </p>
                          <p className="text-[9.5px] text-muted-foreground">
                            {days <= 0
                              ? "Refill due now"
                              : `Refill in ${days} day${days === 1 ? "" : "s"}`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate("/refill")}
                          className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-primary/25 bg-primary/[0.06] px-2 text-[9.5px] font-semibold text-primary transition-colors hover:bg-primary/[0.12]"
                        >
                          Reorder
                          <ChevronRight className="size-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-2 text-[10.5px] leading-relaxed text-muted-foreground">
                  No active refill reminders. Set one up from a medicine you buy regularly.
                </p>
              )}
              <button
                type="button"
                onClick={() => navigate("/refill")}
                className="mt-2 inline-flex items-center gap-0.5 text-[10px] font-semibold text-primary hover:underline"
              >
                Open refill centre
                <ChevronRight className="size-3" />
              </button>
            </section>

            <p className="flex items-start gap-1.5 px-1 text-[10px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary/70" />
              Medicines and doses come from your existing reminders. This screen never
              prescribes or changes a dose.
            </p>
          </div>
        )}
      </div>

      <ReadingDialog
        open={readingOpen}
        onOpenChange={setReadingOpen}
        memberId={member._id}
        memberName={member.name}
        types={types}
        editing={editingReading}
        defaultTypeKey={activeType}
        onSaved={(key) => setSelectedType(key)}
      />

      <MemberFormDialog
        open={profileOpen}
        onOpenChange={setProfileOpen}
        member={member}
        hasSelf={hasSelf}
      />

      <ReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        memberId={member._id}
        memberName={member.name}
      />

      <Dialog open={!!viewingReport} onOpenChange={(open) => !open && setViewingReport(null)}>
        <DialogContent className="max-w-3xl gap-3 p-4">
          <DialogHeader className="pr-8">
            <DialogTitle className="truncate text-base">{viewingReport?.title}</DialogTitle>
            <DialogDescription className="truncate text-[11px]">
              {viewingReport?.fileName} ·{" "}
              {viewingReport ? formatFamilyDate(viewingReport.recordedAt) : ""} ·{" "}
              {viewingReport ? fileSizeLabel(viewingReport.fileSize) : ""}
            </DialogDescription>
          </DialogHeader>

          {viewingReport?.url ? (
            <>
              {viewingReport.fileType.startsWith("image/") && (
                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    aria-label="Zoom out"
                    onClick={() => setZoom((value) => Math.max(0.5, Number((value - 0.25).toFixed(2))))}
                    className="flex size-8 items-center justify-center rounded-lg border border-border/70 text-foreground transition-colors hover:bg-muted"
                  >
                    <Minus className="size-3.5" />
                  </button>
                  <span className="min-w-12 text-center text-[10.5px] font-semibold tabular-nums text-muted-foreground">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    onClick={() => setZoom((value) => Math.min(3, Number((value + 0.25).toFixed(2))))}
                    className="flex size-8 items-center justify-center rounded-lg border border-border/70 text-foreground transition-colors hover:bg-muted"
                  >
                    <ZoomIn className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="h-8 rounded-lg border border-border/70 px-2 text-[10px] font-semibold text-foreground transition-colors hover:bg-muted"
                  >
                    Fit
                  </button>
                </div>
              )}
              <div className="max-h-[58vh] overflow-auto rounded-xl border border-border/60 bg-muted/30">
                {viewingReport.fileType.startsWith("image/") ? (
                  <img
                    src={viewingReport.url}
                    alt={viewingReport.title}
                    style={{ transform: `scale(${zoom})`, transformOrigin: "top center" }}
                    className="mx-auto max-h-[54vh] w-auto object-contain transition-transform"
                  />
                ) : (
                  <iframe
                    src={viewingReport.url}
                    title={viewingReport.title}
                    className="h-[54vh] w-full"
                  />
                )}
              </div>
              <p className="text-[9.5px] leading-relaxed text-muted-foreground">
                {viewingReport.fileType.startsWith("image/")
                  ? "Zoom controls apply to this image. The original file is unchanged."
                  : "Use the PDF viewer's own controls to zoom or fit the page."}
              </p>
            </>
          ) : (
            <p className="rounded-xl border border-dashed border-border/70 px-3 py-8 text-center text-[11px] text-muted-foreground">
              The original file is not available for preview. It stays stored with this
              report.
            </p>
          )}

          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              variant="outline"
              size="sm"
              className="h-9 rounded-lg"
              onClick={() => setViewingReport(null)}
            >
              <ArrowLeft className="size-3.5" />
              Back
            </Button>
            {viewingReport?.url && (
              <Button asChild size="sm" className="h-9 rounded-lg bg-primary text-primary-foreground">
                <a href={viewingReport.url} target="_blank" rel="noreferrer">
                  Open original
                </a>
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!deleteReading}
        onOpenChange={(open) => !open && setDeleteReading(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteReadingConfirm")}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteReadingBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingReading}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={deletingReading}
              onClick={(event) => {
                event.preventDefault();
                handleDeleteReading();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletingReading && <Loader2 className="mr-1 size-4 animate-spin" />}
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </FamilyPage>
  );
}
