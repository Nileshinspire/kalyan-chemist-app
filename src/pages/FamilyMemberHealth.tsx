import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useParams } from "react-router";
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
  Activity,
  AlertCircle,
  ChevronRight,
  ClipboardList,
  FileText,
  HeartHandshake,
  Info,
  Loader2,
  Package,
  Pencil,
  Pill,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/context/LanguageContext";
import { MemberAvatar, MemberPhotoDialog } from "@/components/family/MemberPhoto";
import {
  FamilyChip,
  FamilyHero,
  FamilyPage,
  FamilyPrivacyNote,
  FamilySectionCard,
  FamilyStatTile,
} from "@/components/family/FamilyUI";
import {
  MemberFormDialog,
  ReadingDialog,
  ReportDialog,
} from "@/components/family/FamilyDialogs";
import { TrendChart } from "@/components/family/FamilyCharts";
import { readingContextLabel } from "@/components/family/analytics";
import {
  familyPaths,
  useFamilyBack,
  useFamilyNavigate,
} from "@/components/family/FamilyScreens";
import {
  formatFamilyDate,
  formatFamilyDateTime,
  memberAge,
  readingDisplay,
} from "@/components/family/format";
import type {
  FamilyMember,
  FamilySection,
  HealthReading,
  MeasurementType,
} from "@/components/family/types";

type HealthReport = {
  _id: Id<"health_reports">;
  title: string;
  fileName: string;
  recordedAt: number;
  url: string | null;
};

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function FamilyMemberHealth() {
  const { memberId } = useParams<{ memberId: string }>();
  const navigate = useFamilyNavigate();
  const back = useFamilyBack(familyPaths.members);
  const { t } = useLanguage();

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
  const orders = useQuery(
    api.orders.listByMember,
    memberId ? { memberId: memberId as Id<"family_members"> } : "skip",
  );

  const removeReading = useMutation(api.healthTracker.removeReading);
  const removeReport = useMutation(api.healthTracker.removeReport);

  const memberList = (members ?? []) as FamilyMember[];
  const member = memberList.find((m) => m._id === memberId);
  const types = (config?.measurementTypes ?? []) as MeasurementType[];
  const allReadings = (readings ?? []) as HealthReading[];
  const memberReports = (reports ?? []) as HealthReport[];
  const memberPrescriptions = prescriptions ?? [];
  const memberReminders = (reminders ?? []).filter(
    (reminder) => reminder.memberId === memberId,
  );
  const memberOrders = orders ?? [];

  const activeTypes = types.filter((type) => type.isActive !== false);
  const visibleTypes = types.filter(
    (type) => type.isActive !== false || allReadings.some((r) => r.typeKey === type.key),
  );
  const [selectedType, setSelectedType] = useState<string>("");
  const activeType = selectedType || activeTypes[0]?.key || types[0]?.key || "";
  const typeReadings = allReadings.filter((r) => r.typeKey === activeType);
  const latest = typeReadings[0];
  // Only compare compatible readings: same member (this list), same type,
  // same unit and the same measurement context (e.g. fasting glucose).
  const previous = latest
    ? (typeReadings.find(
        (reading) =>
          reading._id !== latest._id &&
          reading.unit === latest.unit &&
          (reading.context ?? "") === (latest.context ?? ""),
      ) ?? null)
    : null;
  const comparison =
    latest && previous ? Number((latest.value - previous.value).toFixed(1)) : null;
  const typeLabel = (key: string) => types.find((type) => type.key === key)?.label ?? key;

  const [photoOpen, setPhotoOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [readingOpen, setReadingOpen] = useState(false);
  const [editingReading, setEditingReading] = useState<HealthReading | null>(null);
  const [deleteReading, setDeleteReading] = useState<HealthReading | null>(null);
  const [deletingReading, setDeletingReading] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  const tiles = useMemo(
    () => [
      {
        key: "records" as FamilySection,
        label: t("healthRecords"),
        count: allReadings.length,
        hint: allReadings[0]
          ? `${typeLabel(allReadings[0].typeKey)} · ${formatFamilyDate(allReadings[0].recordedAt)}`
          : "No readings yet",
        icon: Activity,
      },
      {
        key: "reports" as FamilySection,
        label: t("reports"),
        count: memberReports.length,
        hint: memberReports[0]?.title ?? "No reports yet",
        icon: FileText,
      },
      {
        key: "prescriptions" as FamilySection,
        label: t("prescriptions"),
        count: memberPrescriptions.length,
        hint: memberPrescriptions[0]?.fileName ?? "No prescriptions yet",
        icon: Pill,
      },
      {
        key: "orders" as FamilySection,
        label: t("orders"),
        count: memberOrders.length,
        hint: memberOrders[0]?.invoiceNumber ?? "No orders yet",
        icon: Package,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allReadings.length, memberReports, memberPrescriptions, memberOrders, t, types],
  );

  function openAddReading() {
    setEditingReading(null);
    setReadingOpen(true);
  }

  function openEditReading(reading: HealthReading) {
    setEditingReading(reading);
    setReadingOpen(true);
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
            <HeartHandshake className="size-6" />
          </span>
          <h1 className="mt-4 text-lg font-semibold">{t("selectMember")}</h1>
          <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
            This profile is no longer in your family list.
          </p>
          <Button
            className="mt-4 rounded-xl gradient-primary px-4 text-white shadow-glow"
            onClick={() => navigate(familyPaths.members)}
          >
            {t("familyMembers")}
          </Button>
        </div>
      </FamilyPage>
    );
  }

  const age = memberAge(member.dateOfBirth);
  const hasSelf = memberList.some((m) => m.relationship === "self");

  return (
    <FamilyPage>
      <FamilyHero
        eyebrow={t("familyHealth")}
        title={member.name}
        subtitle={`Private health profile for ${t(member.relationship)} · only your account can see it.`}
        art
        back={back}
        backLabel={t("back")}
        leading={
          <button
            type="button"
            onClick={() => setPhotoOpen(true)}
            className="group/photo relative shrink-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label={`Change photo for ${member.name}`}
          >
            <MemberAvatar
              name={member.name}
              photoUrl={member.photoUrl}
              className="size-14 rounded-2xl text-base shadow-sm ring-1 ring-border/50 sm:size-16 sm:text-lg"
            />
            <span className="absolute -bottom-1 -right-1 flex size-6 items-center justify-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow-sm transition-transform group-hover/photo:scale-105">
              <Upload className="size-3" />
            </span>
          </button>
        }
        chips={
          <>
            <FamilyChip>{t(member.relationship)}</FamilyChip>
            {member.bloodGroup && (
              <FamilyChip tone="danger">{member.bloodGroup}</FamilyChip>
            )}
            {member.gender && (
              <FamilyChip tone="neutral">{t(member.gender)}</FamilyChip>
            )}
            {age !== null && <FamilyChip tone="neutral">{age} yrs</FamilyChip>}
            {member.phone && (
              <FamilyChip tone="neutral">{member.phone}</FamilyChip>
            )}
          </>
        }
        actions={
          <>
            {config?.enabled !== false && (
              <Button
                size="sm"
                className="h-10 w-full gap-2 rounded-xl gradient-primary px-4 text-xs font-semibold text-white shadow-glow hover:brightness-105 sm:w-auto"
                onClick={openAddReading}
                disabled={activeTypes.length === 0}
                title={
                  activeTypes.length === 0
                    ? "No active measurement types are configured"
                    : undefined
                }
              >
                <Plus className="size-4" />
                {t("addReading")}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className="h-10 w-full gap-2 rounded-xl border-border/60 bg-background/70 text-xs font-semibold sm:w-auto"
              onClick={() => navigate(familyPaths.analytics(member._id))}
            >
              <TrendingUp className="size-4" />
              Health analytics
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-10 w-full gap-2 rounded-xl border-border/60 bg-background/70 text-xs font-semibold sm:w-auto"
              onClick={() => setProfileOpen(true)}
            >
              <Pencil className="size-4" />
              {t("editFamilyMember")}
            </Button>
          </>
        }
      />

      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:mt-5 sm:gap-3 lg:grid-cols-4">
        {tiles.map((tile) => (
          <FamilyStatTile
            key={tile.key}
            icon={tile.icon}
            label={tile.label}
            value={tile.count}
            hint={tile.hint}
            onClick={() => navigate(familyPaths.section(member._id, tile.key))}
          />
        ))}
      </div>

      <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(280px,1fr)] lg:gap-5">
        <div className="min-w-0 space-y-4">
          <FamilySectionCard
            icon={Activity}
            title={t("healthTracker")}
            subtitle={t("trackerSubtitle")}
            action={
              config?.enabled !== false ? (
                <Button
                  size="sm"
                  className="h-9 w-full gap-1.5 rounded-xl gradient-primary px-3 text-[11px] font-semibold text-white shadow-glow sm:w-auto"
                  onClick={openAddReading}
                  disabled={activeTypes.length === 0}
                >
                  <Plus className="size-3.5" />
                  {t("addReading")}
                </Button>
              ) : undefined
            }
          >
            {config?.enabled === false ? (
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4 text-sm text-muted-foreground">
                {t("familyHealthDisabled")}
              </div>
            ) : (
              <div className="space-y-4">
                                  <div className="-mx-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <div className="flex w-max min-w-full gap-1 rounded-xl bg-muted/40 p-1 ring-1 ring-inset ring-border/40">
                    {visibleTypes.map((type) => (
                      <button
                        key={type.key}
                        type="button"
                        onClick={() => setSelectedType(type.key)}
                        className={`min-h-10 shrink-0 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                          activeType === type.key
                            ? "bg-background text-primary shadow-sm ring-1 ring-border/60"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {type.label}
                        {type.isActive === false && (
                          <span className="ml-1 text-[9px] uppercase tracking-wide text-muted-foreground">
                            Archived
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                {typeReadings.length === 0 ? (
                  <div className="flex flex-col items-center rounded-xl border border-dashed border-border/70 px-4 py-8 text-center">
                    <Activity className="size-7 text-muted-foreground/70" />
                    <p className="mt-2 text-sm text-muted-foreground">{t("noReadings")}</p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3 rounded-xl"
                      onClick={openAddReading}
                      disabled={activeTypes.length === 0}
                    >
                      {activeTypes.length === 0
                        ? "No active measurement types"
                        : t("addFirstReading")}
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
                      <div className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/[0.10] via-primary/[0.05] to-transparent p-4 shadow-[0_1px_2px_oklch(0_0_0/0.04)]">
                        <div className="absolute right-3 top-3 flex size-8 items-center justify-center rounded-lg bg-primary/10">
                          <Activity className="size-4 text-primary" />
                        </div>
                        <p className="pr-10 text-[10px] font-semibold uppercase tracking-[0.12em] text-primary/80">
                          {t("latestReading")}
                        </p>
                        <p className="mt-1 break-words text-2xl font-bold leading-tight tracking-tight text-foreground">
                          {readingDisplay(latest!)}
                        </p>
                        <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
                          {formatFamilyDateTime(latest!.recordedAt)}
                          {readingContextLabel(latest!)
                            ? ` · ${readingContextLabel(latest!)}`
                            : ""}
                        </p>
                      </div>
                      <div className="rounded-2xl border border-border/60 bg-muted/30 p-4 shadow-[0_1px_2px_oklch(0_0_0/0.03)]">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                          {t("comparison")}
                        </p>
                        {comparison === null ? (
                          <p className="mt-1 text-xs text-muted-foreground">{t("noData")}</p>
                        ) : (
                          <p
                            className={`mt-1 flex flex-wrap items-center gap-1 text-xl font-bold leading-tight ${
                              comparison > 0
                                ? "text-amber-600 dark:text-amber-400"
                                : comparison < 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-foreground"
                            }`}
                          >
                            {comparison > 0 ? (
                              <TrendingUp className="size-4 shrink-0" />
                            ) : comparison < 0 ? (
                              <TrendingDown className="size-4 shrink-0" />
                            ) : null}
                            <span className="break-words">
                              {comparison > 0 ? "+" : ""}
                              {comparison} {latest!.unit}
                            </span>
                          </p>
                        )}
                        <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
                          {t("previousReading")}:{" "}
                          {previous ? readingDisplay(previous) : "—"}
                        </p>
                      </div>
                    </div>

                                          <div className="rounded-2xl border border-border/60 bg-card p-3 shadow-[0_1px_2px_oklch(0_0_0/0.03)] sm:p-4">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                          {t("chart")}
                        </p>
                        <span className="text-[10px] text-muted-foreground">
                          {typeReadings.length} {t("healthRecords")}
                        </span>
                      </div>
                      <TrendChart readings={typeReadings} />
                    </div>

                    <div>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                          {t("readingHistory")}
                        </p>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 gap-1 rounded-lg px-2 text-[10px] text-primary hover:bg-primary/10"
                          onClick={() =>
                            navigate(familyPaths.section(member._id, "records"))
                          }
                        >
                          {t("healthRecords")}
                          <ChevronRight className="size-3" />
                        </Button>
                      </div>
                      <div className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/60">
                        {typeReadings.slice(0, 6).map((reading) => (
                          <div key={reading._id} className="flex items-start gap-2 px-3 py-3">
                            <div className="min-w-0 flex-1">
                              <p className="break-words text-sm font-semibold leading-snug text-foreground">
                                {readingDisplay(reading)}
                              </p>
                              <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                                {formatFamilyDateTime(reading.recordedAt)}
                                {readingContextLabel(reading)
                                  ? ` · ${readingContextLabel(reading)}`
                                  : ""}
                              </p>
                              {reading.notes && (
                                <p className="mt-1 break-words text-[11px] leading-relaxed text-muted-foreground">
                                  {reading.notes}
                                </p>
                              )}
                            </div>
                            <div className="flex shrink-0 gap-0.5">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-9"
                                aria-label={t("editReading")}
                                onClick={() => openEditReading(reading)}
                              >
                                <Pencil className="size-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-9 text-muted-foreground hover:text-destructive"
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

                <div className="flex items-start gap-2 rounded-xl bg-amber-500/[0.07] p-3 text-amber-800 dark:text-amber-300">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <p className="text-[11px] leading-relaxed">{t("disclaimer")}</p>
                </div>
              </div>
            )}
          </FamilySectionCard>

          <FamilySectionCard
            icon={FileText}
            title={t("reports")}
            subtitle={t("reportPrivacy")}
            action={
              <Button
                variant="outline"
                size="sm"
                className="h-9 w-full gap-1.5 rounded-xl border-border/60 text-[11px] sm:w-auto"
                onClick={() => setReportOpen(true)}
              >
                <Upload className="size-3.5" />
                {t("uploadReport")}
              </Button>
            }
          >
            {memberReports.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-sm leading-relaxed text-muted-foreground">
                {t("noReports")}
              </p>
            ) : (
              <div className="divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60">
                {memberReports.slice(0, 3).map((report) => (
                  <div key={report._id} className="flex min-w-0 items-center gap-2 px-3 py-3">
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/[0.07]">
                      <FileText className="size-4 text-primary" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-medium leading-snug">
                        {report.title}
                      </p>
                      <p className="truncate text-[10px] text-muted-foreground">
                        {report.fileName} · {formatFamilyDate(report.recordedAt)}
                      </p>
                    </div>
                    {report.url && (
                      <Button
                        asChild
                        variant="ghost"
                        size="sm"
                        className="h-9 shrink-0 rounded-lg px-2 text-[11px]"
                      >
                        <a href={report.url} target="_blank" rel="noreferrer">
                          {t("viewReport")}
                        </a>
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-9 shrink-0 text-muted-foreground hover:text-destructive"
                      aria-label={t("delete")}
                      onClick={() => handleRemoveReport(report._id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 h-9 w-full justify-between rounded-xl px-3 text-[11px] text-primary hover:bg-primary/10"
              onClick={() => navigate(familyPaths.section(member._id, "reports"))}
            >
              <span>{t("reports")}</span>
              <ChevronRight className="size-3.5" />
            </Button>
          </FamilySectionCard>
        </div>

        <div className="min-w-0 space-y-4">
          <FamilySectionCard
            icon={Pill}
            title={t("prescriptions")}
            action={
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1 rounded-lg px-2 text-[10.5px]"
                onClick={() => navigate(`/upload-prescription?memberId=${member._id}`)}
              >
                <Upload className="size-3" />
                {t("uploadPrescription")}
              </Button>
            }
          >
            {memberPrescriptions.length === 0 ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t("noPrescriptions")}
              </p>
            ) : (
              <div className="space-y-2">
                {memberPrescriptions.slice(0, 3).map((rx) => (
                  <div key={rx._id} className="rounded-xl border border-border/60 p-2.5">
                    <p className="break-words text-xs font-medium leading-snug">
                      {rx.fileName}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="secondary" className="text-[10px] capitalize">
                        {String(rx.status).replace(/_/g, " ")}
                      </Badge>
                      <span className="text-[10px] text-muted-foreground">
                        {formatFamilyDate(rx.createdAt)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 h-8 w-full justify-between rounded-lg px-2 text-[10.5px] text-primary hover:bg-primary/10"
              onClick={() => navigate(familyPaths.section(member._id, "prescriptions"))}
            >
              <span>{t("prescriptions")}</span>
              <ChevronRight className="size-3" />
            </Button>
          </FamilySectionCard>

          <FamilySectionCard
            icon={ShoppingBag}
            title={t("orders")}
            action={
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1 rounded-lg px-2 text-[10.5px]"
                onClick={() => navigate("/products")}
              >
                <ShoppingBag className="size-3" />
                {t("shop")}
              </Button>
            }
          >
            {memberOrders.length === 0 ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                No orders for this member yet. Choose this member at checkout.
              </p>
            ) : (
              <div className="space-y-2">
                {memberOrders.slice(0, 3).map((order) => (
                  <button
                    key={order._id}
                    type="button"
                    onClick={() => navigate(`/account/orders/${order._id}`)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-border/60 p-2.5 text-left transition-colors hover:bg-muted/40"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">
                        {order.invoiceNumber ?? "Order"}
                      </p>
                      <p className="text-[10px] capitalize text-muted-foreground">
                        {String(order.status).replace(/_/g, " ")} ·{" "}
                        {formatFamilyDate(order.createdAt)}
                      </p>
                    </div>
                    <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                  </button>
                ))}
              </div>
            )}
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 min-w-0 rounded-lg px-2 text-[10.5px] text-primary hover:bg-primary/10"
                onClick={() => navigate(familyPaths.section(member._id, "orders"))}
              >
                <ClipboardList className="size-3 shrink-0" />
                <span className="truncate">{t("orders")}</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 min-w-0 rounded-lg px-2 text-[10.5px] hover:bg-muted"
                onClick={() => navigate("/account/orders")}
              >
                <span className="truncate">{t("myOrders")}</span>
              </Button>
            </div>
          </FamilySectionCard>

          <FamilySectionCard
            icon={Pill}
            title={t("reminders")}
            action={
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1 rounded-lg px-2 text-[10.5px]"
                onClick={() => navigate(`/account/pill-reminders?member=${member._id}`)}
              >
                <Plus className="size-3" />
                {t("addReminder")}
              </Button>
            }
          >
            {memberReminders.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("noReminders")}</p>
            ) : (
              <div className="space-y-2">
                {memberReminders.slice(0, 3).map((reminder) => (
                  <div
                    key={reminder._id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border/60 p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="break-words text-xs font-medium leading-snug">
                        {reminder.medicineName}
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {reminder.times?.join(", ")}
                      </p>
                    </div>
                    <Badge
                      variant={reminder.isActive ? "secondary" : "outline"}
                      className="text-[10px]"
                    >
                      {reminder.isActive ? t("active") : t("inactive")}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </FamilySectionCard>

          {config?.educationalContent && (
            <FamilySectionCard
              icon={Info}
              title={t("educationalContent")}
              className="border-primary/15 bg-primary/[0.02]"
            >
              <p className="whitespace-pre-line break-words text-xs leading-relaxed text-muted-foreground">
                {config.educationalContent}
              </p>
            </FamilySectionCard>
          )}

          <div className="hidden items-start gap-2.5 rounded-2xl border border-primary/10 bg-primary/[0.03] p-3.5 lg:flex">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            <p className="break-words text-[10.5px] leading-relaxed text-muted-foreground">
              {t("privacyNotice")}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-4 lg:hidden">
        <FamilyPrivacyNote>{t("privacyNotice")}</FamilyPrivacyNote>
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

      <ReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        memberId={member._id}
        memberName={member.name}
      />

      <MemberFormDialog
        open={profileOpen}
        onOpenChange={setProfileOpen}
        member={member}
        hasSelf={hasSelf}
      />

      <MemberPhotoDialog
        open={photoOpen}
        onOpenChange={setPhotoOpen}
        memberId={member._id}
        name={member.name}
        photoUrl={member.photoUrl}
      />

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
              onClick={(e) => {
                e.preventDefault();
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
