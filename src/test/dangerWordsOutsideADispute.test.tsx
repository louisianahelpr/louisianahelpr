/**
 * Q2919 (2026-12-29): a danger said outside a dispute reaches the owner, from every place a member may write it that Admin
 * can show. One shared function sends it, triggers on the tables where the words are kept call it, and the link goes to the
 * page with the words. Behaviour: src/test/pglite/dangerWordsOutsideADispute.pglite.mjs (67 checks).
 *
 * If this fails: a new column of a member's own words about a case needs words_say_danger, or a line in docs/OPEN.md Q2919.
 *
 * @mutate supabase/migrations/20261229040948_danger_words_outside_a_dispute.sql | public.words_say_danger('declutter', 'order_id', 'note', 'other_side_note', 'buyer_side_note'); | public.words_say_danger('declutter', 'order_id', 'note', 'buyer_side_note');
 * @mutate supabase/migrations/20261229040948_danger_words_outside_a_dispute.sql |   PERFORM public.notify_ops_case_safety('jobs', v_job.id, v_uid, v_reason, |   PERFORM public.notify_ops_case_safety('jobs', v_job.id, v_uid, NULL,
 * @mutate supabase/migrations/20261229040948_danger_words_outside_a_dispute.sql |  ' ', 'gi') ~ '\w'; |  ' ', 'gi') ~ '\d';
 * @mutate supabase/migrations/20261229040948_danger_words_outside_a_dispute.sql |     false, public.leave_reason_is_safety(v_reason) IS FALSE);$q$ |     false, true);$q$
 * @mutate supabase/migrations/20261229040948_danger_words_outside_a_dispute.sql | THEN 'safety:quiet:' ELSE | THEN 'safety:slack:' ELSE
 * @mutate supabase/migrations/20261229040948_danger_words_outside_a_dispute.sql |     TG_TABLE_NAME = 'jobs' AND public.leave_reason_is_safety(v_words) IS FALSE); |     true);
 * @mutate supabase/migrations/20261229040948_danger_words_outside_a_dispute.sql | interval '1 hour') >= 3 THEN | interval '1 hour') >= 3000 THEN
 * @mutate supabase/migrations/20261229040948_danger_words_outside_a_dispute.sql |         VALUES ('warning', 'safety text not sent: 3 an hour for one person', |         VALUES ('info', 'x',
 * @mutate supabase/migrations/20261229040948_danger_words_outside_a_dispute.sql |   IF p_test IS TRUE OR public.is_test_subject(p_uid) THEN |   IF false THEN
 * @mutate supabase/migrations/20261229040948_danger_words_outside_a_dispute.sql | 'Someone may be in danger. Read it in Admin > ' | p_words \|\| 'Someone may be in danger. Read it in Admin > '
 * @mutate supabase/migrations/20261229040948_danger_words_outside_a_dispute.sql |     SELECT 'safety:' \|\| p_view |     SELECT 'case:' \|\| p_view
 * @mutate src/components/admin/adminJobs/JobDetailDialog.tsx |             <JobSaidWords jobId={detailJob.id} cancelled={detailJob.cancellation_reason ?? null} /> |
 * @mutate src/components/admin/adminJobs/JobSaidWords.tsx |           ...(unwrap(refunds) ?? []).map( |           ...([] as { reason: string; created_at: string }[]).map(
 * @mutate src/components/admin/adminJobs/JobSaidWords.tsx |         if (live) setFailed(true); |
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const db = vi.hoisted(() => ({ rows: {} as Record<string, unknown[]>, down: "" }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const q: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown) => Promise.resolve(db.down === table ? { data: null, error: { message: "down" } } : { data: db.rows[table] ?? [], error: null }).then(ok),
      };
      for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
      return q;
    },
  },
}));
import { JobSaidWords } from "@/components/admin/adminJobs/JobSaidWords";

const FILE = "supabase/migrations/20261229040948_danger_words_outside_a_dispute.sql";
const sql = blankSqlComments(readFileSync(FILE, "utf8")).replace(/\s+/g, " ");
const defs = effectiveDefs("supabase/migrations");
const body = (name: string) => blankSqlComments(defs.get(name)!.stmt).replace(/\s+/g, " ");
/** table: [Admin page, the case's column, the columns of words]. */
const WATCHED: Record<string, [string, string, string[]]> = {
  jobs: ["jobs", "id", ["cancellation_reason"]],
  job_revisions: ["jobs", "job_id", ["description"]],
  refund_requests: ["jobs", "job_id", ["reason"]],
  job_guarantee_claims: ["jobs", "job_id", ["note", "poster_reject_note"]],
  declutter_problems: ["declutter", "order_id", ["note", "other_side_note", "buyer_side_note"]],
  declutter_strikes: ["declutter", "id", ["appeal_note"]],
  shop_handovers: ["shops", "order_id", ["problem_note", "shop_side_note"]],
};

describe("the database", () => {
  it("each table of a member's words is watched, on every column of them", () => {
    const found = Object.fromEntries([...sql.matchAll(/CREATE TRIGGER \w+ AFTER ([\w ,]+?) ON public\.(\w+) FOR EACH ROW (?:WHEN \(.*?\) )?EXECUTE FUNCTION public\.words_say_danger\(([^)]*)\)/g)]
      .map((m) => { const [view, id, ...cols] = m[3].split(",").map((a) => a.trim().replace(/'/g, "")); return [m[2], { on: m[1], got: [view, id, cols] }]; }));
    expect(Object.fromEntries(Object.entries(found).map(([t, f]) => [t, f.got]))).toEqual(WATCHED);
    // A column written later is in the trigger's own list too.
    for (const [table, { on, got }] of Object.entries(found)) {
      const later = /UPDATE OF ([\w ,]+)/.exec(on)?.[1].split(",").map((c) => c.trim());
      if (later) expect(later.sort(), table).toEqual([...(got[2] as string[])].sort());
    }
    expect(body("helper_abort_job")).toContain("PERFORM public.notify_ops_case_safety('jobs', v_job.id, v_uid, v_reason,");
    expect(body("helper_abort_job")).toContain("false, public.leave_reason_is_safety(v_reason) IS FALSE);");
  });

  it("everyday reasons to cancel or leave are read by their own rule, which only ever takes away from the shared one", () => {
    const leave = body("leave_reason_is_safety");
    expect(leave).toContain("IF NOT public.dispute_words_are_safety(p_words) THEN RETURN false;");
    expect(leave).toMatch(/RETURN regexp_replace\(v_left, '[^;]*', ' ', 'gi'\) ~ '\\w';/); // any word left counts: no list of dangers
    expect(leave).toMatch(/EXCEPTION WHEN OTHERS THEN .* RETURN true; END;/);
    // For the cancel reason alone, now and before; every other table keeps the shared rule.
    const watch = body("words_say_danger");
    expect(watch).toContain("TG_TABLE_NAME = 'jobs' AND public.leave_reason_is_safety(v_words) IS FALSE);");
    expect([...defs].filter(([name, d]) => name !== "leave_reason_is_safety" && blankSqlComments(d.stmt).includes("leave_reason_is_safety(")).map(([name]) => name).sort()).toEqual(["helper_abort_job", "words_say_danger"]);
  });

  it("three texts an hour for one person, and the fourth is said in Slack and on record", () => {
    const send = body("notify_ops_case_safety");
    expect(send).toContain("AND s.last_sent_at > now() - interval '1 hour') >= 3 THEN");
    expect(send).toContain("'safety text not sent: 3 an hour for one person'");
    expect(send).toContain("WHEN v_capped THEN jsonb_build_object('Text',");
    expect(send.indexOf("'safety text not sent")).toBeLessThan(send.indexOf("net.http_post("));
  });

  it("one shared sender: tests told nobody, the words sent nowhere, a text any hour and outside the twelve", () => {
    const send = body("notify_ops_case_safety");
    expect(send).toContain("IF p_test IS TRUE OR public.is_test_subject(p_uid) THEN");
    expect(send.match(/\bp_words\b/g), "the argument and the check: nothing sent holds them").toHaveLength(2);
    // The text and the post each have a key, 15 minutes long; 'safety:%' is outside the hourly count.
    expect(send).toContain("SELECT 'safety:' || p_view || ':' || p_case::text || ':' || COALESCE(p_uid::text, 'nobody'), now() WHERE p_quiet IS NOT TRUE");
    // Everyday trouble posts under its own key, so it can't hold back a danger on the same case.
    expect(send).toContain("VALUES (CASE WHEN p_quiet IS TRUE THEN 'safety:quiet:' ELSE 'safety:slack:' END || p_view || ':' || p_case::text");
    expect(send).toMatch(/IF p_quiet IS TRUE THEN INSERT INTO public\.error_logs .*?'safety text not sent: reads as everyday trouble'/);
    expect(send.match(/WHERE t\.last_sent_at <= now\(\) - interval '15 minutes'/g)).toHaveLength(2);
    expect(body("owner_alert_text")).toContain("conversation_key NOT LIKE 'safety:%'");
    // At any hour, and every kind it can send has its own link in the text.
    expect(send).toMatch(/PERFORM public\.owner_text_send\('safety_' \|\| p_view, .*?, true\);/);
    const policy = blankComments(readFileSync("supabase/functions/_shared/smsPolicy.ts", "utf8"));
    for (const view of ["jobs", "declutter", "shops"]) expect(policy).toContain(`kind === "safety_${view}" ?`);
    for (const fn of ["notify_ops_case_safety(text, uuid, uuid, text, boolean, boolean, boolean)", "words_say_danger()"]) expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated;`);
  });
});

describe("Admin > Jobs shows the words the link is about", () => {
  beforeEach(() => { db.rows = {}; db.down = ""; });

  it("why it was cancelled, why a Helpr left, and what a refund or Guarantee request says", async () => {
    db.rows = {
      user_violations: [{ description: 'Abandoned a job in progress: "Rake" — He pulled a gun.', created_at: "2026-12-29T10:00:00Z" }],
      refund_requests: [{ reason: "He broke the gate.", created_at: "2026-12-29T11:00:00Z" }],
      job_guarantee_claims: [{ note: "The leaves are back.", poster_reject_note: "He shouted at me.", created_at: "2026-12-29T12:00:00Z", updated_at: "2026-12-29T13:00:00Z" }],
    };
    render(<JobSaidWords jobId="j" cancelled="I felt unsafe." />);
    for (const words of ["He pulled a gun.", "He broke the gate.", "The leaves are back.", "He shouted at me.", "I felt unsafe."]) expect(await screen.findByText(new RegExp(words.replace(".", "\\.")))).toBeTruthy();
    expect(blankComments(readFileSync("src/components/admin/adminJobs/JobDetailDialog.tsx", "utf8"))).toContain("<JobSaidWords jobId={detailJob.id} cancelled={detailJob.cancellation_reason ?? null} />");
  });

  it("nothing written, nothing shown; a read that failed says so", async () => {
    const { container, unmount } = render(<JobSaidWords jobId="j" cancelled={null} />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
    unmount();
    db.down = "refund_requests";
    render(<JobSaidWords jobId="j" cancelled={null} />);
    expect(await screen.findByRole("status")).toHaveTextContent(/Couldn’t read everything written about this job/);
  });
});
