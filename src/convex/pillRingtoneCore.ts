/**
 * Ringtone catalogue + upload validation for Pill Reminder.
 *
 * Pure module (no Convex or React imports) so the backend, the customer UI and
 * the unit tests all agree on the same ids, labels and limits. The bundled WAV
 * files are synthesised tones that ship with the app, so no third-party licence
 * applies to them.
 */

export interface BuiltInRingtone {
  id: string;
  label: string;
  description: string;
  /** Public path of the bundled audio file. */
  src: string;
}

export const BUILT_IN_RINGTONES: BuiltInRingtone[] = [
  {
    id: "classic",
    label: "Classic Alarm",
    description: "Loud two-tone alarm clock",
    src: "/audio/ringtones/classic.wav",
  },
  {
    id: "gentle",
    label: "Gentle Alarm",
    description: "Soft rising chime",
    src: "/audio/ringtones/gentle.wav",
  },
  {
    id: "digital",
    label: "Digital Beep",
    description: "Short digital beeps",
    src: "/audio/ringtones/digital.wav",
  },
  {
    id: "bell",
    label: "Soft Bell",
    description: "Warm bell that fades out",
    src: "/audio/ringtones/bell.wav",
  },
  {
    id: "morning",
    label: "Morning Alarm",
    description: "Bright morning melody",
    src: "/audio/ringtones/morning.wav",
  },
  {
    id: "calm",
    label: "Calm Reminder",
    description: "Low, calm tone",
    src: "/audio/ringtones/calm.wav",
  },
];

export const DEFAULT_RINGTONE_ID = "classic";

/** Largest custom audio file we accept (2 MB is roughly 2 minutes of MP3). */
export const MAX_RINGTONE_BYTES = 2 * 1024 * 1024;

export const ALLOWED_RINGTONE_TYPES = [
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/wav",
  "audio/wave",
  "audio/x-wav",
  "audio/vnd.wave",
  "audio/ogg",
];

export const ALLOWED_RINGTONE_EXTENSIONS = [".mp3", ".m4a", ".wav", ".ogg"];

export function isBuiltInRingtoneId(value: unknown): boolean {
  return (
    typeof value === "string" && BUILT_IN_RINGTONES.some((ringtone) => ringtone.id === value)
  );
}

/** Unknown or missing ids fall back to the default sound, never to silence. */
export function resolveRingtoneId(value: string | null | undefined): string {
  return isBuiltInRingtoneId(value) ? (value as string) : DEFAULT_RINGTONE_ID;
}

export function ringtoneById(value: string | null | undefined): BuiltInRingtone {
  const id = resolveRingtoneId(value);
  return BUILT_IN_RINGTONES.find((ringtone) => ringtone.id === id) ?? BUILT_IN_RINGTONES[0];
}

function extensionOf(fileName: string): string {
  const index = fileName.lastIndexOf(".");
  return index >= 0 ? fileName.slice(index).toLowerCase() : "";
}

/**
 * Validate an uploaded audio file. Returns the normalised metadata to store.
 * Throws a customer-readable error instead of silently accepting a file the
 * reminder could never play.
 */
export function validateRingtoneFile(input: {
  fileName?: string | null;
  fileType?: string | null;
  fileSize?: number | null;
}): { fileName: string; mimeType: string; fileSize: number } {
  const fileName = String(input.fileName ?? "").trim();
  if (!fileName || fileName.length > 200) {
    throw new Error("The uploaded audio file name is missing or too long.");
  }
  const mimeType = String(input.fileType ?? "").trim().toLowerCase();
  const extension = extensionOf(fileName);
  if (!ALLOWED_RINGTONE_EXTENSIONS.includes(extension)) {
    throw new Error("Upload an MP3, M4A, WAV or OGG audio file.");
  }
  if (!ALLOWED_RINGTONE_TYPES.includes(mimeType)) {
    throw new Error("That file is not a supported audio format.");
  }
  const fileSize = Number(input.fileSize ?? 0);
  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    throw new Error("The uploaded audio file is empty.");
  }
  if (fileSize > MAX_RINGTONE_BYTES) {
    throw new Error("Choose an audio file of 2 MB or smaller.");
  }
  return { fileName, mimeType, fileSize };
}

/** Fallback file name when the browser omitted one for an uploaded file. */
export function fileNameForMimeType(mimeType: string): string {
  const type = String(mimeType ?? "").toLowerCase();
  if (type.includes("mp4") || type.includes("m4a") || type.includes("aac")) return "ringtone.m4a";
  if (type.includes("wav") || type.includes("wave")) return "ringtone.wav";
  if (type.includes("ogg")) return "ringtone.ogg";
  return "ringtone.mp3";
}

/** Human label shown in the app for whatever the reminder will actually play. */
export function ringtoneLabelFor(input: {
  ringtoneId?: string | null;
  ringtoneAudioFileName?: string | null;
}): string {
  if (input.ringtoneAudioFileName) return input.ringtoneAudioFileName;
  return ringtoneById(input.ringtoneId).label;
}
