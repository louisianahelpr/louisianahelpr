/**
 * GUARD (owner 2026-11-21, Sat ~7 PM): "All the rules will be on Facebook not our website." The entry method changed
 * the same night (each day is its own entry, explained on that day's Facebook post), so the site's old copy ("One entry
 * covers all 25 days", the /25days/rules page) was wrong as well as off-policy.
 * Owner 2026-12-01 ~4:20 PM: "remove any of the rules wherever they are posted". The rules came off Facebook too, and
 * she now chooses the winners herself (no random draw). The site keeps ONE line about Facebook, her words: "This
 * giveaway isn't sponsored or run by Facebook."
 *
 *   1. No user-facing source says how entries work or quotes the old rules: no "covers all 25", "one entry covers",
 *      "enter once", "win once", "one win per person", "claim the prize within 48 hours" anywhere in src/ (non-test),
 *      api/ or supabase/functions/. Owner 2026-11-21 (later that night, via the lead): people CAN win more than one day,
 *      so every "win once" wording is wrong as well as off-policy.
 *   2. /25days says, in one plain line, that how to enter is on our Facebook post, beside the entry button
 *      (sponsor_settings.entry_url, else the Facebook Page), and carries the one Facebook line. No "official rules", no
 *      "at random" and no Facebook release anywhere in the 25 Days copy: the /25days and /sponsor text, the /25days
 *      search body and preview, and the sponsor sign-up email (owner 12-1).
 *   3. /25days/rules serves no rules: vercel.json redirects it to /25days (no rewrite renders it), App.tsx has no route
 *      for it (a route would shadow the redirect: publicSiteFilesValid), it has no head metadata, nothing links to it,
 *      and the old page file is gone.
 *
 * @mutate src/content/sponsorPage.ts | enterOnFacebook: "How to enter is on our Facebook post.", | enterOnFacebook: "One entry covers all 25 days of drawings.",
 * @mutate src/content/sponsorPage.ts | enterOnFacebook: "How to enter is on our Facebook post.", | enterOnFacebook: "How to enter and the official rules are on our Facebook post.",
 * @mutate src/components/sponsor/Sections.tsx | data-testid="enter-on-facebook">{E.enterOnFacebook}</p> | data-testid="enter-on-facebook"></p>
 * @mutate src/components/sponsor/Sections.tsx | data-testid="not-facebook">{E.notFacebook}</p> | data-testid="not-facebook"></p>
 * @mutate src/content/sponsorPage.ts |     notFacebook: "This giveaway isn't sponsored or run by Facebook.", |     notFacebook: "This giveaway is in no way sponsored, endorsed or administered by, or associated with, Facebook. By entering, you release Facebook from all liability.",
 * @mutate src/content/sponsorPage.ts | a: "We pick each day's winners from that day's entries and announce them on our Facebook page." | a: "At random from eligible entries, and announced publicly on our Facebook page and group."
 * @mutate src/content/sponsorPage.ts | run the entries and pick the winners." | run the entries and pick a winner at random."
 * @mutate supabase/functions/_shared/email-templates/sponsor-25days.tsx | run the entries and pick the winners. | run the entries and pick a winner at random.
 * @mutate src/App.tsx |       <Route path="/25days" element= |       <Route path="/25days/rules" element={<Navigate to="/25days" replace />} />\n      <Route path="/25days" element=
 * @mutate vercel.json |       "source": "/25days/rules",\n      "destination": "/25days", |       "source": "/25days/rulesx",\n      "destination": "/25days",
 * @mutate src/lib/publicPageMeta.mjs | Louisiana neighbors. How to enter is on our Facebook post." | Louisiana neighbors. One entry covers all 25 days."
 * @mutate src/content/sponsorPage.ts |     subhead: "Every day from December 1 to 25, Louisiana businesses and brands are giving away gifts to Louisiana neighbors.", |     subhead: "Every day from December 1 to 25, Louisiana businesses and brands are giving away gifts. Each person can win once.",
 * @mutate src/lib/seoBodies.mjs | It is free to enter. How to enter is on the Louisiana Helpr Facebook post. | It is free to enter, and one entry covers all 25 days. How to enter and the official rules are on the Louisiana Helpr Facebook post.
 * @mutate src/lib/seoBodies.mjs | Facebook post. This giveaway isn't sponsored or run by Facebook.", | Facebook post.",
 * @mutate src/content/sponsorPage.ts | shipping address within 24 hours of picking the winner. Please ship | shipping address within 24 hours of the drawing. Please ship
 * @mutate supabase/functions/_shared/email-templates/sponsorDelivery.ts | We send you their name within 24 hours of picking the winner so | We send you their name within 24 hours of the drawing so
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { sponsorPage } from "@/content/sponsorPage";
import { BusinessAsk, EntrantHero, Faq, Footer, Lineup } from "@/components/sponsor/Sections";
import { NOINDEX_PAGE_META, PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { infoPageBody } from "@/lib/seoBodies.mjs";
import { blankComments } from "./helpers/blankNonCode";
import { readdirSync, trackedFiles } from "./helpers/trackedFiles";

const ROOT = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");

/** The old rules and entry method, in every wording that reached the site. */
const OLD_RULES =
  /covers all 25|one entry covers|enter once|win (only )?once|only win once|once you win|one win per person|claim (the|your) prize within|within 48 hours of notification|official giveaway rules/i;
const LINE = "How to enter is on our Facebook post.";
/** Owner 2026-12-01: the one line kept about Facebook, word for word. */
const NOT_FB = "This giveaway isn't sponsored or run by Facebook.";
/** Owner 2026-12-01: no rules anywhere, no random draw (she chooses the winners), no Facebook release. */
const RULES_TALK = /official rules|\brules\b|at random|drawn at random|\bdrawing\b|in no way sponsored|endorsed or administered|release (facebook|meta)/i;

function allStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => allStrings(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => allStrings(x, out));
  return out;
}

/** User-facing source: src/ (no tests), api/, supabase/functions/. Comments blanked. */
function userFacingSources(): Array<{ f: string; code: string }> {
  const isCode = (f: string) => /\.(tsx?|mjs|js)$/.test(f) && !/\.test\.|\/test\//.test(f) && !f.endsWith(".d.mts");
  const walk = (dir: string): string[] =>
    readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? walk(`${dir}/${d.name}`) : [`${dir}/${d.name}`]);
  const files = [...trackedFiles("src"), ...walk("api"), ...walk("supabase/functions")].filter(isCode);
  return files.map((f) => ({ f, code: blankComments(read(f)) }));
}

describe("25 Days: the rules live on Facebook, not on the website (owner 2026-11-21)", () => {
  // The words while the giveaway runs; after 7 PM on Dec 25 they change (afterChristmas1226.test.tsx).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
  });
  afterEach(() => void vi.useRealTimers());

  it("no user-facing source quotes the old rules or entry method", () => {
    const sources = userFacingSources();
    expect(sources.length).toBeGreaterThan(1000);
    const hits = sources.flatMap(({ f, code }) =>
      code.split("\n").flatMap((line, i) => (OLD_RULES.test(line) ? [`${f}:${i + 1}: ${line.trim().slice(0, 120)}`] : [])));
    expect(hits).toEqual([]);
    const strings = allStrings(sponsorPage);
    expect(strings.length).toBeGreaterThan(150);
    expect(strings.filter((s) => OLD_RULES.test(s))).toEqual([]);
  });

  it("no 25 Days copy mentions rules, a random draw or a Facebook release (owner 2026-12-01)", () => {
    const strings = allStrings(sponsorPage);
    expect(strings.length).toBeGreaterThan(150);
    expect(strings.filter((s) => RULES_TALK.test(s))).toEqual([]);
    const meta = PUBLIC_PAGE_META["/25days"];
    for (const t of [meta.description, meta.ogDescription ?? "", infoPageBody("/25days") ?? ""]) expect(t, t).not.toMatch(RULES_TALK);
    const email = blankComments(read("supabase/functions/_shared/email-templates/sponsor-25days.tsx"));
    expect(email).toContain("run the entries and pick the winners.");
    expect(email).not.toMatch(RULES_TALK);
    // The sponsor's delivery lines (form hint, FAQ, confirmation email): she picks the winner, there is no drawing.
    const delivery = blankComments(read("supabase/functions/_shared/email-templates/sponsorDelivery.ts"));
    expect(delivery.match(/within 24 hours of picking the winner/g)?.length).toBe(3);
    expect(delivery).not.toMatch(RULES_TALK);
    // The one Facebook line: on /25days, in its search body, and in the brand FAQ.
    expect(sponsorPage.entrant.notFacebook).toBe(NOT_FB);
    expect(infoPageBody("/25days")).toContain(NOT_FB.replace(/'/g, "&#39;")); // the body is HTML-escaped
    expect(sponsorPage.faq.items.find((i) => /facebook\?$/i.test(i.q))?.a).toBe(`No. ${NOT_FB}`);
  });

  it("/25days says how to enter is on our Facebook post, beside the entry button, and shows no rule", () => {
    expect(sponsorPage.entrant.enterOnFacebook).toBe(LINE);
    const { container } = render(
      <MemoryRouter initialEntries={["/25days"]}>
        <EntrantHero enterUrl="https://www.facebook.com/share/p/entry-post" />
        <Lineup />
        <BusinessAsk />
        <Footer />
      </MemoryRouter>,
    );
    expect(container.querySelector("[data-testid='enter-on-facebook']")?.textContent).toBe(LINE);
    expect(container.querySelector("[data-testid='not-facebook']")?.textContent).toBe(NOT_FB);
    expect(container.querySelector("[data-testid='giveaway-enter']")?.getAttribute("href")).toBe("https://www.facebook.com/share/p/entry-post");
    const text = container.textContent ?? "";
    expect(text.length).toBeGreaterThan(1000);
    expect(text).not.toMatch(OLD_RULES);
    expect(text).not.toMatch(/residents 18|18 and older|drawn at random|within 48 hours/i);
    expect(text).not.toMatch(RULES_TALK);
    expect(container.querySelector("a[href='/25days/rules']")).toBeNull();
    // The brand FAQ on /sponsor points at the same Facebook post, never a rules page.
    const faq = render(<MemoryRouter><Faq /></MemoryRouter>).container;
    expect(faq.textContent).toContain(LINE);
    expect(faq.textContent).toContain(NOT_FB);
    expect(faq.textContent).not.toMatch(RULES_TALK);
    expect(faq.querySelector("a[href='/25days/rules']")).toBeNull();
  });

  it("the search and link-preview text for /25days carries no rule", () => {
    const meta = PUBLIC_PAGE_META["/25days"];
    for (const t of [meta.description, meta.ogDescription ?? "", infoPageBody("/25days") ?? ""]) {
      expect(t, t).not.toMatch(OLD_RULES);
      expect(t, t).not.toMatch(/residents 18/i);
    }
    expect(infoPageBody("/25days")).not.toContain("/25days/rules");
    expect(Object.keys(NOINDEX_PAGE_META)).not.toContain("/25days/rules");
  });

  it("/25days/rules redirects to /25days, no app route serves it, and nothing links to it", () => {
    const v = JSON.parse(read("vercel.json")) as {
      redirects: Array<{ source: string; destination: string }>;
      rewrites: Array<{ source: string; destination: string }>;
    };
    expect(v.redirects.find((r) => r.source === "/25days/rules")?.destination).toBe("/25days");
    expect(v.rewrites.filter((r) => r.source === "/25days/rules")).toEqual([]);
    const app = blankComments(read("src/App.tsx"));
    expect(app).toContain('<Route path="/25days" element=');
    expect(app).not.toContain('path="/25days/rules"');
    expect(fs.existsSync(path.join(ROOT, "src/pages/sponsor/SponsorRulesPage.tsx"))).toBe(false);
    const links = userFacingSources()
      .filter(({ code }) => code.includes("/25days/rules"))
      .map(({ f }) => f);
    expect(links).toEqual([]);
  });
});
