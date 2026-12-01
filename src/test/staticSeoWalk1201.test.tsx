/**
 * Whole-app walk 12-1, static/SEO pages in Spanish (owner rule: Spanish complete wherever the app is in Spanish).
 *   #44 / #51 /hire/<service>/<town>: in Español only "Más cerca de usted" was Spanish; the title, intro, both buttons,
 *       the three steps and every chip stayed English. The tab title and the server HTML stay English for crawlers.
 *
 * @mutate src/pages/info/HireTownPage.tsx |   return wordInLang("pub.town.svcIn", `${name} in ${townName}`, { service: name, town: townName }); |   return `${name} in ${townName}`;
 * @mutate src/pages/info/HireTownPage.tsx |               {wordInLang("pub.town.seeHelprs", `See Helprs in ${town.name}`, { town: town.name })} |               See Helprs in {town.name}
 * @mutate src/pages/info/HireTownPage.tsx | {wordInLang(`landing.how.${HIRE_STEP_KEYS[i]}Title`, s.title)} | {s.title}
 * @mutate src/pages/info/HireTownPage.tsx |   // Walk 12-1 #44: re-render when the Spanish dictionary arrives or the footer switch flips the language.\n  useLanguage(); |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { es } from "@/lib/i18n/es";
import { enPublic } from "@/lib/i18n/enPublic";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({ underAge: false, explain: () => {}, gate: () => () => {}, gatedProps: () => ({}) }),
}));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ title, children }: { title: string; children: React.ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));

import HireTownPage from "@/pages/info/HireTownPage";
import { TOWN_PAGE_SERVICES } from "@/lib/townPages.mjs";

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

const renderTown = (path: string) =>
  render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/hire/:service/:town" element={<HireTownPage />} /></Routes></MemoryRouter>);

describe("walk 12-1 static pages in Spanish", () => {
  it("#44 every town-page service has its English name (the table's) and its own Spanish name and phrase", () => {
    expect(TOWN_PAGE_SERVICES.length).toBeGreaterThan(5);
    const en = enPublic as Record<string, string>;
    const esd = es as Record<string, string>;
    for (const s of TOWN_PAGE_SERVICES) {
      expect(en[`pub.town.svc.${s.category}`], s.category).toBe(s.pageLabel ?? s.label);
      expect(en[`pub.town.phrase.${s.category}`], s.category).toBe(s.phrase);
      expect(esd[`pub.town.svc.${s.category}`], s.category).toBeTruthy();
      expect(esd[`pub.town.phrase.${s.category}`], s.category).toBeTruthy();
    }
  });

  it("#44 English readers keep the English page word for word", () => {
    renderTown("/hire/moving/lafayette");
    expect(screen.getByRole("heading", { level: 1, name: "Moving help in Lafayette" })).toBeTruthy();
    expect(screen.getByText(/Need moving help in Lafayette\?/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "See Helprs in Lafayette" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Handyman in Lafayette" })).toBeTruthy();
  });

  it("#44 /hire/moving/lafayette in Español: title, intro, buttons, steps and chips are Spanish, and follow a late dictionary", async () => {
    renderTown("/hire/moving/lafayette");
    await act(async () => {
      setLang("es");
      await ensureLangLoaded();
    });
    expect(screen.getByRole("heading", { level: 1, name: "Ayuda con mudanzas en Lafayette" })).toBeTruthy();
    expect(screen.getByText(/¿Necesita ayuda con una mudanza en Lafayette\?/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ver Helprs en Lafayette" })).toBeTruthy();
    expect(screen.getByRole("link", { name: es["pub.postJob"] })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Cómo funciona" })).toBeTruthy();
    expect(screen.getByText(es["landing.how.hire1Title"])).toBeTruthy();
    expect(screen.getByText(es["landing.how.hire3Desc"])).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ayuda con mudanzas en New Iberia" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Arreglos en Lafayette" })).toBeTruthy();
    const main = document.querySelector("main")?.textContent ?? "";
    for (const english of ["Moving help in", "See Helprs", "Post a job", "How it works", "Post what you need", "Handyman in"]) {
      expect(main, english).not.toContain(english);
    }
  });
});
