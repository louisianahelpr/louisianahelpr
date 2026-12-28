/**
 * SEC-03: no photo is kept with the place it was taken. Runs the REAL functions through the edge harness with a real
 * photo that carries a GPS position (fixtures/photoLocation), and looks at the bytes that reach storage.
 * The database half is src/test/pglite/photosLoseTheirLocation.pglite.mjs; the cleaning itself is photoMetadata.test.ts.
 *
 * The last block is the class guard: every way a file reaches storage, found from the source, goes through the cleaning.
 *
 * @mutate supabase/functions/photo-upload/index.ts |     if (authError && !refusedSignIn(authError.status)) { |     if (false) {
 * @mutate supabase/functions/photo-upload/index.ts |  && status !== 408 && status !== 429; | ;
 * @mutate supabase/functions/photo-clean/index.ts | const CLAIM = 1; | const CLAIM = 5;
 * @mutate supabase/functions/photo-clean/index.ts |           if (f.attempts <= TOLD_AFTER) return |           if (true) return
 * @mutate supabase/functions/photo-upload/index.ts | .upload(path, cleaned.bytes, { | .upload(path, bytes, {
 * @mutate supabase/functions/photo-upload/index.ts |     if (allowed.data !== "ok") return | if (false) return
 * @mutate supabase/functions/photo-upload/index.ts |     const allowed = await asMember.rpc( |     const allowed = await createClient("", "service-key").rpc(
 * @mutate supabase/functions/photo-upload/index.ts |     if (!cleaned.bytes \|\| cleaned.kind === "video") return | if (false) return
 * @mutate supabase/functions/photo-upload/index.ts | [A-Za-z0-9_-][A-Za-z0-9_.-]*)$/; | .+)$/;
 * @mutate supabase/functions/photo-clean/index.ts |           if (done.data === "deleted_meanwhile") { |           if (false) {
 * @mutate supabase/functions/photo-clean/index.ts |               return still.data === true; |               return true;
 * @mutate supabase/functions/_shared/cleanStoredPhoto.ts |   if (!cleaned.namesPlace) return |   if (true) return
 * @mutate supabase/functions/photo-clean/index.ts | boundedFetch({ attemptMs: DOWNLOAD_MS, readAttempts: 1 }) | boundedFetch()
 * @mutate supabase/functions/shop-digital/index.ts |   if (tooBig) return json({ error: tooBig, hint: REFUSAL_HINT[tooBig] }, 400); |
 * @mutate supabase/functions/shop-digital/index.ts |   if (tooBig) refusal = { code: tooBig }; |   if (false) refusal = null;
 * @mutate supabase/functions/complete-signup/index.ts | contentType.startsWith("image/") ? cleanMedia(bytes).bytes : bytes; | bytes;
 * @mutate supabase/functions/sponsor-25days/index.ts |   const cleaned = cleanMedia(bytes).bytes |   const cleaned = bytes
 * @mutate supabase/migrations/20261226065128_photos_lose_their_location.sql |   AFTER INSERT OR UPDATE ON storage.objects |   AFTER INSERT ON storage.objects
 * @mutate supabase/migrations/20261226065128_photos_lose_their_location.sql |   AS RESTRICTIVE FOR SELECT TO authenticated |   FOR SELECT TO authenticated
 * @mutate src/integrations/supabase/client.ts | photoUploadFetch(noteReachableFetch(signOutAwareFetch)) | noteReachableFetch(signOutAwareFetch)
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanMedia } from "../../../supabase/functions/_shared/photoMetadata";
import { DIGITAL_MAX_BYTES, DIGITAL_PICTURE_MAX_BYTES } from "../../../supabase/functions/_shared/digitalFileCheck";
import { PHOTO_MAX_BYTES } from "../../../supabase/functions/_shared/cleanStoredPhoto";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { readdirSync } from "../helpers/trackedFiles";
import { loadEdgeFunction } from "./harness";
import { resetEnv, setEnv } from "./mocks/deno-runtime";
import { resetSharedMocks } from "./mocks/shared";
import { resetSupabaseMock, scenario } from "./mocks/supabase";

const ROOT = resolve(__dirname, "../../..");
const fixture = (name: string) => new Uint8Array(readFileSync(resolve(ROOT, "src/test/fixtures/photoLocation", name)));
const GPS_PHOTO = fixture("turned.jpg");
const CLEAN_PHOTO = cleanMedia(GPS_PHOTO).bytes!;
const MEMBER = "11111111-1111-1111-1111-111111111111";
const PATH = `${MEMBER}/portfolio/a-photo.1.jpg`;
const sent = () => scenario.storage.uploads.map((u) => new Uint8Array(u.body as Uint8Array));
const rpcs = (name: string) => (scenario.rpcCalls ?? []).filter((c) => c.name === name);

beforeEach(() => {
  resetEnv();
  resetSupabaseMock();
  resetSharedMocks();
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key" });
  scenario.authUser = { id: MEMBER, email: "m@example.test" };
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("photo-upload", () => {
  /** The request photoUploadFetch.ts makes. */
  async function upload(bytes: Uint8Array, { type = "image/jpeg", headers = {} as Record<string, string>, method = "POST", path = PATH } = {}) {
    const fn = await loadEdgeFunction("photo-upload");
    const res = await fn.fetch(new Request(`https://edge.test/photo-upload/avatars/${path}`, {
      method, body: Buffer.from(bytes),
      headers: { Authorization: "Bearer member-jwt", "content-type": type, "cache-control": "max-age=31536000", "x-upsert": "false", ...headers },
    }));
    return { status: res.status, body: (await res.json()) as Record<string, unknown>, header: res.headers.get("x-photo-upload") };
  }
  beforeEach(() => {
    scenario.rpc.photo_upload_allowed = "ok";
  });

  it("stores the photo without its location, at the path asked for, and gives it to the member", async () => {
    const res = await upload(GPS_PHOTO);
    expect(res).toEqual({ status: 200, header: "1", body: { Id: `obj-${PATH}`, Key: `avatars/${PATH}` } });
    expect(scenario.storage.uploads).toMatchObject([{ bucket: "avatars", path: PATH, opts: { contentType: "image/jpeg", upsert: false, cacheControl: "31536000" } }]);
    expect(sent()[0]).toEqual(CLEAN_PHOTO);
    expect(rpcs("photo_upload_stored").map((c) => c.args)).toEqual([{ p_bucket: "avatars", p_name: PATH, p_owner: MEMBER }]);
  });

  it("asks storage's rules AS THE MEMBER, before anything is stored", async () => {
    scenario.rpc.photo_upload_allowed = "denied";
    expect(await upload(GPS_PHOTO)).toMatchObject({ status: 403, header: "1", body: { statusCode: "403" } });
    const [ask] = rpcs("photo_upload_allowed");
    expect(scenario.clients![ask.client!]).toMatchObject({ key: "anon-key", options: { global: { headers: { Authorization: "Bearer member-jwt" } } } });
    expect(ask.args).toEqual({ p_bucket: "avatars", p_name: PATH, p_upsert: false, p_mimetype: "image/jpeg", p_size: GPS_PHOTO.length });
    scenario.rpc.photo_upload_allowed = "exists";
    expect((await upload(GPS_PHOTO)).status).toBe(409);
    scenario.rpcErrors = { photo_upload_allowed: { message: "down" } };
    expect((await upload(GPS_PHOTO)).status).toBe(500);
    expect(sent()).toEqual([]);
  });

  it("a path that could step out of the member's own folder is refused before anything is asked", async () => {
    for (const path of [`${MEMBER}/%2e%2e%2fvictim/avatar.jpg`, `${MEMBER}/%252e%252e/victim/avatar.jpg`, `${MEMBER}/..%5cvictim.jpg`, `${MEMBER}/a%3fb.jpg`, `${MEMBER}//a.jpg`, `${MEMBER}/...`, ""]) {
      expect((await upload(GPS_PHOTO, { path })).status, path).toBe(400);
    }
    expect(rpcs("photo_upload_allowed")).toEqual([]);
    expect(sent()).toEqual([]);
  });

  it("a photo that could not be given to the member is not left behind as theirs", async () => {
    scenario.rpcErrors = { photo_upload_stored: { message: "down" } };
    expect((await upload(GPS_PHOTO)).status).toBe(500);
    expect(rpcs("photo_upload_stored")).toHaveLength(2);
    expect(scenario.storage.removeCalls).toEqual([[PATH]]);
    // Over an earlier photo there is nothing to take away: that would delete the member's only copy.
    await upload(GPS_PHOTO, { method: "PUT" });
    expect(scenario.storage.removeCalls).toHaveLength(1);
  });

  it("before its migration is live it answers without its mark, so the app falls back to storage", async () => {
    scenario.rpcErrors = { photo_upload_allowed: { message: "Could not find the function", code: "PGRST202" } };
    expect(await upload(GPS_PHOTO)).toMatchObject({ status: 503, header: null });
    expect(sent()).toEqual([]);
  });

  it("an upsert is asked for as one, by header or by PUT", async () => {
    await upload(GPS_PHOTO, { headers: { "x-upsert": "true" } });
    await upload(GPS_PHOTO, { method: "PUT" });
    expect(rpcs("photo_upload_allowed").map((c) => (c.args as { p_upsert: boolean }).p_upsert)).toEqual([true, true]);
  });

  it("refuses a caller who is not signed in, and a file it cannot read, storing nothing", async () => {
    for (const [bytes, type] of [[new TextEncoder().encode("not a photo at all"), "image/jpeg"], [fixture("phone.mov"), "image/jpeg"], [GPS_PHOTO, "application/pdf"]] as const) {
      expect((await upload(bytes, { type })).status).toBe(415);
    }
    scenario.authUser = null;
    expect((await upload(GPS_PHOTO)).status).toBe(401);
    expect(sent()).toEqual([]);
  });

  it("says 'sign in again' only when the sign-in was refused; when that service is down the app falls back to storage", async () => {
    scenario.authUser = null;
    for (const [name, status] of [["AuthApiError", 403], ["AuthApiError", 401], ["AuthSessionMissingError", 400]] as const) {
      scenario.authError = { message: "refused", name, status };
      expect(await upload(GPS_PHOTO), `${name} ${status}`).toMatchObject({ status: 401, header: "1" });
    }
    for (const status of [0, 429, 500, 503, 522, undefined]) {
      scenario.authError = { message: "down", name: "AuthRetryableFetchError", status };
      expect(await upload(GPS_PHOTO), `${status}`).toMatchObject({ status: 503, header: null });
    }
    expect(rpcs("photo_upload_allowed")).toEqual([]);
    expect(sent()).toEqual([]);
  });
});

describe("photo-clean", () => {
  const due = { bucket_id: "proof-photos", name: PATH, version: "v1", mimetype: "image/jpeg", cache_control: "max-age=31536000", attempts: 1 };
  async function run(bytes: Uint8Array | null, auth = "Bearer service-key", mimetype = due.mimetype, attempts = due.attempts) {
    let handed = false;
    scenario.rpc.photo_clean_due = () => (handed ? [] : ((handed = true), [{ ...due, mimetype, attempts }]));
    if (bytes) {
      scenario.storage.objects.add(PATH);
      scenario.storage.files = { [PATH]: bytes };
    }
    const fn = await loadEdgeFunction("photo-clean");
    const res = await fn.fetch(fn.request({ headers: { Authorization: auth }, body: {} }));
    return { status: res.status, body: res.status === 401 ? null : ((await res.json()) as Record<string, unknown>) };
  }
  beforeEach(() => {
    scenario.rpc.photo_clean_still_due = true;
    scenario.rpc.photo_clean_done = "ok";
  });

  it("only the database may call it", async () => {
    expect((await run(GPS_PHOTO, "Bearer member-jwt")).status).toBe(401);
    expect(rpcs("photo_clean_due")).toEqual([]);
  });

  it("writes a photo back without its location, same path, type and cache time", async () => {
    expect(await run(GPS_PHOTO)).toMatchObject({ status: 200, body: { due: 1, cleaned: 1, defects: 0 } });
    expect(scenario.storage.uploads).toMatchObject([{ bucket: "proof-photos", path: PATH, opts: { contentType: "image/jpeg", upsert: true, cacheControl: "31536000" } }]);
    expect(sent()[0]).toEqual(CLEAN_PHOTO);
    expect(rpcs("photo_clean_done").map((c) => c.args)).toEqual([{ p_bucket: "proof-photos", p_name: PATH, p_version: "v1", p_rewritten: true }]);
  });

  it.each([["video/quicktime", "phone.mov"], ["video/webm", "phone.webm"], ["video/mp4", "drone.mp4"]])("writes a %s back without its location", async (type, name) => {
    expect(await run(fixture(name), undefined, type)).toMatchObject({ status: 200, body: { cleaned: 1, defects: 0 } });
    const [up] = scenario.storage.uploads;
    expect(up).toMatchObject({ path: PATH, opts: { contentType: type, upsert: true } });
    expect(new Uint8Array(await new Response(up.body as ReadableStream).arrayBuffer())).toEqual(cleanMedia(fixture(name)).bytes);
    expect(rpcs("photo_clean_done").map((c) => (c.args as { p_rewritten: boolean }).p_rewritten)).toEqual([true]);
  });

  it("gives a file longer than a cron's 6 seconds to come in", async () => {
    await run(CLEAN_PHOTO);
    const wait = vi.spyOn(AbortSignal, "timeout");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    const [client] = scenario.clients!;
    await (client.options as { global: { fetch: typeof fetch } }).global.fetch("https://x.supabase.co/storage/v1/object/a/b");
    vi.unstubAllGlobals();
    expect(wait.mock.calls[0][0]).toBeGreaterThanOrEqual(60_000);
    wait.mockRestore();
  });

  it("only reads a photo that has nothing to take out", async () => {
    expect(await run(CLEAN_PHOTO)).toMatchObject({ status: 200, body: { already_clean: 1 } });
    expect(sent()).toEqual([]);
    expect(rpcs("photo_clean_done").map((c) => (c.args as { p_rewritten: boolean }).p_rewritten)).toEqual([false]);
  });

  it("never writes over a photo that was replaced or deleted since it was read", async () => {
    scenario.rpc.photo_clean_still_due = false;
    await run(GPS_PHOTO);
    expect(sent()).toEqual([]);
  });

  it("takes away a photo its own write brought back", async () => {
    scenario.rpc.photo_clean_done = "deleted_meanwhile";
    expect(await run(GPS_PHOTO)).toMatchObject({ status: 200, body: { gone: 1 } });
    expect(scenario.storage.removeCalls).toEqual([[PATH]]);
  });

  it("a file it cannot read stays queued and fails the run", async () => {
    expect((await run(new TextEncoder().encode("not a photo at all"))).status).toBe(500);
    expect(rpcs("photo_clean_done")).toEqual([]);
  });

  it("takes one file at a time, so a run that dies leaves no other file waiting on it", async () => {
    await run(GPS_PHOTO);
    expect(rpcs("photo_clean_due").map((c) => c.args)).toEqual([{ p_limit: 1 }, { p_limit: 1 }]);
  });

  it("an hourly try after ops was told is not a new alarm, and one that works is still cleaned", async () => {
    const junk = new TextEncoder().encode("not a photo at all");
    expect((await run(junk, undefined, undefined, 5)).status).toBe(500);
    expect(await run(junk, undefined, undefined, 6)).toMatchObject({ status: 200, body: { still_waiting: 1, defects: 0 } });
    expect(await run(GPS_PHOTO, undefined, undefined, 7)).toMatchObject({ status: 200, body: { cleaned: 1 } });
  });
});

describe("the other ways in", () => {
  it("shop-request-photos cleans the photo before it counts", async () => {
    const path = `${MEMBER}/shop-requests/${MEMBER}/${MEMBER}`;
    scenario.rpc.feature_enabled_for_user = true;
    scenario.storage.objects.add(path);
    scenario.storage.files = { [path]: GPS_PHOTO };
    scenario.reads.shop_custom_request_photos = { rows: [{ path, checked_at: null }] };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(Buffer.from(GPS_PHOTO), { status: 206 })));
    const fn = await loadEdgeFunction("shop-request-photos");
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer member-jwt" }, body: { action: "confirm", path } }));
    vi.unstubAllGlobals();
    expect(res.status).toBe(200);
    expect(sent()).toEqual([CLEAN_PHOTO]);
  });

  describe("shop-digital: a picture for sale", () => {
    const FILE = "22222222-2222-2222-2222-222222222222";
    const at = `${MEMBER}/${FILE}/${FILE}.png`;
    const call = async (body: Record<string, unknown>) => {
      const fn = await loadEdgeFunction("shop-digital");
      const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer member-jwt" }, body }));
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    const confirm = async (bytes: Uint8Array) => {
      scenario.storage.objects.add(at);
      scenario.storage.files = { [at]: bytes };
      scenario.reads.shop_item_files = { rows: [{ id: FILE, storage_path: at, ext: "png", checked_at: null }] };
      const read = vi.fn(async () => new Response(Buffer.from(bytes.slice(0, 16)), { status: 206 }));
      vi.stubGlobal("fetch", read);
      const res = await call({ action: "confirm", file_id: FILE });
      vi.unstubAllGlobals();
      return { ...res, reads: read.mock.calls.length };
    };
    beforeEach(() => {
      scenario.rpc.feature_enabled_for_user = true;
      scenario.rpc.shops_digital_file_begin = { file_id: FILE, storage_path: at };
    });

    it("one too big to clean is refused before the upload starts, with its own words", async () => {
      const ask = (file_name: string, byte_size: number) => call({ action: "upload_url", item_id: FILE, file_name, byte_size });
      for (const name of ["art.png", "art.JPEG"]) {
        expect(await ask(name, DIGITAL_PICTURE_MAX_BYTES + 1), name).toMatchObject({ status: 400, body: { error: "picture_too_big", hint: expect.stringMatching(/20 MB/) } });
      }
      expect(rpcs("shops_digital_file_begin")).toEqual([]);
      expect((await ask("art.png", DIGITAL_PICTURE_MAX_BYTES)).status).toBe(200);
      // A PDF or ZIP is never read whole, so its limit has not moved.
      expect((await ask("book.pdf", DIGITAL_MAX_BYTES)).status).toBe(200);
      expect((await ask("book.pdf", DIGITAL_MAX_BYTES + 1)).body.error).toBe("file_too_big");
    });

    it("the words are never 'we could not read it' when it was the size", async () => {
      const big = new Uint8Array(DIGITAL_PICTURE_MAX_BYTES + 1);
      big.set(fixture("turned.png"));
      // Refused on its size alone: none of it is read into memory.
      expect(await confirm(big)).toMatchObject({ reads: 0, status: 400, body: { error: "picture_too_big", hint: "A PNG or JPG can be up to 20 MB." } });
      expect(scenario.storage.removeCalls).toEqual([[at]]);
      expect(PHOTO_MAX_BYTES, "what the shop allows is what can be cleaned").toBe(DIGITAL_PICTURE_MAX_BYTES);
    });

    it("one within the limit loses its location, and its new size is what is recorded", async () => {
      const clean = cleanMedia(fixture("turned.png")).bytes!;
      expect(await confirm(fixture("turned.png"))).toMatchObject({ status: 200, body: { ok: true, byte_size: clean.length } });
      expect(sent()).toEqual([clean]);
    });
  });

  /** Every file the edge functions and the app store, from the source. */
  const sources = (dir: string) => (readdirSync(resolve(ROOT, dir), { recursive: true }) as string[])
    .map(String).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$|(^|\/)test\//.test(f))
    .map((f) => ({ file: `${dir}/${f}`, code: blankComments(readFileSync(resolve(ROOT, dir, f), "utf8")) }));

  it("every edge function that stores a file, or hands out an upload link, cleans it", () => {
    const writers = sources("supabase/functions").filter(({ code }) => /\.upload\(|createSignedUploadUrl\(/.test(code));
    expect(writers.length).toBeGreaterThan(4);
    const raw = writers.filter(({ code }) => !/\bcleanMedia\(|\bcleanStoredPhoto\(/.test(code)).map((w) => w.file);
    expect(raw, "stores a member's file without photoMetadata.ts").toEqual([]);
  });

  // What each does is proven in src/test/pglite/photosLoseTheirLocation.pglite.mjs; this is that no later migration
  // takes one away.
  it("the database still queues, hides and refuses", () => {
    const dir = resolve(ROOT, "supabase/migrations");
    const sql = (readdirSync(dir) as string[]).map(String).filter((f) => f.endsWith(".sql")).sort()
      .map((f) => blankSqlComments(readFileSync(resolve(dir, f), "utf8"))).join("\n");
    const last = (kind: string, name: string) => {
      const all = [...sql.matchAll(new RegExp(`(CREATE|DROP)\\s+${kind}\\s+(?:IF\\s+EXISTS\\s+)?"?${name}"?\\s[^;]*;`, "gi"))];
      return all[all.length - 1]?.[0].replace(/\s+/g, " ") ?? "";
    };
    expect(last("TRIGGER", "photo_clean_enqueue")).toMatch(/^CREATE TRIGGER photo_clean_enqueue AFTER INSERT OR UPDATE ON storage\.objects FOR EACH ROW/);
    expect(last("TRIGGER", "photo_keep_owner")).toMatch(/^CREATE TRIGGER photo_keep_owner BEFORE UPDATE ON storage\.objects FOR EACH ROW/);
    expect(last("POLICY", "photo not cleaned yet: only its uploader reads it")).toMatch(/^CREATE.*AS RESTRICTIVE FOR SELECT.*NOT public\.photo_waits_for_cleaning\(bucket_id, name\)/);
    for (const op of ["insert", "update"]) {
      expect(last("POLICY", `public photos go through photo-upload: ${op}`)).toMatch(/^CREATE.*AS RESTRICTIVE.*NOT public\.photo_direct_upload_refused\(bucket_id, metadata\)/);
    }
  });

  it("the app stores a file only through its one storage client, which goes through photo-upload", () => {
    const app = sources("src");
    expect(app.filter(({ code }) => /\.upload\(/.test(code)).length).toBeGreaterThan(20);
    const around = app.filter(({ code }) => /storage\/v1\/(?:object\/(?!public|sign|render)|upload|s3)/.test(code) || /new StorageClient\(|createClient<?[^(]*\(\s*SUPABASE_URL/.test(code)).map((a) => a.file).sort();
    // chatSpecialMessages.ts (SEQ-04) only reads the address of a photo already in a message; it reaches nothing.
    const reads = "src/lib/chatSpecialMessages.ts";
    expect(around, "a new way to storage that photoUploadFetch does not see").toEqual(["src/integrations/supabase/client.ts", reads]);
    expect(app.find((a) => a.file === reads)!.code).not.toMatch(/fetch\(|XMLHttpRequest|supabase|\bimport\b.*from/);
    expect(app.find((a) => a.file === "src/integrations/supabase/client.ts")!.code).toMatch(/fetchImpl:\s*calmInTrouble\(photoUploadFetch\(/);
  });
});
