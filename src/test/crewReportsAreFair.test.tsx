/**
 * JWO-23 (review of 8858d68e05, F1, F3, F4): a report about one crew member can be settled, is fair to that member, and
 * leaves the rest of the crew at work. Behaviour on real Postgres: src/test/pglite/crewReportsAreFair.pglite.mjs
 * (2026-12-28: 42 pass; 30 of 41 red with OLD=1).
 *
 * @mutate src/components/admin/adminDisputes/CrewDecision.tsx |   return m.done && !m.reported ? "pay" : undefined; |   return "pay";
 * @mutate src/components/admin/adminDisputes/CrewDecision.tsx | const ready = members.length > 0 && undecided === 0 && | const ready = members.length > 0 &&
 * @mutate src/components/admin/adminDisputes/DisputeCard.tsx |       {filter === "open" && isActivePanel && crewJob && ( |       {filter === "open" && isActivePanel && false && (
 * @mutate src/components/admin/adminDisputes/DisputeCard.tsx |           {!crewJob && (\n            <Button |           {true && (\n            <Button
 * @mutate src/components/job-card/CrewReportSides.tsx |   const mine = sides.data[0] ?? null; |   const mine = null as (typeof sides.data)[number] \| null;
 * @mutate src/pages/jobs/AppliedJobCard.tsx |           {isDisputed && job.is_group_job && isExpanded && ( |           {false && (
 * @mutate src/pages/jobs/appliedJobCard/DisputedSection.tsx |   const canRespond = canRespondHere && !crewSide; |   const canRespond = canRespondHere;
 * @mutate supabase/migrations/20261228154153_crew_reports_are_fair.sql | 'A problem was reported with one person''s part of this job.' | v_reason
 * @mutate supabase/migrations/20261228154153_crew_reports_are_fair.sql |        AND NOT (g.helper_id = ANY (_refund \|\| _pay))) THEN |        AND false) THEN
 * @mutate supabase/migrations/20261228154153_crew_reports_are_fair.sql |     helper_id = (SELECT auth.uid())\n    OR EXISTS |     true\n    OR EXISTS
 * @mutate supabase/migrations/20261228154153_crew_reports_are_fair.sql |      AND NOT v_held\n | \n
 * @mutate supabase/migrations/20261228175206_crew_words_follow_a_changed_decision.sql |    WHERE s.dispute_id = _d.id;$q$ |    WHERE false;$q$
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const db = vi.hoisted(() => ({ rows: {} as Record<string, unknown[]>, rpc: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: vi.fn(async () => true) }));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticMedium: vi.fn(), hapticLight: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: db.rows[table] ?? [], error: null }).then(ok) };
    for (const m of ["select", "eq", "in", "not", "order", "limit"]) q[m] = () => q;
    return q;
  };
  return { supabase: { from, rpc: db.rpc } };
});

const { CrewDecision, crewDecisionSums, firstChoice } = await import("@/components/admin/adminDisputes/CrewDecision");
const { CrewReportSides } = await import("@/components/job-card/CrewReportSides");
const { CREW_REPORT_REASON, disputeReasonShown } = await import("@/components/job-card/crewSidesData");

const defs = effectiveDefs("supabase/migrations");
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const MIGRATION = blankSqlComments(readFileSync("supabase/migrations/20261228154153_crew_reports_are_fair.sql", "utf8"));
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const slot = (helper_id: string, slot_no: number, over: Record<string, unknown> = {}) => ({
  helper_id, slot_no, share_cents: 5000, helper_arrived_at: "2032-10-30T14:00:00Z", helper_arrival_verified_at: "2032-10-30T14:00:00Z", poster_confirmed_arrival_at: null,
  helper_completed_at: "2032-10-30T17:00:00Z", poster_confirmed_completion_at: null, proof_before_urls: ["b"], proof_after_urls: ["a"], ...over,
});
const people = [["eli", "Eli Rowe"], ["sam", "Sam Usher"], ["maya", "Maya Tate"]].map(([user_id, full_name]) => ({ user_id, full_name }));
const calls = (name: string) => db.rpc.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

beforeEach(() => {
  db.rpc.mockReset();
  db.rpc.mockImplementation(async (name: string) => ({ data: name === "get_safe_profiles" ? people : null, error: null }));
  db.rows = {
    group_job_helpers: [slot("eli", 1), slot("sam", 2), slot("maya", 3, { helper_arrived_at: null, helper_arrival_verified_at: null, helper_completed_at: null, proof_before_urls: null, proof_after_urls: null })],
    profiles: people, disputes: [{ id: "d1" }],
    crew_dispute_sides: [{ helper_id: "eli", report_words: "Poor quality work: Full of leaves.", answer: "I cleaned them all." }],
  };
});

describe("the admin decides a crew member by member", () => {
  const open = async () => {
    const onDecided = vi.fn();
    wrap(<CrewDecision job={{ id: "j", budget: 150 } as never} disputeId="d1" onCancel={vi.fn()} onDecided={onDecided} />);
    await screen.findByText("Decide each Helpr’s share");
    return onDecided;
  };
  const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");
  const record = () => screen.getByRole("button", { name: "Record decision" });
  const sum = () => document.querySelector("[data-crew-decision-sum]")?.textContent ?? "";

  it("nothing is picked for the reported member or one who isn't done; the words are on the reported one", async () => {
    await open();
    expect([pressed("Pay Eli Rowe"), pressed("Refund Eli Rowe's share to the poster")]).toEqual(["false", "false"]);
    expect([pressed("Pay Maya Tate"), pressed("Refund Maya Tate's share to the poster")]).toEqual(["false", "false"]);
    expect(pressed("Pay Sam Usher")).toBe("true");
    const eli = document.querySelector('[data-crew-decision-member="eli"]')!.textContent ?? "";
    expect(eli).toContain("Full of leaves.");
    expect(eli).toContain("I cleaned them all.");
    expect(document.querySelector('[data-crew-decision-member="maya"]')!.textContent).toContain("Never checked in · Not marked done · 0 photos");
    expect(sum()).toContain("Choose Pay or Refund for 2 more Helprs.");
  });

  it("the sum is there before the tap, and every member goes to the server on one list or the other", async () => {
    const onDecided = await open();
    fireEvent.change(screen.getByLabelText(/Decision note/), { target: { value: "Two parts were not done." } });
    expect(record()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Refund Eli Rowe's share to the poster" }));
    expect(record()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Refund Maya Tate's share to the poster" }));
    expect(sum()).toContain("$50.00 to Helprs, before our fee. $100.00 of the $150.00 job price back to the poster");
    expect(record()).toBeEnabled();
    fireEvent.click(record());
    await waitFor(() => expect(onDecided).toHaveBeenCalled());
    expect(calls("rpc_decide_crew_dispute")).toEqual([{ _dispute_id: "d1", _decision_text: "Two parts were not done.", _refund_helper_ids: ["eli", "maya"], _pay_helper_ids: ["sam"] }]);
  });

  it("everyone refunded is the full refund, not this", async () => {
    await open();
    fireEvent.change(screen.getByLabelText(/Decision note/), { target: { value: "Nobody worked." } });
    for (const n of ["Eli Rowe", "Sam Usher", "Maya Tate"]) fireEvent.click(screen.getByRole("button", { name: `Refund ${n}'s share to the poster` }));
    expect(sum()).toContain("Use Quick: Refund Poster");
    expect(record()).toBeDisabled();
  });

  it("a part the poster already confirmed stays paid, and still goes on the list", async () => {
    db.rows.group_job_helpers = [slot("eli", 1, { poster_confirmed_completion_at: "2032-10-30T18:00:00Z" }), slot("sam", 2)];
    db.rows.crew_dispute_sides = [];
    await open();
    expect(screen.queryByRole("button", { name: "Refund Eli Rowe's share to the poster" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Refund Sam Usher's share to the poster" }));
    fireEvent.change(screen.getByLabelText(/Decision note/), { target: { value: "One part." } });
    fireEvent.click(record());
    await waitFor(() => expect(calls("rpc_decide_crew_dispute")).toHaveLength(1));
    expect(calls("rpc_decide_crew_dispute")[0]).toMatchObject({ _pay_helper_ids: ["eli"], _refund_helper_ids: ["sam"] });
  });

  it("the rules behind it", () => {
    expect(firstChoice({ confirmed: false, done: true, reported: null })).toBe("pay");
    expect(firstChoice({ confirmed: false, done: true, reported: "x" })).toBeUndefined();
    expect(firstChoice({ confirmed: false, done: false, reported: null })).toBeUndefined();
    const m = { id: "a", name: "A", shareCents: 3334, arrived: "checked" as const, done: true, confirmed: false, photos: 0, reported: null, answer: null };
    expect(crewDecisionSums(100, [m, { ...m, id: "b", shareCents: 3333 }], { a: "pay" })).toEqual({ payCents: 3334, backCents: 6666, undecided: 1 });
  });

  it("the card uses it for a crew, and offers no button the server can only refuse", () => {
    const card = src("src/components/admin/adminDisputes/DisputeCard.tsx");
    expect(card).toMatch(/isActivePanel && crewJob && \(\s*<CrewDecision/);
    expect(card).toMatch(/\{!crewJob && \(\s*<Button[^>]*onClick=\{\(\) => setConfirm\(\{ job, action: "release" \}\)\}/);
    expect(card).toMatch(/\{openHelprFault && !crewJob && \(/);
    expect(src("src/components/admin/AdminDisputes.tsx")).toContain("onCrewDecided={() => void loadDisputes()}");
  });

  it("the server refuses a decision that leaves a member out or names one twice, before its first write", () => {
    const b = body("rpc_decide_crew_dispute");
    const refuse = b.indexOf("IF _pay && _refund OR EXISTS ( SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = _job_id AND g.helper_id IS NOT NULL AND NOT (g.helper_id = ANY (_refund || _pay))) THEN RAISE EXCEPTION 'crew_decision_member_left_out'");
    expect(refuse).toBeGreaterThan(-1);
    expect(b.indexOf("INSERT INTO public.crew_dispute_member_outcomes")).toBeGreaterThan(refuse);
    expect(MIGRATION).toContain("DROP FUNCTION IF EXISTS public.rpc_decide_crew_dispute(uuid, text, uuid[]);");
  });
});

describe("the words about a member reach that member, the poster and an admin", () => {
  it("the report the whole crew reads names nobody, in the line the app knows", () => {
    const b = body("rpc_report_crew_member_problem");
    expect(b).toContain(`public.rpc_open_dispute( _job_id, '${CREW_REPORT_REASON.replace(/'/g, "''")}', COALESCE(_evidence_urls, '{}'::text[]))`);
    expect(b).toContain("INSERT INTO public.crew_dispute_sides (dispute_id, job_id, helper_id, report_words)");
    expect(disputeReasonShown(CREW_REPORT_REASON)).toBe(CREW_REPORT_REASON);
    expect(disputeReasonShown("Poor quality work: x")).toBe("Poor quality work: x");
  });

  it("a changed decision keeps the words on the reopened case, so nobody reported is preselected Pay", () => {
    const b = body("rpc_supersede_dispute_decision");
    expect(b).toMatch(/RETURNING id INTO _new_id;.*INSERT INTO public\.crew_dispute_sides \(dispute_id, job_id, helper_id, report_words, answer, answered_at, created_at\) SELECT _new_id, .* WHERE s\.dispute_id = _d\.id;/);
  });

  it("who can read it: the member, the job's poster, admins; nobody writes it past the functions", () => {
    const policies = [...MIGRATION.matchAll(/CREATE POLICY [\s\S]*? ON public\.crew_dispute_sides[\s\S]*?;/g)].map((m) => m[0].replace(/\s+/g, " "));
    expect(policies).toHaveLength(1);
    expect(policies[0]).toContain("FOR SELECT TO authenticated USING ( helper_id = (SELECT auth.uid()) OR EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = crew_dispute_sides.job_id AND j.customer_id = (SELECT auth.uid())) OR public.has_role((SELECT auth.uid()), 'admin'::app_role) )");
    expect(MIGRATION).toContain("REVOKE ALL ON public.crew_dispute_sides FROM PUBLIC, anon, authenticated;\nGRANT SELECT ON public.crew_dispute_sides TO authenticated;");
  });

  it("the member reads what was said and writes their side; the poster reads both", async () => {
    const { unmount } = wrap(<CrewReportSides jobId="j" isPoster={false} open />);
    expect(await screen.findByText('"Poor quality work: Full of leaves."')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Your side"), { target: { value: "See the last photo." } });
    fireEvent.click(screen.getByRole("button", { name: /your side/i }));
    await waitFor(() => expect(calls("rpc_answer_dispute")).toEqual([{ _job_id: "j", _text: "See the last photo." }]));
    unmount();
    wrap(<CrewReportSides jobId="j" isPoster open />);
    expect(await screen.findByText(/^You said about Eli R\.?:/)).toBeInTheDocument();
    expect(screen.getByText('"I cleaned them all."')).toBeInTheDocument();
    expect(screen.queryByLabelText("Your side")).toBeNull();
  });

  it("the crew member's card uses their own row, never the job's one answer", () => {
    const s = src("src/pages/jobs/appliedJobCard/DisputedSection.tsx");
    expect(s).toContain("const canRespond = canRespondHere && !crewSide;");
    expect(s).toMatch(/\{crewSide && <div[^>]*><CrewReportSides jobId=\{app\.job_id\} isPoster=\{false\} open \/>/);
    const a = body("rpc_answer_dispute");
    expect(a).toContain("ON CONFLICT (dispute_id, helper_id) DO UPDATE SET answer = EXCLUDED.answer");
  });
});

describe("the rest of the crew carries on, and a report taken back leaves nothing behind", () => {
  it("every step a member or the poster takes is open while a report is", () => {
    expect(body("enforce_group_member_completion_gates")).toContain("v_job.status::text NOT IN ('accepted', 'in_progress', 'revision_requested', 'disputed')");
    expect(body("rpc_group_member_on_the_way")).toContain("v_status NOT IN ('accepted', 'in_progress', 'disputed')");
    expect(body("rpc_group_member_mark_arrival")).toContain("v_job.status NOT IN ('accepted', 'in_progress', 'disputed')");
    expect(body("rpc_poster_confirm_member_arrival")).toContain("v_status NOT IN ('accepted', 'in_progress', 'revision_requested', 'disputed')");
    expect(body("rpc_group_member_mark_done")).toContain("IF v_remaining = 0 AND NOT v_held AND (v_filled >= v_needed");
    expect(src("src/pages/jobs/AppliedJobCard.tsx")).toMatch(/isDisputed && job\.is_group_job && isExpanded && \(\s*<CrewMemberSection/);
    expect(src("src/components/GroupJobHelpers.tsx")).toMatch(/!h\.helper_completed_at &&\s+\(jobStatus === "accepted" \|\| jobStatus === "in_progress" \|\| jobStatus === "revision_requested" \|\| jobStatus === "disputed"\)/);
  });

  it("approval and pay read an open report, not an old one", () => {
    for (const fn of ["approve_early_crew_members", "crew_members_due_early_payout"]) {
      expect(body(fn), fn).toContain("(j.disputed_at IS NULL OR j.dispute_status IN ('resolved', 'auto_resolved'))");
      expect(body(fn), fn).toContain("d.status = 'open'");
    }
    expect(body("rpc_withdraw_dispute")).toContain("PERFORM public.crew_finish_after_hold(_job_id);");
  });
});
