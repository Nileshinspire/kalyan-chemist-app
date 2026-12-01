import { useId, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Baby,
  Camera,
  CalendarDays,
  ChevronRight,
  Droplet,
  HeartHandshake,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
  User,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MemberAvatar } from "@/components/family/MemberPhoto";
import { formatFamilyDate, memberAge } from "@/components/family/format";
import type { FamilyMember } from "@/components/family/types";
import { useLanguage } from "@/context/LanguageContext";

const RELATIONSHIP_ICON: Record<string, LucideIcon> = {
  self: User,
  father: User,
  mother: User,
  child: Baby,
  spouse: HeartHandshake,
  other: Users,
};

/** Page container for every Family Health screen, so they share one rhythm. */
export function FamilyPage({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`mx-auto w-full max-w-7xl px-4 pb-16 pt-4 sm:px-6 sm:pt-6 lg:py-10 ${className}`}
    >
      {children}
    </div>
  );
}

/** Lightweight healthcare illustration used inside the hero banners. */
export function HealthPulseArt({ className = "" }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 268 132"
      role="img"
      aria-label="Heartbeat and family health illustration"
      className={className}
    >
      <defs>
        <linearGradient id={`pulse-stroke-${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.25" />
          <stop offset="52%" stopColor="currentColor" stopOpacity="0.9" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.3" />
        </linearGradient>
        <linearGradient id={`pulse-fill-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.16" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect
        x="1"
        y="1"
        width="266"
        height="130"
        rx="26"
        fill="currentColor"
        fillOpacity="0.04"
        stroke="currentColor"
        strokeOpacity="0.12"
      />
      <path
        d="M22 96h34l9-24 11 40 12-52 13 36h17"
        fill="none"
        stroke={`url(#pulse-stroke-${id})`}
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M22 104h224" stroke="currentColor" strokeOpacity="0.1" strokeDasharray="4 6" />
      <path
        d="M198 34c-4.6 0-8 3.4-8 7.6 0 5.6 6.4 10.4 8 11.6 1.6-1.2 8-6 8-11.6 0-4.2-3.4-7.6-8-7.6Z"
        fill={`url(#pulse-fill-${id})`}
        stroke="currentColor"
        strokeOpacity="0.45"
        strokeWidth="1.6"
      />
      <circle cx="198" cy="96" r="17" fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeOpacity="0.16" />
      <path d="M198 89v14M191 96h14" stroke="currentColor" strokeOpacity="0.55" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="232" cy="72" r="9" fill="currentColor" fillOpacity="0.06" stroke="currentColor" strokeOpacity="0.12" />
      <circle cx="160" cy="38" r="6" fill="currentColor" fillOpacity="0.06" stroke="currentColor" strokeOpacity="0.1" />
    </svg>
  );
}

export function FamilyChip({
  icon: Icon,
  children,
  tone = "primary",
}: {
  icon?: LucideIcon;
  children: ReactNode;
  tone?: "primary" | "neutral" | "danger";
}) {
  const tones = {
    primary: "bg-primary/[0.08] text-primary ring-primary/20",
    neutral: "bg-muted/70 text-muted-foreground ring-border/60",
    danger: "bg-destructive/[0.08] text-destructive ring-destructive/20",
  } as const;
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 truncate rounded-full px-2.5 py-1 text-[10.5px] font-medium ring-1 ring-inset ${tones[tone]}`}
    >
      {Icon && <Icon className="size-3 shrink-0" />}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Premium banner shared by the dashboard, list, profile and section screens. */
export function FamilyHero({
  eyebrow,
  title,
  subtitle,
  icon: Icon,
  back,
  backLabel,
  leading,
  chips,
  actions,
  art = false,
  compact = false,
  image,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  back?: () => void;
  backLabel?: string;
  leading?: ReactNode;
  chips?: ReactNode;
  actions?: ReactNode;
  art?: boolean;
  /** Tight banner used by inner screens so only the dashboard keeps a tall hero. */
  compact?: boolean;
  /** Optional accent illustration rendered beside the copy. */
  image?: string;
}) {
  const id = useId().replace(/:/g, "");
  return (
    <section
      className={`relative isolate overflow-hidden rounded-3xl border border-primary/15 bg-gradient-to-br from-primary/[0.16] via-primary/[0.06] to-card shadow-[0_24px_60px_-30px_oklch(0.42_0.09_170/0.38)] ring-1 ring-primary/5 ${
        compact ? "px-3 py-3 sm:px-5 sm:py-4" : "px-4 py-4 sm:px-6 sm:py-5"
      }`}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -right-20 -top-28 size-84 rounded-full bg-primary/[0.20] blur-3xl" />
        <div className="absolute -bottom-32 left-1/3 size-72 rounded-full bg-emerald-300/[0.12] blur-3xl" />
        <div className="absolute right-1/4 top-1/2 size-40 rounded-full bg-primary/[0.07] blur-2xl" />
        <div className="absolute -left-16 bottom-0 size-56 rounded-full bg-emerald-200/[0.12] blur-3xl" />
        <svg aria-hidden="true" className="absolute inset-0 h-full w-full opacity-[0.035]" viewBox="0 0 400 200" preserveAspectRatio="none">
          <defs>
            <pattern id={`fh-grid-${id}`} width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="currentColor" strokeWidth="0.6" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#fh-grid-${id})`} />
        </svg>
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/35 to-transparent" />
      </div>
      <div
        className={`relative flex flex-col md:flex-row md:items-center md:justify-between md:gap-6 lg:gap-8 ${
          compact ? "gap-3 p-3 sm:p-4" : "gap-4 p-3.5 sm:p-5"
        }`}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
          <div className="flex shrink-0 items-start gap-3">
          {back ? (
            <Button
              variant="outline"
              size="icon"
              aria-label={backLabel ?? "Back"}
              onClick={back}
              className="mt-0.5 size-9 shrink-0 rounded-xl border-border/60 bg-background/70 shadow-xs backdrop-blur transition-transform hover:-translate-x-0.5"
            >
              <svg viewBox="0 0 24 24" className="size-4" fill="none" aria-hidden="true">
                <path
                  d="M15 6l-6 6 6 6"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </Button>
          ) : (
            Icon &&
            !leading && (
              <span className="hidden size-11 shrink-0 items-center justify-center rounded-2xl gradient-primary text-white shadow-glow sm:flex">
                <Icon className="size-5" />
              </span>
            )
          )}
          {leading}
          </div>
          <div className="min-w-0">
            {eyebrow && (
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary/80">
                {eyebrow}
              </p>
            )}
            <h1
              className={`mt-1 break-words font-semibold leading-tight tracking-tight text-foreground ${
                compact ? "text-[19px] sm:text-[22px]" : "text-[23px] sm:text-[28px]"
              }`}
            >
              {title}
            </h1>
            {subtitle && (
              <p className="mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-muted-foreground sm:text-sm">
                {subtitle}
              </p>
            )}
            {chips && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">{chips}</div>
            )}
            {actions && (
              <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                {actions}
              </div>
            )}
          </div>
        </div>
        {art && !image && (
          <HealthPulseArt
            className={`hidden shrink-0 text-primary sm:block ${
              compact ? "h-20 w-40" : "h-24 w-48 lg:h-[124px] lg:w-[240px]"
            }`}
          />
        )}
        {image && (
          <div className="relative w-full shrink-0 self-start overflow-hidden rounded-2xl border border-primary/10 shadow-[0_10px_28px_-18px_oklch(0.42_0.09_170/0.45)] sm:ml-auto sm:w-60 lg:w-[280px]">
            <img
              src={image}
              alt=""
              aria-hidden="true"
              className="h-24 w-full object-cover object-[70%_50%] sm:h-[116px]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-primary/[0.22] via-transparent to-transparent"
            />
          </div>
        )}
      </div>
    </section>
  );
}

/** Dashboard statistic tile that opens a screen. */
export function FamilyStatTile({
  icon: Icon,
  label,
  value,
  hint,
  onClick,
  active,
}: {
  icon: LucideIcon;
  label: string;
  value: number | string;
  hint?: string;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`group relative min-w-0 overflow-hidden rounded-2xl border p-3.5 text-left shadow-[0_1px_2px_oklch(0_0_0/0.04),0_8px_24px_-12px_oklch(0.42_0.09_170/0.10)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_1px_2px_oklch(0_0_0/0.04),0_16px_32px_-12px_oklch(0.42_0.09_170/0.22)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 active:translate-y-0 sm:p-4 ${
        active
          ? "border-primary/40 bg-gradient-to-br from-primary/[0.06] to-card ring-1 ring-primary/20"
          : "border-border/60 bg-card hover:border-primary/30"
      }`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent opacity-0 transition-opacity group-hover:opacity-100"
      />
      <div className="flex items-center justify-between gap-1.5">
        <span
          className={`flex size-9 items-center justify-center rounded-xl transition-colors sm:size-10 ${
            active
              ? "gradient-primary text-white shadow-glow"
              : "bg-primary/[0.08] text-primary ring-1 ring-inset ring-primary/10 group-hover:bg-primary/10"
          }`}
        >
          <Icon className="size-4" />
        </span>
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-primary/70" />
      </div>
      <p className="mt-2.5 text-2xl font-semibold leading-none tracking-tight tabular-nums text-foreground">
        {value}
      </p>
      <p className="mt-1 break-words text-[10.5px] font-medium leading-tight text-muted-foreground sm:text-[11px]">
        {label}
      </p>
      {hint && (
        <p className="mt-1 hidden truncate text-[10px] leading-relaxed text-muted-foreground/80 sm:block">
          {hint}
        </p>
      )}
    </button>
  );
}

export function FamilySectionCard({
  icon: Icon,
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card
      className={`gap-0 overflow-hidden rounded-2xl border-border/60 py-0 shadow-[0_1px_2px_oklch(0_0_0/0.04),0_8px_24px_-12px_oklch(0.42_0.09_170/0.08)] ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/50 bg-gradient-to-r from-primary/[0.07] via-primary/[0.025] to-transparent px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary/[0.14] to-primary/[0.06] text-primary ring-1 ring-inset ring-primary/15 shadow-sm">
            <Icon className="size-4.5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold leading-tight tracking-tight text-foreground">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {action}
      </div>
      <CardContent className="p-4 sm:p-5">{children}</CardContent>
    </Card>
  );
}

export function FamilyEmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-primary/20 bg-gradient-to-b from-primary/[0.04] to-muted/10 px-4 py-10 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/[0.14] to-primary/[0.05] text-primary ring-1 ring-inset ring-primary/15 shadow-sm">
        <Icon className="size-6" />
      </span>
      <p className="mt-2.5 text-sm font-semibold text-foreground">{title}</p>
      <p className="mt-1 max-w-sm text-[11.5px] leading-relaxed text-muted-foreground">{body}</p>
      {action && <div className="mt-3.5">{action}</div>}
    </div>
  );
}

export function FamilyPrivacyNote({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/[0.07] via-primary/[0.03] to-background p-4 shadow-[0_1px_2px_oklch(0_0_0/0.03)]">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-inset ring-primary/10">
        <ShieldCheck className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="text-[11.5px] font-semibold text-foreground">Private to your account</p>
        <p className="mt-0.5 break-words text-[10.5px] leading-relaxed text-muted-foreground">
          {children}
        </p>
      </div>
    </div>
  );
}

/** Family member card shared by the dashboard and the members list. */
export function MemberCard({
  member,
  onOpen,
  onPhoto,
  onEdit,
  onDelete,
}: {
  member: FamilyMember;
  onOpen: () => void;
  onPhoto: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useLanguage();
  const Icon = RELATIONSHIP_ICON[member.relationship] ?? User;
  const age = memberAge(member.dateOfBirth);

  return (
    <Card className="group relative flex h-full flex-col gap-0 overflow-hidden rounded-2xl border-border/60 bg-card py-0 shadow-[0_1px_2px_oklch(0_0_0/0.04),0_8px_24px_-12px_oklch(0.42_0.09_170/0.08)] transition-all duration-300 hover:-translate-y-1 hover:border-primary/30 hover:shadow-[0_1px_2px_oklch(0_0_0/0.04),0_18px_36px_-12px_oklch(0.42_0.09_170/0.22)]">
      <div
        aria-hidden="true"
        className="h-[3px] w-full bg-gradient-to-r from-primary/70 via-emerald-400/40 to-transparent"
      />
      <CardContent className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onPhoto}
            className="group/photo relative shrink-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label={`Change photo for ${member.name}`}
          >
            <MemberAvatar
              name={member.name}
              photoUrl={member.photoUrl}
              className="size-14 rounded-2xl text-sm shadow-md ring-2 ring-background"
            />
            <span className="absolute -bottom-1 -right-1 flex size-5 items-center justify-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow-sm transition-transform group-hover/photo:scale-105">
              <Camera className="size-2.5" />
            </span>
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary/[0.08] text-primary">
                <Icon className="size-3.5" />
              </span>
              <h3 className="min-w-0 truncate text-[15px] font-semibold leading-tight tracking-tight text-foreground">
                {member.name}
              </h3>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              <span className="rounded-full bg-primary/[0.07] px-2 py-0.5 text-[10px] font-medium capitalize text-primary ring-1 ring-inset ring-primary/10">
                {t(member.relationship)}
              </span>
              {member.bloodGroup && (
                <span className="inline-flex items-center gap-1 rounded-full bg-destructive/[0.07] px-2 py-0.5 text-[10px] font-medium text-destructive ring-1 ring-inset ring-destructive/10">
                  <Droplet className="size-2.5" />
                  {member.bloodGroup}
                </span>
              )}
              {member.gender && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] capitalize text-muted-foreground">
                  {t(member.gender)}
                </span>
              )}
              {age !== null && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                  {age} yrs
                </span>
              )}
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 shrink-0 rounded-lg text-muted-foreground/70 hover:bg-destructive/[0.08] hover:text-destructive"
            aria-label={t("remove")}
            onClick={onDelete}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>

        {(member.phone || member.dateOfBirth || member.notes) && (
          <div className="mt-3 space-y-1.5 rounded-xl border border-border/50 bg-muted/30 p-2.5">
            {member.phone && (
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Phone className="size-3 shrink-0 text-primary/70" />
                <span className="truncate">{member.phone}</span>
              </p>
            )}
            {member.dateOfBirth && (
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <CalendarDays className="size-3 shrink-0 text-primary/70" />
                <span className="truncate">
                  {formatFamilyDate(member.dateOfBirth)}
                  {age !== null ? ` · ${age} yrs` : ""}
                </span>
              </p>
            )}
            {member.notes && (
              <p className="line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                {member.notes}
              </p>
            )}
          </div>
        )}

        <div className="mt-auto space-y-2 pt-3">
          <Button
            size="sm"
            className="h-9 w-full min-w-0 justify-between rounded-xl gradient-primary px-3 text-[11.5px] font-semibold text-white shadow-glow hover:brightness-105"
            onClick={onOpen}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <Activity className="size-3.5 shrink-0" />
              <span className="truncate">{t("memberProfile")}</span>
            </span>
            <ChevronRight className="size-3.5 shrink-0" />
          </Button>
          <div className="grid grid-cols-2 gap-1 border-t border-border/50 pt-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 min-w-0 rounded-lg px-1 text-[10px] text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              onClick={onPhoto}
            >
              <Camera className="size-3.5 shrink-0" />
              <span className="truncate">{t("photo", "Photo")}</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 min-w-0 rounded-lg px-1 text-[10px] text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              onClick={onEdit}
            >
              <Pencil className="size-3.5 shrink-0" />
              <span className="truncate">{t("edit")}</span>
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/** Add-member shortcut used in empty states and list headers. */
export function AddMemberButton({
  onClick,
  className = "",
  label,
  variant = "primary",
}: {
  onClick: () => void;
  className?: string;
  label?: string;
  /** "outline" keeps a screen from showing two competing primary buttons. */
  variant?: "primary" | "outline";
}) {
  const { t } = useLanguage();
  const styles =
    variant === "outline"
      ? "h-10 gap-2 rounded-xl border border-border/60 bg-background/70 px-4 text-xs font-semibold text-foreground hover:border-primary/40 hover:bg-background transition-all"
      : "h-10 gap-2 rounded-xl gradient-primary px-4 text-xs font-semibold text-white shadow-glow hover:brightness-105 hover:-translate-y-0.5 transition-all";
  return (
    <Button size="sm" className={`${styles} ${className}`} onClick={onClick}>
      <Plus className="size-4" />
      {label ?? t("addFamilyMember")}
    </Button>
  );
}
