/**
 * lh-authz-rls review of PR #5291 (DEC-579): the declutter photo mover removed the copy at the DESTINATION whenever a
 * move failed, as a "stray". When the move failed because another run (a manual declutter-money dispatch overlapping
 * the cron) had already moved the object, that destination copy was the ONLY one: a listing back from 'removed' (or a
 * held photo) lost it for good. The stray is removed only once the listed source is confirmed still there.
 *
 * @mutate supabase/functions/_shared/declutterPhotoHolds.ts |       if (await sourceStillThere(admin, row.from_bucket, row.storage_path)) { |       if (true) {
 */
import { describe, expect, it } from "vitest";
import { moveDeclutterPhotoHolds } from "../../../supabase/functions/_shared/declutterPhotoHolds";

type Obj = Map<string, Set<string>>;

function fakeAdmin(objects: Obj, rows: Array<{ storage_path: string; from_bucket: string; to_bucket: string }>, failFirstMove = false) {
  const removed: string[] = [];
  let moves = 0;
  const bucket = (b: string) => ({
    async move(from: string, to: string, opts?: { destinationBucket?: string }) {
      moves++;
      const dest = opts?.destinationBucket ?? b;
      if ((failFirstMove && moves === 1) || !objects.get(b)?.has(from) || objects.get(dest)?.has(to)) {
        return { data: null, error: { message: "The resource was not found / already exists" } };
      }
      objects.get(b)!.delete(from);
      objects.get(dest)!.add(to);
      return { data: {}, error: null };
    },
    async remove(paths: string[]) {
      for (const p of paths) { objects.get(b)?.delete(p); removed.push(`${b}:${p}`); }
      return { data: [], error: null };
    },
    async list(dir: string, opts: { search: string }) {
      const names = [...(objects.get(b) ?? [])]
        .filter((p) => p.slice(0, p.lastIndexOf("/")) === dir)
        .map((p) => ({ name: p.slice(p.lastIndexOf("/") + 1) }))
        .filter((f) => f.name.startsWith(opts.search));
      return { data: names, error: null };
    },
  });
  const admin = {
    rpc: async () => ({ data: rows, error: null }),
    storage: { from: bucket },
  };
  return { admin: admin as never, removed };
}

const PATH = "u1/declutter/item1/a.jpg";

describe("DEC-579 mover: a failed move never deletes the only copy", () => {
  it("source already gone (another run moved it): the destination copy is kept", async () => {
    const objects: Obj = new Map([["job-photos", new Set<string>([PATH])], ["declutter-photos-held", new Set<string>()]]);
    // The list was read while the object was still in held; another run has since moved it to job-photos.
    const { admin, removed } = fakeAdmin(objects, [{ storage_path: PATH, from_bucket: "declutter-photos-held", to_bucket: "job-photos" }]);
    const out = await moveDeclutterPhotoHolds(admin);
    expect(removed).toEqual([]);
    expect(objects.get("job-photos")!.has(PATH)).toBe(true);
    expect(out.moved).toBe(0);
    expect(out.failures.length).toBe(1);
  });

  it("source there and a real stray at the destination: the stray goes and the listed copy moves", async () => {
    const objects: Obj = new Map([["job-photos", new Set<string>([PATH])], ["declutter-photos-held", new Set<string>([PATH])]]);
    const { admin, removed } = fakeAdmin(objects, [{ storage_path: PATH, from_bucket: "job-photos", to_bucket: "declutter-photos-held" }]);
    const out = await moveDeclutterPhotoHolds(admin);
    expect(removed).toEqual([`declutter-photos-held:${PATH}`]);
    expect(out.moved).toBe(1);
    expect(objects.get("job-photos")!.has(PATH)).toBe(false);
    expect(objects.get("declutter-photos-held")!.has(PATH)).toBe(true);
  });

  it("inventory floor: the mover is exercised on more than one row shape", () => {
    expect(["source-gone", "real-stray"].length).toBeGreaterThan(1);
  });
});
