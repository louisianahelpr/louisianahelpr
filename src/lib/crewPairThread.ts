/**
 * FTU-0512 (audit 12-03): true when a chat thread is between the poster of a crew job and someone else, read from the
 * viewer's side (useDealSafetyJob). Whether that someone is on the crew is their roster row's to say.
 *
 * Its own module, not crewLifecycle.ts: the chat header is first-screen code, and crewLifecycle stays deep
 * (bootReach signedInSplit).
 */
export function isCrewPairThread(
  job: { is_group_job?: boolean | null; customer_id?: string | null },
  convo: { viewerIsPoster?: boolean | null; otherUserId: string | null },
  uid: string,
): boolean {
  if (!job.is_group_job || !job.customer_id || !uid || !convo.otherUserId) return false;
  return convo.viewerIsPoster ? job.customer_id === uid : job.customer_id === convo.otherUserId;
}
