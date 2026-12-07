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
import "@/lib/i18n/enSellForm";

export const HELPR_LIST_ROWS: readonly { title: string; line: string }[] = [
  { title: "What the Helpr does", line: "Comes to you and helps take the photos and write the listings." },
  // Audit 11-10 F325 (owner POST-H3, 10-31): the Helpr writes the listings in the app for the seller's account and the
  // seller approves each before it goes on sale (SELL_FOR_ME_NO_ACCOUNT_LINE says the same in the job). No login is shared.
  { title: "What you do", line: "Be there, and approve each listing before it goes on sale. The Helpr writes them in the app for you; they never need your password." },
  { title: "What you pay", line: "You set a price for the Helpr's time, like any job, and see the total before you pay. The Helpr gets that price, not a share of your sales." },
  { title: "Who keeps the sale money", line: "You keep the whole price of what sells." },
  { title: "What doesn't sell", line: "It stays yours. You can lower the price, give it away free or book a haul-away." },
];

export function HelprListExplainSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const webDesktop = useIsWebDesktop();
  const navigate = useNavigate();
  useLanguage(); // FTU-1235: the name, the title and the "Who helps" row are in both languages
  // FTU-1235 (fix queue 12-03): a newcomer from Facebook doesn't know what a Helpr is, so the sheet says it first.
  const rows = [{ title: t("sf.hl.whoTitle"), line: t("sf.hl.whoLine") }, ...HELPR_LIST_ROWS];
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
          <SheetSecondaryAction onClick={onClose}>Not now</SheetSecondaryAction>
          <SheetPrimaryAction onClick={() => { onClose(); navigate(sellForMePostJobPath()); }}>Continue</SheetPrimaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
