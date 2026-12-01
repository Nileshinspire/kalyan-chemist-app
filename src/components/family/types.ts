import type { Id } from "@/convex/_generated/dataModel";

/** Customer-visible family member profile (shape returned by familyHealth.list). */
export type FamilyMember = {
  _id: Id<"family_members">;
  name: string;
  relationship: string;
  dateOfBirth?: number;
  gender?: string;
  bloodGroup?: string;
  phone?: string;
  notes?: string;
  photoUrl?: string | null;
  createdAt: number;
};

export type HealthReading = {
  _id: Id<"health_readings">;
  typeKey: string;
  value: number;
  secondaryValue?: number;
  unit: string;
  /** Reading context where the measurement needs one (glucose, pulse). */
  context?: string;
  recordedAt: number;
  notes?: string;
};

export type HealthReport = {
  _id: Id<"health_reports">;
  title: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  recordedAt: number;
  url: string | null;
};

export type MeasurementType = {
  key: string;
  label: string;
  unit: string;
  secondaryLabel?: string;
  secondaryUnit?: string;
  min: number;
  max: number;
  isActive?: boolean;
};

/** The member-specific screens that open from a profile. */
export type FamilySection = "records" | "reports" | "prescriptions" | "orders";

export const FAMILY_SECTIONS: FamilySection[] = [
  "records",
  "reports",
  "prescriptions",
  "orders",
];

export function isFamilySection(value: string | undefined): value is FamilySection {
  return value === "records" || value === "reports" || value === "prescriptions" || value === "orders";
}
