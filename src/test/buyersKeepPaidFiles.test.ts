/**
 * SHO-363 / SHO-477 (owner 2026-12-22): "Buyers keep files they paid for even if the shop closes." Removing a file from
 * a listing, or deleting the seller's account, must not erase bytes a paid order still names.
 * The database half is proved by src/test/pglite/shopsMoneyRules.pglite.mjs (ONLY=SHO-363).
 *
 * @mutate supabase/functions/_shared/accountPurge.ts | bucket === "shop-digital" ? paths.filter((p) => !keepDownloads?.has(p)) | bucket === "shop-digital" ? paths
 * @mutate supabase/functions/_shared/accountPurge.ts |       targets.push({ bucket, paths: kept(bucket, await listAllObjects(admin, bucket, userId)) }); |       targets.push({ bucket, paths: await listAllObjects(admin, bucket, userId) });
 * @mutate supabase/functions/_shared/accountPurge.ts |  && !(b === "shop-digital" && keepDownloads === null)); | );
 * @mutate supabase/migrations/20261222200305_sho363_477_buyers_keep_paid_files.sql | CREATE TRIGGER shop_order_keep_digital_files | CREATE TRIGGER shop_order_keep_digital_files_off
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { IDENTITY_BUCKETS } from "../../supabase/functions/_shared/purgeBuckets";

type Step = { step: string; ok: boolean };
/** Loaded at run time: accountPurge is server (Deno) code, which the app's type check does not compile. */
const { collectSoldDownloads, purgeIdentityStorage } = (await import(
  /* @vite-ignore */ new URL("../../supabase/functions/_shared/accountPurge.ts", import.meta.url).pathname
)) as {
  collectSoldDownloads: (admin: unknown, userId: string, steps: Step[]) => Promise<Set<string> | null>;
  purgeIdentityStorage: (admin: unknown, userId: string, steps: Step[], paths: unknown[], skip: Set<string>, keep: Set<string> | null) => Promise<boolean>;
};

const PURGED = [...IDENTITY_BUCKETS, "job-photos", "shop-photos-held"];

const U = "00000000-0000-4000-8000-000000000001";
const sold = `${U}/item/sold.pdf`;
const spare = `${U}/item/spare.pdf`;

/** A storage fake with folders, like Supabase's: list() answers one level, remove() takes exact paths. */
function fake(files: Record<string, string[]>, rpc: { data: unknown; error: { code?: string; message: string } | null }) {
  const removed: string[] = [];
  const admin = {
    rpc: async () => rpc,
    from: () => { throw new Error("no table read expected"); },
    storage: {
      listBuckets: async () => ({ data: PURGED.map((id) => ({ id, name: id })), error: null }),
      from: (bucket: string) => ({
        list: async (dir: string) => {
          const under = (files[bucket] ?? []).filter((p) => p.startsWith(`${dir}/`)).map((p) => p.slice(dir.length + 1));
          const names = [...new Set(under.map((p) => p.split("/")[0]))];
          return { data: names.map((name) => ({ name, id: under.includes(name) ? name : null })), error: null };
        },
        remove: async (paths: string[]) => {
          files[bucket] = (files[bucket] ?? []).filter((p) => !paths.includes(p));
          removed.push(...paths);
          return { data: paths.map((name) => ({ name })), error: null };
        },
      }),
    },
  };
  return { admin: admin as unknown, removed, files };
}

describe("a closed shop's paid downloads stay with their buyers", () => {
  it("erases the unsold file and keeps the sold one, and calls that clean", async () => {
    const f = fake({ "shop-digital": [sold, spare] }, { data: [sold], error: null });
    const steps: Step[] = [];
    const keep = await collectSoldDownloads(f.admin, U, steps);
    const ok = await purgeIdentityStorage(f.admin, U, steps, [], new Set(), keep);
    expect(f.files["shop-digital"]).toEqual([sold]);
    expect(f.removed).toEqual([spare]);
    expect(ok, JSON.stringify(steps)).toBe(true);
  });

  it("when the paid list cannot be read, nothing in that bucket is erased and the deletion is retried", async () => {
    const f = fake({ "shop-digital": [sold, spare], avatars: [`${U}/a.jpg`] }, { data: null, error: { code: "57014", message: "timeout" } });
    const steps: Step[] = [];
    const keep = await collectSoldDownloads(f.admin, U, steps);
    expect(keep).toBeNull();
    const ok = await purgeIdentityStorage(f.admin, U, steps, [], new Set(), keep);
    expect(ok).toBe(false);
    expect(f.files["shop-digital"]).toEqual([sold, spare]);
    expect(f.files["shop-digital"]).toHaveLength(2);
    expect(f.files.avatars).toEqual([]);
  });

  it("the paid files are written down the moment the money is taken", () => {
    const sql = readFileSync("supabase/migrations/20261222200305_sho363_477_buyers_keep_paid_files.sql", "utf8").replace(/\s+/g, " ");
    expect(sql).toMatch(/CREATE TRIGGER shop_order_keep_digital_files AFTER INSERT OR UPDATE OF captured_at ON public\.shop_orders/);
  });
});
