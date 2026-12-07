import type { OpenProblem, ProblemReason } from "@/lib/declutter/handover";
import { isCheckProblem } from "@/lib/declutter/checkProblem";
import type { MsgKey } from "@/lib/i18n/en";
import { t, useLanguage } from "@/lib/i18n/language";
import { decideByWords } from "@/lib/declutter/decideBy";
// Audit 11-30 #7 (High): every word on the note comes from the dictionary (enDeclSell.ts / esDeclSell.ts "dpr.*").
import "@/lib/i18n/enDeclSell";

/** The reason in words both sides can read (the form's own words are the reporter's: "I didn't get it"). */
const REASON_WORDS: Record<ProblemReason, MsgKey> = {
  not_as_described: "dpr.reason.not_as_described",
  damaged: "dpr.reason.damaged",
  not_received: "dpr.reason.not_received",
  no_show: "dpr.reason.no_show",
  safety: "dpr.reason.safety",
  other: "dpr.reason.other",
};

/** The note's headline while a problem is open. */
/** Polish audit 11-27 #60: "Louisiana Helpr" was said three times in two sentences on the To answer card; "we" now. */
const PROBLEM_OPEN_HEADLINE: MsgKey = "dpr.headline";
/**
 * Where the order stands while a problem is open (the server refuses booking and a no-show then: problem_open).
 * NIGHT-BUYINGopenpr-8: it said "On hold while Louisiana Helpr looks at the problem." right above the note's own
 * "Louisiana Helpr is looking", so the tracker now says only where the order stands ("dpr.onHold"). A function, so it
 * is said in the reader's language at the moment it renders.
 */
export const problemOnHold = () => t("dpr.onHold");

/** NIGHT-BUYINGopenpr-8: a buyer's no-show report nobody has answered yet, said once here (the sides box shows only the words). */
function noShowWords(side: "buyer" | "seller", delivery: boolean) {
  if (side === "buyer") return t(delivery ? "dpr.noShow.buyerDelivery" : "dpr.noShow.buyer");
  return t(delivery ? "dpr.noShow.sellerDelivery" : "dpr.noShow.seller");
}

function noShowAnsweredWords(side: "buyer" | "seller", delivery: boolean) {
  if (side === "buyer") return t(delivery ? "dpr.noShowAns.buyerDelivery" : "dpr.noShowAns.buyer");
  return t(delivery ? "dpr.noShowAns.sellerDelivery" : "dpr.noShowAns.seller");
}

/** Who reported it, as the subject of "reported a problem" and as "reported by {by}". */
type By = "you" | "buyer" | "seller" | "helpr";
const REPORTED_KEY: Record<By, MsgKey> = { you: "dpr.reported.you", buyer: "dpr.reported.buyer", seller: "dpr.reported.seller", helpr: "dpr.reported.helpr" };
const BY_KEY: Record<By, MsgKey> = { you: "dpr.by.you", buyer: "dpr.by.buyer", seller: "dpr.by.seller", helpr: "dpr.by.helpr" };

/**
 * Audit 1b D2-2: after "Report a problem", both order cards say a problem is open, with its reason and who reported
 * it. The money is held until an admin decides (declutter_report_problem's notice; the payout waits on it).
 */
/** F360a: the buyer's choice in a sentence (the form says "Refund me" / "Swap / fix it"). */
const WANTS_WORDS: Record<NonNullable<OpenProblem["buyer_wants"]>, MsgKey> = { refund: "dpr.wants.refund", swap_fix: "dpr.wants.swap_fix" };

/**
 * `otherSideAdded`: the side that did not report has already added its side (declutter_order_problem's other_side_at
 * or other_side_note), so the 2-day line stops asking for it.
 */
export function ProblemOpenNote({ problem, side, answered = false, delivery = false, otherSideAdded = false }: { problem: OpenProblem; side: "buyer" | "seller"; answered?: boolean; delivery?: boolean; otherSideAdded?: boolean }) {
  const { t, lang } = useLanguage();
  // NIGHT-BUYINGopenpr-8: "the helpr" was written with a small h; Helpr is a name (the next box says "The Helpr").
  const by: By = problem.reporter_side === side ? "you" : problem.reporter_side === "helpr" ? "helpr" : problem.reporter_side === "buyer" ? "buyer" : "seller";
  // A buyer's no-show report the seller answered (declutter_answer_no_show): whose report it is, and who answered it.
  const noShowByBuyer = problem.reporter_side === "buyer" && problem.reason === "no_show";
  const noShowAnswered = answered && noShowByBuyer;
  // Nobody's report: a sale held 60 days with nobody speaking (20261031004529), or (DEC-569 review) a sold listing an
  // admin sent to Problems after its check, which has its own words and never says "60 days".
  const reported = problem.reporter_side === "system" ? (isCheckProblem(problem) ? t("dpr.systemCheck") : t("dpr.system"))
    : noShowAnswered ? noShowAnsweredWords(side, delivery)
    : noShowByBuyer ? noShowWords(side, delivery)
    // Area 06 L11 (11-18): "Something else, reported by you." read oddly; a report with no named reason says who reported it.
    : problem.reason === "other" || !REASON_WORDS[problem.reason] ? t(REPORTED_KEY[by])
    : t("dpr.reasonBy", { reason: t(REASON_WORDS[problem.reason]), by: t(BY_KEY[by]) });
  const PROBLEM_NEXT = t("dpr.next");
  // FTU-0820 (audit 12-03): when we usually decide (decide_by, 48 h after it opened, display only), so both sides know
  // how long the money waits and by when to add their side. Once that time has passed it says so instead of a date.
  // A buyer's no-show report nobody has answered runs on the 24-hour answer rule (dpr.noShow.*, and the buyer gets it
  // all back if no answer comes), not the 2-day one, so the 2-day line waits until it is answered. A Helpr's "the seller
  // wasn't there" report has no answer rule (an admin decides it), so it keeps the line.
  const decideAt = problem.decide_by ? Date.parse(problem.decide_by) : NaN;
  const noShowWaiting = noShowByBuyer && !answered;
  const decideLine = !Number.isFinite(decideAt) || noShowWaiting ? null
    : decideAt < Date.now() ? t("dpr.decideLate")
    // FTU-0820 review: "Add your side before then" only while this side still owes it; the date in the reader's language.
    : t(problem.reporter_side === side || otherSideAdded ? "dpr.decideBy" : "dpr.decideByAddSide", { when: decideByWords(problem.decide_by!, lang) });
  return (
    <div role="status" className="rounded-xl border border-border px-3 py-2 text-ds-13" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }} data-problem-open="">
      <p className="font-semibold">{t(PROBLEM_OPEN_HEADLINE)}</p>
      <p className="text-muted-foreground">
        {/* NIGHT-BUYINGopenpr-8 (seller's held card): the money line under the tracker already says "Your $40 is held
            while Louisiana Helpr looks at the problem." (MoneyNote, SellerDeliveryMoney, payoutLine), with the amount and
            only while it is really held, so the note no longer says it a second time. A free giveaway has no money. */}
        {side === "seller" ? reported : `${reported} ${t("dpr.nobodyPaid")}`}
      </p>
      {/* F360a (owner 11-11): what the reporting buyer asked for, to both sides; Louisiana Helpr still decides. */}
      {problem.reporter_side === "buyer" && problem.buyer_wants && (
        <p className="text-foreground" data-problem-wants="">{t(side === "buyer" ? "dpr.youAskedFor" : "dpr.buyerAsksFor", { wants: t(WANTS_WORDS[problem.buyer_wants]) })}</p>
      )}
      <p className="text-muted-foreground" data-problem-next="">{PROBLEM_NEXT}</p>
      {decideLine && <p className="text-muted-foreground" data-problem-decide-by="">{decideLine}</p>}
    </div>
  );
}
