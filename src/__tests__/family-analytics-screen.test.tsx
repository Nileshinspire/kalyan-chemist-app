import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import type { HealthReading, MeasurementType } from "@/components/family/types";

vi.mock("@/components/layout/Navbar", () => ({ default: () => <nav>Navbar</nav> }));
vi.mock("@/components/layout/Footer", () => ({ default: () => <footer>Footer</footer> }));
vi.mock("@/context/LanguageContext", () => ({
  useLanguage: () => ({ t: (key: string) => key }),
}));
vi.mock("convex/react", () => ({
  useQuery: vi.fn(),
  useMutation: vi.fn(() => vi.fn()),
}));

import { useQuery } from "convex/react";
import FamilyAnalytics from "@/pages/family/FamilyAnalytics";

const day = 86_400_000;
const now = Date.now();

const members = [
  {
    _id: "member-a",
    name: "Asha",
    relationship: "mother",
    createdAt: now - 10 * day,
  },
];

const types: MeasurementType[] = [
  {
    key: "blood_pressure",
    label: "Blood pressure",
    unit: "mmHg",
    secondaryLabel: "Diastolic",
    secondaryUnit: "mmHg",
    min: 40,
    max: 300,
  },
  { key: "blood_sugar", label: "Blood sugar", unit: "mg/dL", min: 20, max: 800 },
];

function reading(id: string, overrides: Partial<HealthReading>): HealthReading {
  return {
    _id: id,
    typeKey: "blood_pressure",
    value: 120,
    unit: "mmHg",
    recordedAt: now - day,
    ...overrides,
  } as HealthReading;
}

const readings: HealthReading[] = [
  reading("bp-latest", {
    value: 140,
    secondaryValue: 90,
    recordedAt: now - day,
  }),
  reading("bp-previous", {
    value: 100,
    secondaryValue: 70,
    recordedAt: now - 10 * day,
  }),
  reading("sugar-fasting", {
    typeKey: "blood_sugar",
    unit: "mg/dL",
    value: 100,
    context: "fasting",
    recordedAt: now - 9 * day,
  }),
  reading("sugar-post", {
    typeKey: "blood_sugar",
    unit: "mg/dL",
    value: 160,
    context: "post_meal",
    recordedAt: now - 2 * day,
  }),
];

// The Convex api proxy hands out a fresh reference per property access, so the
// queries are matched by the fixed order the analytics screen calls them in.
const mockedUseQuery = vi.mocked(useQuery);
let queryIndex = 0;

mockedUseQuery.mockImplementation((() => {
  queryIndex += 1;
  const slot = ((queryIndex - 1) % 3) + 1;
  if (slot === 1) return members;
  if (slot === 2)
    return { enabled: true, measurementTypes: types, educationalContent: "" };
  return readings;
}) as never);

function renderAnalytics() {
  return render(
    <MemoryRouter initialEntries={["/family-health/member-a/analytics"]}>
      <Routes>
        <Route path="/family-health/:memberId/analytics" element={<FamilyAnalytics />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Family Health analytics screen", () => {
  it("compares the latest blood pressure with the previous reading", () => {
    renderAnalytics();

    expect(screen.getByRole("heading", { name: "Health analytics" })).toBeInTheDocument();
    expect(screen.getAllByText("140/90 mmHg").length).toBeGreaterThan(0);
    expect(screen.getAllByText("100/70 mmHg").length).toBeGreaterThan(0);
    expect(screen.getByText(/\+40 mmHg/)).toBeInTheDocument();
    expect(screen.getByText(/\+20 mmHg/)).toBeInTheDocument();
    expect(screen.getByText("Higher than the previous reading.")).toBeInTheDocument();
    expect(screen.getAllByText("Diastolic").length).toBeGreaterThan(0);
  });

  it("switches to glucose and separates fasting from post-meal context", () => {
    renderAnalytics();

    fireEvent.click(screen.getByRole("button", { name: /Blood sugar/ }));

    expect(screen.getAllByRole("button", { name: /Fasting/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: /Post-meal/ }).length).toBeGreaterThan(0);
    // Latest glucose reading is post-meal 160, so that context is selected and
    // there is no previous post-meal reading to compare with.
    expect(screen.getAllByText("160 mg/dL").length).toBeGreaterThan(0);
    expect(
      screen.getByText(/No previous compatible reading yet/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /^Fasting/ })[0]);
    expect(screen.getAllByText("100 mg/dL").length).toBeGreaterThan(0);
  });

  it("switches comparison modes without losing the selected member", () => {
    renderAnalytics();

    fireEvent.click(screen.getByRole("button", { name: "Long-term progress" }));
    expect(screen.getByText("First reading")).toBeInTheDocument();
    expect(screen.getByText(/Over 9 days/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Period vs period" }));
    expect(
      screen.getByText(/Both this period and the previous period/),
    ).toBeInTheDocument();
  });
});
