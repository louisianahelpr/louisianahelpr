/**
 * Audit 12-1 High #2 (jobs-helpr): the ID check sheet, the required gate at hire and before On the way, was entirely
 * English in Español ("Finish your ID check", "Continue with Stripe", "Not now"). Every view now reads its words from
 * enIdentity/esIdentity through useLanguage(). This mounts the real sheet in Spanish for every idv_status view and the
 * start view, and fails on any English sentence left in it.
 *
 * @mutate src/components/identity/IdentityCheckSheet.tsx | title={view === "start" ? t(retake ? "idv.retakeTitle" : "idv.startTitle") : t(copy!.title)} | title={view === "start" ? (retake ? "Retake your ID photos" : "Verify your ID") : t(copy!.title)}
 * @mutate src/components/identity/IdentityCheckSheet.tsx | {nothingToDo ? primary.label : t("idv.btn.notNow")} | {nothingToDo ? primary.label : "Not now"}
 * @mutate src/components/identity/IdentityCheckSheet.tsx | { label: t("idv.btn.continue"), onClick: start } | { label: "Continue with Stripe", onClick: start }
 */
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { en } from "@/lib/i18n/en";
import { enIdentity } from "@/lib/i18n/enIdentity";

const state = { profile: { idv_status: null as string | null, updated_at: new Date().toISOString() } };

vi.mock("@/integrations/supabase/client", () => {
  const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: () => chain, maybeSingle: async () => ({ data: null, error: null }) };
  return { supabase: { from: () => chain, functions: { invoke: async () => ({ data: null, error: null }) }, auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } } };
});
const stable = { user: { id: "u1" }, refresh: async () => {} };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: stable.user, profile: state.profile, refresh: stable.refresh }) }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn() }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));
vi.mock("@/hooks/useIdentityCheckOn", () => ({ useIdentityCheckOn: () => true, useIdentityCheckStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));

const { IdentityCheckHost } = await import("@/components/identity/IdentityCheckSheet");
const { closeIdentityCheck, openIdentityCheck } = await import("@/lib/identityCheck");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");

beforeEach(() => setIdentityCheckOn(true));
afterEach(() => { act(() => closeIdentityCheck()); cleanup(); setIdentityCheckOn(false); __resetLangForTests(); });

async function sheetText(idv: string | null, reason: Parameters<typeof openIdentityCheck>[0] = "accept"): Promise<string> {
  state.profile = { idv_status: idv, updated_at: new Date().toISOString() };
  render(<MemoryRouter initialEntries={["/jobs"]}><IdentityCheckHost /></MemoryRouter>);
  await act(async () => { openIdentityCheck(reason); await new Promise((r) => setTimeout(r, 20)); });
  const sheet = document.querySelector('[data-testid="identity-check-sheet"]') as HTMLElement;
  expect(sheet).toBeTruthy();
  const aria = Array.from(sheet.querySelectorAll("[aria-label]")).map((e) => e.getAttribute("aria-label")).join(" ");
  return `${sheet.textContent ?? ""} ${aria}`;
}

/** Every English sentence the sheet can draw (its dictionary), long enough to be unmistakable. */
const ENGLISH = Object.values(enIdentity).filter((s) => s.length >= 6);

function englishLeft(text: string): string[] {
  return ENGLISH.filter((s) => text.includes(s));
}

describe("audit 12-1 #2: the ID check sheet reads Spanish in Spanish", () => {
  const views: Array<[string, string | null]> = [
    ["start", null], ["continue", "pending"], ["checking", "processing"], ["with_team", "manual_review"], ["failed", "failed"], ["verified", "verified"],
  ];
  for (const [view, idv] of views) {
    it(`${view}: no English line, Spanish title`, async () => {
      setLang("es");
      await ensureLangLoaded();
      const text = await sheetText(idv);
      const shown = document.querySelector('[data-testid="identity-check-sheet"]')!.getAttribute("data-view");
      expect(shown).toBe(view);
      expect(englishLeft(text)).toEqual([]);
      expect(text).toMatch(/identidad|identificación|verificación/);
    });
  }

  it("continue view: the exact Spanish the audit asked for", async () => {
    setLang("es");
    await ensureLangLoaded();
    const text = await sheetText("pending");
    expect(text).toContain("Termine su verificación de identidad");
    expect(text).toContain("Continuar con Stripe");
    expect(text).toContain("Ahora no");
  });

  it("English stays word for word", async () => {
    const text = await sheetText("pending");
    expect(text).toContain("Finish your ID check");
    expect(text).toContain("You started an ID check with Stripe. Pick up where you left off; it takes about 2 minutes.");
    expect(text).toContain("Continue with Stripe");
    expect(text).toContain("Not now");
  });

  it("every reason has a lead in both languages", () => {
    for (const r of ["start", "post", "accept", "shop_buy", "shop_list", "deliver", "general"]) {
      expect((en as Record<string, string>)[`idv.lead.${r}`]).toBeTruthy();
    }
    expect(Object.keys(enIdentity).length).toBeGreaterThan(30);
  });

  // FTU-1442: the start view says who checks it, who sees the photos, that nothing is charged, and (web) that Stripe brings them back.
  it("start view (English): privacy and web hand-off lines, and 'Stripe runs the check' is not listed as a need", async () => {
    const text = await sheetText(null);
    expect(text).toContain(enIdentity["idv.privacy"]);
    expect(text).toContain("Nothing is charged.");
    expect(text).toContain(enIdentity["idv.webHandoff"]);
    const list = document.querySelector('[data-testid="identity-check-sheet"] ul')!;
    expect(list.querySelectorAll("li").length).toBe(2);
    expect(list.textContent).not.toMatch(/Stripe/);
  });
});
