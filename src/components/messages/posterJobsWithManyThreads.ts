import type { Conversation } from "./types";

/**
 * FTU-0466 (audit 12-03): the ids of jobs the viewer POSTED that have more than one thread in the list, so each of
 * those rows can show who it is with (the rows otherwise share the job's photo and title).
 */
export function posterJobsWithManyThreads(convos: readonly Pick<Conversation, "jobId" | "viewerIsPoster" | "teamThread">[]): Set<string> {
  const seen = new Map<string, number>();
  for (const c of convos) {
    if (!c.viewerIsPoster || c.teamThread || !c.jobId) continue;
    seen.set(c.jobId, (seen.get(c.jobId) ?? 0) + 1);
  }
  return new Set([...seen].filter(([, n]) => n > 1).map(([id]) => id));
}
