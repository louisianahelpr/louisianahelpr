/**
 * FTU-1641: an ID rejection was a bell notice only (no email, unlike manual_verify and request_id_reupload), and the
 * reason the admin must type was stored but never shown in the ID sheet. Now idv_reject emails the member with the
 * reason and a "Write to us" button, and the sheet's failed view shows the reason under its title (never the
 * ban-match line the IDV webhook writes).
 * @mutate src/components/identity/IdentityCheckSheet.tsx | failNote && failNote !== ID_BAN_MATCH_REASON ? failNote : "" | failNote ?? ""
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";

const state = { profile: { idv_status: "failed", updated_at: new Date().toISOString(), idv_failure_reason: "" as string | null } };

vi.mock("@/integrations/supabase/client", () => {
  const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: () => chain, maybeSingle: async () => ({ data: null, error: null }) };
  return { supabase: { from: () => chain, functions: { invoke: async () => ({ data: null, error: null }) }, auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } } };
});
const stable = { user: { id: "u1" }, refresh: async () => {} };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: stable.user, profile: state.profile, refresh: stable.refresh }) }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => {}) }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));
vi.mock("@/hooks/useIdentityCheckOn", () => ({ useIdentityCheckOn: () => true, useIdentityCheckStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));

import { IdentityCheckHost } from "@/components/identity/IdentityCheckSheet";
import { closeIdentityCheck, openIdentityCheck } from "@/lib/identityCheck";

beforeEach(() => { setIdentityCheckOn(true); closeIdentityCheck(); });
afterEach(() => { cleanup(); setIdentityCheckOn(false); });

async function sheetText(reason: string | null): Promise<string> {
  state.profile = { ...state.profile, idv_failure_reason: reason };
  render(<MemoryRouter initialEntries={["/home"]}><IdentityCheckHost /></MemoryRouter>);
  await act(async () => { openIdentityCheck("general"); });
  await act(async () => { await Promise.resolve(); });
  return screen.getByTestId("identity-check-sheet").textContent ?? "";
}

describe("FTU-1641: the ID sheet says why", () => {
  it("shows the team's reason under the failed title", async () => {
    expect(await sheetText("The name on the ID doesn't match your account")).toContain("Why: The name on the ID doesn't match your account");
  });

  it("never shows the ban-match line", async () => {
    expect(await sheetText("Identity matched a previously removed account.")).not.toContain("Why:");
  });
});

describe("FTU-1641: idv_reject emails the member", () => {
  const src = readFileSync(resolve(__dirname, "../../supabase/functions/admin-user-actions/index.ts"), "utf8");
  const branch = src.slice(src.indexOf("if (action === 'idv_reject')"), src.indexOf("if (action === 'request_id_reupload')"));
  it("queues an email with the reason and a Write to us button to /support", () => {
    expect(branch).toContain("queueEmail(admin");
    expect(branch).toContain("templateName: 'admin_idv_reject'");
    expect(branch).toContain("ctaLabel: 'Write to us'");
    expect(branch).toContain("'/support?topic=message&subject=ID%20check'");
    expect(branch).toMatch(/callouts: note/);
  });
});
