import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";
import { StatusPill } from "./StatusPill";
import { formatShortDate, formatPriceExact } from "@/lib/format";
import type { GiftCardRow } from "./types";
import { isSplitLeftover } from "./giftSplit";
import { FORMER_MEMBER_LABEL } from "@/lib/deletedPerson";
import { formatName } from "@/lib/utils";
import { GiftCardPreview } from "./GiftCardPreview";
import { storedGiftDesign } from "./giftCardDesigns";
import { isUnpaidCheckout } from "./unpaidCheckout";

// ─── Credit card ──────────────────────────────────────────────────────────────
export function CreditCard({
  credit,
  onRedeem,
  onShop,
  onClaim,
  claiming = false,
  currentUserId,
  perspective = "received",
  split,
  onResend,
  resending = false,
}: {
  credit: GiftCardRow;
  onRedeem?: (id: string) => void;
  /** DEC-138: a spendable gift also works at Declutter checkout. */
  onShop?: () => void;
  /** Bind an emailed-but-unclaimed gift to this account. */
  onClaim?: (token: string) => void;
  claiming?: boolean;
  /** The signed-in user, so redeemability can check OWNERSHIP like the server does. */
  currentUserId?: string | null;
  /** "received" shows who it's from; "sent" shows who it went to. */
  perspective?: "received" | "sent";
  /** FTU-1383: on a partly used gift, what it spent and what its leftover rows still hold, in cents. */
  split?: { usedCents: number; leftCents: number } | null;
  /** FTU-0680: re-send the claim email of a gift nobody has claimed yet (sender's list only). */
  onResend?: (id: string) => void;
  resending?: boolean;
}) {
  // AL-011: format the NAME, never the fallback ("A neighbor" split to "from A").
  // Q369: a NULL donor_id is a donor who deleted their account.
  // A3-C17: "First L." (formatName), the way the preview and the gift
  // notification name the sender, not the first word alone.
  const donorFirst = credit.donor_id
    ? formatName(credit.donor?.full_name, wordInLang("gc.aNeighbor", "a neighbor"))
    : wordInLang("gc.aFormerMember", `a ${FORMER_MEMBER_LABEL.toLowerCase()}`);
  // FTU-0663: a member picked by name (recipient_label) or a claimed gift (recipient_id) is named "First L.", never
  // by an email the sender may never have typed. Only a typed, unclaimed gift shows the address the sender typed.
  const yourRecipient = wordInLang("gc.yourRecipient", "your recipient");
  const sentTo = credit.recipient_label
    ? credit.recipient_label
    : credit.recipient_id
      ? formatName(credit.recipient?.full_name, "") || yourRecipient
      : credit.recipient_email ?? yourRecipient;
  const subline =
    perspective === "sent"
      ? wordInLang("gc.toWho", `to ${sentTo}`, { who: sentTo })
      : wordInLang("gc.fromWho", `from ${donorFirst}`, { who: donorFirst });
  // V-345: a checkout that closed unpaid is "Not paid", never "Expired" (gift cards never expire).
  const unpaid = isUnpaidCheckout(credit);

  // Gift cards never expire (MON-1123-01, migration 20261123090716: no
  // default, trg_gift_cards_never_expire keeps expires_at NULL; La. R.S.
  // 51:1423). The date checks stay so a row that somehow carried a past date
  // reads the way `redeem_gift_card` would treat it: the pill, the date line
  // and the button all agree.
  const parsedExpiry = credit.expires_at ? new Date(credit.expires_at) : null;
  const expiresAt = parsedExpiry && !isNaN(parsedExpiry.getTime()) ? parsedExpiry : null;
  const isExpired = expiresAt !== null && expiresAt.getTime() < Date.now();
  // Directed gifts are redeemable while in the "sent" (paid, unredeemed) state;
  // the legacy pool used "available". Accept either so the button surfaces
  // correctly during the model transition.
  const spendableStatus = credit.status === "sent" || credit.status === "available";
  // The FUNDING gate. `redeem_gift_card` refuses anything that is not 'paid',
  // and `revoke_gift_card_for_refund` revokes a refunded/charged-back donation
  // by setting payment_status='refunded' while deliberately leaving `status`
  // alone — so a revoked gift still reads 'sent' and, without this, still
  // rendered "Ready to use" with a live button.
  const isFunded = credit.payment_status === "paid";
  // The OWNERSHIP gate. `redeem_gift_card` raises 42501 unless recipient_id IS
  // the caller. A gift that reached this list by the RLS email clause but was
  // never claimed has recipient_id = null and would be refused.
  const isMine = !!currentUserId && credit.recipient_id === currentUserId;
  // Funded, live, addressed to me — but never bound to my account. That is not
  // a dead gift, it is an unclaimed one, and it is one tap from working. Before
  // this, the card offered "Use this gift", sent the user through the whole
  // post-a-job form, and only at checkout said the gift "may already be used,
  // expired, or sent to a different account" — none of which was true.
  // Scoped to the RECEIVED perspective. On the donor's "Gift cards you've sent"
  // list the same row is unbound too, and without this the pill would tell the
  // SENDER to "Claim it" — a gift they bought for somebody else.
  const needsClaim =
    perspective === "received" &&
    !isExpired && isFunded && spendableStatus && !credit.recipient_id && !!credit.claim_token;
  // FTU-0680: on the sender's list, a live gift says whether it was claimed ("Used" stays "redeemed").
  const sentLive = perspective === "sent" && !isExpired && isFunded && spendableStatus;
  const effectiveStatus = unpaid
    ? "unpaid"
    : isExpired
    ? "expired"
    : credit.payment_status === "pending" && spendableStatus
      ? "processing"
      : !isFunded && spendableStatus
      ? "refunded"
      : needsClaim
        ? "unclaimed"
        : sentLive
          ? credit.recipient_id ? "sentClaimed" : "sentUnclaimed"
          : credit.status;
  // All four conditions the server checks, in the same order. Anything less
  // offers a button that is going to be refused.
  const redeemable = !isExpired && isFunded && isMine && spendableStatus;
  // Moot once the money is spent, and never said of a card whose purchase was
  // refunded or never paid. No date = "Never expires", said on the card.
  const showExpiry = isFunded && credit.status !== "redeemed";
  // FTU-1350: the card the sender picked reaches the recipient. Received cards show it on top.
  const picked = perspective === "received" ? storedGiftDesign(credit.occasion, credit.design_id) : null;
  return (
    // Spec v2 rebuild (audit 2026-10-21): the one card (white, 20px, 1px
    // line border). The amount is money, so it is rust; no green box.
    <div className="rounded-[20px] border border-border bg-card p-4">
      {picked && (
        <div className="mb-3 max-w-[320px]">
          <GiftCardPreview
            compact
            design={picked.design}
            amount={Number(credit.amount)}
            senderName={donorFirst}
            occasionLabel={wordInLang(`gc.occ.${picked.occasion.id}`, picked.occasion.label)}
          />
        </div>
      )}
      <div className="flex items-start justify-between gap-2 mb-2">
        <div>
          <p
            className="font-sans font-bold leading-tight text-ds-22 tabular-nums"
            style={{ color: unpaid || isExpired ? "hsl(var(--muted-foreground))" : "hsl(var(--accent-ink))", letterSpacing: "-0.02em" }}
          >
            {/* Deep audit 1122 #4: a balance is real money, so it shows its cents ($20.85, never $21). */}
            ${formatPriceExact(Number(credit.amount))}
          </p>
          <p
            className="font-sans mt-0.5 text-ds-12 text-muted-foreground"
          >
            {subline}
          </p>
          {/* FTU-1383: a partial use splits the gift in two; each half says how it links to the other. */}
          {perspective === "received" && isSplitLeftover(credit) && (
            <p className="font-sans mt-0.5 text-ds-12 text-muted-foreground" data-gift-leftover="">
              {wordInLang("gc.leftOverFrom", `Left over from a gift card ${donorFirst} sent. The rest paid for a job or purchase.`, { who: donorFirst })}
            </p>
          )}
          {perspective === "received" && !!split && split.leftCents > 0 && (
            <p className="font-sans mt-0.5 text-ds-12 text-muted-foreground" data-gift-used-left="">
              {(() => {
                const used = `$${formatPriceExact(split.usedCents / 100)}`;
                const left = `$${formatPriceExact(split.leftCents / 100)}`;
                return wordInLang("gc.usedLeft", `${used} used · ${left} left`, { used, left });
              })()}
            </p>
          )}
        </div>
        <StatusPill status={effectiveStatus} />
      </div>

      {unpaid && (
        <p className="font-sans text-ds-12 mb-2 text-muted-foreground" data-gift-unpaid="">
          {wordInLang("gc.unpaidNote", "Checkout wasn't finished, so nothing was charged.")}
        </p>
      )}

      {showExpiry && (
        <p
          className="font-sans text-ds-12 mb-2"
          style={{ color: isExpired ? "hsl(var(--alert-ink))" : "hsl(var(--muted-foreground))" }}
        >
          {expiresAt === null ? wordInLang("gc.neverExpires", "Never expires") : isExpired
            ? wordInLang("gc.expiredOn", `Expired ${formatShortDate(expiresAt)}`, { date: formatShortDate(expiresAt) })
            : wordInLang("gc.expiresOn", `Expires ${formatShortDate(expiresAt)}`, { date: formatShortDate(expiresAt) })}
        </p>
      )}

      {credit.message && (
        <p
          className="font-sans text-ds-13 leading-relaxed mb-3"
          style={{ color: "hsl(var(--ink-deep) / 0.75)" }}
        >
          "{credit.message}"
        </p>
      )}

      {onRedeem && redeemable && (
        <Button
          size="sm"
          onClick={() => onRedeem(credit.id)}
          variant="primary"
          className="w-full rounded-full font-sans font-semibold text-ds-13"
        >
          {wordInLang("gc.use", "Use this gift")}
        </Button>
      )}

      {onShop && redeemable && (
        <>
          <Button
            size="sm"
            onClick={onShop}
            variant="outline"
            className="mt-2 w-full rounded-full font-sans font-semibold text-ds-13"
          >
            {wordInLang("gc.shopDeclutter", "Shop Declutter")}
          </Button>
          <p className="font-sans mt-2 text-ds-12 text-muted-foreground">
            {wordInLang("gc.atCheckout", "At Declutter checkout, pick Use my gift card.")}
          </p>
        </>
      )}

      {onResend && effectiveStatus === "sentUnclaimed" && (
        <Button
          size="sm"
          disabled={resending}
          onClick={() => onResend(credit.id)}
          variant="outline"
          className="w-full rounded-full font-sans font-semibold text-ds-13"
        >
          {resending ? wordInLang("gc.resending", "Sending…") : wordInLang("gc.resend", "Send the email again")}
        </Button>
      )}

      {onClaim && needsClaim && credit.claim_token && (
        <Button
          size="sm"
          disabled={claiming}
          onClick={() => onClaim(credit.claim_token as string)}
          variant="primary"
          className="w-full rounded-full font-sans font-semibold text-ds-13"
        >
          {claiming ? wordInLang("gc.claiming", "Claiming…") : wordInLang("gc.claim", "Claim this gift")}
        </Button>
      )}
    </div>
  );
}
