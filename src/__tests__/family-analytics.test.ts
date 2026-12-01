import { describe, expect, it } from "vitest";
import type { HealthReading, MeasurementType } from "@/components/family/types";
import {
  buildSeries,
  compareLatest,
  compareLongTerm,
  comparePeriods,
  findPreviousReading,
} from "@/components/family/analytics";

let counter = 0;

function reading(overrides: Partial<HealthReading>): HealthReading {
  counter += 1;
  return {
    _id: `reading_${counter}`,
    typeKey: "blood_pressure",
    value: 120,
    unit: "mmHg",
    recordedAt: 1_700_000_000_000 + counter * 86_400_000,
    ...overrides,
  } as HealthReading;
}

const bp: MeasurementType = {
  key: "blood_pressure",
  label: "Blood pressure",
  unit: "mmHg",
  secondaryLabel: "Diastolic",
  secondaryUnit: "mmHg",
  min: 40,
  max: 300,
};

describe("Family Health analytics comparisons", () => {
  it("compares systolic and diastolic separately for blood pressure", () => {
    const prev = reading({
      value: 100,
      secondaryValue: 70,
      recordedAt: 1_700_000_000_000,
    });
    const latest = reading({
      value: 140,
      secondaryValue: 90,
      recordedAt: 1_700_100_000_000,
    });

    const comparison = compareLatest([prev, latest]);
    expect(comparison?.latest._id).toBe(latest._id);
    expect(comparison?.previous?._id).toBe(prev._id);
    expect(comparison?.primary?.value).toBe(40);
    expect(comparison?.primary?.percent).toBe(40);
    expect(comparison?.secondary?.value).toBe(20);
    expect(comparison?.secondary?.percent).toBe(28.6);
    expect(comparison?.direction).toBe("up");
  });

  it("never pairs glucose readings with a different context", () => {
    const fastingOld = reading({
      typeKey: "blood_sugar",
      unit: "mg/dL",
      value: 100,
      context: "fasting",
      recordedAt: 1_700_000_000_000,
    });
    const postMeal = reading({
      typeKey: "blood_sugar",
      unit: "mg/dL",
      value: 160,
      context: "post_meal",
      recordedAt: 1_700_100_000_000,
    });
    const fastingNew = reading({
      typeKey: "blood_sugar",
      unit: "mg/dL",
      value: 110,
      context: "fasting",
      recordedAt: 1_700_200_000_000,
    });

    const comparison = compareLatest([fastingOld, postMeal, fastingNew]);
    expect(comparison?.latest.value).toBe(110);
    expect(comparison?.previous?._id).toBe(fastingOld._id);
    expect(comparison?.primary?.value).toBe(10);
  });

  it("does not compare readings stored with an incompatible unit", () => {
    const oldUnit = reading({
      typeKey: "blood_sugar",
      unit: "mmol/L",
      value: 5.5,
      context: "fasting",
      recordedAt: 1_700_000_000_000,
    });
    const newUnit = reading({
      typeKey: "blood_sugar",
      unit: "mg/dL",
      value: 110,
      context: "fasting",
      recordedAt: 1_700_100_000_000,
    });

    const comparison = compareLatest([oldUnit, newUnit]);
    expect(comparison?.latest.value).toBe(110);
    expect(comparison?.previous).toBeNull();
  });

  it("returns null comparison data for a first-ever reading", () => {
    const comparison = compareLatest([reading({ value: 120, secondaryValue: 80 })]);
    expect(comparison?.previous).toBeNull();
    expect(comparison?.primary).toBeNull();
  });

  it("compares the selected period with the previous equal period", () => {
    const day = 86_400_000;
    const now = 1_700_000_000_000;
    const currentA = reading({ value: 120, recordedAt: now - day });
    const currentB = reading({ value: 140, recordedAt: now - day / 2 });
    const beforeA = reading({ value: 100, recordedAt: now - 10 * day });
    const beforeB = reading({ value: 110, recordedAt: now - 9 * day });

    const comparison = comparePeriods(
      [beforeA, beforeB, currentA, currentB],
      now - 7 * day,
      now,
    );
    expect(comparison?.current.primary.count).toBe(2);
    expect(comparison?.current.primary.average).toBe(130);
    expect(comparison?.previous.primary.average).toBe(105);
    expect(comparison?.primary.value).toBe(25);
  });

  it("compares the earliest compatible reading with the latest", () => {
    const first = reading({ value: 60, recordedAt: 1_700_000_000_000 });
    const latest = reading({ value: 65, recordedAt: 1_700_000_000_000 + 90 * 86_400_000 });
    const longTerm = compareLongTerm([latest, first]);
    expect(longTerm?.first._id).toBe(first._id);
    expect(longTerm?.latest._id).toBe(latest._id);
    expect(longTerm?.primary.value).toBe(5);
    expect(longTerm?.spanDays).toBe(90);
  });

  it("finds the previous reading only within the entered context", () => {
    const fasting = reading({
      typeKey: "blood_sugar",
      unit: "mg/dL",
      value: 100,
      context: "fasting",
      recordedAt: 1_700_000_000_000,
    });
    const postMeal = reading({
      typeKey: "blood_sugar",
      unit: "mg/dL",
      value: 160,
      context: "post_meal",
      recordedAt: 1_700_100_000_000,
    });

    const previous = findPreviousReading([fasting, postMeal], {
      typeKey: "blood_sugar",
      unit: "mg/dL",
      context: "fasting",
    });
    expect(previous?._id).toBe(fasting._id);
  });

  it("builds separate lines for systolic/diastolic and for glucose contexts", () => {
    const bpSeries = buildSeries(
      [
        reading({ value: 120, secondaryValue: 80, recordedAt: 1_700_000_000_000 }),
        reading({ value: 130, secondaryValue: 85, recordedAt: 1_700_100_000_000 }),
      ],
      bp,
    );
    expect(bpSeries.map((series) => series.label)).toEqual(["Blood pressure", "Diastolic"]);
    expect(bpSeries[1].points.map((point) => point.value)).toEqual([80, 85]);

    const sugar: MeasurementType = {
      key: "blood_sugar",
      label: "Blood sugar",
      unit: "mg/dL",
      min: 20,
      max: 800,
    };
    const sugarSeries = buildSeries(
      [
        reading({ typeKey: "blood_sugar", unit: "mg/dL", value: 100, context: "fasting" }),
        reading({ typeKey: "blood_sugar", unit: "mg/dL", value: 160, context: "post_meal" }),
      ],
      sugar,
    );
    expect(sugarSeries.map((series) => series.label)).toEqual(["Fasting", "Post-meal"]);
  });
});
