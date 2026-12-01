import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  Activity,
  FileText,
  HeartHandshake,
  Loader2,
  ShieldCheck,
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
import type { FamilyMember } from "@/components/family/types";

export default function FamilyHealth() {
  const navigate = useFamilyNavigate();
  const { t } = useLanguage();
  const availability = useQuery(api.familyHealth.getAvailability);
  const members = useQuery(api.familyHealth.list);
  const summary = useQuery(api.familyHealth.summary);
  const ensureSelf = useMutation(api.familyHealth.ensureSelf);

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
        title={t("familyHealth")}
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
            <AddMemberButton onClick={openCreate} className="w-full sm:w-auto" />
            {memberList.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                className="h-10 w-full gap-2 rounded-xl border-border/60 bg-background/70 text-xs font-semibold sm:w-auto"
                onClick={() => navigate(familyPaths.members)}
              >
                <Users className="size-4" />
                {t("familyMembers")}
              </Button>
            )}
          </>
        }
      />

      <div className="mt-4 grid grid-cols-3 gap-2.5 sm:mt-5 sm:gap-3">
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
          hint="Readings across the family"
          onClick={() => navigate(familyPaths.healthRecords)}
        />
        <FamilyStatTile
          icon={FileText}
          label={t("reports")}
          value={summary?.reports ?? 0}
          hint="Uploaded lab reports"
          onClick={() => navigate(familyPaths.reports)}
        />
      </div>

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
