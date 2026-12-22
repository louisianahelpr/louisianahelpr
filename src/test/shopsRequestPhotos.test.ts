/**
 * SHO-327: custom request photos are private to the request's buyer and that shop's owner. Reads the EFFECTIVE (newest)
 * definitions; behaviour on a real database is src/test/pglite/shopsRequestPhotos.pglite.mjs (3x; skip red).
 *
 * @mutate supabase/migrations/20261222070303_sho327_custom_request_photos.sql |      AND (r.buyer_id = p_user OR s.owner_id = p_user)\n |
 * @mutate supabase/migrations/20261222070303_sho327_custom_request_photos.sql | REVOKE ALL ON TABLE public.shop_custom_request_photos FROM PUBLIC, anon, authenticated; | REVOKE ALL ON TABLE public.shop_custom_request_photos FROM PUBLIC, anon;
 * @mutate supabase/migrations/20261222070303_sho327_custom_request_photos.sql | REVOKE ALL ON FUNCTION public.shop_custom_request_photo_paths(uuid, uuid[]) FROM PUBLIC, anon, authenticated; | REVOKE ALL ON FUNCTION public.shop_custom_request_photo_paths(uuid, uuid[]) FROM PUBLIC, anon;
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const MIG = resolve(__dirname, "../../supabase/migrations");
const DEFS = effectiveDefs(MIG);
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const sql = blankSqlComments(readFileSync(resolve(MIG, "20261222070303_sho327_custom_request_photos.sql"), "utf8")).replace(/\s+/g, " ");

describe("SHO-327: custom request photos", () => {
  it("only the request's buyer and the shop's owner are given paths, and never across a block", () => {
    const body = flat("shop_custom_request_photo_paths");
    expect(body).toContain("AND (r.buyer_id = p_user OR s.owner_id = p_user)");
    expect(body).toContain("AND NOT public.are_users_blocked(r.buyer_id, s.owner_id)");
    expect(flat("shops_my_custom_requests")).toContain("public.shop_custom_request_photo_paths(v_uid, ARRAY[r.id])");
  });

  it("members have no grant on the table, no policy on the files, and cannot call the server-only functions", () => {
    expect(sql).toContain("ALTER TABLE public.shop_custom_request_photos ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain("REVOKE ALL ON TABLE public.shop_custom_request_photos FROM PUBLIC, anon, authenticated;");
    expect(sql).not.toMatch(/CREATE POLICY/);
    for (const sig of ["shop_custom_request_photo_paths(uuid, uuid[])", "shop_request_photos_due(integer, text[])", "shop_custom_request_ended_at(uuid)"]) {
      expect(sql, sig).toContain(`REVOKE ALL ON FUNCTION public.${sig} FROM PUBLIC, anon, authenticated;`);
      expect(sql, sig).not.toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${sig.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} TO [^;]*authenticated`));
    }
  });
});
