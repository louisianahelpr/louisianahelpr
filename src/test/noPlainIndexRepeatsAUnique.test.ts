// @mutate supabase/migrations/20261225050705_drop_four_duplicate_indexes.sql | DROP INDEX IF EXISTS public.idx_suppressed_emails_email; | SELECT 1;
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { readdirSync } from "./helpers/trackedFiles";

/**
 * A UNIQUE constraint or unique index already serves every lookup a plain index
 * on the same columns would, so the plain one is only write cost.
 *
 * Original bug: idx_profiles_user_id, idx_suppressed_emails_email and
 * idx_recurring_releases_parent each repeated a unique one. A fourth,
 * gift_cards_payment_intent_idx, was in prod but in no migration, so files
 * alone cannot show it.
 */
const DIR = resolve(__dirname, "../../supabase/migrations");
type Index = { table: string; key: string; unique: boolean };

/** The text inside the parenthesis opening at `open`, and the offset after it. */
function parens(sql: string, open: number): [string, number] {
  let depth = 0;
  for (let i = open; i < sql.length; i++) {
    if (sql[i] === "(") depth++;
    else if (sql[i] === ")" && --depth === 0) return [sql.slice(open + 1, i), i + 1];
  }
  return [sql.slice(open + 1), sql.length];
}

function splitTop(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === "(") depth++;
    else if (list[i] === ")") depth--;
    else if (list[i] === "," && depth === 0) { out.push(list.slice(from, i)); from = i + 1; }
  }
  return [...out, list.slice(from)].map((s) => s.trim()).filter(Boolean);
}

const norm = (s: string) => s.toLowerCase().replace(/"/g, "").replace(/\s+asc\b/g, "").replace(/\s+/g, " ").trim();
const colsKey = (cols: string, where = "") => `${splitTop(cols).map(norm).join(",")}|${norm(where)}`;
const Q = String.raw`(?:"?public"?\.)?"?(\w+)"?`;

/** Index name -> what it covers, after replaying the files in order (literal SQL only). */
function replay(sqls: string[]): Map<string, Index> {
  const live = new Map<string, Index>();
  const put = (name: string, table: string, cols: string, unique: boolean, where = "") => {
    if (!live.has(name)) live.set(name, { table, key: colsKey(cols, where), unique });
  };
  const constraints = (table: string, body: string) => {
    for (const part of splitTop(body)) {
      const t = /^(?:ADD\s+)?(?:CONSTRAINT\s+"?(\w+)"?\s+)?(UNIQUE|PRIMARY\s+KEY)\s*\(/i.exec(part);
      if (t) {
        const [cols] = parens(part, t[0].length - 1);
        const pk = /^p/i.test(t[2]);
        put(t[1]?.toLowerCase() ?? (pk ? `${table}_pkey` : `${table}_${splitTop(cols).map(norm).join("_")}_key`), table, cols, true);
        continue;
      }
      const c = /^(?:ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?)?"?(\w+)"?\s+\w/i.exec(part);
      if (!c || /^(constraint|check|foreign|exclude|like|add|drop|alter)$/i.test(c[1])) continue;
      if (/\bPRIMARY\s+KEY\b/i.test(part)) put(`${table}_pkey`, table, c[1], true);
      else if (/\bUNIQUE\b/i.test(part)) put(`${table}_${c[1].toLowerCase()}_key`, table, c[1], true);
    }
  };
  for (const raw of sqls) {
    const sql = blankSqlComments(raw);
    const events: [number, () => void][] = [];
    const on = (re: string, f: (m: RegExpMatchArray) => void) => {
      for (const m of sql.matchAll(new RegExp(re, "gi"))) events.push([m.index ?? 0, () => f(m)]);
    };
    const dropTable = (t: string) => { for (const [n, i] of live) if (i.table === t) live.delete(n); };
    on(String.raw`\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?${Q}\s*\(`, (m) =>
      constraints(m[1].toLowerCase(), parens(sql, m.index! + m[0].length - 1)[0]));
    on(String.raw`\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?${Q}\s+([^;]*)`, (m) => {
      const table = m[1].toLowerCase();
      for (const d of m[2].matchAll(/\bDROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?"?(\w+)"?/gi)) live.delete(d[1].toLowerCase());
      for (const d of m[2].matchAll(/\bDROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?"?(\w+)"?/gi)) {
        for (const [n, i] of live) if (i.table === table && new RegExp(`\\b${d[1]}\\b`, "i").test(i.key)) live.delete(n);
      }
      if (/^ADD\b/i.test(m[2]) || /,\s*ADD\b/i.test(m[2])) constraints(table, m[2]);
    });
    on(String.raw`\bCREATE\s+(UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)"?\s+ON\s+(?:ONLY\s+)?${Q}\s*(?:USING\s+(\w+)\s*)?\(`, (m) => {
      if (m[4] && !/^btree$/i.test(m[4])) return;
      const [cols, end] = parens(sql, m.index! + m[0].length - 1);
      const tail = sql.slice(end, sql.indexOf(";", end) < 0 ? undefined : sql.indexOf(";", end));
      if (/\bINCLUDE\s*\(/i.test(tail)) return;
      put(m[2].toLowerCase(), m[3].toLowerCase(), cols, !!m[1], /\bWHERE\b([\s\S]*)/i.exec(tail)?.[1] ?? "");
    });
    on(String.raw`\bDROP\s+INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+EXISTS\s+)?([^;']+)`, (m) => {
      for (const p of m[1].split(",")) { const n = /^\s*(?:"?\w+"?\.)?"?(\w+)"?/.exec(p); if (n) live.delete(n[1].toLowerCase()); }
    });
    on(String.raw`\bALTER\s+INDEX\s+(?:IF\s+EXISTS\s+)?${Q}\s+RENAME\s+TO\s+"?(\w+)"?`, (m) => {
      const i = live.get(m[1].toLowerCase());
      if (i) { live.delete(m[1].toLowerCase()); live.set(m[2].toLowerCase(), i); }
    });
    on(String.raw`(?<!PUBLICATION\s+"?\w+"?\s+)\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?${Q}`, (m) => dropTable(m[1].toLowerCase()));
    events.sort((a, b) => a[0] - b[0]).forEach(([, f]) => f());
  }
  return live;
}

/** "plain repeats unique" for each plain index a unique one on the same table and columns already covers. */
function repeats(live: Map<string, Index>): string[] {
  const all = [...live];
  return all
    .filter(([, i]) => !i.unique)
    .flatMap(([n, i]) => {
      const u = all.find(([, o]) => o.unique && o.table === i.table && o.key === i.key);
      return u ? [`${n} repeats ${u[0]}`] : [];
    })
    .sort();
}

const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
const read = (list: string[]) => list.map((f) => readFileSync(join(DIR, f), "utf8"));

describe("no plain index repeats a unique one", () => {
  it("the migrations leave none", () => {
    const live = replay(read(files));
    // Inventory floor: both kinds are really being read.
    expect([...live.values()].filter((i) => i.unique).length).toBeGreaterThan(100);
    expect([...live.values()].filter((i) => !i.unique).length).toBeGreaterThan(100);
    // FIX: drop the plain one in a new migration; the unique index serves its lookups.
    expect(repeats(live)).toEqual([]);
  });

  it("goes red on the originals", () => {
    const found = repeats(replay(read(files.filter((f) => f < "20261225050705"))));
    for (const n of ["idx_profiles_user_id", "idx_suppressed_emails_email", "idx_recurring_releases_parent"]) {
      expect(found.some((r) => r.startsWith(`${n} repeats `)), n).toBe(true);
    }
  });

  it("a different predicate, column order or dropped unique is not a repeat", () => {
    const base = "CREATE TABLE public.t (id uuid PRIMARY KEY, a text UNIQUE, b text, UNIQUE (a, b));";
    expect(repeats(replay([`${base} CREATE INDEX i ON public.t USING btree (a);`]))).toEqual(["i repeats t_a_key"]);
    expect(repeats(replay([`${base} CREATE INDEX i ON t (a, b);`]))).toEqual(["i repeats t_a_b_key"]);
    expect(repeats(replay([`${base} CREATE INDEX i ON t (b, a); CREATE INDEX j ON t (a) WHERE b IS NULL;`]))).toEqual([]);
    expect(repeats(replay([base, "CREATE INDEX i ON t (a); ALTER TABLE t DROP CONSTRAINT t_a_key;"]))).toEqual([]);
  });
});
