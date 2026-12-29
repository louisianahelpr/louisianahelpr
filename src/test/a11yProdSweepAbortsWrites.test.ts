/**
 * THE PROD A11Y SWEEP CANNOT WRITE PROD (lead, 10-31).
 *
 * `npm run check:changed` runs the a11y-prod Playwright project from the
 * pre-push hook on every builder push, signed in as the shared test accounts
 * against PROD Supabase. Its specs only look at screens, but nothing stopped
 * the app's own boot-time writes (login_history on sign-in), a volatile RPC
 * or an edge function that sends email or a notice. Service workers were
 * blocked; writes were not. e2e/a11y-prod/abortProdWrites.ts now aborts, and
 * logs, every request that could write.
 *
 * The class, from the repo's own inventory: every browser context any spec
 * under e2e/a11y-prod creates goes through abortProdWrites (and no spec uses
 * Playwright's own unrouted `page`/`context` fixture), and the RPC allow-list
 * holds only functions whose NEWEST definition is STABLE or IMMUTABLE.
 * On 10-31 the derivation matched prod's pg_proc.provolatile for all 1439
 * functions the migrations define (0 allowed that prod has VOLATILE).
 *
 * @mutate e2e/a11y-prod/a11y-prod.spec.ts | await abortProdWrites(ctx, SUPABASE_URL, OUTPUT_DIR); |
 * @mutate e2e/a11y-prod/abortProdWrites.ts | if (m === "POST" && /^\/storage\/v1\/object\/sign\/[^/?#]+/.test(path)) return null; |
 * @mutate e2e/a11y-prod/abortProdWrites.ts | /^\/storage\/v1\/object\/sign\/[^/?#]+/ | /^\/storage\/v1\/object\/(upload\/)?sign\b/
 * @mutate e2e/a11y-prod/abortProdWrites.ts |   await ctx.route(SENTRY_INGEST, (route) => route.abort("blockedbyclient")); |
 * @mutate e2e/a11y-prod/readOnlyRpcs.ts | return m ? (m[1].toLowerCase() as Volatility) : "volatile"; | return m ? (m[1].toLowerCase() as Volatility) : "stable";
 * @mutate e2e/a11y-prod/readOnlyRpcs.ts | if (!def \|\| file < def.file \|\| (file === def.file && a.index < def.index)) continue; | if (!def) continue;
 * @mutate e2e/a11y-prod/readOnlyRpcs.ts |       out.set(a.name, a.volatility); |
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { READ_ONLY_FUNCTIONS, SENTRY_INGEST, writeVerdict } from "../../e2e/a11y-prod/abortProdWrites";
import { readOnlyRpcNames, rpcVolatility, volatilityAlters, volatilityOf } from "../../e2e/a11y-prod/readOnlyRpcs";

const DIR = join(process.cwd(), "e2e", "a11y-prod");
const specs = readdirSync(DIR).filter((f) => f.endsWith(".spec.ts"));
const code = (f: string) => blankComments(readFileSync(join(DIR, f), "utf8"));

describe("every a11y-prod browser context aborts prod writes", () => {
  it("finds the specs and their contexts (inventory floor)", () => {
    expect(specs.length).toBeGreaterThan(2);
    const contexts = specs.reduce((n, f) => n + (code(f).match(/\.newContext\s*\(/g) ?? []).length, 0);
    expect(contexts).toBeGreaterThan(2);
  });

  it.each(specs)("%s: each newContext is followed by abortProdWrites on that context", (f) => {
    const src = code(f);
    const made = [...src.matchAll(/const\s+(\w+)\s*=\s*await\s+\w+\.newContext\s*\(/g)];
    const bare = (src.match(/\.newContext\s*\(/g) ?? []).length;
    expect(made.length, `${f}: a newContext whose result is not held in a const cannot be routed`).toBe(bare);
    for (const m of made) {
      const after = src.slice(m.index!, m.index! + 600);
      expect(after, `${f}: context ${m[1]} is used before abortProdWrites(${m[1]}, ...)`).toMatch(
        new RegExp(`await\\s+abortProdWrites\\(\\s*${m[1]}\\s*,`),
      );
    }
  });

  it.each(specs)("%s: never uses Playwright's own (unrouted) page or context fixture", (f) => {
    expect(code(f)).not.toMatch(/async\s*\(\s*\{[^}]*\b(page|context)\b[^}]*\}/);
  });
});

describe("a swept page never reports to Sentry (lead 11-14)", () => {
  it("abortProdWrites aborts every Sentry ingest host", () => {
    const src = blankComments(readFileSync(join(DIR, "abortProdWrites.ts"), "utf8"));
    expect(src).toMatch(/await ctx\.route\(SENTRY_INGEST, \(route\) => route\.abort\("blockedbyclient"\)\);/);
    for (const u of ["https://o4511265714601984.ingest.us.sentry.io/api/4511270677250048/envelope/", "https://o1.ingest.sentry.io/api/1/store/", "https://sentry.io/x"]) {
      expect(SENTRY_INGEST.test(u), u).toBe(true);
    }
    for (const u of ["https://fncmgoasalhdgfwzhsqa.supabase.co/rest/v1/jobs", "https://notsentry.io.example.com/", "https://www.louisianahelpr.com/sentry.io/"]) {
      expect(SENTRY_INGEST.test(u), u).toBe(false);
    }
  });
});

describe("writeVerdict lets through only what cannot write", () => {
  const rpcs = new Set(["get_reads_only"]);
  it.each([
    ["GET", "/rest/v1/jobs?select=id"],
    ["HEAD", "/rest/v1/jobs"],
    ["GET", "/storage/v1/object/public/a/b.png"],
    ["POST", "/auth/v1/token?grant_type=refresh_token"],
    ["POST", "/rest/v1/rpc/get_reads_only"],
    // Signing a READ url writes nothing (#2375: the inbox's thumbs; aborted, /messages showed a load failure).
    ["POST", "/storage/v1/object/sign/message-attachments"],
    ["POST", "/storage/v1/object/sign/message-attachments/job/sender/a.png"],
  ])("allows %s %s", (m, p) => expect(writeVerdict(m, p, rpcs)).toBeNull());
  it.each([
    ["POST", "/rest/v1/login_history"], // the boot-time write measured on 10-31
    ["PATCH", "/rest/v1/profiles?id=eq.x"],
    ["DELETE", "/rest/v1/notifications?id=eq.x"],
    ["PUT", "/rest/v1/saved_searches"],
    ["POST", "/rest/v1/rpc/mark_everything_read"],
    ["POST", "/storage/v1/object/avatars/x.png"],
    ["POST", "/storage/v1/object/upload/sign/avatars/x.png"], // a signed UPLOAD url is a write
    ["POST", "/storage/v1/object/sign"],
    ["PUT", "/auth/v1/user"],
    ["POST", "/auth/v1/logout"],
    ["POST", "/graphql/v1"],
    ["GET", "/functions/v1/send-email"],
    ["POST", "/functions/v1/notify"],
  ])("aborts %s %s", (m, p) => expect(writeVerdict(m, p, rpcs)).not.toBeNull());
  it("keeps the edge-function allow-list short and named", () => {
    expect(READ_ONLY_FUNCTIONS.size).toBeLessThan(6);
  });
});

describe("the RPC allow-list is the STABLE/IMMUTABLE set, from the newest definition", () => {
  const tmp = mkdtempSync(join(tmpdir(), "rpcvol-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));
  const write = (name: string, sql: string) => writeFileSync(join(tmp, name), sql);
  write(
    "20260101000000_a.sql",
    `create function public.was_stable() returns int language sql stable as $$ select 1 $$;
     create function public.reads() returns int language plpgsql stable as $fn$ begin return 1; end $fn$;
     create function public.pure(x int) returns int language sql immutable as $body$ select x $body$;
     create function public.says_stable() returns void language plpgsql as $$ begin -- stable order
       perform 'immutable'; insert into t values (1); end $$;
     create function public.dropped() returns int language sql stable as $$ select 1 $$;`,
  );
  write(
    "20260102000000_b.sql",
    `create or replace function public.was_stable() returns int language plpgsql as $$ begin insert into t values (1); return 1; end $$;
     drop function if exists public.dropped();`,
  );

  it("drops a function redefined VOLATILE, keeps STABLE/IMMUTABLE, ignores words in the body", () => {
    expect([...readOnlyRpcNames(tmp)].sort()).toEqual(["pure", "reads"]);
    expect(rpcVolatility(tmp).get("was_stable")).toBe("volatile");
    expect(rpcVolatility(tmp).get("says_stable")).toBe("volatile");
  });

  it("reads VOLATILE when no keyword is given (Postgres's default)", () => {
    expect(volatilityOf("create function f() returns int language sql as $$ select 1 $$;")).toBe("volatile");
  });

  it("the real tree: a floor of read-only RPCs, and none of them redefined VOLATILE", () => {
    const vol = rpcVolatility();
    const ro = readOnlyRpcNames();
    expect(ro.size).toBeGreaterThan(400);
    for (const n of ro) expect(vol.get(n), n).not.toBe("volatile");
    // Replays every migration once: seconds, more on a busy runner.
  }, 60_000);

  it("reads ALTER FUNCTION ... STABLE|VOLATILE in order: a later CREATE undoes it, another overload's never opens a function", () => {
    const dir = mkdtempSync(join(tmpdir(), "rpcalter-"));
    try {
      const fn = (n: string, args = "") => `create or replace function public.${n}(${args}) returns int language sql as $$ select 1 $$;`;
      writeFileSync(join(dir, "20260101000000_a.sql"), [fn("opened", "a uuid, b date"), fn("restated"), fn("overload", "a int"), fn("commented"), fn("same_file_undone"),
        "create function public.closed() returns int language sql stable as $$ select 1 $$;",
        "alter function public.same_file_undone() stable;", fn("same_file_undone")].join("\n"));
      writeFileSync(join(dir, "20260102000000_b.sql"), `do $do$ begin alter function public.opened(uuid, date) stable; end $do$;
        alter function public.restated() stable; alter function public.overload(int, int) stable; alter function public.closed() volatile;
        -- alter function public.commented() stable;`);
      writeFileSync(join(dir, "20260103000000_c.sql"), fn("restated"));
      expect([...readOnlyRpcNames(dir)]).toEqual(["opened"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("every ALTER FUNCTION that changes volatility is in the one shape the parser reads", () => {
    const mig = join(process.cwd(), "supabase", "migrations");
    let read = 0;
    const missed: string[] = [];
    for (const f of readdirSync(mig).filter((n) => n.endsWith(".sql"))) {
      const sql = readFileSync(join(mig, f), "utf8");
      const all = blankSqlComments(sql).match(/alter\s+function[^;]*\b(stable|immutable|volatile)\b/gi)?.length ?? 0;
      const parsed = volatilityAlters(sql).length;
      read += parsed;
      if (all !== parsed) missed.push(`${f}: ${all} written, ${parsed} read`);
    }
    expect(missed).toEqual([]);
    expect(read).toBeGreaterThan(0);
    expect(rpcVolatility().get("get_helper_earnings_export")).toBe("stable");
  }, 60_000);
});
