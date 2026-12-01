import { useState } from "react";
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
  ChevronRight,
  ClipboardList,
  FileText,
  HeartHandshake,
  Loader2,
  Package,
  Pencil,
  Pill,
  Plus,
  ShoppingBag,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/context/LanguageContext";
import {
  FamilyChip,
  FamilyEmptyState,
  FamilyHero,
  FamilyPage,
  FamilyPrivacyNote,
  FamilySectionCard,
} from "@/components/family/FamilyUI";
import { ReadingDialog, ReportDialog } from "@/components/family/FamilyDialogs";
import {
  familyPaths,
  useFamilyBack,
  useFamilyNavigate,
} from "@/components/family/FamilyScreens";
import {
  fileSizeLabel,
  formatFamilyDate,
  formatFamilyDateTime,
  readingDisplay,
} from "@/components/family/format";
import { readingContextLabel } from "@/components/family/analytics";
import {
  isFamilySection,
  type FamilyMember,
  type HealthReading,
  type MeasurementType,
} from "@/components/family/types";

const META = {
  records: {
    titleKey: "healthRecords",
    icon: Activity,
    subtitle: "Every reading saved for this member, newest first.",
  },
  reports: {
    titleKey: "reports",
    icon: FileText,
    subtitle: "Lab reports and scans uploaded for this member.",
  },
  prescriptions: {
    titleKey: "prescriptions",
    icon: Pill,
    subtitle: "Prescriptions uploaded for this member and their review status.",
  },
  orders: {
    titleKey: "orders",
    icon: Package,
    subtitle: "Orders placed for this member from your account.",
  },
} as const;

type HealthReport = {
  _id: Id<"health_reports">;
  title: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  recordedAt: number;
  url: string | null;
};

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** A single member section, opened as its own screen with a reverse slide on Back. */
export default function FamilyMemberSection() {
  const { memberId, section } = useParams<{ memberId: string; section: string }>();
  const navigate = useFamilyNavigate();
  const { t } = useLanguage();
  const validSection = isFamilySection(section);
  const activeSection = validSection ? section : "records";
  const meta = META[activeSection];
  const back = useFamilyBack(memberId ? familyPaths.member(memberId) : familyPaths.members);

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
  const orders = useQuery(
    api.orders.listByMember,
    memberId ? { memberId: memberId as Id<"family_members"> } : "skip",
  );
  const removeReading = useMutation(api.healthTracker.removeReading);
  const removeReport = useMutation(api.healthTracker.removeReport);

  const memberList = (members ?? []) as FamilyMember[];
  const member = memberList.find((m) => m._id === memberId);
  const types = (config?.measurementTypes ?? []) as MeasurementType[];
  const activeTypes = types.filter((type) => type.isActive !== false);
  const allReadings = (readings ?? []) as HealthReading[];
  const memberReports = (reports ?? []) as HealthReport[];
  const memberPrescriptions = prescriptions ?? [];
  const memberOrders = orders ?? [];
  const typeLabel = (key: string) => types.find((type) => type.key === key)?.label ?? key;

  const [readingOpen, setReadingOpen] = useState(false);
  const [editingReading, setEditingReading] = useState<HealthReading | null>(null);
  const [deleteReading, setDeleteReading] = useState<HealthReading | null>(null);
  const [deletingReading, setDeletingReading] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [compareBaseId, setCompareBaseId] = useState("");
  const [compareLatestId, setCompareLatestId] = useState("");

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

  if (!member || !validSection) {
    return (
      <FamilyPage>
        <div className="flex flex-col items-center justify-center rounded-3xl border border-border/60 bg-card px-5 py-20 text-center shadow-xs">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/[0.08] text-primary ring-1 ring-inset ring-primary/10">
            <HeartHandshake className="size-6" />
          </span>
          <h1 className="mt-4 text-lg font-semibold">{t("selectMember")}</h1>
          <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
            This Family Health screen is no longer available.
          </p>
          <Button
            className="mt-4 rounded-xl gradient-primary px-4 text-white shadow-glow"
            onClick={() =>
              navigate(memberId ? familyPaths.member(memberId) : familyPaths.members)
            }
          >
            {t("familyHealth")}
          </Button>
        </div>
      </FamilyPage>
    );
  }

  const count =
    activeSection === "records"
      ? allReadings.length
      : activeSection === "reports"
        ? memberReports.length
        : activeSection === "prescriptions"
          ? memberPrescriptions.length
          : memberOrders.length;
  const trackedTypes = new Set(allReadings.map((reading) => reading.typeKey)).size;
  const reportsByDate = [...memberReports].sort((a, b) => b.recordedAt - a.recordedAt);
  const compareBaseReport =
    reportsByDate.find((report) => report._id === compareBaseId) ?? reportsByDate[1] ?? null;
  const compareLatestReport =
    reportsByDate.find((report) => report._id === compareLatestId) ?? reportsByDate[0] ?? null;

  return (
    <FamilyPage>
      <FamilyHero
        eyebrow={`${member.name} · ${t("familyHealth")}`}
        title={t(meta.titleKey)}
        subtitle={meta.subtitle}
        icon={meta.icon}
        compact
        back={back}
        backLabel={t("back")}
        chips={
          <>
            <FamilyChip tone="neutral">{member.name}</FamilyChip>
            <FamilyChip>
              {count} {t(meta.titleKey)}
            </FamilyChip>
            {activeSection === "records" && trackedTypes > 0 && (
              <FamilyChip tone="neutral">{trackedTypes} measurements</FamilyChip>
            )}
          </>
        }
        actions={
          activeSection === "records" ? (
            <Button
              size="sm"
              className="h-10 w-full gap-2 rounded-xl gradient-primary px-4 text-xs font-semibold text-white shadow-glow hover:brightness-105 sm:w-auto"
              onClick={() => {
                setEditingReading(null);
                setReadingOpen(true);
              }}
              disabled={config?.enabled === false || activeTypes.length === 0}
            >
              <Plus className="size-4" />
              {t("addReading")}
            </Button>
          ) : activeSection === "reports" ? (
            <Button
              size="sm"
              className="h-10 w-full gap-2 rounded-xl gradient-primary px-4 text-xs font-semibold text-white shadow-glow hover:brightness-105 sm:w-auto"
              onClick={() => setReportOpen(true)}
            >
              <Upload className="size-4" />
              {t("uploadReport")}
            </Button>
          ) : activeSection === "prescriptions" ? (
            <Button
              size="sm"
              className="h-10 w-full gap-2 rounded-xl gradient-primary px-4 text-xs font-semibold text-white shadow-glow hover:brightness-105 sm:w-auto"
              onClick={() => navigate(`/upload-prescription?memberId=${member._id}`)}
            >
              <Upload className="size-4" />
              {t("uploadPrescription")}
            </Button>
          ) : (
            <>
              <Button
                size="sm"
                className="h-10 w-full gap-2 rounded-xl gradient-primary px-4 text-xs font-semibold text-white shadow-glow hover:brightness-105 sm:w-auto"
                onClick={() => navigate("/products")}
              >
                <ShoppingBag className="size-4" />
                {t("shop")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-10 w-full gap-2 rounded-xl border-border/60 bg-background/70 text-xs font-semibold sm:w-auto"
                onClick={() => navigate("/account/orders")}
              >
                <ClipboardList className="size-4" />
                {t("myOrders")}
              </Button>
            </>
          )
        }
      />

      <div className="mt-4 sm:mt-5">
        <FamilySectionCard
          icon={meta.icon}
          title={`${member.name} · ${t(meta.titleKey)}`}
          subtitle="Only records linked to this family member are shown."
        >
          {activeSection === "records" &&
            (allReadings.length === 0 ? (
              <FamilyEmptyState
                icon={Activity}
                title="No health records yet"
                body={`Add a reading to start a measurement history for ${member.name}.`}
                
              />
            ) : (
              <div className="divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60">
                {allReadings.map((reading) => (
                  <div key={reading._id} className="flex min-w-0 items-start gap-2 px-3 py-3">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/[0.07] text-primary">
                      <Activity className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-semibold leading-snug text-foreground">
                        {readingDisplay(reading)}
                      </p>
                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                        {typeLabel(reading.typeKey)}
                        {readingContextLabel(reading)
                          ? ` · ${readingContextLabel(reading)}`
                          : ""}{" "}
                        · {formatFamilyDateTime(reading.recordedAt)}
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
            ))}

          {activeSection === "reports" &&
            (memberReports.length === 0 ? (
              <FamilyEmptyState
                icon={FileText}
                title={`No reports for ${member.name}`}
                body="Upload a lab report or scanned prescription to keep it with this member."
                
              />
            ) : (
              <div className="divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60">
                {memberReports.map((report) => (
                  <div key={report._id} className="flex min-w-0 items-center gap-2 px-3 py-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/[0.07] text-primary">
                      <FileText className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{report.title}</p>
                      <p className="truncate text-[10px] text-muted-foreground">
                        {report.fileName} · {fileSizeLabel(report.fileSize)} ·{" "}
                        {formatFamilyDate(report.recordedAt)}
                      </p>
                    </div>
                    {report.url && (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="h-8 shrink-0 rounded-lg text-[10.5px]"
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
            ))}

          {activeSection === "prescriptions" &&
            (memberPrescriptions.length === 0 ? (
              <FamilyEmptyState
                icon={Pill}
                title={`No prescriptions for ${member.name}`}
                body="Prescriptions uploaded for this member will appear here with their review status."
                
              />
            ) : (
              <div className="divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60">
                {memberPrescriptions.map((rx) => (
                  <div key={rx._id} className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/[0.07] text-primary">
                      <Pill className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{rx.fileName}</p>
                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                        Uploaded {formatFamilyDate(rx.createdAt)}
                      </p>
                    </div>
                    <Badge variant="secondary" className="shrink-0 text-[10px] capitalize">
                      {String(rx.status).replace(/_/g, " ")}
                    </Badge>
                    {rx.fileUrl && (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="h-8 shrink-0 rounded-lg text-[10.5px]"
                      >
                        <a href={rx.fileUrl} target="_blank" rel="noreferrer">
                          Preview
                        </a>
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            ))}

          {activeSection === "orders" &&
            (memberOrders.length === 0 ? (
              <FamilyEmptyState
                icon={Package}
                title={`No orders for ${member.name}`}
                body="Choose this member at checkout to link an order to their profile."
                
              />
            ) : (
              <div className="divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60">
                {memberOrders.map((order) => (
                  <button
                    key={order._id}
                    type="button"
                    onClick={() => navigate(`/account/orders/${order._id}`)}
                    className="flex w-full min-w-0 items-center gap-2 px-3 py-3 text-left transition-colors hover:bg-primary/[0.035]"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/[0.07] text-primary">
                      <Package className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {order.invoiceNumber ?? "Order"}
                      </span>
                      <span className="block text-[10px] capitalize text-muted-foreground">
                        {String(order.status).replace(/_/g, " ")} ·{" "}
                        {formatFamilyDate(order.createdAt)}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                ))}
              </div>
            ))}
        </FamilySectionCard>
      </div>


      {activeSection === "reports" && memberReports.length >= 2 && (
        <div className="mt-4 sm:mt-5">
          <FamilySectionCard
            icon={FileText}
            title="Compare reports"
            subtitle="Choose two saved reports to review them side by side."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Earlier report
                </span>
                <select
                  value={compareBaseId || reportsByDate[1]._id}
                  onChange={(event) => setCompareBaseId(event.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-border/60 bg-background px-2.5 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  {reportsByDate.map((report) => (
                    <option key={report._id} value={report._id}>
                      {report.title} · {formatFamilyDate(report.recordedAt)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Later report
                </span>
                <select
                  value={compareLatestId || reportsByDate[0]._id}
                  onChange={(event) => setCompareLatestId(event.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-border/60 bg-background px-2.5 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  {reportsByDate.map((report) => (
                    <option key={report._id} value={report._id}>
                      {report.title} · {formatFamilyDate(report.recordedAt)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {[compareBaseReport, compareLatestReport].map((report, index) =>
                report ? (
                  <div
                    key={`${report._id}-${index}`}
                    className="flex min-w-0 flex-col rounded-xl border border-border/60 bg-muted/25 p-3"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                      {index === 0 ? "Earlier" : "Later"}
                    </p>
                    <p className="mt-1 truncate text-sm font-semibold text-foreground">
                      {report.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {formatFamilyDate(report.recordedAt)} · {report.fileName}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {fileSizeLabel(report.fileSize)}
                    </p>
                    {report.url ? (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="mt-2 h-8 w-fit rounded-lg text-[10.5px]"
                      >
                        <a href={report.url} target="_blank" rel="noreferrer">
                          {t("viewReport")}
                        </a>
                      </Button>
                    ) : (
                      <p className="mt-2 text-[10px] text-muted-foreground">
                        The original file is not available for preview.
                      </p>
                    )}
                  </div>
                ) : null,
              )}
            </div>

            <div className="mt-3 flex items-start gap-2 rounded-xl bg-muted/40 p-3">
              <FileText className="mt-0.5 size-3.5 shrink-0 text-primary" />
              <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                Test values are not extracted from uploaded documents, so nothing is compared
                automatically. Open both originals above and compare the printed values against
                each report&apos;s own reference ranges.
              </p>
            </div>
          </FamilySectionCard>
        </div>
      )}

      <div className="mt-4">
        <FamilyPrivacyNote>{t("privacyNotice")}</FamilyPrivacyNote>
      </div>

      <ReadingDialog
        open={readingOpen}
        onOpenChange={setReadingOpen}
        memberId={member._id}
        memberName={member.name}
        types={types}
        editing={editingReading}
        defaultTypeKey={activeTypes[0]?.key}
      />

      <ReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        memberId={member._id}
        memberName={member.name}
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
