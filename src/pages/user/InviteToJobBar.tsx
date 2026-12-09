import { useNavigate } from "react-router-dom";
import { Briefcase } from "lucide-react";
import { Button } from "@/components/ui/button";
import "@/lib/i18n/enDeclSell";
import { t, useLanguage } from "@/lib/i18n/language";

/**
 * Board 40's bottom bar on someone else's profile: "Invite to a job" (it was
 * "Offer a job directly" in the ... menu), shown on the same gate (the member
 * has done work, decided by the caller). NO Message button (owner: only the
 * poster messages, from the application). Sticky above the bottom nav, like
 * Post-a-Job's Continue.
 *
 * V-188 (fix queue 12-03 Q4-15): it says who it hires ("Hire Eli", the /u page's Hire me from the visitor's side) and,
 * in one small line, what the tap does. From lg up the sticky bar is hidden and the same button sits inside the masthead
 * card, right under the bio (`inline`, rendered by UserProfileMasthead), so each width shows one button.
 * JOB-182 / FTU-0200 (fix queue 1203 Q4-58, Jobs small call Q22): it reads "Offer Eli a job" ("Offer a job" with no name),
 * the one name every poster-side button uses for this action.
 */
export function InviteToJobBar({
  userId, firstName = null, inline = false,
}: { userId: string; firstName?: string | null; inline?: boolean }) {
  const navigate = useNavigate();
  useLanguage();
  const name = firstName?.trim() || null;
  return (
    <div
      {...(inline ? { "data-invite-inline": "" } : { "data-invite-bar": "" })}
      className={inline ? "hidden lg:block lg:max-w-[360px] mt-4" : "sticky bottom-safe-nav z-10 bg-premium-page pt-3 pb-2 mt-6 lg:hidden"}
    >
      <Button
        variant="primary"
        type="button"
        size="lg"
        className="w-full rounded-full text-ds-16"
        onClick={() => navigate(`/post-job?offerTo=${userId}`)}
      >
        <Briefcase className="w-4 h-4 mr-2" aria-hidden /> {name ? t("up.q415.hire", { name }) : t("up.q415.invite")}
      </Button>
      <p className="mt-1.5 text-center text-ds-13 text-muted-foreground" data-invite-note="">
        {name ? t("up.q415.hireNote", { name }) : t("up.q415.inviteNote")}
      </p>
    </div>
  );
}
