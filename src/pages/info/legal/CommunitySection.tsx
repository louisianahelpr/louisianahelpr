import { Link } from "react-router-dom";
import {
  Briefcase, Handshake, Wallet, Scale, ShieldAlert, Receipt, DollarSign,
  CheckCircle, XCircle, AlertTriangle, Ban, Clock, FileText, Shield, Siren,
} from "lucide-react";
import { PolicyDocHrefContext, PolicyRowItem, PolicySection, type PolicyDoc } from "@/components/policy/CollapsedPolicy";
import { useContext, type ComponentProps } from "react";
import { HideOnSearch, TldrCard, PolicyFooter, TaxGuidanceLine } from "./LegalChrome";
import { LAST_UPDATED } from "./legalSections";
// The reliability ladder is stated ONCE, in reliabilityLadder.ts, which
// reliabilityLadder.parity.test.ts pins to the SQL that enforces it. This page
// used to restate it as its own three-bullet list ending in an automatic
// permanent ban at the 3rd strike — the SQL has four rungs and, since
// 20260829010000, never bans automatically at all. Binding copy in a legal
// document is the LAST place a restated consequence should live.
// Same rule for the no-show ladder, which this page stated as "instant
// permanent ban" — never true (the first report has always been a warning) and
// doubly false since 20260831183302 moved the second report onto the shared
// reviewable rung. Binding copy in a legal document is the LAST place a
// restated consequence should live.
import { RELIABILITY_LADDER_RUNGS, NO_SHOW_LADDER_SENTENCE, CANCELLATION_LADDER_RUNGS, FINAL_WARNING_ENDS, NO_SHOW_ROW_ANCHOR } from "@/lib/reliabilityLadder";
// Derive the approval and payout schedule instead of restating it in prose.
// These are the platform's binding promises about when money moves, so they
// must follow the config the cron enforces (guarded by escrowTiming.parity.test).
// Owner 2026-10-23: nothing is paid without the poster's approval; past the
// approval window Helpr support steps in, and the payout is sent
// STANDARD_PAYOUT_PHRASE. NOTE: the 72h figures in the DISPUTE steps below are a
// DIFFERENT deadline (dispute_deadline / revision_acceptance_deadline).
import {
  APPROVAL_WINDOW_HOURS,
  REVISION_AND_DISPUTE_WINDOW_HOURS,
  STANDARD_PAYOUT_PHRASE,
} from "../../../../supabase/functions/_shared/escrowTiming";
import { GUARANTEE_RULES } from "@/lib/guarantee/rules";
// Budget limits and cancellation percentages are binding money figures. They
// were restated here as literals ("$10", "25%") while the app enforced
// `moneyLimits.ts` — exactly the drift that file exists to prevent — so this
// page now derives every one of them.
import {
  MIN_JOB_BUDGET_DOLLARS,
  MAX_JOB_BUDGET_DOLLARS,
  FORM_1099K_TRANSACTION_THRESHOLD,
  form1099kGrossLabel,
  formatDollarsWhole,
} from "@/lib/moneyLimits";

/**
 * FTU-0922/FTU-1533 (first-time audit 12-3): the one timeline Help and the Rules share. It said "request a revision
 * first → file a dispute → admin decides. Each step has a 72-hour window", which left out the 24-hour approval window
 * and the Helpr Guarantee after approval. Every number comes from the constant behind its clock. Help's "I'm not happy
 * with the work" steps (helpCenterContent.ts COMMON_PROBLEMS) tell the same clocks in the same order.
 * English for every reader, like the rest of the Rules body (Q3-10 review: one card, one language), so the
 * fd.legal.rulesFixTimeline key is not read here.
 */
const FixTimeline = () => {
  const a = APPROVAL_WINDOW_HOURS;
  const r = REVISION_AND_DISPUTE_WINDOW_HOURS;
  const g = GUARANTEE_RULES.claimWindowHours;
  const b = (n: number) => <strong className="font-semibold">{n} hours</strong>;
  return (
    <span data-rules-fix-timeline="">
      Before you approve: you have {b(a)} after the Helpr marks it done to approve it or ask for a change. Ask for a
      change and the Helpr has {b(r)} to fix it, then you have {b(r)} to accept the fix or open a dispute. If a dispute
      isn’t settled, our team decides, and the money stays held until then. After you approve: a one-Helpr job is
      covered by the Helpr Guarantee for {b(g)}. Tap Not done right on the job page.
    </span>
  );
};

/** The same timeline as one plain string (what the guard compares the page to). */
export const fixTimelineText = (a: number, r: number, g: number): string =>
  `Before you approve: you have ${a} hours after the Helpr marks it done to approve it or ask for a change. Ask for a change and the Helpr has ${r} hours to fix it, then you have ${r} hours to accept the fix or open a dispute. If a dispute isn’t settled, our team decides, and the money stays held until then. After you approve: a one-Helpr job is covered by the Helpr Guarantee for ${g} hours. Tap Not done right on the job page.`;

/** A link to another policy that stays inside Profile when read there (PolicyDocHrefContext). */
const DocLink = ({ doc, hash, ...rest }: { doc: PolicyDoc; hash?: string } & Omit<ComponentProps<typeof Link>, "to">) => {
  const href = useContext(PolicyDocHrefContext);
  return <Link to={href(doc, hash)} {...rest} />;
};

/* ─────────────────────  COMMUNITY RULES  ───────────────────── */
export const CommunityContent = () => (
  <div className="space-y-3">
    <TldrCard
      items={[
        // F239 (audit 11-10): the numbers a first-timer scans for are bold.
        // V-609 (12-9): plain words, grouped by who the rule is for (no "Inside 24h", "ladder", "off-platform",
        // "admin"). Same facts as before: free cancel 24+ hours ahead, late fee shown before confirming, no payout
        // before approval, no-show ladder (NO_SHOW_LADDER_SENTENCE), Stripe sends the 1099-K, no automatic ban.
        <><strong className="font-semibold">If you hire someone:</strong> Cancel for free up to <strong className="font-semibold">24 hours</strong> before the job starts. After that, part of the price goes to the Helpr for their time, and you see how much before you confirm. The Helpr isn’t paid until you approve the finished work. If you haven’t answered <strong className="font-semibold">{APPROVAL_WINDOW_HOURS} hours</strong> after it’s marked done, our team steps in. On a crew job, a Helpr who finishes before the rest is approved on their own after that time.</>,
        <><strong className="font-semibold">If you do the work:</strong> You’re your own boss (an independent contractor), not an employee, so taxes are on you. Our payment partner Stripe sends you a 1099-K tax form if you earn enough to need one. Don’t show up for a job and the first report is a final warning. A second one, from a different person, pauses your account for 7 days while our team decides what happens next.</>,
        <><strong className="font-semibold">If something goes wrong:</strong> <FixTimeline /></>,
        // WAS "Three strikes = ban." (and later "Strikes ladder up to a 7-day restriction while an admin reviews"):
        // no ladder in the app bans anyone. All four call `apply_consequence_ladder` with
        // `p_permanent_requires_review => true` (20260829030000:298,373,466 and 20260831183302), which turns the
        // 'permanent' step into a 7-day restriction plus a `pending_ban_review` our team resolves in
        // /admin?view=banreview. The steps three screens down (CANCELLATION_LADDER_RUNGS /
        // RELIABILITY_LADDER_RUNGS) say the same.
        <><strong className="font-semibold">For everyone:</strong> Breaking the rules again and again can pause your account for 7 days while our team looks at it. No one is ever banned automatically. Fraud, harassment, paying outside the app, and pretending to be someone else go straight to our team.</>,
        // V-610 (first-time audit 12-16): every bullet was about jobs, so a Declutter buyer or seller couldn't tell which
        // rules were theirs. The same facts the Safety page states (safety.declutter) and the Terms' Declutter section.
        <><strong className="font-semibold">If you buy or sell on Declutter:</strong> You pay in the app. After pickup you have <strong className="font-semibold">24 hours</strong> to ask the seller for a refund if something is wrong. The full rules are in the <DocLink doc="terms" hash="declutter" className="link-standard font-semibold" style={{ color: "hsl(var(--bark))" }} data-rules-declutter-link="">Terms, under Declutter</DocLink>.</>,
      ]}
    />

    {/* ── 0. The basics ──
        MOVED HERE from the Profile → Legal tab, which used to carry its own
        paraphrased copy of the platform's conduct rules. These four lines were
        the one part of that tab stated nowhere else, so they were promoted into
        the canonical Community Rules rather than deleted alongside the
        duplicates. Verbatim — no wording changed in the move. */}
    <PolicySection
      icon={Shield}
      title="The basics"
      subtitle="Respect, honesty, safety, and reporting"
      anchorId="basics"
    >
      <PolicyRowItem
        icon={Shield}
        title="What every user owes the platform"
        body={
          <>
            <p><strong className="text-foreground">Respect:</strong> Treat every user with professionalism.</p>
            <p><strong className="text-foreground">Honesty:</strong> Accurate profiles and job descriptions only.</p>
            <p><strong className="text-foreground">Safety:</strong> Never share home addresses or financial details through messages.</p>
            <p><strong className="text-foreground">Reporting:</strong> Use the report button for anything suspicious.</p>
          </>
        }
      />
    </PolicySection>

    {/* ── 1. Posting & accepting jobs ── */}
    <PolicySection
      icon={Briefcase}
      title="Posting & accepting jobs"
      subtitle="Setting up the work: limits, edits, and what’s locked"
      anchorId="posting-accepting"
    >
      <PolicyRowItem
        icon={DollarSign}
        title={`Job budget limits: ${formatDollarsWhole(MIN_JOB_BUDGET_DOLLARS)} minimum, ${formatDollarsWhole(MAX_JOB_BUDGET_DOLLARS)} maximum`}
        body={
          <>
            <p><strong className="text-foreground">Minimum: {formatDollarsWhole(MIN_JOB_BUDGET_DOLLARS)}.</strong> Jobs below {formatDollarsWhole(MIN_JOB_BUDGET_DOLLARS)} cannot be posted.</p>
            <p><strong className="text-foreground">Maximum: {formatDollarsWhole(MAX_JOB_BUDGET_DOLLARS)}.</strong> For projects exceeding {formatDollarsWhole(MAX_JOB_BUDGET_DOLLARS)}, split into multiple jobs or contact support.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={CheckCircle}
        title="Editing: before a Helpr is selected"
        body={<p>Freely edit title, description, budget, date, and other details.</p>}
      />
      <PolicyRowItem
        icon={XCircle}
        title="Editing: after a Helpr is selected"
        body={<p>Jobs cannot be edited once a Helpr accepts. This protects Helprs from unexpected scope or budget changes. If adjustments are needed, cancel and repost.</p>}
      />
    </PolicySection>

    {/* ── 2. What you owe each other ── */}
    <PolicySection
      icon={Handshake}
      title="What you owe each other"
      subtitle="Cancel windows, response times, and showing up"
      anchorId="cancellations" rowAnchors={[NO_SHOW_ROW_ANCHOR]}
    >
      <PolicyRowItem
        icon={CheckCircle}
        title="24+ hours before job: free cancellation"
        body={<p>Nothing is charged and it isn’t a strike. The Helpr can fill the slot.</p>}
      />
      <PolicyRowItem
        icon={AlertTriangle}
        title="Less than 24 hours before: part goes to the Helpr"
        body={<p><strong className="text-foreground">Part of the job goes to the Helpr</strong> for the time they set aside, and the rest comes back to you. The cancel screen shows the exact amount before you confirm. It also counts as a strike.</p>}
      />
      <PolicyRowItem
        icon={XCircle}
        title="Less than 2 hours before: a larger part goes to the Helpr"
        body={<p><strong className="text-foreground">A larger part of the job goes to the Helpr</strong>, and the rest comes back to you. This is considered a very late cancellation.</p>}
        warning
      />
      <PolicyRowItem
        icon={Ban}
        title="No-show: final warning, then admin review"
        anchorId={NO_SHOW_ROW_ANCHOR}
        body={
          <p>If a Helpr accepts a job and fails to show without prior cancellation, {NO_SHOW_LADDER_SENTENCE}. If a one-time job is left with no Helpr, the person who posted has 24 hours to pick a new date; if they don’t, the job is cancelled and they get everything they paid back. On a repeat visit, they get most of their money back if nobody else takes it. On a crew job, the rest of the crew carries on, and the missing Helpr’s share comes back once the job is done. <strong className="text-foreground">Even a late cancellation is better than a no-show.</strong></p>
        }
        warning
      />
      <PolicyRowItem
        icon={Clock}
        title="Helpr response deadlines"
        body={
          <p>Job offers include a <strong className="text-foreground">1–48 hour response deadline</strong>. Declining an offer, or letting the deadline pass, is not a strike: the job simply goes back to everyone. Strikes are for backing out after you accept (see "When trust breaks").</p>
        }
      />
    </PolicySection>

    {/* ── 3. Getting paid ── */}
    <PolicySection
      icon={Wallet}
      title="Getting paid: how your payout works"
      subtitle="How completion turns into a payout"
      anchorId="escrow-release"
    >
      <PolicyRowItem
        icon={CheckCircle}
        title="Approval schedules the payout"
        body={<p>Once the person who posted approves the work, the Helpr’s payout is scheduled and sent {STANDARD_PAYOUT_PHRASE}. Both sides are told the date.</p>}
      />
      <PolicyRowItem
        icon={Clock}
        title={`Waiting on approval: ${APPROVAL_WINDOW_HOURS}-hour window`}
        // WAS "Both parties are notified every 12 hours." — false twice over,
        // in a binding document. `payment-confirm-reminder` inserts ONE
        // notification, to `job.customer_id` only (index.ts:222-243) — the
        // Helpr is never notified at all — and it is idempotent by design: the
        // row is stamped `payment_confirm_notif_sent` immediately after
        // (index.ts:257-260) and the next tick's query filters that flag out,
        // so there is no recurring 12-hour cadence to be on. 12 is the DELAY
        // (`REMIND_AFTER_HOURS`, index.ts:73), not a period. Corrected to the
        // one nudge that actually exists.
        //
        // SEPARATE, AND NOW FIXED: the cron USED TO run once daily
        // (`15 15 * * *`, 20260829010000) against an eligibility window only
        // 12 hours wide, so roughly half of submissions aged out of it and
        // were never reminded at all. 20260902035754 moved it to every six
        // hours at quarter past, and `CRON_PERIOD_HOURS` in the function is 6
        // to match, so `SCHEDULE_LEAVES_A_HOLE` is false and the sentence
        // below holds for every submission, not half of them.
        //
        // LINE COMMENTS ON PURPOSE. This block was a /* … */ comment, and the
        // six-hourly cron expression it quoted contains a `*` followed by a
        // slash — which CLOSED the comment early and turned the rest of the
        // element into unparseable JSX. The file failed `parsecheck --all`
        // while it sat in the tree. Never quote a cron step value inside a
        // block comment.
        body={<p>When the Helpr marks the work done, the person who posted has {APPROVAL_WINDOW_HOURS} hours to approve it or request a revision. We send them a reminder about 12 hours in. If the person who posted approves first and the Helpr doesn’t confirm, the job completes {APPROVAL_WINDOW_HOURS} hours after the approval.</p>}
      />
      <PolicyRowItem
        icon={CheckCircle}
        title={`No answer in ${APPROVAL_WINDOW_HOURS} hours: Helpr support steps in`}
        body={<p>If the person who posted neither approves nor requests a revision within {APPROVAL_WINDOW_HOURS} hours, Helpr support reaches out and decides. The payment stays held; on a job with one Helpr, nothing is released on a timer. On a crew job, a Helpr who finishes before the rest is approved on their own after {APPROVAL_WINDOW_HOURS} hours, unless the person who posted reports a problem or asks for a change first.</p>}
      />
      <PolicyRowItem
        icon={FileText}
        title="Completion requirements"
        body={
          <p>Helprs must upload before/after photos. A minimum <strong className="text-foreground">30-minute job duration</strong> is required before marking complete.</p>
        }
      />
    </PolicySection>

    {/* ── 4. When something goes wrong ── */}
    <PolicySection
      icon={Scale}
      title="When something goes wrong"
      subtitle="First ask for a fix, then open a dispute, then our team decides"
      warning
      anchorId="disputes"
    >
      <PolicyRowItem
        icon={Clock}
        title="Step 1: Request a revision (72h)"
        body={
          <>
            <p>If unsatisfied, request a revision first. Include a clear note about what needs to change.</p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>Helpr has <strong className="text-foreground">72h</strong> to address and mark fixed</li>
              <li>You then have <strong className="text-foreground">72h</strong> to accept or dispute</li>
              <li>No response in 72h → Helpr support steps in; the payment stays held</li>
              <li>Helpr doesn’t fix in 72h → mark complete or file dispute</li>
            </ul>
          </>
        }
      />
      <PolicyRowItem
        icon={Scale}
        title="Step 2: File a dispute"
        body={
          <>
            <p>If revision fails, file a formal dispute. Payment is held; <strong className="text-foreground">strict 72h window</strong> begins. Provide:</p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>Specific reason for the dispute</li>
              <li>Photo evidence or documentation</li>
              <li>Description of what went wrong</li>
            </ul>
            <p className="pt-1">Then you have 72h to either Mark Resolved or Escalate to Admin. If nobody settles it, Helpr support decides, and the payment stays on hold until then.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Shield}
        title="Step 3: Admin resolution (final)"
        body={<p>An admin reviews evidence from both parties and makes a final, binding decision: full release, partial refund, or a refund of most of what was paid.</p>}
      />
      <PolicyRowItem
        icon={AlertTriangle}
        title="Dispute abuse policy"
        body={
          /* Audit LT-2 (11-23): this said "False or frivolous disputes = immediate ban" and "Ignore the 72h deadline →
             payment releases, no exceptions". No code bans anyone automatically (the header comment above), and
             auto-resolve-disputes hands an expired dispute to Helpr support with the payment still held (Q2362, owner
             2026-10-23: nothing is released on a timer). */
          <ul className="list-disc pl-4 space-y-0.5">
            <li>False or frivolous disputes go straight to an admin, who can ban the account</li>
            <li>3+ disputes in 30 days flags your account</li>
            <li>Miss the 72h deadline → Helpr support decides; the payment stays held until then</li>
          </ul>
        }
        warning
      />
    </PolicySection>

    {/* ── 5. When trust breaks ── */}
    <PolicySection
      icon={ShieldAlert}
      title="When trust breaks: strikes & bans"
      subtitle="What happens if someone breaks the rules"
      warning
      anchorId="strikes-bans"
    >
      <PolicyRowItem
        icon={AlertTriangle}
        title="Cancellation strikes (posters)"
        body={
          /* Transcribed from what apply_cancellation_violation_consequence
             ACTUALLY does (20260829010000). This list used to promise an
             automatic, unappealable ban on the 3rd strike; the ladder has
             never done that — it applies a REVERSIBLE 7-day restriction
             and notifies admins to decide. The in-app CancellationDialog
             already said so, so the legal page was the odd one out. */
          <ul className="list-disc pl-4 space-y-0.5">
            {CANCELLATION_LADDER_RUNGS.map((rung) => (
              <li key={rung}>{rung}</li>
            ))}
            <li>Cancelling a job <em>before</em> a Helpr is assigned does <strong>not</strong> count toward strikes (the timing rules above still apply).</li>
            <li>Cancelling 24 or more hours before the start does <strong>not</strong> count toward strikes. Inside 24 hours, or after the start, it does.</li>
            <li>Removing a Helpr who already accepted from a crew that is still filling, less than 24 hours before the start, counts as a late cancel. Part of that Helpr’s share goes to them, and a larger part inside 2 hours. You see the amount before you confirm.</li>
            <li>{FINAL_WARNING_ENDS}</li>
          </ul>
        }
      />
      <PolicyRowItem
        icon={AlertTriangle}
        title="Job-denial strikes (Helprs)"
        body={
          <ul className="list-disc pl-4 space-y-0.5">
            {RELIABILITY_LADDER_RUNGS.map((rung) => (
              <li key={rung}>{rung}</li>
            ))}
            <li>Withdrawing your application <em>before</em> being selected does not count.</li>
            <li>Declining an offer, or letting one expire, does not count. Only backing out <em>after</em> you accept does.</li>
            <li>If you haven’t set out, you can still back out after the start time, but it counts as a late cancel. On a crew job, you can back out until 2 hours before the start.</li>
            <li>{FINAL_WARNING_ENDS}</li>
          </ul>
        }
      />
      <PolicyRowItem
        icon={Ban}
        title="Straight to an admin (skip the ladder)"
        body={
          /* Audit LT-2 (11-23): titled "Immediate ban offenses" and listed No-show first, against the short version
             above ("a permanent ban is never automatic ... go straight to an admin") and the no-show row's own ladder
             (NO_SHOW_LADDER_SENTENCE). No code bans automatically; an admin decides. */
          <ul className="list-disc pl-4 space-y-0.5">
            <li className="!list-none pl-0 pb-1 text-muted-foreground">These skip the strikes and go straight to an admin, who can ban the account for good. A ban is never automatic. A no-show follows its own ladder above.</li>
            <li><strong className="text-foreground">Fraud.</strong> Fake profiles, falsified completion photos, payment manipulation.</li>
            <li><strong className="text-foreground">Harassment or threats.</strong> Abusive language or intimidation.</li>
            <li><strong className="text-foreground">Off-platform payments.</strong> Arranging payment outside Helpr.</li>
            <li><strong className="text-foreground">Identity fraud.</strong> Using someone else’s identity or fake ID.</li>
            <li><strong className="text-foreground">Dispute abuse.</strong> Filing false disputes to avoid paying.</li>
          </ul>
        }
        warning
      />
      <PolicyRowItem
        icon={Clock}
        title="Repeat offender ladder (other violations)"
        body={
          /* Transcribed from what `auto_restrict_repeat_violators` ACTUALLY does
             on the live database, read 2026-08-21 — not from memory. The old
             version said "report" where the trigger counts confirmed
             VIOLATIONS, and promised a permanent ban at the 3rd, which the
             trigger never does automatically: it suspends 30 days and notifies
             admins to decide. Stating an automatic permanent ban that no code
             performs is the kind of promise a suspended user quotes back.
             Q183 (2026-09-27, migration 20260927043454): it counts only its
             own types and only the last 7 days, so the rungs below are
             "within 7 days". */
          <ul className="list-disc pl-4 space-y-0.5">
            <li><strong className="text-foreground">1st violation:</strong> Final warning: email + in-app, telling you another one within 7 days is a 7-day suspension.</li>
            <li><strong className="text-foreground">2nd violation within 7 days:</strong> 7-day suspension.</li>
            <li><strong className="text-foreground">3rd violation within 7 days:</strong> 30-day suspension.</li>
            <li><strong className="text-foreground">4th and beyond:</strong> Reviewed by a human for a permanent ban. It is never automatic.</li>
            <li className="!list-none pl-0 pt-1 text-muted-foreground">Counts <em>confirmed violations</em> from the last 7 days, not reports made against you. Admin actions, cancellations with a Helpr assigned, off-platform flags, job denials and no-shows are handled separately and do not feed this ladder.</li>
          </ul>
        }
      />
      {/* Q2308: Declutter's own strike count, stated in full in Terms > Declutter. */}
      <PolicyRowItem
        icon={Ban}
        title="Declutter strikes (buying and selling)"
        body={
          <>
            <p>Declutter keeps its own strike count, separate from job strikes. Each Declutter strike lasts 1 year, and <strong className="text-foreground">3 active strikes lock you out of Declutter</strong> until one expires. Your jobs are not affected.</p>
            <p>The full list of what earns one is in the Terms, under Declutter.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={Siren}
        title="How we detect violations"
        body={
          <>
            <p><strong className="text-foreground">GPS proximity check-in:</strong> Within 500 ft of the job location.</p>
            <p><strong className="text-foreground">In-app chat scanning:</strong> Real-time detection of off-platform payment attempts (Venmo, CashApp, phone numbers, etc.).</p>
            <p><strong className="text-foreground">Automated flags:</strong> Jobs completed under 15 min, missing GPS check-ins, repeated disputes on a single account.</p>
          </>
        }
      />
    </PolicySection>

    {/* ── 6. Money & taxes ── */}
    <PolicySection
      icon={Receipt}
      title="Money & taxes"
      subtitle="Federal & Louisiana state obligations"
      anchorId="money-taxes"
    >
      <PolicyRowItem
        icon={Receipt}
        title="Helpr (the platform)"
        body={
          <>
            <p><strong className="text-foreground">1099-K (2025 and later):</strong> Federal threshold is {form1099kGrossLabel()} AND {FORM_1099K_TRANSACTION_THRESHOLD}+ transactions, restored by the One Big Beautiful Bill, which repealed the planned $2,500 and $600 step-downs. Louisiana follows federal.</p>
            <p><strong className="text-foreground">1099-NEC (2026):</strong> Threshold raised from $600 to $2,000.</p>
            <p><strong className="text-foreground">Marketplace facilitator:</strong> Above $100,000 LA gross revenue, Helpr collects and remits sales tax as the marketplace facilitator. Louisiana taxes only the services its law lists in La. R.S. 47:301.3 (such as repairing a movable item, and cleaning carpets, rugs, furniture or clothes), so tax applies to the job’s labor line on those jobs only. Most jobs are not taxed (house cleaning, yard work, moving, errands, pet care and delivery are not on the list).</p>
            <p><strong className="text-foreground">LDR e-filing mandate:</strong> All LA withholding and sales tax returns filed electronically as of Jan 1, 2026.</p>
            <p><strong className="text-foreground">Worker classification:</strong> Helprs qualify as independent contractors under the Economic Reality Test.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={CheckCircle}
        title="Job posters"
        body={
          <>
            <p><strong className="text-foreground">Sales tax:</strong> Helpr collects on your behalf and remits to the state.</p>
            <p><strong className="text-foreground">No payroll obligations:</strong> Workers are independent contractors. No withholding required.</p>
          </>
        }
      />
      <PolicyRowItem
        icon={AlertTriangle}
        title="Helprs (workers)"
        body={
          <>
            <p><strong className="text-foreground">Self-employment tax:</strong> Full 15.3% (Social Security + Medicare) on Helpr earnings.</p>
            <p><strong className="text-foreground">Income tax:</strong> Report all Helpr income on state and federal returns.</p>
            <p><strong className="text-foreground">Quarterly estimates:</strong> Significant earnings may require quarterly estimated payments to IRS and LDR.</p>
          </>
        }
        warning
      />
      <PolicyRowItem
        icon={Receipt}
        title="Louisiana parish rates"
        body={<p>LA parishes collect their own sales taxes. Helpr applies the correct rate based on job location.</p>}
      />
      <PolicyRowItem
        icon={AlertTriangle}
        title="General guidance only"
        body={<TaxGuidanceLine />}
      />
    </PolicySection>

    <HideOnSearch>
      <PolicyFooter updated={LAST_UPDATED.community} />
    </HideOnSearch>
  </div>
);
