import { useQuery } from "@tanstack/react-query";
import { usePayoutSetupHireAllowed } from "@/hooks/usePayoutSetupHireAllowed";
import { usePayoutSetupBlock } from "@/hooks/usePayoutSetupPaused";
import { useStripeConnectStatus } from "@/hooks/useStripeConnectStatus";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { PayoutSetupPausedNotice } from "@/components/payouts/PayoutSetupPausedNotice";
import { fetchMyCart, type CartLine } from "@/lib/declutter/api";
import type { MyPayout } from "@/lib/declutter/payoutReads";
import { fetchMySalePayouts, salePayoutsKey } from "@/lib/declutter/salePayouts";
import { PAYOUT_TRIES } from "@/lib/declutter/payoutWords";
import { shareCentsOf, useOrderManagerShares } from "@/lib/declutter/managerMode";
import { useFeesOwed } from "@/components/money/payoutProblems";
import { useStartPayoutSetup } from "@/hooks/useStartPayoutSetup";
import { usePayoutChecking } from "@/hooks/usePayoutChecking";
import { Button } from "@/components/ui/button";
import { formatPrice } from "@/lib/declutter/distance";
import { Notice } from "@/components/ui/Notice";
import { Banknote } from "lucide-react";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclPayout";

/**
 * The Declutter money that really waits for this seller (owner 2026-10-28, shots 12 + 19: the banner said "You have
 * money waiting" on a first listing with nothing sold, because it asked only payout_setup_hire_allowed_for_me, which
 * is also true for a Helpr on a funded JOB). Counted from the seller's own Declutter rows:
 *   - DEC-275: every payout row still to send (pending or failed, an amount above 0, and still in the run's tries:
 *     attempts < PAYOUT_TRIES), whether or not its cart line is still in the cart. declutter_my_cart stops at 30 days,
 *     so a sale handed over and never paid out (no payout account) dropped out of this prompt after a month while the
 *     money still waited. Payout rows come from fetchMySalePayouts (all time, titled).
 *   - then each paid sale (a paid cart line on a paid or handed-over order, never a free claim) with no payout row yet:
 *     the sale's price.
 * A payout sent (succeeded), held, given up on or with nothing due counts nothing.
 * `titles` names every item in that money (audit 1030 DC-14: the banner summed two sales but named only the first).
 */
export function declutterMoneyWaiting(cart: CartLine[], payouts: (MyPayout & { title?: string })[]): { cents: number; titles: string[] } {
  const lines = new Map<string, { cents: number; titles: string[] }>();
  for (const l of cart) {
    if (l.my_side !== "seller" || l.status !== "paid" || !l.order_id || l.price_cents <= 0) continue;
    if (l.order_status !== "paid" && l.order_status !== "handed_over") continue;
    const s = lines.get(l.order_id) ?? { cents: 0, titles: [] };
    s.cents += l.price_cents;
    s.titles.push(l.item_title);
    lines.set(l.order_id, s);
  }
  let cents = 0;
  const titles: string[] = [];
  const hasRow = new Set<string>();
  for (const p of payouts) {
    hasRow.add(p.order_id);
    const toSend = (p.status === "pending" || p.status === "failed") && p.amount_cents > 0 && (p.attempts ?? 0) < PAYOUT_TRIES;
    if (!toSend) continue;
    cents += p.amount_cents;
    const named = lines.get(p.order_id)?.titles;
    titles.push(...(named?.length ? named : p.title ? [p.title] : []));
  }
  for (const [orderId, s] of lines) {
    if (hasRow.has(orderId)) continue;
    cents += s.cents;
    titles.push(...s.titles);
  }
  return { cents, titles };
}

/**
 * FTU-1772 / DEC-289: the sales in that money not handed over yet (a paid order, no payout row): the Money page lists
 * a sale only once its payout row is written at the handover, so the prompt says how much of its total waits on one.
 */
export function declutterSalesBeforeHandover(cart: CartLine[], payouts: MyPayout[]): { orderId: string; cents: number; count: number }[] {
  const hasRow = new Set(payouts.map((p) => p.order_id));
  const byOrder = new Map<string, { orderId: string; cents: number; count: number }>();
  for (const l of cart) {
    if (l.my_side !== "seller" || l.status !== "paid" || l.order_status !== "paid" || !l.order_id || hasRow.has(l.order_id)) continue;
    if (l.price_cents <= 0) continue;
    const s = byOrder.get(l.order_id) ?? { orderId: l.order_id, cents: 0, count: 0 };
    s.cents += l.price_cents;
    s.count += 1;
    byOrder.set(l.order_id, s);
  }
  return [...byOrder.values()];
}

/**
 * DEC-289: what the handover will really pay for the sales not handed over yet: the price less the manager's share
 * (declutter_complete_handover's v_share) and less an open card-fee debt (declutter_consume_fee_debt), capped at what
 * is left. Payout rows already carry both, so only the pre-handover part changes. FTU-1772: `ready` is what the Money
 * page lists as "Not sent yet"; `later` is what comes after the handovers.
 */
export function declutterPromptAmounts(waitingCents: number, before: { cents: number }[], shareCents: number, debtCents: number): { total: number; ready: number; later: number } {
  const laterGross = before.reduce((n, s) => n + s.cents, 0);
  const afterShare = Math.max(0, laterGross - Math.max(0, shareCents));
  const later = afterShare - Math.min(Math.max(0, debtCents), afterShare);
  const ready = Math.max(0, waitingCents - laterGross);
  return { total: ready + later, ready, later };
}

/** "Oak chair", "Oak chair and Blue mug", "Oak chair, Blue mug and 1 more": every item the money is for, counted. */
export function soldWords(titles: string[]): string {
  if (titles.length <= 1) return titles.join("");
  if (titles.length === 2) return t("dpo.two", { a: titles[0], b: titles[1] });
  if (titles.length === 3) return t("dpo.three", { a: titles[0], b: titles[1], c: titles[2] });
  return t("dpo.more", { a: titles[0], b: titles[1], n: titles.length - 2 });
}

/**
 * The one payout prompt for Declutter sellers: the Sell and Move screens and the Selling tab's sold group (owner
 * 2026-10-27: list first, set up at first sale; 2026-10-28: make the first-sale moment clear). Shown only when ALL
 * of these hold:
 *   - the server lets this member set up payouts (payout_setup_hire_allowed_for_me: money is owed to them);
 *   - Declutter money really waits for them (declutterMoneyWaiting: a paid sale not paid out yet);
 *   - Stripe says their payouts are not ready (useStripeConnectStatus "setup");
 * then the paused notice while setup is paused for everyone, else the prompt with the sale and its amount.
 * A member who is owed nothing on Declutter sees nothing (and Stripe is not even asked): listing never waits on
 * payouts. No fee numbers (owner rule): the amount is the sale money itself.
 */
export function SellerPayoutPrompt() {
  const owed = usePayoutSetupHireAllowed();
  if (!owed) return null;
  return <DeclutterMoneyPrompt />;
}

function DeclutterMoneyPrompt() {
  const { user } = useCurrentUser();
  const userId = user?.id ?? "";
  // The same reads (and keys) the Selling tab uses, so the prompt adds no request there.
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, enabled: !!userId });
  // DEC-275: every payout row, all time and titled (Money > Earned's read and key), not only the cart's last 30 days.
  const payouts = useQuery({ queryKey: salePayoutsKey(userId), queryFn: () => fetchMySalePayouts(userId), enabled: !!userId });
  // DEC-289: the manager shares (no request while declutter_manager is off) and the seller's open fee debts.
  const shares = useOrderManagerShares();
  const owed = useFeesOwed();
  if (!cart.data || !payouts.data) return null;
  const waiting = declutterMoneyWaiting(cart.data, payouts.data);
  if (waiting.cents <= 0) return null;
  const before = declutterSalesBeforeHandover(cart.data, payouts.data);
  const shareCents = before.reduce((n, b) => {
    const s = (shares.data ?? []).find((x) => x.order_id === b.orderId);
    return n + (s ? shareCentsOf(s, b.cents, b.count) : 0);
  }, 0);
  const debtCents = (owed.data ?? []).filter((d) => d.kind === "seller").reduce((n, d) => n + d.cents, 0);
  const amounts = declutterPromptAmounts(waiting.cents, before, shareCents, debtCents);
  if (amounts.total <= 0) return null;
  // Owner 2026-11-20: no ID check before a Declutter payout (it asked "Verify your ID to get paid" here from 11-12).
  return <OwedPayoutPrompt cents={amounts.total} readyCents={amounts.ready} laterCents={amounts.later} titles={waiting.titles} />;
}

function OwedPayoutPrompt({ cents, readyCents, laterCents, titles }: { cents: number; readyCents: number; laterCents: number; titles: string[] }) {
  // The one reader every payout-setup entry point uses (payoutSetupPausedEntryPoints guard). Money is owed
  // here, so its only possible "no" is the pause for everyone.
  const paused = usePayoutSetupBlock() === "paused";
  useLanguage();
  const { payoutPrompt } = useStripeConnectStatus();
  // DEC-288: one tap opens Stripe (the jobs flow's own start), not the Money page and then a second button.
  const { start, loading } = useStartPayoutSetup("declutter_sold");
  // DEC-287: payouts are "not ready" while Stripe checks a bank the seller just added; that seller has nothing to redo.
  const checking = usePayoutChecking(payoutPrompt.kind === "setup");
  if (payoutPrompt.kind !== "setup") return null;
  const amount = formatPrice(cents);
  if (checking) {
    return (
      <div data-declutter-payout-prompt="" data-payout-checking="">
        <Notice tone="info" icon={Banknote} title={t("dpo.checkingTitle")}>
          {t(titles.length ? "dpo.checkingBody" : "dpo.checkingBodyNoItems", { items: soldWords(titles), amount })}
        </Notice>
      </div>
    );
  }
  if (paused) return <PayoutSetupPausedNotice />;
  return (
    <div data-declutter-payout-prompt="">
      {/* DEC-288: a sale is good news, so the calm Notice with the Banknote icon (role=status, not an alert on every
          Sell screen). The words say who holds the money, what Stripe asks for, how long it takes and when it is sent. */}
      <Notice tone="info" icon={Banknote}
        title={titles.length ? t("dpo.soldTitle", { items: soldWords(titles), amount }) : t("dpo.promptTitle", { amount })}
        action={(
          <Button type="button" size="wrapSm" onClick={() => void start()} disabled={loading} aria-busy={loading} data-payout-prompt-action="">
            {loading ? t("dpo.opening") : t("dpo.addBank")}
          </Button>
        )}>
        {/* FTU-1772: the Money page lists a sale once it is handed over, so say how much of the total waits on one. */}
        {laterCents > 0 && (
          <span className="block" data-payout-split="">
            {readyCents > 0
              ? t("dpo.splitNowLater", { ready: formatPrice(readyCents), later: formatPrice(laterCents) })
              : t("dpo.allAfterHandover")}
          </span>
        )}
        {t("dpo.whatSetupAsks")}
      </Notice>
    </div>
  );
}
