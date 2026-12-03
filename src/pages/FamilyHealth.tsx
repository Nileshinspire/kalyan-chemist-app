import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  Activity,
  ArrowUpRight,
  Bell,
  ChevronRight,
  FileText,
  FlaskConical,
  HeartHandshake,
  Loader2,
  Lock,
  Pill,
  Stethoscope,
  Upload,
  Users,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLanguage } from "@/context/LanguageContext";
import { MemberAvatar } from "@/components/family/MemberPhoto";
import { FamilyPage } from "@/components/family/FamilyUI";
import { familyPaths, useFamilyNavigate } from "@/components/family/FamilyScreens";
import {
  formatFamilyDate,
  readingDisplay,
} from "@/components/family/format";
import type {
  FamilyMember,
  HealthReading,
  MeasurementType,
} from "@/components/family/types";

type FamilyReading = HealthReading & {
  memberId: string;
  memberName: string;
};

type DoseSlot = {
  reminderId: string;
  medicineName: string;
  memberId?: string;
  memberName?: string | null;
  scheduledFor: number;
  time: string;
  isPast: boolean;
  doctorSchedule?: string;
};

type FamilyReminder = {
  _id: string;
  medicineName: string;
  memberId?: string;
  memberName?: string | null;
  isActive: boolean;
  times?: string[];
  doctorSchedule?: string;
  todayDoses?: { scheduledFor: number; time: string; isPast: boolean }[];
};

type DoseEvent = {
  reminderId: string;
  scheduledFor: number;
  status: "taken" | "skipped";
};

type PendingItem = {
  key: string;
  label: string;
  short: string;
  count: number;
  href: string;
};

const DAY = 24 * 60 * 60 * 1000;

function timeLabel(ms: number) {
  return new Date(ms).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function greetingFor(now: Date) {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

function familyTitle(members: FamilyMember[]) {
  const self = members.find((member) => member.relationship === "self");
  if (!self) return "Your Family";
  return `${firstName(self.name)}'s Family`;
}

function typeLabel(types: MeasurementType[], key: string) {
  return types.find((type) => type.key === key)?.label ?? key.replace(/_/g, " ");
}


function smoothTrendPath(coords: { x: number; y: number }[]) {
  if (coords.length < 2) return "";
  let path = `M${coords[0].x},${coords[0].y}`;
  for (let index = 0; index < coords.length - 1; index += 1) {
    const before = coords[index - 1] ?? coords[index];
    const start = coords[index];
    const end = coords[index + 1];
    const after = coords[index + 2] ?? end;
    const cp1x = start.x + (end.x - before.x) / 6;
    const cp1y = start.y + (end.y - before.y) / 6;
    const cp2x = end.x - (after.x - start.x) / 6;
    const cp2y = end.y - (after.y - start.y) / 6;
    path += ` C${cp1x},${cp1y} ${cp2x},${cp2y} ${end.x},${end.y}`;
  }
  return path;
}

/** The light historical line shown under the latest-reading value. */
function MiniTrend({ readings }: { readings: HealthReading[] }) {
  const points = [...readings].sort((a, b) => a.recordedAt - b.recordedAt).slice(-12);
  if (points.length < 2) {
    return (
      <div className="flex h-10 items-center text-[9px] text-muted-foreground">
        Trend appears after two readings
      </div>
    );
  }
  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const coords = points.map((point, index) => ({
    x: 3 + (index / (points.length - 1)) * 94,
    y: 30 - ((point.value - min) / span) * 22,
  }));
  const path = smoothTrendPath(coords);
  return (
    <svg
      viewBox="0 0 100 36"
      className="h-10 w-full"
      role="img"
      aria-label="Latest reading trend"
      preserveAspectRatio="none"
    >
      <path d={path} fill="none" stroke="var(--primary)" strokeWidth="1.8" strokeLinecap="round" />
      <circle
        cx={coords[coords.length - 1].x}
        cy={coords[coords.length - 1].y}
        r="2.2"
        fill="var(--background)"
        stroke="var(--primary)"
        strokeWidth="1.6"
      />
    </svg>
  );
}

/**
 * Small white card used four times under the family header. When `onClick`
 * is set the whole card opens that destination through a full-card overlay
 * button, so its own action button (Mark taken, Reorder…) stays a separate,
 * working control instead of a nested button.
 */
function Tile({
  label,
  children,
  onClick,
  openLabel,
}: {
  label: string;
  children: React.ReactNode;
  onClick?: () => void;
  openLabel?: string;
}) {
  return (
    <div
      className={`relative flex min-w-0 flex-col rounded-2xl border border-border/70 bg-card p-3 text-left shadow-[0_1px_2px_oklch(0_0_0/0.03)] ${
        onClick
          ? "transition-colors hover:border-primary/30 focus-within:border-primary/30"
          : ""
      }`}
    >
      <p className="truncate text-[10px] font-medium text-muted-foreground">{label}</p>
      {children}
      {onClick && (
        <button
          type="button"
          onClick={onClick}
          aria-label={openLabel ?? `Open ${label}`}
          className="absolute inset-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
        />
      )}
    </div>
  );
}

export default function FamilyHealth() {
  const navigate = useFamilyNavigate();
  const { t } = useLanguage();
  const availability = useQuery(api.familyHealth.getAvailability);
  const members = useQuery(api.familyHealth.list);
  const familyReadings = useQuery(api.familyHealth.listFamilyReadings);
  const config = useQuery(api.healthTracker.getConfig);
  const reminders = useQuery(api.pillReminders.list);
  const doseHistory = useQuery(api.pillReminders.history);
  const appointments = useQuery(api.appointments.myAppointments);
  const labBookings = useQuery(api.labTests.myBookings);
  const refillReminders = useQuery(api.refills.listReminders);
  const ensureSelf = useMutation(api.familyHealth.ensureSelf);
  const recordDose = useMutation(api.pillReminders.recordDose);

  const ensured = useRef(false);
  const [markingDose, setMarkingDose] = useState(false);
  const [needsOpen, setNeedsOpen] = useState(false);

  useEffect(() => {
    if (ensured.current || members === undefined) return;
    ensured.current = true;
    if (!members.some((member) => member.relationship === "self")) {
      ensureSelf({}).catch(() => {
        // The profile can be created on a later visit; the page stays usable.
      });
    }
  }, [members, ensureSelf]);

  const memberList = useMemo(() => (members ?? []) as FamilyMember[], [members]);
  const types = (config?.measurementTypes ?? []) as MeasurementType[];
  const readings = (familyReadings ?? []) as FamilyReading[];
  const remindersList = (reminders ?? []) as unknown as FamilyReminder[];
  const history = (doseHistory ?? []) as unknown as DoseEvent[];
  const now = Date.now();
  const today = new Date();

  const takenSlots = useMemo(() => {
    const set = new Set<string>();
    history.forEach((event) => {
      if (event.status === "taken" || event.status === "skipped") {
        set.add(`${event.reminderId}:${event.scheduledFor}`);
      }
    });
    return set;
  }, [history]);

  const activeReminders = useMemo(
    () => remindersList.filter((reminder) => reminder.isActive),
    [remindersList],
  );

  const doseSlots = useMemo<DoseSlot[]>(
    () =>
      activeReminders
        .flatMap((reminder) =>
          (reminder.todayDoses ?? []).map((slot) => ({
            reminderId: reminder._id,
            medicineName: reminder.medicineName,
            memberId: reminder.memberId,
            memberName: reminder.memberName ?? null,
            scheduledFor: slot.scheduledFor,
            time: slot.time,
            isPast: slot.isPast,
            doctorSchedule: reminder.doctorSchedule,
          })),
        )
        .sort((a, b) => a.scheduledFor - b.scheduledFor),
    [activeReminders],
  );

  const pendingDoses = useMemo(
    () =>
      doseSlots.filter(
        (slot) => !takenSlots.has(`${slot.reminderId}:${slot.scheduledFor}`),
      ),
    [doseSlots, takenSlots],
  );
  const nextDose = pendingDoses[0] ?? null;

  const upcomingLabs = useMemo(
    () =>
      (labBookings ?? []).filter(
        (booking) =>
          booking.bookingStatus !== "cancelled" &&
          booking.bookingStatus !== "completed" &&
          booking.collectionDate >=
            `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(
              today.getDate(),
            ).padStart(2, "0")}`,
      ),
    [labBookings, today],
  );

  const activeRefills = useMemo(
    () =>
      (refillReminders ?? [])
        .filter((reminder) => reminder.isActive)
        .sort((a, b) => a.nextReminderAt - b.nextReminderAt),
    [refillReminders],
  );
  const nextRefill = activeRefills[0] ?? null;
  const refillDue = activeRefills.filter(
    (reminder) => reminder.nextReminderAt <= now + 7 * DAY,
  ).length;

  const pendingItems = useMemo<PendingItem[]>(() => {
    const items: PendingItem[] = [];
    if (pendingDoses.length > 0) {
      const doseMember = pendingDoses[0].memberId;
      items.push({
        key: "doses",
        label: `${pendingDoses.length} dose${pendingDoses.length === 1 ? "" : "s"} due today`,
        short: `${pendingDoses.length} dose${pendingDoses.length === 1 ? "" : "s"}`,
        count: pendingDoses.length,
        href: doseMember
          ? `${familyPaths.member(doseMember)}?tab=medicines`
          : "/account/pill-reminders",
      });
    }
    if (refillDue > 0) {
      items.push({
        key: "refills",
        label: `${refillDue} refill${refillDue === 1 ? "" : "s"} due`,
        short: `${refillDue} refill${refillDue === 1 ? "" : "s"}`,
        count: refillDue,
        href: "/refill",
      });
    }
    if (upcomingLabs.length > 0) {
      items.push({
        key: "labs",
        label: `${upcomingLabs.length} lab test${upcomingLabs.length === 1 ? "" : "s"} scheduled`,
        short: `${upcomingLabs.length} lab test${upcomingLabs.length === 1 ? "" : "s"}`,
        count: upcomingLabs.length,
        href: "/account/my-lab-tests",
      });
    }
    return items;
  }, [pendingDoses, refillDue, upcomingLabs.length]);

  const pendingTotal = pendingItems.reduce((sum, item) => sum + item.count, 0);
  const pendingSummary = pendingItems.map((item) => item.short).join(", ");

  const latestReading = readings[0] ?? null;
  const latestSeries = useMemo(() => {
    if (!latestReading) return [];
    return readings.filter(
      (reading) =>
        reading.memberId === latestReading.memberId &&
        reading.typeKey === latestReading.typeKey,
    );
  }, [latestReading, readings]);

  const nextLab = upcomingLabs[0] ?? null;

  const refillDaysLeft = nextRefill
    ? Math.max(0, Math.ceil((nextRefill.nextReminderAt - now) / DAY))
    : 0;

  async function handleMarkTaken() {
    if (!nextDose) return;
    setMarkingDose(true);
    try {
      await recordDose({
        reminderId: nextDose.reminderId as never,
        scheduledFor: nextDose.scheduledFor,
        status: "taken",
      });
    } catch {
      // The button reverts and the schedule stays unchanged.
    } finally {
      setMarkingDose(false);
    }
  }

  if (availability && !availability.familyHealthEnabled) {
    return (
      <FamilyPage>
        <div className="mx-auto flex w-full max-w-2xl flex-col items-center justify-center rounded-2xl border border-border/70 bg-card px-5 py-20 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-primary/[0.08] text-primary">
            <HeartHandshake className="size-6" />
          </span>
          <h1 className="mt-4 text-lg font-semibold tracking-tight">{t("familyHealth")}</h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            {t("familyHealthDisabled")}
          </p>
        </div>
      </FamilyPage>
    );
  }

  return (
    <FamilyPage>
      <div className="mx-auto w-full max-w-2xl">
        {/* Family card */}
        <section className="relative isolate overflow-hidden rounded-[24px] bg-[#0b4d3c] p-3.5 text-white shadow-[0_18px_40px_-28px_rgba(6,56,43,0.85)] sm:p-4">
          <div className="relative">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-medium text-emerald-100/70">
                  {greetingFor(today)}
                </p>
                <h1 className="mt-0.5 truncate text-[17px] font-semibold leading-tight tracking-tight text-white">
                  {familyTitle(memberList)}
                </h1>
              </div>
              <button
                type="button"
                onClick={() => setNeedsOpen(true)}
                className="relative flex size-8 shrink-0 items-center justify-center rounded-full bg-black/20 text-white transition-colors hover:bg-black/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                aria-label={
                  pendingTotal > 0
                    ? `${pendingTotal} things need you today`
                    : "Nothing needs you today"
                }
              >
                <Bell className="size-3.5" />
                {pendingTotal > 0 && (
                  <span className="absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full bg-[#f5c451] px-1 text-[8.5px] font-bold leading-4 text-[#0b4d3c]">
                    {pendingTotal > 9 ? "9+" : pendingTotal}
                  </span>
                )}
              </button>
            </div>

            {members === undefined ? (
              <div className="flex h-[70px] items-center">
                <Loader2 className="size-5 animate-spin text-emerald-100/70" />
              </div>
            ) : (
              <div className="-mx-1 mt-3 flex items-start gap-2.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {memberList.map((member) => (
                  <button
                    key={member._id}
                    type="button"
                    onClick={() => navigate(familyPaths.member(member._id))}
                    className="group flex w-14 shrink-0 flex-col items-center gap-1 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    aria-label={`Open ${member.name}'s profile`}
                  >
                    <MemberAvatar
                      name={member.name}
                      photoUrl={member.photoUrl}
                      className="size-11 rounded-full bg-emerald-700/60 text-[12px] font-semibold text-white ring-1 ring-white/25 transition-transform group-hover:scale-[1.03] [&_span]:text-white"
                    />
                    <span className="w-full truncate text-center text-[10px] font-medium leading-tight text-white">
                      {firstName(member.name)}
                    </span>
                    <span className="w-full truncate text-center text-[8.5px] capitalize leading-tight text-emerald-100/60">
                      {t(member.relationship)}
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => navigate(familyPaths.members)}
                  className="group flex w-14 shrink-0 flex-col items-center gap-1 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                  aria-label="Manage family members"
                >
                  <span className="flex size-11 items-center justify-center rounded-full border border-dashed border-white/35 text-white/70 transition-colors group-hover:border-white/70 group-hover:text-white">
                    <Users className="size-4" />
                  </span>
                  <span className="w-full truncate text-center text-[10px] font-medium leading-tight text-white">
                    Manage
                  </span>
                  <span className="text-[8.5px] leading-tight text-emerald-100/60">
                    {memberList.length} member{memberList.length === 1 ? "" : "s"}
                  </span>
                </button>
              </div>
            )}

            <div className="mt-2.5 flex items-center gap-2.5 rounded-2xl bg-[#0f5a46] p-2.5 ring-1 ring-inset ring-white/10">
              <span className="min-w-6 text-center text-[22px] font-medium leading-none text-emerald-200">
                {pendingTotal > 0 ? pendingTotal : "✓"}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11.5px] font-semibold leading-tight text-white">
                  {pendingTotal > 0 ? "Things need you today" : "You're all caught up"}
                </p>
                <p className="mt-0.5 truncate text-[9.5px] leading-snug text-emerald-100/70">
                  {pendingTotal > 0
                    ? pendingSummary
                    : "No doses, refills or lab tests pending"}
                </p>
              </div>
              {pendingItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => navigate(pendingItems[0].href)}
                  className="h-7 shrink-0 rounded-lg bg-white px-2.5 text-[9.5px] font-semibold text-[#0b4d3c] transition-colors hover:bg-emerald-50"
                >
                  Review
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Four compact cards */}
        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <Tile
            label={`Next dose${nextDose?.memberName ? ` · ${firstName(nextDose.memberName)}` : ""}`}
            onClick={() =>
              navigate(
                nextDose?.memberId
                  ? `${familyPaths.member(nextDose.memberId)}?tab=medicines`
                  : "/account/pill-reminders",
              )
            }
            openLabel="Open today's dose schedule"
          >
            {nextDose ? (
              <>
                <p className="mt-1 text-[21px] font-semibold leading-none tracking-tight text-foreground">
                  {timeLabel(nextDose.scheduledFor)}
                </p>
                <span className="mt-1.5 inline-flex w-fit max-w-full truncate rounded-md bg-primary/[0.07] px-1.5 py-0.5 text-[9.5px] font-medium text-primary">
                  {nextDose.medicineName}
                </span>
                <button
                  type="button"
                  disabled={markingDose}
                  onClick={handleMarkTaken}
                  title={`Scheduled for ${timeLabel(nextDose.scheduledFor)}`}
                  className="relative z-10 mt-auto inline-flex h-7 w-fit items-center justify-center rounded-lg bg-primary px-2.5 pt-0 text-[9.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                >
                  {markingDose ? <Loader2 className="size-3 animate-spin" /> : "Mark taken"}
                </button>
              </>
            ) : (
              <>
                <p className="mt-1 text-[15px] font-semibold leading-tight text-foreground">
                  No doses due
                </p>
                <p className="mt-0.5 text-[9px] leading-snug text-muted-foreground">
                  Today&apos;s schedule is complete.
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/account/pill-reminders")}
                  className="relative z-10 mt-auto inline-flex h-7 w-fit items-center rounded-lg bg-primary px-2.5 text-[9.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  View schedule
                </button>
              </>
            )}
          </Tile>

          <Tile label="Refill" onClick={() => navigate("/refill")} openLabel="Open the refill centre">
            {nextRefill ? (
              <>
                <p className="mt-1 text-[21px] font-semibold leading-none tracking-tight text-foreground">
                  {refillDaysLeft === 0 ? "Due" : `${refillDaysLeft} day${refillDaysLeft === 1 ? "" : "s"}`}
                  {refillDaysLeft > 0 && (
                    <span className="ml-1 text-[11px] font-normal text-muted-foreground">left</span>
                  )}
                </p>
                <span className="mt-1.5 inline-flex w-fit max-w-full truncate rounded-md bg-amber-500/[0.12] px-1.5 py-0.5 text-[9.5px] font-medium text-amber-700">
                  {nextRefill.product?.name ?? "Regular medicine"}
                </span>
                <button
                  type="button"
                  onClick={() => navigate("/refill")}
                  className="relative z-10 mt-auto inline-flex h-7 w-fit items-center rounded-lg bg-primary px-2.5 text-[9.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Reorder
                </button>
              </>
            ) : (
              <>
                <p className="mt-1 text-[15px] font-semibold leading-tight text-foreground">
                  No refills
                </p>
                <p className="mt-0.5 text-[9px] leading-snug text-muted-foreground">
                  Set one up from a regular medicine.
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/refill")}
                  className="relative z-10 mt-auto inline-flex h-7 w-fit items-center rounded-lg bg-primary px-2.5 text-[9.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Reorder
                </button>
              </>
            )}
          </Tile>

          <Tile
            label={
              latestReading
                ? `${typeLabel(types, latestReading.typeKey)}${
                    latestReading.memberName ? ` · ${firstName(latestReading.memberName)}` : ""
                  }`
                : "Latest reading"
            }
            onClick={
              latestReading
                ? () => navigate(familyPaths.analytics(latestReading.memberId))
                : () => navigate(familyPaths.members)
            }
            openLabel={latestReading ? "Open health analytics" : "Open family members"}
          >
            {latestReading ? (
              <>
                <p className="mt-1 break-words text-[21px] font-semibold leading-none tracking-tight text-foreground">
                  {readingDisplay(latestReading)}
                </p>
                <p className="mt-1 text-[9px] text-muted-foreground">
                  {formatFamilyDate(latestReading.recordedAt)}
                </p>
                <div className="mt-auto">
                  <MiniTrend readings={latestSeries} />
                </div>
              </>
            ) : (
              <>
                <p className="mt-1 text-[15px] font-semibold leading-tight text-foreground">
                  No readings yet
                </p>
                <p className="mt-0.5 text-[9px] leading-snug text-muted-foreground">
                  Open a member to record one.
                </p>
              </>
            )}
          </Tile>

          <Tile
            label={nextLab ? "Lab test due" : "Lab test"}
            onClick={() => navigate(nextLab ? "/account/my-lab-tests" : "/lab-tests")}
            openLabel={nextLab ? "Open my lab test bookings" : "Browse lab tests"}
          >
            {nextLab ? (
              <>
                <p className="mt-1 truncate text-[15px] font-semibold leading-tight text-foreground">
                  {nextLab.testName}
                </p>
                <span className="mt-1.5 inline-flex w-fit max-w-full truncate rounded-md bg-sky-500/[0.1] px-1.5 py-0.5 text-[9.5px] font-medium text-sky-700">
                  {new Date(nextLab.collectionDate).toLocaleDateString("en-IN", {
                    day: "numeric",
                    month: "short",
                  })}
                  {nextLab.timeSlot ? ` · ${nextLab.timeSlot}` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => navigate("/account/my-lab-tests")}
                  className="relative z-10 mt-auto inline-flex h-7 w-fit items-center rounded-lg bg-primary px-2.5 text-[9.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  View booking
                </button>
              </>
            ) : (
              <>
                <p className="mt-1 text-[15px] font-semibold leading-tight text-foreground">
                  No test booked
                </p>
                <p className="mt-0.5 text-[9px] leading-snug text-muted-foreground">
                  Home collection available.
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/lab-tests")}
                  className="relative z-10 mt-auto inline-flex h-7 w-fit items-center rounded-lg bg-primary px-2.5 text-[9.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Book at home
                </button>
              </>
            )}
          </Tile>
        </div>

        {/* Quick care */}
        <section className="mt-4">
          <div className="mb-2 flex items-end justify-between gap-2 px-0.5">
            <h2 className="text-[13px] font-semibold tracking-tight text-foreground">
              Quick care
            </h2>
            <p className="text-[9.5px] text-muted-foreground">Everything in one place</p>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { label: "Upload prescription", icon: Upload, href: "/upload-prescription" },
              { label: "Lab tests", icon: FlaskConical, href: "/lab-tests" },
              { label: "Doctor", icon: Stethoscope, href: "/doctor-appointment" },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => navigate(item.href)}
                  className="group flex min-w-0 flex-col items-center gap-2 rounded-xl border border-border/70 bg-card px-1.5 py-3.5 text-center transition-colors hover:border-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                >
                  <Icon className="size-[18px] text-primary/80 transition-colors group-hover:text-primary" />
                  <span className="text-[9.5px] font-medium leading-tight text-foreground">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <p className="mt-4 flex items-center justify-center gap-1.5 text-[9px] text-muted-foreground">
          <Lock className="size-3" />
          Private to your account. Never visible to admin.
        </p>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[9.5px] font-medium text-primary">
          <button type="button" onClick={() => navigate(familyPaths.healthRecords)} className="inline-flex items-center gap-1 hover:underline">
            <Activity className="size-3" />
            Health records
          </button>
          <button type="button" onClick={() => navigate(familyPaths.reports)} className="inline-flex items-center gap-1 hover:underline">
            <FileText className="size-3" />
            Reports
          </button>
          <button type="button" onClick={() => navigate("/account/my-appointments")} className="inline-flex items-center gap-1 hover:underline">
            Appointments
            <ArrowUpRight className="size-2.5" />
          </button>
        </div>

        <Dialog open={needsOpen} onOpenChange={setNeedsOpen}>
          <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Needs you today</DialogTitle>
              <DialogDescription>
                {pendingTotal > 0
                  ? `${pendingTotal} things are waiting across your family health today.`
                  : "Nothing is waiting for you today."}
              </DialogDescription>
            </DialogHeader>
            {pendingItems.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border/70 px-3 py-6 text-center text-[11.5px] text-muted-foreground">
                No doses, refills or lab tests are pending today.
              </p>
            ) : (
              <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60">
                {pendingItems.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setNeedsOpen(false);
                      navigate(item.href);
                    }}
                    className="flex w-full min-w-0 items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-primary/[0.035] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/30"
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/[0.07] text-primary">
                      <Bell className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-semibold text-foreground">
                        {item.label}
                      </span>
                      <span className="block text-[9.5px] text-muted-foreground">
                        Open to review
                      </span>
                    </span>
                    <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                  </button>
                ))}
              </div>
            )}
            <DialogFooter>
              <button
                type="button"
                onClick={() => setNeedsOpen(false)}
                className="h-9 w-full rounded-lg border border-border/70 px-3 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted sm:w-auto"
              >
                Close
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </FamilyPage>
  );
}
