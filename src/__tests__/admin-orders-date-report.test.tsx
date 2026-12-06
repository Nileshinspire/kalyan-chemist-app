import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

const fnName = (reference: any) => reference?.[Symbol.for("functionName")];

const { queryData, lastReportArgs } = vi.hoisted(() => ({
  queryData: new Map<string, unknown>(),
  lastReportArgs: { current: null as unknown },
}));

vi.mock("convex/react", () => ({
  useQuery: (query: unknown, args: any) => {
    if (args === "skip") return undefined;
    const key = fnName(query);
    if (key === "admin:reportOrders") {
      lastReportArgs.current = args;
      return buildReport(args ?? {});
    }
    return queryData.has(key) ? queryData.get(key) : undefined;
  },
  useMutation: () => vi.fn(),
  useAction: () => vi.fn(),
}));

vi.mock("@/components/admin/AdminLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="admin-layout">{children}</div>
  ),
}));

import AdminOrders from "@/pages/admin/AdminOrders";
import {
  dateKeyToStart,
  formatDateKey,
  istDateKey,
  resolveDateRange,
  shiftDateKey,
} from "@/lib/orderDateRange";

const hour = 60 * 60 * 1000;

const todayKey = istDateKey(Date.now());
const yesterdayKey = shiftDateKey(todayKey, -1);
const weekAgoKey = shiftDateKey(todayKey, -6);
const oldKey = shiftDateKey(todayKey, -40);

const order = (
  id: string,
  dateKey: string,
  status: string,
  totalAmount: number,
  hourIST = 12,
  events: { deliveredAt?: number; cancelledAt?: number; paymentStatus?: string } = {},
) => ({
  _id: `order-${id}`,
  invoiceNumber: id,
  userName: "Customer " + id,
  status,
  totalAmount,
  paymentStatus: events.paymentStatus ?? "paid",
  createdAt: dateKeyToStart(dateKey) + hourIST * hour,
  deliveredAt: events.deliveredAt,
  updatedAt: events.deliveredAt ?? events.cancelledAt ?? dateKeyToStart(dateKey) + hourIST * hour,
  statusHistory: events.cancelledAt
    ? [
        { status: "pending", timestamp: dateKeyToStart(dateKey) + hourIST * hour },
        { status: "cancelled", timestamp: events.cancelledAt },
      ]
    : undefined,
});

const ORDERS = [
  order("O-TODAY-1", todayKey, "pending", 500, 10),
  order("O-TODAY-2", todayKey, "delivered", 1000, 16, {
    deliveredAt: dateKeyToStart(todayKey) + 16 * hour,
  }),
  order("O-YESTERDAY", yesterdayKey, "delivered", 700),
  order("O-WEEKAGO", weekAgoKey, "cancelled", 300, 12, {
    // Cancelled today, even though the order was placed six days ago.
    cancelledAt: dateKeyToStart(todayKey) + 14 * hour,
  }),
  order("O-OLD", oldKey, "confirmed", 2000),
  // Placed 40 days ago but delivered today: only a delivery-date report may
  // contain it in today's figures.
  order("O-OLD-DELIVERED", oldKey, "delivered", 400, 9, {
    deliveredAt: dateKeyToStart(todayKey) + 9 * hour,
  }),
];

/** Mirrors api.admin.reportOrders: `from` inclusive, `to` exclusive. */
function summarize(rows: typeof ORDERS) {
  const counts: Record<string, number> = {};
  let revenue = 0;
  let salesOrders = 0;
  for (const row of rows) {
    counts[row.status] = (counts[row.status] ?? 0) + 1;
    if (row.status !== "cancelled") {
      revenue += row.totalAmount;
      salesOrders += 1;
    }
  }
  return {
    totalOrders: rows.length,
    salesOrders,
    revenue,
    averageOrderValue: salesOrders > 0 ? Math.round(revenue / salesOrders) : 0,
    counts,
  };
}

function buildReport(args: {
  from?: number;
  to?: number;
  previousFrom?: number;
  previousTo?: number;
  status?: string;
  event?: "created" | "delivered" | "cancelled";
}) {
  const event = args.event ?? "created";
  const eventAt = (entry: (typeof ORDERS)[number]): number | null => {
    if (event === "delivered") return entry.deliveredAt ?? null;
    if (event === "cancelled") {
      const cancellation = (entry.statusHistory ?? []).find(
        (change) => change.status === "cancelled",
      );
      return cancellation?.timestamp ?? null;
    }
    return entry.createdAt;
  };
  const withStatus = (rows: typeof ORDERS) =>
    args.status ? rows.filter((entry) => entry.status === args.status) : rows;
  const inWindow = (entry: (typeof ORDERS)[number], from?: number, to?: number) => {
    const at = eventAt(entry);
    if (at === null) return false;
    return (from === undefined || at >= from) && (to === undefined || at < to);
  };
  const scoped = withStatus(ORDERS.filter((entry) => inWindow(entry, args.from, args.to)));
  const previous =
    args.previousFrom !== undefined && args.previousTo !== undefined
      ? summarize(
          withStatus(
            ORDERS.filter((entry) => inWindow(entry, args.previousFrom, args.previousTo)),
          ),
        )
      : null;
  return {
    from: args.from ?? null,
    to: args.to ?? null,
    status: args.status ?? null,
    event,
    orders: scoped,
    summary: summarize(scoped),
    allTime: summarize(ORDERS),
    previous,
  };
}

function seed() {
  queryData.clear();
  queryData.set("deliveryAdmin:listDeliveryBoys", []);
  lastReportArgs.current = null;
}

function renderOrders(url = "/admin/orders") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/admin/orders" element={<AdminOrders />} />
      </Routes>
    </MemoryRouter>,
  );
}

function visibleInvoices() {
  return ORDERS.map((entry) => entry.invoiceNumber).filter(
    (invoice) => screen.queryByText(invoice) !== null,
  );
}

describe("admin orders date reporting", () => {
  beforeEach(() => {
    cleanup();
    seed();
  });

  it("opens today's filter from the dashboard card and shows only today's orders", () => {
    renderOrders("/admin/orders?range=today");

    expect(screen.getByTestId("orders-range-label").textContent).toContain("Today");
    expect(visibleInvoices()).toEqual(["O-TODAY-1", "O-TODAY-2"]);
    expect(screen.queryByText("O-YESTERDAY")).toBeNull();
    // Today's sales = 500 + 1000, cancelled orders are not in the list anyway
    expect(screen.getAllByText("₹1,500").length).toBeGreaterThan(0);
    expect(screen.getAllByText("₹750").length).toBeGreaterThan(0);
  });

  it("opens today's deliveries by delivery timestamp, not by order date", () => {
    renderOrders("/admin/orders?range=today&status=delivered&event=delivered");

    const today = resolveDateRange("today", Date.now());
    expect(lastReportArgs.current).toEqual({
      from: today!.start,
      to: today!.end,
      previousFrom: today!.start - 24 * hour,
      previousTo: today!.start,
      status: "delivered",
      event: "delivered",
    });
    // Today's delivered = today's order delivered today + one placed 40 days
    // ago but delivered today. No other order may appear.
    expect(visibleInvoices()).toEqual(["O-TODAY-2", "O-OLD-DELIVERED"]);
    expect(screen.getByTestId("orders-range-label").textContent).toContain(
      "by delivery date",
    );
    expect(screen.getAllByText("₹1,400").length).toBeGreaterThan(0);
  });

  it("opens today's cancellations by cancellation timestamp", () => {
    renderOrders("/admin/orders?range=today&status=cancelled&event=cancelled");

    expect(lastReportArgs.current).toMatchObject({ status: "cancelled", event: "cancelled" });
    // O-WEEKAGO was placed six days ago and cancelled today.
    expect(visibleInvoices()).toEqual(["O-WEEKAGO"]);
    expect(screen.getByTestId("orders-range-label").textContent).toContain(
      "by cancellation date",
    );
  });

  it("shows payment status with every order row", () => {
    renderOrders("/admin/orders?range=today");
    expect(screen.getAllByText(/Payment: paid/).length).toBeGreaterThan(0);
  });

  it("asks the backend for exactly today's Asia/Kolkata window", () => {
    renderOrders("/admin/orders?range=today");

    const today = resolveDateRange("today", Date.now());
    // The date filter is a query argument, not a visual label: the today view
    // can only ever receive rows created inside this window.
    expect(lastReportArgs.current).toEqual({
      from: today!.start,
      to: today!.end,
      previousFrom: today!.start - 24 * hour,
      previousTo: today!.start,
    });
    // And that window is IST midnight to IST midnight.
    expect(istDateKey(today!.start)).toBe(todayKey);
    expect(today!.end - today!.start).toBe(24 * hour);
  });

  it("honours a filtered URL opened directly, without sampling state on mount", () => {
    renderOrders("/admin/orders?range=yesterday");

    expect(screen.getByTestId("orders-range-label").textContent).toContain("Yesterday");
    expect(visibleInvoices()).toEqual(["O-YESTERDAY"]);
    expect(screen.queryByText("O-TODAY-1")).toBeNull();

    const yesterday = resolveDateRange("yesterday", Date.now());
    expect(lastReportArgs.current).toEqual({
      from: yesterday!.start,
      to: yesterday!.end,
      previousFrom: yesterday!.start - 24 * hour,
      previousTo: yesterday!.start,
    });
  });

  it("filters yesterday", () => {
    renderOrders("/admin/orders");
    fireEvent.click(screen.getByRole("button", { name: "Yesterday" }));

    expect(screen.getByTestId("orders-range-label").textContent).toContain("Yesterday");
    expect(visibleInvoices()).toEqual(["O-YESTERDAY"]);
  });

  it("filters the last seven days and hides older orders", () => {
    renderOrders("/admin/orders");
    fireEvent.click(screen.getByRole("button", { name: "Last 7 Days" }));

    expect(visibleInvoices()).toEqual([
      "O-TODAY-1",
      "O-TODAY-2",
      "O-YESTERDAY",
      "O-WEEKAGO",
    ]);
    expect(screen.queryByText("O-OLD")).toBeNull();
  });

  it("applies a custom range and clears it again", () => {
    renderOrders("/admin/orders");
    fireEvent.click(screen.getByRole("button", { name: /Custom/ }));

    fireEvent.change(screen.getByLabelText("From"), { target: { value: yesterdayKey } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: yesterdayKey } });

    expect(screen.getByTestId("orders-range-label").textContent).toContain("Custom range");
    expect(visibleInvoices()).toEqual(["O-YESTERDAY"]);

    fireEvent.click(screen.getByRole("button", { name: /Reset filters/ }));
    expect(screen.getByTestId("orders-range-label").textContent).toBe(
      "All time · complete order history",
    );
    expect(visibleInvoices()).toHaveLength(ORDERS.length);
  });

  it("combines a date filter with a status filter", () => {
    renderOrders("/admin/orders?range=today&status=delivered");

    expect(visibleInvoices()).toEqual(["O-TODAY-2"]);
    const delivered = screen.getByRole("button", { name: "1 Delivered" });
    expect(delivered.getAttribute("aria-pressed")).toBe("true");
    // Still today's window — the status filter never widens the period — and
    // the status is sent to the backend, so the figures above the list are
    // today's delivered orders (₹1,000), not today's total (₹1,500).
    const today = resolveDateRange("today", Date.now());
    expect(lastReportArgs.current).toEqual({
      from: today!.start,
      to: today!.end,
      previousFrom: today!.start - 24 * hour,
      previousTo: today!.start,
      status: "delivered",
    });
    expect(screen.getAllByText("₹1,000").length).toBeGreaterThan(0);
    expect(screen.queryByText("₹1,500")).toBeNull();
  });

  it("opens a pending-only report from the dashboard card, with pending statistics", () => {
    renderOrders("/admin/orders?status=pending");

    // The status is a backend argument, not a row filter in the browser.
    expect(lastReportArgs.current).toEqual({ status: "pending" });
    expect(screen.getByTestId("orders-range-label").textContent).toContain("Pending");
    expect(visibleInvoices()).toEqual(["O-TODAY-1"]);
    expect(screen.queryByText("O-OLD")).toBeNull();

    // Pending alone: 1 order, ₹500. No lifetime ₹4,200 and no lifetime card.
    expect(screen.getAllByText("₹500").length).toBeGreaterThan(0);
    expect(screen.queryByText("₹4,200")).toBeNull();
    expect(screen.queryByText("All-Time Business Overview")).toBeNull();
    expect(screen.getByRole("button", { name: "1 Orders" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "1 Pending" })).toBeTruthy();
  });

  it("rescopes the summary when a status card is clicked", () => {
    renderOrders("/admin/orders?range=today");
    // Today's total before narrowing.
    expect(screen.getAllByText("₹1,500").length).toBeGreaterThan(0);

    // Two today's orders: 1 pending (₹500), 1 delivered (₹1,000).
    fireEvent.click(screen.getByRole("button", { name: "1 Pending" }));

    expect(lastReportArgs.current).toMatchObject({ status: "pending" });
    expect(screen.getByText("O-TODAY-1")).toBeTruthy();
    expect(screen.queryByText("O-TODAY-2")).toBeNull();
    // The totals now describe the pending subset.
    expect(screen.queryByText("₹1,500")).toBeNull();
    expect(screen.getAllByText("₹500").length).toBeGreaterThan(0);
  });

  it("does not show any lifetime totals on a filtered period", () => {
    renderOrders("/admin/orders?range=today");

    // Today is the only summary on screen: no all-time card, no lifetime figures
    // (the whole history is ₹4,600 across 6 orders; today is ₹1,500).
    expect(screen.queryByText("All-Time Business Overview")).toBeNull();
    expect(screen.queryByText("All-Time Orders")).toBeNull();
    expect(screen.queryByText("₹4,600")).toBeNull();
    expect(screen.getAllByText("₹1,500").length).toBeGreaterThan(0);
  });

  it("shows the complete all-time statistics in the All Time view", () => {
    renderOrders("/admin/orders");

    expect(screen.getByText("All-Time Business Overview")).toBeTruthy();
    expect(screen.getByText("All-Time Orders")).toBeTruthy();
    // All 6 orders, revenue = 500 + 1000 + 700 + 2000 + 400 (cancelled 300 excluded)
    expect(screen.getAllByText("₹4,600").length).toBeGreaterThan(0);
    expect(screen.getByText("All time · complete order history")).toBeTruthy();
  });

  it("opens a single day from the daily sales report", () => {
    renderOrders("/admin/orders");

    const yesterdayLabel = formatDateKey(yesterdayKey);
    const rows = Array.from(document.querySelectorAll("tbody tr"));
    const target = rows.find((row) => row.textContent?.includes(yesterdayLabel));
    expect(target).toBeTruthy();
    fireEvent.click(target!);

    expect(screen.getByTestId("orders-range-label").textContent).toContain("Custom range");
    expect(visibleInvoices()).toEqual(["O-YESTERDAY"]);
  });

  it("compares the period with the previous equivalent period from the backend", () => {
    renderOrders("/admin/orders?range=today");

    expect(screen.getByText(/vs previous period/)).toBeTruthy();
    // Today ₹1,500 vs yesterday ₹700 → +114.3%
    expect(screen.getByText(/\+114\.3%/)).toBeTruthy();
    expect(screen.getByText(/₹700 → ₹1,500/)).toBeTruthy();
  });

  it("switches the revenue trend between daily, weekly and monthly buckets", () => {
    renderOrders("/admin/orders?range=last30");

    expect(screen.getByRole("button", { name: "Daily" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Weekly" }));
    expect(screen.getByRole("button", { name: "Weekly" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Monthly" }));
    expect(screen.getByRole("button", { name: "Monthly" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("shows the creation time of each order in IST", () => {
    renderOrders("/admin/orders?range=today");
    // 10:00 and 16:00 IST on today's date
    expect(screen.getAllByText(/10:00\s*am/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/04:00\s*pm/i).length).toBeGreaterThan(0);
  });
});
