/**
 * Date bucketing for admin order reports.
 *
 * Every boundary here is an India (Asia/Kolkata, UTC+05:30) calendar day, so
 * "today" means midnight-to-midnight IST — not the browser's local timezone and
 * not UTC. IST has no daylight saving, so a fixed +05:30 offset is exact.
 *
 * An order belongs to the day of its event timestamp: `createdAt` for a placed-
 * order report, `deliveredAt` for a "delivered on" report and the cancellation
 * entry in `statusHistory` for a "cancelled on" report.
 */

export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

export type DateRangePreset =
  | "all"
  | "today"
  | "yesterday"
  | "last7"
  | "last30"
  | "thisMonth"
  | "prevMonth"
  | "custom";

export interface DateRange {
  /** Inclusive start (IST midnight), epoch ms. */
  start: number;
  /** Exclusive end (IST midnight of the following day), epoch ms. */
  end: number;
}

export interface OrderLike {
  createdAt: number;
  status: string;
  totalAmount: number;
  /** Delivery event timestamp (newer orders store it as its own field). */
  deliveredAt?: number;
  /** Last write, used only for legacy rows with no status history. */
  updatedAt?: number;
  statusHistory?: { status: string; timestamp: number }[];
}

/**
 * Which stored timestamp a report is bucketed by:
 *  - "created"   → the order was placed in the period (default),
 *  - "delivered" → the order was delivered in the period,
 *  - "cancelled" → the order was cancelled in the period.
 */
export type ReportEvent = "created" | "delivered" | "cancelled";

export function isReportEvent(value: unknown): value is ReportEvent {
  return value === "created" || value === "delivered" || value === "cancelled";
}

/**
 * Timestamp at which an order entered `status`, taken from the stored event
 * data (`deliveredAt` field, then `statusHistory`). Legacy rows that were
 * cancelled before status history was recorded fall back to `updatedAt`, which
 * is the write that set their cancelled status.
 */
export function statusOccurredAt(order: OrderLike, status: string): number | null {
  if (status === "delivered" && typeof order.deliveredAt === "number") {
    return order.deliveredAt;
  }
  let latest: number | null = null;
  for (const entry of order.statusHistory ?? []) {
    if (entry?.status === status && typeof entry.timestamp === "number") {
      if (latest === null || entry.timestamp > latest) latest = entry.timestamp;
    }
  }
  if (latest !== null) return latest;
  if (order.status === status && typeof order.updatedAt === "number") {
    return order.updatedAt;
  }
  return null;
}

/** The timestamp a report buckets the order by; null when the event never happened. */
export function orderEventTimestamp(
  order: OrderLike,
  event: ReportEvent = "created",
): number | null {
  if (event === "delivered") return statusOccurredAt(order, "delivered");
  if (event === "cancelled") return statusOccurredAt(order, "cancelled");
  return order.createdAt;
}

export interface OrderSummary {
  totalOrders: number;
  /** Orders counted as sales (cancelled orders are excluded). */
  salesOrders: number;
  /** Revenue in INR using the existing rule: every order except cancelled. */
  revenue: number;
  averageOrderValue: number;
  counts: Record<string, number>;
}

export interface DayBucket {
  dateKey: string;
  label: string;
  start: number;
  end: number;
  orderCount: number;
  revenue: number;
  orders: OrderLike[];
}

export const DATE_RANGE_PRESETS: { value: DateRangePreset; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "last7", label: "Last 7 Days" },
  { value: "last30", label: "Last 30 Days" },
  { value: "thisMonth", label: "This Month" },
  { value: "prevMonth", label: "Previous Month" },
  { value: "all", label: "All Time" },
];

export const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isDateRangePreset(value: unknown): value is DateRangePreset {
  return (
    value === "all" ||
    value === "today" ||
    value === "yesterday" ||
    value === "last7" ||
    value === "last30" ||
    value === "thisMonth" ||
    value === "prevMonth" ||
    value === "custom"
  );
}

/** IST calendar day that contains the given instant, as YYYY-MM-DD. */
export function istDateKey(ms: number): string {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** IST midnight at the start of the day containing `ms`. */
export function startOfISTDay(ms: number): number {
  return Math.floor((ms + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
}

/** IST midnight at the end of the day containing `ms` (exclusive bound). */
export function endOfISTDay(ms: number): number {
  return startOfISTDay(ms) + DAY_MS;
}

/** IST midnight for a YYYY-MM-DD calendar date. */
export function dateKeyToStart(dateKey: string): number {
  const [year, month, day] = dateKey.split("-").map(Number);
  return Date.UTC(year, month - 1, day) - IST_OFFSET_MS;
}

export function shiftDateKey(dateKey: string, days: number): string {
  return istDateKey(dateKeyToStart(dateKey) + days * DAY_MS);
}

/**
 * Inclusive date-key range (both days are fully included) as an ms range.
 * Reversed input is normalised so "to" is never before "from".
 */
export function rangeFromDateKeys(from: string, to: string): DateRange {
  const startKey = from <= to ? from : to;
  const endKey = from <= to ? to : from;
  return { start: dateKeyToStart(startKey), end: dateKeyToStart(endKey) + DAY_MS };
}

export function isFullDayIncluded(range: DateRange, ms: number): boolean {
  return ms >= range.start && ms < range.end;
}

export function resolveDateRange(
  preset: DateRangePreset,
  now: number,
  customFrom?: string,
  customTo?: string,
): DateRange | null {
  const todayStart = startOfISTDay(now);
  switch (preset) {
    case "all":
      return null;
    case "today":
      return { start: todayStart, end: todayStart + DAY_MS };
    case "yesterday":
      return { start: todayStart - DAY_MS, end: todayStart };
    case "last7":
      // Seven IST days ending today, today included.
      return { start: todayStart - 6 * DAY_MS, end: todayStart + DAY_MS };
    case "last30":
      return { start: todayStart - 29 * DAY_MS, end: todayStart + DAY_MS };
    case "thisMonth": {
      const ist = new Date(now + IST_OFFSET_MS);
      const start = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST_OFFSET_MS;
      const end = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1) - IST_OFFSET_MS;
      return { start, end };
    }
    case "prevMonth": {
      const ist = new Date(now + IST_OFFSET_MS);
      const start = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - 1, 1) - IST_OFFSET_MS;
      const end = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST_OFFSET_MS;
      return { start, end };
    }
    case "custom": {
      const from = customFrom && DATE_KEY_PATTERN.test(customFrom) ? customFrom : undefined;
      const to = customTo && DATE_KEY_PATTERN.test(customTo) ? customTo : undefined;
      if (!from && !to) return { start: todayStart, end: todayStart + DAY_MS };
      return rangeFromDateKeys(from ?? to!, to ?? from!);
    }
    default:
      return null;
  }
}

/**
 * Revenue eligibility, matching the existing dashboard rule: cancelled orders
 * are not sales; every other stored order counts once at `totalAmount`.
 */
export function isRevenueOrder(status: string): boolean {
  return status !== "cancelled";
}

export function summarizeOrders(orders: readonly OrderLike[]): OrderSummary {
  const counts: Record<string, number> = {};
  let revenue = 0;
  let salesOrders = 0;
  for (const order of orders) {
    counts[order.status] = (counts[order.status] ?? 0) + 1;
    if (isRevenueOrder(order.status)) {
      revenue += order.totalAmount;
      salesOrders += 1;
    }
  }
  return {
    totalOrders: orders.length,
    salesOrders,
    revenue,
    averageOrderValue: salesOrders > 0 ? Math.round(revenue / salesOrders) : 0,
    counts,
  };
}

export function ordersInRange<T extends OrderLike>(
  orders: readonly T[],
  range: DateRange | null,
  timestampOf: (order: T) => number = (order) => order.createdAt,
): T[] {
  if (!range) return [...orders];
  return orders.filter((order) => isFullDayIncluded(range, timestampOf(order)));
}

export function formatDateKey(dateKey: string, options?: { withYear?: boolean }): string {
  const label = new Date(dateKeyToStart(dateKey)).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    ...(options?.withYear ? { year: "numeric" } : {}),
  });
  return label;
}

export function formatRangeLabel(range: DateRange | null): string {
  if (!range) return "All time";
  const startKey = istDateKey(range.start);
  const endKey = istDateKey(range.end - 1);
  if (startKey === endKey) return formatDateKey(startKey, { withYear: true });
  return `${formatDateKey(startKey, { withYear: true })} – ${formatDateKey(endKey, { withYear: true })}`;
}

/**
 * One bucket per IST calendar day in the range, oldest first, with the orders
 * that were created on that day.
 */
export function buildDayBuckets<T extends OrderLike>(
  range: DateRange,
  orders: readonly T[],
  maxDays = 366,
  timestampOf: (order: T) => number = (order) => order.createdAt,
): DayBucket[] {
  const buckets: DayBucket[] = [];
  const byStart = new Map<number, T[]>();
  for (const order of orders) {
    const dayStart = startOfISTDay(timestampOf(order));
    const list = byStart.get(dayStart);
    if (list) list.push(order);
    else byStart.set(dayStart, [order]);
  }
  for (let start = startOfISTDay(range.start); start < range.end; start += DAY_MS) {
    const dateKey = istDateKey(start);
    const dayOrders = byStart.get(start) ?? [];
    buckets.push({
      dateKey,
      label: formatDateKey(dateKey),
      start,
      end: start + DAY_MS,
      orderCount: dayOrders.length,
      revenue: summarizeOrders(dayOrders).revenue,
      orders: dayOrders,
    });
  }
  return buckets.length > maxDays ? buckets.slice(buckets.length - maxDays) : buckets;
}

/**
 * The equal-length window immediately before `range`, used for period-over-
 * period comparisons (e.g. today against yesterday, this month against last).
 * All-time has no "previous", so it returns null.
 */
export function previousRange(range: DateRange | null): DateRange | null {
  if (!range) return null;
  const span = range.end - range.start;
  if (!Number.isFinite(span) || span <= 0) return null;
  return { start: range.start - span, end: range.start };
}

export type TrendGranularity = "day" | "week" | "month";

export interface TrendBucket {
  key: string;
  label: string;
  start: number;
  end: number;
  orderCount: number;
  revenue: number;
  orders: OrderLike[];
}

/** IST Monday 00:00 of the week containing `ms`. */
export function startOfISTWeek(ms: number): number {
  const day = startOfISTDay(ms);
  const weekday = new Date(day + IST_OFFSET_MS).getUTCDay(); // 0 = Sunday
  return day - ((weekday + 6) % 7) * DAY_MS;
}

/** IST midnight of the first day of the month `monthOffset` months from `ms`. */
export function startOfISTMonth(ms: number, monthOffset = 0): number {
  const ist = new Date(ms + IST_OFFSET_MS);
  return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + monthOffset, 1) - IST_OFFSET_MS;
}

function trendBucketStart(ms: number, granularity: TrendGranularity): number {
  if (granularity === "week") return startOfISTWeek(ms);
  if (granularity === "month") return startOfISTMonth(ms);
  return startOfISTDay(ms);
}

function nextTrendBucketStart(start: number, granularity: TrendGranularity): number {
  if (granularity === "week") return start + 7 * DAY_MS;
  if (granularity === "month") return startOfISTMonth(start, 1);
  return start + DAY_MS;
}

function trendBucketLabel(start: number, granularity: TrendGranularity): string {
  if (granularity === "month") {
    return new Date(start + IST_OFFSET_MS).toLocaleDateString("en-IN", {
      timeZone: "UTC",
      month: "short",
      year: "numeric",
    });
  }
  const dateKey = istDateKey(start);
  return granularity === "week" ? `w/c ${formatDateKey(dateKey)}` : formatDateKey(dateKey);
}

/**
 * Revenue/order buckets for the selected range at day, week (Monday start) or
 * month granularity. Buckets are contiguous IST periods, so each order falls
 * into exactly one of them and no revenue is double counted.
 */
export function buildTrendBuckets<T extends OrderLike>(
  range: DateRange,
  orders: readonly T[],
  granularity: TrendGranularity = "day",
  maxBuckets = 200,
  timestampOf: (order: T) => number = (order) => order.createdAt,
): TrendBucket[] {
  const byStart = new Map<number, T[]>();
  for (const order of orders) {
    const at = timestampOf(order);
    if (!isFullDayIncluded(range, at)) continue;
    const start = trendBucketStart(at, granularity);
    const list = byStart.get(start);
    if (list) list.push(order);
    else byStart.set(start, [order]);
  }

  const buckets: TrendBucket[] = [];
  let cursor = trendBucketStart(range.start, granularity);
  // The guard keeps a corrupt range from looping forever.
  for (let guard = 0; cursor < range.end && guard < 5000; guard++) {
    const next = nextTrendBucketStart(cursor, granularity);
    const bucketOrders = byStart.get(cursor) ?? [];
    // The first week/month bucket is clipped to the selected period so its
    // label and its click-through never include days before the range.
    const start = Math.max(cursor, range.start);
    buckets.push({
      key: istDateKey(start),
      label: trendBucketLabel(start, granularity),
      start,
      end: Math.min(next, range.end),
      orderCount: bucketOrders.length,
      revenue: summarizeOrders(bucketOrders).revenue,
      orders: bucketOrders,
    });
    cursor = next;
  }

  return buckets.length > maxBuckets ? buckets.slice(buckets.length - maxBuckets) : buckets;
}
