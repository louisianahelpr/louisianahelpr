import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { t, useLanguage } from "@/lib/i18n/language";
import { GuestHowItWorks } from "./GuestHowItWorks";
import "@/lib/i18n/enLanding";
import "@/lib/i18n/enPublic";

/** Owner 12-21 (quiet list): "How it works" opens this sheet; its words are GuestHowItWorks'. Lazy, from GuestFootRow. */
export function GuestHowItWorksSheet({ at, open, onOpenChange }: { at: "jobs" | "declutter"; open: boolean; onOpenChange: (open: boolean) => void }) {
  useLanguage();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" data-guest-how-sheet="">
        <SheetTitle className="pr-12 font-sans text-ds-20 font-bold">{t("landing.how.title")}</SheetTitle>
        <GuestHowItWorks at={at} />
      </SheetContent>
    </Sheet>
  );
}
