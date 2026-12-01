import type { HealthReading, MeasurementType } from "@/components/family/types";

/**
 * Comparison and analytics maths for the Family Health tracker.
 *
 * Rules enforced here:
 * - Only readings of the same measurement type are compared.
 * - Only readings with the same unit are compared (archived unit changes stay
 *   historical and never mix into a new comparison).
 * - Context-sensitive readings (glucose fasting/post-meal/random, pulse
 *   resting/after activity) are only compared with the same context.
 */

export type ContextOption = { key: string; label: string };

export const MEASUREMENT_CONTEXTS: Record<string, ContextOption[]> = {
  blood_sugar: [
    { key: "fasting", label: "Fasting" },
    { key: "post_meal", label: "Post-meal" },
    { key: "random", label: "Random" },
  ],
  pulse: [
    { key: "resting", label: "Resting" },
    { key: "post_activity", label: "After activity" },
  ],
};

export function contextOptions(typeKey: string): ContextOption[] {
  return MEASUREMENT_CONTEXTS[typeKey] ?? [];
}

export function contextLabel(typeKey: string, context?: string): string | null {
  if (!context) return null;
  return contextOptions(typeKey).find((option) => option.key === context)?.label ?? null;
}

export function readingContextLabel(reading: HealthReading): string | null {
  return contextLabel(reading.typeKey, reading.context);
}

export function round(value: number, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function sameMeasurement(a: HealthReading, b: HealthReading) {
  return (
    a.typeKey === b.typeKey &&
    a.unit === b.unit &&
    (a.context ?? "") === (b.context ?? "")
  );
}

/** Newest first, never mutating the source array. */
export function sortReadings(readings: HealthReading[]) {
  return [...readings].sort((a, b) => b.recordedAt - a.recordedAt);
}

export type Delta = { value: number; percent: number | null };

export function deltaOf(latest: number, previous: number): Delta {
  const value = round(latest - previous, 2);
  return {
    value,
    // A percentage is only meaningful from a non-zero baseline.
    percent: previous === 0 ? null : round((value / previous) * 100, 1),
  };
}

export type ReadingComparison = {
  latest: HealthReading;
  previous: HealthReading | null;
  primary: Delta | null;
  secondary: Delta | null;
  direction: "up" | "down" | "same";
};

/** Latest versus the previous compatible reading. */
export function compareLatest(readings: HealthReading[]): ReadingComparison | null {
  const sorted = sortReadings(readings);
  const latest = sorted[0];
  if (!latest) return null;

  const previous =
    sorted.find(
      (reading) => reading._id !== latest._id && sameMeasurement(reading, latest),
    ) ?? null;
  const primary = previous ? deltaOf(latest.value, previous.value) : null;
  const secondary =
    previous &&
    latest.secondaryValue !== undefined &&
    previous.secondaryValue !== undefined
      ? deltaOf(latest.secondaryValue, previous.secondaryValue)
      : null;

  return {
    latest,
    previous,
    primary,
    secondary,
    direction:
      primary === null || primary.value === 0
        ? "same"
        : primary.value > 0
          ? "up"
          : "down",
  };
}

/** Previous compatible reading for a value being entered now (client-side preview). */
export function findPreviousReading(
  readings: HealthReading[],
  input: { typeKey: string; unit: string; context?: string; ignoreId?: string },
): HealthReading | null {
  const sorted = sortReadings(readings);
  return (
    sorted.find(
      (reading) =>
        reading.typeKey === input.typeKey &&
        reading.unit === input.unit &&
        (reading.context ?? "") === (input.context ?? "") &&
        reading._id !== input.ignoreId,
    ) ?? null
  );
}

export type ValueStats = {
  count: number;
  average: number;
  min: number;
  max: number;
  minReading: HealthReading;
  maxReading: HealthReading;
};

export function valueStats(readings: HealthReading[], pick: "primary" | "secondary"): ValueStats | null {
  const entries = readings
    .map((reading) => ({
      reading,
      value: pick === "primary" ? reading.value : reading.secondaryValue,
    }))
    .filter((entry): entry is { reading: HealthReading; value: number } =>
      typeof entry.value === "number" && Number.isFinite(entry.value),
    );
  if (entries.length === 0) return null;

  const values = entries.map((entry) => entry.value);
  const minEntry = entries.reduce((a, b) => (b.value < a.value ? b : a));
  const maxEntry = entries.reduce((a, b) => (b.value > a.value ? b : a));
  return {
    count: entries.length,
    average: round(values.reduce((sum, value) => sum + value, 0) / values.length, 1),
    min: minEntry.value,
    max: maxEntry.value,
    minReading: minEntry.reading,
    maxReading: maxEntry.reading,
  };
}

export type WindowSummary = {
  primary: ValueStats;
  secondary: ValueStats | null;
  from: number;
  to: number;
};

export function summarizeWindow(
  readings: HealthReading[],
  from: number,
  to: number,
): WindowSummary | null {
  const inWindow = readings.filter(
    (reading) => reading.recordedAt >= from && reading.recordedAt <= to,
  );
  const primary = valueStats(inWindow, "primary");
  if (!primary) return null;
  return { primary, secondary: valueStats(inWindow, "secondary"), from, to };
}

export type PeriodComparison = {
  current: WindowSummary;
  previous: WindowSummary;
  primary: Delta;
  secondary: Delta | null;
};

/** Current window versus the immediately preceding window of the same length. */
export function comparePeriods(
  readings: HealthReading[],
  from: number,
  to: number,
): PeriodComparison | null {
  const length = Math.max(1, to - from);
  const current = summarizeWindow(readings, from, to);
  const previous = summarizeWindow(readings, from - length, from - 1);
  if (!current || !previous) return null;
  return {
    current,
    previous,
    primary: deltaOf(current.primary.average, previous.primary.average),
    secondary:
      current.secondary && previous.secondary
        ? deltaOf(current.secondary.average, previous.secondary.average)
        : null,
  };
}

export type LongTermComparison = {
  first: HealthReading;
  latest: HealthReading;
  primary: Delta;
  secondary: Delta | null;
  spanDays: number;
};

/** Earliest compatible reading versus the latest one. */
export function compareLongTerm(readings: HealthReading[]): LongTermComparison | null {
  const sorted = sortReadings(readings);
  const latest = sorted[0];
  if (!latest) return null;
  const compatible = sorted.filter((reading) => sameMeasurement(reading, latest));
  const first = compatible[compatible.length - 1];
  if (!first || first._id === latest._id) return null;
  return {
    first,
    latest,
    primary: deltaOf(latest.value, first.value),
    secondary:
      latest.secondaryValue !== undefined && first.secondaryValue !== undefined
        ? deltaOf(latest.secondaryValue, first.secondaryValue)
        : null,
    spanDays: Math.max(
      1,
      Math.round((latest.recordedAt - first.recordedAt) / (24 * 60 * 60 * 1000)),
    ),
  };
}

export type DateFilterKey = "7d" | "30d" | "90d" | "1y" | "custom";

export const DATE_FILTERS: { key: DateFilterKey; label: string; days: number | null }[] = [
  { key: "7d", label: "7 days", days: 7 },
  { key: "30d", label: "30 days", days: 30 },
  { key: "90d", label: "90 days", days: 90 },
  { key: "1y", label: "1 year", days: 365 },
  { key: "custom", label: "Custom", days: null },
];

export function filterWindow(
  readings: HealthReading[],
  from: number,
  to: number,
): HealthReading[] {
  return readings.filter((reading) => reading.recordedAt >= from && reading.recordedAt <= to);
}

export type ChartPoint = { reading: HealthReading; value: number };
export type ChartSeries = {
  key: string;
  label: string;
  color: string;
  points: ChartPoint[];
};

const SERIES_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

/**
 * Build chart series from real readings only. Blood pressure gets separate
 * systolic/diastolic lines; context measurements get one line per context.
 */
export function buildSeries(readings: HealthReading[], type: MeasurementType): ChartSeries[] {
  const ascending = [...readings].sort((a, b) => a.recordedAt - b.recordedAt);
  if (ascending.length === 0) return [];

  if (type.secondaryLabel) {
    return [
      {
        key: "primary",
        label: type.label,
        color: SERIES_COLORS[0],
        points: ascending.map((reading) => ({ reading, value: reading.value })),
      },
      {
        key: "secondary",
        label: type.secondaryLabel,
        color: SERIES_COLORS[1],
        points: ascending
          .filter((reading) => reading.secondaryValue !== undefined)
          .map((reading) => ({ reading, value: reading.secondaryValue as number })),
      },
    ].filter((series) => series.points.length > 0);
  }

  const options = contextOptions(type.key);
  if (options.length > 0) {
    return options
      .map((option, index) => ({
        key: option.key,
        label: option.label,
        color: SERIES_COLORS[index % SERIES_COLORS.length],
        points: ascending
          .filter((reading) => (reading.context ?? "") === option.key)
          .map((reading) => ({ reading, value: reading.value })),
      }))
      .filter((series) => series.points.length > 0);
  }

  return [
    {
      key: "primary",
      label: type.label,
      color: SERIES_COLORS[0],
      points: ascending.map((reading) => ({ reading, value: reading.value })),
    },
  ];
}

export function formatDeltaValue(value: number) {
  const rounded = round(value, 2);
  return `${rounded > 0 ? "+" : ""}${rounded}`;
}

export function directionText(direction: "up" | "down" | "same") {
  if (direction === "up") return "Higher than the previous reading";
  if (direction === "down") return "Lower than the previous reading";
  return "Same as the previous reading";
}
