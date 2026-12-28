/**
 * Audit 12-27 PUB-05: everyday words typed into Help search found nothing ("receipt", "1099", "crew"), even where the
 * page had the answer. Each now finds one, the Common problems cards are searched too, in English and Spanish.
 *
 * @mutate src/pages/info/HelpCenter.tsx |             {searching && problems.length > 0 && <CommonProblems |             {false && <CommonProblems
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |         q: "Will I get a tax form, like a 1099?", |         q: "Will I get a form?",
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/useOnboardingFee", async (orig) => ({ ...(await orig<typeof import("@/hooks/useOnboardingFee")>()), useOnboardingFeeCents: () => 200 }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({ PublicHeaderPage: ({ children, titleActions }: { children: ReactNode; titleActions?: ReactNode }) => <main>{titleActions}{children}</main> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));
import HelpCenter, { filterFaqSections } from "@/pages/info/HelpCenter";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";

afterEach(cleanup);
const count = (sections: Parameters<typeof filterFaqSections>[0], q: string) => filterFaqSections(sections, q).reduce((n, s) => n + s.items.length, 0);

describe("PUB-05: Help search finds everyday words", () => {
  it.each(["receipt", "receipts", "1099", "tax form", "crew", "repeat", "notifications", "text messages", "background check", "android"])("%s finds an answer", (q) => {
    expect(count(FAQ_SECTIONS, q)).toBeGreaterThan(0);
  });

  it.each(["recibo", "1099", "equipo", "repetir", "notificaciones", "mensajes de texto", "antecedentes", "android"])("%s finds an answer in Spanish", (q) => {
    expect(count(FAQ_SECTIONS_ES, q)).toBeGreaterThan(0);
  });

  it("the tax form row says so in its question, which is all a closed row shows", () => {
    expect(filterFaqSections(FAQ_SECTIONS, "1099").flatMap((s) => s.items.map((i) => i.q))).toContain("Will I get a tax form, like a 1099?");
  });

  it("a search also shows the Common problems cards that match, and only those", () => {
    const { container, getByRole } = render(<MemoryRouter initialEntries={["/help"]}><HelpCenter /></MemoryRouter>);
    const all = container.querySelectorAll("[data-help-problem]").length;
    expect(all).toBeGreaterThan(4);
    fireEvent.click(getByRole("button", { name: "Search help" }));
    const type = (value: string) => fireEvent.change(container.querySelector('input[type="search"]') as HTMLInputElement, { target: { value } });
    type("receipt");
    const ids = [...container.querySelectorAll("[data-help-problem]")].map((c) => c.getAttribute("data-help-problem"));
    expect(ids).toContain("charged-too-much");
    expect(ids.length).toBeLessThan(all);
    type("zzqxnotaword");
    expect(container.querySelectorAll("[data-help-problem]").length).toBe(0);
    expect(container.querySelector("[data-help-no-match]")).not.toBeNull();
  });
});
