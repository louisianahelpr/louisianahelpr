/**
 * THE JOB'S NEXT STEP, IN ONE LINE (owner 2026-11-01 12:05 PM): from the one tracker's state (jobProgress), what the
 * viewer does next or who we are waiting on, with the deadline split out ("Next: confirm the job is still on · by Sat
 * 9:00 AM", "Waiting on Yusef to mark it done", "Next: choose a Helpr · 2 applied"). Drawn by <NextStep>
 * (src/components/ui/NextStep.tsx). Read only from the tracker's own words, so the line and the bar never disagree.
 * Guard: src/components/ui/NextStep.test.tsx.
 */
import type { NextStepValue } from "@/components/ui/NextStep";
import { startsWithName } from "@/lib/nextStepWords";
import type { JobProgressState } from "./jobProgressState";
import { nextLineBy, nextLineCode } from "./nextLineCode";
import "@/lib/i18n/enNextStep";
import { getLang, t } from "@/lib/i18n/language";

/** "Mon 6:00 AM" in Louisiana time (the tracker's own format, jobProgressState `when`). */
function laTime(ms: number): string {
  return new Date(ms).toLocaleString(getLang() === "es" ? "es-US" : "en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" });
}

export function jobNextStep(
  progress: JobProgressState,
  o: { side: "poster" | "helpr"; otherFirst?: string | null; pendingApplicants?: number; offerOut?: boolean; offerUntil?: string | null; noShowRepostedOn?: string | null; approveLeft?: string | null; crew?: boolean;
    /** FTU-0382: the reposted job's own date and time have passed, so no Helpr can see or apply to it. */
    noShowStartPassed?: boolean;
    /** JOBS-13: an open job whose last day and start have passed (nobody can apply or be hired for it). */
    startPassed?: boolean;
    /** Q2693: the hired Helpr cancelled and the job went back up (their closed application): who, and when. */
    helprCancelled?: { name: string | null; at: string } | null;
    /** FTU-1738: the hired Helpr's job is marked done: when the poster's approval window ends (approveDeadlineMs). */
    approveBy?: number | null },
): NextStepValue | null {
  const other = (o.otherFirst ?? "").trim();
  // Off the path (cancelled, expired, under review): where it stands, with its word.
  if (progress.stage === null) {
    if (!progress.word && !progress.next) return null;
    // Area 11 L4 (11-18): a late cancel read as three bold lines ("You cancelled Wed 2:05 AM · Plans changed · $30 was
    // kept for Eli's time · The rest was refunded"). Who cancelled and when stays the bold line; the details go under it.
    const [head, ...details] = progress.word === "Cancelled" && !progress.body ? progress.next.split(" · ") : [progress.next];
    if (details.length > 0) return { who: "info", text: `${progress.word} · ${head}`, body: details.join(" · ") };
    const off: NextStepValue = { who: "info", text: progress.next ? `${progress.word} · ${progress.next}` : progress.word };
    return progress.next && progress.body ? { ...off, body: progress.body } : off;
  }
  // JA-48 / JA-49: an offer or a booking out is not "waiting for Helprs to apply", nor a nameless "with them".
  // JA-49 (lead 11-01, B107): the offered Helpr by name and until when the offer stands (jobs.direct_offer_expires_at).
  if (o.side === "poster" && o.offerOut) {
    const untilMs = Date.parse(o.offerUntil ?? "");
    const by = Number.isNaN(untilMs) || untilMs <= Date.now() ? null : t("ns.until", { when: laTime(untilMs) });
    return { who: "them", text: t("ns.waitAccept", { name: other || t("ns.theHelpr") }), by };
  }
  // Audit 11-21 (G6): an unpaid job's next step is paying, never "Choose a Helpr · 1 applied" (nobody can see it).
  if (o.side === "poster" && progress.unpaid) return { who: "you", text: t("ns.payToPost"), body: t("ns.payToPostBody") };
  if (o.side === "poster" && progress.stage === 0) {
    const n = o.pendingApplicants ?? 0;
    // Q2693 (audit 1102e row 2): the page looked like a plain open listing after the hired Helpr cancelled.
    const gone = o.helprCancelled ? helprCancelledWords(o.helprCancelled) : null;
    // JOBS-13: the start has passed, so nobody can apply or be hired until the date moves. Never "open again" then.
    if (o.startPassed && n > 0) return { who: "you", text: t("ns.pickDateHire"), by: t("ns.applied", { n }), ...(gone ? { body: gone.text } : {}) };
    if (o.startPassed && gone) return { who: "you", text: t("ns.pickNewDate"), body: gone.text };
    if (gone && n === 0) return { who: "info", text: gone.text, body: gone.next };
    if (n > 0) return { who: "you", text: t("ns.choose"), by: t("ns.applied", { n }), ...(gone ? { body: gone.body } : {}) };
    // JA-27: a no-show put the job back up; the line says so (the reposted day), never only "Waiting for Helprs".
    // FTU-0382 (fix queue 12-03 Q3-23): the repost keeps the date that already passed, and Browse lists only jobs still
    // ahead, so "waiting for Helprs to apply" waited on nobody. Say the two real ways out.
    if (o.noShowRepostedOn != null && o.noShowStartPassed) return { who: "you", text: t("ns.noShowPickDate"), body: t("ns.noShowPickDateBody") };
    if (o.noShowRepostedOn != null) return { who: "info", text: o.noShowRepostedOn ? t("ns.noShowOn", { day: o.noShowRepostedOn }) : t("ns.noShow"), by: t("ns.waitApply") };
  }
  // Marked done: the poster's step is the approval, and the review window is IN the line (owner 11-01, live Done-stage
  // screenshot: the countdown was repeated under More options), never a second panel.
  if (o.side === "poster" && progress.stage === 7 && progress.waitingOnYou) {
    // A3-32 (audit 11-01): a crew's approval is plural.
    return { who: "you", text: o.crew ? t("ns.approveCrew") : other ? t("ns.approveName", { name: other }) : t("ns.approveHelpr"), by: o.approveLeft ?? null };
  }
  // FTU-1738 (fix queue 1203 Q3-33): the hired Helpr after Mark done: who approves and by when, while that is ahead.
  // Once the window has passed the tracker's own line says Helpr support is checking it (jl.youDoneLate).
  if (o.side === "helpr" && progress.stage === 7 && !progress.waitingOnYou && progress.word === "Done" && progress.tone === "progress" && o.approveBy != null && o.approveBy > Date.now()) {
    return { who: "them", text: t("ns.doneWaitApprove", { name: other || t("ns.thePoster") }), by: t("ns.by", { when: laTime(o.approveBy) }) };
  }
  // The poster's Working step, before the Helpr marks it done: who the job waits on (unless after photos say more).
  // ("Yusef is at the job" keeps its words: work has not begun, so it is not yet theirs to mark done.)
  if (o.side === "poster" && progress.stage === 6 && !progress.waitingOnYou && nextLineCode(progress) === "working" && progress.begun !== false) {
    return { who: "them", text: t("ns.waitDone", { name: other || t("ns.yourHelpr") }) };
  }
  const line = progress.next.trim();
  if (!line) return null;
  // Q2601 (Jobs audit 1102b row 15): "Next: Lexi offered you this job" is news, not a step. The step is the answer,
  // with who offered it and the offer's own clock when the page has it.
  if (o.side === "helpr" && progress.waitingOnYou && nextLineCode(progress) === "offered_you") {
    const untilMs = Date.parse(o.offerUntil ?? "");
    return { who: "you", text: other ? t("ns.answerName", { name: other }) : t("ns.answer"), by: Number.isNaN(untilMs) || untilMs <= Date.now() ? null : t("ns.by", { when: laTime(untilMs) }) };
  }
  // The deadline comes from where the line was made (JobProgressState.nextBy), never read back out of the words.
  const split = nextLineBy(progress);
  const who = progress.waitingOnYou ? "you" : "them";
  // Q2590 (Jobs audit 1102b row 4): "Next: lexi offered you this job" lost the name's capital; a line that starts
  // with the other person's name keeps it.
  // #42 (deep audit 11-22): a caller that passes the full display name ("Hallie H.") never matched a line that starts
  // with the first name ("Hallie didn't show up"), so it read "Next: hallie didn't show up". Compared by FIRST word.
  const keepCase = startsWithName(line, other);
  const v: NextStepValue = split ? { who, text: split.text, by: split.by } : { who, text: line };
  // Q2600: the line's explanation (a dispute's "who decides and when") is body text under it, never in the bold line.
  if (progress.body) v.body = progress.body;
  return keepCase ? { ...v, keepCase } : v;
}

/** "Eli cancelled Mon 6:00 AM" and the next step: the job is open again (helper_cancel_booking reopens it). */
function helprCancelledWords(c: { name: string | null; at: string }): { text: string; next: string; body: string } {
  const atMs = Date.parse(c.at);
  const name = (c.name ?? "").trim() || t("ns.yourHelprCap");
  const text = Number.isNaN(atMs) ? t("ns.cancelled", { name }) : t("ns.cancelledAt", { name, when: laTime(atMs) });
  const next = t("ns.openAgain");
  return { text, next, body: `${text}. ${next}` };
}
