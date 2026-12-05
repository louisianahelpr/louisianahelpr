/**
 * Social pages (20261203192627_shops_social_pages.sql, owner 12-03): normalizeShopLink agrees with
 * public.shop_link_normalize on every shared case. The SQL side runs the same file in
 * src/test/pglite/shopsSocialPages.pglite.mjs. This file also pins that the client knows exactly the refusal codes
 * the newest SQL raises, and that no website box exists (owner Q3 no).
 *
 * @mutate src/lib/shops/links.ts | if (onHost(host, HUBS)) return fail("link_hub"); | if (false) return fail("link_hub");
 * @mutate src/lib/shops/links.ts | if (check !== null && /[0-9]([ ._()-]*[0-9]){6,}/.test(check)) return fail("link_has_phone"); | if (check !== null && /[0-9]([ .()-]*[0-9]){6,}/.test(check)) return fail("link_has_phone");
 * @mutate src/lib/shops/links.ts | else if (/^http:\/\//i.test(v)) return fail("link_https_only"); | else if (false) return fail("link_https_only");
 * @mutate src/lib/shops/links.ts | } else if (/^\/people\/[A-Za-z0-9._-]{1,80}\/[0-9]{5,20}$/i.test(path)) { | } else if (/^\/people\/[A-Za-z0-9._%-]{1,80}\/[0-9]{5,20}$/i.test(path)) {
 * @mutate src/lib/shops/links.ts |   if (v.startsWith("@")) { |   if (kind !== "facebook" && v.startsWith("@")) {
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { normalizeShopLink, SHOP_LINK_ERROR_CODES, SHOP_LINK_KINDS, type ShopLinkKind } from "./links";

interface PassCase { kind: ShopLinkKind; input: string; url: string | null }
interface RefusedCase { kind: ShopLinkKind; input: string; error: string }
const CASES = JSON.parse(readFileSync(join(process.cwd(), "src/test/fixtures/shopLinkCases.json"), "utf8")) as {
  pass: PassCase[];
  refused: RefusedCase[];
};
const DEFS = effectiveDefs(join(process.cwd(), "supabase/migrations"));
const sql = (fn: string) => blankSqlComments(DEFS.get(fn)?.stmt ?? "");

describe("normalizeShopLink mirrors shop_link_normalize (shared fixtures)", () => {
  it("reads a real fixture file (floors, and every spec case is there)", () => {
    expect(CASES.pass.length).toBeGreaterThan(10);
    expect(CASES.refused.length).toBeGreaterThan(25);
    const inputs = new Set([...CASES.pass, ...CASES.refused].map((c) => c.input));
    for (const s of ["@yourshop", "@tutienda", "yourshop", "facebook.com/yourshop",
      "https://www.facebook.com/profile.php?id=100089123456789", "https://www.facebook.com/people/Name/100089123456789",
      "https://www.tiktok.com/@your.shop", "me@x.com", "http://instagram.com/x", "https://linktr.ee/x",
      "https://beacons.ai/x", "https://wa.me/12255551234", "https://bit.ly/x", "instagram.com/call2255551234",
      "192.168.1.1"]) {
      expect(inputs.has(s), s).toBe(true);
    }
  });

  it.each(CASES.pass.map((c) => [c.kind, c.input, c.url] as const))("%s %j passes as %j", (kind, input, url) => {
    expect(normalizeShopLink(kind, input)).toEqual({ ok: true, url });
  });

  it.each(CASES.refused.map((c) => [c.kind, c.input, c.error] as const))("%s %j is refused with %s", (kind, input, error) => {
    expect(normalizeShopLink(kind, input)).toEqual({ ok: false, code: error });
  });

  it("every refusal code fires on at least one fixture, and the fixtures use no other code", () => {
    const used = new Set(CASES.refused.map((c) => c.error));
    expect([...used].sort()).toEqual([...SHOP_LINK_ERROR_CODES].sort());
  });

  it("knows exactly the box refusal codes the newest SQL raises", () => {
    const body = sql("shop_link_normalize");
    expect(body).toMatch(/RETURNS text\s+LANGUAGE plpgsql\s+IMMUTABLE/);
    const raised = new Set([...body.matchAll(/RAISE EXCEPTION '(\w+)'/g)].map((m) => m[1]));
    raised.delete("invalid_link_kind");
    expect([...raised].sort()).toEqual([...SHOP_LINK_ERROR_CODES].sort());
  });

  it("has no website box anywhere (owner Q3 no, 12-03)", () => {
    expect([...SHOP_LINK_KINDS]).toEqual(["instagram", "facebook", "tiktok"]);
    expect(sql("shop_link_normalize")).toContain("p_kind NOT IN ('instagram', 'facebook', 'tiktok')");
    const mig = blankSqlComments(readFileSync(join(process.cwd(), "supabase/migrations", DEFS.get("shops_set_my_links")?.file ?? ""), "utf8"));
    expect(mig).not.toMatch(/website_url|p_website|'website'/i);
  });
});
