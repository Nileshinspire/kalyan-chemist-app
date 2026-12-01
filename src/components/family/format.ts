/** Shared formatting helpers for the Family Health screens. */

export function formatFamilyDate(ms: number) {
  return new Date(ms).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatFamilyDateTime(ms: number) {
  return new Date(ms).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function readingDisplay(reading: {
  value: number;
  secondaryValue?: number;
  unit: string;
}) {
  if (reading.secondaryValue !== undefined) {
    return `${reading.value}/${reading.secondaryValue} ${reading.unit}`;
  }
  return `${reading.value} ${reading.unit}`;
}

export function memberAge(dateOfBirth?: number) {
  if (!dateOfBirth) return null;
  const birth = new Date(dateOfBirth);
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const month = now.getMonth() - birth.getMonth();
  if (month < 0 || (month === 0 && now.getDate() < birth.getDate())) age -= 1;
  return age > 0 && age < 130 ? age : null;
}

export function fileSizeLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
