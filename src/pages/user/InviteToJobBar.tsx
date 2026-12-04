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
 * in one small line, what the tap does. From lg up it is not a 1,144px banner: it sits in the column at 360px.
 */
export function InviteToJobBar({ userId, firstName = null }: { userId: string; firstName?: string | null }) {
  const navigate = useNavigate();
  useLanguage();
  const name = firstName?.trim() || null;
  return (
    <div data-invite-bar className="sticky bottom-safe-nav z-10 bg-premium-page pt-3 pb-2 mt-6 lg:static lg:mt-4 lg:max-w-[360px]">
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
