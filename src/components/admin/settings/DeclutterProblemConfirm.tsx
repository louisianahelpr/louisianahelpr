/**
 * DEC-576 / FTU-1635 (deep audit 12-03): every decision on the Declutter problems card moves real money (a Stripe
 * refund, a payout, a Helpr's pay, a strike) and none of it can be undone. Each one used to go out on a single tap.
 * Now each opens this confirm first, which says what happens to the money in dollars read from the problem's own
 * detail (what the buyer paid, the buyer fee, the delivery fee, the part amount), then asks the phone's Face ID or
 * fingerprint like Jobs disputes do (requireBiometric). The card fee itself is not in the detail, so it is named, never
 * guessed at; the refund notice the buyer gets carries the exact amount.
 */
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { formatPrice } from "@/lib/declutter/distance";
import type { AdminProblemDetail } from "@/lib/declutter/handover";

export type ProblemDecision = "pay_seller" | "refund_buyer" | "refund_part" | "stuck_none" | "stuck_helpr" | "delivery_damage";

export interface DecisionFacts {
  decision: ProblemDecision;
  /** The fault the decision is sent with (a false report's fault is the reporter's). */
  fault: "seller" | "buyer" | "none" | "helpr";
  strike: boolean;
  /** Set when the admin said the report was false: that side gets a strike for it. */
  falseReporter: "buyer" | "seller" | null;
  partCents: number | null;
  detail: AdminProblemDetail | null;
}

const TITLES: Record<ProblemDecision, string> = {
  pay_seller: "Pay the seller?",
  refund_buyer: "Refund the buyer?",
  refund_part: "Refund part of the price?",
  stuck_none: "Decide as nobody's fault?",
  stuck_helpr: "Decide as the Helpr's fault?",
  delivery_damage: "Decide as damaged in delivery?",
};

/** DEC-584: the two decisions on a free claim, said as what they do. */
const FREE_TITLES: Partial<Record<ProblemDecision, string>> = { pay_seller: "Let the handover stand?", refund_buyer: "Cancel the free pickup?" };

const PRIMARY: Record<ProblemDecision, string> = {
  pay_seller: "Yes, pay the seller",
  refund_buyer: "Yes, refund the buyer",
  refund_part: "Yes, refund part",
  stuck_none: "Yes, nobody's fault",
  stuck_helpr: "Yes, the Helpr's fault",
  delivery_damage: "Yes, damaged in delivery",
};

const DECISION_FINAL = "This moves real money and can't be undone.";

/** What the decision does to the money, in plain sentences, with the dollars the detail has. */
export function decisionWords(f: DecisionFacts): string {
  const d = f.detail;
  const paid = d?.total_cents != null ? formatPrice(d.total_cents) : null;
  const all = paid ? `all ${paid}` : "everything they paid";
  const lines: string[] = [];
  // DEC-584: a free claim ($0 order) moves no money; the decision only keeps or cancels the handover.
  const free = d?.total_cents === 0 && (f.decision === "pay_seller" || f.decision === "refund_buyer");
  if (free) lines.push(f.decision === "pay_seller" ? "The free handover stands." : "The free pickup is cancelled.", "No money moves.");
  else switch (f.decision) {
    case "pay_seller":
      lines.push("The seller is paid for this sale.", paid ? `The buyer gets none of the ${paid} back.` : "The buyer gets nothing back.");
      break;
    case "refund_buyer":
      if (f.fault === "seller") lines.push(`The buyer gets ${all} back to their card.`, "The seller isn't paid and owes the card fee.");
      else if (f.fault === "buyer") lines.push(d?.premium_cents ? `The buyer gets the item price back, not the ${formatPrice(d.premium_cents)} buyer fee.` : "The buyer gets the item price back, not the buyer fee.", "The seller isn't paid.");
      else if (f.fault === "helpr") lines.push(`The buyer gets ${all} back, delivery included.`, "The Helpr isn't paid and owes the card fee. The seller isn't paid.");
      else lines.push(paid ? `The buyer gets ${paid} back, less the card fee.` : "The buyer gets what they paid back, less the card fee.", "The seller isn't paid.");
      break;
    case "refund_part":
      lines.push(`The buyer gets ${formatPrice(f.partCents ?? 0)} back and keeps the item.`, "It comes out of the seller's pay for this sale.");
      break;
    case "stuck_none":
      lines.push("The sale is cancelled.", d?.delivery_cents
        ? `The buyer gets ${paid ?? "what they paid"} back, less the ${formatPrice(d.delivery_cents)} delivery fee and the card fee.`
        : "The buyer gets what they paid back, less the delivery fee and the card fee.", "The Helpr is paid for the trip. The seller isn't paid.");
      break;
    case "stuck_helpr":
      lines.push("The sale is cancelled.", `The buyer gets ${all} back.`, "The Helpr isn't paid, owes the card fee and gets a strike. The seller isn't paid.");
      break;
    case "delivery_damage":
      lines.push(`The buyer gets ${all} back.`, "The seller is still paid. The Helpr isn't paid and gets a strike.");
      break;
  }
  if (f.falseReporter) lines.push(`The ${f.falseReporter} gets a strike for a false report.`);
  else if (f.strike && (f.fault === "seller" || f.fault === "buyer") && (f.decision === "pay_seller" || f.decision === "refund_buyer" || f.decision === "refund_part")) {
    lines.push(`The ${f.fault} gets a strike.`);
  } else if (f.strike && f.fault === "helpr" && f.decision === "refund_buyer") lines.push("The Helpr gets a strike.");
  lines.push(free ? "This can't be undone." : DECISION_FINAL);
  return lines.join(" ");
}

export function ProblemDecisionConfirm({ facts, busy, onCancel, onConfirm }: {
  facts: DecisionFacts | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (decision: ProblemDecision) => void;
}) {
  return (
    <BrandConfirmDialog
      open={!!facts}
      onOpenChange={(o) => { if (!o) onCancel(); }}
      title={facts ? (facts.detail?.total_cents === 0 && FREE_TITLES[facts.decision]) || TITLES[facts.decision] : ""}
      description={facts ? <span data-decision-words="">{decisionWords(facts)}</span> : ""}
      primaryLabel={busy ? "Working…" : facts ? PRIMARY[facts.decision] : ""}
      primaryTone="sienna"
      primaryHaptic="warning"
      primaryDisabled={busy}
      onPrimary={(e) => { e.preventDefault(); if (facts) onConfirm(facts.decision); }}
      secondaryLabel="Cancel"
    />
  );
}
