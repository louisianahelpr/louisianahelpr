/**
 * The `?subject=` a job's "Contact admin" chip hands to /support.
 *
 * It used to be `Dispute on job <uuid>`, chosen so the URL carries nothing
 * personal. Right instinct, wrong noun: the person then landed on a form whose
 * subject line was a 36-character hex string they did not write and could not
 * recognise, clipped mid-token at 375 ("Dispute on job 3f2a9c1e-7b4d-4e8a…").
 * A job's title is what the poster typed to describe the work and is already
 * public on Browse, so it discloses nothing the UUID did not — and it is the
 * name both people actually use for the job. The short id stays on the end so
 * support can still find the row without asking "which job?".
 *
 * Fallback: an anonymised job (account deletion blanks title to nothing useful)
 * or a missing title falls back to the short id alone.
 */
const SUBJECT_MAX = 120; // mirrors Support.tsx — the input's own maxLength

function shortJobId(id: string): string {
  return id.slice(0, 8);
}

function jobSubject(head: string, job: { id: string; title?: string | null }, noun: "job" | "order" = "job"): string {
  const title = (job.title ?? "").trim();
  const tail = ` (${noun} #${shortJobId(job.id)})`;
  if (!title) return `${head}${noun} #${shortJobId(job.id)}`;
  const room = SUBJECT_MAX - head.length - tail.length - 2; // the two quotes
  const shown = title.length > room ? `${title.slice(0, room - 1).trimEnd()}…` : title;
  return `${head}"${shown}"${tail}`;
}

export function disputeSupportSubject(job: { id: string; title?: string | null }): string {
  return jobSubject("Dispute on ", job);
}

/** JOB-420: a Helpr answering a no-show they were reported for, from Warnings and strikes. The job is attached by id. */
export function noShowSupportSubject(jobId: string): string {
  return jobSubject("No-show on ", { id: jobId });
}

/** Get help now (Q2478 part 3): the same title + short id, worded as asking for help. */
export function helpSupportSubject(job: { id: string; title?: string | null }): string {
  return jobSubject("Help with ", job);
}

/** Get help now on a Declutter order (CMP-3): what was bought, and the order's short id. */
export function helpOrderSubject(order: { id: string; title?: string | null }): string {
  return jobSubject("Help with ", order, "order");
}
