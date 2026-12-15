/**
 * DEC-176 (Declutter deep audit 12-03): handover photos (porch photos of a seller's home, pickup, return, problem and
 * order-chat photos, PRIVATE declutter-handover bucket) were never cleaned up on a schedule. declutter_handover_photos_due
 * lists the orphans (no row names them after 24 hours) and a settled sale's photos (90 days, nothing open); the
 * declutter-photo-purge cron removes them through the Storage API, re-checking each batch first. Behaviour on a real
 * database: src/test/pglite/dec176HandoverPhotoPurge.pglite.mjs (3x; NEW_MIGRATION=skip red).
 *
 * @mutate supabase/migrations/20261215194308_dec176_declutter_handover_photo_purge.sql |     UNION SELECT h.missed_set_out_photo_path FROM public.declutter_handovers h\n |
 * @mutate supabase/migrations/20261215194308_dec176_declutter_handover_photo_purge.sql | AND (x.status = 'open' | AND (false
 * @mutate supabase/functions/_shared/declutterHandoverPhotoPurge.ts |     const batch = ((again.data ?? []) as { storage_path: string }[]).map((r) => r.storage_path); |     const batch = listed;
 * @mutate supabase/functions/declutter-photo-purge/index.ts |         const out = await purgeDeclutterHandoverPhotos(admin); |         const out = { due: 0, removed: 0, failures: [] as string[] };
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { STORAGE_REFERENCE_COLUMNS } from "../../scripts/lib/storageRefs.mjs";
import { purgeDeclutterHandoverPhotos, type HandoverPurgeClient } from "../../supabase/functions/_shared/declutterHandoverPhotoPurge";

const ROOT = resolve(process.cwd());
const MIG = resolve(ROOT, "supabase/migrations");
const FILE = "20261215194308_dec176_declutter_handover_photo_purge.sql";
const DEFS = effectiveDefs(MIG);
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const src = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8")).replace(/\s+/g, " ");

describe("DEC-176: handover photos are cleaned up on a schedule", () => {
  it("the due list reads every column that can hold a declutter-handover path (two-way with storageRefs)", () => {
    expect(DEFS.get("declutter_handover_photos_due")?.file).toBe(FILE);
    const body = flat("declutter_handover_photos_due");
    const wanted = (STORAGE_REFERENCE_COLUMNS as { table: string; column: string; array: boolean; bucket: string | null }[])
      .filter((c) => c.bucket === "declutter-handover");
    expect(wanted.length).toBeGreaterThan(10);
    const read = [...body.matchAll(/SELECT (unnest\()?[a-z]+\.([a-z_]+)\)?(?: AS p)? FROM public\.([a-z_]+) [a-z]+/g)]
      .map((m) => `${m[3]}.${m[2]}${m[1] ? "[]" : ""}`)
      .filter((s) => !s.startsWith("declutter_orders") && !s.startsWith("declutter_problems.status"));
    expect(new Set(read)).toEqual(new Set(wanted.map((c) => `${c.table}.${c.column}${c.array ? "[]" : ""}`)));
  });

  it("only the bucket's own shapes, 24 hours old, and a settled sale only with nothing open; service role only", () => {
    const body = flat("declutter_handover_photos_due");
    expect(body).toContain("WHERE o.bucket_id = 'declutter-handover'");
    expect(body).toContain("/declutter/(handover|problem|return|talk)/");
    expect(body).toContain("AND o.created_at <= now() - interval '24 hours'");
    expect(body).toContain("d.status IN ('handed_over', 'refunded') AND COALESCE(d.closed_at, d.handed_over_at) <= now() - interval '90 days'");
    expect(body).toContain("AND NOT public.declutter_problem_window_open(d.id)");
    expect(body).toContain("(x.status = 'open' OR");
    expect(body).toContain("r.status IN ('open', 'offered', 'returning', 'to_admin')");
    const file = blankSqlComments(readFileSync(resolve(MIG, FILE), "utf8")).replace(/\s+/g, " ");
    expect(file).toContain("REVOKE ALL ON FUNCTION public.declutter_handover_photos_due(integer, text[]) FROM PUBLIC, anon, authenticated;");
    expect(file).toContain("GRANT EXECUTE ON FUNCTION public.declutter_handover_photos_due(integer, text[]) TO service_role;");
  });

  it("the cron's run (never a member's own call) removes them, in its own try", () => {
    const fn = src("supabase/functions/declutter-photo-purge/index.ts");
    expect(fn).toMatch(/if \(seller === null\) \{ try \{ const out = await purgeDeclutterHandoverPhotos\(admin\);/);
    expect(fn).toContain("for (const f of out.failures) defects.record(`handover photos: ${f}`);");
  });

  function fakeClient(stillDue: (paths: string[]) => string[], removeError: string | null = null) {
    const removed: string[][] = [];
    const client: HandoverPurgeClient = {
      rpc: (fn, args) => {
        expect(fn).toBe("declutter_handover_photos_due");
        const paths = args.p_paths as string[] | undefined;
        const data = (paths ? stillDue(paths) : ["a", "b", "c"]).map((storage_path) => ({ storage_path }));
        return Promise.resolve({ data, error: null });
      },
      storage: {
        from: (bucket: string) => ({
          remove: (b: string[]) => {
            expect(bucket).toBe("declutter-handover");
            removed.push(b);
            return Promise.resolve({ error: removeError ? { message: removeError } : null });
          },
        }),
      },
    };
    return { client, removed };
  }

  it("removes only what is still due on the re-check", async () => {
    const { client, removed } = fakeClient((p) => p.filter((x) => x !== "b"));
    const out = await purgeDeclutterHandoverPhotos(client);
    expect(removed).toEqual([["a", "c"]]);
    expect(out).toEqual({ due: 3, removed: 2, failures: [] });
  });

  it("a Storage refusal is a failure, never counted as removed", async () => {
    const { client } = fakeClient((p) => p, "boom");
    const out = await purgeDeclutterHandoverPhotos(client);
    expect(out.removed).toBe(0);
    expect(out.failures).toEqual(["storage remove failed: boom"]);
  });
});
