import type { OpenProblem, ProblemReason } from "@/lib/declutter/handover";

/** The reason in words both sides can read (the form's own words are the reporter's: "I didn't get it"). */
const REASON_WORDS: Record<ProblemReason, string> = {
  not_as_described: "Not as described",
  damaged: "Damaged",
  not_received: "Not received",
  no_show: "Someone didn't show",
  safety: "Felt unsafe",
  other: "Something else",
};

/** The note's headline while a problem is open. */
/** Polish audit 11-27 #60: "Louisiana Helpr" was said three times in two sentences on the To answer card; "we" now. */
const PROBLEM_OPEN_HEADLINE = "Problem reported. We're looking at it.";
/**
 * Where the order stands while a problem is open (the server refuses booking and a no-show then: problem_open).
 * NIGHT-BUYINGopenpr-8: it said "On hold while Louisiana Helpr looks at the problem." right above the note's own
 * "Louisiana Helpr is looking", so the tracker now says only where the order stands.
 */
export const PROBLEM_ON_HOLD = "On hold until the problem is decided.";
/**
 * NIGHT-BUYINGopenpr-6: a held order said nothing of what happens next. The decision sends both sides a notice
 * (declutter_admin_decide_problem: declutter_notify to buyer and seller, "Louisiana Helpr decided"). No time is said:
 * there is no deadline on a decision or on adding a side (declutter_problems has none), so none is promised.
 */
const PROBLEM_NEXT = "Next: we read both sides, then send you both a notice with what we decide.";

/** NIGHT-BUYINGopenpr-8: a buyer's no-show report nobody has answered yet, said once here (the sides box shows only the words). */
function noShowWords(side: "buyer" | "seller", delivery: boolean) {
  if (side === "buyer") return delivery ? "You reported it wasn't delivered." : "You reported the seller didn't show.";
  return delivery ? "The buyer reported it wasn't delivered." : "The buyer reported you didn't show.";
}

function noShowAnsweredWords(side: "buyer" | "seller", delivery: boolean) {
  if (side === "buyer") return delivery ? "You reported it wasn't delivered, and the seller answered." : "You reported the seller didn't show, and the seller answered.";
  return delivery ? "The buyer reported it wasn't delivered, and you answered." : "The buyer reported you didn't show, and you answered.";
}

/**
 * Audit 1b D2-2: after "Report a problem", both order cards say a problem is open, with its reason and who reported
 * it. The money is held until an admin decides (declutter_report_problem's notice; the payout waits on it).
 */
/** F360a: the buyer's choice in a sentence (the form says "Refund me" / "Swap / fix it"). */
const WANTS_WORDS: Record<NonNullable<OpenProblem["buyer_wants"]>, string> = { refund: "a refund", swap_fix: "a swap or a fix" };

export function ProblemOpenNote({ problem, side, answered = false, delivery = false }: { problem: OpenProblem; side: "buyer" | "seller"; answered?: boolean; delivery?: boolean }) {
  // NIGHT-BUYINGopenpr-8: "the helpr" was written with a small h; Helpr is a name (the next box says "The Helpr").
  const by = problem.reporter_side === side ? "you" : problem.reporter_side === "helpr" ? "the Helpr" : `the ${problem.reporter_side}`;
  // A buyer's no-show report the seller answered (declutter_answer_no_show): whose report it is, and who answered it.
  const noShowByBuyer = problem.reporter_side === "buyer" && problem.reason === "no_show";
  const noShowAnswered = answered && noShowByBuyer;
  // Nobody's report: a sale held 60 days with nobody speaking (20261031004529).
  const reported = problem.reporter_side === "system" ? "Nobody has confirmed this handover for 60 days."
    : noShowAnswered ? noShowAnsweredWords(side, delivery)
    : noShowByBuyer ? noShowWords(side, delivery)
    // Area 06 L11 (11-18): "Something else, reported by you." read oddly; a report with no named reason says who reported it.
    : problem.reason === "other" || !REASON_WORDS[problem.reason] ? `${by === "you" ? "You" : by.charAt(0).toUpperCase() + by.slice(1)} reported a problem.`
    : `${REASON_WORDS[problem.reason]}, reported by ${by}.`;
  return (
    <div role="status" className="rounded-xl border border-border px-3 py-2 text-ds-13" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }} data-problem-open="">
      <p className="font-semibold">{PROBLEM_OPEN_HEADLINE}</p>
      <p className="text-muted-foreground">
        {/* NIGHT-BUYINGopenpr-8 (seller's held card): the money line under the tracker already says "Your $40 is held
            while Louisiana Helpr looks at the problem." (MoneyNote, SellerDeliveryMoney, payoutLine), with the amount and
            only while it is really held, so the note no longer says it a second time. A free giveaway has no money. */}
        {side === "seller" ? reported : `${reported} Nobody is paid until we decide.`}
      </p>
      {/* F360a (owner 11-11): what the reporting buyer asked for, to both sides; Louisiana Helpr still decides. */}
      {problem.reporter_side === "buyer" && problem.buyer_wants && (
        <p className="text-foreground" data-problem-wants="">{side === "buyer" ? "You asked for" : "The buyer asks for"}: {WANTS_WORDS[problem.buyer_wants]}.</p>
      )}
      <p className="text-muted-foreground" data-problem-next="">{PROBLEM_NEXT}</p>
    </div>
  );
}
