/**
 * Admin > Shops Orders (Shops M4, migration 20261019071055_shops_refunds_cancels_strikes;
 * spec L43, L75; docs/OPEN.md Q1952 / Q2156).
 *
 * One read, shops_admin_queue (admin only): open "I didn't get it" problems
 * (the shop's payout waits for this screen), refunds Stripe has not finished,
 * shop payouts pending / failed / on hold, and active Shops strikes.
 *
 *   Pay the shop      shops_admin_pay_shop (the buyer did get it; a note is required)
 *   Refund by reason  shop-checkout admin_refund (the SQL decides who carries the
 *                     card fee: shop fault = the shop, no fault = the buyer keeps
 *                     paying the card cost, our mistake = Louisiana Helpr, shop
 *                     removed = the shop); a note is required
 *   Strikes           shops_admin_remove_strike / shops_admin_give_strike (note required)
 *   Record a refund made in Stripe
 *                     shop-checkout admin_record_hand_refund (/code-review of shops-m3-v1 #1,
 *                     v2 rule B: the edge reads the refund from Stripe and checks it is
 *                     on this order's payment for this amount, then records it):
 *                     a refund made by hand in the Stripe Dashboard, recorded by its
 *                     re_ id and amount. No new Stripe refund is made; the order
 *                     closes as refunded / partly refunded and the shop's payout is
 *                     held. The webhook records most of these on its own; the ops
 *                     alert points here when it could not.
 * A brand-new RPC the database has not deployed yet (PGRST202) shows as "not on the
 * server yet", never as an empty queue or a raw error (/code-review of shops-m3-v1 #8).
 *   Payout hold       the existing admin_set_payout_hold / admin_release_payout_hold
 *                     (usePayoutHolds, which also freezes Stripe's automatic payouts)
 *
 * Test rows (an order with a test account on either side) are left out (owner 2026-10-27).
 */
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { SHOP_PAYOUT_MAX_TRIES } from "@/lib/shops/handover";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { PhotoOpenButton } from "@/components/ui/PhotoOpenButton";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { AdminCard, AdminViewShell } from "./AdminViewShell";
import { withoutTestRows } from "./seedRows";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcErrorMessage } from "./adminRpcErrorCopy";
import { usePayoutHolds } from "./adminPayoutBatches/usePayoutHolds";
import { adminRefundOrder, formatCents, type AdminRefundReason } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { taskPhotoUrl } from "@/lib/helprTasks/photoUrl";
import { isShopProblemPhotoPath, readyPhotoUrl } from "@/lib/shops/handover";
import ShopsPaperworkCard from "./ShopsPaperworkCard";
import AdminShopsDirectory from "./AdminShopsDirectory";
import { ShopVisibilityButton } from "./AdminShopsHide";
import { ShopItemsReviewCard } from "./settings/ShopItemsReviewCard";
import { useSinglePhotoViewer } from "@/components/useInAppPhotoViewer";
import { HELD_FOR_REVIEW_ID } from "./adminPayoutBatches/heldReason";
import {
  REFUND_REASONS, problemHandoverWords, problemWhoAndWhat, type ProblemLine, REFUND_REASON_WORDS, STATUS_WORDS, STRIKE_REASON_WORDS, dollars, payoutWait, readyDay, reviewWhy, strikeWho, tries,
  words, problemSourceWords, type ProblemSource, waitingWords, refundStateWords, refundWho,
} from "./adminShopsOrdersWords";
import { ProblemFiles, type ProblemFile } from "./AdminShopsProblemFiles";
import { OrderIdTools, RecordHandRefund, refundBackWords, useRefundPreview } from "./AdminShopsRefundTools";

/** SHO-456: Payout batches' Held for review card, where held and stopped payouts and refunds are decided. */
const HELD_FOR_REVIEW_LINK = `/admin?view=payouts#${HELD_FOR_REVIEW_ID}`;

/**
 * SHO-456: a payout a person has to act on: on hold, held for review, or failed 3 times or more. Anything else is
 * pending or retrying on its own and pays on the next run.
 */
function payoutNeedsAdmin(p: Pick<PayoutRow, "status" | "attempts" | "on_hold">): boolean {
  return p.on_hold || p.status === "held_for_review" || (p.status === "failed" && p.attempts >= 3);
}

interface Problem {
  order_id: string; seller_id: string | null; shop_name: string | null; ready_date: string; total_cents: number;
  card_fee_cents: number | null; handover_mode: string; problem_at: string; problem_note: string; ready_at: string | null; is_seed: boolean;
  /**
   * The Helpr's answer photo (helpr-tasks bucket) when the Helpr answered a shop's "didn't come" with one (20261107035259),
   * or S018 (20261112090512) the buyer's own problem photo (shop-handover bucket, `<buyer>/shops/problem/<order>/<file>`).
   */
  problem_photo_path?: string | null;
  /**
   * SHO-442: the shop's own photo of the order left out or marked ready (shop-handover bucket), which shops_admin_queue
   * has returned since 20261107035259. On a "Left out" order it is the shop's proof, so it sits beside the buyer's side.
   */
  ready_photo_path?: string | null;
  /**
   * SHO-442 (20261203170024): on a Helpr delivery (fulfillment 'helpr_delivers'), the Helpr task's pickup and drop-off
   * photos (helpr-tasks bucket). NULL for every other order.
   */
  fulfillment?: string | null;
  helpr_pickup_photo_path?: string | null;
  helpr_dropoff_photo_path?: string | null;
  /** SHO-445 (20261206203140): the buyer, the lines and whether it is a download. */
  shop_id?: string | null; buyer_name?: string | null; is_digital?: boolean | null; lines?: ProblemLine[] | null;
  /** SHO-453 / SHO-372 (20261208005306): who opened it, and a download's files. */
  problem_source?: ProblemSource | null; files?: ProblemFile[] | null;
  /** SHO-255 (20261209061500): the shop's own side of the problem (shops_add_problem_side). */
  shop_side_note?: string | null; shop_side_photo_path?: string | null; shop_side_at?: string | null;
}
interface RefundRow {
  refund_id: string; order_id: string; reason: string; refund_cents: number; status: string; attempts: number;
  last_error: string | null; created_at: string; is_seed: boolean;
  /** SHO-447 (20261208005306). */
  next_attempt_at?: string | null; shop_name?: string | null; buyer_name?: string | null;
}
interface PayoutRow {
  payout_id: string; order_id: string; seller_id: string | null; shop_name: string | null; amount_cents: number; status: string;
  attempts: number; last_error: string | null; review_reason?: string | null; on_hold: boolean; hold_reason: string | null; is_seed: boolean;
  /** SHO-464 (20261205191413): payout_payee_waits.category and first_waiting_at; NULL when not waiting. */
  wait_category?: string | null; waiting_since?: string | null;
}
interface StrikeRow {
  strike_id: string; user_id: string; offender_side: "buyer" | "shop"; reason: string; order_id: string | null;
  given_at: string; expires_at: string; active_count: number; is_seed: boolean;
  /** SHO-464 (20261205191413): the member's name, and their shop's name on a shop-side strike. */
  member_name?: string | null; shop_name?: string | null;
}
/** SHO-465: the year's Louisiana sales through Shops + Declutter (facilitated_la_sales_cents), as shops_admin_queue returns it. */
interface Facilitator { year: number; ytd_cents: number; warn_cents: number; duty_cents: number }
interface Queue {
  problems: Problem[]; refunds: RefundRow[]; payouts: PayoutRow[]; strikes: StrikeRow[]; facilitator?: Facilitator | null; notDeployed?: boolean;
}

const NOT_DEPLOYED = "This isn't on the server yet (it is still deploying). Try again in a few minutes.";

/** SHO-468: `about` restates what the dialog acts on ("Cajun Sweets · $24.00 · ready Fri, Dec 5"). */
type Action =
  | { kind: "pay"; orderId: string; about: string }
  | { kind: "refund"; orderId: string; about: string }
  | { kind: "remove_strike"; strikeId: string; about: string }
  | { kind: "give_strike"; orderId: string; side: "buyer" | "shop"; about: string }
  | { kind: "hold"; sellerId: string; about: string };

/** An admin RPC's refusal, carrying its words (read at each call site with rpcErrorMessage). */
function adminFail(error: { message: string }, notDeployed: boolean, userMessage: string | null): never {
  throw Object.assign(new Error(error.message), error, { userMessage: (notDeployed ? NOT_DEPLOYED : userMessage) ?? undefined });
}

async function fetchQueue(): Promise<Queue> {
  const { data, error } = await supabase.rpc("shops_admin_queue");
  if (error && isMissingRpcNamed(error, "shops_admin_queue")) return { problems: [], refunds: [], payouts: [], strikes: [], notDeployed: true };
  if (error) adminFail(error, false, rpcErrorMessage("shops_admin_queue", error));
  const q = (data ?? {}) as Partial<Queue>;
  // Owner 2026-10-27: admin never shows a test (is_seed) row.
  return {
    problems: withoutTestRows(q.problems ?? []),
    refunds: withoutTestRows(q.refunds ?? []),
    payouts: withoutTestRows(q.payouts ?? []),
    strikes: withoutTestRows(q.strikes ?? []),
    facilitator: q.facilitator ?? null,
  };
}

/** Runs one decision. A refund answers the cents sent back to the buyer (SHO-468); anything else answers 0. */
async function runAction(a: Action, note: string, reason: AdminRefundReason | null): Promise<number> {
  if (a.kind === "pay") {
    const { error } = await supabase.rpc("shops_admin_pay_shop", { p_order_id: a.orderId, p_note: note });
    if (error) adminFail(error, isMissingRpcNamed(error, "shops_admin_pay_shop"), rpcErrorMessage("shops_admin_pay_shop", error));
  } else if (a.kind === "refund") {
    if (!reason) throw new Error("invalid_reason");
    return await adminRefundOrder(a.orderId, reason, note);
  } else if (a.kind === "remove_strike") {
    const { error } = await supabase.rpc("shops_admin_remove_strike", { p_strike_id: a.strikeId, p_note: note });
    if (error) adminFail(error, isMissingRpcNamed(error, "shops_admin_remove_strike"), rpcErrorMessage("shops_admin_remove_strike", error));
  } else if (a.kind === "give_strike") {
    const { error } = await supabase.rpc("shops_admin_give_strike", { p_order_id: a.orderId, p_side: a.side, p_note: note });
    if (error) adminFail(error, isMissingRpcNamed(error, "shops_admin_give_strike"), rpcErrorMessage("shops_admin_give_strike", error));
  }
  return 0;
}

const TITLES: Record<Action["kind"], string> = {
  pay: "Pay the shop?",
  refund: "Refund this order?",
  remove_strike: "Remove this strike?",
  give_strike: "Give a Shops strike?",
  // SHO-463: the hold is account-wide (admin_set_payout_hold is keyed on the member), so the title says so.
  hold: "Hold all payouts to this shop's owner?",
};

/** SHO-468: each decision's button and what the toast says after it. */
const PRIMARY: Record<Action["kind"], string> = {
  pay: "Pay the shop",
  refund: "Refund the buyer",
  remove_strike: "Remove the strike",
  give_strike: "Give the strike",
  hold: "Hold payouts",
};
const DONE: Record<Action["kind"], string> = {
  pay: "Paid. The shop and the buyer were told.",
  refund: "Refunded. Both sides were told.",
  remove_strike: "Strike removed. They were told.",
  give_strike: "Strike given. They were told.",
  hold: "Payouts held.",
};

/** SHO-468: the toast after a decision; a refund names the amount the buyer got back. */
function doneMessage(kind: Action["kind"], refundCents: number): string {
  return kind === "refund" && refundCents > 0 ? `Refunded ${formatCents(refundCents)} to the buyer. Both sides were told.` : DONE[kind];
}

function actionDescription(a: Action | null): string {
  if (!a) return "";
  // SHO-452: say what each side reads; the admin's note is never shown to either.
  if (a.kind === "pay") return "The order finishes and the shop is paid (minus any card-fee debt). If the buyer reported a problem, they're told we looked into it and paid the shop. Your note is for admins only.";
  // SHO-455: one order gives a member one strike (shop_give_strike, 20261203210504), so say which button gives it.
  if (a.kind === "give_strike" && a.side === "shop") return "Refunding as \"The shop's fault\" already gives this strike. Use this only if you're paying the shop. They see your note as the reason for the strike. Other admins see it in the audit log.";
  // SHO-418: an admin strike's note is the reason the member reads on it.
  if (a.kind === "give_strike") return "They see your note as the reason for the strike. Other admins see it in the audit log.";
  if (a.kind === "hold") return "This stops every payout to this member (Shops, Declutter and Helpr jobs) and pauses their Stripe automatic payouts until an admin releases it. Your note shows to other admins.";
  return "Other admins see your note in the audit log.";
}

export default function AdminShopsOrders() {
  const qc = useQueryClient();
  const noteId = useId();
  const { user } = useCurrentUser();
  const holds = usePayoutHolds(user?.id);
  const [action, setAction] = useState<Action | null>(null);
  const [note, setNote] = useState("");
  const [reason, setReason] = useState<AdminRefundReason | null>(null);
  // SHO-463: Release asks first, then says it worked.
  const [releaseFor, setReleaseFor] = useState<string | null>(null);
  const queue = useQuery({ queryKey: ["admin-shops-queue"], queryFn: fetchQueue, meta: { persist: false } });
  // SHO-298: a row's "Record a Stripe refund for this order" fills the hand-refund form (remounted by `n`).
  const [handFor, setHandFor] = useState<{ orderId: string; n: number }>({ orderId: "", n: 0 });
  const recordFor = (orderId: string) => {
    setHandFor((h) => ({ orderId, n: h.n + 1 }));
    document.getElementById("admin-shops-hand-refund-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const preview = useRefundPreview(action?.kind === "refund" ? action.orderId : null);
  const open = (a: Action) => { setNote(""); setReason(null); setAction(a); };
  const act = useMutation({
    mutationFn: async (): Promise<number> => {
      if (!action) return 0;
      if (action.kind === "hold") {
        if (!(await holds.addHold(action.sellerId, note.trim()))) throw Object.assign(new Error("hold_failed"), { toasted: true });
        return 0;
      }
      return runAction(action, note.trim(), reason);
    },
    onSuccess: (refundCents) => { toast.success(action ? doneMessage(action.kind, refundCents) : "Saved."); setAction(null); },
    onError: (err) => {
      // usePayoutHolds already said why a hold failed.
      if (!(err as { toasted?: boolean }).toasted) toast.error(shopsErrorMessage(err));
    },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["admin-shops-queue"] }); },
  });
  const release = useMutation({
    mutationFn: async (sellerId: string) => {
      // usePayoutHolds says why when it fails.
      if (!(await holds.releaseHold(sellerId))) throw Object.assign(new Error("release_failed"), { toasted: true });
    },
    onSuccess: () => { toast.success("Hold released."); setReleaseFor(null); },
    onError: (err) => { if (!(err as { toasted?: boolean }).toasted) toast.error(shopsErrorMessage(err)); },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["admin-shops-queue"] }); },
  });

  if (queue.isError) {
    return <ErrorState variant="inline" title="We couldn't load the Shops queue." body={shopsErrorMessage(queue.error)} onRetry={() => void queue.refetch()} />;
  }
  if (queue.isLoading || !queue.data) {
    return (
      <AdminViewShell>
        <div role="status" aria-label="Loading the Shops queue" className="space-y-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}
        </div>
      </AdminViewShell>
    );
  }
  const q = queue.data;
  const needsReason = action?.kind === "refund";
  const needsYou = q.payouts.filter(payoutNeedsAdmin);
  const onTheirWay = q.payouts.filter((p) => !payoutNeedsAdmin(p));
  const notDeployedNotice = (
    <p role="status" className="rounded-xl border border-border p-3 text-sm" data-testid="admin-shops-not-deployed">
      The Shops queue isn't on the server yet (it is still deploying). Check again in a few minutes.
    </p>
  );
  // Q1952: permits and Secretary of State numbers (the paperwork part of the one Shops queue, L73). One element for
  // both returns below.
  const paperwork = <ShopsPaperworkCard />;
  // SHO-444: find any shop or order, hidden shops and Show again, and the last 50 orders (where the "New Shops order" bell lands).
  const directory = <AdminShopsDirectory onRecord={recordFor} />;
  // SHO-462: with no queue read, the four queue cards would read as "all clear". Show only the notice and the
  // Paperwork card (it has its own not-deployed check).
  if (q.notDeployed) {
    return (
      <AdminViewShell>
        {notDeployedNotice}
        {directory}
        {paperwork}
      </AdminViewShell>
    );
  }
  const fac = q.facilitator;
  return (
    <AdminViewShell>
      {/* SHO-465: the year's Louisiana sales total, always, not only after the one-time warning notice. */}
      {fac && (
        <p role="status" className="rounded-xl border border-border p-3 text-sm" data-testid="admin-shops-facilitator">
          Louisiana sales through Shops + Declutter this year: {dollars(fac.ytd_cents)} of the {dollars(fac.duty_cents)} registration line (warning at {dollars(fac.warn_cents)}).
        </p>
      )}
      {/* SHO-459: one line saying what this screen is for, under its title. */}
      <p className="text-sm text-muted-foreground" data-testid="admin-shops-intro">
        Everything in Shops that waits on a person. Reports about shops, items and reviews are in Reports.
      </p>

      <AdminCard title="Problems" subtitle="A buyer's report, a Helpr's answer to a shop, a download that doesn't work, or 60 days with no word. The shop's payout waits for you.">
        {q.problems.length === 0 ? <p className="text-sm text-muted-foreground">No open problems.</p> : (
          <ul className="space-y-3">
            {q.problems.map((p) => {
              const about = `${p.shop_name ?? "A shop"} · ${formatCents(p.total_cents)} · ready ${readyDay(p.ready_date)}`;
              return (
              <li key={p.order_id} className="space-y-1 rounded-xl border border-border p-3" data-testid="admin-shops-problem">
                <p className="text-sm font-semibold">{about}{waitingWords(p.problem_at)}</p>
                {/* SHO-445: who bought what, and a way to the shop. */}
                <p className="text-sm [overflow-wrap:anywhere]" data-testid="admin-shops-problem-what">{problemWhoAndWhat(p)}</p>
                {p.shop_id && <Link to={`/shops/${p.shop_id}`} className="text-sm underline">View shop</Link>}
                {/* SHO-453: who opened it; only a person's own words are quoted. */}
                <ProblemSourceLine p={p} />
                <ProblemFiles files={p.files} />
                <ProblemSides p={p} />
                <OrderIdTools orderId={p.order_id} onRecord={recordFor} />
                <p className="text-xs text-muted-foreground">
                  {problemHandoverWords(p)}; {p.ready_at ? "the shop marked it ready" : "never marked ready"}.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "pay", orderId: p.order_id, about })}>Pay the shop</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "refund", orderId: p.order_id, about })}>Refund…</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "give_strike", orderId: p.order_id, side: "shop", about })}>Strike the shop</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "give_strike", orderId: p.order_id, side: "buyer", about })}>Strike the buyer</Button>
                  {p.shop_id && <ShopVisibilityButton shopId={p.shop_id} shopName={p.shop_name} hidden={false} />}
                </div>
              </li>
              );
            })}
          </ul>
        )}
      </AdminCard>

      {directory}

      {/* SHO-443 / SHO-459: items the photo or word check held, in the one Shops queue (spec L73), after Problems. */}
      <ShopItemsReviewCard />

      {/* Q1952: the paperwork card. */}
      {paperwork}

      <AdminCard title="Payouts that need you" subtitle="On hold, held for review, or failed 3 times or more.">
        {needsYou.length === 0 ? <p className="text-sm text-muted-foreground">Nothing needs you.</p> : (
          <ul className="space-y-2">
            {needsYou.map((p) => (
              <li key={p.payout_id} className="flex flex-wrap items-center gap-2 text-sm" data-testid="admin-shops-payout">
                <span>{p.shop_name ?? "A shop"} · {formatCents(p.amount_cents)} · {words(STATUS_WORDS, p.status)}{tries(p.attempts)}{payoutWait(p.wait_category, p.waiting_since)}{p.on_hold ? ` · ON HOLD: ${p.hold_reason ?? ""}` : ""}</span>
                {p.status === "failed" && p.attempts >= SHOP_PAYOUT_MAX_TRIES && (
                  <span className="block w-full text-xs text-muted-foreground" data-testid="admin-shops-payout-gave-up">
                    Stopped after 12 tries. Pay it in Stripe, then mark it settled in{" "}
                    <Link to={HELD_FOR_REVIEW_LINK} className="underline">Payout batches &gt; Held for review</Link>.
                  </span>
                )}
                {p.status === "held_for_review" && p.review_reason && (
                  <span className="block w-full text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    Held for review: {reviewWhy(p.review_reason)}. Decide it in{" "}
                    <Link to={HELD_FOR_REVIEW_LINK} className="underline">Payout batches &gt; Held for review</Link>.
                  </span>
                )}
                {p.seller_id && (p.on_hold ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => setReleaseFor(p.seller_id!)}>Release hold</Button>
                ) : (
                  <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "hold", sellerId: p.seller_id!, about: `${p.shop_name ?? "A shop"} · ${formatCents(p.amount_cents)}` })}>Hold payouts</Button>
                ))}
              </li>
            ))}
          </ul>
        )}
        {onTheirWay.length > 0 && (
          <>
            <p className="mt-3 text-sm text-muted-foreground" data-testid="admin-shops-payouts-on-their-way">
              {onTheirWay.length === 1 ? "1 payout on its way (nothing to do)." : `${onTheirWay.length} payouts on their way (nothing to do).`}
            </p>
            {/* Still holdable (a fraud worry, say) before the next run pays it. */}
            <ul className="mt-2 space-y-2">
              {onTheirWay.map((p) => (
                <li key={p.payout_id} className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="admin-shops-payout-on-way">
                  <span>{p.shop_name ?? "A shop"} · {formatCents(p.amount_cents)}{payoutWait(p.wait_category, p.waiting_since)}</span>
                  {p.seller_id && (
                    <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "hold", sellerId: p.seller_id!, about: `${p.shop_name ?? "A shop"} · ${formatCents(p.amount_cents)}` })}>Hold payouts</Button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </AdminCard>

      <AdminCard title="Refunds not finished" subtitle="Refunds we started that Stripe hasn't finished. We try again every 10 minutes, so most clear on their own. Act only on one that keeps failing or is held for review. After 12 tries, settle it in Payout batches > Held for review.">
        {q.refunds.length === 0 ? <p className="text-sm text-muted-foreground">Every refund went through.</p> : (
          <ul className="space-y-2">
            {q.refunds.map((r) => (
              <li key={r.refund_id} className="space-y-1 text-sm">
                <div data-testid="admin-shops-refund">
                  {refundWho(r)} · {formatCents(r.refund_cents)} · {words(REFUND_REASON_WORDS, r.reason)}
                  {/* SHO-447: what it is doing and the next step, never a raw status. */}
                  <span className="block text-xs text-muted-foreground" data-testid="admin-shops-refund-state">
                    {refundStateWords(r)}
                    {r.status === "held_for_review" && <>{" "}<Link to={HELD_FOR_REVIEW_LINK} className="underline">Payout batches &gt; Held for review</Link>.</>}
                  </span>
                  {r.last_error && <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.last_error}</span>}
                </div>
                {/* SHO-298: the full id and the hand-refund shortcut, beside the row's words. */}
                <OrderIdTools orderId={r.order_id} onRecord={recordFor} />
              </li>
            ))}
          </ul>
        )}
      </AdminCard>

      <AdminCard title="Active Shops strikes" subtitle="Shops has its own count; at 3 active strikes that member can't order or sell in Shops. Each ends after a year.">
        {q.strikes.length === 0 ? <p className="text-sm text-muted-foreground">No active strikes.</p> : (
          <ul className="space-y-2">
            {q.strikes.map((s) => (
              <li key={s.strike_id} className="flex flex-wrap items-center gap-2 text-sm" data-testid="admin-shops-strike">
                <span>{strikeWho(s)} · {words(STRIKE_REASON_WORDS, s.reason)} · {s.active_count} of 3 · ends {new Date(s.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
                <Button type="button" size="sm" variant="outline" onClick={() => open({ kind: "remove_strike", strikeId: s.strike_id, about: `${strikeWho(s)} · ${words(STRIKE_REASON_WORDS, s.reason)}` })}>Remove</Button>
              </li>
            ))}
          </ul>
        )}
      </AdminCard>

      <AdminCard
        title="Record a refund made in Stripe"
        subtitle="Refunded a Shops order by hand in the Stripe Dashboard? Record it here. No new refund is made; the order closes and the shop is not paid for it."
      >
        <div id="admin-shops-hand-refund-card" className="scroll-mt-4">
          <RecordHandRefund key={handFor.n} initialOrderId={handFor.orderId} onDone={() => { void qc.invalidateQueries({ queryKey: ["admin-shops-queue"] }); }} />
        </div>
      </AdminCard>

      <BrandConfirmDialog
        open={!!action}
        onOpenChange={(o) => { if (!o) setAction(null); }}
        title={action ? TITLES[action.kind] : ""}
        description={action ? (
          <>
            <span className="block font-semibold text-foreground" data-testid="admin-shops-action-about">{action.about}</span>
            {actionDescription(action)}
          </>
        ) : ""}
        primaryLabel={act.isPending ? "Saving…" : action ? PRIMARY[action.kind] : ""}
        primaryDisabled={act.isPending || !note.trim() || note.length > 500 || (needsReason && !reason)}
        onPrimary={(e) => { e.preventDefault(); act.mutate(); }}
        secondaryLabel="Cancel"
      >
        {needsReason && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">Whose fault?</legend>
            {REFUND_REASONS.map((r) => (
              <label key={r.value} className="flex min-h-11 items-start gap-2 text-sm">
                <input type="radio" className="mt-0.5 h-4 w-4 min-h-0 min-w-0 shrink-0" style={{ accentColor: "hsl(var(--primary))" }} name="shop-refund-reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} />
                <span><span className="font-semibold">{r.label}.</span> {r.detail}{refundBackWords(preview.data?.[r.value]) && <>{" "}<span className="font-semibold" data-testid="admin-shops-refund-amount">{refundBackWords(preview.data?.[r.value])}</span></>}</span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="space-y-1">
          <Label htmlFor={noteId}>Note (required)</Label>
          <Textarea id={noteId} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </div>
      </BrandConfirmDialog>

      <BrandConfirmDialog
        open={!!releaseFor}
        onOpenChange={(o) => { if (!o && !release.isPending) setReleaseFor(null); }}
        title="Release the hold?"
        description="Payouts to this member start again on the next run, and Stripe automatic payouts switch back on."
        primaryLabel={release.isPending ? "Saving…" : "Release the hold"}
        primaryDisabled={release.isPending}
        onPrimary={(e) => { e.preventDefault(); if (releaseFor) release.mutate(releaseFor); }}
        secondaryLabel="Cancel"
      />
    </AdminViewShell>
  );
}

/** SHO-453: "The buyer reported Tue, Dec 2, 9:00 AM:" and their words, or the app's own line with no quotes. */
function ProblemSourceLine({ p }: { p: Problem }) {
  const s = problemSourceWords(p);
  return (
    <p className="text-sm [overflow-wrap:anywhere]" data-testid="admin-shops-problem-source">
      {s.lead}{s.quote !== null && <> "{s.quote}"</>}
    </p>
  );
}

/** "Tue, Dec 5, 4:10 PM": the moment each side's photo was taken, in the member's own locale. */
const whenShort = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * A photo in the private shop-handover bucket (the shop's ready photo, S018 the buyer's problem photo; an admin reads it
 * with a 10-minute link), or (helpr) one in the private helpr-tasks bucket (SHO-442: the Helpr's pickup, drop-off and
 * answer photos). A tap opens it in the app's own viewer.
 */
function ShopHandoverPhoto({ path, alt, failText, onOpen, helpr = false }: {
  path: string; alt: string; failText: string; onOpen: (src: string, alt: string) => void; helpr?: boolean;
}) {
  const url = useQuery({
    queryKey: helpr ? ["helpr-tasks", "photo", path] : ["shops", "problem-photo", path],
    queryFn: () => (helpr ? taskPhotoUrl(path) : readyPhotoUrl(path)),
    staleTime: 5 * 60_000,
  });
  if (url.isError || url.data === null) return <p className="text-xs" role="alert">{failText}</p>;
  if (!url.data) return <div className="aspect-square w-full max-w-40 rounded-lg bg-muted" aria-hidden />;
  const src = url.data;
  return (
    <PhotoOpenButton className="block w-full max-w-40 rounded-lg" onClick={() => onOpen(src, alt)} aria-label={`Open ${alt.toLowerCase()}`}>
      <img loading="lazy" src={src} alt={alt} className="aspect-square w-full rounded-lg object-cover" />
    </PhotoOpenButton>
  );
}

/**
 * SHO-442: the two sides of an "I didn't get it", side by side as DeclutterProblemCase draws them. The shop's side is
 * when it marked the order ready and its ready (or left-out) photo; the buyer's side is when they reported it and their
 * photo. The Helpr's answer photo (20261107035259), when there is one, stays under the buyer's side. SHO-442: on a Helpr
 * delivery, "Helpr picked it up" sits on the shop's side and "Helpr dropped it off" on the buyer's, as
 * DeclutterProblemCase's sideShots does; every photo opens in the viewer.
 */
function ProblemSides({ p }: { p: Problem }) {
  const single = useSinglePhotoViewer();
  const buyerPhoto = p.problem_photo_path && isShopProblemPhotoPath(p.problem_photo_path) ? p.problem_photo_path : null;
  const helprPhoto = p.problem_photo_path && !buyerPhoto ? p.problem_photo_path : null;
  const helprDelivery = p.fulfillment === "helpr_delivers";
  const helprPickup = helprDelivery ? p.helpr_pickup_photo_path ?? null : null;
  const helprDropoff = helprDelivery ? p.helpr_dropoff_photo_path ?? null : null;
  return (
    <section className="grid max-w-md grid-cols-2 gap-3" aria-label="Both sides, side by side" data-testid="admin-shops-problem-sides">
      <div className="min-w-0 space-y-1">
        <h5 className="text-xs font-semibold">Shop's side</h5>
        <p className="text-xs text-muted-foreground">{p.ready_at ? `Marked ready ${whenShort(p.ready_at)}` : "Never marked ready"}</p>
        {p.ready_photo_path ? (
          <div data-testid="admin-shops-ready-photo">
            <ShopHandoverPhoto path={p.ready_photo_path} alt="The shop's photo of the order" failText="The shop's photo couldn't load." onOpen={single.show} />
          </div>
        ) : <p className="text-xs text-muted-foreground">No photo from the shop.</p>}
        {helprPickup && (
          <div data-testid="admin-shops-helpr-pickup-photo">
            <p className="text-xs font-semibold">Helpr picked it up</p>
            <ShopHandoverPhoto helpr path={helprPickup} alt="Helpr picked it up" failText="The Helpr's photo couldn't load." onOpen={single.show} />
          </div>
        )}
        {helprDelivery && !helprPickup && <p className="text-xs text-muted-foreground">No pickup photo from the Helpr.</p>}
        {p.shop_side_at && (
          <div className="space-y-1" data-testid="admin-shops-shop-side">
            <p className="text-xs [overflow-wrap:anywhere]">The shop said ({whenShort(p.shop_side_at)}): &ldquo;{p.shop_side_note}&rdquo;</p>
            {p.shop_side_photo_path && <ShopHandoverPhoto path={p.shop_side_photo_path} alt="The shop's photo with its side" failText="The shop's photo couldn't load." onOpen={single.show} />}
          </div>
        )}
      </div>
      <div className="min-w-0 space-y-1">
        <h5 className="text-xs font-semibold">Buyer's side</h5>
        <p className="text-xs text-muted-foreground">Reported {whenShort(p.problem_at)}</p>
        {buyerPhoto && (
          <div data-testid="admin-shops-problem-photo">
            <ShopHandoverPhoto path={buyerPhoto} alt="The buyer's photo with their report" failText="The buyer's photo couldn't load." onOpen={single.show} />
          </div>
        )}
        {!buyerPhoto && !helprPhoto && <p className="text-xs text-muted-foreground">No photo from the buyer.</p>}
        {helprPhoto && (
          <div data-testid="admin-shops-problem-photo">
            <ShopHandoverPhoto helpr path={helprPhoto} alt="The Helpr's photo with their answer" failText="The Helpr's photo couldn't load." onOpen={single.show} />
          </div>
        )}
        {helprDropoff && (
          <div data-testid="admin-shops-helpr-dropoff-photo">
            <p className="text-xs font-semibold">Helpr dropped it off</p>
            <ShopHandoverPhoto helpr path={helprDropoff} alt="Helpr dropped it off" failText="The Helpr's photo couldn't load." onOpen={single.show} />
          </div>
        )}
        {helprDelivery && !helprDropoff && <p className="text-xs text-muted-foreground">No photo from the Helpr at drop-off.</p>}
      </div>
      {single.viewer}
    </section>
  );
}
