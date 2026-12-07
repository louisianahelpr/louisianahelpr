import { useState } from "react";
import { toast } from "sonner";
import { isShakeToReportOn, isShakeToReportSupported, turnOffShakeToReport, turnOnShakeToReport } from "@/lib/shakeToReport";
import { Switch } from "@/components/ui/switch";
import "@/lib/i18n/enAccount";
import { useLanguage } from "@/lib/i18n/language";

/**
 * LEAD-SHAKE-PROMPT: the app only (a genuine native capability: the website
 * never asks for motion access). Off until the member turns it on here; the
 * phone's motion question rides this tap, never a random first tap.
 *
 * FTU-0611 / FTU-1424 (fix queue 1203): a bug-report shortcut, not security. It is a row in Settings > More, right
 * after "Report a bug" (it sat between sign-in methods and the app lock with its own tile size), drawn like the rows
 * around it, in the member's language (enAccount / esAccount).
 */
export function ShakeToReportCard() {
  const { t } = useLanguage();
  const [shakeOn, setShakeOn] = useState(() => isShakeToReportOn());
  const handleShakeToggle = async (next: boolean) => {
    if (!next) {
      turnOffShakeToReport();
      setShakeOn(false);
      return;
    }
    const ok = await turnOnShakeToReport();
    setShakeOn(ok);
    if (!ok) toast(t("acct.shake.denied"));
  };
  if (!isShakeToReportSupported()) return null;
  return (
    <div data-settings-row="shake-to-report" className="w-full min-h-[56px] flex items-center gap-3 px-4 py-3 text-left">
      <span className="flex-1 min-w-0">
        <span className="block text-ds-15 font-semibold leading-tight text-foreground">{t("acct.shake.title")}</span>
        <span className="block text-ds-13 text-muted-foreground mt-0.5">{t("acct.shake.body")}</span>
      </span>
      <Switch
        checked={shakeOn}
        onCheckedChange={handleShakeToggle}
        aria-label={t("acct.shake.title")}
      />
    </div>
  );
}
