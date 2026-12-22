/**
 * Whole-app walk 12-1 #160: in Español the /support "Estas respuestas pueden ayudarle" box listed English questions:
 * Support matched the subject against the English Help sections only. A Spanish reader now gets the Spanish questions,
 * and each link still opens the Help center's English-slug anchor.
 *
 * @mutate src/pages/info/support/useSpanishHelpSections.ts | suggestHelp(subject, esSections ?? (shippingOn | suggestHelp(subject, (shippingOn
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: null, isLoading: false }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/useOnboardingFee", async (orig) => ({ ...(await orig<typeof import("@/hooks/useOnboardingFee")>()), useOnboardingFeeCents: () => 200 }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({ PublicHeaderPage: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: async () => ({ data: null, error: null }) } } }));

import Support from "@/pages/info/Support";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { helpQuestionAnchor } from "@/lib/helpSuggestions";
import { helpTopicSlug } from "@/lib/helpTopicSlug";

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("walk 12-1 #160 /support suggestions in Spanish", () => {
  it("a Spanish subject shows Spanish questions that link to the Help center's own anchors", async () => {
    await act(async () => {
      setLang("es");
      await ensureLangLoaded();
    });
    const { container } = render(<MemoryRouter initialEntries={["/support"]}><Support /></MemoryRouter>);
    fireEvent.change(container.querySelector("#support-subject") ?? screen.getByLabelText(/Asunto/), { target: { value: "reembolso de un trabajo cancelado" } });
    const esQs = new Set(FAQ_SECTIONS_ES.flatMap((s) => s.items.map((i) => i.q)));
    const enQs = new Set(FAQ_SECTIONS.flatMap((s) => s.items.map((i) => i.q)));
    // FTU-0957: each link names its own question inside a topic the Help center renders (/help#faq-<topic>-q<n>).
    const topics = new Set(FAQ_SECTIONS.map((s) => `/help#faq-${helpTopicSlug(s.topic)}`));
    const anchors = new Set(FAQ_SECTIONS_ES.flatMap((s) => s.items.map((_, i) => `/help#${helpQuestionAnchor(s.topic, i)}`)));
    await waitFor(() => {
      const links = [...container.querySelectorAll("[data-support-suggestions] a")];
      expect(links.length).toBeGreaterThan(0);
      for (const a of links) {
        expect(esQs.has(a.textContent ?? ""), a.textContent ?? "").toBe(true);
        expect(enQs.has(a.textContent ?? "")).toBe(false);
        expect(anchors.has(a.getAttribute("href") ?? "")).toBe(true);
        expect(topics.has((a.getAttribute("href") ?? "").replace(/-q\d+$/, ""))).toBe(true);
      }
    });
  });
});
