import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import "@/lib/i18n/enYourPage";
import { useLanguage } from "@/lib/i18n/language";

/**
 * Fix queue 1203 V-303: a brand-new member's YOUR ACTIVITY was four "None yet" tiles and no next step. When every
 * count has answered 0, YourActivity draws this card instead: one main action (Post a job) and two outline ones.
 * Each button only when its section is open to this member (V-303 review: a member who switched Jobs off in Settings
 * is not pushed to Jobs). YourActivity keeps the tiles when neither Jobs nor Declutter is open.
 */
export function ActivityGetStarted({ jobsOpen, declutterOpen }: { jobsOpen: boolean; declutterOpen: boolean }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  return (
    <div data-testid="you-activity-get-started" className="liquid-glass rounded-[20px] p-card flex flex-col gap-3">
      <div>
        <p className="text-ds-16 font-bold text-foreground">{t("yp.you.start.title")}</p>
        <p className="text-ds-13 text-muted-foreground mt-0.5">{t("yp.you.start.body")}</p>
      </div>
      <div className="flex flex-col gap-2">
        {jobsOpen && (
          <>
            <BarkPillButton type="button" className="w-full" onClick={() => navigate("/post-job")}>
              {t("yp.you.start.post")}
            </BarkPillButton>
            <Button type="button" variant="outline" size="sm" className="w-full rounded-full" onClick={() => navigate("/jobs")}>
              {t("yp.you.start.find")}
            </Button>
          </>
        )}
        {declutterOpen && (
          <Button type="button" variant="outline" size="sm" className="w-full rounded-full" onClick={() => navigate("/declutter/sell")}>
            {t("yp.you.start.sell")}
          </Button>
        )}
      </div>
    </div>
  );
}
