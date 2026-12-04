// Fix queue 1203, packet Q5-143 (Declutter: enDeclSell, DeclutterSettingsPage, declutter-card).
// One test per finding, each named with its id; the copy-only findings share one.
import { describe, it, expect, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HaulAwayItemLine } from "@/components/declutter/DeclutterHaulAway";
import type { HaulAwayRow } from "@/lib/declutter/haulAway";
import fs from "node:fs";
import path from "node:path";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { enDeclTop5 } from "@/lib/i18n/enDeclTop5";
import { esDeclTop5 } from "@/lib/i18n/esDeclTop5";
import { REPLY_SYSTEM_PROMPT } from "../../../supabase/functions/declutter-ai-reply/reply";

vi.mock("@/components/declutter/DeclutterDonate", () => ({ DonatePicker: () => null, DonationReceipts: () => null }));

const ROOT = path.resolve(__dirname, "../../..");
const code = (rel: string) => blankComments(fs.readFileSync(path.join(ROOT, rel), "utf8"));

describe("Q5-143 Declutter seller copy", () => {
  // @mutate src/lib/i18n/enDeclSell.ts | "dsl.w.post": "Post my Wanted" | "dsl.w.post": "Post wanted"
  it("FTU-0729 FTU-0873 FTU-0878 FTU-0993 FTU-1010 FTU-1206 FTU-1219 FTU-1318 FTU-1319 FTU-1785: the new words, in English and Spanish", () => {
    const en: Record<string, string> = { ...enDeclSell, ...enDeclutter, ...enDeclTop5 };
    const es: Record<string, string> = { ...esDeclSell, ...esDeclutter, ...esDeclTop5 };
    const want: Record<string, string> = {
      "dsl.w.post": "Post my Wanted", // FTU-0729, FTU-1318
      "dsl.nothingSoldBody": "When a buyer pays, their pickup time and your payout show here.", // FTU-0873
      "dsl.end.missedFree": "The person who claimed it didn't pick a pickup in 48 hours. It's back up.", // FTU-0878
      "dsl.don.title": "Or pick the charity yourself (with a receipt)", // FTU-0993
      "dsl.haul.paying": "You started paying for this haul-away. Finish on that payment page, or try again in an hour once it expires.", // FTU-1010
      "dsl.sw.toBePaid": "Buyer paying", // FTU-1206
      "dsl.w.within": "How far you'd go", // FTU-1318
      "dsl.w.posted": "Posted. We'll tell you when a seller sends an offer or a match is listed.", // FTU-1319
      "dt5.sale.title": "Sale on all my listings", // FTU-1785
    };
    for (const [k, v] of Object.entries(want)) expect(en[k], k).toBe(v);
    expect(en["dsl.haul.whereOne"]).toMatch(/^The Helpr's pick of a donation center/); // FTU-0993
    expect(en["dsl.haul.whereMany"]).toMatch(/^The Helpr's pick of a donation center/);
    expect(en["dsl.noOffersBody"]).toMatch(/^Buyers can offer less than your price, but never under half\./); // FTU-1219
    expect(en["dsl.noOffersBody"]).toContain("Turn off Accept offers");
    expect(en["dsl.w.most"]).toContain("(whole dollars, up to $1,000)"); // FTU-1318
    expect(en["dsl.photos.labelWanted"]).toBe("Photos of what you want (optional, up to {n})");
    expect(en["dsl.w.posted"].split(/\s+/).length).toBeLessThan(16); // FTU-1319: readable before the toast goes
    // FTU-1785: no "shop" for Declutter listings in the seller tools.
    for (const k of ["dt5.sale.title", "dt5.sale.none", "dt5.away.off", "dt5.away.sheetTitle"]) {
      expect(en[k], k).not.toMatch(/\bshop\b/i);
      expect(es[k], k).not.toMatch(/tienda/i);
    }
    // Every changed key reads in Spanish too, and none of the new words carry an em dash.
    const changed = [...Object.keys(want), "dsl.haul.whereOne", "dsl.haul.whereMany", "dsl.noOffersBody", "dsl.w.most",
      "dsl.photos.labelWanted", "dsl.sw.toBePaid", "dt5.sale.none", "dt5.away.off", "dt5.away.sheetTitle", "dset.meetHidden", "dset.meetHiddenGo"];
    for (const k of changed) {
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toBe(en[k]);
      expect(en[k], k).not.toContain("—");
      expect(es[k], k).not.toContain("—");
    }
    expect(es["dsl.sw.toBePaid"]).toBe("El comprador paga");
    expect(changed.length).toBeGreaterThan(15);
  });

  // @mutate src/components/declutter/DeclutterProblemPhotos.tsx | {t(fieldLabel ? "dsl.photos.labelWanted" : "dsl.photos.label" | {t("dsl.photos.label"
  it("FTU-1318: the Wanted form's photo picker says the photos are of what you want", () => {
    const src = code("src/components/declutter/DeclutterProblemPhotos.tsx");
    expect(src).toContain('t(fieldLabel ? "dsl.photos.labelWanted" : "dsl.photos.label"');
    expect(code("src/components/declutter/DeclutterWantedViews.tsx")).toMatch(/<ProblemPhotoPicker[^>]*fieldLabel/);
  });

  // @mutate src/components/declutter/DeclutterHaulAway.tsx | {row.job_id ? ( | {false ? (
  it("FTU-1010: the open haul-away payment line links to the job when there is one", () => {
    const src = code("src/components/declutter/DeclutterHaulAway.tsx");
    const start = src.indexOf('data-haul-state="paying"');
    expect(start).toBeGreaterThan(0);
    const block = src.slice(start, src.indexOf("</p>", start));
    expect(block).toContain('t("dsl.haul.paying")');
    expect(block).toMatch(/row\.job_id \? \(\s*<Link to=\{`\/jobs\/\$\{row\.job_id\}`\}/);
    expect(block).toContain('t("dsl.haul.seeJob")');
    const row: HaulAwayRow = { item_id: "i1", title: "Oak rocking chair", description: "", delivery_size: "large", item_status: "live",
      state: "paying", eligible_at: null, job_id: "j9", pickup_group: "g", photo_paths: [], job_hold: null };
    render(<MemoryRouter><HaulAwayItemLine row={row} /></MemoryRouter>);
    expect(screen.getByText(/You started paying for this haul-away/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "See the job" }).getAttribute("href")).toBe("/jobs/j9");
    cleanup();
    render(<MemoryRouter><HaulAwayItemLine row={{ ...row, job_id: null }} /></MemoryRouter>);
    expect(screen.queryByRole("link")).toBeNull();
    cleanup();
  });

  // @mutate src/pages/declutter/DeclutterSettingsPage.tsx | <MeetSpotsHiddenNote userId={user.id} /> | {null}
  it("FTU-0868: How buyers can get it leads Listing defaults, and Meet spots says when buyers can't see them", () => {
    const defaults = code("src/components/declutter/DeclutterListingDefaults.tsx");
    const ways = defaults.indexOf("data-defaults-ways");
    const choices = defaults.indexOf("<ListingChoiceFields");
    expect(ways).toBeGreaterThan(0);
    expect(choices).toBeGreaterThan(ways);
    expect(defaults.indexOf("<BundleDiscountCard")).toBeGreaterThan(ways);

    const page = code("src/pages/declutter/DeclutterSettingsPage.tsx");
    const spots = page.indexOf("<SellMeetupSpots />");
    const note = page.indexOf("<MeetSpotsHiddenNote userId={user.id} />");
    expect(spots).toBeGreaterThan(0);
    expect(note).toBeGreaterThan(spots);
    expect(page).toMatch(/handovers\.includes\("meetup"\)\) return null/);
    expect(page).toContain('t("dset.meetHidden")');
    expect(page).toContain('document.querySelector("[data-defaults-ways]")');
    expect(enDeclSell["dset.meetHidden"]).toBe("Buyers only see these if you tick Safe meeting spot under Listing defaults.");
  });

  // @mutate supabase/functions/declutter-card/index.ts | custom_text: { submit: | custom_text_off: { submit:
  it("FTU-0794 FTU-1066: Stripe's save-card page says why the card is saved and that nothing is charged now", () => {
    const src = code("supabase/functions/declutter-card/index.ts");
    const create = src.slice(src.indexOf("stripe.checkout.sessions.create("));
    expect(create).toMatch(/mode: "setup"/);
    const m = create.match(/custom_text: \{ submit: \{ message: "([^"]+)" \} \}/);
    expect(m).not.toBeNull();
    expect(m![1]).toContain("Nothing is charged now.");
    expect(m![1]).toContain("send offers");
    expect(m![1].length).toBeLessThan(1200); // Stripe's limit
  });

  // @mutate supabase/functions/declutter-ai-reply/reply.ts | never write "I'll confirm" | say "I'll confirm"
  it("FTU-1781: a reply the listing can't answer is drafted as the owner, with a blank, never 'I can't say'", () => {
    expect(REPLY_SYSTEM_PROMPT).toContain("still write it as the owner, who knows the item");
    expect(REPLY_SYSTEM_PROMPT).toContain('"It comes with ___."');
    expect(REPLY_SYSTEM_PROMPT).toContain("Never say you can't tell or aren't sure");
    expect(REPLY_SYSTEM_PROMPT).toContain("never mention the listing, its photos or what they show");
    expect(REPLY_SYSTEM_PROMPT).toContain(`never write "I'll confirm"`);
    expect(REPLY_SYSTEM_PROMPT).not.toContain("say plainly what you can tell");
  });

  // Behaviour runs verbatim in src/test/pglite/fixQueueQ5143.pglite.mjs (ALL PASS; 3 FAILED with NEW_MIGRATION=skip).
  // @mutate supabase/migrations/20261204001900_declutter_free_pick_fallback_notices.sql | IF auth.uid() IS NOT NULL AND auth.uid() = v_seller THEN | IF false THEN
  it("FTU-1335: the giver's own fallback pick sends the giver nothing and tells the asker why they choose again", () => {
    const dir = path.join(ROOT, "supabase/migrations");
    const newest = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()
      .filter((f) => /CREATE OR REPLACE FUNCTION public\.declutter_take_item\(/i.test(fs.readFileSync(path.join(dir, f), "utf8"))).pop()!;
    expect(newest).toMatch(/_declutter_free_pick_fallback_notices\.sql$/);
    const sql = blankSqlComments(fs.readFileSync(path.join(dir, newest), "utf8"));
    const free = sql.slice(sql.indexOf("IF p_price = 0 THEN"), sql.indexOf("ELSIF p_source = 'buy' THEN"));
    expect(free.length).toBeGreaterThan(200);
    const pick = free.slice(free.indexOf("IF auth.uid() IS NOT NULL AND auth.uid() = v_seller THEN"), free.indexOf("ELSE"));
    expect(pick).toContain("the time you asked for couldn''t be booked");
    expect(pick).not.toContain("Someone claimed your free item");
    const claim = free.slice(free.indexOf("ELSE"));
    expect(claim).toContain("'Someone claimed your free item'");
    expect(claim).toContain("is free and held for you");
  });
});
