import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Loader2, UserRound, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/context/LanguageContext";
import { MemberPhotoDialog } from "@/components/family/MemberPhoto";
import {
  AddMemberButton,
  FamilyChip,
  FamilyEmptyState,
  FamilyHero,
  FamilyPage,
  FamilyPrivacyNote,
  MemberCard,
} from "@/components/family/FamilyUI";
import { MemberDeleteDialog, MemberFormDialog } from "@/components/family/FamilyDialogs";
import {
  familyPaths,
  useFamilyBack,
  useFamilyNavigate,
} from "@/components/family/FamilyScreens";
import type { FamilyMember } from "@/components/family/types";

/** Family Members list — a real screen between the dashboard and a profile. */
export default function FamilyMembers() {
  const navigate = useFamilyNavigate();
  const back = useFamilyBack(familyPaths.dashboard);
  const { t } = useLanguage();
  const members = useQuery(api.familyHealth.list);

  const [formOpen, setFormOpen] = useState(false);
  const [formMember, setFormMember] = useState<FamilyMember | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FamilyMember | null>(null);
  const [photoMember, setPhotoMember] = useState<FamilyMember | null>(null);

  const memberList = useMemo(() => (members ?? []) as FamilyMember[], [members]);
  const hasSelf = memberList.some((m) => m.relationship === "self");
  const withContact = memberList.filter((m) => m.phone || m.dateOfBirth).length;

  function openCreate() {
    setFormMember(null);
    setFormOpen(true);
  }

  return (
    <FamilyPage>
      <FamilyHero
        eyebrow={t("familyHealth")}
        title={t("familyMembers")}
        subtitle="Every profile in your family, each with its own private records, reports and prescriptions."
        icon={Users}
        art
        back={back}
        backLabel={t("back")}
        chips={
          <>
            <FamilyChip icon={Users}>
              {memberList.length} {t("familyMembers")}
            </FamilyChip>
            {withContact > 0 && (
              <FamilyChip tone="neutral" icon={UserRound}>
                {withContact} with contact details
              </FamilyChip>
            )}
          </>
        }
        actions={
          <>
            <AddMemberButton onClick={openCreate} className="w-full sm:w-auto" />
            <Button
              variant="outline"
              size="sm"
              className="h-10 w-full gap-2 rounded-xl border-border/60 bg-background/70 text-xs font-semibold sm:w-auto"
              onClick={() => navigate(familyPaths.healthRecords)}
            >
              {t("healthRecords")}
            </Button>
          </>
        }
      />

      <div className="mt-4 sm:mt-5">
        {members === undefined ? (
          <div className="flex justify-center rounded-2xl border border-border/60 bg-card py-16 shadow-xs">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : memberList.length === 0 ? (
          <div className="rounded-2xl border border-border/60 bg-card p-4 shadow-xs">
            <FamilyEmptyState
              icon={Users}
              title={t("noMembers")}
              body="Add your first family member to start keeping health records together."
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
                onEdit={() => {
                  setFormMember(member);
                  setFormOpen(true);
                }}
                onDelete={() => setDeleteTarget(member)}
              />
            ))}
          </div>
        )}
      </div>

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
