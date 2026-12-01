import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import type { HealthReading } from "@/components/family/types";

vi.mock("@/components/layout/Navbar", () => ({ default: () => <nav>Navbar</nav> }));
vi.mock("@/components/layout/Footer", () => ({ default: () => <footer>Footer</footer> }));
vi.mock("@/context/LanguageContext", () => ({
  useLanguage: () => ({ t: (key: string, fallback?: string) => fallback ?? key }),
}));

function makeApi(path = "api"): any {
  return new Proxy(
    { __path: path },
    {
      get(target: any, prop) {
        if (prop === "__path") return target.__path;
        if (typeof prop !== "string") return undefined;
        return makeApi(`${target.__path}.${prop}`);
      },
    },
  );
}

const data: Record<string, unknown> = {};

vi.mock("@/convex/_generated/api", () => ({ api: makeApi() }));
vi.mock("convex/react", () => ({
  useQuery: (ref: any) => data[ref?.__path as string],
  useMutation: () => () => Promise.resolve(),
}));

import FamilyHealth from "@/pages/FamilyHealth";
import FamilyMemberHealth from "@/pages/FamilyMemberHealth";
import FamilyMemberSection from "@/pages/family/FamilyMemberSection";

const day = 86_400_000;
const now = Date.now();

const members = [
  { _id: "member-a", name: "Asha", relationship: "self", createdAt: now - 10 * day },
  { _id: "member-b", name: "Ravi", relationship: "father", createdAt: now - 9 * day },
];

const types = [
  { key: "blood_pressure", label: "Blood pressure", unit: "mmHg", min: 40, max: 300 },
];

const readings: HealthReading[] = [
  {
    _id: "r1",
    typeKey: "blood_pressure",
    value: 120,
    secondaryValue: 80,
    unit: "mmHg",
    recordedAt: now - day,
  } as HealthReading,
  {
    _id: "r2",
    typeKey: "blood_pressure",
    value: 130,
    secondaryValue: 85,
    unit: "mmHg",
    recordedAt: now - 2 * day,
  } as HealthReading,
];

const reports = [
  {
    _id: "rep-1",
    title: "Lipid profile",
    fileName: "lipid.pdf",
    fileType: "application/pdf",
    fileSize: 2048,
    recordedAt: now - 5 * day,
    url: "https://example.com/lipid.pdf",
  },
  {
    _id: "rep-2",
    title: "CBC",
    fileName: "cbc.pdf",
    fileType: "application/pdf",
    fileSize: 1024,
    recordedAt: now - 30 * day,
    url: "https://example.com/cbc.pdf",
  },
];

function seed() {
  Object.assign(data, {
    "api.familyHealth.getAvailability": { familyHealthEnabled: true },
    "api.familyHealth.list": members,
    "api.familyHealth.summary": { members: 2, readings: 2, reports: 2 },
    "api.appointments.myAppointments": [],
    "api.pillReminders.list": [],
    "api.healthTracker.list": readings,
    "api.healthTracker.listReports": reports,
    "api.healthTracker.getConfig": {
      enabled: true,
      measurementTypes: types,
      educationalContent: "",
    },
    "api.prescriptions.listByMember": [],
    "api.orders.listByMember": [],
  });
}

function renderAt(path: string, element: React.ReactElement, route: string) {
  seed();
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={route} element={element} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("family health redesign", () => {
  it("dashboard: premium hero, single add action, no quick-action duplicates", () => {
    renderAt("/family-health", <FamilyHealth />, "/family-health");
    expect(
      screen.getByRole("heading", { name: "Your Family's Health, All in One Place" }),
    ).toBeInTheDocument();
    expect(screen.getByAltText("")).toBeInTheDocument();
    expect(screen.getAllByText("addFamilyMember")).toHaveLength(1);
    expect(screen.getAllByText("Health Analytics")).toHaveLength(1);
    expect(screen.queryByText("Quick Actions")).toBeNull();
    expect(screen.queryByText("Add Measurement")).toBeNull();
    expect(screen.queryByText("addReading")).toBeNull();
  });

  it("member profile: one add-reading, no upload actions", () => {
    renderAt("/family-health/member-a", <FamilyMemberHealth />, "/family-health/:memberId");
    expect(screen.getByRole("heading", { name: "Asha" })).toBeInTheDocument();
    expect(screen.getAllByText("addReading")).toHaveLength(1);
    expect(screen.getAllByText("editFamilyMember")).toHaveLength(1);
    expect(screen.queryByText("uploadReport")).toBeNull();
    expect(screen.queryByText("uploadPrescription")).toBeNull();
  });

  it("reports section: compares two saved reports side by side", () => {
    renderAt(
      "/family-health/member-a/reports",
      <FamilyMemberSection />,
      "/family-health/:memberId/:section",
    );
    expect(screen.getByRole("heading", { name: "Compare reports" })).toBeInTheDocument();
    expect(screen.getByText("Earlier report")).toBeInTheDocument();
    expect(screen.getByText("Later report")).toBeInTheDocument();
    expect(screen.getAllByText("uploadReport")).toHaveLength(1);
  });

  it("records section: a single add-reading action", () => {
    renderAt(
      "/family-health/member-a/records",
      <FamilyMemberSection />,
      "/family-health/:memberId/:section",
    );
    expect(screen.getAllByText("addReading")).toHaveLength(1);
  });
});
