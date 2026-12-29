import { WhatNextSheet, type WhatNextStep } from "@/components/whatNext/WhatNextSheet";
import type { ReactNode } from "react";
import { formatJobDate } from "@/lib/dateUtils";
import { confirmOpensMs } from "@/lib/jobDate";
import { APPROVAL_WINDOW_HOURS, STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../supabase/functions/_shared/escrowTiming";
import { STANDARD_PAYOUT_WINDOW, STANDARD_PAYOUT_WINDOW_DAYS } from "@/lib/payoutTiming";
import { needsIdentityCheck, useMyIdentityProfile } from "@/lib/identityCheck";
import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";
import { wordInLang } from "@/lib/i18n/inLang";
import { ON_MY_WAY_LEAD_MS } from "@/lib/onMyWayWindow";
import { useLanguage } from "@/lib/i18n/language";
import { confirmDeadlineSentence } from "@/components/jobConfirmationWords";

/**
 * Q997 (owner, 2026-10-07): a hired, funded job tells both sides that the
 * money is held. Not on the cards (owner: "as a POP-UP, not on the card"):
 * this pop-up opens once, right after the poster sends an offer and right
 * after the Helpr's accept completes.
 */
export type PaymentHeldSide = "poster" | "helpr";
/** Board 78: the Helpr the poster offered the job to, and the job's date. Either may be unknown. */
export type PaymentHeldWho = {
  name: string | null;
  dateNeeded: string | null;
  jobId?: string;
  cardHeld?: boolean;
  /** JOB-619: the job's start time, so the Helpr's confirm step names its deadline (confirmDeadlineMs). */
  startTime?: string | null;
  /** W-CREWNEXT: an offer for one spot of a crew: how many spots are taken now (this offer counted) and how many there are. */
  crew?: { filled: number; total: number } | null;
};

/** The owner's sentence. One place, so both sides read the same words. */
export const PAYMENT_HELD_SENTENCE = "The payment is held by Louisiana Helpr until the job is done.";
/** JOB-178 (fix queue 1203 Q4-58): the sentence in the reader's language (jp.wn.heldSentence). */
const heldSentence = () => wordInLang("jp.wn.heldSentence", PAYMENT_HELD_SENTENCE);

export function PaymentHeldDialog({ side, who, onClose, texts }: {
  side: PaymentHeldSide | null;
  who?: PaymentHeldWho | null;
  onClose: () => void;
  /** FTU-0346: the optional "Get texts" row at a Helpr's first hire (draws nothing when it isn't due). */
  texts?: ReactNode;
}) {
  if (side === "poster") return <PosterWhatNext who={who ?? null} onClose={onClose} />;
  if (side === "helpr") return <HelprWhatNext who={who ?? null} onClose={onClose} texts={texts} />;
  return null;
}

/** The poster's steps after offering one crew spot (CrewHowItWorks' order). */
function crewSteps(crew: { filled: number; total: number }, dateNeeded: string | null): WhatNextStep[] {
  const left = Math.max(0, crew.total - crew.filled);
  return [
    ...(left > 0
      ? [{
          key: "spots",
          label: left === 1 ? wordInLang("jp.wn.crewSpot", "1 spot still open") : wordInLang("jp.wn.crewSpots", `${left} spots still open`, { n: left }),
          detail: wordInLang("jp.wn.crewSpotsDetail", "Pick the rest of your crew from the applicants. The job stays listed until every spot is taken."),
          state: "now" as const,
        }]
      : []),
    {
      key: "day",
      label: dateNeeded
        ? wordInLang("jp.wn.crewArrivedOn", `${formatJobDate(dateNeeded)}: confirm each Helpr arrived`, { date: formatJobDate(dateNeeded) })
        : wordInLang("jp.wn.crewArrived", "On the day: confirm each Helpr arrived"),
      detail: wordInLang("jp.wn.crewOtw", "You'll see when each one is on the way"),
      state: "later",
    },
    {
      key: "done",
      label: wordInLang("jp.wn.crewApprove", "Approve each Helpr's work"),
      detail: wordInLang("jp.wn.crewPaid", "Each one is paid on their own"),
      state: "later",
    },
  ];
}

/**
 * Board 78, the poster's "what next" after sending the offer, on the shared WhatNextSheet.
 * True to how hiring works today: the offer still needs the Helpr's accept, so the title is
 * "Offer sent" (not "hired"), the address is not promised, and no amount is printed. A job paid at
 * posting gets the owner's held sentence; a card only held or saved (payment_status 'held', Q2399) has
 * paid nothing yet, so it says when the charge comes (JOBS3-45).
 */
function PosterWhatNext({ who, onClose }: { who: PaymentHeldWho | null; onClose: () => void }) {
  useLanguage(); // JOB-178 (Q4-58): every line in the poster's language (jp.wn.* in enJobPoster.ts)
  const name = who?.name?.trim().split(/\s+/)[0] || null;
  const them = name ?? wordInLang("jp.wn.yourHelprStart", "Your Helpr");
  const whoLower = name ?? wordInLang("jp.wn.yourHelpr", "your Helpr");
  const crew = who?.crew ?? null;
  return (
    <WhatNextSheet
      open
      onClose={onClose}
      title={wordInLang("jp.wn.title", "Offer sent")}
      lead={<span data-payment-held="">{who?.cardHeld ? wordInLang("jp.wn.cardHeld", `Your card is charged when ${whoLower} accepts. Then Louisiana Helpr holds the payment until the job is done.`, { name: whoLower }) : heldSentence()}</span>}
      steps={[
        { key: "sent", label: wordInLang("jp.wn.sent", "You sent the offer"), detail: wordInLang("jp.wn.today", "Today"), state: "done" },
        {
          key: "accept",
          label: wordInLang("jp.wn.accepts", `${them} accepts`, { name: them }),
          detail: name ? wordInLang("jp.wn.letKnowNamed", `We'll let you know when ${name} answers`, { name }) : wordInLang("jp.wn.letKnow", "We'll let you know when you get an answer"),
          state: "now",
        },
        // W-CREWNEXT (walk 12-29): a crew has no day-before confirm and no repost of its own; each Helpr accepts, comes and
        // is approved on their own, and a spot still open is the poster's next move.
        ...(crew ? crewSteps(crew, who?.dateNeeded ?? null) : [
        // FTU-0248: the two confirmations the card asks for later (the day-before "still on", and "they arrived"),
        // named here so neither is a surprise.
        {
          key: "still-on",
          label: wordInLang("jp.wn.dayBefore", "The day before: confirm it's still on"),
          // JOB-619: the Helpr confirms the day before too; a missed confirm reopens the job, so it is said here first.
          detail: `${wordInLang("jp.wn.dayBeforeDetail", "It shows on your job card the day before")}. ${wordInLang("jp.wn.repostIfNoConfirm", `If ${whoLower} doesn't confirm in time, we repost your job so you can hire someone else.`, { who: whoLower })}`,
          state: "later" as const,
        },
        {
          key: "day",
          label: who?.dateNeeded
            ? wordInLang("jp.wn.arrivedOn", `${formatJobDate(who.dateNeeded)}: confirm ${whoLower} arrived`, { date: formatJobDate(who.dateNeeded), who: whoLower })
            : wordInLang("jp.wn.arrived", `On the day: confirm ${whoLower} arrived`, { who: whoLower }),
          detail: wordInLang("jp.wn.otw", `You'll see when ${whoLower} is on the way`, { who: whoLower }),
          state: "later" as const,
        },
        {
          key: "done",
          label: wordInLang("jp.wn.approve", "Approve the work"),
          detail: name ? wordInLang("jp.wn.paidNamed", `Then ${name} is paid`, { name }) : wordInLang("jp.wn.paid", "Then your Helpr is paid"),
          state: "later" as const,
        },
        ]),
      ]}
      primary={{ label: wordInLang("jp.wn.gotIt", "Got it"), acknowledge: true }}
    />
  );
}

/**
 * Board 60, the Helpr's "You're hired" after accepting, on the shared WhatNextSheet. The
 * owner's held sentence stays (Q997). The steps are the tracker's real order: the Helpr's own
 * day-before confirm (it opens the day before; On my way needs it, Q1570), then On my way,
 * then photos and Done. No take-home here (the Working card and job page show it from the
 * real fee functions) and no address line (the card shows it once the server hands it over).
 */
/** The day-before confirm is open (confirmOpensMs, the sweep's own window). Unknown date: open, as before. */
export function confirmIsOpen(dateNeeded: string | null | undefined, now: Date = new Date()): boolean {
  if (!dateNeeded) return true;
  return now.getTime() >= confirmOpensMs(dateNeeded);
}

function HelprWhatNext({ who, onClose, texts }: { who: PaymentHeldWho | null; onClose: () => void; texts?: ReactNode }) {
  useLanguage(); // JOB-178 (Q4-58): the sheet's own lines in the Helpr's language (jh.hired.*; the steps are jw.hired.*)
  const name = who?.name?.trim().split(/\s+/)[0] || null;
  const idCheckOn = useIdentityCheckOnStore();
  const needsId = needsIdentityCheck(useMyIdentityProfile()); // JOB-176: its own step, only while it is still to do
  return (
    <WhatNextSheet
      open
      onClose={onClose}
      title={wordInLang("jh.hired.title", "You're hired")}
      lead={<>{name ? <>{wordInLang("jh.hired.picked", `${name} picked you.`, { name })}{" "}</> : null}<span data-payment-held="">{heldSentence()}</span></>}
      steps={helprDaySteps(who, name, idCheckOn, needsId)}
      primary={{ label: wordInLang("jp.wn.gotIt", "Got it"), acknowledge: true }}
    >
      {texts}
    </WhatNextSheet>
  );
}

/**
 * JOB-619: the confirm step names its deadline and what missing it does, from the one deadline rule
 * (confirmDeadlineSentence: confirmDeadlineMs, a late hire's grace and the no-repost window). The hire is now, so the
 * accept time is now. Before the window opens it also says when it opens. No date: the plain rule.
 */
export function helprConfirmDetail(who: PaymentHeldWho | null, now: Date = new Date()): string {
  if (!who?.dateNeeded) return wordInLang("jw.hired.confirmDetail", "It opens on the job card the day before. If you don't confirm, the job is offered to other Helprs.");
  const hire = { helper_confirmed_at: now.toISOString() };
  if (confirmIsOpen(who.dateNeeded, now)) return confirmDeadlineSentence(who.dateNeeded, who.startTime ?? null, now.getTime(), hire);
  return `${wordInLang("jw.hired.opensDayBefore", "It opens on the job card the day before.")} ${confirmDeadlineSentence(who.dateNeeded, who.startTime ?? null, undefined, hire)}`;
}

/**
 * FTU-0510 / FTU-0323 (fix queue 12-03 Q3-23): the whole job day, in the order the card asks for it, so a first-time
 * Helpr can plan it instead of finding each rule when a button is greyed out. Every number is the one the app enforces:
 * ON_MY_WAY_LEAD_MS, the 30-minute done floor (doneFloor.ts), APPROVAL_WINDOW_HOURS and the standard payout timing.
 * Q3-23 review: the ID clause shows only while the identity_check switch is on (HelperTrackerPanel gates On my way
 * through needsIdentityCheck, false while off), and every line reads Spanish in Spanish (jw.hired.*).
 */
function helprDaySteps(who: PaymentHeldWho | null, name: string | null, idCheckOn: boolean, needsId: boolean) {
  const hours = Math.round(ON_MY_WAY_LEAD_MS / 3_600_000);
  const poster = name ?? wordInLang("jw.hired.poster", "The person who posted it");
  const vars = { hours, name: poster };
  return [
    { key: "accepted", label: wordInLang("jw.hired.accepted", "You accepted"), detail: wordInLang("jw.hired.today", "Today"), state: "done" as const },
    ...(needsId
      ? [{
          key: "id",
          label: wordInLang("jw.hired.id", "Verify your ID"),
          detail: wordInLang("jw.hired.idDetail", "Before you head out, about 2 minutes. You can't tap I'm on my way until it's done. The button is on the job card."),
          state: "now" as const,
        }]
      : []),
    {
      key: "confirm",
      label: who?.dateNeeded
        ? wordInLang("jw.hired.confirmOn", `Confirm the day before ${formatJobDate(who.dateNeeded)}`, { date: formatJobDate(who.dateNeeded) })
        : wordInLang("jw.hired.confirm", "Confirm the day before"),
      detail: helprConfirmDetail(who),
      // "Now" only once the confirm is open (design audit area 04 #29, 11-18): a badge saying Now over a step that
      // opens days later told the Helpr to do something they could not. Before then nothing is the Helpr's move.
      state: confirmIsOpen(who?.dateNeeded) ? "now" : "later",
    },
    {
      key: "otw",
      label: wordInLang("jw.hired.otw", `Tap "I'm on my way" when you leave`),
      detail: idCheckOn
        ? wordInLang("jw.hired.otwDetailId", `It turns on ${hours} hours before the start, once your ID is checked. ${poster} sees you're coming.`, vars)
        : wordInLang("jw.hired.otwDetail", `It turns on ${hours} hours before the start. ${poster} sees you're coming.`, vars),
      state: "later" as const,
    },
    {
      key: "arrived",
      label: wordInLang("jw.hired.arrived", `Tap "I've arrived"`),
      detail: wordInLang("jw.hired.arrivedDetail", `${poster} confirms it, unless your location already did.`, vars),
      state: "later" as const,
    },
    { key: "start", label: wordInLang("jw.hired.start", "Add a before photo, then tap Start working"), state: "later" as const },
    {
      key: "done",
      label: wordInLang("jw.hired.done", "Add an after photo, then mark it done"),
      detail: wordInLang("jw.hired.doneDetail", "You can mark it done 30 minutes after you arrive."),
      state: "later" as const,
    },
    {
      key: "paid",
      label: wordInLang("jw.hired.paid", "You get paid"),
      detail: wordInLang(
        "jw.hired.paidDetail",
        `${poster} has ${APPROVAL_WINDOW_HOURS} hours to approve it. You're paid ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days after that, and your bank shows it ${STANDARD_PAYOUT_WINDOW}.`,
        { name: poster, hours: APPROVAL_WINDOW_HOURS, days: STANDARD_PAYOUT_DAYS_AFTER_APPROVAL, bizDays: STANDARD_PAYOUT_WINDOW_DAYS },
      ),
      state: "later" as const,
    },
  ] satisfies WhatNextStep[];
}
