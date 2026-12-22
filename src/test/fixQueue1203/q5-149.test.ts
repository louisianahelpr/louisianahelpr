/**
 * Fix queue 1203, packet Q5-149 (quick wins: Low first-time and visual findings). One test per finding, named with
 * its id; the copy-only findings share one test.
 *
 * @mutate src/lib/doneFloor.ts |   return `You can mark ${part ? "your part" : "it"} done 30 minutes after you arrived (${minutesLeft} min left).`; |   return `Available in ${minutesLeft} min — 30 minutes after you arrived, to ensure quality.`;
 * @mutate src/lib/guideQa.mjs |     live.length ? plural(live.length, "big store sale", "big store sales") : "", |     live.length ? plural(live.length, "top deal", "top deals") : "",
 * @mutate src/lib/guideQa.mjs |   return `Prices were checked ${checkedDays(days[0], days[days.length - 1], "en-US")}, rounded | return `Prices are as of ${days[0]}, rounded
 * @mutate src/lib/ogProfileCard.mjs |   return card?.handle === "helpr-support" ? HELPR_TEAM_CARD_NAME : clean(card?.name, 40) \|\| "A neighbor"; |   return clean(card?.name, 40) \|\| "A neighbor";
 * @mutate src/lib/ogProfileCard.mjs |   const town = name === HELPR_TEAM_CARD_NAME ? "" : clean(card?.town, 60); |   const town = clean(card?.town, 60);
 * @mutate src/lib/profileLink/api.ts | ...(isHelprTeam(raw.handle) ? { name: HELPR_TEAM_NAME } : {}), | ...({}),
 * @mutate src/lib/supportTopics.ts |     key: "suggestion", |     key: "suggestionx",
 * @mutate src/components/support/SupportForm.tsx |       setSendFailed(true); |       setSendFailed(false);
 * @mutate src/content/giftGuideDeals.mjs |     end && end === today ? "Ends today" : DEALS_WORDS.runs |     end && end === "never" ? "Ends today" : DEALS_WORDS.runs
 * @mutate src/content/giftGuideDeals.mjs | \|\| (end ? "" : "No end date listed"), | \|\| "",
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | line-height:20px;min-height:0;padding-block:12px} | line-height:20px}
 * @mutate src/pages/info/giftGuides/GiftGuideDealCards.tsx | grid-template-rows:auto auto 1fr; | grid-template-rows:none;
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock("@/lib/profileBootTake", () => ({ takeProfilePage: async () => null }));

import { doneFloorNote } from "@/lib/doneFloor";
import DEALS from "@/content/giftGuideDeals.json";
import CODES from "@/content/giftGuideCodes.json";
import { DEALS_WORDS, HOLIDAY_DEALS_FROM, type Deal } from "@/content/giftGuideDeals.mjs";
import { STORE_CODES } from "@/content/giftGuideDealCounts";
import { catalogGuideQa, dealsDayQa } from "@/lib/guideQa.mjs";
import { HELPR_TEAM_CARD_NAME, ogProfileLines, profileCardName } from "@/lib/ogProfileCard.mjs";
import { HELPR_TEAM_HANDLE, HELPR_TEAM_NAME } from "@/lib/helprTeam";
import { fetchPublicProfile } from "@/lib/profileLink/api";
import { SUPPORT_TOPICS } from "@/lib/supportTopics";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enCardLines } from "@/lib/i18n/enCardLines";
import { esCardLines } from "@/lib/i18n/esCardLines";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { esFrontDoor } from "@/lib/i18n/esFrontDoor";
import { blankComments } from "../helpers/blankNonCode";

const ROOT = resolve(__dirname, "../../..");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

describe("Q5-149", () => {
  it("FTU-0542: the done floor states the rule first, then the minutes left, with no 'to ensure quality'", () => {
    expect(doneFloorNote(28)).toBe("You can mark it done 30 minutes after you arrived (28 min left).");
    expect(doneFloorNote(5, true)).toBe("You can mark your part done 30 minutes after you arrived (5 min left).");
    for (const f of ["src/pages/jobs/appliedJobCard/CrewMemberSection.tsx", "src/pages/jobs/jobPage/crewMemberFace.ts", "src/lib/doneFloor.ts"]) {
      expect(code(f), f).not.toContain("to ensure quality");
    }
    expect(code("src/pages/jobs/jobPage/crewMemberFace.ts")).toContain("note: doneFloorNote(minutesLeft, true),");
  });

  it("FTU-0918: the deals Q&A says 'big store sales' like the section heading, never 'top deals'", () => {
    const qa = dealsDayQa("cyber-monday", DEALS as Deal[], HOLIDAY_DEALS_FROM, { codes: 1, sales: 1, storeCodes: STORE_CODES });
    expect(qa.length).toBeGreaterThan(1);
    const text = qa.map((x) => `${x.q} ${x.a}`).join(" ");
    expect(text).not.toMatch(/top deals?\b/i);
    expect(text).toMatch(/big store sales?\b/);
    expect(qa.map((x) => x.q)).toContain("When do the holiday store sales end?");
  });

  it("FTU-1509: the prices answer names the oldest and the newest check day, as the list's note does", () => {
    const picks = [
      { name: "A", href: "https://a.test/", price: 12, priceAt: "2026-11-21" },
      { name: "B", href: "https://b.test/", price: 20, priceAt: "2026-12-01" },
      { name: "C", href: "https://c.test/", price: 30, priceAt: "2026-11-29" },
    ];
    const a = catalogGuideQa("her", picks, "2026-12-01").find((q: { q: string }) => q.q === "How current are the prices?")?.a ?? "";
    expect(a).toBe("Prices were checked Nov 21–Dec 1, rounded to the dollar. Prices change, so the store's page has today's price.");
  });

  it("FTU-0218: the support account reads 'Louisiana Helpr Support' on its page and its link card, never 'Admin'", async () => {
    expect(HELPR_TEAM_CARD_NAME).toBe(HELPR_TEAM_NAME);
    expect(HELPR_TEAM_NAME).toBe("Louisiana Helpr Support");
    expect(profileCardName({ handle: HELPR_TEAM_HANDLE, name: "Admin" })).toBe("Louisiana Helpr Support");
    expect(ogProfileLines({ handle: HELPR_TEAM_HANDLE, name: "Admin" }).name).toBe("Louisiana Helpr Support");
    // The team card shows no town (it would be the admin's own); a member's town stays.
    expect(ogProfileLines({ handle: HELPR_TEAM_HANDLE, name: "Admin", town: "Delcambre" }).town).toBe("");
    expect(ogProfileLines({ handle: "lucy-m", name: "Lucy M", town: "Delcambre" }).town).toBe("Delcambre");
    expect(profileCardName({ handle: "lucy-m", name: "Lucy M" })).toBe("Lucy M");
    const team = await fetchPublicProfile(HELPR_TEAM_HANDLE, { data: { handle: HELPR_TEAM_HANDLE, name: "Admin", listings: [] } });
    expect(team?.name).toBe("Louisiana Helpr Support");
    const member = await fetchPublicProfile("lucy-m", { data: { handle: "lucy-m", name: "Lucy M", listings: [] } });
    expect(member?.name).toBe("Lucy M");
    const share = code("api/share.ts");
    expect(share).toContain("const name = profileCardName(card);");
    expect(share).toContain("ogTitle: team ? name : `${name} on Louisiana Helpr`,");
  });

  it("FTU-0962: plain subject error, common topics first, and an email fallback under the button when sending fails", () => {
    expect(SUPPORT_TOPICS.map((t) => t.key)).toEqual(["message", "job", "declutter_order", "payments", "login", "report_someone", "report", "suggestion", "other"]);
    expect(enFrontDoor["fd.sup.err.subject"]).toBe("Add a short subject so we know what it’s about.");
    expect(enFrontDoor["fd.sup.err.subject"] + esFrontDoor["fd.sup.err.subject"]).not.toMatch(/triage|organizarlo/i);
    expect(enFrontDoor["fd.sup.sendFailedEmail"]).toBe("Still not sending? Email admin@louisianahelpr.com.");
    expect(esFrontDoor["fd.sup.sendFailedEmail"]).toContain("admin@louisianahelpr.com");
    const page = code("src/components/support/SupportForm.tsx");
    expect(page).not.toContain("so we can triage this");
    expect(page).toMatch(/hapticError\(\);\n\s+setSendFailed\(true\);/);
    expect(page).toMatch(/sendFailed && \(\s*<p[^>]*data-support-send-failed="">\s*\{wl\("fd\.sup\.sendFailedEmail"/);
  });

  it("V-533: a deal ending today says so, a deal with no end day says that, and the rest keep their dates", () => {
    const today = "2026-12-03";
    expect(DEALS_WORDS.whenShown(null, "2026-12-03", today)).toBe("Ends today");
    expect(DEALS_WORDS.whenShown("2026-12-03", "2026-12-03", today)).toBe("Ends today");
    expect(DEALS_WORDS.whenShown(null, null, today)).toBe("No end date listed");
    expect(DEALS_WORDS.whenShown("2026-11-28", null, today)).toBe("No end date listed");
    expect(DEALS_WORDS.whenShown(null, "2026-12-12", today)).toBe("Ends Dec 12");
    expect(DEALS_WORDS.whenShown("2026-12-05", null, today)).toBe("Starts Dec 5");
    expect(DEALS_WORDS.endsTodayClass("2026-12-03", today)).toBe(" gg-ends-today");
    expect(DEALS_WORDS.endsTodayClass("2026-12-04", today)).toBe("");
    const cards = code("src/pages/info/giftGuides/GiftGuideDealCards.tsx");
    expect(cards.match(/DEALS_WORDS\.whenShown\(/g)?.length).toBe(2);
    expect(cards.match(/DEALS_WORDS\.endsTodayClass\(/g)?.length).toBe(2);
    expect(code("src/pages/info/giftGuides/GiftGuideDeals.tsx")).toContain("W.whenShown(deal.starts, ends, today)");
    expect(code("src/pages/info/giftGuides/giftGuidesStyles.ts")).toContain(".gg .gg-ends-today{color:hsl(var(--destructive-ink));font-weight:600}");
  });

  it("FTU-1418 FTU-1420 FTU-0409 FTU-1490 V-532: plain, true copy (search switch, blocked people, optional tip, 25 Days preview, deal words)", () => {
    // FTU-1418: the switch only keeps search engines out.
    expect(enAccount["acct.searchBody"]).toBe("Off: Google and other search engines won't list your page. Members can still open it from your listings and jobs. On: search engines can list it.");
    expect(esAccount["acct.searchBody"]).toContain("buscadores");
    // FTU-1420: blocks also stop Declutter sales.
    expect(enAccount["acct.blockedSome"]).toContain("buy from or sell to you on Declutter");
    expect(esAccount["acct.blockedSome"]).toContain("Declutter");
    // FTU-0409: the tip reads optional, never owed.
    const lines = ["cl.p.done_tip_open", "cl.p.done_tip_open_review_closed", "cl.p.done_both_open"] as const;
    expect(lines.map((k) => enCardLines[k])).toEqual(["Reviewed · add a tip if you like", "Add a tip if you like", "Leave a review · tip optional"]);
    for (const k of lines) expect(`${enCardLines[k]} ${esCardLines[k]}`, k).not.toMatch(/still open|aún abiert/i);
    expect(code("src/components/job-card/jobStatusLine.ts")).not.toMatch(/tip still open|Tip still open/);
    // FTU-1490: the preview names whose giveaway it is.
    expect(PUBLIC_PAGE_META["/25days"].ogDescription).toContain("from Louisiana Helpr");
    expect(PUBLIC_PAGE_META["/25days"].ogDescription).toContain("Louisiana Helpr Facebook post");
    // V-532: no coupon jargon in the deal words.
    const offers = [...(CODES.codes as { offer: string }[]).map((c) => c.offer), ...(DEALS as { deal: string }[]).map((d) => d.deal)];
    expect(offers.length).toBeGreaterThan(20);
    expect(offers.filter((o) => /\bstacks?\b/i.test(o))).toEqual([]);
    expect(offers).toContain("3 random orders get a full refund, and you can still use LEXI5");
  });
  it("V-534: phone deal cards keep a fixed gap under a two-line brand, even Sales rows, and room for the copy icon", () => {
    const styles = code("src/pages/info/giftGuides/giftGuidesStyles.ts");
    // The brand's 44px tap height comes from padding, so a wrapped name grows the box and keeps its 4px gap to the offer.
    expect(styles).toContain(".gg .gg-deal-grid:not([data-gift-sales])>.gg-deal .gg-card-store{font-size:15px;font-weight:700;line-height:20px;min-height:0;padding-block:12px}");
    expect(styles).toContain(".gg .gg-deal-grid:not([data-gift-sales])>.gg-deal>:is(.gg-deal-brand,.gg-card-head){margin:-4px 0 -12px}");
    const cards = code("src/pages/info/giftGuides/GiftGuideDealCards.tsx");
    const phone = cards.slice(cards.indexOf("@media (max-width:479px){"));
    expect(phone.length).toBeGreaterThan(100);
    // The photo's spare height goes to the last row, not between a store's name and its deals.
    expect(phone).toContain("grid-template-columns:96px minmax(0,1fr);grid-template-rows:auto auto 1fr;");
    expect(phone).toContain(".gg-code-chip{gap:2px 8px}");
    expect(phone).toContain(".gg-code-chip code{font-size:11.5px}");
  });
});
