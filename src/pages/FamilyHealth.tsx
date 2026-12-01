import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  Activity,
  CalendarDays,
  ChevronRight,
  FileText,
  HeartHandshake,
  Loader2,
  Pill,
  Plus,
  ShieldCheck,
  TrendingUp,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/context/LanguageContext";
import { MemberAvatar, MemberPhotoDialog } from "@/components/family/MemberPhoto";
import {
  AddMemberButton,
  FamilyChip,
  FamilyEmptyState,
  FamilyHero,
  FamilyPage,
  FamilyPrivacyNote,
  FamilyStatTile,
  MemberCard,
} from "@/components/family/FamilyUI";
import { MemberDeleteDialog, MemberFormDialog } from "@/components/family/FamilyDialogs";
import { familyPaths, useFamilyNavigate } from "@/components/family/FamilyScreens";
import { compareLatest } from "@/components/family/analytics";
import { formatFamilyDate, formatFamilyDateTime, readingDisplay } from "@/components/family/format";
import type { FamilyMember, HealthReading } from "@/components/family/types";

export default function FamilyHealth() {
  const navigate = useFamilyNavigate();
  const { t } = useLanguage();
  const availability = useQuery(api.familyHealth.getAvailability);
  const members = useQuery(api.familyHealth.list);
  const summary = useQuery(api.familyHealth.summary);
  const ensureSelf = useMutation(api.familyHealth.ensureSelf);
  const appointments = useQuery(api.appointments.myAppointments);
  const reminders = useQuery(api.pillReminders.list);

  const ensured = useRef(false);
  const [formOpen, setFormOpen] = useState(false);
  const [formMember, setFormMember] = useState<FamilyMember | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FamilyMember | null>(null);
  const [photoMember, setPhotoMember] = useState<FamilyMember | null>(null);

  useEffect(() => {
    if (ensured.current || members === undefined) return;
    ensured.current = true;
    if (!members.some((m) => m.relationship === "self")) {
      ensureSelf({}).catch(() => {
        // A profile will be created next visit; the page stays usable.
      });
    }
  }, [members, ensureSelf]);

  const memberList = useMemo(() => (members ?? []) as FamilyMember[], [members]);
  const hasSelf = memberList.some((m) => m.relationship === "self");

  const upcomingAppointments = useMemo(() => {
    const today = new Date();
    const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(
      today.getDate(),
    ).padStart(2, "0")}`;
    const list = appointments ?? [];
    return list.filter(
      (appointment) =>
        (appointment.status === "pending" || appointment.status === "confirmed") &&
        appointment.appointmentDate >= key,
    ).length;
  }, [appointments]);

  const activeReminders = useMemo(() => {
    const list = reminders ?? [];
    const familyIds = new Set(memberList.map((member) => member._id));
    return list.filter(
      (reminder) => reminder.isActive && reminder.memberId !== undefined && familyIds.has(reminder.memberId),
    ).length;
  }, [reminders, memberList]);

  const selfMember = memberList.find((member) => member.relationship === "self");
  const selfMemberId = selfMember?._id;
  const memberReadings = useQuery(
    api.healthTracker.list,
    selfMemberId ? { memberId: selfMemberId } : "skip",
  );
  const selfReadings = useMemo(() => (memberReadings ?? []) as HealthReading[], [memberReadings]);
  const latest = useMemo(
    () => [...selfReadings].sort((a, b) => b.recordedAt - a.recordedAt)[0] ?? null,
    [selfReadings],
  );
  const comparison = useMemo(
    () => (latest ? compareLatest(selfReadings) : null),
    [selfReadings, latest],
  );
  const previous = comparison?.previous ?? null;
  const recentReadings = useMemo(
    () => [...selfReadings].sort((a, b) => b.recordedAt - a.recordedAt).slice(0, 3),
    [selfReadings],
  );

  function openCreate() {
    setFormMember(null);
    setFormOpen(true);
  }

  function openEdit(member: FamilyMember) {
    setFormMember(member);
    setFormOpen(true);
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
      <FamilyHero
        eyebrow={t("familyHealth")}
        title="Your Family's Health, All in One Place"
        subtitle={t("familyHealthSubtitle")}
        icon={HeartHandshake}
        art
        chips={
          <>
            {memberList.length > 0 && (
              <div className="flex items-center gap-2 rounded-full bg-background/70 py-1 pl-1 pr-2.5 ring-1 ring-inset ring-border/60">
                <div className="flex -space-x-2">
                  {memberList.slice(0, 4).map((member) => (
                    <MemberAvatar
                      key={member._id}
                      name={member.name}
                      photoUrl={member.photoUrl}
                      className="size-6 rounded-full text-[9px] ring-2 ring-background"
                    />
                  ))}
                </div>
                <span className="text-[10.5px] font-medium text-muted-foreground">
                  {summary?.members ?? memberList.length} {t("familyMembers")}
                </span>
              </div>
            )}
            <FamilyChip icon={ShieldCheck}>{t("privacySecurity")}</FamilyChip>
          </>
        }
        actions={
          <>
            <Button
              size="sm"
              className="h-11 w-full gap-2 rounded-xl gradient-primary px-5 text-sm font-semibold text-white shadow-glow hover:brightness-105 sm:w-auto"
              onClick={() => navigate(familyPaths.members)}
            >
              <HeartHandshake className="size-4" />
              Manage Family Health
            </Button>
            <AddMemberButton onClick={openCreate} className="w-full sm:w-auto" />
          </>
        }
      />

      <section className="mt-5 rounded-3xl border border-border/60 bg-card p-3.5 shadow-[0_1px_2px_oklch(0_0_0/0.04),0_8px_24px_-12px_oklch(0.42_0.09_170/0.08)] sm:p-4">
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <FamilyStatTile
            icon={Users}
            label={t("familyMembers")}
            value={summary?.members ?? memberList.length}
            hint="Profiles and private records"
            onClick={() => navigate(familyPaths.members)}
          />
          <FamilyStatTile
            icon={Activity}
            label={t("healthRecords")}
            value={summary?.readings ?? 0}
            hint="Saved readings across the family"
            onClick={() => navigate(familyPaths.healthRecords)}
          />
          <FamilyStatTile
            icon={CalendarDays}
            label={t("myAppointments")}
            value={upcomingAppointments}
            hint="Upcoming appointments"
            onClick={() => navigate("/account/my-appointments")}
          />
          <FamilyStatTile
            icon={Pill}
            label={t("pillReminders")}
            value={activeReminders}
            hint="Across family members"
            onClick={() => navigate("/account/pill-reminders")}
          />
        </div>
      </section>

      <section className="mt-5 rounded-3xl border border-border/60 bg-card p-3.5 shadow-[0_1px_2px_oklch(0_0_0/0.04),0_8px_24px_-12px_oklch(0.42_0.09_170/0.08)] sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
              Health at a Glance
            </h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
              Latest saved measurements and how they compare with the previous reading.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="h-10 gap-2 rounded-xl border-border/60 bg-background/70 text-xs font-semibold sm:w-auto"
            onClick={() => navigate(familyPaths.analytics(String(selfMemberId ?? "")))}
          >
            Health Analytics
            <ChevronRight className="size-3.5" />
          </Button>
        </div>

        {selfReadings.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-xs text-muted-foreground">
            No readings yet. Add a measurement and your latest values with comparisons will
            appear here.
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-2.5 lg:grid-cols-2">
            <div className="rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/[0.09] via-primary/[0.04] to-transparent p-4 shadow-[0_1px_2px_oklch(0_0_0/0.04)]">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-primary/80">
                Latest measurement
              </p>
              <p className="mt-1.5 break-words text-2xl font-bold tabular-nums tracking-tight text-foreground">
                {latest ? readingDisplay(latest) : "\u2014"}
              </p>
              {latest && (
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  {formatFamilyDateTime(latest.recordedAt)}
                </p>
              )}
              {comparison?.primary && (
                <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                  <span className="rounded-lg bg-muted px-2 py-1 text-foreground tabular-nums">
                    {comparison.primary.value > 0 ? "+" : ""}
                    {comparison.primary.value} {latest ? latest.unit : ""}
                  </span>
                  <span className="text-muted-foreground">
                    vs previous {previous ? readingDisplay(previous) : "—"}
                  </span>
                </p>
              )}
            </div>
            <div className="rounded-2xl border border-border/60 bg-muted/30 p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Recent measurements
              </p>
              <div className="mt-2 space-y-2">
                {recentReadings.map((reading) => (
                  <div
                    key={reading._id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-border/50 bg-background/70 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold leading-snug text-foreground">
                        {readingDisplay(reading)}
                      </p>
                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                        {formatFamilyDateTime(reading.recordedAt)}
                        {reading.context ? ` · ${reading.context}` : ""}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="mt-5 rounded-3xl border border-border/60 bg-card p-3.5 shadow-[0_1px_2px_oklch(0_0_0/0.04),0_8px_24px_-12px_oklch(0.42_0.09_170/0.08)] sm:p-4">
        <h2 className="text-[15px] font-semibold tracking-tight text-foreground">Quick Actions</h2>
        <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
          Jump straight into the tools you use most.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <button
            type="button"
            onClick={() => navigate(familyPaths.member(String(selfMemberId ?? "")))}
            className="group flex min-h-16 flex-col items-start gap-2 rounded-2xl border border-border/60 bg-gradient-to-br from-primary/[0.08] to-card p-3.5 text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_16px_32px_-16px_oklch(0.42_0.09_170/0.22)]"
          >
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary/[0.09] text-primary ring-1 ring-inset ring-primary/12">
              <Plus className="size-4" />
            </span>
            <span className="text-[11.5px] font-semibold leading-tight text-foreground">Add Measurement</span>
          </button>
          <button
            type="button"
            onClick={() => navigate(familyPaths.healthRecords)}
            className="group flex min-h-16 flex-col items-start gap-2 rounded-2xl border border-border/60 bg-gradient-to-br from-primary/[0.08] to-card p-3.5 text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_16px_32px_-16px_oklch(0.42_0.09_170/0.22)]"
          >
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary/[0.09] text-primary ring-1 ring-inset ring-primary/12">
              <Activity className="size-4" />
            </span>
            <span className="text-[11.5px] font-semibold leading-tight text-foreground">View Health Records</span>
          </button>
          <button
            type="button"
            onClick={() => navigate(familyPaths.reports)}
            className="group flex min-h-16 flex-col items-start gap-2 rounded-2xl border border-border/60 bg-gradient-to-br from-primary/[0.08] to-card p-3.5 text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_16px_32px_-16px_oklch(0.42_0.09_170/0.22)]"
          >
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary/[0.09] text-primary ring-1 ring-inset ring-primary/12">
              <FileText className="size-4" />
            </span>
            <span className="text-[11.5px] font-semibold leading-tight text-foreground">View Reports</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("/account/pill-reminders")}
            className="group flex min-h-16 flex-col items-start gap-2 rounded-2xl border border-border/60 bg-gradient-to-br from-primary/[0.08] to-card p-3.5 text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_16px_32px_-16px_oklch(0.42_0.09_170/0.22)]"
          >
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary/[0.09] text-primary ring-1 ring-inset ring-primary/12">
              <Pill className="size-4" />
            </span>
            <span className="text-[11.5px] font-semibold leading-tight text-foreground">Manage Medications</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("/account/my-appointments")}
            className="group flex min-h-16 flex-col items-start gap-2 rounded-2xl border border-border/60 bg-gradient-to-br from-primary/[0.08] to-card p-3.5 text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_16px_32px_-16px_oklch(0.42_0.09_170/0.22)]"
          >
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary/[0.09] text-primary ring-1 ring-inset ring-primary/12">
              <CalendarDays className="size-4" />
            </span>
            <span className="text-[11.5px] font-semibold leading-tight text-foreground">View Appointments</span>
          </button>
          <button
            type="button"
            onClick={() => navigate(familyPaths.analytics(String(selfMemberId ?? "")))}
            className="group flex min-h-16 flex-col items-start gap-2 rounded-2xl border border-border/60 bg-gradient-to-br from-primary/[0.08] to-card p-3.5 text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_16px_32px_-16px_oklch(0.42_0.09_170/0.22)]"
          >
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary/[0.09] text-primary ring-1 ring-inset ring-primary/12">
              <TrendingUp className="size-4" />
            </span>
            <span className="text-[11.5px] font-semibold leading-tight text-foreground">Health Analytics</span>
          </button>
        </div>
      </section>

      <div className="mt-5 mb-3 flex items-center justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
            {t("familyMembers")}
          </h2>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Open a member to see their health profile and records.
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-primary/[0.08] px-2.5 py-1 text-[10px] font-semibold tabular-nums text-primary ring-1 ring-inset ring-primary/10">
          {memberList.length}
        </span>
      </div>

      {members === undefined ? (
        <div className="flex justify-center rounded-2xl border border-border/60 bg-card py-16 shadow-xs">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : memberList.length === 0 ? (
        <div className="rounded-2xl border border-border/60 bg-card p-4 shadow-xs">
          <FamilyEmptyState
            icon={Users}
            title={t("noMembers")}
            body="Add your family once and keep every health record, report and prescription in one private place."
            action={<AddMemberButton onClick={openCreate} />}
          />
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {memberList.map((member) => (
            <MemberCard
              key={member._id}
              member={member}
              onOpen={() => navigate(familyPaths.member(member._id))}
              onPhoto={() => setPhotoMember(member)}
              onEdit={() => openEdit(member)}
              onDelete={() => setDeleteTarget(member)}
            />
          ))}
        </div>
      )}

      <div className="mt-4">
        <FamilyPrivacyNote>{t("privacyNotice")}</FamilyPrivacyNote>
      </div>

      <MemberFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        member={formMember}
        hasSelf={hasSelf}
      />

      <MemberDeleteDialog member={deleteTarget} onClose={() => setDeleteTarget(null)} />

      {photoMember && (
        <MemberPhotoDialog
          open={!!photoMember}
          onOpenChange={(open) => !open && setPhotoMember(null)}
          memberId={photoMember._id}
          name={photoMember.name}
          photoUrl={photoMember.photoUrl}
        />
      )}
    </FamilyPage>
  );
}
