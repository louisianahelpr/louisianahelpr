import { createContext, useContext } from "react";

/**
 * JOB-037: when the member opened Browse from a saved search, the time they last looked at it (ms), else null. The job
 * rows read it here instead of a prop through every card wrapper; a job posted after it is one the search's "N new"
 * counted (saved_search_new_counts: created_at after the last look, never the member's own job).
 */
export const NewSinceContext = createContext<{ since: number | null; viewerId?: string }>({ since: null });

export function useIsNewJob(job: { created_at?: string | null; customer_id?: string | null }): boolean {
  const { since, viewerId } = useContext(NewSinceContext);
  if (since === null || !job.created_at) return false;
  if (viewerId && job.customer_id === viewerId) return false;
  return Date.parse(job.created_at) > since;
}
