/**
 * Audit 12-27 PUB-11: on January 2 the guides still offered "faster holiday delivery", "holiday jobs" and "Holiday Deals"
 * under a "Christmas gift ideas 2026" title, after January 6 the menus still linked the lights page that only says
 * goodbye, and from January 16 the name draw said its links had already stopped. Everything seasonal reads
 * src/lib/guideSeason.mjs. Owner 2026-12-29 ("Christmas is over"): both days moved up to December 28.
 * These tests set the clock: December 28, December 29, January 2 and January 20.
 *
 * @mutate src/lib/guideSeason.mjs | louisianaDay(now) > GUIDE_SEASON_LAST_DAY; | false;
 * @mutate src/lib/guideSeason.mjs | louisianaDay(now) > HUB_LINK_LAST_DAY; | false;
 * @mutate src/pages/info/giftGuides/fun/SecretSanta.tsx | {W.santaKeepUntil(drawnOn(santaExpiry(new Date(), day \|\| undefined).toISOString()))} | {W.santaKeepUntil("Jan 15")}
 * @mutate api/share.ts | guidesOver: guideSeasonOver() }) }; | guidesOver: false }) };
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resolve } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ensureOgShellSnapshot } from "../helpers/ogShellSnapshot";
import { buildSeoData } from "@/prerender/seoData";
import type { CatalogPick } from "@/content/giftGuideCatalog";
import { giftGuides as G } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { dealNamesEs } from "@/content/giftGuidesEsDeals";
import { HOLIDAY_HUB_LAST_DAY } from "@/content/holidayHub/holidayHub.mjs";
import { GUIDE_SEASON_LAST_DAY, HUB_LINK_LAST_DAY, dealsPageName } from "@/lib/guideSeason.mjs";
import { PrimeTrialLink } from "@/components/giftGuides/PrimeTrialLink";
import { GiftGuideHelpr } from "@/pages/info/giftGuides/GiftGuideHelpr";
import { GiftGuidesMenu } from "@/pages/info/giftGuides/GiftGuidesSidebar";
import { LAST_GREETING_DAY } from "@/pages/info/giftGuides/GiftGuideLanding";
import SecretSanta from "@/pages/info/giftGuides/fun/SecretSanta";
import Footer from "@/components/Footer";

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({ PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));

const day = (ymd: string) => vi.setSystemTime(new Date(`${ymd}T18:00:00Z`));
const text = (ui: React.ReactElement) => {
  const out = render(<MemoryRouter>{ui}</MemoryRouter>).container.textContent ?? "";
  cleanup();
  return out;
};
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const amazon = { name: "Mug", href: "https://www.amazon.com/dp/X", store: "amazon", line: "" } as CatalogPick;
const guides = () => [G.headerTitle, G.title, G.sidebarLabel, text(<PrimeTrialLink picks={[amazon]} />), text(<GiftGuideHelpr />), text(<GiftGuidesMenu active={null} />)].join("\n");

describe("PUB-11: the guides follow the date", () => {
  it("one last day for the greeting and the names; one for the Hub and its links", () => {
    expect(LAST_GREETING_DAY).toBe(GUIDE_SEASON_LAST_DAY);
    // The links may go before the page's own list does, never after it (they would open a goodbye).
    expect(HUB_LINK_LAST_DAY <= HOLIDAY_HUB_LAST_DAY).toBe(true);
  });

  it("December 28 is still the holidays; December 29 says no holiday word", () => {
    day("2026-12-28");
    expect(guides()).toMatch(/Holiday gift guides[\s\S]*faster holiday delivery[\s\S]*See holiday jobs[\s\S]*Holiday Deals/);
    day("2026-12-29");
    const after = guides();
    expect(after).toContain("Try Prime free for faster delivery");
    expect(after).toContain("No time to wrap?");
    expect(after).not.toMatch(/holiday|christmas|santa|printable/i);
    expect([giftGuidesEs.headerTitle, giftGuidesEs.sideDeals?.[0].label, dealNamesEs.name?.(dealsPageName("Holiday Deals"))]).toEqual(["Guías de regalos", "Ofertas", "Ofertas"]);
  });

  it("the lights links go after December 28, in the guides' menu and the footer", () => {
    for (const [ymd, on] of [["2026-12-28", true], ["2026-12-29", false]] as const) {
      day(ymd);
      for (const ui of [<GiftGuidesMenu key="m" active={null} />, <Footer key="f" />]) {
        const { container } = render(<MemoryRouter>{ui}</MemoryRouter>);
        expect(container.querySelector('a[href="/holidays"]') !== null, ymd).toBe(on);
        cleanup();
      }
    }
  });

  it("the name draw says the day its links really stop", () => {
    const note = (ymd: string) => {
      day(ymd);
      const said = render(<MemoryRouter><SecretSanta /></MemoryRouter>).container.querySelector("[data-santa-keep-note]")?.textContent;
      cleanup();
      return said;
    };
    expect(note("2026-12-28")).toBe("Links stop working on Jan 16. We don't save emails or phone numbers.");
    // 90 days, the server's cap (secret_santa_create), once the next January 16 is a year away.
    expect(note("2027-01-20")).toBe("Links stop working on Apr 20. We don't save emails or phone numbers.");
  });
});

describe("PUB-11: what Google and link previews read", () => {
  let handler: { fetch: (req: Request) => Promise<Response> };
  beforeAll(async () => {
    ensureOgShellSnapshot(resolve(__dirname, "../../.."));
    const data = await buildSeoData();
    vi.doMock(resolve(__dirname, "../../../scripts/generated/seo-data.js"), () => ({ SEO_DATA: data }));
    vi.stubGlobal("fetch", async () => new Response("[]", { status: 200 }));
    handler = (await import(/* @vite-ignore */ ["..", "..", "..", "api", "share"].join("/"))).default;
  }, 120_000);
  const served = async (id: string) => {
    const html = await (await handler.fetch(new Request(`https://www.louisianahelpr.com/api/share?_og=page&_id=${id}`))).text();
    return { title: /<title>([^<]*)/.exec(html)?.[1], h1: /<main id="seo-page"[\s\S]*?<h1>([^<]*)/.exec(html)?.[1], canonical: /rel="canonical" href="([^"]*)"/.exec(html)?.[1] };
  };

  it("the landing and the deals page keep their address and drop the holiday words after December 28", async () => {
    day("2026-12-28");
    expect((await served("gift-guides")).title).toContain("Christmas gift ideas 2026");
    expect((await served("gift-guides/cyber-monday")).h1).toBe("Holiday Deals");
    day("2027-01-02");
    expect(await served("gift-guides")).toEqual({ title: "Gift ideas for her, him &amp; kids | Louisiana Helpr", h1: "Gift guides", canonical: "https://www.louisianahelpr.com/gift-guides" });
    expect(await served("gift-guides/cyber-monday")).toEqual({ title: "Deals and discount codes | Louisiana Helpr", h1: "Deals", canonical: "https://www.louisianahelpr.com/gift-guides/cyber-monday" });
  });
});
