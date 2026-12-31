/**
 * Q2912, first half: a guest's or member's crash report is saved at a fixed size, and is always saved. Behaviour, on
 * every migration with the real triggers: src/test/pglite/errorLogRowSize.pglite.mjs (measured 2026-12-31: 31 checks
 * pass, 25 of them FAIL without the migration). This guard holds the rule in the newest definition, and reads the table's
 * own columns, so a new text or jsonb column cannot arrive without a limit.
 *
 * @mutate supabase/migrations/20261231054608_error_log_rows_have_a_size.sql | v_stack_chars      CONSTANT int := 8000; | v_stack_chars      CONSTANT int := 3000;
 * @mutate supabase/migrations/20261231054608_error_log_rows_have_a_size.sql | v_context_bytes    CONSTANT int := 8000; | v_context_bytes    CONSTANT int := 8000000;
 * @mutate supabase/migrations/20261231054608_error_log_rows_have_a_size.sql | NEW.url := left(NEW.url, v_url_chars); | NULL;
 * @mutate supabase/migrations/20261231054608_error_log_rows_have_a_size.sql | v_cut := v_cut \|\| 'message'::text; | RETURN NULL;
 * @mutate supabase/migrations/20261231054608_error_log_rows_have_a_size.sql | CREATE TRIGGER trg_error_logs_00_stamp_size | CREATE TRIGGER trg_error_logs_02_size
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs, migrationFiles } from "./helpers/effectiveFunctionDefs";

const ROOT = resolve(__dirname, "../..");
const MIG = join(ROOT, "supabase/migrations");
const code = migrationFiles(MIG).map((name) => blankSqlComments(readFileSync(join(MIG, name), "utf8"))).join("\n");
const rule = blankSqlComments(effectiveDefs(MIG).get("shorten_client_error_log")?.stmt ?? "").replace(/\s+/g, " ");
const limit = (name: string) => Number(rule.match(new RegExp(String.raw`\b${name} CONSTANT int := (\d+);`))?.[1]);

describe("Q2912: a saved crash report has a size", () => {
  it("every text or jsonb column a visitor can fill is shortened", () => {
    const table = code.match(/CREATE TABLE IF NOT EXISTS public\.error_logs \(([\s\S]*?)\n\);/)?.[1] ?? "";
    const columns = [...table.matchAll(/^\s*(\w+) (?:TEXT|JSONB)\b/gim)].map((m) => m[1]);
    for (const m of code.matchAll(/ALTER TABLE (?:ONLY )?(?:public\.)?error_logs\b([^;]*);/gi)) {
      for (const c of m[1].matchAll(/ADD COLUMN (?:IF NOT EXISTS )?(\w+) (?:text|jsonb)\b/gi)) columns.push(c[1]);
    }
    expect(columns.length, "the scan lost the table").toBeGreaterThan(6);
    // severity has a CHECK of four words.
    const open = columns.filter((c) => c !== "severity" && !new RegExp(String.raw`NEW\.${c} := (?:left|jsonb_build_object)\(|INTO NEW\.${c} FROM`).test(rule));
    expect(open, "give this column a size in shorten_client_error_log").toEqual([]);
  });

  it("the limits hold one row under 50,000, and never cut what the app itself sends", () => {
    const app = blankComments(readFileSync(join(ROOT, "src/lib/errorLogger.ts"), "utf8"));
    const sends = (name: string) => Number(app.match(new RegExp(String.raw`const ${name} = (\d+);`))?.[1]);
    for (const [ours, theirs] of [["v_message_chars", "MESSAGE_MAX_CHARS"], ["v_stack_chars", "STACK_MAX_CHARS"], ["v_url_chars", "URL_MAX_CHARS"], ["v_user_agent_chars", "USER_AGENT_MAX_CHARS"]]) {
      expect(sends(theirs), theirs).toBeGreaterThan(0);
      expect(limit(ours), `${ours} cuts reports the app sends whole`).toBeGreaterThanOrEqual(sends(theirs));
    }
    // Prod, read 2026-12-31: the largest context was 1,553 bytes and the largest tags 250.
    expect(limit("v_context_bytes")).toBeGreaterThan(1553 * 4);
    expect(limit("v_tags_bytes")).toBeGreaterThan(250 * 4);
    const all = ["v_message_chars", "v_stack_chars", "v_url_chars", "v_user_agent_chars", "v_context_bytes", "v_tags_bytes"].map(limit);
    expect(all.reduce((a, b) => a + b, 0)).toBeLessThan(50_000);
  });

  it("a row is never dropped or refused for its size, and our own servers' rows are left alone", () => {
    expect(rule).toMatch(/BEGIN IF coalesce\(NEW\.tags ->> 'origin', ''\) <> 'client' THEN RETURN NEW; END IF;/);
    expect(rule).not.toMatch(/RETURN NULL|RAISE/i);
    expect(rule).toContain("jsonb_set(NEW.tags, '{shortened}'");
  });

  it("it runs right after the origin stamp, before every trigger that reads the text", () => {
    const live = new Map<string, string>();
    for (const m of code.matchAll(/\b(CREATE|DROP)\s+TRIGGER\s+(?:IF\s+EXISTS\s+)?(\w+)\s+([^;]*?\bON\s+(?:public\.)?error_logs\b[^;]*);/gi)) {
      if (m[1].toUpperCase() === "DROP") live.delete(m[2]);
      else live.set(m[2], m[3]);
    }
    const before = [...live].filter(([, t]) => /BEFORE\s+INSERT/i.test(t)).map(([n]) => n).sort((a, b) => (a < b ? -1 : 1));
    expect(before.length).toBeGreaterThan(4);
    expect(before.slice(0, 2)).toEqual(["trg_error_logs_00_stamp_origin", "trg_error_logs_00_stamp_size"]);
    expect(live.get("trg_error_logs_00_stamp_size")).toMatch(/EXECUTE FUNCTION public\.shorten_client_error_log\(\)/);
  });
});
