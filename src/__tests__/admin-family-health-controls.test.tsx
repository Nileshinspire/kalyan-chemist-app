import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

const { queryData, mutate, scrollSpy } = vi.hoisted(() => ({
  queryData: new Map<string, unknown>(),
  mutate: vi.fn(),
  scrollSpy: vi.fn(),
}));

const fnName = (reference: any) => reference?.[Symbol.for("functionName")];

vi.mock("convex/react", () => ({
  useQuery: (query: unknown, args: unknown) =>
    args === "skip" ? undefined : queryData.get(fnName(query)),
  useMutation: (reference: any) => (payload: unknown) =>
    mutate(fnName(reference), payload),
  useAction: () => vi.fn(),
}));

vi.mock("@/components/admin/AdminLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="admin-layout">{children}</div>
  ),
}));

vi.mock("@/components/layout/Navbar", () => ({ default: () => <nav>Navbar</nav> }));
vi.mock("@/components/layout/Footer", () => ({ default: () => <footer>Footer</footer> }));
vi.mock("@/context/LanguageContext", () => ({
  useLanguage: () => ({ t: (key: string, fallback?: string) => fallback ?? key }),
}));

import AdminFamilyHealth from "@/pages/admin/AdminFamilyHealth";

const day = 86_400_000;
const now = Date.now();

const bloodPressure = {
  key: "blood_pressure",
  label: "Blood pressure",
  unit: "mmHg",
  secondaryLabel: "Diastolic",
  secondaryUnit: "mmHg",
  min: 40,
  max: 300,
  isActive: true,
};

function seed() {
  queryData.clear();
  mutate.mockReset();
  scrollSpy.mockReset();

  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    writable: true,
    value: scrollSpy,
  });

  mutate.mockImplementation((key: string) => {
    if (key === "adminHealthTracker:deleteMeasurementType") {
      return Promise.resolve({ archived: false, readingCount: 0, measurementTypes: [] });
    }
    return Promise.resolve({ success: true, measurementTypes: [bloodPressure] });
  });

  queryData.set("adminHealthTracker:getSettings", {
    familyHealthEnabled: true,
    enabled: true,
    measurementTypes: [bloodPressure],
    educationalContent:
      "General guidance about keeping measurements and talking to a doctor.",
    updatedAt: now,
  });
  queryData.set("adminHealthTracker:getUsageStats", {
    totalFamilies: 3,
    totalMembers: 5,
    totalReadings: 9,
    totalReports: 2,
    activeCustomers: 2,
    readingsLast30Days: 4,
    last7Days: Array.from({ length: 7 }, (_, index) => ({
      date: "2026-01-0" + (index + 1),
      label: `${index + 1} Jan`,
      readings: index,
      reports: 0,
    })),
    byType: [{ typeKey: "blood_pressure", count: 9 }],
  });
  queryData.set("adminRefills:getAdminInsights", {
    totalRefillRequests: 11,
    refilledAfterReminder: 4,
  });
  queryData.set("adminRefills:listAll", [
    {
      _id: "refill-1",
      reminderId: "reminder-1",
      createdAt: now,
      customer: { name: "Asha" },
      medicines: [{ productName: "Metformin" }],
      status: "pending_verification",
    },
  ]);
  queryData.set("prescriptions:pendingCount", 2);
  queryData.set("adminHealthTracker:getMembers", [
    {
      _id: "member-a",
      name: "Asha",
      relationship: "self",
      ownerId: "user-1",
      ownerName: "Nikhil",
      ownerEmail: "nikhil@example.com",
      readingsCount: 2,
      reportsCount: 1,
      lastReadingAt: now - day,
      createdAt: now - 9 * day,
    },
    {
      _id: "member-b",
      name: "Ravi",
      relationship: "father",
      ownerId: "user-2",
      ownerName: "Meera",
      ownerEmail: "meera@example.com",
      readingsCount: 1,
      reportsCount: 0,
      lastReadingAt: now - 2 * day,
      createdAt: now - 8 * day,
    },
  ]);
  queryData.set("adminHealthTracker:getReadingsActivity", [
    {
      _id: "reading-1",
      recordedAt: now,
      memberName: "Asha",
      relationship: "self",
      typeLabel: "Blood pressure",
      unit: "mmHg",
      hasNotes: true,
    },
    {
      _id: "reading-2",
      recordedAt: now - day,
      memberName: "Ravi",
      relationship: "father",
      typeLabel: "Weight",
      unit: "kg",
      hasNotes: false,
    },
  ]);
  queryData.set("adminHealthTracker:getReports", [
    {
      _id: "report-1",
      title: "Lipid profile",
      fileName: "lipid.pdf",
      fileType: "application/pdf",
      fileSize: 2048,
      recordedAt: now,
      memberName: "Asha",
      relationship: "self",
    },
  ]);
  queryData.set("adminHealthTracker:getActiveCustomers", [
    {
      ownerId: "user-1",
      name: "Nikhil",
      email: "nikhil@example.com",
      membersCount: 2,
      readingsCount: 3,
      reportsCount: 1,
      lastActivityAt: now,
    },
  ]);
}

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname}</p>;
}

function renderPage() {
  seed();
  return render(
    <MemoryRouter initialEntries={["/admin/family-health"]}>
      <LocationProbe />
      <Routes>
        <Route path="/admin/family-health" element={<AdminFamilyHealth />} />
        <Route path="*" element={<p>Other admin page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const locationText = () => screen.getByTestId("location").textContent;

async function expectNavigation(label: RegExp, path: string) {
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: label }));
  await waitFor(() => expect(locationText()).toBe(path));
  cleanup();
}

describe("admin Family Health controls", () => {
  beforeEach(() => {
    seed();
  });

  it("renders the page with live counts", () => {
    renderPage();
    expect(screen.getByText(/Family Health · Admin/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /families created/i })).toHaveTextContent("3");
    expect(screen.getByRole("button", { name: /members added/i })).toHaveTextContent("5");
    expect(
      screen.getByRole("button", { name: /refill reminders sent/i }),
    ).toHaveTextContent("11");
  });

  it("opens each drill-down view from the KPI tiles and the pills", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /families created/i }));
    expect(await screen.findByText(/Active customers/)).toBeInTheDocument();
    expect(screen.getByText("Nikhil")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^back$/i }));
    await waitFor(() =>
      expect(screen.queryByText(/Live records from the Family Health database/)).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: /members added/i }));
    expect(await screen.findByText(/Family members/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^reports$/i }));
    expect(screen.getByText(/Uploaded reports/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^readings$/i }));
    expect(screen.getByText(/Recorded readings/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^customers$/i }));
    expect(screen.getByText(/Active customers/)).toBeInTheDocument();
  });

  it("navigates to the refill, prescription and lab queues", async () => {
    await expectNavigation(/refill reminders sent/i, "/admin/refills");
    await expectNavigation(/reorders from reminders/i, "/admin/refills");
    await expectNavigation(/open queue/i, "/admin/refills");
    await expectNavigation(/^review$/i, "/admin/refills");
    await expectNavigation(/review queue/i, "/admin/prescriptions");
    await expectNavigation(/lab packages/i, "/admin/lab-tests");
  });

  it("opens one member's readings from the members list and clears the filter", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /members added/i }));
    expect(await screen.findByText(/Family members/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /view readings for asha/i }),
    );

    expect(screen.getByText(/Recorded readings/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /clear filter for asha/i })).toBeInTheDocument();
    const readingsTable = within(screen.getByRole("table"));
    expect(readingsTable.getByText("Blood pressure")).toBeInTheDocument();
    expect(readingsTable.queryByText("Weight")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /clear filter for asha/i }));
    expect(within(screen.getByRole("table")).getByText("Weight")).toBeInTheDocument();
  });

  it("opens one customer's members from the customers list", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /families created/i }));
    expect(await screen.findByText(/Active customers/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /view members of nikhil/i }),
    );

    expect(await screen.findByText(/Family members/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /clear filter for nikhil/i })).toBeInTheDocument();
    const membersTable = within(screen.getByRole("table"));
    expect(membersTable.getByText("Asha")).toBeInTheDocument();
    expect(membersTable.queryByText("Ravi")).not.toBeInTheDocument();
  });

  it("scrolls to the health tips editor", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /health tips/i }));
    expect(document.getElementById("health-guidance")).not.toBeNull();
    expect(scrollSpy).toHaveBeenCalledTimes(1);
  });

  it("saves toggled settings", async () => {
    renderPage();

    const [featureSwitch, trackerSwitch] = screen.getAllByRole("switch");
    fireEvent.click(featureSwitch);
    fireEvent.click(trackerSwitch);

    fireEvent.click(screen.getAllByRole("button", { name: /save settings/i })[0]);

    await waitFor(() =>
      expect(mutate).toHaveBeenCalledWith(
        "adminHealthTracker:updateSettings",
        expect.objectContaining({ familyHealthEnabled: false, enabled: false }),
      ),
    );
  });

  it("adds a new measurement type", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /add type/i }));
    fireEvent.change(screen.getByLabelText(/measurement name/i), {
      target: { value: "Blood sugar" },
    });
    fireEvent.change(screen.getByLabelText(/^unit/i), {
      target: { value: "mg/dL" },
    });
    fireEvent.change(screen.getByLabelText(/^minimum/i), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText(/^maximum/i), { target: { value: "400" } });

    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^add type$/i }));

    await waitFor(() =>
      expect(mutate).toHaveBeenCalledWith(
        "adminHealthTracker:updateSettings",
        expect.objectContaining({ measurementTypes: expect.any(Array) }),
      ),
    );
    const payload = mutate.mock.calls.find(
      ([key]) => key === "adminHealthTracker:updateSettings",
    )?.[1] as any;
    expect(payload.measurementTypes).toHaveLength(2);
    expect(payload.measurementTypes[1]).toMatchObject({
      key: "blood_sugar",
      label: "Blood sugar",
      unit: "mg/dL",
    });
  });

  it("deletes a measurement type after confirmation", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /delete/i }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText(/delete blood pressure\?/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: /delete type/i }));

    await waitFor(() =>
      expect(mutate).toHaveBeenCalledWith("adminHealthTracker:deleteMeasurementType", {
        key: "blood_pressure",
      }),
    );
  });
});
