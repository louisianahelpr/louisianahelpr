/**
 * SHO-047: a shop never names the person behind it. A member who is not the owner gets a signed ref per photo, never
 * the storage path (it starts with the owner's user id), and the app never asks the shops table by owner. The server
 * half is proved in src/test/pglite/sho047ShopOwnerIdPrivate.pglite.mjs.
 *
 * @mutate src/components/shops/ShopProfile.tsx |   if (p.photo_ref) return shopBrowsePhotoUrl(p.photo_ref, width <= CARD_PHOTO_SMALL_PX ? 320 : width, "square");\n |
 * @mutate supabase/migrations/20261221210850_sho047_shop_owner_id_stays_private.sql | 'owner_id', CASE WHEN v_mine THEN v_s.owner_id END, | 'owner_id', v_s.owner_id,
 * @mutate supabase/migrations/20261221210850_sho047_shop_owner_id_stays_private.sql | REVOKE SELECT (owner_id) ON TABLE public.shops FROM authenticated;\n |
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn(async () => ({ data: "s1", error: null })));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://x/${p}` } }) }) } } }));

import { shopItemSrc } from "@/components/shops/ShopProfile";
import { fetchOwnShopIdWhilePaused } from "@/lib/shops/api";
import { blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs, migrationFiles } from "../helpers/effectiveFunctionDefs";

const DIR = "supabase/migrations";
/** Every migration in order: what one closes, a later one could open again. */
const ALL = migrationFiles(DIR).map((f) => blankSqlComments(readFileSync(`${DIR}/${f}`, "utf8"))).join("\n");
const GET_SHOP = blankSqlComments(effectiveDefs(DIR).get("shops_get_shop")?.stmt ?? "");
/** Where the last grant that lets a signed-in member read `column` (or the whole table) stands. */
const lastOpened = (table: string, column: string) =>
  Math.max(-1, ...[...ALL.matchAll(new RegExp(`GRANT SELECT(?:\\s*\\(([^)]*)\\))? ON (?:TABLE )?public\\.${table} TO [^;]*authenticated`, "g"))]
    .filter((m) => m[1] === undefined || m[1].split(",").some((c) => c.trim() === column)).map((m) => m.index!));
const REF = "00000000-0000-4000-8000-000000000001.1800000000.abc";

describe("SHO-047 the shop's owner stays private", () => {
  it("draws a member's item photo from its signed ref, at the size asked", () => {
    expect(shopItemSrc({ id: "p1", photo_ref: REF })).toContain(`/functions/v1/shop-photo?r=${encodeURIComponent(REF)}&w=320&sq=1`);
    expect(shopItemSrc({ id: "p1", photo_ref: REF }, 640)).toContain("&w=640&sq=1");
  });
  it("finds the member's own shop through the server, with no owner id sent", async () => {
    await expect(fetchOwnShopIdWhilePaused()).resolves.toBe("s1");
    expect(rpc).toHaveBeenCalledWith("shops_own_shop_id");
  });
  it("answers the owner id only to the owner, and no member may read the columns", () => {
    expect(GET_SHOP).toContain("'owner_id', CASE WHEN v_mine THEN v_s.owner_id END,");
    for (const t of ["shops", "shop_items"]) {
      const closed = ALL.lastIndexOf(`REVOKE SELECT (owner_id) ON TABLE public.${t} FROM authenticated;`);
      expect(closed, t).toBeGreaterThan(0);
      expect(lastOpened(t, "owner_id"), `${t}: opened again later`).toBeLessThan(closed);
    }
    for (const t of ["shop_photos", "shop_item_photos"]) {
      const closed = ALL.lastIndexOf(`REVOKE SELECT ON TABLE public.${t} FROM authenticated;`);
      expect(closed, t).toBeGreaterThan(0);
      expect(lastOpened(t, "owner_id"), `${t}: opened again later`).toBeLessThan(closed);
    }
    expect(lastOpened("shops", "cancel_policy"), "the reader finds the grants there are").toBeGreaterThan(0);
  });
});
