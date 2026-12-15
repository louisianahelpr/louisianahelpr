/**
 * DEC-520 (Declutter deep audit 12-03): "Move it to my place" tells the seller a Helpr may come, gives the Helpr the
 * pickup day and time in the job, never the seller's address (an open job is shown to every Helpr), and tells the
 * buyer to send the address and pickup code to the hired Helpr in the job chat.
 * Behaviour in real Postgres: src/test/pglite/moveJobTellsSeller.pglite.mjs (3x replay; NEW_MIGRATION=skip red;
 * MUTANT=category|once|swallow each red).
 *
 * @mutate supabase/migrations/20261215092000_dec520_move_job_tells_seller.sql |   IF v_new = 1 AND v_category = 'moving' THEN |   IF false THEN
 * @mutate src/lib/declutter/setupHelpr.ts |  I'll send you the pickup address and my pickup code in our job chat once you're hired. | 
 */
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { buildSetupJobPrefill } from "@/lib/declutter/setupHelpr";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";

const DEFS = effectiveDefs(join(resolve(__dirname, "..", ".."), "supabase", "migrations"));
const body = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");

describe("DEC-520: a Helpr booked to move it is expected, and never handed the address in public", () => {
  it("the inventory read something", () => {
    expect(body("declutter_link_setup_job").length).toBeGreaterThan(1500);
  });

  it("a new moving-job link tells the seller once, names the item only, and never blocks the link", () => {
    const f = body("declutter_link_setup_job");
    expect(f).toContain("ON CONFLICT (job_id) DO NOTHING; GET DIAGNOSTICS v_new = ROW_COUNT; SELECT jc.category INTO v_category FROM public.jobs jc WHERE jc.id = p_job_id FOR SHARE; IF v_new = 1 AND v_category = 'moving' THEN");
    // The category gates no link: it is first read after the link row is written.
    expect(f.indexOf(".category")).toBeGreaterThan(f.indexOf("INSERT INTO public.declutter_order_jobs"));
    expect(f).toContain("'A Helpr may pick up for the buyer'");
    expect(f).toContain("public.declutter_order_items_named(p_order_id)");
    expect(f).toMatch(/EXCEPTION WHEN OTHERS THEN RAISE WARNING 'declutter_link_setup_job: seller notice/);
    expect(f).not.toMatch(/pickup_address|pickup_code|handover_code/);
  });

  it("the job gets the pickup day and time and says the address and code come after hire; no address", () => {
    const p = buildSetupJobPrefill({ items: ["Oak dresser"], pickup_at: "2026-12-19T23:00:00Z" }, "move", "2026-12-15");
    expect(p.description).toBe("I bought Oak dresser on Declutter and need it moved from the seller's place to mine. Pickup is on Saturday, Dec 19 at 5:00 PM. I'll send you the pickup address and my pickup code in our job chat once you're hired. Please bring a truck or van big enough for it.");
    const none = buildSetupJobPrefill({ items: ["Oak dresser"], pickup_at: null }, "move", "2026-12-15");
    expect(none.description).not.toContain("Pickup is on");
    expect(none.description).toContain("once you're hired");
  });

  it("the buyer's card line and the seller's notice read in both languages", () => {
    expect(enDeclDeliver["ddw.add.shareCode"]).toContain("pickup code");
    expect(esDeclDeliver["ddw.add.shareCode"]).toContain("código de recogida");
    expect(noticeInSpanish("A Helpr may pick up for the buyer")).toBe("Un Helpr podría recoger por el comprador");
    expect(noticeInSpanish(`The buyer posted a job for a Helpr to pick up "Oak dresser" and move it for them. If a Helpr comes, hand it over as usual: they'll have the buyer's pickup code.`))
      .toBe(`El comprador publicó un trabajo para que un Helpr recoja "Oak dresser" y se lo lleve. Si llega un Helpr, entréguelo como siempre: tendrá el código de recogida del comprador.`);
  });
});
