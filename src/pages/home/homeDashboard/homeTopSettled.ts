import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { usePosterFirstJob } from "./posterFirstJob";

/**
 * Q2706/Q2708 (Builder 3, 11-04): Home's first-week cards (FirstJobHome / PosterFirstJobCard) sit ABOVE Next up, and
 * each is drawn only once its read answers. Live lab (dpl_DatvNXtz, helper persona, Fast 4G 375, 3 runs) measured the
 * poster card arriving after the rest of Home was on screen and pushing Next up, Coming up and Your sections down
 * ~200 px: a 0.20 layout shift, the largest of /home's 0.38. A first visit has no saved height to hold
 * (reservedHeight.ts), so until those reads answer Home draws one placeholder card and nothing below it; the blocks
 * then arrive once, in their final places (new content appearing is not a shift).
 *
 * Settled = the read answered (data or error). A read no one asked for (no query in the cache) is settled: nothing
 * will arrive there. `needPoster` (a member past their first job) makes the poster read required even before its
 * card mounts and asks it, so the gate cannot open for the one render between the two reads.
 * Never longer than HOME_TOP_MAX_WAIT_MS: a hung read must not keep Home's sections hidden.
 */
export const HOME_TOP_MAX_WAIT_MS = 4000;

function useQuerySettled(key: QueryKey): boolean {
  const qc = useQueryClient();
  const cache = qc.getQueryCache();
  return useSyncExternalStore(
    (cb) => cache.subscribe(cb),
    () => {
      const s = qc.getQueryState(key);
      if (!s) return true;
      return s.status !== "pending";
    },
  );
}

export function useHomeTopSettled(userId: string | undefined, firstJob: { isNew: boolean } | null): boolean {
  const firstSettled = useQuerySettled(["home", "first-job-state", userId]);
  const needPoster = !!firstJob && !firstJob.isNew;
  // The same query (key + fetch) PosterFirstJobCard reads: asked here the render firstJob answers, so it is one read.
  const poster = usePosterFirstJob(userId, needPoster);
  const posterSettled = !poster.isPending;
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setTimedOut(true), HOME_TOP_MAX_WAIT_MS);
    return () => clearTimeout(t);
  }, []);
  if (!userId || timedOut) return true;
  return firstSettled && (!needPoster || posterSettled);
}

/**
 * Builder 3 (11-04 PM): on a FIRST visit to Home on this device (no saved Next up height, reservedHeight.ts) the
 * to-dos and the money strip have nothing to hold room with. Lab after the first-week fix (prod build, helper persona,
 * Fast 4G, 3 runs): the money strip landing above Coming up (0.050) and Next up growing from its loading lines to
 * "1 of 9" (0.059) were the two shifts left. So the blocks BELOW Next up wait for those reads: Next up then grows
 * with nothing under it, and the rest arrives once, in place. Next up itself is not held: its loading line is the
 * same <p> its to-do title fills, so the page's first big paint stays the greeting (holding the whole column moved
 * LCP from the greeting at 1.09 s to the to-do title at 2.24 s). True while held; once released it stays released,
 * and never longer than HOME_BELOW_NEXT_UP_MAX_WAIT_MS.
 *
 * F204 (owner decision 11-09): Live now sits directly below Next up, inside these held blocks, and comes with the
 * same activity reads. On Slow 4G (lab, poster persona with 728 jobs, 375) those reads answered at ~8.2 s: with the
 * old 4 s cap the money strip was drawn first and Live now then pushed it down (CLS 0.41 x3). The blocks below Next up
 * hold up to 10 s instead. None of them was the page's largest paint (LCP stayed the boot mark at ~2.0 s with them
 * drawn at 4 s), so the longer hold costs no LCP.
 */
export const HOME_BELOW_NEXT_UP_MAX_WAIT_MS = 10_000;
export function useHoldWhileFirstVisitReads(pending: boolean): boolean {
  const released = useRef(false);
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setTimedOut(true), HOME_BELOW_NEXT_UP_MAX_WAIT_MS);
    return () => clearTimeout(t);
  }, []);
  if (!pending || timedOut) released.current = true;
  return !released.current;
}

/**
 * HSU-03 (audit 12-27): a new member's first visit on a phone scored 0.28 to 0.58 (0.1 is the limit): "Needs you" drew,
 * vanished, the grey boxes jumped up, then half way down, then Get started appeared. So the first visit is drawn once.
 * HomeDashboard keeps its first outline until the to-dos and Declutter reads say whether the member is new; for a new
 * one it then mounts the page out of sight, and this answers true until everything that decides where its blocks sit
 * is in: their chunk, Get started's ticks, the jobs near them (with few, the items for sale lead), the items, the
 * money. Never longer than HOME_NEW_MAX_WAIT_MS, and a returning visit never waits here.
 * Guard: src/test/homeNewMemberDrawsOnce1227.test.tsx.
 */
export const HOME_NEW_MAX_WAIT_MS = 5000;
export function useNewHomeHeld(on: boolean, { sell, jobs, money }: { sell: boolean; jobs: boolean; money: boolean }): boolean {
  const cache = useQueryClient().getQueryCache();
  const settled = useSyncExternalStore(
    (cb) => cache.subscribe(cb),
    () => ["get-started", ...(jobs ? ["jobs-near-you"] : []), ...(sell ? ["for-sale-near-you"] : [])].every((name) => {
      const asked = cache.findAll({ queryKey: ["home", name] });
      return asked.length > 0 && asked.every((q) => q.state.status !== "pending");
    }),
  );
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => setTimedOut(true), HOME_NEW_MAX_WAIT_MS);
    return () => clearTimeout(t);
  }, [on]);
  // Once drawn it stays drawn: a later refetch never hides the page.
  const drawn = useRef(false);
  if (on && (timedOut || (settled && !money))) drawn.current = true;
  return on && !drawn.current;
}
