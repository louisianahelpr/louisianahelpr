/**
 * FTU-1652 (owner, Dec 22): a final warning ends after 90 days with no new strike, and the bar says when.
 * The server half is proven in src/test/pglite/finalWarningEnds.pglite.mjs.
 *
 * @mutate src/components/StrikeBanner.tsx | profile?.ban_status === "final_warning" && hiddenFor !== profile.user_id | false
 * @mutate src/hooks/useMyFinalWarningUntil.ts | until && until.getTime() > Date.now() ? until : null | until
 * @mutate supabase/migrations/20261222200200_final_warning_ends_after_90_days.sql | interval '90 days' | interval '900 days'
 */
import { readFileSync } from "node:fs";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const who = vi.hoisted(() => ({ profile: {} as Record<string, unknown> }));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: who.profile }) }));
vi.mock("@/hooks/useMyBanReviewOpen", () => ({ useMyBanReviewOpen: () => false }));
vi.mock("@/lib/offlineBannerLayout", () => ({ useBannerContribution: () => 0, useSetBannerContribution: () => vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

import StrikeBanner from "@/components/StrikeBanner";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);
const show = () => render(<MemoryRouter initialEntries={["/home"]}><StrikeBanner /></MemoryRouter>);

describe("FTU-1652: a final warning has an end", () => {
  beforeEach(() => {
    sessionStorage.clear();
    rpc.mockReset();
    who.profile = { user_id: "u1", ban_status: "final_warning", auto_suspended_until: null };
  });
  afterEach(() => { cleanup(); __resetLangForTests(); });

  it("names the day it ends", async () => {
    const until = inDays(40);
    rpc.mockResolvedValue({ data: until.toISOString(), error: null });
    show();
    const line = await screen.findByText(/^Final warning until .+:$/);
    expect(rpc).toHaveBeenCalledWith("my_final_warning_until");
    expect(line.textContent).toContain(String(until.getDate()));
  });

  it("says it in Spanish too", async () => {
    act(() => setLang("es"));
    await ensureLangLoaded();
    rpc.mockResolvedValue({ data: inDays(40).toISOString(), error: null });
    show();
    expect(await screen.findByText(/^Última advertencia hasta el .+:$/)).toBeTruthy();
  });

  it("names no day that has already passed", async () => {
    rpc.mockResolvedValue({ data: inDays(-1).toISOString(), error: null });
    show();
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Final warning:")).toBeTruthy();
  });

  it("nobody else pays for the question", async () => {
    who.profile = { user_id: "u1", ban_status: "active", auto_suspended_until: null };
    show();
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("the server counts 90 days, and the notice has Spanish", () => {
    const sql = readFileSync("supabase/migrations/20261222200200_final_warning_ends_after_90_days.sql", "utf8");
    expect(sql).toContain("interval '90 days'");
    expect(noticeInSpanish("Your final warning is over")).toBe("Su última advertencia terminó");
    expect(noticeInSpanish("You went 90 days with no new strike, so your account is back in good standing. Thank you!")).toMatch(/^Pasó 90 días/);
  });
});
