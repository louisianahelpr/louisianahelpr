import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import { safeStorage } from "@/lib/safeStorage";
import { wordInLang } from "@/lib/i18n/inLang";
import { useAgeGate } from "@/hooks/useAgeGate";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { applyHowSentence } from "@/components/dashboard/applyConfirmDialog/applyHowLine";
import { helpTopicSlug } from "@/lib/helpSuggestions";

/** Per-account key: hiding it on one account never hides it for another on the same phone. */
const browseIntroHiddenKey = (userId: string | null | undefined) => `lh.browseIntroHidden.${userId ?? "guest"}`;

/**
 * V-099 + FTU-0349 (fix queue 1203): the Jobs Browse list opened straight into other people's jobs. Nothing said what
 * the page is for, that you can post your own, that applying is free, or what happens after you apply. One short
 * strip above the first card says both, with "How it works" (the Help page's Finding Work topic, which covers applying) and "Post a job", until the member hides
 * it (stored per account). It never asks for an ID or a profile step.
 */
export function BrowseIntroStrip({ userId }: { userId?: string | null }) {
  const key = browseIntroHiddenKey(userId);
  const [hidden, setHidden] = useState(() => safeStorage.getItem(key) === "1");
  const navigate = useNavigate();
  const { gate, gatedProps } = useAgeGate();
  if (hidden) return null;
  return (
    <div data-browse-intro="" className="relative mx-0 lg:mx-4 mt-1 lg:mt-3 rounded-ds-md border border-border bg-card px-3 py-2.5 pr-11">
      <p className="text-ds-14 font-semibold text-foreground">
        {wordInLang("jh.browseIntro.lead", "Get paid for odd jobs near you, or hire a local hand for yours.")}
      </p>
      <p className="mt-0.5 text-ds-13 text-muted-foreground">
        {applyHowSentence()}
      </p>
      <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-ds-13 font-semibold">
        <Link to={`/help#faq-${helpTopicSlug("Finding Work")}`} className="link-standard text-primary">
          {wordInLang("jh.browseIntro.howLink", "How it works")}
        </Link>
        <InlineTextButton className="text-primary" onClick={gate("post", () => navigate("/post-job"))} {...gatedProps("post")}>
          {wordInLang("jh.browseIntro.post", "Post a job")}
        </InlineTextButton>
      </p>
      <button
        type="button"
        aria-label={wordInLang("jh.browseIntro.hide", "Hide this")}
        className="absolute right-1 top-1 inline-flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-[hsl(var(--ring))]"
        onClick={() => {
          safeStorage.setItem(key, "1");
          setHidden(true);
        }}
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
