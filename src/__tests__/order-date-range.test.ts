import { describe, expect, it } from "vitest";
import {
  DAY_MS,
  buildDayBuckets,
  buildTrendBuckets,
  dateKeyToStart,
  formatRangeLabel,
  istDateKey,
  ordersInRange,
  previousRange,
  rangeFromDateKeys,
  resolveDateRange,
  shiftDateKey,
  startOfISTDay,
  summarizeOrders,
} from "@/lib/orderDateRange";

const at = (iso: string) => new Date(iso).getTime();

/** 04 Dec 2026, 15:30 IST. */
const NOW = at("2026-12-04T10:00:00.000Z");

describe("IST calendar days", () => {
  it("rolls a late-UTC timestamp into the next IST day", () => {
    const lateUtc = at("2026-12-04T20:00:00.000Z"); // 05 Dec, 01:30 IST
    expect(istDateKey(lateUtc)).toBe("2026-12-05");
    expect(new Date(startOfISTDay(lateUtc)).toISOString()).toBe("2026-12-04T18:30:00.000Z");
  });

  it("includes the complete selected day and excludes the next one", () => {
    const range = rangeFromDateKeys("2026-12-04", "2026-12-04");
    expect(range.start).toBe(at("2026-12-03T18:30:00.000Z"));
    expect(range.end).toBe(at("2026-12-04T18:30:00.000Z"));

    const lastMinute = at("2026-12-04T18:29:59.000Z"); // 23:59:59 IST
    const nextMidnight = at("2026-12-04T18:30:00.000Z"); // 00:00 IST next day
    expect(ordersInRange([{ createdAt: lastMinute, status: "pending", totalAmount: 10 }], range)).toHaveLength(1);
    expect(ordersInRange([{ createdAt: nextMidnight, status: "pending", totalAmount: 10 }], range)).toHaveLength(0);
  });

  it("normalises a reversed custom range", () => {
    const forward = rangeFromDateKeys("2026-12-01", "2026-12-03");
    const reversed = rangeFromDateKeys("2026-12-03", "2026-12-01");
    expect(reversed).toEqual(forward);
    expect(reversed.end - reversed.start).toBe(3 * DAY_MS);
  });
});

describe("date range presets", () => {
  it("uses IST today", () => {
    expect(resolveDateRange("today", NOW)).toEqual({
      start: at("2026-12-03T18:30:00.000Z"),
      end: at("2026-12-04T18:30:00.000Z"),
    });
  });

  it("uses the previous IST day for yesterday", () => {
    expect(resolveDateRange("yesterday", NOW)).toEqual({
      start: at("2026-12-02T18:30:00.000Z"),
      end: at("2026-12-03T18:30:00.000Z"),
    });
  });

  it("covers seven IST days including today for last 7 days", () => {
    const range = resolveDateRange("last7", NOW)!;
    expect(istDateKey(range.start)).toBe("2026-11-28");
    expect(istDateKey(range.end - 1)).toBe("2026-12-04");
    expect(range.end - range.start).toBe(7 * DAY_MS);
  });

  it("covers thirty days for last 30 days", () => {
    const range = resolveDateRange("last30", NOW)!;
    expect(range.end - range.start).toBe(30 * DAY_MS);
    expect(istDateKey(range.end - 1)).toBe("2026-12-04");
  });

  it("uses the IST month for this month and previous month", () => {
    const thisMonth = resolveDateRange("thisMonth", NOW)!;
    expect(istDateKey(thisMonth.start)).toBe("2026-12-01");
    expect(istDateKey(thisMonth.end - 1)).toBe("2026-12-31");

    const prevMonth = resolveDateRange("prevMonth", NOW)!;
    expect(istDateKey(prevMonth.start)).toBe("2026-11-01");
    expect(istDateKey(prevMonth.end - 1)).toBe("2026-11-30");
  });

  it("treats 1 December 00:30 IST as December, not November", () => {
    const justAfterMidnight = at("2026-11-30T19:00:00.000Z"); // 01 Dec, 00:30 IST
    expect(istDateKey(justAfterMidnight)).toBe("2026-12-01");
    expect(istDateKey(resolveDateRange("thisMonth", justAfterMidnight)!.start)).toBe("2026-12-01");
  });

  it("returns null for all time and honours custom keys", () => {
    expect(resolveDateRange("all", NOW)).toBeNull();
    expect(resolveDateRange("custom", NOW, "2026-11-02", "2026-11-05")).toEqual(
      rangeFromDateKeys("2026-11-02", "2026-11-05"),
    );
  });

  it("labels the visible period", () => {
    expect(formatRangeLabel(null)).toBe("All time");
    expect(formatRangeLabel(rangeFromDateKeys("2026-12-04", "2026-12-04"))).toBe("04 Dec 2026");
    expect(formatRangeLabel(rangeFromDateKeys("2026-12-01", "2026-12-04"))).toBe(
      "01 Dec 2026 – 04 Dec 2026",
    );
  });

  it("shifts date keys across a month boundary", () => {
    expect(shiftDateKey("2026-12-01", -1)).toBe("2026-11-30");
    expect(shiftDateKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(dateKeyToStart("2026-12-04")).toBe(at("2026-12-03T18:30:00.000Z"));
  });
});

describe("revenue and status reporting", () => {
  const orders = [
    { createdAt: at("2026-12-04T05:00:00.000Z"), status: "delivered", totalAmount: 500 },
    { createdAt: at("2026-12-04T06:00:00.000Z"), status: "pending", totalAmount: 250 },
    { createdAt: at("2026-12-04T07:00:00.000Z"), status: "cancelled", totalAmount: 900 },
    { createdAt: at("2026-12-03T07:00:00.000Z"), status: "confirmed", totalAmount: 100 },
  ];

  it("excludes cancelled orders from sales, matching the existing rule", () => {
    const summary = summarizeOrders(orders);
    expect(summary.totalOrders).toBe(4);
    expect(summary.salesOrders).toBe(3);
    expect(summary.revenue).toBe(850);
    expect(summary.averageOrderValue).toBe(Math.round(850 / 3));
    expect(summary.counts).toMatchObject({ delivered: 1, pending: 1, cancelled: 1, confirmed: 1 });
  });

  it("counts every order exactly once per day bucket", () => {
    const range = resolveDateRange("last7", NOW)!;
    const days = buildDayBuckets(range, orders);
    expect(days).toHaveLength(7);
    // 04 Dec has three orders, 03 Dec has one; nothing is counted twice.
    expect(days.reduce((sum, day) => sum + day.orderCount, 0)).toBe(4);
    expect(days.reduce((sum, day) => sum + day.revenue, 0)).toBe(
      summarizeOrders(ordersInRange(orders, range)).revenue,
    );
    const today = days.find((day) => day.dateKey === "2026-12-04")!;
    expect(today.orderCount).toBe(3);
    expect(today.revenue).toBe(750);
  });
});

describe("previous period and revenue trend buckets", () => {
  const range = resolveDateRange("last7", NOW)!;

  it("derives the equal-length window immediately before the period", () => {
    const prev = previousRange(range)!;
    expect(prev.end).toBe(range.start);
    expect(prev.end - prev.start).toBe(range.end - range.start);
    expect(istDateKey(prev.start)).toBe("2026-11-21");
    expect(previousRange(null)).toBeNull();
  });

  const trendOrders = [
    { createdAt: at("2026-11-29T05:00:00.000Z"), status: "delivered", totalAmount: 400 },
    { createdAt: at("2026-12-01T05:00:00.000Z"), status: "pending", totalAmount: 600 },
    { createdAt: at("2026-12-04T05:00:00.000Z"), status: "cancelled", totalAmount: 900 },
    // Outside the period: must never reach a bucket or the comparison.
    { createdAt: at("2026-11-10T05:00:00.000Z"), status: "pending", totalAmount: 5000 },
  ];

  it("aggregates the same period revenue at every granularity", () => {
    const expected = summarizeOrders(ordersInRange(trendOrders, range));
    for (const granularity of ["day", "week", "month"] as const) {
      const buckets = buildTrendBuckets(range, trendOrders, granularity);
      expect(buckets.reduce((sum, bucket) => sum + bucket.revenue, 0)).toBe(expected.revenue);
      expect(buckets.reduce((sum, bucket) => sum + bucket.orderCount, 0)).toBe(
        expected.totalOrders,
      );
    }
  });

  it("groups into IST weeks (Monday) and IST months without double counting", () => {
    const weekly = buildTrendBuckets(range, trendOrders, "week");
    expect(weekly.map((bucket) => bucket.label)).toEqual(["w/c 28 Nov", "w/c 30 Nov"]);
    expect(weekly.map((bucket) => bucket.orderCount)).toEqual([1, 2]);

    const monthly = buildTrendBuckets(range, trendOrders, "month");
    expect(monthly.map((bucket) => bucket.label)).toEqual(["Nov 2026", "Dec 2026"]);
    expect(monthly.map((bucket) => bucket.orderCount)).toEqual([1, 2]);
  });
});
