/**
 * DEC-492 (deep audit 12-03): the Terms promise "You can appeal each strike once, with a note and, if you like, a photo.
 * An admin removes or keeps it." Nothing wrote the appeal columns and admins had no Declutter strike tools. Now:
 *  - each strike reason (StrikeReasons: Selling/Buying and the Warnings tab) has Appeal, then "Appeal sent";
 *  - the sheet sends the note (10+ characters) and an optional photo through declutter_appeal_strike;
 *  - Admin > Declutter lists appeals to keep or remove, with an answer the member reads;
 *  - User detail lists a member's Declutter strikes with Remove.
 * Server behaviour: src/test/pglite/dec492StrikeAppeals.pglite.mjs (3x; red with NEW_MIGRATION=skip).
 *
 * @mutate src/components/declutter/DeclutterTabHeads.tsx | {r.id ? <> <Suspense fallback={null}><StrikeAppealControl row={r} reasonWords={strikeReasonWords(r.reason)} /></Suspense></> : null} | {null}
 * @mutate src/components/declutter/DeclutterStrikeAppeal.tsx |   if (row.appealed_at) return <span | if (false) return <span
 * @mutate src/components/declutter/DeclutterStrikeAppeal.tsx |     mutationFn: () => appealStrike(strikeId, note, photo), |     mutationFn: async () => undefined,
 * @mutate src/components/admin/AdminDeclutter.tsx | <div id="dcl-appeals"><DeclutterStrikeAppealsCard includeTest={showTest} /></div> | <div id="dcl-appeals" />
 * @mutate src/components/admin/userDetail/ActionsTab.tsx |       <DeclutterMemberStrikes userId={viewProfile.user_id} />\n | \n
 * @mutate supabase/migrations/20261215195441_dec492_declutter_strike_appeals_and_admin_tools.sql |      SET appeal_note = v_note, appeal_photo_path = v_photo, appealed_at = now() |      SET appeal_note = v_note
 * @mutate src/components/admin/settings/DeclutterStrikeAppealsCard.tsx | onClick={() => onDecide("removed", note)} | onClick={() => onDecide("kept", note)}
 */
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { newestFunction } from "./helpers/parityReaders";

type Row = { id?: string; reason: string; expires_at: string; item_title: string | null; appealed_at?: string | null; appeal_decision?: "kept" | "removed" | null };
const state = vi.hoisted(() => ({ n: 1, reasons: [] as Row[] }));
const calls = vi.hoisted(() => ({ appeal: [] as unknown[][], decide: [] as unknown[][] }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchMyActiveStrikes: async () => state.n,
  fetchMyActiveStrikeReasons: async () => state.reasons,
}));
vi.mock("@/lib/declutter/strikeAppeals", async (orig) => ({
  ...(await orig<object>()),
  appealStrike: vi.fn(async (...a: unknown[]) => { calls.appeal.push(a); }),
  fetchStrikeAppeals: vi.fn(async () => [{
    strike_id: "s9", user_id: "m1", member_name: "Mia M.", reason: "missed_checkout", offender_side: "buyer", item_title: "Oak chair",
    given_at: "2026-12-01T12:00:00Z", expires_at: "2027-12-01T12:00:00Z", appeal_note: "I paid on time.", appeal_photo_path: null,
    appealed_at: "2026-12-02T12:00:00Z", active_strikes: 3,
  }]),
  decideStrikeAppeal: vi.fn(async (...a: unknown[]) => { calls.decide.push(a); }),
}));

import { StrikeCount } from "@/components/declutter/DeclutterTabHeads";
import { DeclutterStrikeAppealsCard } from "@/components/admin/settings/DeclutterStrikeAppealsCard";

const show = (ui: React.ReactNode) => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>);

beforeEach(() => {
  state.n = 1;
  state.reasons = [{ id: "s1", reason: "missed_checkout", expires_at: "2027-11-02T12:00:00Z", item_title: "Lamp", appealed_at: null, appeal_decision: null }];
  calls.appeal = [];
  calls.decide = [];
});

describe("DEC-492: a strike has its one appeal, and admins decide it", () => {
  it("each strike reason has Appeal; the sheet sends the note and waits for 10 characters", async () => {
    show(<StrikeCount userId="u1" full />);
    fireEvent.click(await screen.findByRole("button", { name: /Appeal this strike/ }));
    const send = await screen.findByRole("button", { name: "Send appeal" });
    expect(screen.getByText(/You can appeal each strike once/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: "too short" } });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: "I paid before the time ran out." } });
    expect(send).not.toBeDisabled();
    fireEvent.click(send);
    await waitFor(() => expect(calls.appeal.length).toBe(1));
    expect(calls.appeal[0]).toEqual(["s1", "I paid before the time ran out.", null]);
  });

  it("an appealed strike says Appeal sent, a kept one says so, and neither offers Appeal again", async () => {
    state.reasons = [
      { id: "s1", reason: "missed_checkout", expires_at: "2027-11-02T12:00:00Z", item_title: null, appealed_at: "2026-12-10T12:00:00Z", appeal_decision: null },
      { id: "s2", reason: "fake_offer", expires_at: "2027-11-03T12:00:00Z", item_title: null, appealed_at: "2026-12-10T12:00:00Z", appeal_decision: "kept" },
    ];
    state.n = 2;
    show(<StrikeCount userId="u1" full />);
    expect(await screen.findByText(/Appeal sent\. We'll tell you what we decide\./)).toBeInTheDocument();
    expect(await screen.findByText(/We looked at your appeal and the strike stays\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Appeal this strike/ })).toBeNull();
  });

  it("the admin card removes a strike with the admin's answer, and is mounted on Admin > Declutter", async () => {
    show(<DeclutterStrikeAppealsCard />);
    expect(await screen.findByText(/I paid on time\./)).toBeInTheDocument();
    const remove = screen.getByRole("button", { name: "Remove the strike" });
    expect(remove).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Your answer/), { target: { value: "Our outage, sorry." } });
    fireEvent.click(remove);
    await waitFor(() => expect(calls.decide.length).toBe(1));
    expect(calls.decide[0]).toEqual(["s9", "removed", "Our outage, sorry."]);
    const page = blankComments(readFileSync("src/components/admin/AdminDeclutter.tsx", "utf8"));
    expect(page).toContain("<DeclutterStrikeAppealsCard includeTest={showTest} />");
    expect(blankComments(readFileSync("src/components/admin/userDetail/ActionsTab.tsx", "utf8"))).toContain("<DeclutterMemberStrikes userId={viewProfile.user_id} />");
  });

  it("the server writes the appeal and the admin decisions (newest definitions)", () => {
    const appeal = blankSqlComments(newestFunction("declutter_appeal_strike").body);
    expect(appeal).toContain("SET appeal_note = v_note, appeal_photo_path = v_photo, appealed_at = now()");
    expect(appeal).toMatch(/WHERE id = p_strike_id AND user_id = v_uid FOR UPDATE/);
    const decide = blankSqlComments(newestFunction("declutter_admin_decide_strike_appeal").body);
    expect(decide).toMatch(/has_role\(v_uid, 'admin'::public\.app_role\)/);
    expect(decide).toContain("INSERT INTO public.admin_audit_log");
    const remove = blankSqlComments(newestFunction("declutter_admin_remove_strike").body);
    expect(remove).toContain("SET removed_at = now(), removed_by = v_uid, removed_note = v_note");
    const access = blankSqlComments(newestFunction("declutter_handover_photo_access").body);
    expect(access).toContain("IF split_part(p_name, '/', 3) = 'appeal' THEN");
    // The Terms sentence this builds is still the one on the page.
    expect(readFileSync("src/pages/info/legal/TermsSection.tsx", "utf8")).toMatch(/appeal each strike once/);
  });
});
