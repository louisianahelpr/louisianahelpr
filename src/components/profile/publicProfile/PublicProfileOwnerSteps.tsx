/**
 * Your own view of /u/<handle> (share-profile audit M3, 2026-11-05): it had no "This is what others see" line, no Edit
 * profile link and no prompt for what is still empty. This strip shows only on your own page: the line, Edit profile,
 * and a next step for each empty part others would see (photo, a line about you, skills). Work photos have their own
 * "Add work photos" card on the page. Fix queue 1203 FTU-0220: no Copy link here; "Share my profile" above it is the one
 * control for the link, and it copies the link where there is no share sheet (shareMyProfile -> shareNative).
 */
import { Link } from "react-router-dom";
import { Camera, PenLine, Tags } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PublicProfile } from "@/lib/profileLink/api";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";

/** The profile editor (same paths as YouCard's EDIT_PROFILE_PATH and FirstJobHome's SKILLS_FOCUS_PATH). */
const OWNER_EDIT_PATH = "/profile?tab=profile";
const OWNER_SKILLS_PATH = "/profile?tab=profile&focus=skills";

interface OwnerStep { key: "photo" | "bio" | "skills"; label: string; to: string }

/** The next steps for what others would see as empty, in page order. */
function ownerSteps(p: Pick<PublicProfile, "photo_url" | "bio" | "skills">): OwnerStep[] {
  const steps: OwnerStep[] = [];
  if (!p.photo_url) steps.push({ key: "photo", label: wordInLang("pub.ownerStep.photo", "Add a profile photo"), to: OWNER_EDIT_PATH });
  if (!(p.bio ?? "").trim()) steps.push({ key: "bio", label: wordInLang("pub.ownerStep.bio", "Write a line about you"), to: OWNER_EDIT_PATH });
  if (!(p.skills ?? "").trim()) steps.push({ key: "skills", label: wordInLang("pub.ownerStep.skills", "Add your skills so neighbors can find you in Find a Helpr"), to: OWNER_SKILLS_PATH });
  return steps;
}

const STEP_ICON = { photo: Camera, bio: PenLine, skills: Tags } as const;

export function PublicProfileOwnerSteps({ p }: { p: Pick<PublicProfile, "handle" | "photo_url" | "bio" | "skills"> }) {
  useLanguage();
  const steps = ownerSteps(p);
  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-sm" aria-label={wordInLang("pub.ownerStep.aria", "Your public profile")} data-testid="pp-owner">
      <p className="text-ds-14 text-muted-foreground">{wordInLang("pub.ownerStep.lead", "This is what others see when you share your link.")}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm" className="rounded-full">
          <Link to={OWNER_EDIT_PATH} data-testid="pp-owner-edit">{wordInLang("pub.ownerStep.edit", "Edit profile")}</Link>
        </Button>
      </div>
      {steps.length > 0 && (
        <>
          <h2 className="mt-4 text-ds-14 font-semibold text-foreground">{wordInLang("pub.ownerStep.finish", "Finish your page")}</h2>
          <ul className="mt-2 flex flex-col gap-2" data-testid="pp-owner-steps">
            {steps.map((s) => {
              const Icon = STEP_ICON[s.key];
              return (
                <li key={s.key}>
                  <Link to={s.to} data-testid={`pp-owner-step-${s.key}`}
                    className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-ds-14 font-medium text-foreground">
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />{s.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
