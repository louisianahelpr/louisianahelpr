/**
 * Fix queue 1203, Q5-40: Declutter Helpr add-ons, manager mode and moving sale.
 * DEC-564 V-190 V-191 DEC-552 DEC-549 DEC-555 DEC-560 DEC-558 DEC-553 (FTU-1723 skipped: too big).
 * DEC-553 and the DEC-549 trigger are proven in PGlite: src/test/pglite/declutterMoveReminderAddons.pglite.mjs
 * (NEW_MIGRATION=skip is red; 33 PASS with the migration). Here the migration text is pinned.
 *
 * @mutate src/components/declutter/MovingSaleBanner.tsx | movingSaleShareText(saleData.saleName, saleData.moveOutOn) | movingSaleShareText(null, saleData.moveOutOn)
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { render, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
}));
vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    let rows = [...(db.tables[table] ?? [])];
    const b: Record<string, unknown> = {
      select: () => b,
      eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return b; },
      in: (c: string, vs: unknown[]) => { rows = rows.filter((r) => vs.includes(r[c])); return b; },
      order: () => b,
      then: (res: (v: unknown) => unknown) => res({ data: rows, error: null }),
    };
    return b;
  };
  return { supabase: { from } };
});

import { fetchWaitingDrafts } from "@/lib/declutter/managerMode";
import { HAUL_AWAY_CLIENT_ERROR_COPY } from "@/lib/declutter/haulAwayErrors";
import { buildSellForMePrefill } from "@/lib/declutter/sellForMe";
import { movingSaleShareText, movingSaleWhen } from "@/lib/declutter/movingSale";
import { ProfileGoneActions } from "@/components/profile/publicProfile/ProfileGoneActions";
import { DeclutterOrderLine } from "@/pages/post-job/DeclutterOrderLine";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";

const read = (p: string) => readFileSync(p, "utf8");

afterEach(cleanup);

describe("Q5-40", () => {
  it("DEC-564: the banner title is a card title, the date line says what the date is, share names the sale, the card waits for no photo", () => {
    const src = read("src/components/declutter/MovingSaleBanner.tsx");
    expect(src).toContain('className="text-base font-semibold leading-snug');
    expect(src).not.toContain("text-ds-22");
    expect(src).not.toContain("photos.isLoading");
    expect(src).toContain("movingSaleShareText(saleData.saleName, saleData.moveOutOn)");
    expect(movingSaleWhen("2026-12-05", "2026-12-12", 8, "2026-12-01")).toBe("Moving sale through Dec 12 (move-out day) · 8 items for sale");
    expect(movingSaleShareText("Lexi's big move", "2026-12-12")).toBe("Lexi's big move: moving sale through Dec 12 on Louisiana Helpr");
    expect(movingSaleShareText(null, "2026-12-12")).toBe("Moving sale: moving sale through Dec 12 on Louisiana Helpr");
  });

  it("V-190: a signed-in member who came from another page gets Go back first, then Find a Helpr; a cold open keeps the old order", () => {
    const warm = render(
      <MemoryRouter initialEntries={["/jobs/1", "/u/eli-h"]} initialIndex={1}><ProfileGoneActions signedIn /></MemoryRouter>,
    );
    const names = [...warm.container.querySelectorAll("a,button")].map((n) => n.textContent);
    expect(names).toEqual(["Go back", "Find a Helpr", "Browse Declutter", "Go home"]);
    warm.unmount();
    const cold = render(<MemoryRouter initialEntries={["/u/eli-h"]}><ProfileGoneActions signedIn /></MemoryRouter>);
    expect([...cold.container.querySelectorAll("a,button")].map((n) => n.textContent)[0]).toBe("Find a Helpr");
    const page = read("src/pages/u/PublicProfilePage.tsx");
    expect(page).toContain("This person's page isn't public right now. You can still message them from your job.");
  });

  it("V-191: the stat tiles that do nothing are plain text (no fill), 16px icon and 14px label; tappable ones keep their fill", () => {
    const src = read("src/pages/user/AtAGlanceCard.tsx");
    const plain = src.slice(src.indexOf("if (!interactive)"), src.indexOf("return (\n    <button"));
    expect(plain).not.toContain("bg-muted");
    expect(plain).toContain("data-plain-stat");
    expect(src).toContain('className="font-sans text-sm leading-snug text-left"');
    expect(src).toContain('className="w-4 h-4 shrink-0"');
    expect(src).toContain('background: "hsl(var(--muted))"');
  });

  it("DEC-552: the stuck haul-away message says what happens, not that a person will clear it", () => {
    const m = HAUL_AWAY_CLIENT_ERROR_COPY.haul_away_job_stuck;
    expect(m).toBe("This haul-away's card payment didn't go through. Try again tomorrow and it will come off.");
    expect(m).not.toMatch(/we've been told/i);
  });

  it("DEC-549: Waiting for your OK drops a draft the seller already posted", async () => {
    db.tables.declutter_manager_submissions = [
      { item_id: "i1", seller_id: "s", status: "waiting", submitted_at: "2026-12-01" },
      { item_id: "i2", seller_id: "s", status: "waiting", submitted_at: "2026-12-02" },
    ];
    db.tables.declutter_items = [
      { id: "i1", title: "Still a draft", price_cents: 500, status: "draft" },
      { id: "i2", title: "She posted it herself", price_cents: 700, status: "live" },
    ];
    const rows = await fetchWaitingDrafts("s");
    expect(rows.map((r) => r.item_id)).toEqual(["i1"]);
    const sql = read("supabase/migrations/20261211230400_q5_40_move_reminder_addons_settle_waiting_draft.sql");
    expect(sql).toContain("WHEN (OLD.status = 'draft' AND NEW.status IS DISTINCT FROM 'draft')");
    expect(sql).toContain("SET status = 'approved', decided_at = now()");
  });

  it("DEC-555: Sell it for me tells the Helpr to add photos in the app, not send them in chat", () => {
    const d = buildSellForMePrefill().description;
    expect(d).toContain("Add the photos to each listing in the app.");
    expect(d).not.toMatch(/job chat/);
  });

  it("DEC-560: cancelling a haul-away says why it stays off sale, in English and Spanish", () => {
    expect(enDeclutter["decl.sl.haulCancelled"]).toBe("Haul-away cancelled. It stays off sale until it has a photo.");
    expect(esDeclutter["decl.sl.haulCancelled"]).toContain("foto");
    expect(enDeclutter["decl.sl.haulCancelled"]).not.toContain("3 to 12");
  });

  it("DEC-558: an Add a Helpr post says it is for the Declutter purchase and whose address goes where", () => {
    const a = render(<MemoryRouter initialEntries={["/post-job?declutterOrder=o1&help=assemble"]}><DeclutterOrderLine /></MemoryRouter>);
    expect(a.getByTestId("declutter-order-line").textContent).toBe(enDeclutter["decl.addHelpr.postLine"]);
    expect(a.getByTestId("declutter-order-line").textContent).toContain("seller's address is never shared");
    a.unmount();
    const m = render(<MemoryRouter initialEntries={["/post-job?declutterOrder=o1&help=move"]}><DeclutterOrderLine /></MemoryRouter>);
    expect(m.getByTestId("declutter-order-line").textContent).toBe(enDeclutter["decl.addHelpr.postLineMove"]);
    expect(esDeclutter["decl.addHelpr.postLine"]).toBeTruthy();
    expect(read("src/pages/post-job/FormStep.tsx")).toContain("form.declutterOrderId && !form.haulAwayItemIds?.length && <DeclutterOrderLine />");
  });

  it("DEC-553: the move reminders name moving-day help and the haul-away and open the moving-sale screen (new migration; PGlite proves it)", () => {
    const sql = read("supabase/migrations/20261211230400_q5_40_move_reminder_addons_settle_waiting_draft.sql");
    const add = "Take down what''s left, book a Helpr for moving day, or have a Helpr haul away what didn''t sell.";
    // c2869c11b9: haul-away is opt-in (owner 2026-11-20), so only the opted-in branch names it.
    expect(sql.split(add).length - 1).toBe(1);
    expect(sql).toContain("'/declutter/sell?mode=moving'");
    expect(sql).not.toContain("/declutter?tab=selling");
    expect(sql).not.toContain("mode=bunch&move=1");
  });
});
