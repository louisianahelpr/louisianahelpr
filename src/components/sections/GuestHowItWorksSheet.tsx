import { Sheet, SheetContent, SheetHero } from "@/components/ui/sheet";
import { t, useLanguage } from "@/lib/i18n/language";
import { useCloseOnBack } from "@/hooks/useCloseOnBack";
import { GuestHowItWorks } from "./GuestHowItWorks";
import "@/lib/i18n/enLanding";
import "@/lib/i18n/enPublic";

/** Owner 12-21 (quiet list): "How it works" opens this sheet; its words are GuestHowItWorks'. Lazy, from GuestFootRow. */
export function GuestHowItWorksSheet({ at, open, onOpenChange }: { at: "jobs" | "declutter"; open: boolean; onOpenChange: (open: boolean) => void }) {
  useLanguage();
  useCloseOnBack(open, () => onOpenChange(false)); // DBR-07: Back closes the sheet, it never leaves the page
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" data-guest-how-sheet="">
        <SheetHero title={t("landing.how.title")} />
        <GuestHowItWorks at={at} />
      </SheetContent>
    </Sheet>
  );
}
