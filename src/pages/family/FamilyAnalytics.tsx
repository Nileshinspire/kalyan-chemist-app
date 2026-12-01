import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { useParams } from "react-router";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Activity,
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CalendarRange,
  HeartHandshake,
  Info,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import {
  FamilyChip,
  FamilyEmptyState,
  FamilyHero,
  FamilyPage,
  FamilyPrivacyNote,
  FamilySectionCard,
} from "@/components/family/FamilyUI";
import { MeasurementChart, TrendChart } from "@/components/family/FamilyCharts";
import {
  DATE_FILTERS,
  buildSeries,
  compareLatest,
  compareLongTerm,
  comparePeriods,
  contextLabel,
  contextOptions,
  directionText,
  filterWindow,
  formatDeltaValue,
  readingContextLabel,
  sortReadings,
  summarizeWindow,
  type DateFilterKey,
  type Delta,
} from "@/components/family/analytics";
import {
  formatFamilyDate,
  formatFamilyDateTime,
  readingDisplay,
} from "@/components/family/format";
import {
  familyPaths,
  useFamilyBack,
  useFamilyNavigate,
} from "@/components/family/FamilyScreens";
import type {
  FamilyMember,
  HealthReading,
  MeasurementType,
} from "@/components/family/types";

type ComparisonMode = "latest" | "period" | "long";

const COMPARISON_MODES: { key: ComparisonMode; label: string; hint: string }[] = [
  { key: "latest", label: "Latest vs previous", hint: "Newest reading compared with the one before it" },
  { key: "period", label: "Period vs period", hint: "This date range compared with the range before it" },
  { key: "long", label: "Long-term progress", hint: "First saved reading compared with the latest" },
];

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function dateInput(ms: number) {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dayStart(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day).getTime();
}

function dayEnd(value: string) {
  const start = dayStart(value);
  return start === null ? null : start + 24 * 60 * 60 * 1000 - 1;
}

function DeltaBadge({ delta, unit }: { delta: Delta; unit: string }) {
  const up = delta.value > 0;
  const same = delta.value === 0;
  return (
    <span className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted px-2 py-1 text-[11px] font-semibold tabular-nums text-foreground">
      {same ? (
        <Minus className="size-3.5 shrink-0 text-muted-foreground" />
      ) : up ? (
        <ArrowUpRight className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
      ) : (
        <ArrowDownRight className="size-3.5 shrink-0 text-primary" />
      )}
      {formatDeltaValue(delta.value)} {unit}
      {delta.percent !== null && (
        <span className="font-medium text-muted-foreground">
          ({formatDeltaValue(delta.percent)}%)
        </span>
      )}
    </span>
  );
}

function ValueRow({
  label,
  value,
  date,
  delta,
  unit,
}: {
  label: string;
  value: string;
  date: number;
  delta?: Delta | null;
  unit?: string;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border/60 bg-background/60 px-3 py-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        {label}
      </p>
      <p className="mt-0.5 break-words text-lg font-bold leading-tight tabular-nums">
        {value}
      </p>
      <p className="mt-0.5 text-[10px] text-muted-foreground">{formatFamilyDate(date)}</p>
      {delta && (
        <div className="mt-1.5">
          <DeltaBadge delta={delta} unit={unit ?? ""} />
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-border/60 bg-background/60 px-3 py-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        {label}
      </p>
      <p className="mt-0.5 break-words text-lg font-bold leading-tight tabular-nums">{value}</p>
      {note && <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{note}</p>}
    </div>
  );
}

/** Dedicated per-member health analytics: comparisons, charts and insights. */
export default function FamilyAnalytics() {
  const { memberId } = useParams<{ memberId: string }>();
  const navigate = useFamilyNavigate();
  const back = useFamilyBack(memberId ? familyPaths.member(memberId) : familyPaths.members);
  const { t } = useLanguage();

  const members = useQuery(api.familyHealth.list);
  const config = useQuery(api.healthTracker.getConfig);
  const readings = useQuery(
    api.healthTracker.list,
    memberId ? { memberId: memberId as Id<"family_members"> } : "skip",
  );

  const memberList = (members ?? []) as FamilyMember[];
  const member = memberList.find((item) => item._id === memberId);
  const types = (config?.measurementTypes ?? []) as MeasurementType[];
  const allReadings = useMemo(() => (readings ?? []) as HealthReading[], [readings]);

  const [selectedTypeKey, setSelectedTypeKey] = useState("");
  const [selectedContext, setSelectedContext] = useState("");
  const [filterKey, setFilterKey] = useState<DateFilterKey>("30d");
  const [customFrom, setCustomFrom] = useState(() => dateInput(Date.now() - 30 * 864e5));
  const [customTo, setCustomTo] = useState(() => dateInput(Date.now()));
  const [mode, setMode] = useState<ComparisonMode>("latest");

  const typesWithData = types.filter(
    (type) => type.isActive !== false || allReadings.some((r) => r.typeKey === type.key),
  );
  const activeType =
    typesWithData.find((type) => type.key === selectedTypeKey) ??
    typesWithData.find((type) => allReadings.some((r) => r.typeKey === type.key)) ??
    typesWithData[0] ??
    null;

  const typeReadings = useMemo(
    () => (activeType ? allReadings.filter((r) => r.typeKey === activeType.key) : []),
    [allReadings, activeType],
  );
  const options = activeType ? contextOptions(activeType.key) : [];
  const latestOverall = sortReadings(typeReadings)[0];
  const activeContext = options.length
    ? options.some((option) => option.key === selectedContext)
      ? selectedContext
      : (latestOverall?.context ??
        options.find((option) => typeReadings.some((r) => r.context === option.key))?.key ??
        options[0].key)
    : "";

  const scoped = useMemo(
    () =>
      options.length
        ? typeReadings.filter((reading) => (reading.context ?? "") === activeContext)
        : typeReadings,
    [typeReadings, options.length, activeContext],
  );

  const range = useMemo(() => {
    if (filterKey === "custom") {
      const rawFrom = dayStart(customFrom);
      const rawTo = dayEnd(customTo);
      if (rawFrom !== null && rawTo !== null) {
        return rawFrom <= rawTo
          ? { from: rawFrom, to: rawTo }
          : { from: rawTo - 864e5 + 1, to: rawFrom + 864e5 - 1 };
      }
    }
    const days = DATE_FILTERS.find((filter) => filter.key === filterKey)?.days ?? 30;
    const now = Date.now();
    return { from: now - days * 864e5, to: now };
  }, [filterKey, customFrom, customTo]);

  const windowReadings = useMemo(
    () => filterWindow(scoped, range.from, range.to),
    [scoped, range],
  );

  const latestComparison = compareLatest(scoped);
  const periodComparison = comparePeriods(scoped, range.from, range.to);
  const longTerm = compareLongTerm(scoped);
  const windowStats = summarizeWindow(scoped, range.from, range.to);
  const chartWindow = windowReadings;
  const chartSeries = activeType ? buildSeries(chartWindow, activeType) : [];

  const windowSorted = useMemo(
    () => [...windowReadings].sort((a, b) => a.recordedAt - b.recordedAt),
    [windowReadings],
  );

  const insights = useMemo(() => {
    const lines: string[] = [];
    if (!activeType) return lines;
    const unit = activeType.unit;
    if (latestComparison?.previous && latestComparison.primary) {
      const direction =
        latestComparison.primary.value === 0
          ? "is unchanged from"
          : latestComparison.primary.value > 0
            ? "is higher than"
            : "is lower than";
      lines.push(
        `Latest ${activeType.label.toLowerCase()} (${readingDisplay(
          latestComparison.latest,
        )}) ${direction} the previous reading (${readingDisplay(
          latestComparison.previous,
        )}) on ${formatFamilyDate(latestComparison.previous.recordedAt)}.`,
      );
    } else if (latestComparison && !latestComparison.previous) {
      lines.push(
        `This is the first ${activeType.label.toLowerCase()} reading saved for ${
          member?.name ?? "this member"
        }.`,
      );
    }
    if (windowStats) {
      lines.push(
        `You recorded ${windowStats.primary.count} ${activeType.label.toLowerCase()} ${
          windowStats.primary.count === 1 ? "reading" : "readings"
        } in the selected period, with an average of ${windowStats.primary.average} ${unit}.`,
      );
      if (windowStats.primary.min !== windowStats.primary.max) {
        lines.push(
          `Lowest was ${windowStats.primary.min} ${unit} on ${formatFamilyDate(
            windowStats.primary.minReading.recordedAt,
          )}; highest was ${windowStats.primary.max} ${unit} on ${formatFamilyDate(
            windowStats.primary.maxReading.recordedAt,
          )}.`,
        );
      }
    }
    if (periodComparison) {
      lines.push(
        `Average ${activeType.label.toLowerCase()} changed by ${formatDeltaValue(
          periodComparison.primary.value,
        )} ${unit} compared with the previous period (${
          periodComparison.previous.primary.count
        } readings).`,
      );
    }
    if (longTerm) {
      lines.push(
        `Across ${longTerm.spanDays} days, ${activeType.label.toLowerCase()} moved from ${readingDisplay(
          longTerm.first,
        )} to ${readingDisplay(longTerm.latest)}.`,
      );
    }
    return lines.slice(0, 5);
  }, [activeType, latestComparison, windowStats, periodComparison, longTerm, member?.name]);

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

  const contextText = activeType ? contextLabel(activeType.key, activeContext) : null;
  const latestWindowReading = sortReadings(windowReadings)[0] ?? null;

  return (
    <FamilyPage>
      <FamilyHero
        eyebrow={`${member.name} · ${t("familyHealth")}`}
        title="Health analytics"
        subtitle="Compare saved readings, follow long-term trends and see how each measurement has changed."
        icon={BarChart3}
        compact
        back={back}
        backLabel={t("back")}
        chips={
          <>
            <FamilyChip tone="neutral">{member.name}</FamilyChip>
            <FamilyChip>
              {allReadings.length} {t("healthRecords")}
            </FamilyChip>
            <FamilyChip icon={ShieldCheck}>{t("privacySecurity")}</FamilyChip>
          </>
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            className="h-10 w-full gap-2 rounded-xl border-border/60 bg-background/70 text-xs font-semibold sm:w-auto"
            onClick={() => navigate(familyPaths.member(member._id))}
          >
            <Activity className="size-4" />
            {t("healthTracker")}
          </Button>
        }
      />

      {config?.enabled === false ? (
        <div className="mt-4 rounded-2xl border border-border/60 bg-card p-4 sm:mt-5">
          <FamilyEmptyState
            icon={Activity}
            title="Health Tracker is unavailable"
            body={t("familyHealthDisabled")}
          />
        </div>
      ) : typeReadings.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-border/60 bg-card p-4 sm:mt-5">
          <FamilyEmptyState
            icon={BarChart3}
            title={`No readings for ${member.name}`}
            body="Add a measurement first and this screen will compare it with the readings that follow."
            action={
              <Button
                variant="outline"
                className="h-10 gap-2 rounded-xl border-border/60 text-xs font-semibold"
                onClick={() => navigate(familyPaths.member(member._id))}
              >
                <Activity className="size-4" /> {t("healthTracker")}
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <div className="mt-4 rounded-2xl border border-border/60 bg-card p-3 shadow-[0_1px_2px_oklch(0_0_0/0.04),0_8px_24px_-12px_oklch(0.42_0.09_170/0.08)] sm:mt-5 sm:p-4">
            <div className="-mx-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <div className="flex w-max min-w-full gap-1 rounded-xl bg-muted/60 p-1">
                {typesWithData.map((type) => {
                  const count = allReadings.filter((r) => r.typeKey === type.key).length;
                  const active = activeType?.key === type.key;
                  return (
                    <button
                      key={type.key}
                      type="button"
                      onClick={() => {
                        setSelectedTypeKey(type.key);
                        setSelectedContext("");
                      }}
                      className={`min-h-10 shrink-0 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                        active
                          ? "bg-background text-primary shadow-sm ring-1 ring-border/60"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {type.label}
                      <span className="ml-1.5 text-[10px] tabular-nums text-muted-foreground">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {options.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                  Context
                </span>
                {options.map((option) => {
                  const count = typeReadings.filter((r) => r.context === option.key).length;
                  return (
                    <button
                      key={option.key}
                      type="button"
                      onClick={() => setSelectedContext(option.key)}
                      className={`min-h-8 rounded-full px-2.5 text-[11px] font-medium ring-1 ring-inset transition-colors ${
                        activeContext === option.key
                          ? "bg-primary/10 text-primary ring-primary/25"
                          : "bg-background text-muted-foreground ring-border/60 hover:text-foreground"
                      }`}
                    >
                      {option.label}
                      <span className="ml-1 tabular-nums">{count}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-3">
              <CalendarRange className="mr-0.5 size-3.5 text-muted-foreground" />
              {DATE_FILTERS.map((filter) => (
                <button
                  key={filter.key}
                  type="button"
                  onClick={() => setFilterKey(filter.key)}
                  className={`min-h-8 rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
                    filterKey === filter.key
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "bg-muted/60 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {filter.label}
                </button>
              ))}
            </div>

            {filterKey === "custom" && (
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="analytics-from" className="text-[10px] text-muted-foreground">
                    From
                  </Label>
                  <Input
                    id="analytics-from"
                    type="date"
                    value={customFrom}
                    max={customTo}
                    onChange={(event) => setCustomFrom(event.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="analytics-to" className="text-[10px] text-muted-foreground">
                    To
                  </Label>
                  <Input
                    id="analytics-to"
                    type="date"
                    value={customTo}
                    min={customFrom}
                    max={dateInput(Date.now())}
                    onChange={(event) => setCustomTo(event.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)] lg:gap-5">
            <div className="min-w-0 space-y-4">
              <FamilySectionCard
                icon={BarChart3}
                title="Compare readings"
                subtitle={`${activeType?.label ?? "Measurement"}${
                  contextText ? ` · ${contextText}` : ""
                } · only readings of the same member, type, unit and context are compared.`}
              >
                <div className="flex flex-wrap gap-1.5">
                  {COMPARISON_MODES.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setMode(item.key)}
                      className={`min-h-9 rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
                        mode === item.key
                          ? "bg-primary/10 text-primary ring-1 ring-inset ring-primary/25"
                          : "bg-muted/60 text-muted-foreground hover:text-foreground"
                      }`}
                      title={item.hint}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="mt-3">
                  {mode === "latest" &&
                    (latestComparison ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
                          <ValueRow
                            label="Latest reading"
                            value={readingDisplay(latestComparison.latest)}
                            date={latestComparison.latest.recordedAt}
                          />
                          <ValueRow
                            label="Previous reading"
                            value={
                              latestComparison.previous
                                ? readingDisplay(latestComparison.previous)
                                : "—"
                            }
                            date={
                              latestComparison.previous?.recordedAt ??
                              latestComparison.latest.recordedAt
                            }
                          />
                        </div>
                        {latestComparison.previous ? (
                          <div className="rounded-xl border border-border/60 bg-muted/30 p-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[11px] font-semibold text-foreground">
                                {activeType?.label}:
                              </span>
                              {latestComparison.primary && (
                                <DeltaBadge
                                  delta={latestComparison.primary}
                                  unit={latestComparison.latest.unit}
                                />
                              )}
                            </div>
                            {latestComparison.secondary && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                <span className="text-[11px] font-semibold text-foreground">
                                  {activeType?.secondaryLabel}:
                                </span>
                                <DeltaBadge
                                  delta={latestComparison.secondary}
                                  unit={
                                    activeType?.secondaryUnit ??
                                    latestComparison.latest.unit
                                  }
                                />
                              </div>
                            )}
                            <p className="mt-2 flex items-center gap-1 text-[11px] leading-relaxed text-muted-foreground">
                              <ArrowRight className="size-3.5 shrink-0" />
                              {directionText(latestComparison.direction)}.
                            </p>
                          </div>
                        ) : (
                          <p className="rounded-xl border border-dashed border-border/70 px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
                            No previous compatible reading yet. The next reading you save will be
                            compared with this one.
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">No readings to compare yet.</p>
                    ))}

                  {mode === "period" &&
                    (periodComparison ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
                          <ValueRow
                            label="This period (average)"
                            value={`${periodComparison.current.primary.average} ${activeType?.unit ?? ""}`}
                            date={periodComparison.current.from}
                          />
                          <ValueRow
                            label="Previous period (average)"
                            value={`${periodComparison.previous.primary.average} ${activeType?.unit ?? ""}`}
                            date={periodComparison.previous.from}
                          />
                        </div>
                        <div className="rounded-xl border border-border/60 bg-muted/30 p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-semibold text-foreground">
                              {activeType?.label}:
                            </span>
                            <DeltaBadge
                              delta={periodComparison.primary}
                              unit={activeType?.unit ?? ""}
                            />
                          </div>
                          {periodComparison.secondary && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              <span className="text-[11px] font-semibold text-foreground">
                                {activeType?.secondaryLabel}:
                              </span>
                              <DeltaBadge
                                delta={periodComparison.secondary}
                                unit={activeType?.secondaryUnit ?? activeType?.unit ?? ""}
                              />
                            </div>
                          )}
                          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                            {periodComparison.current.primary.count} readings this period vs{" "}
                            {periodComparison.previous.primary.count} in the previous period.
                            Ranges: {formatFamilyDate(periodComparison.current.from)} –{" "}
                            {formatFamilyDate(periodComparison.current.to)} and{" "}
                            {formatFamilyDate(periodComparison.previous.from)} –{" "}
                            {formatFamilyDate(periodComparison.previous.to)}.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="rounded-xl border border-dashed border-border/70 px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
                        Both this period and the previous period need at least one reading for a
                        comparison. This is shown only when saved data exists in both ranges.
                      </p>
                    ))}

                  {mode === "long" &&
                    (longTerm ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
                          <ValueRow
                            label="First reading"
                            value={readingDisplay(longTerm.first)}
                            date={longTerm.first.recordedAt}
                          />
                          <ValueRow
                            label="Latest reading"
                            value={readingDisplay(longTerm.latest)}
                            date={longTerm.latest.recordedAt}
                          />
                        </div>
                        <div className="rounded-xl border border-border/60 bg-muted/30 p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-semibold text-foreground">
                              {activeType?.label}:
                            </span>
                            <DeltaBadge
                              delta={longTerm.primary}
                              unit={activeType?.unit ?? ""}
                            />
                          </div>
                          {longTerm.secondary && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              <span className="text-[11px] font-semibold text-foreground">
                                {activeType?.secondaryLabel}:
                              </span>
                              <DeltaBadge
                                delta={longTerm.secondary}
                                unit={activeType?.secondaryUnit ?? activeType?.unit ?? ""}
                              />
                            </div>
                          )}
                          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                            Over {longTerm.spanDays} days, from{" "}
                            {formatFamilyDate(longTerm.first.recordedAt)} to{" "}
                            {formatFamilyDate(longTerm.latest.recordedAt)} ·{" "}
                            {scoped.length} compatible readings saved.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="rounded-xl border border-dashed border-border/70 px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
                        Long-term progress appears once at least two compatible readings exist.
                      </p>
                    ))}
                </div>
              </FamilySectionCard>

              <FamilySectionCard
                icon={TrendingUp}
                title="My Health Progress"
                subtitle={`Trend and progress summary for ${
                  activeType?.label ?? "this measurement"
                }${contextText ? ` · ${contextText}` : ""} over the selected period.`}
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 w-full gap-1.5 rounded-xl border-border/60 text-[11px] sm:w-auto"
                    onClick={() => navigate(familyPaths.section(member._id, "records"))}
                  >
                    Measurement history
                  </Button>
                }
              >
                {windowReadings.length >= 2 ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-3">
                      <StatCard
                        label="First reading in range"
                        value={`${windowSorted[0].value} ${activeType?.unit ?? ""}`}
                        note={formatFamilyDate(windowSorted[0].recordedAt)}
                      />
                      <StatCard
                        label="Latest reading in range"
                        value={`${windowSorted[windowSorted.length - 1].value} ${
                          activeType?.unit ?? ""
                        }`}
                        note={formatFamilyDate(windowSorted[windowSorted.length - 1].recordedAt)}
                      />
                      <StatCard
                        label="Change in range"
                        value={formatDeltaValue(
                          windowSorted[windowSorted.length - 1].value - windowSorted[0].value,
                        )}
                      />
                    </div>
                    <TrendChart readings={windowReadings} />
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-border/70 px-3 py-3 text-[11px] leading-relaxed text-muted-foreground">
                    Save at least two compatible readings in the selected period to unlock the
                    progress trend. The first and latest saved values will be compared here.
                  </p>
                )}
              </FamilySectionCard>

              <FamilySectionCard
                icon={CalendarRange}
                title="History chart"
                subtitle={`${DATE_FILTERS.find((filter) => filter.key === filterKey)?.label ?? ""} · ${
                  activeType?.label ?? ""
                }${contextText ? ` · ${contextText}` : ""}`}
              >
                <MeasurementChart
                  series={chartSeries}
                  unit={activeType?.unit ?? ""}
                  emptyLabel="No readings in the selected date range. Choose a wider range or add a reading."
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
                  <span>
                    {windowReadings.length} {t("healthRecords")} in this range
                  </span>
                  {latestWindowReading && (
                    <span>Latest in range: {formatFamilyDateTime(latestWindowReading.recordedAt)}</span>
                  )}
                </div>
              </FamilySectionCard>
            </div>

            <div className="min-w-0 space-y-4">
              <FamilySectionCard
                icon={Activity}
                title="Period summary"
                subtitle="Calculated from the readings inside the selected date range."
              >
                {windowStats ? (
                  <div className="grid grid-cols-2 gap-2">
                    <StatCard
                      label="Readings"
                      value={String(windowStats.primary.count)}
                      note="In this range"
                    />
                    <StatCard
                      label="Average"
                      value={`${windowStats.primary.average} ${activeType?.unit ?? ""}`}
                    />
                    <StatCard
                      label="Lowest"
                      value={`${windowStats.primary.min} ${activeType?.unit ?? ""}`}
                      note={formatFamilyDate(windowStats.primary.minReading.recordedAt)}
                    />
                    <StatCard
                      label="Highest"
                      value={`${windowStats.primary.max} ${activeType?.unit ?? ""}`}
                      note={formatFamilyDate(windowStats.primary.maxReading.recordedAt)}
                    />
                    {windowStats.secondary && (
                      <>
                        <StatCard
                          label={`${activeType?.secondaryLabel ?? "Second"} average`}
                          value={`${windowStats.secondary.average} ${
                            activeType?.secondaryUnit ?? activeType?.unit ?? ""
                          }`}
                        />
                        <StatCard
                          label={`${activeType?.secondaryLabel ?? "Second"} range`}
                          value={`${windowStats.secondary.min}–${windowStats.secondary.max}`}
                          note={activeType?.secondaryUnit ?? activeType?.unit}
                        />
                      </>
                    )}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-border/70 px-3 py-3 text-[11px] leading-relaxed text-muted-foreground">
                    No readings in the selected range, so no summary is calculated.
                  </p>
                )}
                {latestComparison && (
                  <p className="mt-2.5 rounded-xl bg-primary/[0.05] px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                    Latest saved reading:{" "}
                    <span className="font-semibold text-foreground">
                      {readingDisplay(latestComparison.latest)}
                    </span>{" "}
                    on {formatFamilyDate(latestComparison.latest.recordedAt)}
                    {readingContextLabel(latestComparison.latest)
                      ? ` · ${readingContextLabel(latestComparison.latest)}`
                      : ""}
                  </p>
                )}
              </FamilySectionCard>

              <FamilySectionCard
                icon={ArrowUpRight}
                title="What the data shows"
                subtitle="Factual notes from your own saved readings, not medical advice."
              >
                {insights.length === 0 ? (
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    Save two or more compatible readings to see trend notes.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {insights.map((insight) => (
                      <li
                        key={insight}
                        className="flex min-w-0 items-start gap-2 rounded-xl border border-border/50 bg-background/60 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground"
                      >
                        <span className="mt-1 size-1.5 shrink-0 rounded-full bg-primary" />
                        <span className="min-w-0">{insight}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-2.5 flex items-start gap-2 rounded-xl bg-amber-500/[0.07] p-3 text-amber-800 dark:text-amber-300">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <p className="text-[11px] leading-relaxed">
                    {t("disclaimer")} These notes never diagnose a condition or recommend
                    medicine changes.
                  </p>
                </div>
              </FamilySectionCard>
            </div>
          </div>
        </>
      )}

      <div className="mt-4 sm:mt-5">
        <FamilySectionCard
          icon={Info}
          title="Tracking guidance"
          subtitle="How to keep comparisons reliable as your history grows."
        >
          <ul className="grid gap-2 sm:grid-cols-2">
            {[
              "Record measurements at a similar time of day so readings stay comparable.",
              "Note the context (fasting, post-meal or random) - readings are only compared within the same context.",
              "Keep one unit per measurement type so the history line stays meaningful.",
              "Compare reports against each document's own reference ranges; values come from the lab, not from this app.",
              "Discuss any sudden or persistent change with a qualified healthcare professional.",
            ].map((tip) => (
              <li
                key={tip}
                className="flex min-w-0 items-start gap-2 rounded-xl border border-border/50 bg-muted/25 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground"
              >
                <span className="mt-1 size-1.5 shrink-0 rounded-full bg-primary" />
                <span className="min-w-0">{tip}</span>
              </li>
            ))}
          </ul>
        </FamilySectionCard>
      </div>

      <div className="mt-4">
        <FamilyPrivacyNote>{t("privacyNotice")}</FamilyPrivacyNote>
      </div>
    </FamilyPage>
  );
}
