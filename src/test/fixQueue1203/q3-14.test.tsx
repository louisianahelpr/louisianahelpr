/**
 * Fix queue 12-03 (2026-12-03), packet Q3-14 (gift guides, 25 Days, Holiday Hub): one test per finding, named with its id.
 *
 * @mutate src/pages/sponsor/SponsorPage.tsx |             <EntrantAbout /> |
 * @mutate src/pages/sponsor/SponsorPage.tsx |           {countdown(Date.now()).phase === "over" ? <EntrantThanks /> : <EntrantHero enterUrl={enterUrl} />} |           <EntrantHero enterUrl={enterUrl} />
 * @mutate src/pages/info/giftGuides/printables/NameMaker.tsx |             <ItemSvg product={product} item={shownFirst} font={font} /> |             <ItemSvg product={product} item={first} font={font} />
 * @mutate src/pages/info/giftGuides/fun/SwipeGifts.tsx |           {startWaits && <p | {false && <p
 * @mutate src/pages/info/giftGuides/fun/SwipeGifts.tsx | {!santa && <span data-swipe-saved-where="">{W.swipeSavedWhere}</span>} |
 * @mutate src/pages/info/holidays/HolidayHub.tsx |     ...(undatedLights.length ? [{ key: "undated-lights", day: null, items: undatedLights }] : []), |
 * @mutate src/content/giftGuides.ts | "/holidays": { lead: "Louisiana", title: "Christmas lights & holiday events", tint: "green" }, | "/holidays": { lead: "lights & events", title: "Louisiana Holiday Hub", tint: "green" },
 * @mutate src/pages/info/holidays/HolidayHub.tsx | data-holiday-region-row="" | data-holiday-region-gone=""
 * @mutate src/content/printables.ts | { label: "Download free PDF (21 pages)", href: "/printables/coloring-book/christmas-coloring-book-girls.pdf" | { label: "Download", href: "/printables/coloring-book/christmas-coloring-book-girls.pdf"
 */
import { freezeSponsorSeason } from "@/test/helpers/sponsorSeason";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import { sponsorPage as C } from "@/content/sponsorPage";
import type { SponsorBackend } from "@/lib/sponsor/api";
import { PRINTABLES, type OverlayProduct } from "@/content/printables";
import { PRINTABLES_WORDS } from "@/content/printablesMaker";

vi.mock("@/lib/sponsor/api", async (orig) => {
  const real = await orig<typeof import("@/lib/sponsor/api")>();
  const backend: SponsorBackend = {
    publicState: async () => ({
      on: true, greetingBrand: null, dayCounts: {}, maxPerDay: null, wall: [], testimonials: [], stats: {}, hasFounderPhoto: false,
    }),
    logVisit: async () => undefined,
    submit: async () => { throw new Error("no submit in this test"); },
    logoUrl: () => "",
    founderPhotoUrl: () => "",
    entryUrl: async () => null,
  };
  return { ...real, sponsorBackend: async () => backend };
});
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));

import SponsorPage from "@/pages/sponsor/SponsorPage";
import NameMaker from "@/pages/info/giftGuides/printables/NameMaker";
import SwipeGifts from "@/pages/info/giftGuides/fun/SwipeGifts";
import HolidayHub from "@/pages/info/holidays/HolidayHub";
import HolidayHire from "@/pages/info/holidays/HolidayHire";
import Printables from "@/pages/info/giftGuides/printables/Printables";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Same patterns as src/test/twentyFiveDaysRulesOnFacebook.test.tsx (owner 11-21 and 12-01: no rules, no entry method). */
const OLD_RULES =
  /covers all 25|one entry covers|enter once|win (only )?once|only win once|once you win|one win per person|claim (the|your) prize within|within 48 hours of notification|official giveaway rules/i;
const RULES_TALK = /official rules|\brules\b|at random|drawn at random|\bdrawing\b|in no way sponsored|endorsed or administered|release (facebook|meta)/i;

function at25days() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/25days"]}>
        <Routes><Route path="/25days" element={<SponsorPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
});

freezeSponsorSeason();

describe("Q3-14: /25days says what Louisiana Helpr is", () => {
  it("FTU-1085 FTU-1467 FTU-1685: the entrant page links into the app (/signup, /browse, /declutter, /gift-guides) and the hero logo goes home", async () => {
    vi.setSystemTime(new Date("2026-12-07T18:00:00Z"));
    const { container } = at25days();
    await waitFor(() => expect(screen.getByText(C.entrant.headlineLead)).toBeTruthy());
    const about = container.querySelector<HTMLElement>('[data-testid="entrant-about"]');
    expect(about).not.toBeNull();
    expect(about!.textContent).toContain("New to Louisiana Helpr?");
    expect(about!.textContent).toContain("Hire help, find work, or buy and sell. One account, real neighbors.");
    const hrefs = [...about!.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    for (const h of ["/signup", "/browse", "/declutter", "/gift-guides"]) expect(hrefs, h).toContain(h);
    expect(container.querySelector("[data-entrant-join]")?.getAttribute("href")).toBe("/signup");
    expect(container.querySelector("[data-lh25-logo-home]")?.getAttribute("href")).toBe("/");
    const words = [C.entrant.about.title, C.entrant.about.body, C.entrant.about.join, C.entrant.about.lookAround, C.entrant.about.cardLink,
      ...C.entrant.about.cards.flatMap((c) => [c.title, c.body])];
    for (const w of words) {
      expect(w).not.toMatch(RULES_TALK);
      expect(w).not.toMatch(OLD_RULES);
      expect(w).not.toMatch(/—|\bentr(y|ies)\b|\bfree\b/i);
    }
  });

  it("FTU-1092: after Dec 25 at 7 PM the hero thanks people and points to the winners, with no entry button", async () => {
    vi.setSystemTime(new Date("2026-12-27T18:00:00Z"));
    const { container } = at25days();
    await waitFor(() => expect(container.querySelector('[data-testid="entrant-thanks"]')).not.toBeNull());
    expect(container.textContent).toContain(C.entrant.over.title);
    expect(container.querySelector('[data-testid="giveaway-winners"]')?.getAttribute("href")).toBe(C.links.facebookPage);
    expect(container.querySelector('[data-testid="giveaway-enter"]')).toBeNull();
    expect(screen.queryByText(C.entrant.headlineLead)).toBeNull();
    // The way into the app stays.
    expect(container.querySelector('[data-testid="entrant-about"]')).not.toBeNull();
  });
});

describe("Q3-14: printable gift tags", () => {
  const tags = PRINTABLES.find((p): p is OverlayProduct => p.kind === "overlay" && p.id === "gift-tags")!;

  it("V-535: the boxes read as hints, a helper says blank is fine, and a blank preview shows a sample name (not the printout)", async () => {
    vi.setSystemTime(new Date("2026-12-07T18:00:00Z"));
    render(<NameMaker product={tags} />);
    const to = screen.getByLabelText("To") as HTMLInputElement;
    expect(to.placeholder).toBe("Type a name (e.g. Mia)");
    expect((screen.getByLabelText("From") as HTMLInputElement).placeholder).toBe("Type a name (e.g. Aunt Lexi)");
    expect(document.querySelector("[data-printable-blank-hint]")?.textContent).toBe(PRINTABLES_WORDS.blankHint);
    // The helper sits under the boxes, not as another cell inside the .pr-fields grid.
    const hint = document.querySelector("[data-printable-blank-hint]")!;
    expect(hint.closest(".pr-fields")).toBeNull();
    expect(hint.previousElementSibling?.classList.contains("pr-fields")).toBe(true);
    const preview = document.querySelector("[data-printable-preview]")!;
    expect(preview.textContent).toContain(PRINTABLES_WORDS.sampleName);
    expect(document.querySelector("[data-printable-sample-note]")).not.toBeNull();
    // The printout itself stays blank.
    const root = document.querySelector("[data-printable-print-root]")!;
    expect(root.textContent).not.toContain(PRINTABLES_WORDS.sampleName);
    fireEvent.change(to, { target: { value: "Remy" } });
    await waitFor(() => expect(document.querySelector("[data-printable-preview]")!.textContent).toContain("Remy"));
    expect(document.querySelector("[data-printable-preview]")!.textContent).not.toContain(PRINTABLES_WORDS.sampleName);
    expect(document.querySelector("[data-printable-sample-note]")).toBeNull();
  });
});

describe("Q3-14: printable coloring books", () => {
  it("V-542: each book's link says it is a free PDF and how many pages, and the count is the PDF's own", () => {
    vi.setSystemTime(new Date("2026-12-07T18:00:00Z"));
    const { container } = render(<MemoryRouter initialEntries={["/gift-guides/printables/coloring-books"]}><Printables /></MemoryRouter>);
    const links = [...container.querySelectorAll('[data-printable-card="coloring-book"] [data-printable-download]')];
    expect(links.length).toBe(2);
    for (const a of links) expect(a.textContent).toBe("Download free PDF (21 pages)\u00a0›");
    expect(links.map((a) => a.getAttribute("aria-label"))).toEqual([
      "Download free PDF (21 pages), girls coloring book",
      "Download free PDF (21 pages), boys coloring book",
    ]);
    for (const f of ["girls", "boys"]) {
      const pdf = readFileSync(join("public/printables/coloring-book", `christmas-coloring-book-${f}.pdf`), "latin1");
      expect(Math.max(...[...pdf.matchAll(/\/Count (\d+)/g)].map((m) => Number(m[1]))), f).toBe(21);
    }
  });
});

describe("Q3-14: swipe to find gifts", () => {
  it("V-523: a Start swiping that can't go yet says what to pick, and the line goes once it can", async () => {
    vi.setSystemTime(new Date("2026-12-07T18:00:00Z"));
    const { container } = render(<MemoryRouter><SwipeGifts /></MemoryRouter>);
    const start = () => container.querySelector<HTMLButtonElement>("[data-swipe-start]")!;
    const hint = () => container.querySelector("[data-swipe-start-hint]")?.textContent ?? null;
    expect(start().disabled).toBe(true);
    expect(hint()).toBe("Pick who it's for to start.");
    fireEvent.click(container.querySelector('[data-swipe-who="her"]')!);
    expect(hint()).toBe("Pick a budget to start.");
    await waitFor(() => expect(container.querySelector('[data-swipe-budget="under-25"]')).not.toBeNull(), { timeout: 5000 });
    fireEvent.click(container.querySelector('[data-swipe-budget="under-25"]')!);
    expect(hint()).toBeNull();
    expect(start().disabled).toBe(false);
  });

  it("V-524: the page says where saved gifts go and that no sign-up is needed", () => {
    vi.setSystemTime(new Date("2026-12-07T18:00:00Z"));
    const { container } = render(<MemoryRouter><SwipeGifts /></MemoryRouter>);
    expect(container.querySelector("[data-swipe-saved-where]")?.textContent).toBe("Saved gifts go to your gift planner. No sign-up needed.");
  });
});

describe("Q3-14: Holiday Hub and holiday help", () => {
  it("V-554: light displays with no set schedule and events with no date posted sit in their own bands, each counted", () => {
    vi.setSystemTime(new Date("2026-11-20T18:00:00Z"));
    const { container } = render(<MemoryRouter initialEntries={["/holidays"]}><HolidayHub /></MemoryRouter>);
    const lights = container.querySelector<HTMLElement>('section[data-holiday-undated-section="lights"]');
    const events = container.querySelector<HTMLElement>('section[data-holiday-undated-section="events"]');
    expect(lights?.querySelector("[data-holiday-section-toggle]")?.textContent).toMatch(/^Light displays with no set schedule \(\d+\)$/);
    expect(events?.querySelector("[data-holiday-section-toggle]")?.textContent).toMatch(/^Parades and events, date not posted yet \(\d+\)$/);
    expect(container.textContent).not.toContain("Dates not announced yet");
    expect(events!.textContent).not.toContain("lit most evenings");
  });

  it("V-551: the Hub's h1 says lights and events, and the Hub's name stays as the banner's lead", () => {
    vi.setSystemTime(new Date("2026-11-20T18:00:00Z"));
    const { container } = render(<MemoryRouter initialEntries={["/holidays"]}><HolidayHub /></MemoryRouter>);
    const h1 = container.querySelector("[data-gift-words] h1#gift-guide-title");
    expect(h1?.querySelector(".gg-banner-fit")?.textContent).toBe("Christmas lights & holiday events");
    expect(container.querySelector("[data-gift-words] .gg-lead")?.textContent).toBe("Louisiana");
  });

  it("V-553: a visible region row (All regions first) sits on the page, outside the Filter panel, and a chip narrows the list", () => {
    vi.setSystemTime(new Date("2026-11-20T18:00:00Z"));
    const { container } = render(<MemoryRouter initialEntries={["/holidays"]}><HolidayHub /></MemoryRouter>);
    const row = container.querySelector<HTMLElement>("[data-holiday-region-row]");
    expect(row).not.toBeNull();
    const chips = [...row!.querySelectorAll<HTMLElement>("[data-holiday-region-chip]")];
    expect(chips[0].textContent).toBe("All regions");
    expect(chips.length).toBeGreaterThan(5);
    const before = container.querySelector("[data-holiday-count]")!.textContent;
    fireEvent.click(chips[1]);
    expect(chips[1].getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("[data-holiday-count]")!.textContent).not.toBe(before);
  });

  it("V-160: How it works comes before the job cards, right under Find work / Post a job", () => {
    vi.setSystemTime(new Date("2026-11-20T18:00:00Z"));
    const { container } = render(<MemoryRouter initialEntries={["/holidays/hire-a-helpr"]}><HolidayHire /></MemoryRouter>);
    const ctas = container.querySelector("[data-holiday-ctas]")!.closest("section")!;
    const how = container.querySelector("#holiday-how")!.closest("section")!;
    const help = container.querySelector("#holiday-help")!.closest("section")!;
    expect(ctas.nextElementSibling).toBe(how);
    expect(how.nextElementSibling).toBe(help);
  });
});
