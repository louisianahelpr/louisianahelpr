/**
 * Codes go WITH the item (owner 2026-11-21 9:58 PM: "you can put the code with the item but no we dont need a long list
 * of codes on each guide only if we have a code should you put it with the items").
 *
 * On For Her, For Him and For Kids, a pick carries a code chip exactly when one of our codes works at the store its
 * link goes to (store match: the code's store name is the pick's store name), with the code's last day as codeEnds
 * (the card hides the chip after it). A code that works only somewhere else (Muck Boot's codes vs our Amazon MUCK link,
 * Therabody's DEAL codes vs our Ulta / Exclusive Beauty Club links) never shows. The pages show no list of codes: the
 * codes list lives only on the deals pages.
 * Camp Snap turned off her code LEXILOMBAS7 on 2027-01-01: no live data file and no generator row may hold it.
 * @mutate scripts/giftGuideOwnerAdds1122.mjs | href: shopmy("p-109140863"), | href: shopmy("p-109140863"), code: "LEXILOMBAS7",
 * @mutate src/content/giftGuideCodes.json | more cameras up to $40 off" | more cameras up to $40 off; LEXILOMBAS7 takes 7% off"
 * @mutate src/content/giftGuideCodes.json | "code":"LEXI5","offer":"5% off; works on top of the store's sales","expires":"2026-12-12" | "code":"LEXI15","offer":"5% off; works on top of the store's sales"
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { activeCodes, discountCodes } from "@/content/giftGuides";
import { RESEARCHED_STORES } from "@/content/giftGuidePicks";
import { isOwnerList } from "@/content/giftGuidePeople.mjs";
import { blankComments } from "./helpers/blankNonCode";
import { HER_ADDS_1122, KIDS_ADDS_1122 } from "../../scripts/giftGuideOwnerAdds1122.mjs";
import { liveDataSources } from "../../scripts/lib/giftGuideLiveData.mjs";

type Pick = { name: string; href: string; store: string; code?: string; codeEnds?: string };
const GUIDES = ["her", "him", "kids"] as const;
const chunk = (slug: string) => (JSON.parse(readFileSync(`src/content/giftGuidePicks/${slug}.json`, "utf8")) as { picks: Pick[] }).picks;
const storeName = (p: Pick) => RESEARCHED_STORES[p.store]?.name ?? "";
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
// The day the pages were last built (codes that ended before it are already gone from the data). Guides audit 12-01 B4:
// the 12-01 rows (XT25 and TAKE25 had ended; CYBER20 and CYBER run to Dec 6).
const TODAY = "2026-12-01";

describe("codes ride with their item on Her, Him and Kids (owner 11-21)", () => {
  const picks = GUIDES.flatMap((g) => chunk(g).map((p) => ({ ...p, guide: g })));

  it("every pick whose store has one of our codes carries it, with the code's last day", () => {
    let matched = 0;
    for (const p of picks) {
      // A chip is a real code that works on TODAY: a no-code sale (code "", Zappos's early Black Friday sale) has no chip,
      // and a code that has not started (Zappos's TAKE20, embargoed to Nov 27) is not one yet (deals queue 1123).
      const live = activeCodes(discountCodes.filter((c) => c.code !== "" && norm(c.store) === norm(storeName(p))), TODAY);
      if (!live.length) continue;
      matched++;
      expect(p.code, `${p.guide}: ${p.name}`).toBe(live[0].code);
      expect(p.codeEnds, `${p.guide}: ${p.name}`).toBe(live[0].expires);
    }
    // The xtratuf.com boots (Her, Him, Kids) at least.
    expect(matched).toBeGreaterThan(2);
  });

  it("no pick carries a code that does not work at its own store", () => {
    const coded = picks.filter((p) => p.code);
    expect(coded.length).toBeGreaterThan(2);
    for (const p of coded) {
      const c = discountCodes.find((d) => d.code === p.code && norm(d.store) === norm(storeName(p)));
      expect(c, `${p.guide}: ${p.name} (${p.code} at ${storeName(p)})`).toBeDefined();
    }
  });

  it("the ended Camp Snap code LEXILOMBAS7 is in no live data file and on no generator row; the Camp Snap picks stay", () => {
    const files = liveDataSources(process.cwd()).map((s) => s.file);
    for (const f of ["src/content/giftGuideCodes.json", ...GUIDES.map((g) => `src/content/giftGuidePicks/${g}.json`)]) expect(files).toContain(f);
    for (const f of [...files, "src/content/giftGuidePicks.ts"]) expect(/LEXILOMBAS7/i.test(readFileSync(f, "utf8")), f).toBe(false);
    expect(discountCodes.some((c) => /LEXILOMBAS7/i.test(`${c.code} ${c.offer}`))).toBe(false);
    // The generator's rows too, so a re-run does not bring it back.
    const rows = [...HER_ADDS_1122, ...KIDS_ADDS_1122].filter((p) => p.store === "store-camp-snap");
    expect(rows.length).toBe(3);
    for (const r of rows) expect(r.code, r.name).toBeUndefined();
    expect(picks.filter((p) => p.store === "store-camp-snap").map((p) => p.href).sort()).toEqual(rows.map((r) => r.href).sort());
  });

  it("XTRATUF's running CYBER20 on the xtratuf.com boots through Dec 6 (XT25 ended Nov 29; guides audit 12-01 B4)", () => {
    const boots = chunk("him").filter((p) => p.store === "store-xtratuf");
    expect(boots.length).toBe(2);
    for (const b of boots) expect([b.code, b.codeEnds]).toEqual(["CYBER20", "2026-12-06"]);
    // A MUCK pick on Amazon gets no code (Muck Boot's codes do not work there); the Arctic Pro at muckbootcompany.com (since
    // the 11-24 switch, scripts/giftGuideOwner1124.mjs) carries Muck Boot's running code (CYBER since TAKE25 ended Nov 28).
    for (const p of chunk("him").filter((x) => /muck/i.test(x.name))) expect(p.code).toBe(p.store === "store-muck-boot" ? "CYBER" : undefined);
    expect(chunk("him").filter((x) => x.store === "store-muck-boot").length).toBe(1);
  });

  it("the three pages show no codes list (owner-list guides; the deals pages hold the codes)", () => {
    for (const g of GUIDES) expect(isOwnerList(g)).toBe(true);
    const view = blankComments(readFileSync("src/pages/info/giftGuides/GiftGuideView.tsx", "utf8"));
    expect(view).not.toMatch(/discountCodes|DEAL_CODES|codesOn\(/);
  });
});

describe("Club Recess: LEXI5 through Dec 12, LEXI15 from Dec 13 (ShopMy-codes-1121-night.md)", () => {
  it("shows the right code on each side of the switch", () => {
    const cr = discountCodes.filter((c) => c.store === "Club Recess" && c.code);
    expect(activeCodes(cr, "2026-11-22").map((c) => c.code)).toEqual(["LEXI5"]);
    expect(activeCodes(cr, "2026-12-12").map((c) => c.code)).toEqual(["LEXI5"]);
    expect(activeCodes(cr, "2026-12-13").map((c) => c.code)).toEqual(["LEXI15"]);
  });
});
