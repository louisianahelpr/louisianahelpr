import { useNavigate } from "react-router-dom";
import { ChevronRight, Lock } from "lucide-react";
import { formatCents } from "@/components/profile/earningsTab/earningsTabHelpers";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../../supabase/functions/_shared/escrowTiming";
import { getLang, t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyTiles";
import type { HomeMoney } from "./homeMoney";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { GlassTileButton } from "@/components/ui/GlassTileButton";
import { MoneyTilesLoading, keepMoneyTileHeight } from "./MoneyTilesLoading";

/** "Fri, Oct 23": the day the approved money reaches the member's wallet, in Louisiana time like every other pay day. */
const walletDay = (iso: string) => new Date(iso).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });

/** One sale's name: its item, "Desk and 2 more" in the member's language, or "your Declutter sale" when unnamed. */
function oneSaleName(titles: string[]): string {
  if (titles.length === 0) return t("mt.yourSale");
  return titles.length === 1 ? titles[0] : t("mt.saleItemsMore", { item: titles[0], n: titles.length - 1 });
}

/**
 * Board 51/7 caption under "Coming to you", always TRUE (lh-money-escrow review, 2026-10-20):
 *  - no payout account: the money cannot move until there is one, so say that;
 *  - a row past its date (no account, a payout hold): never a past date, just that it is not sent yet;
 *  - else the REAL soonest date ("First" when the rows arrive on several days);
 *  - no date on any row: the rule, never a made-up date.
 */
function comingCaption(c: NonNullable<HomeMoney["coming"]>, setupPaused: boolean): string {
  // Payout setup switched off (owner 2026-10-23); no "add your account" ask and
  // no "paused" notice (owner 2026-10-25: "its not paused"). The pay is kept.
  if (!c.hasPayoutAccount && setupPaused) return t("mt.kept");
  // DEC-293: money from Declutter sales names them; a tile of jobs and sales says both (the job dates are not theirs).
  if (c.sales && c.sales.cents > 0) {
    // Q4-31 review: counted in sales (one per payout row or order), not items; the item titles only name a single sale.
    const one = c.sales.count <= 1;
    const items = one ? oneSaleName(c.sales.titles) : t("mt.salesN", { n: c.sales.count });
    const later = Math.min(c.sales.afterHandoverCents ?? 0, c.sales.cents);
    // MOQ-07 (audit 12-27): with no bank yet, money from a sale not handed over waits on the handover too, and the buyer
    // can still cancel, so it is never only "Kept for you until you add your bank".
    const bankThenHandover = later > 0 ? t("mt.bankThenSome", { amount: formatCents(later) }) : null;
    if (c.sales.cents < c.cents) return c.hasPayoutAccount ? t("mt.jobsAndSales") : bankThenHandover ?? t("mt.addPayout");
    // DEC-293 nit: several sales read "once each sale is final", not "the sale".
    if (!c.hasPayoutAccount) {
      if (later >= c.sales.cents) return t(one ? "mt.bankThenSale" : "mt.bankThenSales", { items });
      return bankThenHandover ? `${t("mt.fromItems", { items })} ${bankThenHandover}` : t("mt.saleKept", { items });
    }
    // DEC-293 review: a paid sale not handed over yet has no payout to send until the handover.
    if ((c.sales.afterHandoverCents ?? 0) >= c.sales.cents) return t(one ? "mt.saleAfterHandover" : "mt.salesAfterHandover", { items });
    return t(one ? "mt.saleSoon" : "mt.salesSoon", { items });
  }
  // FTU-0105: Home's Needs you card already asks for the payout account; the tile says the plain state, not a second ask.
  if (!c.hasPayoutAccount) return t("mt.addPayout");
  // JOB-332: an account whose payouts Stripe has off is not paid yet: no wallet date, and no "not sent" with no reason.
  if (c.payoutsOff) return t("mt.payoutsOff");
  if (c.overdue) return t("mt.notSent");
  if (c.at) return t(c.severalDates ? "mt.firstReaches" : "mt.reaches", { day: walletDay(c.at) });
  // escrowTiming's STANDARD_PAYOUT_PHRASE, in the dictionary with the same day count.
  return t("mt.sentAfter", { days: STANDARD_PAYOUT_DAYS_AFTER_APPROVAL });
}

/**
 * The held tile's words (owner, 2026-10-21, truth): this is the POSTER'S own payment held for the Helpr,
 * not money held FOR the poster, so it never says "Held for you". One job: "Held for Mow two lawns" /
 * "Paid to Yusef H. after you confirm it's done"; several: "Held for 2 jobs" / "Paid to each Helpr after
 * you confirm their job is done". Only a Helpr's own pending earnings ("Coming to you") are theirs.
 */
function heldWords(h: NonNullable<HomeMoney["held"]>): { label: string; caption: string } {
  if (h.only) {
    // V-083 (fix queue 12-03): "Held for <job>" read oddly; it says who holds the money and that it is safe.
    return { label: t("mt.holdingFor", { title: h.only.title }), caption: t("mt.getsPaidAfter", { name: h.only.helper ?? t("mt.yourHelpr") }) };
  }
  return {
    label: h.jobs === 1 ? t("mt.heldForOneJob") : t("mt.heldForJobs", { n: h.jobs }),
    caption: h.jobs === 1 ? t("mt.paidToAfter", { name: t("mt.yourHelpr") }) : t("mt.paidEach"),
  };
}

/**
 * HOME'S MONEY STRIP (spec v2 §5.3; board 7 on phone, board 11 on desktop):
 * "Coming to you" and the poster's held payment ("Held for <job>"), side by side, amounts in rust (money is
 * the one thing rust means). A tile with nothing real is not drawn; with both
 * gone the strip is gone. Each opens You › Money on the half it is about.
 */
export function HomeMoneyTiles({
  money,
  placement,
  onOpen,
  openKind,
}: {
  money: HomeMoney;
  /** "main"/"side": Home's phone flow and desktop column. "money": the head of You › Money (board 51), every width. */
  placement: "main" | "side" | "money";
  /** You › Money opens its own halves instead of navigating to itself. */
  onOpen?: (kind: "coming" | "held") => void;
  /** You › Money: the tile whose half is already on screen. It would open what the member is looking at, so it is
   *  not a control there (press-every-control 43007456468 / 43584967592: "On its way" on Earned changed nothing). */
  openKind?: "coming" | "held";
}) {
  const navigate = useNavigate();
  useLanguage();
  const setupPaused = usePayoutSetupPaused();
  // Q2706 (lead 11-05, owner may override): You > Money's tile row never appears or collapses. Live lab (prod,
  // helper, 375, Fast 4G + 4x): the tiles landing at the top after their reads (~2.2 s) pushed the page down,
  // CLS 0.385 of 0.41-0.51. On that page the row holds a tile's shape while the reads are out, and a member with
  // nothing coming or held sees "Coming to you $0.00". Home's strip is unchanged (hidden at $0; its own hold, B98).
  // src/pages/home/homeDashboard/moneyTabTileRowNeverMoves.test.tsx.
  // F266a (owner 11-11): on You > Money the Helpr's tile is ONE stack: "On its way" (the approved pay, comingToYou),
  // then "Waiting for approval" and "Held in a dispute" (earningsTabHelpers.moneyStack), each row only when it holds
  // money. Home's strip keeps "Coming to you" alone.
  const stack = placement === "money" && money.stack && (money.stack.waitingCents > 0 || money.stack.disputeCents > 0 || (money.stack.inProgressCents ?? 0) > 0) ? money.stack : null;
  // Q3-24 (V-309): on You > Money the tile says what is coming and where to ("On its way" left both open).
  // MOQ-07: money still waiting on a handover isn't heading to a bank yet; the buyer can still cancel.
  const waitsOnHandover = (money.coming?.sales?.afterHandoverCents ?? 0) > 0;
  const comingLabel = placement === "money" && !waitsOnHandover ? t("mt.headingToBank") : t("mt.comingToYou");
  const nothingCaption = placement === "money" ? t("mt.nothingHeading") : t("mt.nothingYet");
  // V-309 review: on You > Money a tile of job pay with a payout account says what the money is. Sales captions already
  // name the sale, and with no payout account the caption says it is kept, so neither gets this line.
  const c = money.coming;
  const comingNote = placement === "money" && c && c.cents > 0 && c.hasPayoutAccount && !((c.sales?.cents ?? 0) > 0) ? t("mt.headingNote") : null;
  if (placement === "money" && money.pending && !money.coming && !money.held) return <MoneyTilesLoading />;
  if (placement === "money" && !money.failed && !money.coming && !money.held && !stack) {
    return (
      <div ref={keepMoneyTileHeight} data-home-money="money" className="grid grid-cols-2 gap-3">
        <MoneyTile kind="coming" span="col-span-2" label={comingLabel} cents={0} caption={nothingCaption}
          disabled={!!onOpen && openKind === "coming"}
          onClick={() => (onOpen ? onOpen("coming") : navigate("/profile?tab=earnings"))} />
      </div>
    );
  }
  if (!money.coming && !money.held && !stack) return null;
  // A lone tile takes the row everywhere (half a row of empty ground reads as a missing tile). F082 (owner UI audit
  // 11-09): the desktop column used to keep it at half width, a small card alone with a gap beside it.
  const showComing = !!money.coming || !!stack;
  const span = showComing && money.held ? "" : "col-span-2";
  const where = placement === "main" ? "xl:hidden" : placement === "side" ? "hidden xl:grid xl:mb-2" : "";
  return (
    <div
      ref={placement === "money" && !money.pending ? keepMoneyTileHeight : undefined}
      data-home-money={placement}
      className={`grid grid-cols-2 gap-3 ${where}`}
    >
      {showComing && (
        <MoneyTile
          kind="coming"
          span={span}
          label={comingLabel}
          cents={money.coming?.cents ?? 0}
          caption={money.coming ? comingCaption(money.coming, setupPaused) : nothingCaption}
          note={comingNote}
          stack={stack}
          disabled={!!onOpen && openKind === "coming"}
          // No payout account: open the screen that sets one up (the cron's own notification links there),
          // or, while setup is paused, You › Money (the pay is kept there).
          onClick={() => (onOpen ? onOpen("coming") : navigate(!money.coming || money.coming.hasPayoutAccount || setupPaused ? "/profile?tab=earnings" : "/profile?tab=payment"))}
        />
      )}
      {money.held && (
        <MoneyTile
          kind="held"
          span={span}
          label={heldWords(money.held).label}
          cents={money.held.cents}
          caption={heldWords(money.held).caption}
          disabled={!!onOpen && openKind === "held"}
          onClick={() => (onOpen ? onOpen("held") : navigate("/profile?tab=earnings&view=spent"))}
        />
      )}
    </div>
  );
}

function MoneyTile({ kind, span, label, cents, caption, note = null, stack, disabled = false, onClick }: {
  kind: string; span: string; label: string; cents: number; caption: string;
  /** V-309 review: what the money is, under the caption (You > Money only). */
  note?: string | null;
  /** F266a: the rest of the Helpr's stack on You > Money; a row only when it holds money. */
  stack?: { waitingCents: number; disputeCents: number; inProgressCents?: number } | null;
  /** The half this tile opens is already on screen (openKind): drawn the same, not pressable. */
  disabled?: boolean;
  onClick: () => void;
}) {
  const amount = formatCents(cents);
  return (
    <GlassTileButton
      data-money-tile={kind}
      // No aria-label: the tile's own text (label, amount, caption) is its name, so a screen reader and a
      // voice user say the same words (axe label-content-name-mismatch, WCAG 2.5.3; ui-sweep #3491).
      onClick={onClick}
      disabled={disabled}
      className={`relative p-card lg:p-4 gap-0.5 ${span}`}
    >
      {/* Design audit area 02 #23 (11-18): the tile opens You › Money but looked like a plain card; the chevron says
          it goes somewhere. Not drawn where the tile is not a control (openKind). */}
      {!disabled && <ChevronRight data-money-chevron aria-hidden className="absolute right-3 top-3 h-4 w-4 text-muted-foreground" />}
      <span className="text-ds-13 text-muted-foreground pr-5">
        {/* V-083 (fix queue 12-03): a small lock on the held payment says the money is kept safe. Drawn here, not a lucide
            import, so Home's shared icon chunks do not move (critical-path budget). */}
        {kind === "held" && <Lock data-money-lock aria-hidden="true" className="mr-1 inline-block h-3.5 w-3.5 -mt-0.5 align-middle" />}
        {label}
      </span>
      {/* M12 (iOS audit 11-16): a zero amount is the neutral ink; rust is for money that is really moving.
          V-083 (fix queue 12-03): the poster's held payment is the neutral ink too: in rust it read like a debt or an
          error (design rules: burnt sienna is only for to-do dots and alerts). */}
      <span data-money-amount className="text-ds-24 font-bold tabular-nums leading-tight" style={{ color: cents === 0 || kind === "held" ? "hsl(var(--ink-deep))" : "hsl(var(--accent-ink))" }}>{amount}</span>
      <span className="text-ds-13 text-muted-foreground leading-snug">{caption}</span>
      {note && <span data-money-note className="text-ds-13 text-muted-foreground leading-snug">{note}</span>}
      {/* FTU-1736: pay held for a job still under way, so a Helpr mid-job never reads only "$0.00". */}
      {stack && (stack.inProgressCents ?? 0) > 0 && (
        <span data-money-stack="in-progress" className="mt-2 flex justify-between gap-2 text-ds-13">
          <span className="text-muted-foreground">{t("mt.inProgress")}</span>
          <span className="font-semibold tabular-nums">{formatCents(stack.inProgressCents ?? 0)}</span>
        </span>
      )}
      {stack && stack.waitingCents > 0 && (
        <span data-money-stack="waiting" className={`${(stack.inProgressCents ?? 0) > 0 ? "mt-1" : "mt-2"} flex justify-between gap-2 text-ds-13`}>
          <span className="text-muted-foreground">{t("mt.waiting")}</span>
          <span className="font-semibold tabular-nums">{formatCents(stack.waitingCents)}</span>
        </span>
      )}
      {stack && stack.disputeCents > 0 && (
        <span data-money-stack="dispute" className={`${stack.waitingCents > 0 || (stack.inProgressCents ?? 0) > 0 ? "mt-1" : "mt-2"} flex justify-between gap-2 text-ds-13`}>
          <span className="text-muted-foreground">{t("mt.dispute")}</span>
          <span className="font-semibold tabular-nums">{formatCents(stack.disputeCents)}</span>
        </span>
      )}
    </GlassTileButton>
  );
}
