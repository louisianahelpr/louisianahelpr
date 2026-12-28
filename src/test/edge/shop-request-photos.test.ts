/**
 * SHO-327: the shop-request-photos function, run from its real source. A member's folder is their own, the file's own
 * bytes decide what is a photo, and viewing links are made only for the paths the database gives this caller.
 * The database side is src/test/pglite/shopsRequestPhotos.pglite.mjs.
 *
 * @mutate supabase/functions/shop-request-photos/index.ts |       if (!ownPath(path, user.id)) return json({ error: "photo_not_uploaded" }, 400);\n |
 * @mutate supabase/functions/shop-request-photos/index.ts |       if (!cleaned \|\| cleaned.outcome === "unreadable" \|\| cleaned.outcome === "too_big") { |       if (!head) {
 * @mutate supabase/functions/shop-request-photos/index.ts | { p_user: user.id, p_request_ids: ids } | { p_user: body.user_id, p_request_ids: ids }
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadEdgeFunction } from "./harness";
import { resetEnv, setEnv } from "./mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";

const BUYER = "00000000-0000-4000-8000-0000000003a1";
const OTHER = "00000000-0000-4000-8000-0000000003a2";
const REQ = "00000000-0000-4000-8000-0000000003b1";
const PATH = `${BUYER}/shop-requests/${REQ}/00000000-0000-4000-8000-0000000003c1`;
const JPEG = new Uint8Array(readFileSync(resolve(__dirname, "../fixtures/photoLocation/turned.jpg")));

async function call(body: Record<string, unknown>) {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key" });
  const fn = await loadEdgeFunction("shop-request-photos");
  const res = await fn.fetch(fn.request({ url: "https://edge.test/shop-request-photos", headers: { Authorization: "Bearer member-jwt" }, body }));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
const uploaded = (bytes: Uint8Array) => {
  scenario.storage.objects.add(PATH);
  scenario.storage.files = { [PATH]: bytes };
  scenario.reads.shop_custom_request_photos = { rows: [{ path: PATH, checked_at: null }] };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(bytes as unknown as BodyInit, { status: 206 })));
};

beforeEach(() => {
  resetEnv();
  resetSupabaseMock();
  resetSharedMocks();
  scenario.authUser = { id: BUYER, email: "buyer@example.test" };
  scenario.rpc.feature_enabled_for_user = true;
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetEnv();
});

describe("SHO-327: photos on a custom request", () => {
  it("the buyer gets one upload link for the place the database gave", async () => {
    scenario.rpc.shops_custom_request_photo_slot = PATH;
    expect(await call({ action: "upload_url", request_id: REQ })).toEqual({ status: 200, body: { path: PATH, token: `token-${PATH}` } });
  });

  it("another member's path is refused before any read or delete", async () => {
    uploaded(JPEG);
    scenario.authUser = { id: OTHER, email: "other@example.test" };
    expect(JPEG.length).toBeGreaterThan(1000);
    for (const action of ["confirm", "remove"]) {
      expect(await call({ action, path: PATH })).toEqual({ status: 400, body: { error: "photo_not_uploaded" } });
    }
    expect(scenario.storage.removeCalls).toEqual([]);
  });

  it("a file that is not an image is deleted; a JPEG counts", async () => {
    uploaded(new TextEncoder().encode("<html>not a photo</html>"));
    expect(await call({ action: "confirm", path: PATH })).toEqual({ status: 400, body: { error: "photo_not_an_image" } });
    expect(scenario.storage.removeCalls).toEqual([[PATH]]);
    uploaded(JPEG);
    expect(await call({ action: "confirm", path: PATH })).toEqual({ status: 200, body: { ok: true } });
  });

  // @mutate supabase/functions/shop-request-photos/index.ts | if (!missing) throw | if (res.status >= 500) throw
  it.each([403, 429, 503])("storage answering %s is our failure, not 'you did not upload it'", async (status) => {
    uploaded(JPEG);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status })));
    const res = await call({ action: "confirm", path: PATH });
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(res.body.error).not.toBe("photo_not_uploaded");
    expect(scenario.storage.removeCalls).toEqual([]);
  });

  it("a file storage does not have is said to be not uploaded", async () => {
    uploaded(JPEG);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 404 })));
    expect(await call({ action: "confirm", path: PATH })).toEqual({ status: 400, body: { error: "photo_not_uploaded" } });
  });

  // @mutate supabase/functions/shop-request-photos/index.ts | (res.status === 400 && saysMissing(await res.text().catch(() => ""))) | res.status === 400
  it("storage's 400 means not uploaded only when it says the file is missing", async () => {
    uploaded(JPEG);
    const answer = (body: string) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 400 })));
    answer(JSON.stringify({ statusCode: "404", error: "not_found", message: "Object not found" }));
    expect(await call({ action: "confirm", path: PATH })).toEqual({ status: 400, body: { error: "photo_not_uploaded" } });
    for (const body of [JSON.stringify({ statusCode: "400", error: "InvalidJWT", message: "jwt expired" }), "bad request"]) {
      answer(body);
      const res = await call({ action: "confirm", path: PATH });
      expect(res.status).toBeGreaterThanOrEqual(500);
      expect(res.body.error).not.toBe("photo_not_uploaded");
    }
  });

  // @mutate supabase/functions/shop-request-photos/index.ts | if (left.data) throw | if (false) throw
  it("a photo checked while its file was being deleted is a failure, not a quiet yes", async () => {
    uploaded(JPEG);
    scenario.writeSelectRows["shop_custom_request_photos:delete"] = [];
    expect((await call({ action: "remove", path: PATH })).status).toBeGreaterThanOrEqual(500);
  });

  it("links are made only for the paths the database gives the signed-in caller", async () => {
    scenario.storage.objects.add(PATH);
    scenario.rpc.shop_custom_request_photo_paths = (a?: unknown) =>
      (a as { p_user: string }).p_user === BUYER ? [{ request_id: REQ, path: PATH }] : [];
    const mine = await call({ action: "view", request_ids: [REQ] });
    expect(mine.body.photos).toEqual([{ request_id: REQ, url: expect.stringContaining(`/sign/shop-request-photos/${PATH}?s=600`) }]);
    scenario.authUser = { id: OTHER, email: "other@example.test" };
    expect(await call({ action: "view", request_ids: [REQ], user_id: BUYER })).toEqual({ status: 200, body: { photos: [] } });
  });
});
