/**
 * Review N2: the day a yes to an "any day this week" direct offer books, as the server says it (my_direct_offer_day: it
 * knows the Helpr's other jobs). The card shows it, and the same day goes with the tap: a yes is only ever to the day on
 * screen. Until the server answers, and when it can't, the app's own copy of the rule (windowBookedDay) stands in; if the
 * two differ the server refuses and the card shows the new day.
 */
import { useSyncExternalStore, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { hasDateWindow } from "@/lib/jobDateWindow";
import { said } from "@/lib/offerDaySaid";
import { windowBookedDay } from "@/lib/offerDeadline";

type OfferJob = { id: string; date_needed?: string | null; date_window_end?: string | null; start_time?: string | null };

const watchers = new Set<() => void>();
const watch = (cb: () => void) => { watchers.add(cb); return () => { watchers.delete(cb); }; };

/** Asks the server again. A failed read keeps the stand-in: the server still refuses a day that is not right. */
export async function rereadOfferDay(jobId: string): Promise<void> {
  const { data, error } = await supabase.rpc("my_direct_offer_day", { p_job_id: jobId });
  const answer = (data ?? {}) as { day?: unknown; clash?: unknown };
  if (error || typeof answer.day !== "string") said.delete(jobId);
  else said.set(jobId, { day: answer.day, clash: answer.clash === true });
  watchers.forEach((cb) => cb());
}

/** The day on the card now, or null on a one-day job. */
export function shownOfferDay(job: OfferJob | null | undefined): string | null {
  if (!job || !hasDateWindow(job)) return null;
  return said.get(job.id)?.day ?? windowBookedDay(job);
}

export function useOfferDay(job: OfferJob): string | null {
  const week = hasDateWindow(job);
  useEffect(() => { if (week) void rereadOfferDay(job.id); }, [week, job.id, job.date_needed, job.date_window_end, job.start_time]);
  return useSyncExternalStore(watch, () => shownOfferDay(job));
}

/** True when the day on the card is one they already have a job at that time on: said before the yes, never a refusal. */
export function useOfferDayClash(job: OfferJob): boolean {
  return useSyncExternalStore(watch, () => hasDateWindow(job) && said.get(job.id)?.clash === true);
}
