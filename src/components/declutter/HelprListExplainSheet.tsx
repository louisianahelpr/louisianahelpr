/**
 * Posting audit 10-30 #1: before the job form, what hiring a Helpr to help you list really means. Nothing here is a
 * new promise: it is an ordinary Helpr job, the Helpr writes the listings for the seller to approve (sellForMe.ts),
 * the seller keeps the sale (src/lib/declutter/money.ts), and haul-away is in the Terms.
 * Both ways in use this one sheet: the sell chooser and "Sell it for me" on the One item page (#21).
 * Guard: src/components/declutter/declutterSellChooser.test.tsx.
 */
import { useNavigate } from "react-router-dom";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction, SheetSecondaryAction } from "@/components/ui/sheet";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { sellForMePostJobPath } from "@/lib/declutter/sellForMe";
import { focusSheetItself } from "./focusSheetItself";
import { t, useLanguage } from "@/lib/i18n/language";
import { enSellForm } from "@/lib/i18n/enSellForm";

// FTU-1233 (fix queue 12-03, Q4-56): the rows come from the dictionary, so a Spanish member reads them in Spanish.
// Audit 11-10 F325 (owner POST-H3, 10-31): the Helpr writes the listings in the app for the seller's account and the
// seller approves each before it goes on sale (SELL_FOR_ME_NO_ACCOUNT_LINE says the same in the job). No login is shared.
const HELPR_LIST_KEYS = [
  { title: "sf.hl.r1Title", line: "sf.hl.r1Line" },
  { title: "sf.hl.r2Title", line: "sf.hl.r2Line" },
  { title: "sf.hl.r3Title", line: "sf.hl.r3Line" },
  { title: "sf.hl.r4Title", line: "sf.hl.r4Line" },
  { title: "sf.hl.r5Title", line: "sf.hl.r5Line" },
] as const;

/** The rows in English (what the tests and other readers compare against). */
export const HELPR_LIST_ROWS: readonly { title: string; line: string }[] =
  HELPR_LIST_KEYS.map((k) => ({ title: enSellForm[k.title], line: enSellForm[k.line] }));

export function HelprListExplainSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const webDesktop = useIsWebDesktop();
  const navigate = useNavigate();
  useLanguage(); // FTU-1235 / FTU-1233: every row and button is in both languages
  // FTU-1235 (fix queue 12-03): a newcomer from Facebook doesn't know what a Helpr is, so the sheet says it first.
  const rows = [{ title: t("sf.hl.whoTitle"), line: t("sf.hl.whoLine") }, ...HELPR_LIST_KEYS.map((k) => ({ title: t(k.title), line: t(k.line) }))];
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="bottom" floor={!webDesktop} onOpenAutoFocus={focusSheetItself}
        className={`bg-premium-page max-h-[90dvh] overflow-y-auto ${webDesktop ? "sm:max-w-[520px]" : ""}`} data-helpr-explain="">
        <SheetHero title={t("sf.hl.sheetTitle")} />
        <dl className="mt-2 space-y-3">
          {rows.map((r) => (
            <div key={r.title}>
              <dt className="text-ds-15 font-semibold">{r.title}</dt>
              <dd className="text-ds-14 text-muted-foreground">{r.line}</dd>
            </div>
          ))}
        </dl>
        <SheetFooter className="mt-4">
          <SheetSecondaryAction onClick={onClose}>{t("sf.hl.notNow")}</SheetSecondaryAction>
          <SheetPrimaryAction onClick={() => { onClose(); navigate(sellForMePostJobPath()); }}>{t("sf.hl.continue")}</SheetPrimaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
