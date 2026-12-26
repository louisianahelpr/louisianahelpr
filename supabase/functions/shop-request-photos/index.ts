/**
 * shop-request-photos (SHO-327, migration 20261222070303_sho327_custom_request_photos): up to 3 photos on a buyer's
 * custom request to a shop, in the PRIVATE shop-request-photos bucket that no member token can read or write.
 *
 *   POST { action: "upload_url", request_id }  the buyer's next slot: { path, token } for one signed upload.
 *   POST { action: "confirm", path }           reads the file's own first bytes (imageKindFromBytes); only a PNG, JPEG or
 *                                              WebP is marked checked, anything else is deleted (photo_not_an_image).
 *                                              Its GPS position and other hidden tags come off first (SEC-03), so the
 *                                              other side is never given a link to a photo that still has them.
 *   POST { action: "remove", path }            gives back the slot of an upload that failed (never a checked photo).
 *   POST { action: "view", request_ids }       10-minute links, only for paths shop_custom_request_photo_paths gives this
 *                                              caller (the request's buyer or the shop's owner).
 *
 * Who the caller is comes from the token (auth.getUser), never from the body. The upload link never overwrites, so a
 * checked file cannot be swapped for another at the same path.
 */
import { serve } from "../_shared/buildStamp.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { requireFeature } from "../_shared/featureSwitch.ts";
import { imageKindFromBytes, SNIFF_BYTES } from "../_shared/digitalFileCheck.ts";
import { cleanStoredPhoto } from "../_shared/cleanStoredPhoto.ts";

const BUCKET = "shop-request-photos";
const VIEW_SECONDS = 600;
const MAX_REQUESTS = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const TRY_AGAIN = "Something went wrong. Please try again.";

/** shops_custom_request_photo_slot's refusals, passed on by name; anything else is a 500. */
const SLOT_REFUSALS: Record<string, number> = {
  not_authenticated: 401, account_restricted: 403, request_not_found: 404, request_closed: 409, too_many_photos: 409,
};

/** "<uid>/shop-requests/<request>/<file>" in the caller's own folder, as the slot RPC builds it. */
function ownPath(path: string, userId: string): boolean {
  const [uid, folder, request, file, ...more] = path.split("/");
  return more.length === 0 && uid === userId && folder === "shop-requests" && UUID.test(request ?? "") && UUID.test(file ?? "");
}

/** Storage's own "no such file" inside a 400, for example {"statusCode":"404","error":"not_found"}. */
function saysMissing(text: string): boolean {
  try {
    const said = JSON.parse(text) as { statusCode?: unknown; error?: unknown };
    return String(said?.statusCode) === "404" || said?.error === "not_found";
  } catch {
    // Not JSON, so storage did not say "no such file": the caller treats it as our failure and throws.
    return false;
  }
}

async function readHead(admin: SupabaseClient, path: string): Promise<Uint8Array | null> {
  const link = await admin.storage.from(BUCKET).createSignedUrl(path, 60);
  if (link.error || !link.data?.signedUrl) {
    // Only a missing file means "not uploaded". Anything else is our fault, and the member is told to try again.
    if (/object not found/i.test(link.error?.message ?? "")) return null;
    throw new Error(`upload check failed: ${link.error?.message ?? "no url"}`);
  }
  const res = await fetch(link.data.signedUrl, { headers: { Range: `bytes=0-${SNIFF_BYTES - 1}` } });
  const served = res.status === 206 || res.status === 200;
  // Only a missing file can mean "you did not upload it". Storage says so with a 404, or with a 400 whose body names a
  // 404. A bad link, a refusal, a limit or an outage is this function's failure, not the member's.
  if (!served) {
    const missing = res.status === 404 || (res.status === 400 && saysMissing(await res.text().catch(() => "")));
    if (!missing) throw new Error(`upload check failed: storage answered ${res.status}`);
    console.error("[shop-request-photos] upload check answered", res.status);
    return null;
  }
  if (!res.body) throw new Error("upload check failed: storage sent no file bytes");
  // Only the first bytes, even when the server ignores Range and sends the whole object.
  const reader = res.body.getReader();
  const head = new Uint8Array(SNIFF_BYTES);
  let got = 0;
  while (got < SNIFF_BYTES) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    const take = Math.min(value.length, SNIFF_BYTES - got);
    head.set(value.subarray(0, take), got);
    got += take;
  }
  await reader.cancel().catch(() => undefined);
  return head.subarray(0, got);
}

/** Deletes the file, then its row, so a failure leaves the row for the daily purge to find. */
async function dropPhoto(admin: SupabaseClient, path: string): Promise<void> {
  const gone = await admin.storage.from(BUCKET).remove([path]);
  if (gone.error) throw new Error(`photo not removed: ${gone.error.message}`);
  const row = await admin.from("shop_custom_request_photos").delete().eq("path", path).is("checked_at", null).select("path");
  if (row.error) throw new Error(`photo row not removed: ${row.error.message}`);
  if (row.data?.length) return;
  // Nothing deleted: a second tap already removed it (fine), or it was checked meanwhile and its file is now gone.
  const left = await admin.from("shop_custom_request_photos").select("path").eq("path", path).maybeSingle();
  if (left.error) throw new Error(`photo row not re-read: ${left.error.message}`);
  if (left.data) throw new Error("photo row not removed: it was checked while its file was being deleted");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const rl = await checkRateLimit(req, { windowMs: 60_000, maxRequests: 60, keyPrefix: "shop-request-photos" });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader) return json({ error: "not_authenticated" }, 401);
  const asMember = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: authData, error: authError } = await getUserTwoStep(asMember, authHeader);
  const user = authData?.user;
  if (authError || !user) return json({ error: "not_authenticated" }, 401);
  const unconfirmed = refuseUnconfirmedEmail(user, corsHeaders);
  if (unconfirmed) return unconfirmed;
  const admin = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
  );
  const off = await requireFeature(admin, "shops", user, corsHeaders);
  if (off) return off;

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? "");

    if (action === "upload_url") {
      const requestId = String(body.request_id ?? "");
      if (!UUID.test(requestId)) return json({ error: "request_not_found" }, 404);
      // As the member: the RPC checks the request is theirs, still open and under 3 photos.
      const slot = await asMember.rpc("shops_custom_request_photo_slot", { p_request_id: requestId });
      if (slot.error) {
        const status = SLOT_REFUSALS[slot.error.message];
        if (status) return json({ error: slot.error.message }, status);
        throw new Error(`photo slot failed: ${slot.error.message}`);
      }
      const path = String(slot.data ?? "");
      const link = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
      if (link.error || !link.data?.token) {
        await dropPhoto(admin, path);
        throw new Error(`upload link failed: ${link.error?.message ?? "no token"}`);
      }
      return json({ path, token: link.data.token });
    }

    if (action === "confirm" || action === "remove") {
      const path = String(body.path ?? "");
      if (!ownPath(path, user.id)) return json({ error: "photo_not_uploaded" }, 400);
      const row = await admin.from("shop_custom_request_photos").select("path, checked_at").eq("path", path).maybeSingle();
      if (row.error) throw new Error(`photo lookup failed: ${row.error.message}`);
      if (!row.data) return json({ error: "photo_not_uploaded" }, 400);
      // Already checked: a repeated confirm is fine, and a checked photo stays with its request.
      if (row.data.checked_at) return action === "confirm" ? json({ ok: true }) : json({ error: "photo_already_added" }, 409);
      if (action === "remove") {
        await dropPhoto(admin, path);
        return json({ ok: true });
      }
      const head = await readHead(admin, path);
      if (!head) return json({ error: "photo_not_uploaded" }, 400);
      const kind = imageKindFromBytes(head);
      const contentType = `image/${kind === "jpg" ? "jpeg" : kind}`;
      const cleaned = kind ? await cleanStoredPhoto(admin.storage.from(BUCKET), { path, contentType }) : null;
      if (cleaned?.outcome === "gone") return json({ error: "photo_not_uploaded" }, 400);
      if (!cleaned || cleaned.outcome === "unreadable" || cleaned.outcome === "too_big") {
        await dropPhoto(admin, path);
        return json({ error: "photo_not_an_image" }, 400);
      }
      const done = await admin.from("shop_custom_request_photos")
        .update({ checked_at: new Date().toISOString() }).eq("path", path).select("path");
      if (done.error) throw new Error(`photo not marked checked: ${done.error.message}`);
      if (!done.data?.length) return json({ error: "photo_not_uploaded" }, 400);
      return json({ ok: true });
    }

    if (action === "view") {
      const ids = Array.isArray(body.request_ids) ? body.request_ids.map(String).filter((id) => UUID.test(id)).slice(0, MAX_REQUESTS) : [];
      if (ids.length === 0) return json({ photos: [] });
      const allowed = await admin.rpc("shop_custom_request_photo_paths", { p_user: user.id, p_request_ids: ids });
      if (allowed.error) throw new Error(`photo paths failed: ${allowed.error.message}`);
      const rows = (allowed.data ?? []) as { request_id: string; path: string }[];
      if (rows.length === 0) return json({ photos: [] });
      const photos = await Promise.all(rows.map(async (r) => {
        const link = await admin.storage.from(BUCKET).createSignedUrl(r.path, VIEW_SECONDS);
        if (link.error || !link.data?.signedUrl) {
          console.error("[shop-request-photos] view link failed:", link.error?.message ?? "no url");
          return null;
        }
        return { request_id: r.request_id, url: link.data.signedUrl };
      }));
      const signed = photos.filter((p) => p !== null);
      if (signed.length === 0) throw new Error("no view link could be made");
      return json({ photos: signed });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (error) {
    console.error("[shop-request-photos] error:", error);
    return json({ error: TRY_AGAIN }, 500);
  }
});
