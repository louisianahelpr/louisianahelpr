/**
 * A finished job whose payment went back: an admin's full refund leaves it completed / refunded, and it pays the Helpr
 * nothing. Its own file with no imports: from jobStatusLine it pulled the Jobs words onto the Declutter page (7 KB gz).
 */
export function completedAndRefunded(job: { status?: string | null; payment_status?: string | null }): boolean {
  return job.status === "completed" && job.payment_status === "refunded";
}
