/**
 * FTU-0095 (fix queue 12-03): Get started's "Hide" had no way back once the page changed. While it is hidden (and
 * still inside its 30 days) the Customize sheet lists it here with a Show button that brings it back on Home.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { getStartedHidden, showGetStarted } from "./getStartedState";
import "@/lib/i18n/enNewMember";
import { useLanguage } from "@/lib/i18n/language";

export function ShowGetStartedRow({ userId, className }: { userId: string | undefined; className: string }) {
  const { t } = useLanguage();
  const [hidden, setHidden] = useState(() => getStartedHidden(userId));
  if (!userId || !hidden) return null;
  return (
    <li data-show-get-started="" className={className} style={{ background: "hsl(var(--card))" }}>
      <span className="flex-1 min-w-0">
        <span className="block text-ds-15 font-semibold truncate">{t("home.gs.title")}</span>
        <span className="block text-ds-13 text-muted-foreground">{t("home.gs.hiddenRow")}</span>
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={t("home.gs.showAria")}
        onClick={() => { showGetStarted(userId); setHidden(false); }}
      >
        {t("home.gs.show")}
      </Button>
    </li>
  );
}
