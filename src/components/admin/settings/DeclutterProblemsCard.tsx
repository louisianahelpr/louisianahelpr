import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { confirmConsequential } from "@/lib/toastPolicy";
import { Button } from "@/components/ui/button";
import { useFeature } from "@/hooks/useFeature";
import { decideByWords } from "@/lib/declutter/decideBy";
import { problemWhen } from "@/lib/declutter/adminProblemWords";
import { OrderFindLink } from "./DeclutterOrderFindLink";
import { adminDecideDeliveryDamage, adminDecideStuckDelivery, adminDecideProblem, fetchOpenProblemsWithDetail, handoverPhotoUrl, withDecideBy, type AdminProblem, type AdminProblemDetail } from "@/lib/declutter/handover";
import { isCheckProblem } from "@/lib/declutter/checkProblem";
import { offerCentsFromInput } from "@/lib/declutter/refundRequests";
import { photoPublicUrl } from "@/lib/declutter/api";
import { squarePhotoUrl, THUMB_PHOTO_PX } from "@/lib/declutter/photoSizes";
import { FallbackImg } from "@/components/declutter/FallbackImg";
import { formatPrice } from "@/lib/declutter/distance";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { AdminCard } from "../AdminViewShell";
import { fetchProblemCase } from "@/lib/declutter/adminProblemCase";
import { HelprPhoto, ProblemCaseView } from "./DeclutterProblemCase";
import { ProblemTalk } from "./DeclutterProblemTalk";
import { DeclutterRedeliver } from "./DeclutterRedeliver";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { requireBiometric } from "@/lib/biometricGate";
import { ProblemDecisionConfirm, type ProblemDecision } from "./DeclutterProblemConfirm";
import { ProblemPeople } from "./DeclutterProblemPeople";
import { SignedProblemPhoto } from "./SignedProblemPhoto";
import { SEEDED_FRESH_MS, seedAdminProblemReads } from "@/lib/declutter/adminProblemSeed";
import { RefundRequestBlock, safetyFirst } from "./DeclutterProblemRefundRequest";
import { ManagerShare, ShipmentFacts, useOrderExtras } from "./DeclutterShipmentFacts";
import { CheckHoldPrompt } from "./DeclutterCheckHoldPrompt";
import { useAuthReady } from "@/hooks/useAuthReady";

/**
 * Declutter problems waiting for an admin (spec rows 15, 67, 96; B54):
 * a buyer or seller reported a problem on a paid sale, which holds the money.
 * The admin decides: refund the buyer or pay the seller, says whose fault it
 * was (that fixes who bears the card fee: seller fault = full refund paid by
 * the seller, buyer fault = item price back, no fault = card fee kept, owner
 * 2026-10-15), and may give a strike. No split (B54). The server refuses a
 * non-admin and a problem already decided (declutter_admin_decide_problem,
 * audit-logged). Shown while the 'declutter' switch is on for this admin, and
 * always while a problem is open (row 62: paid sales go on with the switch off).
 *
 * Slice 5 (Helpr delivery): an item reported damaged or not received that the
 * Helpr already has is decided with "Damaged in delivery" (row 43: the buyer
 * gets everything back, the seller is paid, the Helpr is not paid and gets a
 * strike); the server refuses "Refund the buyer" there, because that path
 * pays the Helpr for the trip (B69). A Helpr's "the seller wasn't there"
 * report arrives here too, reported by the Helpr.
 *
 * AL-5 (anti-lying #5, 20261029000048): "Was the report true?" is its own explicit question. "No, it was false"
 * puts the fault on the reporter's side, leaves only the decision that goes against the reporter (a buyer's false
 * report: pay the seller; a seller's: refund the buyer), and gives the REPORTER a Declutter strike for a false
 * report (3 strikes = locked out of Declutter). Only for a buyer's or a seller's report; the server refuses
 * anything else (false_report_mismatch).
 */
type ProblemRow = AdminProblem;

const when = problemWhen;

/**
 * A2-13 (audit2 SH2-4): the item, the money, both people and the handover
 * photos, so the admin decides from the card. Absent until
 * declutter_admin_open_problems is on prod (detail is null then).
 */
function ProblemDetail({ d, orderId }: { d: AdminProblemDetail; orderId: string }) {
  const title = d.item_titles[0] ?? "Item";
  const more = d.item_titles.length - 1;
  const money = [
    // DEC-589: items_cents is already net of the bundle discount, so the discount is a note on the items, never a minus.
    d.items_cents != null && `items ${formatPrice(d.items_cents)}${d.bundle_discount_cents ? ` (after a ${formatPrice(d.bundle_discount_cents)} bundle discount)` : ""}`,
    d.delivery_cents ? `delivery ${formatPrice(d.delivery_cents)}` : null,
    d.premium_cents != null && `buyer fee ${formatPrice(d.premium_cents)}`,
    d.tax_cents ? `tax ${formatPrice(d.tax_cents)}` : null,
  ].filter(Boolean).join(", ");
  return (
    <div className="space-y-3">
      <div className="flex gap-3">
        {d.item_photo_paths[0] ? (
          <FallbackImg src={squarePhotoUrl(photoPublicUrl(d.item_photo_paths[0]), THUMB_PHOTO_PX) ?? photoPublicUrl(d.item_photo_paths[0])} retrySrc={photoPublicUrl(d.item_photo_paths[0])} width={THUMB_PHOTO_PX} height={THUMB_PHOTO_PX} decoding="async" alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover bg-muted" />
        ) : null}
        <div className="min-w-0 space-y-0.5">
          <p className="font-semibold [overflow-wrap:anywhere]">{title}{more > 0 ? ` and ${more} more` : ""}</p>
          {/* DEC-584: a free claim has no money, so no Paid line. */}
          {isFreeOrder(d) ? <p className="text-ds-13" data-free-claim="">Free item</p> : d.total_cents != null && (
            <p className="text-ds-13">Paid {formatPrice(d.total_cents)}{money ? <span className="text-muted-foreground"> ({money})</span> : null}</p>
          )}
          {/* DEC-577: each name opens the profile, with that side's strikes and a message button. */}
          <ProblemPeople d={d} orderId={orderId} />
        </div>
      </div>
      {d.confirmed_at ? (
        <p className="text-ds-11 text-muted-foreground">Handover confirmed {when(d.confirmed_at)}{d.confirmed_by ? ` (${CONFIRMED_BY_WORDS[d.confirmed_by] ?? d.confirmed_by})` : ""}.</p>
      ) : null}
    </div>
  );
}

/**
 * DEC-584: a free claim (paid_with 'free') is the only $0 order: prod read 12-12, 38 orders, total_cents = 0 on exactly
 * the 1 free one. No card, no fee, no refund: the decision is only whether the handover stands.
 */
export function isFreeOrder(d: AdminProblemDetail | null | undefined): boolean {
  return d?.total_cents === 0;
}

const CONFIRMED_BY_WORDS: Record<string, string> = {
  scan: "the seller scanned the buyer's code",
  code: "the seller typed the buyer's code",
  buyer: "the buyer said they got it",
  porch: "porch photos",
  auto: "automatically, nobody objected in time",
  admin: "by an admin",
};

const REASON_WORDS: Record<string, string> = {
  not_as_described: "Not as described",
  damaged: "Damaged",
  not_received: "Not received",
  no_show: "Someone didn't show",
  safety: "Safety",
  other: "Something else",
};

/**
 * DEC-236: whose words other_side_* holds. A buyer's report: the seller's; a seller's report: the buyer's; a Helpr's or
 * the system's: the seller's (20261213072439 puts the buyer's in buyer_side_*).
 */
function otherSideOf(reporterSide: string): "buyer" | "seller" {
  return reporterSide === "seller" ? "buyer" : "seller";
}

/**
 * A problem nobody reported (reporter_side 'system'): the 60-day held sale, or (DEC-569, 20261207102543) a sold
 * listing that failed its check, sent here by an admin to refund the buyer. Its note's opening words say which
 * (CHECK_PROBLEM_NOTE_START); the flag itself is on the Sales waiting on a check row, never in the note.
 */
function systemHeading(note: string): string {
  return isCheckProblem({ reporter_side: "system", note }) ? "Failed its check after it sold · sent by an admin" : "Held 60 days · nobody has said anything";
}

/**
 * D2-3: a buyer's or seller's problem photo (the private declutter-handover bucket, a signed link). DEC-582: it shows a
 * placeholder while loading, says when it couldn't load (with Try again), and opens in the photo viewer.
 */
function SidePhoto({ path, alt }: { path: string; alt: string }) {
  return <SignedProblemPhoto queryKey={["declutter", "problem-photo", path]} sign={() => handoverPhotoUrl(path)} alt={alt} />;
}

function ProblemItem({ row, onCheckDecided }: { row: ProblemRow; onCheckDecided?: (sellerId: string, sellerName: string | null) => void }) {
  const qc = useQueryClient();
  // DEC-599: the server refuses a decision on a sale the admin bought or sold, so the card says so instead of offering buttons.
  const { user } = useAuthReady();
  const mine = !!user?.id && (user.id === row.detail?.buyer_id || user.id === row.detail?.seller_id);
  // FTUD-62 / FTUD-63: tracking and delivery proof on a shipped order, and the seller's manager with their share.
  const extras = useOrderExtras([row.order_id]);
  const x = extras.data?.[row.order_id];
  // DEC-581: no fault is picked to start with. "Nobody's" used to be preselected, so a forgotten choice kept the card fee
  // from a buyer the seller let down. Every decision that uses the fault waits until one is picked.
  const [fault, setFault] = useState<"" | "seller" | "buyer" | "none" | "helpr">("");
  const [strike, setStrike] = useState(false);
  const [note, setNote] = useState("");
  const [falseReport, setFalseReport] = useState(false);
  // D2-14 (owner 2026-10-29: allow partial): pre-filled with the seller's last part offer, when there was one.
  const offer = row.detail?.refund_offer_cents ?? null;
  const [part, setPart] = useState(offer ? (offer / 100).toFixed(2) : "");
  const partCents = offerCentsFromInput(part);
  const itemsCents = row.detail?.items_cents ?? null;
  const partOk = partCents !== null && itemsCents !== null && partCents < itemsCents;
  const free = isFreeOrder(row.detail);
  const canPart = row.detail?.order_status === "handed_over" && !free;
  // A Helpr's report is a delivery matter: it is never marked false here.
  const reporter = row.reporter_side === "buyer" || row.reporter_side === "seller" ? row.reporter_side : null;
  // A false report goes against the reporter: the one decision left.
  const againstReporter = reporter === "buyer" ? "pay_seller" : "refund_buyer";
  const falseOn = falseReport && reporter !== null;
  // LEAD-ADMIN-HELPR-FAULT (owner rule 10-30 "Helpr's fault, Helpr bears it"): on a Helpr delivery the Helpr can be at
  // fault, which is a full refund only (the server refuses the rest: helpr_fault_not_possible).
  const helprFault = fault === "helpr" && !falseOn;
  const faultPicked = falseOn || fault !== "";
  const sentFault = falseOn ? (reporter as "buyer" | "seller") : fault === "" ? "none" : fault;
  // B42 (BUY-36 screen check): the two Helpr decisions fit different moments, and the server refuses each outside its
  // own: "The Helpr's" fault while the Helpr has the job but never picked it up (helpr_fault_not_possible), the
  // can't-finish decision only once the Helpr has it (not_a_delivery_in_transit). The order's steps (the same read
  // ProblemCaseView makes, so no second request) say which; until they are known both are offered, as before.
  // DEC-604: seeded from the list read when the server carries it (seedAdminProblemReads), so no read of its own then.
  const kase = useQuery({ queryKey: ["declutter", "admin-problem-case", row.id], queryFn: () => fetchProblemCase(row.id), staleTime: SEEDED_FRESH_MS });
  const steps = kase.data ?? null;
  const helprDelivery = !!row.detail?.helpr_delivery;
  const helprNeverPickedUp = helprDelivery && (steps ? !!steps.helpr_accepted_at && !steps.helpr_picked_up_at : true);
  const helprHasIt = helprDelivery && (steps ? !!steps.helpr_picked_up_at && !steps.helpr_delivered_at : true);
  const decide = useMutation({
    mutationFn: (decision: "refund_buyer" | "pay_seller" | "refund_part") => {
      const args = [row.id, decision, sentFault, falseOn ? false : strike, note.trim() || null, falseOn] as const;
      return decision === "refund_part" ? adminDecideProblem(...args, partCents) : adminDecideProblem(...args);
    },
    onSuccess: (_r, decision) => {
      const done = free ? (decision === "refund_buyer" ? "Decided: the free pickup is cancelled." : "Decided: the handover stands.")
        : decision === "refund_buyer" ? "Decided: the buyer is refunded."
        : decision === "refund_part" ? `Decided: the buyer gets ${formatPrice(partCents ?? 0)} back and keeps the item.`
          : "Decided: the seller is paid.";
      // DEC-576: toast.success is suppressed app-wide (toastPolicy); a money decision is the sanctioned exception.
      confirmConsequential(falseOn ? `${done} The ${reporter} gets a strike for a false report.` : done);
      // FTUD-59: a failed-check sale's hold stays on after any decision here, so the card asks about it next.
      if (isCheckProblem(row) && row.detail?.seller_id) onCheckDecided?.(row.detail.seller_id, row.detail.seller_name ?? null);
      void qc.invalidateQueries({ queryKey: ["declutter", "admin-problems"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const stuck = useMutation({
    mutationFn: (who: "none" | "helpr") => adminDecideStuckDelivery(row.id, who, note.trim() || null),
    // DEC-576: the stuck-delivery decision said nothing; the card just disappeared.
    onSuccess: (_r, who) => {
      confirmConsequential(who === "helpr"
        ? "Decided: the Helpr's fault. The sale is cancelled, the buyer gets everything back, the Helpr isn't paid and gets a strike."
        : "Decided: nobody's fault. The sale is cancelled, the buyer is refunded less the delivery and card fees, the Helpr is paid for the trip.");
      void qc.invalidateQueries({ queryKey: ["declutter", "admin-problems"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const damage = useMutation({
    mutationFn: () => adminDecideDeliveryDamage(row.id, note.trim() || null),
    onSuccess: () => {
      confirmConsequential("Decided: damaged in delivery. The buyer is refunded, the seller paid, the Helpr not paid.");
      void qc.invalidateQueries({ queryKey: ["declutter", "admin-problems"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  // DEC-576 / FTU-1635: every decision moves money that can't be undone, so each opens a confirm with the dollars,
  // then the phone's Face ID (as Jobs disputes do), and every decision button waits while any decision is sending.
  const [ask, setAsk] = useState<ProblemDecision | null>(null);
  const busy = decide.isPending || stuck.isPending || damage.isPending;
  const confirmed = async (d: ProblemDecision) => {
    setAsk(null);
    if (busy) return;
    const ok = await requireBiometric("Confirm this Declutter decision");
    if (!ok) return;
    if (d === "stuck_none" || d === "stuck_helpr") stuck.mutate(d === "stuck_helpr" ? "helpr" : "none");
    else if (d === "delivery_damage") damage.mutate();
    else decide.mutate(d);
  };
  // "Damaged in delivery" is for an order a Helpr carries; audit2 SH2-4 saw it offered on a seller delivery.
  // Without the detail (server not updated) it stays offered, as before.
  // DEC-580: the server decides damage only once the Helpr picked it up and while the order is still 'paid'
  // (_delivery_damage), so the button shows only then.
  const damagedOrMissing = row.reason === "damaged" || row.reason === "not_received";
  const deliveryReason = damagedOrMissing && helprDelivery && !!steps?.helpr_picked_up_at && row.detail?.order_status === "paid";
  // DEC-580: a plain refund is refused once the Helpr picked up a damaged or missing item (picked up or delivered), and
  // on a delivery the Helpr said they can't finish (declutter_admin_decide_problem, delivery_decision_needed).
  const refundRefused = helprDelivery && !!steps?.helpr_picked_up_at
    && (damagedOrMissing || (!steps.helpr_delivered_at && !!steps.helpr_stuck_at));
  const id = (k: string) => `dcl-prob-${k}-${row.id}`;
  // declutter_answer_no_show: the buyer's report, with the seller's answer as the other side.
  const noShowAnswered = row.reason === "no_show" && row.reporter_side === "buyer" && !!row.detail?.other_side_note;
  return (
    <li className="rounded-xl border border-border p-3 space-y-2">
      <p className="font-semibold">{row.reporter_side === "system" ? systemHeading(row.note) : noShowAnswered ? "The seller didn't show · reported by the buyer · the seller answered" : <>{row.reason === "safety" ? <span className="mr-1 rounded bg-destructive px-1.5 py-0.5 text-ds-11 font-semibold text-destructive-foreground" data-safety-tag="">Safety</span> : null}{REASON_WORDS[row.reason] ?? row.reason} · reported by the {row.reporter_side === "helpr" ? "Helpr" : row.reporter_side}</>}</p>
      <p className="text-ds-11 text-muted-foreground"><OrderFindLink orderId={row.order_id} /> · {problemWhen(row.created_at)}</p>
      {row.decide_by && (
        <p className={new Date(row.decide_by).getTime() < Date.now() ? "text-ds-11 font-semibold text-destructive-ink" : "text-ds-11 text-muted-foreground"} data-decide-by="">
          {new Date(row.decide_by).getTime() < Date.now() ? "Overdue · " : ""}Decide by {decideByWords(row.decide_by)}
        </p>
      )}
      {/* DEC-582: whose words these are. */}
      {row.reporter_side === "buyer" || row.reporter_side === "seller" ? (
        <p className="text-ds-11 font-medium" data-reporter-said="">The {row.reporter_side} said:</p>
      ) : null}
      <p className="text-ds-13 whitespace-pre-line [overflow-wrap:anywhere]">{row.note}</p>
      {/* DEC-257: what the buyer asked for, as the seller sees it. */}
      {row.detail?.buyer_wants ? (
        <p className="text-ds-13" data-buyer-wants="">The buyer asks for: {row.detail.buyer_wants === "refund" ? "a refund" : "a swap or a fix"}</p>
      ) : null}
      {/* DEC-569 review: the note both sides read has no flag in it, and deciding here never lifts the check's payout
          hold (declutter_admin_decide_problem does not touch payout_holds), which freezes all the seller's pay. */}
      {isCheckProblem(row) && <p className="text-ds-11 text-muted-foreground" data-check-hold-note="">The check's flag is on Sales waiting on a check, below. The seller's payout hold holds all their pay, Helpr jobs too. Once you decide, we'll ask if you want to lift it.</p>}
      {row.detail ? <ProblemDetail d={row.detail} orderId={row.order_id} /> : null}
      <ManagerShare x={x} />
      <ShipmentFacts handover={row.detail?.handover ?? ""} x={x} />
      {/* FTUD-210 (12-11): the card was a wall. The evidence (refund request, steps, photos, the other side, the chat)
          is folded under one line; open it to read the case. */}
      <details className="rounded-lg border border-border p-2" data-problem-evidence="">
        <summary className="cursor-pointer text-ds-13 font-medium">Evidence: photos, steps, both sides and the chat</summary>
        <div className="mt-2 space-y-2">
          {/* DEC-244: the refund request behind it: the buyer's words and photos, the return proof, the seller's answer. */}
          {row.detail ? <RefundRequestBlock d={row.detail} /> : null}
          {/* AL-4: the order's steps and both sides' handover photos, side by side with their times and places. */}
          {row.detail ? <ProblemCaseView problemId={row.id} d={row.detail} /> : null}
          {row.reporter_side === "helpr" && (row.photo_paths ?? []).map((p) => <HelprPhoto key={p} path={p} />)}
          {/* D2-3: the reporter's photos, and the other side's words and photos. */}
          {row.reporter_side !== "helpr" && row.reporter_side !== "system" && (row.photo_paths ?? []).map((p, i) => <SidePhoto key={p} path={p} alt={`The ${row.reporter_side}'s photo ${i + 1}`} />)}
          {row.detail?.other_side_note ? (
            <div className="space-y-1" data-admin-other-side="">
              <p className="text-ds-13 [overflow-wrap:anywhere]">
                <span className="font-semibold">{noShowAnswered ? "The seller's answer:" : `The ${otherSideOf(row.reporter_side)}'s side:`}</span> {row.detail.other_side_note}
              </p>
              {(row.detail.other_side_photo_paths ?? []).map((p, i) => <SidePhoto key={p} path={p} alt={`The other side's photo ${i + 1}`} />)}
            </div>
          ) : null}
          {/* DEC-236: a Helpr- or system-reported problem has the buyer's side too, in its own slot, under its own name. */}
          {row.detail?.buyer_side_note ? (
            <div className="space-y-1" data-admin-buyer-side="">
              <p className="text-ds-13 [overflow-wrap:anywhere]">
                <span className="font-semibold">The buyer's side:</span> {row.detail.buyer_side_note}
              </p>
              {(row.detail.buyer_side_photo_paths ?? []).map((p, i) => <SidePhoto key={p} path={p} alt={`The buyer's photo ${i + 1}`} />)}
            </div>
          ) : null}
          {/* AL-6: the buyer and seller's chat and the item questions, kept whole, as sides only. */}
          <ProblemTalk problemId={row.id} />
        </div>
      </details>
      {mine ? (
        <p className="text-ds-13 font-medium" data-own-sale="">This is your own sale. Another admin must decide it.</p>
      ) : (<>
      {reporter ? (
        <fieldset className="space-y-1">
          <legend className="text-ds-11 font-medium">Was the report true?</legend>
          <label className="flex min-h-11 items-center gap-2 text-ds-13">
            <input type="radio" className="h-4 w-4 min-h-0 min-w-0 shrink-0" style={{ accentColor: "hsl(var(--primary))" }} name={id("truth")} checked={!falseReport} onChange={() => setFalseReport(false)} />
            Yes, or I can't tell
          </label>
          <label className="flex min-h-11 items-center gap-2 text-ds-13">
            <input type="radio" className="h-4 w-4 min-h-0 min-w-0 shrink-0" style={{ accentColor: "hsl(var(--primary))" }} name={id("truth")} checked={falseReport} onChange={() => { setFalseReport(true); setStrike(false); }} />
            No, it was false: the {reporter} gets a strike for a false report
          </label>
          {falseReport ? (
            <p className="text-ds-11 text-muted-foreground">
              The fault is the {reporter}'s, and only "{againstReporter === "pay_seller" ? (free ? "Let the handover stand" : "Pay the seller") : (free ? "Cancel the pickup" : "Refund the buyer")}" is left.
              3 strikes lock them out of Declutter.
            </p>
          ) : null}
        </fieldset>
      ) : null}
      <label htmlFor={id("fault")} className="block text-ds-11 font-medium">Whose fault?</label>
      <NativeSelect id={id("fault")}
        value={falseOn ? (reporter as string) : fault} disabled={falseOn}
        onChange={(e) => { const f = e.target.value as "seller" | "buyer" | "none" | "helpr"; setFault(f); if (f === "none") setStrike(false); }}>
        <option value="" disabled>Choose whose fault…</option>
        <option value="none">Nobody's</option>
        <option value="seller">The seller's</option>
        <option value="buyer">The buyer's</option>
        {helprNeverPickedUp ? <option value="helpr">The Helpr's</option> : null}
      </NativeSelect>
      {!faultPicked ? <p className="text-ds-11 font-medium" data-pick-fault-first="">{free ? "Pick whose fault it was first." : "Pick whose fault it was first. It decides who pays the card fee."}</p> : null}
      {!free && <p className="text-ds-11 text-muted-foreground" data-fee-rules="">
        If you refund. Seller's fault: all of it back, the seller owes the card fee. Buyer's fault: the item price back.
        Nobody's: all of it back minus the card fee.
        {helprNeverPickedUp ? " The Helpr's fault (they took it and never picked it up) = the whole payment back, delivery included; the Helpr isn't paid and owes the card fee." : ""}
      </p>}
      <label className="flex min-h-11 items-center gap-2 text-ds-13">
        <input type="checkbox" className="h-[18px] w-[18px] min-h-0 min-w-0 shrink-0" style={{ accentColor: "hsl(var(--primary))" }} checked={strike && !falseOn} disabled={fault === "none" || fault === "" || falseOn} onChange={(e) => setStrike(e.target.checked)} />
        Give the at-fault side a strike
      </label>
      {/* B48 (lead 10-31): the seller's no-show report already struck this Helpr for this delivery (one per delivery),
          so a Helpr strike here adds nothing. Shown whenever the Helpr's fault is the choice. */}
      {helprFault && kase.data?.helpr_has_delivery_strike ? (
        <p role="note" data-helpr-already-struck="" className="text-ds-11 font-medium text-[hsl(var(--amber-ink))]">
          This Helpr already has a strike for this delivery. Ticking the box won't give them a second one.
        </p>
      ) : null}
      {/* DEC-229 (deep audit 12-03): the old label promised both people would read it, but the note is stored in
          declutter_problems.admin_note only: no decision notice carries it and declutter_order_problem leaves it out (kept
          internal on purpose, guarded by declutterProblemDecisionNotices.test.ts and declutterOrderProblemDecision.test.ts).
          So the label says it isn't sent to them. It was a bare <input> that preflight drew with no border; now the shared Textarea. */}
      {/* FTUD-295: a short label; the data-download fact stays as a quiet hint under the box. */}
      <label htmlFor={id("note")} className="block text-ds-11 font-medium">Private note (not sent to either side)</label>
      <Textarea id={id("note")} data-admin-note="" rows={3} maxLength={1000} className="min-h-[72px]" aria-describedby={id("note-hint")}
        value={note} onChange={(e) => setNote(e.target.value)} />
      <p id={id("note-hint")} className="text-ds-11 text-muted-foreground" data-admin-note-hint="">It's only in their data download if they ask for one.</p>
      <ProblemDecisionConfirm busy={busy} onCancel={() => setAsk(null)} onConfirm={(d) => void confirmed(d)}
        facts={ask ? { decision: ask, fault: sentFault, strike: falseOn ? false : strike, falseReporter: falseOn ? reporter : null, partCents, detail: row.detail ?? null } : null} />
      <fieldset disabled={busy} className="contents">
      <div data-admin-decide="" className="flex flex-wrap gap-2">
        {/* DEC-580: the server always refuses "Pay the seller" on a Helpr's report (delivery_decision_needed). */}
        {row.reporter_side !== "helpr" && (
          <Button variant="outline" onClick={() => setAsk("pay_seller")} disabled={decide.isPending || !faultPicked || helprFault || (falseOn && againstReporter !== "pay_seller")}>{free ? "Let the handover stand" : "Pay the seller"}</Button>
        )}
        {!refundRefused && (
          <Button onClick={() => setAsk("refund_buyer")} disabled={decide.isPending || !faultPicked || (falseOn && againstReporter !== "refund_buyer")}>{free ? "Cancel the pickup" : "Refund the buyer"}</Button>
        )}
      </div>
      </fieldset>
      {refundRefused && !falseOn ? (
        <p className="text-ds-11 text-muted-foreground" data-refund-refused="">The Helpr has this item, so decide it with the delivery buttons below.</p>
      ) : null}
      {canPart && !falseOn && !helprFault && !refundRefused && (
        <div className="space-y-1" data-admin-part-refund="">
          <label htmlFor={id("part")} className="block text-ds-11 font-medium">Or refund part of the price (the buyer keeps the item)</label>
          {offer ? <p className="text-ds-11 text-muted-foreground">The seller offered {formatPrice(offer)}.</p> : null}
          {/* FTUD-296: a "$" in front of the box and the item price beside it, so the admin knows the ceiling. */}
          <div data-admin-part-row="" className="flex flex-wrap items-center gap-2">
            <div className="relative w-32">
              <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ds-13 text-muted-foreground" data-admin-part-dollar="">$</span>
              <input id={id("part")} inputMode="decimal" className="w-full rounded-lg border border-input bg-background py-2 pl-7 pr-3 text-ds-13"
                value={part} onChange={(e) => setPart(e.target.value)} placeholder="0.00" />
            </div>
            {itemsCents ? <span className="text-ds-11 text-muted-foreground" data-admin-part-of="">of {formatPrice(itemsCents)} item price</span> : null}
            <Button variant="outline" onClick={() => setAsk("refund_part")} disabled={busy || !partOk || !faultPicked}>Refund part</Button>
          </div>
          {part.trim() && !partOk ? (
            <p className="text-ds-11 text-destructive-ink" role="alert">Enter an amount above $0 and below the item price{itemsCents ? ` (${formatPrice(itemsCents)})` : ""}.</p>
          ) : null}
        </div>
      )}
      {/* DEC-204: a Helpr's "the seller wasn't there" on a delivery not picked up yet can go to another Helpr. */}
      {row.reporter_side === "helpr" && row.reason === "no_show" && helprNeverPickedUp && (
        <DeclutterRedeliver problemId={row.id} fault={sentFault} strike={strike} note={note.trim() || null} busy={busy || !faultPicked} />
      )}
      {/* BUY-36: a delivery the Helpr still has and can't finish is decided by fault. */}
      {helprHasIt && !falseOn && (
        <div className="space-y-1" data-admin-stuck-delivery="">
          <p className="text-ds-11 text-muted-foreground">
            If the Helpr has it and can't finish. Nobody's fault: the sale is cancelled, the buyer gets back all but the delivery fee and the card fee, the
            Helpr is paid for the trip. The Helpr's fault: the sale is cancelled, the buyer gets everything back, the Helpr isn't paid, owes the card fee and gets a strike. The seller isn't paid either way.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setAsk("stuck_none")} disabled={busy}>Nobody's fault</Button>
            <Button variant="outline" onClick={() => setAsk("stuck_helpr")} disabled={busy}>The Helpr's fault</Button>
          </div>
        </div>
      )}
      {deliveryReason && !falseOn && (
        <div className="space-y-1">
          <p className="text-ds-11 text-muted-foreground">
            On a Helpr delivery the Helpr already has, decide damage here: the buyer gets everything back, the seller is
            still paid, the Helpr is not paid and gets a strike.
          </p>
          <Button variant="outline" onClick={() => setAsk("delivery_damage")} disabled={busy}>
            Damaged in delivery
          </Button>
        </div>
      )}
      </>)}
    </li>
  );
}

/** `includeTest`: the "Show test listings" switch on the Declutter review card (AdminDeclutter holds it, D2-4). */
export function DeclutterProblemsCard({ includeTest = false }: { includeTest?: boolean }) {
  const on = useFeature("declutter");
  // FTUD-59: the seller whose failed-check sale was just decided, so the card asks about their payout hold.
  const [holdAsk, setHoldAsk] = useState<{ sellerId: string; sellerName: string | null } | null>(null);
  const qc = useQueryClient();
  const open = useQuery({
    // ["declutter", "admin-problems"] stays the prefix a decision invalidates.
    queryKey: ["declutter", "admin-problems", includeTest ? "with-test" : "real-only"],
    // A3-74: each with its decide-by, the overdue ones first.
    // DEC-257: safety reports first, then the overdue ones, then the rest.
    // DEC-604: the case, the chat and every photo link come with the list (one read, one signing per bucket).
    queryFn: async () => {
      const rows = await fetchOpenProblemsWithDetail(includeTest);
      await seedAdminProblemReads(qc, rows);
      return safetyFirst(await withDecideBy(rows));
    },
  });
  // Row 62: paid sales (and their problems) carry on with the switch off, so an open problem always shows
  // (lh-authz-rls review 4.1); with the switch off and nothing open, the card stays hidden.
  if (!on && !(open.data?.length) && !holdAsk) return null;
  return (
    <AdminCard title="Problems on paid sales" subtitle={includeTest
      ? "Reported problems on paid sales, test accounts' included. The money waits for your decision."
      : "Reported problems on paid sales. The money waits for your decision."}>
      {holdAsk ? <CheckHoldPrompt sellerId={holdAsk.sellerId} sellerName={holdAsk.sellerName} onDone={() => setHoldAsk(null)} /> : null}
      {open.isError ? (
        <p className="text-ds-13" role="alert">{declutterErrorMessage(open.error)}</p>
      ) : open.isLoading ? (
        <p className="text-ds-13 text-muted-foreground" role="status">Loading…</p>
      ) : (open.data ?? []).length === 0 ? (
        <p className="text-ds-13 text-muted-foreground">No open problems.</p>
      ) : (
        <ul className="space-y-3">
          {(open.data ?? []).map((row) => <ProblemItem key={row.id} row={row} onCheckDecided={(sellerId, sellerName) => setHoldAsk({ sellerId, sellerName })} />)}
        </ul>
      )}
    </AdminCard>
  );
}
