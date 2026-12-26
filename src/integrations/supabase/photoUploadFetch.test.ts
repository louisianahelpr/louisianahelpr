/**
 * SEC-03: the app's ordinary `supabase.storage.from(x).upload(photo)` goes to photo-upload, driven through the real
 * storage-js client, so a change in how it builds a request turns this red.
 *
 * @mutate src/integrations/supabase/photoUploadFetch.ts |       if (res.headers.get("x-photo-upload")) return res; |       return res;
 * @mutate src/integrations/supabase/photoUploadFetch.ts |       if (photo.signal?.aborted) throw err; |
 * @mutate src/integrations/supabase/photoUploadFetch.ts |   return { ...init, headers, body: file }; |   return { ...init, headers };
 */
import { describe, expect, it, vi } from "vitest";
import { StorageClient } from "supabase-storage-real";
import { photoUploadFetch } from "./photoUploadFetch";

const BASE = "https://fncmgoasalhdgfwzhsqa.supabase.co";
const FN = `${BASE}/functions/v1/photo-upload`;
const ok = (viaFn: boolean) => new Response(JSON.stringify({ Id: "1", Key: "k" }), { headers: viaFn ? { "x-photo-upload": "1" } : {} });

function client(answer: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetch = photoUploadFetch(vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return answer(String(url), init);
  }) as unknown as typeof globalThis.fetch);
  return { calls, urls: () => calls.map((c) => c.url), storage: new StorageClient(`${BASE}/storage/v1`, { apikey: "k" }, fetch as never) };
}
const jpg = new File([new Uint8Array([1])], "a.jpg", { type: "image/jpeg" });
const viaFunction = (url: string) => ok(url.startsWith(FN));

describe("photoUploadFetch", () => {
  it("a photo goes to photo-upload with the same path, as a plain body with its headers", async () => {
    const c = client(viaFunction);
    const res = await c.storage.from("avatars").upload("u1/portfolio/a b.jpg", jpg, { upsert: true, cacheControl: "31536000" });
    expect(res.error).toBeNull();
    expect(c.urls()).toEqual([`${FN}/avatars/u1/portfolio/a b.jpg`]);
    const init = c.calls[0].init!;
    // Never the form: Deno's reader drops its nameless file field, so the function would see no file at all.
    expect(init.body).toBeInstanceOf(Blob);
    expect((init.body as Blob).size).toBe(1);
    expect(Object.fromEntries(new Headers(init.headers))).toMatchObject({ apikey: "k", "x-upsert": "true", "content-type": "image/jpeg", "cache-control": "max-age=31536000" });
  });

  it("replacing one does too", async () => {
    const c = client(viaFunction);
    await c.storage.from("avatars").update("u1/avatar.jpg", jpg);
    expect(c.urls()).toEqual([`${FN}/avatars/u1/avatar.jpg`]);
  });

  it("everything else goes to storage as before", async () => {
    const c = client(viaFunction);
    const b = c.storage.from("job-photos");
    await b.upload("u1/v.mp4", new File(["x"], "v.mp4", { type: "video/mp4" }));
    await b.upload("u1/d.pdf", new File(["x"], "d.pdf", { type: "application/pdf" }));
    await b.uploadToSignedUrl("u1/s.jpg", "tok", jpg);
    await b.remove(["u1/a.jpg"]);
    await b.list("u1");
    expect(c.calls.length).toBe(5);
    expect(c.urls().filter((u) => u.startsWith(FN))).toEqual([]);
  });

  it("the function's own refusal is the answer; it never tries storage behind its back", async () => {
    const c = client(() => new Response(JSON.stringify({ statusCode: "403", error: "Unauthorized", message: "no" }), { status: 403, headers: { "x-photo-upload": "1" } }));
    const { error } = await c.storage.from("avatars").upload("u2/a.jpg", jpg);
    expect(error).toMatchObject({ message: "no", statusCode: "403" });
    expect(c.calls).toHaveLength(1);
  });

  it("a function that is not there falls back to storage, where the server still decides", async () => {
    for (const missing of [() => new Response("{}", { status: 404 }), () => Promise.reject(new TypeError("Failed to fetch"))]) {
      const c = client((url) => (url.startsWith(FN) ? missing() : ok(false)));
      expect((await c.storage.from("avatars").upload("u1/a.jpg", jpg)).error).toBeNull();
      expect(c.urls()).toEqual([`${FN}/avatars/u1/a.jpg`, `${BASE}/storage/v1/object/avatars/u1/a.jpg`]);
      expect(c.calls[1].init!.body, "storage gets its own form").toBeInstanceOf(FormData);
    }
  });

  it("a cancelled upload is not sent again", async () => {
    const seen: string[] = [];
    const stop = new AbortController();
    const fetch = photoUploadFetch((async (url: string) => {
      seen.push(url);
      stop.abort();
      throw new DOMException("aborted", "AbortError");
    }) as unknown as typeof globalThis.fetch);
    const body = new FormData();
    body.append("", jpg);
    await expect(fetch(`${BASE}/storage/v1/object/avatars/u1/a.jpg`, { method: "POST", body, signal: stop.signal })).rejects.toThrow("aborted");
    expect(seen).toHaveLength(1);
  });
});
