/**
 * JOB-468 (audit 12-21): an open refund request on a job card. The Helpr asked for money back has until answer_by to
 * agree, say no or offer to come back; then our team decides. The ask showed only on the opened job, so the collapsed
 * card, the Jobs tabs and Home read as if nothing was waiting.
 *
 * get_my_activity_cores carries each side's open requests (20261221201003: poster_refund_requests in the posted part,
 * helpr_refund_requests in the applied part), useActivityData lays one on its job as `open_refund_request`, and the
 * buckets (activityFilters), the card's line (jobStatusLine) and Home's to-dos (needsYouTodos) read it from there.
 * No money and no rule here: the server's amount and clock, read as they are.
 */
export interface RefundCardRequest {
  job_id: string;
  amount_cents: number;
  refund_scope: "all" | "part";
  answer_by: string;
}

/** The payload's open requests by job id. An older database sends none. */
export function refundRequestMap(rows: unknown): Map<string, RefundCardRequest> {
  const out = new Map<string, RefundCardRequest>();
  if (!Array.isArray(rows)) return out;
  for (const r of rows as (Partial<RefundCardRequest> & { status?: string })[]) {
    if (r && typeof r.job_id === "string" && r.status === "open" && typeof r.answer_by === "string") {
      out.set(r.job_id, {
        job_id: r.job_id,
        amount_cents: Number(r.amount_cents) || 0,
        refund_scope: r.refund_scope === "all" ? "all" : "part",
        answer_by: r.answer_by,
      });
    }
  }
  return out;
}

/** The job with its open refund request laid on it, or the job as it was. */
export function withRefundRequest<J extends { id: string }>(job: J, requests: ReadonlyMap<string, RefundCardRequest>): J {
  const request = requests.get(job.id);
  return request ? Object.assign({ ...job }, { open_refund_request: request }) : job;
}

/** A request can only sit on a job whose payment is still held (refund_request_assert_job_open). */
const LIVE = new Set(["accepted", "in_progress", "revision_requested"]);

/** The request still waiting on the Helpr's answer, or null. Past answer_by it is our team's, so nobody's move. The
 *  cores carry it only to the two people on it, so on the Helpr's card it is their move and on the poster's a wait. */
export function refundAnswerDue(job: { status?: string | null } | null | undefined, now: number = Date.now()): RefundCardRequest | null {
  const r = (job as { open_refund_request?: RefundCardRequest | null } | null | undefined)?.open_refund_request;
  if (!r || !LIVE.has(job?.status ?? "")) return null;
  const by = Date.parse(r.answer_by);
  return Number.isFinite(by) && by > now ? r : null;
}

/** "$20" for whole dollars, "$20.50" otherwise (the server's own format). */
export function refundDollars(cents: number): string {
  if (!Number.isFinite(cents)) return "$0";
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}
