import { useEffect, useState } from "react";
import { safeStorage } from "@/lib/safeStorage";
import { wordInLang } from "@/lib/i18n/inLang";
import { crewNoShowShareBack } from "@/lib/crewMoneyCopy";

/** Set once the poster has seen the steps open; after that the box starts closed (a per-device convenience). */
export const CREW_HOW_SEEN_KEY = "helpr_crew_how_seen";

/**
 * JOB-512 (deep audit 12-03): "How crew jobs work" as numbered steps in the order they happen. The old box met
 * "approve" before "Confirm work", left out the arrival step and called the chip "Didn't show" while the owner kept
 * the Jobs button "No-show" (OWNER-DECISIONS 2026-12-01). Open the first time, then folded under its title.
 * `payoutDays` is STANDARD_PAYOUT_DAYS_AFTER_APPROVAL (the caller already imports it).
 * `approvesAlone`: useCrewPartApprovesAlone. A crew job posted before that rule never reads about the 24 hours.
 */
export function CrewHowItWorks({ payoutDays, approvesAlone }: { payoutDays: number; approvesAlone: boolean }) {
  const [firstTime] = useState(() => safeStorage.getItem(CREW_HOW_SEEN_KEY) !== "1");
  useEffect(() => {
    safeStorage.setItem(CREW_HOW_SEEN_KEY, "1");
  }, []);
  const steps = [
    wordInLang("jw.crewHow1", "Each Helpr accepts their own spot."),
    wordInLang("jw.crewHow2", "On the day, tap Confirm they've arrived when each one gets there. You don't need to when their location already shows they're there."),
    approvesAlone
      ? wordInLang("jw.crewHow3", `When a Helpr marks their part done, check it and tap Confirm work. They're paid ${payoutDays} days later. If you don't, their part is approved on its own after 24 hours.`, { days: payoutDays })
      : wordInLang("jw.crewHow3Tap", `When a Helpr marks their part done, check it and tap Confirm work. They're paid ${payoutDays} days later.`, { days: payoutDays }),
    `${wordInLang("jw.crewHow4", "If someone doesn't come, tap No-show 30 minutes after the start. They aren't paid.")} ${crewNoShowShareBack()}`,
  ];
  return (
    <details open={firstTime} className="rounded-xl bg-muted/60 px-3 py-2.5 text-ds-13 text-foreground" data-crew-how="">
      <summary className="min-h-[44px] flex items-center cursor-pointer font-semibold">
        {wordInLang("jw.crewHowTitle", "How crew jobs work")}
      </summary>
      <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
        {steps.map((s) => <li key={s}>{s}</li>)}
      </ol>
      <p className="mt-1.5 text-muted-foreground">
        {wordInLang("jw.crewHowApprove", "When the whole crew is done, Approve pays anyone you haven't confirmed yet.")}
      </p>
    </details>
  );
}
