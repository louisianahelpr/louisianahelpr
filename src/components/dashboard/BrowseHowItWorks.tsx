import { useState } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { safeStorage } from "@/lib/safeStorage";
import { helpTopicSlug } from "@/lib/helpSuggestions";
import { wordInLang } from "@/lib/i18n/inLang";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../supabase/functions/_shared/escrowTiming";

/** Per account (a guest shares one device key); dismissed once, gone for good on this device. */
export const browseHowItWorksKey = (userId: string | null | undefined) => `helpr_browse_how_it_works_${userId ?? "guest"}`;

/** "/help#faq-finding-work": the Help center's Finding Work topic. */
export const BROWSE_HOW_IT_WORKS_HREF = `/help#faq-${helpTopicSlug("Finding Work")}`;

/** The one sentence, also shown above Apply the first time (the finding's own words). */
function applyFlowSentence(): string {
  const days = STANDARD_PAYOUT_DAYS_AFTER_APPROVAL;
  return wordInLang("jh.howItWorks", `Apply free. If you're picked, you accept the offer, do the job, and get paid ${days} days after it's approved.`, { days });
}

/**
 * FTU-0349: nothing on Browse said applying is free, that the poster picks one person, that being picked is an offer
 * you accept, or when pay arrives. One quiet line above the first card, with a link to Help and an X, shown until it
 * is dismissed. Never an ID or profile nudge.
 */
export function BrowseHowItWorks({ userId }: { userId: string | null | undefined }) {
  const key = browseHowItWorksKey(userId);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  if (dismissedKey === key || safeStorage.getItem(key) === "1") return null;
  const dismiss = () => {
    safeStorage.setItem(key, "1");
    setDismissedKey(key);
  };
  return (
    <div data-browse-how-it-works="" className="mx-0 lg:mx-4 mt-2 flex items-start gap-2 rounded-ds-md border border-border/60 bg-card px-3 py-2">
      <p className="flex-1 font-sans text-ds-13 text-muted-foreground">
        {applyFlowSentence()}{" "}
        <Link to={BROWSE_HOW_IT_WORKS_HREF} className="font-medium text-foreground underline underline-offset-2">
          {wordInLang("jh.howItWorksLink", "How it works")}
        </Link>
      </p>
      <Button
        type="button"
        variant="ghost"
        size="iconCompact"
        onClick={dismiss}
        aria-label={wordInLang("jh.howItWorksHide", "Hide this tip")}
        className="-my-2 -mr-2 shrink-0 text-muted-foreground"
      >
        <X className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  );
}
