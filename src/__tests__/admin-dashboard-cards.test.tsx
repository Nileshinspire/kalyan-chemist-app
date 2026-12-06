import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

const { dashboard } = vi.hoisted(() => ({ dashboard: { current: null as any } }));

vi.mock("convex/react", () => ({
  useQuery: () => dashboard.current,
  useMutation: () => vi.fn(),
  useAction: () => vi.fn(),
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { name: "Admin" } }),
}));

vi.mock("@/components/admin/AdminLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="admin-layout">{children}</div>
  ),
}));

import AdminDashboard from "@/pages/admin/AdminDashboard";

function LocationProbe() {
  const location = useLocation();
  return (
    <span data-testid="location">{`${location.pathname}${location.search}`}</span>
  );
}

function renderDashboard() {
  return render(
    <MemoryRouter initialEntries={["/admin"]}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <AdminDashboard />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe("admin dashboard summary cards", () => {
  beforeEach(() => {
    cleanup();
    dashboard.current = {
      totalRevenue: 125000,
      totalOrders: 240,
      todaySales: 4200,
      todayOrders: 3,
      todayRevenue: 4200,
      todayPending: 1,
      todayProcessing: 0,
      todayDelivered: 2,
      todayCancelled: 1,
      pendingOrders: 5,
      deliveredOrders: 100,
      cancelledOrders: 7,
      pendingPrescriptions: 4,
      totalProducts: 50,
      lowStock: 6,
      outOfStock: 2,
      totalUsers: 88,
      recentOrders: [],
      monthlyRevenue: [],
      statusCounts: {
        pending: 5,
        confirmed: 3,
        processing: 2,
        delivered: 100,
        cancelled: 7,
      },
    };
  });

  const cases: [string, string][] = [
    ["Today's Sales", "/admin/orders?range=today"],
    ["Today's Orders", "/admin/orders?range=today"],
    ["Today's Pending", "/admin/orders?range=today&status=pending"],
    ["Today's Processing", "/admin/orders?range=today&status=processing"],
    ["Today's Delivered", "/admin/orders?range=today&status=delivered&event=delivered"],
    ["Today's Cancelled", "/admin/orders?range=today&status=cancelled&event=cancelled"],
    ["Pending Prescriptions", "/admin/prescriptions"],
    ["Total Customers", "/admin/users"],
    ["Low Stock", "/admin/inventory?filter=low_stock"],
    ["Out of Stock", "/admin/inventory?filter=out_of_stock"],
  ];

  it.each(cases)("opens the filtered destination for %s", (label, expected) => {
    renderDashboard();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${label}`) }));
    expect(screen.getByTestId("location").textContent).toBe(expected);
    cleanup();
  });

  it("shows today's figures and all-time figures in separate, labelled rows", () => {
    renderDashboard();

    // Today's row: exactly the backend's today figures, never lifetime totals.
    const todaySales = screen.getByRole("button", { name: /Today's Sales/ });
    expect(todaySales.textContent).toContain("₹4,200");
    expect(todaySales.textContent).not.toContain("₹1,25,000");
    expect(screen.getByRole("button", { name: /Today's Orders/ }).textContent).toContain("3");

    // Today's status row uses today's figures only — never lifetime totals
    // such as the 100 delivered / 7 cancelled in the snapshot below.
    expect(screen.getByText("Today's order status")).toBeTruthy();
    const todayDelivered = screen.getByRole("button", { name: /Today's Delivered/ });
    expect(todayDelivered.textContent).toContain("2");
    expect(todayDelivered.textContent).not.toContain("100");
    expect(
      screen.getByRole("button", { name: /Today's Cancelled/ }).textContent,
    ).toContain("1");

    // All-time row keeps complete history visible and clearly labelled.
    expect(screen.getByText("Business snapshot · all time")).toBeTruthy();
    expect(screen.getByText("All-Time Business Overview")).toBeTruthy();
    expect(screen.getByText("All-Time Sales")).toBeTruthy();
    expect(screen.getByText("All-Time Orders")).toBeTruthy();
    expect(screen.getByText("All-Time Processing")).toBeTruthy();
    expect(screen.getByText("All-Time Delivered")).toBeTruthy();
    expect(screen.getByText("All-Time Cancelled")).toBeTruthy();
    expect(screen.getAllByText("₹1,25,000").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /All-Time Pending/ })).toBeTruthy();
  });
});
