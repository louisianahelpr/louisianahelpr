/**
 * Board 163: leave a review after a Declutter sale, both ways (spec v2 §9.32).
 * The order card shows "Leave a review"; the sheet asks "How was buying from
 * Lexi?" (or "selling to Tommy?"), olive stars, a few optional words.
 *
 * Truth calls (board vs live rules):
 *  - The board's quick chips (Q2265, migration 20261021023530): a fixed list
 *    per side (src/lib/declutter/reviewTags.ts = declutter_review_tags_for),
 *    stored with the review and shown under the same blind rule.
 *  - Reviews show once both sides review, or 14 days after the handover
 *    (declutter_visible_reviews), not the board's 7.
 *  - The other person's first name comes from their public profile; without
 *    one it reads "the seller" / "the buyer", never a pronoun.
 * Stars are olive (spec §1.1: rust is money only): the same --primary as
 * src/lib/starColor.ts on the shell branch.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StarRow } from "@/components/reviewPanel/StarRow";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction } from "@/components/ui/sheet";
import UserAvatar from "@/components/UserAvatar";
import { fetchBothReviewed, fetchIReviewed, fetchMyHandover, leaveReview } from "@/lib/declutter/handover";
import { useOrderOtherPerson } from "./useOrderOtherPerson";
import { rememberReviewed, rememberedReviewed } from "./useFoldableSales";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { reviewTagChoices, reviewTagLabel } from "@/lib/declutter/reviewTags";
import { fetchRefundRequestView, refundedInFull, refundHoldsTheItem, type RefundRequestView } from "@/lib/declutter/refundRequests";
import { clearReviewPrompt, reviewPromptWaiting } from "@/lib/declutter/reviewPrompt";
import { focusSheetItself } from "./focusSheetItself";
import { useBuyerCheckWindow } from "./BuyerCheckWindow";
import { useFeature } from "@/hooks/useFeature";
import { Textarea } from "@/components/ui/textarea";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { askForRefund } from "@/lib/declutter/askRefundEvent";
import { getLang, t, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclReview";

/**
 * Fix queue 12-03, Q4-34. DEC-503: every word in the reader's language (dcr.*). DEC-505: the stars say what they mean,
 * Send says why it can't go yet, and the sheet says a sent review can't change and the day it shows. DEC-497: reviews
 * close 14 days after the handover, the day they go public (declutter_leave_review refuses after that). DEC-504 /
 * FTU-0822 / FTU-1157: while the buyer's 24 hours to check run, "Leave a review" is the quiet button and the sheet says
 * the refund ask is still open; at 1 or 2 stars it points to the refund first. DEC-496: a "You have a new review"
 * notice links here with &review=1, which opens the sheet.
 */
export const REVIEW_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const dayWords = (iso: string) =>
  new Date(iso).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });
/** The notice's link (DEC-496): /declutter?tab=...&order=<this order>&review=1. */
function linkedToReview(orderId: string): boolean {
  if (typeof window === "undefined") return false;
  const p = new URLSearchParams(window.location.search);
  return p.get("order") === orderId && p.get("review") === "1";
}

/**
 * Deep audit 2026-10-28 SH-4 (#16): "Leave a review" came back after a reload (the sent state lived only in the
 * component) and reopened an empty form that failed with already_reviewed. The server has no read of "did I review
 * this order" for members yet (declutter_reviews is service-role only), so this device remembers each order it saw
 * reviewed (a send, or the server's already_reviewed); another device still learns it on its first try.
 */

/**
 * Audit 1028 part 2, D2-15: a solid "Leave a review" under an open refund request pulled the eye from the refund
 * itself. Audit 11-10 F381/F395: an outline button still offered a review of a sale whose refund was not settled, so
 * while a request is open or offered (still being worked out) no review is asked for; it comes back once the request
 * is settled and the order still stands. The refund panel's own read (same key, same fetch, so one request on the
 * wire), only when the card shows the refund panel.
 * Audit BUY-31: while the item is going back, with Louisiana Helpr, or under an open problem, no review is asked for.
 * It comes back when that ends and the order still stands.
 */
const REFUND_STILL_OPEN: ReadonlySet<string> = new Set(["open", "offered"]);
const refundStillOpen = (v: RefundRequestView | undefined) => !!v?.request && REFUND_STILL_OPEN.has(v.request.status);

export function DeclutterReviewForm({ orderId, side, userId, refundPanel = false, problemOpen = false, free = false, handover: way = null }: {
  orderId: string;
  side: "buyer" | "seller";
  userId: string;
  /** The card shows the refund panel for this order (its switch is on and the order has items). */
  refundPanel?: boolean;
  /** An open problem on this order (BUY-31). */
  problemOpen?: boolean;
  /** DEC-512: no items were paid for (a free claim), so no price chip and "getting this" wording. */
  free?: boolean;
  /** DEC-512: how the order changes hands, so the chips fit it. */
  handover?: string | null;
}) {
  useLanguage();
  // Audit 11-10 F376: while the buyer's 24 hours to check it run, the refund ask or "Report a problem" is the main move
  // and the review is the second button. FTU-0822 / FTU-1157: whatever the refund switch says (it is on in prod).
  const refundSwitch = useFeature("declutter_refund_requests");
  const checkEnds = useBuyerCheckWindow(orderId, side === "buyer");
  const checkOpen = !!checkEnds;
  // DEC-505 / DEC-497: the handover day (the same row and key the card reads) gives the day reviews show and close.
  const handover = useQuery({ queryKey: ["declutter", "handover", orderId], queryFn: () => fetchMyHandover(orderId) });
  const handedAt = handover.data?.confirmed_at ? Date.parse(handover.data.confirmed_at) : NaN;
  const showsOn = Number.isFinite(handedAt) ? new Date(handedAt + REVIEW_WINDOW_MS).toISOString() : null;
  const closed = !!showsOn && Date.parse(showsOn) <= Date.now();
  const refund = useQuery({
    queryKey: ["declutter", "refund-request", orderId],
    queryFn: () => fetchRefundRequestView(orderId),
    enabled: refundPanel,
  });
  const qc = useQueryClient();
  // UX-7: right after this buyer's "I got it" the sheet opens by itself (src/lib/declutter/reviewPrompt.ts).
  const [open, setOpen] = useState(() => !rememberedReviewed(orderId, side) && ((side === "buyer" && reviewPromptWaiting(orderId)) || linkedToReview(orderId)));
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [sent, setSent] = useState(() => rememberedReviewed(orderId, side));
  // A3-76: the server's answer, so a second device does not offer the form again and fail only after it is filled.
  const mine = useQuery({ queryKey: ["declutter", "i-reviewed", orderId], queryFn: () => fetchIReviewed(orderId), enabled: !sent });
  useEffect(() => {
    if (mine.data === true) { rememberReviewed(orderId, side); setSent(true); setOpen(false); }
  }, [mine.data, orderId, side]);
  // DEC-505: once the other side has reviewed too, both reviews are already up (declutter_visible_reviews), so the sent
  // line says so instead of naming a later day.
  const both = useQuery({ queryKey: ["declutter", "both-reviewed", orderId], queryFn: () => fetchBothReviewed(orderId), enabled: sent && !closed });
  const { otherId, name, avatarUrl, who, loaded } = useOrderOtherPerson(orderId, userId, side);
  const send = useMutation({
    mutationFn: (args: { stars: number; comment: string | null; tags: string[] }) => leaveReview(orderId, args.stars, args.comment, args.tags),
    onSuccess: (r) => {
      rememberReviewed(orderId, side);
      setSent(true);
      setOpen(false);
      toast(r.tagsDropped ? t("dcr.thanksNoTags") : t("dcr.thanks"));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => {
      // Reviewed before (another device, or before a reload): the card stops offering it.
      if ((err as { message?: unknown })?.message === "already_reviewed") {
        rememberReviewed(orderId, side);
        setSent(true);
        setOpen(false);
      }
      toast.error(declutterErrorMessage(err));
    },
  });

  useEffect(() => {
    if (open || sent) clearReviewPrompt(orderId);
  }, [open, sent, orderId]);

  // DEC-511: the other person deleted their account (the read has answered and found nobody): nobody would read it.
  if (!sent && !closed && loaded && !otherId) {
    return <p className="text-ds-13 text-muted-foreground" data-review-gone="">{t("dcr.gone")}</p>;
  }
  if (sent) {
    const words = closed || both.data === true ? t("dcr.up") : showsOn ? t("dcr.sent", { date: dayWords(showsOn), who }) : t("dcr.sentNoDate", { who });
    return <p className="text-ds-13 text-muted-foreground" data-review-sent="">{words}</p>;
  }
  // NIGHT-SELL-soldstates-7: a sale refunded in full was undone, so the card asks for no review.
  if (problemOpen || refundStillOpen(refund.data) || refundHoldsTheItem(refund.data?.request?.status) || refundedInFull(refund.data)) return null;
  // DEC-497: the window closed with the handover's 14 days; the card says so in place of the button.
  if (closed) return <p className="text-ds-13 text-muted-foreground" data-review-closed="">{t("dcr.closed")}</p>;
  // DEC-504: until when this buyer can still ask for their money back (the refund panel's own read, else the 24-hour
  // check when the refund switch is off). A free item (no refund panel while the switch is on) has nothing to ask.
  const refundUntil = side !== "buyer" ? null
    : refundPanel ? (refund.data?.can_ask ? refund.data.window_ends_at ?? checkEnds : null)
    : refundSwitch ? null : checkEnds;
  const low = stars > 0 && stars <= 2;
  const sendIt = () => {
    // DEC-505: Send stays tappable and says why it can't go yet.
    if (stars === 0) { toast(t("dcr.tapFirst")); return; }
    send.mutate({ stars, comment: comment.trim() || null, tags });
  };
  return (
    <>
      {/* Full width on a phone; from sm it sizes to its words like the card's other buttons (deep audit #51: a ~1100px bar at 1440).
          FTU-0822 / FTU-1157: while the 24 hours to check run, it is the quiet button. */}
      <Button type="button" variant={checkOpen ? "outline" : "default"} size={checkOpen ? "sm" : "default"} className="w-full sm:w-auto" onClick={() => setOpen(true)} data-review-open="">
        {t("dcr.leave")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" floor onOpenAutoFocus={focusSheetItself} className="max-h-[90dvh] overflow-y-auto" data-review-sheet="">
          <SheetHero title={t("dcr.leave")} />
          <div className="flex flex-col items-center gap-3 pt-1 text-center">
            {otherId && <UserAvatar userId={otherId} src={avatarUrl} name={name ?? who} pixelSize={56} className="h-14 w-14" />}
            <p className="text-ds-20 font-bold leading-snug [overflow-wrap:anywhere]">
              {t(free ? (side === "buyer" ? "dcr.howGetting" : "dcr.howGiving") : side === "buyer" ? "dcr.howBuying" : "dcr.howSelling", { who })}
            </p>
            <StarRow value={stars} onChange={setStars} label={t("dcr.stars")} />
            {/* DEC-505: what the stars mean, then the word for the pick. */}
            <p className="text-ds-13 text-muted-foreground" aria-live="polite" data-review-star-words="">
              {stars === 0 ? t("dcr.tapStar") : t(`dcr.star.${stars}` as MsgKey)}
            </p>
            {refundUntil && (low ? (
              <div className="w-full space-y-2 rounded-xl border border-border bg-muted/40 p-3 text-left" data-review-refund-first="">
                <p className="text-ds-14">{t("dcr.wrongWithIt", { who, when: orderWhen(refundUntil) })}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => { setOpen(false); askForRefund(orderId); }}>
                  {t("dcr.askRefund")}
                </Button>
              </div>
            ) : (
              <p className="text-ds-13 text-muted-foreground" data-review-still-checking="">{t("dcr.stillChecking", { when: orderWhen(refundUntil) })}</p>
            ))}
          </div>
          {/* Board 163: quick tags, this side's fixed list, on the shared ToggleChip (Q2709); a long phrase may wrap. */}
          <div role="group" aria-label={t("dcr.tags")} className="flex flex-wrap justify-center gap-2 pt-4" data-review-tags="">
            {reviewTagChoices(side, { free, handover: way }).map(([tag, label]) => {
              // DEC-503: the tag in the reader's language.
              const on = tags.includes(tag);
              return (
                <ToggleChip key={tag} pressed={on} wrap onClick={() => setTags((t) => (on ? t.filter((x) => x !== tag) : [...t, tag]))}>
                  {reviewTagLabel(tag) ?? label}
                </ToggleChip>
              );
            })}
          </div>
          <div className="space-y-2 pt-4">
            <label htmlFor={`dcl-review-${orderId}`} className="block text-ds-15 font-semibold">
              {t("dcr.words")} <span className="font-normal text-muted-foreground">{t("dcr.optional")}</span>
            </label>
            <Textarea
              id={`dcl-review-${orderId}`}
              className="w-full min-w-0 rounded-2xl border border-input bg-card px-4 py-3 text-ds-15 placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              maxLength={1000}
              rows={3}
              value={comment}
              placeholder={t("dcr.placeholder")}
              onChange={(e) => setComment(e.target.value)}
            />
            <p className="text-ds-13 text-muted-foreground" data-review-cant-change="">
              {showsOn ? t("dcr.cantChange", { who, date: dayWords(showsOn) }) : t("dcr.cantChangeNoDate", { who })}
            </p>
          </div>
          <SheetFooter>
            <SheetPrimaryAction disabled={send.isPending} onClick={sendIt}>
              {t("dcr.send")}
            </SheetPrimaryAction>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  );
}
