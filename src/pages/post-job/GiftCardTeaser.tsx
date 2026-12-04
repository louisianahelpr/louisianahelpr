import { useState } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { safeStorage } from "@/lib/safeStorage";
import { GIFT_RECEIVED_HREF } from "@/pages/profile/giftCards/useShowReceivedGifts";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import "@/lib/i18n/enPostJob";
import { wordInLang } from "@/lib/i18n/inLang";

interface GiftCardTeaserProps {
  /** The viewer — dismissal is remembered per user on this device. */
  userId: string;
  /** Ids of the spendable gift cards (useSpendableGiftCards), sorted. */
  ids: string[];
  /**
   * JOB-090 (audit 12-03): the one gift, when it is already claimed by this user, so the banner can put it on THIS
   * post instead of sending the poster away to the gifts page. Null with several gifts or an unclaimed one (the
   * post-job apply refuses an unclaimed gift until it is claimed on the gift tab).
   */
  useHereId?: string | null;
  /** Adds `gift_card=<id>` to the post's URL (the banner then hides itself and the budget shows the gift). */
  onUseHere?: (id: string) => void;
}

/** One key per user; the value is the set of gift ids that was dismissed. */
export const giftBannerDismissKey = (userId: string) => `helpr_gift_banner_dismissed_${userId}`;

/**
 * Gift card banner — rendered only when this user is actually holding a gift
 * card they can spend.
 *
 * It sits at the top of Post a Job's entry screen, where the gift gets spent
 * (owner, 2026-10-01: off /home, onto Post a Job, with an X to dismiss it).
 * It used to ride at the head of the /home feed.
 *
 * The X is per viewer and per SET of gifts: the stored value is the sorted
 * ids that were showing when it was dismissed, so a NEW gift (a different
 * set) brings the banner back, while the same gifts stay dismissed.
 * safeStorage wraps every localStorage read and write in try/catch.
 *
 * "See them" goes to the gift card tab's received cards (GIFT_RECEIVED_HREF, scrolled past the send form, audit
 * 2026-10-29 A2-C26), not straight into a post with the
 * gift applied: the count includes gifts sent to this user's email that are
 * not yet claimed (recipient_id null), which the post-job gift apply refuses
 * until claimed. The gift tab is where a gift is claimed and "Use This Gift"
 * starts a post with it.
 */
const GiftCardTeaser = ({ userId, ids, useHereId = null, onUseHere }: GiftCardTeaserProps) => {
  const signature = ids.join(",");
  const [dismissed, setDismissed] = useState<string | null>(() =>
    safeStorage.getItem(giftBannerDismissKey(userId)),
  );
  const count = ids.length;
  if (count <= 0 || dismissed === signature) return null;

  const dismiss = () => {
    safeStorage.setItem(giftBannerDismissKey(userId), signature);
    setDismissed(signature);
  };

  return (
    <div
      // Spec v2 rebuild (audit 2026-10-21): a hint row on --subtle with an
      // olive link, not a green box (green is not in the palette).
      className="rounded-[20px] bg-muted p-3 pl-4 flex items-start gap-2"
    >
      <div className="flex-1 min-w-0">
        <p
          className="font-sans font-semibold text-ds-14 text-foreground"
        >
          {/* Design audit r2 #37: in the reader's language. */}
          {wordInLang(count > 1 ? "postJob.gift.many" : "postJob.gift.one", `${count} Helpr gift card${count > 1 ? "s" : ""} waiting for you`, { n: count })}
        </p>
        <p
          className="font-sans text-ds-13 mt-0.5 text-muted-foreground"
        >
          {wordInLang("postJob.gift.ready", "Ready to spend on your next job ·")}{" "}
          {count === 1 && useHereId && onUseHere ? (
            <InlineTextButton onClick={() => onUseHere(useHereId)} className="font-bold" style={{ color: "hsl(var(--bark))" }} data-gift-use-here="">
              {wordInLang("postJob.gift.useHere", "Use it on this job")}
            </InlineTextButton>
          ) : (
            <Link to={GIFT_RECEIVED_HREF} className="font-bold" style={{ color: "hsl(var(--bark))" }}>
              {count > 1 ? wordInLang("postJob.gift.seeThem", "See them") : wordInLang("postJob.gift.seeIt", "See it")}
            </Link>
          )}
        </p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="iconCompact"
        onClick={dismiss}
        aria-label={wordInLang("postJob.gift.dismiss", "Dismiss")}
        className="shrink-0 -mr-2 -my-2 ctl-exit [&_svg]:size-4"
        style={{ color: "hsl(var(--muted-foreground))" }}
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </Button>
    </div>
  );
};

export default GiftCardTeaser;
