/**
 * DEC-521 (Declutter deep audit 12-03): a moving sale's "Haul away what's left" opens 2 days before the move-out date,
 * not only after 14 days on sale, on the server (both the state read and the link) and in the client's mirror.
 * Behaviour in real Postgres: src/test/pglite/movingDayHaulAway.pglite.mjs (3x replay; NEW_MIGRATION=skip red;
 * MUTANT=link|flag|days each red).
 *
 * @mutate supabase/migrations/20261215091000_dec521_moving_day_haul_away.sql |                CASE WHEN v_item.in_moving_sale THEN |                CASE WHEN false THEN
 * @mutate src/lib/declutter/haulAwayLink.ts |     if (opens <= now \|\| moveOpen) { ready.push(i.id); continue; } |     if (opens <= now) { ready.push(i.id); continue; }
 */
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { movingSaleHaulPlan } from "@/lib/declutter/haulAwayLink";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";

const DEFS = effectiveDefs(join(resolve(__dirname, "..", ".."), "supabase", "migrations"));
const body = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const MOVE = "CASE WHEN %s.in_moving_sale THEN (SELECT ((ip.move_out_on - 2)::timestamp AT TIME ZONE 'America/Chicago') FROM public.declutter_item_private ip WHERE ip.item_id = %s.id) END";

describe("DEC-521: a moving sale's haul-away opens 2 days before the move", () => {
  it("the inventory read something", () => {
    for (const fn of ["declutter_haul_away_state", "declutter_link_haul_away"]) expect(body(fn).length, fn).toBeGreaterThan(1500);
  });

  it("the state read and the link both apply the moving-day opening; paused items stay refused", () => {
    expect(body("declutter_haul_away_state")).toContain(`LEAST(COALESCE(i.live_at, i.submitted_at, i.created_at) + interval '14 days', ${MOVE.replace(/%s/g, "i")}) AS due`);
    const link = body("declutter_link_haul_away");
    expect(link).toContain(`IF LEAST(COALESCE(v_item.live_at, v_item.submitted_at, v_item.created_at) + interval '14 days', ${MOVE.replace(/%s/g, "v_item")}) > now() THEN RAISE EXCEPTION 'haul_away_too_soon'`);
    expect(link).toContain("ELSIF v_item.status <> 'ended' THEN RAISE EXCEPTION 'haul_away_not_unsold'");
  });

  // Noon Dec 15 2026 in Louisiana.
  const NOW = Date.parse("2026-12-15T18:00:00Z");
  const ago = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
  it("the client mirror: 2 days before the move the sale's items go; earlier, the day it opens is the earlier of the two", () => {
    const items = [{ id: "a", status: "live", live_at: ago(3) }, { id: "p", status: "paused", live_at: ago(3) }];
    expect(movingSaleHaulPlan(items, NOW, "2026-12-17").ids).toEqual(["a"]);
    expect(movingSaleHaulPlan(items, NOW, "2026-12-16").ids).toEqual(["a"]);
    const early = movingSaleHaulPlan(items, NOW, "2026-12-18");
    expect(early.ids).toEqual([]);
    expect(early.opensOn).toBe("2026-12-16");
    // No move date: the 14-day rule alone (a went live Dec 12, opens Dec 26).
    expect(movingSaleHaulPlan(items, NOW, null).opensOn).toBe("2026-12-26");
  });

  it("the copy says both ways it opens", () => {
    expect(enListingParts["lp.mv.haulOpens"]).toBe("Haul-away opens on {date}: 2 days before your move, or once a listing has been up 14 days.");
    expect(esListingParts["lp.mv.haulOpens"]).toContain("2 días antes de su mudanza");
  });
});
