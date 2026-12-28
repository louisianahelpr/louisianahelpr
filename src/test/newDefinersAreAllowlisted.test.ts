/**
 * 2026-10-08, db-deploy red on main (run 37854554317): the migrations for the
 * job step order added two app-called SECURITY DEFINER functions,
 * ack_backout_notice(uuid) and nudge_confirm(uuid), granted to authenticated,
 * and neither was in scripts/ci/definer-exec-allowlist.json. The exact-set check
 * (scripts/check-live-privileges.mjs) only runs AFTER the push, against prod, so
 * main went red with the functions already live.
 *
 * The class, caught before merge: replay the migrations from SINCE on; every
 * SECURITY DEFINER function (not a trigger) whose final grant state leaves
 * authenticated able to EXECUTE it must have an allowlist entry. Older
 * functions stay with the live check (their revokes use forms this replay does
 * not parse).
 *
 * @mutate scripts/ci/definer-exec-allowlist.json |     "nudge_confirm(uuid)": "client",\n |
 *
 * 2026-10-15: a REVOKE ON TABLE (no FUNCTION in it) used to match lazily across
 * statements up to the next "ON FUNCTION", swallowing the CREATE FUNCTION in
 * between, so rentals_caller_is_active_tenant_of (a policy helper granted to
 * authenticated) was never seen. A REVOKE is now one statement ([^;]).
 * The floor below names it, so the old parser fails that floor (proved 2026-10-15).
 *
 * 2026-12-28: declutter_my_cart() became declutter_my_cart(boolean) and only its NAME was looked up here, so the old
 * entry satisfied it and the DB smoke's replay was the first to say no (#5407). The newest signature is looked up too.
 *
 * @mutate scripts/ci/definer-exec-allowlist.json |     "declutter_my_cart(boolean)": |     "declutter_my_cart()":
 */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";

const SINCE = "20261008000000";
const dir = "supabase/migrations";
const norm = (n: string) => n.replace(/"/g, "").replace(/^public\./i, "").toLowerCase();

/** A CREATE's argument list as pg_get_function_identity_arguments' types: "uuid, integer, text[]". */
const TYPES: Record<string, string> = { int: "integer", int4: "integer", int8: "bigint", int2: "smallint", bool: "boolean", timestamptz: "timestamp with time zone", varchar: "character varying", float8: "double precision", decimal: "numeric", "time": "time without time zone", "timestamp": "timestamp without time zone" };
function argTypes(list: string): string {
  return list
    // Neither a default (now(), 'a, b', ARRAY[...]) nor numeric's (10,2) is part of the signature.
    .replace(/'[^']*'/g, "").replace(/\barray\s*\[[^\]]*\]/gi, "").replace(/\([^()]*\)/g, "")
    .split(",")
    .map((a) => a.trim().replace(/\s+/g, " ").toLowerCase().replace(/\s*(?:\bdefault\b|:?=).*$/, ""))
    .filter((a) => a !== "" && !a.startsWith("out "))
    .map((a) => {
      const type = a.replace(/^(?:in|inout|variadic) /, "").replace(/^"?\w+"? (?=\S)/, "").replace(/^public\./, "");
      const base = type.replace(/\[\]$/, "");
      return (TYPES[base] ?? base) + type.slice(base.length);
    })
    .join(", ");
}

function clientCallableNewDefiners(): { name: string; sig: string }[] {
  const fns = new Map<string, { definer: boolean; trigger: boolean; auth: boolean; sig: string }>();
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql") && x >= SINCE).sort()) {
    const s = blankSqlComments(readFileSync(`${dir}/${f}`, "utf8"));
    const re =
      /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([\w."]+)\s*\(([\s\S]*?)\)\s*RETURNS\s+([\s\S]*?)AS\s+(\$\w*\$)[\s\S]*?\4|REVOKE\s+[^;]*?ON\s+FUNCTION\s+([\w."]+)\s*\([^)]*\)\s+FROM\s+([^;]+);|GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+([\w."]+)\s*\([^)]*\)\s+TO\s+([^;]+);|DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?([\w."]+)/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
      if (m[1]) {
        const n = norm(m[1]);
        const prev = fns.get(n);
        fns.set(n, {
          sig: `${n}(${argTypes(m[2])})`,
          definer: /SECURITY\s+DEFINER/i.test(m[0]),
          trigger: /^\s*(trigger|event_trigger)\b/i.test(m[3]),
          // Prod's default privileges grant EXECUTE on a new function to authenticated.
          auth: prev ? prev.auth : true,
        });
      } else if (m[5]) {
        const e = fns.get(norm(m[5]));
        if (e && /\bauthenticated\b/i.test(m[6])) e.auth = false;
      } else if (m[7]) {
        const e = fns.get(norm(m[7]));
        if (e && /\bauthenticated\b/i.test(m[8])) e.auth = true;
      } else if (m[9]) fns.delete(norm(m[9]));
    }
  }
  return [...fns].filter(([, e]) => e.definer && !e.trigger && e.auth).map(([name, e]) => ({ name, sig: e.sig })).sort((a, b) => (a.name < b.name ? -1 : 1));
}

const allow = JSON.parse(readFileSync("scripts/ci/definer-exec-allowlist.json", "utf8")) as Record<string, Record<string, string>>;
const listedSigs = new Set([...Object.keys(allow.authenticated), ...Object.keys(allow.unscoped ?? {})]);
const listed = new Set([...Object.keys(allow.authenticated), ...Object.keys(allow.unscoped ?? {})].map((k) => k.replace(/\(.*$/, "")));

describe("a new app-callable SECURITY DEFINER function is allowlisted before it ships", () => {
  it("finds the functions this window adds (inventory floor)", () => {
    expect(clientCallableNewDefiners().length).toBeGreaterThan(1);
    expect(clientCallableNewDefiners().map((f) => f.name)).toEqual(
      expect.arrayContaining(["ack_backout_notice", "nudge_confirm", "rentals_caller_is_active_tenant_of"]),
    );
  });
  it("each has an entry in definer-exec-allowlist.json", () => {
    // The `private` schema is not served by the API (measured 2026-12-25: PGRST106, only public and graphql_public are
    // exposed), so a member cannot call a function there; it exists for row policies (private.my_block_partners, SEC-07).
    expect(clientCallableNewDefiners().map((f) => f.name).filter((n) => !n.startsWith("private.") && !listed.has(n))).toEqual([]);
  });
  it("by the arguments it takes now, not the ones it used to", () => {
    expect(argTypes("p_id uuid, p_n int DEFAULT 3, p_when timestamptz, p_list public.app_role[], p_amount numeric(10,2) DEFAULT NULL"))
      .toBe("uuid, integer, timestamp with time zone, app_role[], numeric");
    expect(clientCallableNewDefiners().filter((f) => !f.name.startsWith("private.") && listed.has(f.name) && !listedSigs.has(f.sig)).map((f) => f.sig)).toEqual([]);
  });
});
