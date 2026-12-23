/**
 * Audit 11-21 (High): "Add a photo" on an open job with no applicants opened EditJobDialog, which had no photo field then.
 * useAddJobPhotos adds them in place. This proves the write: each picked photo is cleaned (compressImage), uploaded
 * under the job's own folder in job-photos, and APPENDED to jobs.photos (the existing ones kept), capped at 5, with
 * a zero-row write reported (unwrapMutation), never a silent success.
 *
 * Two devices on one job: each change is made on top of what is saved now, and lands only if the list is still the one
 * just read, so neither device's change is lost.
 *
 * @mutate src/pages/jobs/jobPage/useAddJobPhotos.ts | const all = [...now, ...urls] | const all = [...have, ...urls]
 * @mutate src/pages/jobs/jobPage/useAddJobPhotos.ts | (now) => now.filter((p) => p !== url) | () => have.filter((p) => p !== url)
 * @mutate src/pages/jobs/jobPage/useAddJobPhotos.ts | write.filter("photos", "eq", arrayLiteral(now)) | write
 * @mutate src/pages/jobs/jobPage/useAddJobPhotos.ts | write.is("photos", null) | write
 * @mutate src/pages/jobs/jobPage/useAddJobPhotos.ts | tries < 3 | tries < 1
 * @mutate src/pages/jobs/jobPage/useAddJobPhotos.ts | .slice(0, Math.max(now.length, MAX_JOB_PHOTOS)) | .slice(0)
 * @mutate src/pages/jobs/jobPage/useAddJobPhotos.ts | const room = MAX_JOB_PHOTOS - have.length; | const room = MAX_JOB_PHOTOS;
 * @mutate src/pages/jobs/jobPage/useAddJobPhotos.ts | unwrapMutation(result, { action }); | unwrapMutation(result, { action, min: 0 });
 * @mutate src/pages/jobs/jobPage/useAddJobPhotos.ts | if (error) throw error; | void error;
 * @mutate src/pages/jobs/jobPage/useAddJobPhotos.ts |       setSaved(left); |       void left;
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const calls = vi.hoisted(() => ({ uploads: [] as string[], updates: [] as Array<{ patch: unknown; id: unknown }>, refuse: false, readError: null as { message: string } | null }));
// The job's row as the database holds it. `beforeWrite` is the other device getting in between our read and our write.
const db = vi.hoisted(() => ({ photos: [] as string[] | null, beforeWrite: null as null | (() => void) }));
const literal = (photos: string[]) => `{${photos.map((p) => `"${p}"`).join(",")}}`;
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string) => { calls.uploads.push(`${bucket}:${path}`); return { error: null }; },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn/${path}` } }),
      }),
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => (calls.readError ? { data: null, error: calls.readError } : { data: { photos: db.photos }, error: null }) }) }),
      update: (patch: { photos: string[] }) => ({
        eq: (_c: string, id: unknown) => {
          const write = (matches: () => boolean) => ({
            select: async () => {
              const other = db.beforeWrite;
              db.beforeWrite = null;
              other?.();
              calls.updates.push({ patch, id });
              if (calls.refuse || !matches()) return { data: [], error: null };
              db.photos = patch.photos;
              return { data: [{ id }], error: null };
            },
          });
          return {
            ...write(() => true),
            filter: (_col: string, _op: string, value: string) => write(() => db.photos !== null && literal(db.photos) === value),
            is: () => write(() => db.photos === null),
          };
        },
      }),
    }),
  },
}));
vi.mock("@/lib/imageCompression", () => ({ compressImage: async (f: File) => new File([f], f.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const toasts = vi.hoisted(() => ({ ok: [] as string[], err: [] as string[] }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: (m: string) => toasts.ok.push(m), error: (m: string) => toasts.err.push(m) }) }));

import { useAddJobPhotos } from "./useAddJobPhotos";

const MAX_JOB_PHOTOS = 5; // Post a job's cap (useJobMediaUpload), the same here

const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const img = (n: string) => new File(["x"], n, { type: "image/png" });

beforeEach(() => {
  calls.uploads.length = 0;
  calls.updates.length = 0;
  calls.refuse = false;
  calls.readError = null;
  db.photos = [];
  db.beforeWrite = null;
  toasts.ok.length = 0;
  toasts.err.length = 0;
});

describe("useAddJobPhotos: Add a photo on an open job really adds it", () => {
  it("uploads under the job's folder and appends to the photos already there", async () => {
    db.photos = ["https://cdn/old.jpg"];
    const { result } = renderHook(() => useAddJobPhotos("job-1", ["https://cdn/old.jpg"]), { wrapper: wrap });
    let ok = false;
    await act(async () => { ok = await result.current.add([img("a.png"), img("b.png")]); });
    expect(ok).toBe(true);
    // Inventory floor: two picked, two uploaded.
    expect(calls.uploads.length).toBeGreaterThan(1);
    expect(calls.uploads.every((u) => /^job-photos:job-1\/\d+-\w+\.jpg$/.test(u))).toBe(true);
    expect(calls.updates).toHaveLength(1);
    const photos = (calls.updates[0].patch as { photos: string[] }).photos;
    expect(photos[0], "the photo already on the job was dropped").toBe("https://cdn/old.jpg");
    expect(photos).toHaveLength(3);
    expect(calls.updates[0].id).toBe("job-1");
    expect(toasts.ok).toEqual([]);
    expect(toasts.err).toEqual([]);
  });

  it("keeps to the 5-photo cap and refuses a type the bucket would not take", async () => {
    const have = ["1", "2", "3", "4"].map((n) => `https://cdn/${n}.jpg`);
    db.photos = have;
    const { result } = renderHook(() => useAddJobPhotos("job-1", have), { wrapper: wrap });
    await act(async () => { await result.current.add([img("a.png"), img("b.png"), new File(["x"], "c.heic", { type: "image/heic" })]); });
    expect(calls.uploads).toHaveLength(1);
    expect((calls.updates[0].patch as { photos: string[] }).photos).toHaveLength(MAX_JOB_PHOTOS);
    expect(toasts.err.length).toBe(2);
  });

  it("a write that changed no row is an error the poster sees, never 'Photo added'", async () => {
    calls.refuse = true;
    const { result } = renderHook(() => useAddJobPhotos("job-1", []), { wrapper: wrap });
    let ok = true;
    await act(async () => { ok = await result.current.add([img("a.png")]); });
    expect(ok).toBe(false);
    expect(toasts.ok).toEqual([]);
    expect(toasts.err.length).toBe(1);
  });

  // FTU-0256: Edit job holds the job it opened with, so each change must build on the last one saved.
  it("takes a photo off, and the next change builds on what was just saved", async () => {
    const opened = ["https://cdn/1.jpg", "https://cdn/2.jpg"];
    db.photos = opened;
    const { result } = renderHook(() => useAddJobPhotos("job-1", opened), { wrapper: wrap });
    await act(async () => { expect(await result.current.remove("https://cdn/1.jpg")).toBe(true); });
    expect(calls.updates[0]).toEqual({ patch: { photos: ["https://cdn/2.jpg"] }, id: "job-1" });
    expect(result.current.photos).toEqual(["https://cdn/2.jpg"]);
    await act(async () => { await result.current.add([img("a.png")]); });
    const photos = (calls.updates[1].patch as { photos: string[] }).photos;
    expect(photos).toHaveLength(2);
    expect(photos, "the removed photo came back").not.toContain("https://cdn/1.jpg");
  });

  it("a remove that changed no row keeps the photo and says so", async () => {
    calls.refuse = true;
    db.photos = ["https://cdn/1.jpg"];
    const { result } = renderHook(() => useAddJobPhotos("job-1", ["https://cdn/1.jpg"]), { wrapper: wrap });
    await act(async () => { expect(await result.current.remove("https://cdn/1.jpg")).toBe(false); });
    expect(result.current.photos).toEqual(["https://cdn/1.jpg"]);
    expect(toasts.err).toHaveLength(1);
  });
});

describe("useAddJobPhotos: the same job open on two devices", () => {
  const [A, B, C] = ["a", "b", "c"].map((n) => `https://cdn/${n}.jpg`);

  it("adding keeps the photo another device added after this one loaded the job", async () => {
    db.photos = [A, B];
    const { result } = renderHook(() => useAddJobPhotos("job-1", [A]), { wrapper: wrap });
    await act(async () => { expect(await result.current.add([img("x.png")])).toBe(true); });
    expect(db.photos.slice(0, 2)).toEqual([A, B]);
    expect(db.photos).toHaveLength(3);
    expect(result.current.photos).toEqual(db.photos);
  });

  it("removing keeps the other device's new photo and doesn't bring back one it took off", async () => {
    db.photos = [B, C];
    const { result } = renderHook(() => useAddJobPhotos("job-1", [A, B]), { wrapper: wrap });
    await act(async () => { expect(await result.current.remove(B)).toBe(true); });
    expect(db.photos).toEqual([C]);
    expect(result.current.photos).toEqual([C]);
  });

  it("a change that lands between our read and our write is kept: we read again", async () => {
    db.photos = [A];
    db.beforeWrite = () => { db.photos = [A, B]; };
    const { result } = renderHook(() => useAddJobPhotos("job-1", [A]), { wrapper: wrap });
    await act(async () => { expect(await result.current.add([img("x.png")])).toBe(true); });
    expect(calls.updates).toHaveLength(2);
    expect(calls.uploads, "a second try must not upload the photo again").toHaveLength(1);
    expect(db.photos.slice(0, 2)).toEqual([A, B]);
    expect(db.photos).toHaveLength(3);
  });

  it("the same holds for a job that had no photos at all (null)", async () => {
    db.photos = null;
    db.beforeWrite = () => { db.photos = [B]; };
    const { result } = renderHook(() => useAddJobPhotos("job-1", null), { wrapper: wrap });
    await act(async () => { expect(await result.current.add([img("x.png")])).toBe(true); });
    expect(db.photos).toHaveLength(2);
    expect(db.photos![0]).toBe(B);
  });

  it("the other device filled the job up: nothing over 5 is saved, and the customer is told", async () => {
    const full = ["1", "2", "3", "4", "5"].map((n) => `https://cdn/${n}.jpg`);
    db.photos = full;
    const { result } = renderHook(() => useAddJobPhotos("job-1", full.slice(0, 4)), { wrapper: wrap });
    await act(async () => { expect(await result.current.add([img("x.png")])).toBe(false); });
    expect(db.photos).toEqual(full);
    expect(toasts.err).toEqual([`A job takes up to ${MAX_JOB_PHOTOS} photos.`]);
  });

  it("a list we couldn't read is never written over", async () => {
    db.photos = [A, B];
    calls.readError = { message: "network" };
    const { result } = renderHook(() => useAddJobPhotos("job-1", [A]), { wrapper: wrap });
    await act(async () => { expect(await result.current.remove(A)).toBe(false); });
    expect(calls.updates).toHaveLength(0);
    expect(toasts.err).toHaveLength(1);
  });
});
