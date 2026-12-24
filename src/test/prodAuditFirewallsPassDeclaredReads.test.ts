/**
 * The prod-audit write firewalls let the app's own READS through, and only reads.
 *
 * PostgREST answers every `supabase.rpc()` with a POST, so a firewall that knows reads by name prefix refused reads
 * that screens need (nightly #2245, 2026-12): healthy pages sat on skeletons and were filed as broken. The press gate's rule
 * (scripts/audit/declaredReadRpcs.mjs: every definition STABLE or IMMUTABLE) is now shared by every firewall.
 *
 * A STABLE function may still CALL a VOLATILE one that writes, so the declaration alone is not proof. The third test
 * follows the calls through the migrations for every declared read the app names. Limits: it reads the migrations, not
 * prod, and cannot see an EXECUTE of a variable.
 *
 * The last test ties the messy-input selectors that went stale the same month to the app source that owns them.
 *
 * @mutate e2e/prod-audit/harness.ts | \|\| isDeclaredReadRpcPath(pathname))) return | )) return
 * @mutate e2e/prod-audit/admin-chrome.spec.ts | isDeclaredReadRpcPath(new URL(req.url()).pathname) \|\| |
 * @mutate scripts/audit/declaredReadRpcs.mjs | if (/\bSTABLE\b/i.test(header)) return "s"; | if (/\bSTABLE\b/i.test(header)) return "v";
 * @mutate scripts/audit/declaredReadRpcs.mjs |   return "v"; |   return "s";
 * @mutate src/lib/i18n/enSellForm.ts | "sf.fillMyself": "Fill it in myself" | "sf.fillMyself": "Type it myself"
 * @mutate src/components/ui/SearchIconButton.tsx | data-search-icon="" | data-find-icon=""
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { join, resolve } from "node:path";
import { declaredReadRpcSet, isDeclaredReadRpcPath } from "../../scripts/audit/declaredReadRpcs.mjs";
import { enPostJob } from "@/lib/i18n/enPostJob";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { SEARCH_TRIGGER } from "../../e2e/prod-audit/searchTrigger";

const ROOT = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const SCREEN_READS = [
  "shops_my_talks", "declutter_my_order_talks", "declutter_my_refund_todos", "my_badge_reads", "public_profile_by_handle",
  "handle_for_user", "helpr_tasks_open_near", "sms_phone_prompt_due", "declutter_job_origin", "declutter_visible_reviews",
  "declutter_seller_sold_count", "declutter_seller_away_until", "declutter_my_refunded_cents", "declutter_my_paid_cents",
  "feature_switches_for_me", "declutter_admin_open_problems", "declutter_admin_flagged_sales", "shops_admin_paperwork",
  "rentals_admin_listings",
];

const WRITES =
  /\binsert\s+into\b|\bupdate\s+(?:only\s+)?(?:public\.)?[a-z_]+\s+(?:as\s+)?(?:[a-z]+\s+)?set\b|\bdelete\s+from\b|net\.http_|nextval\s*\(|\btruncate\b|dblink|pg_notify|set_config|\bexecute\s+(?:format|')/i;

/** Every function's bodies from every migration, comments dropped, all definitions joined. */
function functionBodies(sources: string[]): Map<string, string> {
  const bodies = new Map<string, string>();
  for (const sql of sources) {
    for (const m of sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?"?([a-z0-9_]+)"?\s*\(/gi)) {
      const from = sql.slice(m.index);
      const quote = /\bAS\s+(\$\w*\$|')/i.exec(from);
      const end = quote ? from.indexOf(quote[1], quote.index + quote[0].length) : from.indexOf(";");
      const body = from.slice(quote ? quote.index : 0, end < 0 ? undefined : end).replace(/--[^\n]*/g, "");
      const name = m[1].toLowerCase();
      bodies.set(name, `${bodies.get(name) ?? ""}\n${body}`);
    }
  }
  return bodies;
}

/** The chain from `name` to a function that is not a declared read and whose body writes, or null. */
function pathToWrite(name: string, bodies: Map<string, string>, reads: ReadonlySet<string>, seen = new Set<string>()): string[] | null {
  for (const m of (bodies.get(name) ?? "").matchAll(/\b([a-z0-9_]+)\s*\(/gi)) {
    const callee = m[1].toLowerCase();
    if (callee === name || seen.has(callee) || !bodies.has(callee)) continue;
    seen.add(callee);
    if (!reads.has(callee) && WRITES.test(bodies.get(callee) ?? "")) return [callee];
    const deeper = pathToWrite(callee, bodies, reads, seen);
    if (deeper) return [callee, ...deeper];
  }
  return null;
}

function appQuotedNames(dir: string, out = new Set<string>()): Set<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "test") appQuotedNames(p, out);
    } else if (/\.tsx?$/.test(entry.name) && entry.name !== "types.ts") {
      for (const m of readFileSync(p, "utf8").matchAll(/["'`]([a-z][a-z0-9_]{4,})["'`]/g)) out.add(m[1]);
    }
  }
  return out;
}

describe("prod-audit write firewalls and the app's reads", () => {
  it("every firewall consults the declared-read rule", () => {
    const dir = join(ROOT, "e2e/prod-audit");
    const firewalls = readdirSync(dir)
      .filter((f) => f.endsWith(".ts"))
      .map((f) => ({ f, src: readFileSync(join(dir, f), "utf8") }))
      .filter(({ src }) => /route\(`\$\{SUPABASE_URL\}\/\*\*`/.test(src) && /route\.abort\("blockedbyclient"\)/.test(src));
    expect(firewalls.length, "the firewall scan found too few files").toBeGreaterThanOrEqual(4);
    expect(firewalls.filter(({ src }) => !/isDeclaredReadRpcPath\(/.test(src)).map(({ f }) => f)).toEqual([]);
  });

  it("passes the 19 screen reads the nightly refused, and still refuses writes", () => {
    const passes = (n: string) => isDeclaredReadRpcPath(`/rest/v1/rpc/${n}`);
    expect(SCREEN_READS).toHaveLength(19);
    expect(SCREEN_READS.filter((n) => !passes(n))).toEqual([]);
    expect(["record_job_view", "record_profile_view", "declutter_set_watch"].filter(passes)).toEqual([]);
  });

  it("no declared read the app names calls through to a function that writes", () => {
    const dir = join(ROOT, "supabase/migrations");
    const bodies = functionBodies(readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(join(dir, f), "utf8")));
    const named = appQuotedNames(join(ROOT, "src"));
    const reads = declaredReadRpcSet();
    const used = [...reads].filter((n) => named.has(n));
    expect(used.length, "the app names too few declared reads; the scan is broken").toBeGreaterThan(100);
    expect(used.map((n) => [n, pathToWrite(n, bodies, reads)] as const).filter(([, p]) => p).map(([n, p]) => `${n} -> ${p?.join(" -> ")}`)).toEqual([]);
  });

  it("the call follower can find a write (fixture)", () => {
    const bodies = functionBodies([
      "CREATE FUNCTION public.reads_it() RETURNS int LANGUAGE sql STABLE AS $$ select middle() $$;",
      "CREATE FUNCTION public.middle() RETURNS int LANGUAGE sql STABLE AS $$ select logs_it() $$;",
      "CREATE FUNCTION public.logs_it() RETURNS int LANGUAGE sql AS $$ insert into t values (1) returning 1 $$;",
    ]);
    expect(pathToWrite("reads_it", bodies, new Set(["reads_it", "middle"]))).toEqual(["middle", "logs_it"]);
  });

  it("messy-input opens forms by the names the app draws", () => {
    const forms = read("e2e/prod-audit/messyInputForms.ts");
    expect(forms).toContain("/^fill it in myself$/i");
    expect(enSellForm["sf.fillMyself"]).toMatch(/^fill it in myself$/i);
    expect(forms).toContain("/^describe it in your own words/i");
    expect(enPostJob["postJob.describeAi"]).toMatch(/^describe it in your own words/i);
    expect(SEARCH_TRIGGER).toContain("[data-search-icon]");
    expect(read("src/components/ui/SearchIconButton.tsx")).toContain("data-search-icon=");
    expect(forms).toContain("#reports-show-test");
    expect(read("src/components/admin/AdminReports.tsx")).toContain('id="reports-show-test"');
    expect(read("src/components/admin/AdminUsers.tsx")).toContain('searchParams.get("user")');
  });
});
