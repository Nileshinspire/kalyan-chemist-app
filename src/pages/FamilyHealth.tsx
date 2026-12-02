import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  Activity,
  ArrowUpRight,
  Bell,
  CalendarDays,
  ChevronRight,
  Clock,
  FileText,
  FlaskConical,
  HeartHandshake,
  HeartPulse,
  Loader2,
  Pill,
  ShieldCheck,
  Stethoscope,
  Upload,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/context/LanguageContext";
import { MemberAvatar } from "@/components/family/MemberPhoto";
import { FamilyPage } from "@/components/family/FamilyUI";
import { familyPaths, useFamilyNavigate } from "@/components/family/FamilyScreens";
import {
  formatFamilyDate,
  formatFamilyDateTime,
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
  count: number;
  href: string;
  icon: typeof Pill;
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

/** Small historical line used inside the latest-reading card. */
function MiniTrend({ readings }: { readings: HealthReading[] }) {
  const points = [...readings].sort((a, b) => a.recordedAt - b.recordedAt).slice(-12);
  if (points.length < 2) {
    return (
      <div className="flex h-9 items-center text-[10px] text-muted-foreground">
        Trend appears after two readings
      </div>
    );
  }
  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const coords = points.map((point, index) => ({
    x: 4 + (index / (points.length - 1)) * 92,
    y: 30 - ((point.value - min) / span) * 24,
  }));
  const path = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x},${c.y}`).join(" ");
  return (
    <svg
      viewBox="0 0 100 36"
      className="h-9 w-full"
      role="img"
      aria-label="Latest reading trend"
      preserveAspectRatio="none"
    >
      <path
        d={`${path} L${coords[coords.length - 1].x},36 L${coords[0].x},36 Z`}
        fill="var(--primary)"
        opacity="0.08"
      />
      <path d={path} fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" />
      <circle
        cx={coords[coords.length - 1].x}
        cy={coords[coords.length - 1].y}
        r="2.4"
        fill="var(--background)"
        stroke="var(--primary)"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function OverviewCard({
  label,
  icon: Icon,
  children,
  action,
}: {
  label: string;
  icon: typeof Pill;
  children: React.ReactNode;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex min-w-0 flex-col rounded-2xl border border-border/60 bg-card p-3 shadow-[0_1px_2px_oklch(0_0_0/0.04),0_8px_24px_-16px_oklch(0.42_0.09_170/0.18)]">
      <div className="flex items-center justify-between gap-1">
        <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          {label}
        </p>
        <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary/[0.08] text-primary">
          <Icon className="size-3.5" />
        </span>
      </div>
      <div className="mt-1.5 flex min-w-0 flex-1 flex-col">{children}</div>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="mt-auto inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-primary px-2 text-[10.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
        >
          {action.label}
          <ChevronRight className="size-3" />
        </button>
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
  const needsRef = useRef<HTMLDivElement | null>(null);
  const [markingDose, setMarkingDose] = useState(false);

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

  const upcomingAppointments = useMemo(() => {
    const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(
      today.getDate(),
    ).padStart(2, "0")}`;
    return (appointments ?? [])
      .filter(
        (appointment) =>
          (appointment.status === "pending" || appointment.status === "confirmed") &&
          appointment.appointmentDate >= key,
      )
      .sort((a, b) => a.appointmentDate.localeCompare(b.appointmentDate));
  }, [appointments, today]);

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
        count: pendingDoses.length,
        href: doseMember
          ? `${familyPaths.member(doseMember)}?tab=medicines`
          : "/account/pill-reminders",
        icon: Pill,
      });
    }
    if (refillDue > 0) {
      items.push({
        key: "refills",
        label: `${refillDue} refill reminder${refillDue === 1 ? "" : "s"} due`,
        count: refillDue,
        href: "/refill",
        icon: Clock,
      });
    }
    if (upcomingAppointments.length > 0) {
      items.push({
        key: "appointments",
        label: `${upcomingAppointments.length} upcoming appointment${
          upcomingAppointments.length === 1 ? "" : "s"
        }`,
        count: upcomingAppointments.length,
        href: "/account/my-appointments",
        icon: CalendarDays,
      });
    }
    if (upcomingLabs.length > 0) {
      items.push({
        key: "labs",
        label: `${upcomingLabs.length} lab test${upcomingLabs.length === 1 ? "" : "s"} scheduled`,
        count: upcomingLabs.length,
        href: "/account/my-lab-tests",
        icon: FlaskConical,
      });
    }
    return items;
  }, [pendingDoses, refillDue, upcomingAppointments.length, upcomingLabs.length]);

  const pendingTotal = pendingItems.reduce((sum, item) => sum + item.count, 0);

  const latestReading = readings[0] ?? null;
  const latestReadingType = latestReading
    ? types.find((type) => type.key === latestReading.typeKey)
    : null;
  const latestSeries = useMemo(() => {
    if (!latestReading) return [];
    return readings.filter(
      (reading) =>
        reading.memberId === latestReading.memberId &&
        reading.typeKey === latestReading.typeKey,
    );
  }, [latestReading, readings]);

  const nextLab = upcomingLabs[0] ?? null;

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
        <div className="flex flex-col items-center justify-center rounded-3xl border border-border/60 bg-card px-5 py-20 text-center shadow-xs">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/[0.08] text-primary ring-1 ring-inset ring-primary/10">
            <HeartHandshake className="size-6" />
          </span>
          <h1 className="mt-4 text-xl font-semibold tracking-tight">{t("familyHealth")}</h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            {t("familyHealthDisabled")}
          </p>
        </div>
      </FamilyPage>
    );
  }

  return (
    <FamilyPage>
      <div className="mx-auto w-full max-w-5xl">
        <section className="relative isolate overflow-hidden rounded-[28px] bg-gradient-to-br from-[#0b5c46] via-[#0a4c3a] to-[#073a2c] p-4 text-white shadow-[0_24px_60px_-32px_rgba(4,58,44,0.7)] sm:p-5">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <div className="absolute -right-16 -top-20 size-56 rounded-full bg-emerald-300/10 blur-3xl" />
            <div className="absolute -bottom-24 -left-10 size-52 rounded-full bg-emerald-200/10 blur-3xl" />
          </div>
          <div className="relative">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-emerald-100/70">
                  {greetingFor(today)}
                </p>
                <h1 className="mt-0.5 truncate text-[22px] font-semibold leading-tight tracking-tight text-white sm:text-2xl">
                  {familyTitle(memberList)}
                </h1>
              </div>
              <button
                type="button"
                onClick={() => needsRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })}
                className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-inset ring-white/20 transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                aria-label={
                  pendingTotal > 0
                    ? `${pendingTotal} things need you today`
                    : "Nothing needs you today"
                }
              >
                <Bell className="size-4" />
                {pendingTotal > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-amber-300 text-[9px] font-bold text-[#073a2c] ring-2 ring-[#0b5c46]">
                    {pendingTotal > 9 ? "9+" : pendingTotal}
                  </span>
                )}
              </button>
            </div>

            {members === undefined ? (
              <div className="flex h-[72px] items-center">
                <Loader2 className="size-5 animate-spin text-emerald-100/70" />
              </div>
            ) : (
              <div className="-mx-1 mt-3 flex items-start gap-3 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {memberList.map((member) => (
                  <button
                    key={member._id}
                    type="button"
                    onClick={() => navigate(familyPaths.member(member._id))}
                    className="group flex w-[60px] shrink-0 flex-col items-center gap-1 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    aria-label={`Open ${member.name}'s profile`}
                  >
                    <MemberAvatar
                      name={member.name}
                      photoUrl={member.photoUrl}
                      className="size-12 rounded-full bg-white/15 text-sm ring-2 ring-white/25 transition-transform group-hover:scale-[1.04] group-hover:ring-white/60 [&_span]:text-white"
                    />
                    <span className="w-full truncate text-center text-[10.5px] font-medium leading-tight text-white">
                      {firstName(member.name)}
                    </span>
                    <span className="w-full truncate text-center text-[9px] capitalize leading-tight text-emerald-100/70">
                      {t(member.relationship)}
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => navigate(familyPaths.members)}
                  className="group flex w-[60px] shrink-0 flex-col items-center gap-1 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                  aria-label="Manage family members"
                >
                  <span className="flex size-12 items-center justify-center rounded-full border border-dashed border-white/40 text-white/80 transition-colors group-hover:border-white/80 group-hover:text-white">
                    <Users className="size-4" />
                  </span>
                  <span className="w-full truncate text-center text-[10.5px] font-medium leading-tight text-white">
                    Manage
                  </span>
                  <span className="text-[9px] leading-tight text-emerald-100/70">
                    {memberList.length} member{memberList.length === 1 ? "" : "s"}
                  </span>
                </button>
              </div>
            )}

            <div
              ref={needsRef}
              className="mt-3 rounded-2xl border border-white/10 bg-white/[0.09] p-3 backdrop-blur-sm"
            >
              <div className="flex items-center gap-3">
                <span
                  className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-lg font-bold ${
                    pendingTotal > 0
                      ? "bg-amber-300/15 text-amber-200"
                      : "bg-emerald-300/15 text-emerald-200"
                  }`}
                >
                  {pendingTotal > 0 ? pendingTotal : "✓"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-semibold leading-tight text-white">
                    {pendingTotal > 0 ? "Things need you today" : "You're all caught up"}
                  </p>
                  <p className="mt-0.5 text-[10.5px] leading-snug text-emerald-100/75">
                    {pendingTotal > 0
                      ? pendingItems.map((item) => item.label).join(" · ")
                      : "No doses, refills, appointments or lab tests pending."}
                  </p>
                </div>
                {pendingItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => navigate(pendingItems[0].href)}
                    className="flex h-8 shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 text-[10.5px] font-semibold text-[#0a4c3a] transition-colors hover:bg-emerald-50"
                  >
                    Review
                    <ChevronRight className="size-3" />
                  </button>
                )}
              </div>

              {pendingItems.length > 0 && (
                <div className="mt-2.5 grid gap-1.5 border-t border-white/10 pt-2.5 sm:grid-cols-2">
                  {pendingItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => navigate(item.href)}
                        className="flex min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-left transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                      >
                        <Icon className="size-3.5 shrink-0 text-emerald-200" />
                        <span className="min-w-0 flex-1 truncate text-[10.5px] font-medium text-emerald-50">
                          {item.label}
                        </span>
                        <ChevronRight className="size-3 shrink-0 text-emerald-100/50" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>

        <div className="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <OverviewCard label="Next dose" icon={Pill}>
            {nextDose ? (
              <>
                <p className="text-xl font-semibold leading-tight tracking-tight text-foreground">
                  {timeLabel(nextDose.scheduledFor)}
                </p>
                <p className="mt-0.5 truncate text-[11px] font-medium text-foreground">
                  {nextDose.medicineName}
                </p>
                <p className="truncate text-[10px] capitalize text-muted-foreground">
                  {nextDose.memberName ?? "You"}
                  {nextDose.doctorSchedule ? ` · ${nextDose.doctorSchedule}` : ""}
                </p>
                <button
                  type="button"
                  disabled={nextDose.scheduledFor > now + 2 * 60 * 1000 || markingDose}
                  onClick={handleMarkTaken}
                  className="mt-2 inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-primary px-2 text-[10.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                >
                  {markingDose ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : nextDose.scheduledFor > now + 2 * 60 * 1000 ? (
                    `Due ${timeLabel(nextDose.scheduledFor)}`
                  ) : (
                    "Mark taken"
                  )}
                </button>
              </>
            ) : (
              <>
                <p className="mt-1 text-[11.5px] font-medium text-foreground">
                  No doses pending
                </p>
                <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
                  Today's schedule is complete.
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/account/pill-reminders")}
                  className="mt-auto inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-primary px-2 text-[10.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  View schedule
                  <ChevronRight className="size-3" />
                </button>
              </>
            )}
          </OverviewCard>

          <OverviewCard label="Refill" icon={Clock}>
            {nextRefill ? (
              <>
                <p className="truncate text-[11.5px] font-semibold leading-tight text-foreground">
                  {nextRefill.product?.name ?? "Regular medicine"}
                </p>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  {nextRefill.nextReminderAt <= now
                    ? "Refill due now"
                    : `Refill in ${Math.max(
                        1,
                        Math.ceil((nextRefill.nextReminderAt - now) / DAY),
                      )} day${
                        Math.ceil((nextRefill.nextReminderAt - now) / DAY) === 1 ? "" : "s"
                      }`}
                </p>
                <p className="mt-1 truncate text-[9.5px] text-muted-foreground">
                  {activeRefills.length} active refill reminder
                  {activeRefills.length === 1 ? "" : "s"}
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/refill")}
                  className="mt-auto inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-primary px-2 text-[10.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Reorder
                  <ChevronRight className="size-3" />
                </button>
              </>
            ) : (
              <>
                <p className="mt-1 text-[11.5px] font-medium text-foreground">
                  No refill reminders
                </p>
                <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
                  Set one up from a medicine you buy regularly.
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/refill")}
                  className="mt-auto inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-primary px-2 text-[10.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Set up refill
                  <ChevronRight className="size-3" />
                </button>
              </>
            )}
          </OverviewCard>

          <OverviewCard
            label="Latest health reading"
            icon={Activity}
            action={
              latestReading
                ? {
                    label: "View analytics",
                    onClick: () => navigate(familyPaths.analytics(latestReading.memberId)),
                  }
                : undefined
            }
          >
            {latestReading ? (
              <>
                <p className="truncate text-[10px] font-medium capitalize text-muted-foreground">
                  {typeLabel(types, latestReading.typeKey)} · {latestReading.memberName}
                </p>
                <p className="mt-0.5 break-words text-xl font-semibold leading-tight tracking-tight text-foreground">
                  {readingDisplay(latestReading)}
                </p>
                <p className="text-[9.5px] text-muted-foreground">
                  {formatFamilyDate(latestReading.recordedAt)}
                </p>
                <div className="mt-1">
                  <MiniTrend readings={latestSeries} />
                </div>
              </>
            ) : (
              <>
                <p className="mt-1 text-[11.5px] font-medium text-foreground">
                  No readings yet
                </p>
                <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
                  Open a member profile to record the first measurement.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      memberList[0]
                        ? `${familyPaths.member(memberList[0]._id)}?tab=readings`
                        : familyPaths.members,
                    )
                  }
                  className="mt-auto inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-primary px-2 text-[10.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Open tracker
                  <ChevronRight className="size-3" />
                </button>
              </>
            )}
          </OverviewCard>

          <OverviewCard label="Lab test" icon={FlaskConical}>
            {nextLab ? (
              <>
                <p className="truncate text-[11.5px] font-semibold leading-tight text-foreground">
                  {nextLab.testName}
                </p>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  {nextLab.collectionDate} · {nextLab.timeSlot}
                </p>
                <p className="mt-1 truncate text-[9.5px] capitalize text-muted-foreground">
                  {String(nextLab.bookingStatus).replace(/_/g, " ")}
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/account/my-lab-tests")}
                  className="mt-auto inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-primary px-2 text-[10.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  View test
                  <ChevronRight className="size-3" />
                </button>
              </>
            ) : (
              <>
                <p className="mt-1 text-[11.5px] font-medium text-foreground">
                  No lab test scheduled
                </p>
                <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
                  Book a test and it will appear here.
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/lab-tests")}
                  className="mt-auto inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-primary px-2 text-[10.5px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Book a test
                  <ChevronRight className="size-3" />
                </button>
              </>
            )}
          </OverviewCard>
        </div>

        <section className="mt-4">
          <div className="mb-2 flex items-end justify-between gap-2 px-0.5">
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
                Quick Care
              </h2>
              <p className="text-[10.5px] text-muted-foreground">
                Everything for your family in one place.
              </p>
            </div>
            <HeartPulse className="size-4 text-primary/60" aria-hidden="true" />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              {
                label: "Upload prescription",
                icon: Upload,
                href: "/upload-prescription",
              },
              { label: "Lab tests", icon: FlaskConical, href: "/lab-tests" },
              { label: "Doctor", icon: Stethoscope, href: "/doctor-appointment" },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => navigate(item.href)}
                  className="group flex min-w-0 flex-col items-center gap-1.5 rounded-2xl border border-border/60 bg-card px-2 py-3 text-center shadow-xs transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <span className="flex size-9 items-center justify-center rounded-xl bg-primary/[0.08] text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                    <Icon className="size-4" />
                  </span>
                  <span className="text-[10.5px] font-semibold leading-tight text-foreground">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <div className="mt-4 flex items-start gap-2 px-1">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary/70" />
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Private to your account. Every family profile, reading, report and prescription
            follows your existing account permissions and is never shown to other customers.
          </p>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/50 bg-card/60 px-3 py-2.5">
          <button
            type="button"
            onClick={() => navigate(familyPaths.healthRecords)}
            className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-primary hover:underline"
          >
            <Activity className="size-3.5" />
            {t("healthRecords")}
          </button>
          <button
            type="button"
            onClick={() => navigate(familyPaths.reports)}
            className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-primary hover:underline"
          >
            <FileText className="size-3.5" />
            {t("reports")}
          </button>
          <button
            type="button"
            onClick={() => navigate("/account/my-appointments")}
            className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-primary hover:underline"
          >
            <CalendarDays className="size-3.5" />
            {t("myAppointments")}
            <ArrowUpRight className="size-3" />
          </button>
        </div>
      </div>
    </FamilyPage>
  );
}
