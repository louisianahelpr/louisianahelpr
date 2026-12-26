/**
 * Whole-app walk 12-1, static/SEO pages in Spanish (owner rule: Spanish complete wherever the app is in Spanish).
 *   #44 / #51 /hire/<service>/<town>: in Español only "Más cerca de usted" was Spanish; the title, intro, both buttons,
 *       the three steps and every chip stayed English. The tab title and the server HTML stay English for crawlers.
 *
 * @mutate src/pages/info/HireTownPage.tsx |   return wordInLang("pub.town.svcIn", `${name} in ${townName}`, { service: name, town: townName }); |   return `${name} in ${townName}`;
 * @mutate src/pages/info/HireTownPage.tsx |               {wordInLang("pub.town.seeHelprs", `See Helprs in ${town.name}`, { town: town.name })} |               See Helprs in {town.name}
 * @mutate src/pages/info/HireTownPage.tsx | {wordInLang(`landing.how.${HIRE_STEP_KEYS[i]}Title`, s.title)} | {s.title}
 *   #58 /holidays/hire-a-helpr: in Español only the site header was Spanish.
 * @mutate src/pages/info/holidays/HolidayHire.tsx | const helpTitle = (h: { key: string; title: string }) => wl(`pub.hol.${h.key}Title`, h.title); | const helpTitle = (h: { title: string }, _i: number) => h.title;
 * @mutate src/pages/info/holidays/HolidayHire.tsx | {wl("pub.hol.postThis", "Post this job")} | Post this job
 *   #59 "Skip to content" skipped nothing on the public frame: #main-content holds the header, so the next Tab was
 *       "Helpr home" again. The skip link now moves focus to the page body under the header.
 * @mutate src/components/marketing/PublicLayout.tsx |       e.preventDefault();\n      content.focus(); |       return;
 * @mutate src/components/marketing/PublicLayout.tsx | <div ref={contentRef} tabIndex={-1} | <div ref={contentRef}
 *   #173 the /support send-failure toast read "We couldn't send that — please try again." (an em dash).
 * @mutate src/components/support/SupportForm.tsx |             : wl("fd.sup.err.send", "Couldn’t send that. Try again.")), |             : wl("fd.sup.err.send", "We couldn't send that — please try again.")),
 *   #165 /about, /privacy-policy, /terms-of-service, /faq, /deals, /holiday-deals answered 404; each is a permanent
 *       redirect now (#164's /helpdesk stays an App route: a doorway redirect may not shadow one).
 * @mutate vercel.json |       "source": "/privacy-policy", |       "source": "/privacy-policy-old",
 * @mutate src/pages/info/HireTownPage.tsx |   // Walk 12-1 #44: re-render when the Spanish dictionary arrives or the footer switch flips the language.\n  useLanguage(); |
 */
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { es } from "@/lib/i18n/es";
import { enPublic } from "@/lib/i18n/enPublic";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({ underAge: false, explain: () => {}, gate: () => () => {}, gatedProps: () => ({}) }),
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null, isLoading: false }) }));
vi.mock("@/pages/info/holidays/holidayParts", () => ({ HUB_COLUMN: "", HUB_HEADER_COLUMN: "", useHolidayPageView: () => {} }));
// V-154 (fix queue Q3-17 review): the town page's lazy Helprs block reads find_helprs; this spec checks the page's
// own words, so the block draws nothing here and never reaches the network.
vi.mock("@/pages/info/hireTown/TownHelprs", () => ({ default: () => null }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ title, children }: { title: string; children: React.ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));

import HireTownPage from "@/pages/info/HireTownPage";
import PublicLayout from "@/components/marketing/PublicLayout";
import { SkipToContent } from "@/components/SkipToContent";
import { fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { blankComments } from "./helpers/blankNonCode";
import { TOWN_PAGE_SERVICES } from "@/lib/townPages.mjs";
import HolidayHire from "@/pages/info/holidays/HolidayHire";
import { HOLIDAY_HELP, HOLIDAY_WORDS } from "@/content/holidayHub/holidayHub.mjs";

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

  it("#58 the holiday jobs' English keys match HOLIDAY_HELP in order, and each has Spanish", () => {
    const en = enPublic as Record<string, string>;
    const esd = es as Record<string, string>;
    expect(HOLIDAY_HELP.length).toBeGreaterThan(5);
    expect(en["pub.hol.title"]).toBe(HOLIDAY_WORDS.hireTitle);
    HOLIDAY_HELP.forEach((h, i) => {
      expect(en[`pub.hol.help${i}Title`]).toBe(h.title);
      expect(en[`pub.hol.help${i}Body`]).toBe(h.body);
      expect(esd[`pub.hol.help${i}Title`]).not.toBe(h.title);
      expect(esd[`pub.hol.help${i}Body`]).toBeTruthy();
    });
    expect(en[`pub.hol.help${HOLIDAY_HELP.length}Title`]).toBeUndefined();
  });

  it("#58 /holidays/hire-a-helpr in Español: title, intro, buttons, every job card and How it works are Spanish", async () => {
    // The before-Christmas cards; the after-Christmas ones are in afterChristmas1226.test.tsx.
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
    render(<MemoryRouter><HolidayHire /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 1, name: HOLIDAY_WORDS.hireTitle })).toBeTruthy();
    await act(async () => {
      setLang("es");
      await ensureLangLoaded();
    });
    expect(screen.getByRole("heading", { level: 1, name: es["pub.hol.title"] })).toBeTruthy();
    expect(screen.getByRole("link", { name: es["pub.hol.findWork"] })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: es["pub.hol.help0Title"] })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: new RegExp(`^${es["pub.hol.postThis"]}:`) }).length).toBe(HOLIDAY_HELP.length);
    const main = document.querySelector("main")?.textContent ?? "";
    for (const english of ["The holidays are busy", "Find work", "What a Helpr can do", "Post this job", "Hang Christmas lights", "How it works", "Post what you need", "Christmas lights and holiday events"]) {
      expect(main, english).not.toContain(english);
    }
  });

  it("#59 on the public frame the skip link lands past the header, so the next Tab is the page's first control", () => {
    render(
      <MemoryRouter initialEntries={["/holidays"]}>
        <SkipToContent />
        <main id="main-content"><PublicLayout><button type="button">First in the page</button></PublicLayout></main>
      </MemoryRouter>,
    );
    const skip = document.querySelector<HTMLAnchorElement>("[data-skip-link]")!;
    expect(fireEvent.click(skip)).toBe(false); // the default jump to #main-content is replaced
    const content = document.querySelector<HTMLElement>("[data-public-content]")!;
    expect(document.activeElement).toBe(content);
    expect(content.tabIndex).toBe(-1);
    expect(content.contains(screen.getByRole("button", { name: "First in the page" }))).toBe(true);
    // The header (with "Louisiana Helpr home", the logo lockup's name since 12-15) sits before the content, outside it.
    const home = document.querySelector('a[aria-label="Louisiana Helpr home"]');
    expect(home).toBeTruthy();
    expect(content.contains(home)).toBe(false);
  });

  it("#173 the support send-failure toast has no em dash, and its English matches the dictionary", () => {
    for (const f of ["src/components/support/SupportForm.tsx"]) {
      const src = blankComments(readFileSync(f, "utf8"));
      expect(src, f).toContain(enFrontDoor["fd.sup.err.send"]);
      expect(src, f).not.toMatch(/send that —/);
    }
  });

  it("#165 the common URLs are permanent redirects to the real pages", () => {
    const v = JSON.parse(readFileSync("vercel.json", "utf8")) as { redirects: { source: string; destination: string; permanent?: boolean; has?: unknown }[] };
    const want: Record<string, string> = {
      "/privacy-policy": "/privacy", "/terms-of-service": "/terms", "/faq": "/help", "/about": "/#about", "/about-us": "/#about",
      "/deals": "/gift-guides/cyber-monday", "/holiday-deals": "/gift-guides/cyber-monday",
      "/gift-guides/holiday-deals": "/gift-guides/cyber-monday",
    };
    expect(Object.keys(want).length).toBeGreaterThan(5);
    for (const [src, dst] of Object.entries(want)) {
      const r = v.redirects.find((x) => x.source === src && !x.has);
      expect(r, src).toBeTruthy();
      expect(r!.destination, src).toBe(dst);
      expect(r!.permanent, src).toBe(true);
    }
  });
});
