import { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Activity, ChevronRight, Loader2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/context/LanguageContext";
import { MemberAvatar } from "@/components/family/MemberPhoto";
import {
  FamilyChip,
  FamilyEmptyState,
  FamilyHero,
  FamilyPage,
  FamilyPrivacyNote,
  FamilySectionCard,
} from "@/components/family/FamilyUI";
import {
  familyPaths,
  useFamilyBack,
  useFamilyNavigate,
} from "@/components/family/FamilyScreens";
import { formatFamilyDateTime, readingDisplay } from "@/components/family/format";
import type { MeasurementType } from "@/components/family/types";

type FamilyReading = {
  _id: Id<"health_readings">;
  memberId: Id<"family_members">;
  memberName: string;
  relationship: string;
  typeKey: string;
  value: number;
  secondaryValue?: number;
  unit: string;
  recordedAt: number;
  notes?: string;
};

/** Family-wide Health Records screen opened from the dashboard statistic. */
export default function FamilyRecords() {
  const { t } = useLanguage();
  const back = useFamilyBack(familyPaths.dashboard);
  const navigate = useFamilyNavigate();
  const readings = useQuery(api.familyHealth.listFamilyReadings);
  const config = useQuery(api.healthTracker.getConfig);

  const typeLabel = useMemo(() => {
    const map = new Map<string, string>();
    ((config?.measurementTypes ?? []) as MeasurementType[]).forEach((type) =>
      map.set(type.key, type.label),
    );
    return map;
  }, [config]);

  const groups = useMemo(() => {
    const map = new Map<
      string,
      { memberId: Id<"family_members">; name: string; relationship: string; items: FamilyReading[] }
    >();
    ((readings ?? []) as FamilyReading[]).forEach((reading) => {
      const existing = map.get(reading.memberId);
      if (existing) {
        existing.items.push(reading);
      } else {
        map.set(reading.memberId, {
          memberId: reading.memberId,
          name: reading.memberName,
          relationship: reading.relationship,
          items: [reading],
        });
      }
    });
    return [...map.values()];
  }, [readings]);

  const total = readings?.length ?? 0;

  return (
    <FamilyPage>
      <FamilyHero
        eyebrow={t("familyHealth")}
        title={t("healthRecords")}
        subtitle="Every saved reading across your family, newest first. Open a member to add or edit a reading."
        icon={Activity}
        art
        back={back}
        backLabel={t("back")}
        chips={
          <>
            <FamilyChip icon={Activity}>
              {total} {t("healthRecords")}
            </FamilyChip>
            <FamilyChip tone="neutral" icon={Users}>
              {groups.length} {t("familyMembers")}
            </FamilyChip>
          </>
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            className="h-10 w-full gap-2 rounded-xl border-border/60 bg-background/70 text-xs font-semibold sm:w-auto"
            onClick={() => navigate(familyPaths.members)}
          >
            <Users className="size-4" />
            {t("familyMembers")}
          </Button>
        }
      />

      <div className="mt-4 sm:mt-5">
        <FamilySectionCard
          icon={Activity}
          title={t("healthRecords")}
          subtitle="Readings stay linked to the family member they belong to."
        >
          {readings === undefined ? (
            <div className="flex justify-center py-10">
              <Loader2 className="size-5 animate-spin text-primary" />
            </div>
          ) : groups.length === 0 ? (
            <FamilyEmptyState
              icon={Activity}
              title="No health records yet"
              body="Add height, weight, blood pressure or another configured measurement from a member's profile."
              action={
                <Button
                  className="h-10 rounded-xl gradient-primary px-4 text-xs font-semibold text-white shadow-glow"
                  onClick={() => navigate(familyPaths.members)}
                >
                  {t("familyMembers")}
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {groups.map((group) => (
                <div
                  key={group.memberId}
                  className="overflow-hidden rounded-xl border border-border/60"
                >
                  <div className="flex items-center gap-2.5 border-b border-border/50 bg-muted/30 px-3 py-2.5">
                    <MemberAvatar
                      name={group.name}
                      className="size-8 rounded-lg text-[10px]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {group.name}
                      </p>
                      <p className="text-[10px] capitalize text-muted-foreground">
                        {t(group.relationship)} · {group.items.length} {t("healthRecords")}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 shrink-0 gap-1 rounded-lg px-2 text-[10.5px] text-primary hover:bg-primary/10"
                      onClick={() =>
                        navigate(familyPaths.section(group.memberId, "records"))
                      }
                    >
                      {t("healthRecords")}
                      <ChevronRight className="size-3.5" />
                    </Button>
                  </div>
                  <div className="divide-y divide-border/50">
                    {group.items.map((reading) => (
                      <button
                        key={reading._id}
                        type="button"
                        onClick={() =>
                          navigate(familyPaths.section(reading.memberId, "records"))
                        }
                        className="flex w-full min-w-0 items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-primary/[0.035]"
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/[0.07] text-primary">
                          <Activity className="size-3.5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-medium text-foreground sm:text-[13px]">
                            {typeLabel.get(reading.typeKey) ?? reading.typeKey}
                          </span>
                          <span className="block text-[10px] text-muted-foreground">
                            {formatFamilyDateTime(reading.recordedAt)}
                          </span>
                        </span>
                        <span className="max-w-[42%] shrink-0 truncate text-xs font-semibold tabular-nums sm:text-sm">
                          {readingDisplay(reading)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </FamilySectionCard>
      </div>

      <div className="mt-4">
        <FamilyPrivacyNote>{t("privacyNotice")}</FamilyPrivacyNote>
      </div>
    </FamilyPage>
  );
}
