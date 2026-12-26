/**
 * JOB-529 (audit 1216): the failed-bank-payment job notices went out as type 'warning' (System alerts), outside the
 * Jobs notification switches. The poster's are 'payment' now and the Helpr's / crew's 'job_updates', in SQL
 * (cancel_job_after_failed_bank_payment) and in the stripe-webhook handler; sms_kind_for still texts them as before.
 *
 * @mutate supabase/migrations/20261217110640_failed_bank_job_notices_off_warning.sql | 'payment',  -- CHANGED 20261217110640 (JOB-529): was System alerts | 'warning',
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const defs = effectiveDefs("supabase/migrations");

describe("JOB-529: failed-bank job notices are job / payment notices, not System alerts", () => {
  it("cancel_job_after_failed_bank_payment writes no 'warning' notice", () => {
    const d = defs.get("cancel_job_after_failed_bank_payment")!;
    expect(d.file).toBe("20261217110640_failed_bank_job_notices_off_warning.sql");
    const body = blankSqlComments(d.stmt).replace(/\s+/g, " ");
    expect(body).not.toContain("'warning'");
    expect(body).toContain("'payment', '/post-job?rebook=' || v_job.id::text );");
    expect(body.match(/'job_updates', '\/jobs\?job=' \|\| v_job\.id::text/g)?.length).toBe(2);
  });

  it("the webhook's failed-payment job notices use 'payment' (poster) and 'job_updates' (Helpr)", () => {
    const src = blankComments(readFileSync("supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts", "utf8"));
    for (const title of ["Your bank payment failed", "Job payment failed", "Payment failed"]) {
      const at = src.indexOf(`title: "${title}"`);
      expect(at, title).toBeGreaterThan(-1);
      const type = /type: "(\w+)"/.exec(src.slice(at, at + 900))?.[1];
      expect(type, title).toBe(title === "Job payment failed" ? "job_updates" : "payment");
    }
    expect(src).not.toMatch(/type: "warning"[\s\S]{0,40}link: (null|`\/jobs|"\/post-job")/);
  });

  it("sms_kind_for still texts them: the poster's as payment_problem (MSG-10, 12-25), the Helpr's as money_problem", () => {
    const body = blankSqlComments(defs.get("sms_kind_for")!.stmt).replace(/\s+/g, " ");
    expect(body).toContain("WHEN p_type IN ('payment', 'warning') AND p_title IN ('Payment failed', 'Your bank payment failed') THEN 'payment_problem'");
    expect(body).toContain("WHEN p_type = 'job_updates' AND p_title = 'Job payment failed' THEN 'money_problem'");
  });
});
