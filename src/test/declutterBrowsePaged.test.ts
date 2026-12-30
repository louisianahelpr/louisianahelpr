/**
 * DEC-014 (Declutter deep audit 12-03): Browse, search, filters and the map worked over the NEWEST 500 listings only
 * (fetchLiveItems `.limit(500)`, the guest hand-overs' 500, declutter_map_pins() `LIMIT 500`). Prod had 387 live on
 * 12-13. This guard keeps every read Browse depends on uncapped:
 *   - public.declutter_browse (20261213073819): server paging, SECURITY INVOKER (the row policies decide), live and
 *     reserved only, a 250-row page ceiling, open to guests and members, no private column named.
 *   - public.declutter_browse_pins: pins for exactly the ids asked, no LIMIT, never for guests.
 *   - fetchLiveItems pages through declutter_browse and never trusts a hand-over list as long as its cap.
 *   - fetchMapPins asks declutter_browse_pins with Browse's ids.
 * Behaviour, red before and green after, with 11 planted defects: src/test/pglite/declutterBrowsePaged.pglite.mjs
 * (DEC014=before: 3 FAIL, the old couch past the newest 500 is not found; after: all pass).
 */
// @mutate supabase/migrations/20261213073819_declutter_browse_paged.sql | STABLE\nSECURITY INVOKER\nSET search_path TO 'public', 'pg_temp'\nAS $browse$ | STABLE\nSECURITY DEFINER\nSET search_path TO 'public', 'pg_temp'\nAS $browse$
// @mutate supabase/migrations/20261213073819_declutter_browse_paged.sql |      WHERE i.status IN ('live', 'reserved')\n       AND (NOT COALESCE(p_exclude_own |      WHERE true\n       AND (NOT COALESCE(p_exclude_own
// @mutate supabase/migrations/20261213073819_declutter_browse_paged.sql | COALESCE(p_limit, 48), 1), 250) | COALESCE(p_limit, 48), 1), 100000)
// @mutate supabase/migrations/20261213073819_declutter_browse_paged.sql |        WHERE i.id = ANY (p_item_ids)\n |        WHERE true\n
// @mutate supabase/migrations/20261213073819_declutter_browse_paged.sql | REVOKE ALL ON FUNCTION public.declutter_browse_pins(uuid[]) FROM PUBLIC, anon; | REVOKE ALL ON FUNCTION public.declutter_browse_pins(uuid[]) FROM PUBLIC;
// @mutate supabase/migrations/20261213073819_declutter_browse_paged.sql | btrim(left(COALESCE(p_query, ''), 100)) | btrim(COALESCE(p_query, ''))
// @mutate src/lib/declutter/browseReads.ts | if (guest && guest.length < HANDOVER_LIST_CAP) return guest | if (guest) return guest
// @mutate src/lib/declutter/browseReads.ts | for (let at = BROWSE_PAGE_ROWS; first.more && at < first.total; at += BROWSE_PAGE_ROWS) offsets.push(at); | void offsets;
// @mutate src/lib/declutter/browseReads.ts | const res = await supabase.rpc("declutter_browse_pins", { p_item_ids: [...itemIds] }); | const res = await supabase.rpc("declutter_map_pins");
// @mutate src/lib/declutter/browseReads.ts | export const ID_BATCH = 150; | export const ID_BATCH = 100000;
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const ROOT = resolve(__dirname, "../..");
const MIG = join(ROOT, "supabase/migrations");
const DEFS = effectiveDefs(MIG);
const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");
const BROWSE = flat(DEFS.get("declutter_browse")?.stmt ?? "");
const PINS = flat(DEFS.get("declutter_browse_pins")?.stmt ?? "");
const GUEST_FIRST = flat(DEFS.get("declutter_guest_first_screen")?.stmt ?? "");
const BROWSE_FILE = DEFS.get("declutter_browse")?.file ?? "";
const PINS_FILE_SQL = flat(readFileSync(join(MIG, DEFS.get("declutter_browse_pins")?.file ?? BROWSE_FILE), "utf8"));
const BROWSE_FILE_SQL = flat(readFileSync(join(MIG, BROWSE_FILE), "utf8"));
const API = blankComments(readFileSync(join(ROOT, "src/lib/declutter/browseReads.ts"), "utf8"));
const GUEST_BOOT = blankComments(readFileSync(join(ROOT, "src/boot/guestDeclutterPrefetch.ts"), "utf8"));
const VIEW = blankComments(readFileSync(join(ROOT, "src/components/declutter/DeclutterBrowseView.tsx"), "utf8"));
const body = (src: string, fn: string) => {
  const at = src.indexOf(`export async function ${fn}(`);
  return at < 0 ? "" : src.slice(at, src.indexOf("\n}\n", at));
};

describe("DEC-014: Browse reads every listing, not the newest 500", () => {
  it("reads the newest definitions (floors)", () => {
    expect(BROWSE.length).toBeGreaterThan(2000);
    expect(PINS.length).toBeGreaterThan(1000);
    expect(GUEST_FIRST.length).toBeGreaterThan(300);
    expect(body(API, "fetchLiveItems").length).toBeGreaterThan(500);
  });

  it("declutter_browse: the row policies decide (INVOKER), live and reserved only, a page ceiling, no cap on the list", () => {
    expect(BROWSE).toMatch(/STABLE SECURITY INVOKER/);
    expect(BROWSE).toContain("WHERE i.status IN ('live', 'reserved')");
    expect(BROWSE).toMatch(/least\(greatest\(COALESCE\(p_limit, 48\), 1\), 250\)/);
    expect(BROWSE).not.toMatch(/LIMIT \d/);
    expect(BROWSE).toContain("count(*) OVER ()");
    // lh-authz-rls review: anon could send a 22 KB search that ran 3 s per call; the words are clamped.
    expect(BROWSE).toContain("v_query text := NULLIF(btrim(left(COALESCE(p_query, ''), 100)), '');");
    // Only columns anon is granted are named (an INVOKER read naming another one fails for a guest, and the answer
    // must never carry them).
    for (const col of ["is_seed", "seller_hidden", "pickup_address", "pickup_lat", "pickup_lng", "paused_at"]) expect(BROWSE).not.toContain(col);
  });

  it("declutter_browse is open to guests and members; the pins only to members", () => {
    expect(BROWSE_FILE_SQL).toMatch(/GRANT EXECUTE ON FUNCTION public\.declutter_browse\([^)]*\) TO anon, authenticated, service_role;/);
    expect(PINS_FILE_SQL).toContain("REVOKE ALL ON FUNCTION public.declutter_browse_pins(uuid[]) FROM PUBLIC, anon;");
    expect(PINS_FILE_SQL).toContain("GRANT EXECUTE ON FUNCTION public.declutter_browse_pins(uuid[]) TO authenticated, service_role;");
  });

  it("declutter_browse_pins: exactly the ids asked, no LIMIT, the same hiding rules as declutter_map_pins", () => {
    expect(PINS).toContain("WHERE i.id = ANY (p_item_ids)");
    expect(PINS).not.toMatch(/LIMIT \d/);
    for (const rule of ["AND NOT i.seller_hidden", "AND (NOT i.is_seed OR NOT public.seed_hidden_in_discovery())", "AND i.seller_id <> v_uid", "public.declutter_my_block_partners()", "PERFORM public.require_feature('declutter')"]) {
      expect(PINS).toContain(rule);
    }
  });

  it("fetchLiveItems pages through declutter_browse and never trusts a hand-over list as long as its cap", () => {
    const fn = body(API, "fetchLiveItems");
    expect(fn).toContain("if (guest && guest.length < HANDOVER_LIST_CAP) return guest");
    expect(fn).toContain("for (let at = BROWSE_PAGE_ROWS; first.more && at < first.total; at += BROWSE_PAGE_ROWS) offsets.push(at);");
    expect(API).toContain('supabase.rpc("declutter_browse", {');
    expect(fn).not.toMatch(/\.limit\(500\)/);
    // The cap the hand-over is judged by is the hand-overs' own cap.
    const guestLimit = Number(GUEST_BOOT.match(/export const GUEST_ITEMS_LIMIT = (\d+);/)?.[1]);
    const cap = Number(API.match(/export const HANDOVER_LIST_CAP = (\d+);/)?.[1]);
    expect(cap).toBe(guestLimit);
    expect(GUEST_FIRST).toContain(`LIMIT ${cap}`);
  });

  it("the map asks declutter_browse_pins with Browse's ids", () => {
    expect(body(API, "fetchMapPins")).toContain('const res = await supabase.rpc("declutter_browse_pins", { p_item_ids: [...itemIds] });');
    expect(VIEW).toContain("queryFn: () => fetchMapPins(pinIds)");
  });

  it("per-item reads send their ids in batches (the URL does not grow with the listings)", () => {
    const batch = Number(API.match(/export const ID_BATCH = (\d+);/)?.[1]);
    expect(batch).toBeGreaterThan(0);
    expect(batch).toBeLessThanOrEqual(200);
    for (const fn of ["fetchDropStates", "fetchItemWays", "fetchItemShips", "fetchPhotos"]) expect(body(API, fn)).toContain("inBatches(itemIds,");
  });
});
