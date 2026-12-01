import { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ChevronRight, FileText, Loader2, Users } from "lucide-react";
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
import { fileSizeLabel, formatFamilyDate } from "@/components/family/format";

type FamilyReport = {
  _id: Id<"health_reports">;
  memberId: Id<"family_members">;
  memberName: string;
  relationship: string;
  title: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  recordedAt: number;
  url: string | null;
};

/** Family-wide Reports screen opened from the dashboard statistic. */
export default function FamilyReports() {
  const { t } = useLanguage();
  const back = useFamilyBack(familyPaths.dashboard);
  const navigate = useFamilyNavigate();
  const reports = useQuery(api.familyHealth.listFamilyReports);

  const groups = useMemo(() => {
    const map = new Map<
      string,
      { memberId: Id<"family_members">; name: string; relationship: string; items: FamilyReport[] }
    >();
    ((reports ?? []) as FamilyReport[]).forEach((report) => {
      const existing = map.get(report.memberId);
      if (existing) {
        existing.items.push(report);
      } else {
        map.set(report.memberId, {
          memberId: report.memberId,
          name: report.memberName,
          relationship: report.relationship,
          items: [report],
        });
      }
    });
    return [...map.values()];
  }, [reports]);

  return (
    <FamilyPage>
      <FamilyHero
        eyebrow={t("familyHealth")}
        title={t("reports")}
        subtitle="Lab reports uploaded for your family. Files stay private to your account."
        icon={FileText}
        art
        back={back}
        backLabel={t("back")}
        chips={
          <>
            <FamilyChip icon={FileText}>
              {reports?.length ?? 0} {t("reports")}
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
          icon={FileText}
          title={t("reports")}
          subtitle="Upload a report from a member's profile to keep it with the right person."
        >
          {reports === undefined ? (
            <div className="flex justify-center py-10">
              <Loader2 className="size-5 animate-spin text-primary" />
            </div>
          ) : groups.length === 0 ? (
            <FamilyEmptyState
              icon={FileText}
              title="No reports uploaded yet"
              body="Upload lab reports or scanned prescriptions from a member's profile so they stay with the right person."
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
                        {t(group.relationship)} · {group.items.length} {t("reports")}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 shrink-0 gap-1 rounded-lg px-2 text-[10.5px] text-primary hover:bg-primary/10"
                      onClick={() => navigate(familyPaths.section(group.memberId, "reports"))}
                    >
                      {t("reports")}
                      <ChevronRight className="size-3.5" />
                    </Button>
                  </div>
                  <div className="divide-y divide-border/50">
                    {group.items.map((report) => (
                      <div
                        key={report._id}
                        className="flex min-w-0 items-center gap-2 px-3 py-2.5"
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/[0.07] text-primary">
                          <FileText className="size-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-foreground sm:text-[13px]">
                            {report.title}
                          </p>
                          <p className="truncate text-[10px] text-muted-foreground">
                            {report.fileName} · {fileSizeLabel(report.fileSize)} ·{" "}
                            {formatFamilyDate(report.recordedAt)}
                          </p>
                        </div>
                        {report.url && (
                          <Button
                            asChild
                            variant="outline"
                            size="sm"
                            className="h-8 shrink-0 rounded-lg text-[10.5px]"
                          >
                            <a href={report.url} target="_blank" rel="noreferrer">
                              {t("viewReport")}
                            </a>
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </FamilySectionCard>
      </div>

      <div className="mt-4">
        <FamilyPrivacyNote>{t("reportPrivacy")}</FamilyPrivacyNote>
      </div>
    </FamilyPage>
  );
}
