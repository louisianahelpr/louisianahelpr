/**
 * CLASS CHECK: a rule that reads a server flag (`current_setting('app.x', true)`) still refuses when nobody raised it.
 *
 * Found 2026-12-28: enforce_dispute_opener_column_whitelist let whoever filed a dispute write the Helpr's archived answer.
 * It refuses unless open_dispute_as raised app.dispute_archive_rpc; unset, that reads NULL, NOT (NULL AND ...) is NULL, and
 * IF NULL raises nothing. Fixed in 20261228191408.
 *
 * Reads the definition the migrations leave of EVERY public function (in-place rewrites applied), and every reading of a
 * missing_ok setting in it. If this fails: write IS [NOT] DISTINCT FROM '1', or COALESCE(current_setting(...), '').
 * Behaviour: src/test/pglite/unsetSettingNeverOpensADoor.pglite.mjs.
 *
 * @mutate supabase/migrations/20261228191408_an_unset_setting_never_opens_a_door.sql | $q$AND NOT (current_setting('app.dispute_archive_rpc', true) IS NOT DISTINCT FROM '1'$q$ | $q$AND NOT (current_setting('app.dispute_archive_rpc', true) = '1'$q$
 * @mutate supabase/migrations/20261226065128_photos_lose_their_location.sql |   PERFORM set_config('app.photo_server_write', CASE WHEN v_kept THEN 'yes' ELSE '' END, true); |   IF v_kept THEN PERFORM set_config('app.photo_server_write', 'yes', true); END IF;
 * @mutate src/test/helpers/unsetSettings.ts |  return "negated"; |  return "allows";
 */
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { settingReads, UNSAFE } from "./helpers/unsetSettings";

const DIR = "supabase/migrations";
const FIX = "20261228191408";
/** Read by hand and never NULL there, with why. Exact, both ways. */
// @two-way src/test/unsetSettingNeverOpensADoor.test.ts:an entry the reader no longer finds fails
const NEVER_UNSET: Record<string, string> = {
  "photo_clean_enqueue: app.photo_server_write (kept)":
    "photo_keep_owner runs first on every storage.objects update and always sets it, 'yes' or '' (checked below; a real replace in the PGlite proof)",
};
const unsafe = (defs: ReturnType<typeof effectiveDefs>) =>
  [...defs].flatMap(([name, d]) => settingReads(d.stmt).filter((r) => UNSAFE.has(r.verdict)).map((r) => `${name}: ${r.setting} (${r.verdict})`)).sort();
const defs = effectiveDefs(DIR);
const fn = (body: string) => `CREATE FUNCTION public.f() RETURNS trigger LANGUAGE plpgsql AS $$\nBEGIN\n${body}\nEND;\n$$;`;
const verdicts = (body: string) => settingReads(fn(body)).map((r) => r.verdict);

describe("a server flag nobody raised never opens a door", () => {
  it("reads the functions (floor)", () => {
    const all = [...defs].flatMap(([, d]) => settingReads(d.stmt));
    expect(all.length).toBeGreaterThan(110);
    expect(new Set(all.map((r) => r.setting)).size).toBeGreaterThan(35);
    // The ones looked at by hand on 2026-12-28: each only ever allows when the flag is up, or never answers NULL.
    for (const name of ["enforce_helper_jobs_column_whitelist", "enforce_poster_jobs_money_lock", "enforce_no_show_marker_server_owned",
      "enforce_quote_unhireable_marker_server_owned", "enforce_series_ban_marker_server_owned", "jobs_new_photo_asks_again", "prevent_admin_role_self_grant"]) {
      const reads = settingReads(defs.get(name)!.stmt);
      expect(reads.length, name).toBeGreaterThan(0);
      expect(reads.filter((r) => UNSAFE.has(r.verdict)), name).toEqual([]);
    }
    expect(settingReads(defs.get("enforce_helper_jobs_column_whitelist")!.stmt)).toHaveLength(9);
  });

  it("no function negates, keeps or <>-compares a flag that may be NULL", () => {
    expect(unsafe(defs), "write IS [NOT] DISTINCT FROM, or COALESCE(current_setting(...), '')").toEqual(Object.keys(NEVER_UNSET));
    // What the one exception rests on: set on every update, in both cases.
    expect(defs.get("photo_keep_owner")!.stmt).toContain("PERFORM set_config('app.photo_server_write', CASE WHEN v_kept THEN 'yes' ELSE '' END, true);");
  });

  it("sees the hole on the text before the fix", () => {
    expect(unsafe(effectiveDefs(DIR, { before: FIX }))).toEqual(["enforce_dispute_opener_column_whitelist: app.dispute_archive_rpc (negated)", ...Object.keys(NEVER_UNSET)]);
  });

  it.each([
    ["IF a OR current_setting('app.x', true) = '1' THEN RETURN NEW; END IF;", ["allows"]],
    ["IF a THEN RAISE EXCEPTION 'NOT ('; ELSIF (b AND current_setting('app.x', true) = '1') THEN RETURN NEW; END IF;", ["allows"]],
    ["v := CASE WHEN current_setting('app.x', true) = '1' THEN 1 ELSE 2 END;", ["allows"]],
    ["IF (CASE a WHEN 1 THEN b ELSE c END) IS NULL AND current_setting('app.x', true) = '1' THEN RETURN NEW; END IF;", ["allows"]],
    ["IF NOT ((CASE a WHEN 1 THEN b ELSE c END) IS NULL AND current_setting('app.x', true) = '1') THEN RAISE EXCEPTION 'no'; END IF;", ["negated"]],
    ["IF NOT (current_setting('app.x', true) = '1' AND b) THEN RAISE EXCEPTION 'no'; END IF;", ["negated"]],
    ["IF a OR (b AND NOT (c OR (current_setting('app.x', true) = '1'))) THEN RAISE EXCEPTION 'no'; END IF;", ["negated"]],
    ["IF NOT current_setting('app.x', true) = '1' THEN RAISE EXCEPTION 'no'; END IF;", ["negated"]],
    ["IF current_setting('app.x', true) <> '1' THEN RAISE EXCEPTION 'no'; END IF;", ["not-equal"]],
    ["IF NULLIF(current_setting('app.x', true), '') != '1' THEN RAISE EXCEPTION 'no'; END IF;", ["not-equal"]],
    ["v := a OR current_setting('app.x', true) = '1';", ["kept"]],
    ["RETURN current_setting('app.x', true) = '1';", ["kept"]],
    ["IF NOT ('1' = current_setting('app.x', true)) THEN RAISE EXCEPTION 'no'; END IF;", ["negated"]],
    ["v := current_setting('app.x', true); IF NOT (v = '1') THEN RAISE EXCEPTION 'no'; END IF;", ["value", "negated"]],
    ["v := current_setting('app.x', true); IF v = '1' THEN RETURN NEW; END IF;", ["value", "allows"]],
    ["IF NOT (COALESCE(current_setting('app.x', true), '') = '1') THEN RAISE EXCEPTION 'no'; END IF;", ["coalesced"]],
    ["IF NOT (coalesce(btrim(current_setting('app.x', true)), '') = '1') THEN RAISE EXCEPTION 'no'; END IF;", ["coalesced"]],
    ["IF current_setting('app.x', true) IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'no'; END IF;", ["distinct"]],
    ["-- IF NOT (current_setting('app.x', true) = '1')\n  NULL;", []],
  ])("the reader: %s", (body, want) => expect(verdicts(body)).toEqual(want));
});
