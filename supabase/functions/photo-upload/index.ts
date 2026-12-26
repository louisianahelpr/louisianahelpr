import { serve } from "../_shared/buildStamp.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { caughtMessage } from "../_shared/caughtMessage.ts";
import { checkRateLimit } from "../_shared/rate-limit.ts";
import { getUserTwoStep } from "../_shared/twoStepUser.ts";
import { refuseUnconfirmedEmail } from "../_shared/requireConfirmedEmail.ts";
import { rpcNotDeployed } from "../_shared/rpcNotDeployed.ts";
import { cleanMedia } from "../_shared/photoMetadata.ts";
import { cacheSeconds } from "../_shared/cleanStoredPhoto.ts";

// The door every photo a member adds goes through (SEC-03, 2026-12-25).
//
// WHY: storage keeps the exact bytes it is sent, so a photo uploaded straight to it is public with its GPS position in
// it until something cleans it. Here the tags come off BEFORE anything is stored, so there is no moment when anyone can
// load the original. (A file that still goes straight to storage, from an old app version, is caught by photo-clean;
// once public.photo_upload_door is closed, storage refuses it from a member for the public buckets.)
//
// It answers exactly like storage's own upload endpoint, on purpose: the app's client sends its ordinary
// supabase.storage upload here (src/integrations/supabase/photoUploadFetch.ts), so no upload screen has code of its own
// for this. It takes a plain body, not the form storage-js sends: that form's file field has an empty name, and Deno's
// form reader drops a field with no name (measured 2026-12-26).
//
//   POST|PUT /functions/v1/photo-upload/<bucket>/<path>   the file itself as the body, with storage's own headers
//                                                         (content-type, cache-control, x-upsert)
//   200 { Id, Key } | storage's own error shape { statusCode, error, message }
//
// WHO MAY WRITE WHERE is still storage's row level security, asked AS THE MEMBER: photo_upload_allowed (20261226…)
// tries the insert with their token and always rolls it back. Only after a yes does the service role write the cleaned
// bytes, and photo_upload_stored puts the member back as the file's owner (policies read it).

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, cache-control, x-upsert, x-metadata, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version, x-supabase-api-version",
  // The app falls back to storage only when an answer does NOT carry this (the function itself is unreachable).
  "Access-Control-Expose-Headers": "x-photo-upload",
  "x-photo-upload": "1",
};

/**
 * <bucket>/<path>, in the letters every stored path uses (checked against all of storage.objects, 2026-12-26). Nothing
 * else: the service role writes this path, and "..", "%2e%2e", "?" or "\\" would let one member's upload land on
 * another's photo after the rules had been asked about their own (the hole _shared/storageKeys.ts closed at sign-up).
 */
const TARGET = /\/photo-upload\/([a-z0-9-]+)\/((?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*)$/;
/** The largest photo any bucket takes is 15 MB (storage.buckets). */
const MAX_BYTES = 16 * 1024 * 1024;
const RATE = { windowMs: 60_000, maxRequests: 120, keyPrefix: "photo-upload" } as const;

const answer = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
/** As if this function were not here (no mark), so the app sends the photo to storage as before. */
const notHere = () => {
  const { "x-photo-upload": _marker, ...cors } = corsHeaders;
  return new Response("{}", { status: 503, headers: cors });
};
/** The sign-in service looked at the member's token and said no. A 5xx, a 429 or no answer says nothing about them. */
const refusedSignIn = (status: number | undefined) => status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429;
/** Storage's error body, so storage-js reads it as it reads storage's own. */
const refuse = (status: number, error: string, message: string) => answer({ statusCode: String(status), error, message }, status);

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "PUT") return refuse(405, "method_not_allowed", "Method not allowed");
  try {
    const rl = await checkRateLimit(req, RATE);
    if (!rl.allowed) return refuse(429, "too_many_requests", "Too many uploads. Please try again in a minute.");

    const authHeader = req.headers.get("Authorization") ?? "";
    const asMember = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: auth, error: authError } = await getUserTwoStep(asMember, authHeader);
    if (authError && !refusedSignIn(authError.status)) {
      console.error("[photo-upload] sign-in could not be checked:", authError.status, authError.message);
      return notHere();
    }
    const user = auth?.user;
    if (authError || !user) return refuse(401, "Unauthorized", "Please sign in again.");
    const unconfirmed = refuseUnconfirmedEmail(user, corsHeaders);
    if (unconfirmed) return unconfirmed;

    const target = TARGET.exec(new URL(req.url).pathname);
    if (!target) return refuse(400, "InvalidKey", "Invalid key");
    const [, bucket, path] = target;

    if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return refuse(413, "Payload too large", "The object exceeded the maximum allowed size");
    const contentType = (req.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!contentType.startsWith("image/")) return refuse(415, "invalid_mime_type", `mime type ${contentType} is not supported`);
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.length === 0) return refuse(400, "invalid_request", "No file was sent");
    if (bytes.length > MAX_BYTES) return refuse(413, "Payload too large", "The object exceeded the maximum allowed size");

    const upsert = req.method === "PUT" || req.headers.get("x-upsert") === "true";
    const allowed = await asMember.rpc("photo_upload_allowed", {
      p_bucket: bucket, p_name: path, p_upsert: upsert, p_mimetype: contentType, p_size: bytes.length,
    });
    if (allowed.error && rpcNotDeployed(allowed.error)) {
      // This function went live before its migration: answer as if it were not here, so the app uses storage as before.
      return notHere();
    }
    if (allowed.error) throw new Error(`permission check failed: ${allowed.error.message}`);
    if (allowed.data === "exists") return refuse(409, "Duplicate", "The resource already exists");
    if (allowed.data !== "ok") return refuse(403, "Unauthorized", "new row violates row-level security policy");

    // A file this cannot read could hold anything, so it is refused, never stored as it is.
    const cleaned = cleanMedia(bytes);
    if (!cleaned.bytes || cleaned.kind === "video") return refuse(415, "invalid_mime_type", "This photo could not be read. Please try another one.");

    const admin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      (Deno.env.get("SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "",
      { auth: { persistSession: false } },
    );
    const up = await admin.storage.from(bucket).upload(path, cleaned.bytes, {
      contentType, upsert, cacheControl: cacheSeconds(req.headers.get("cache-control")),
    });
    if (up.error) {
      const e = up.error as { message: string; status?: number; statusCode?: string };
      console.error("[photo-upload] storage refused:", bucket, e.statusCode ?? e.status, e.message);
      return answer({ statusCode: String(e.statusCode ?? e.status ?? 500), error: e.message, message: e.message }, e.status ?? 500);
    }
    // Owner and all: every "add this photo" function asks whether the caller owns the file, so a photo with no owner is no
    // use to the member. Asked twice, then the upload has failed and a new file is taken away again.
    const mine = () => admin.rpc("photo_upload_stored", { p_bucket: bucket, p_name: path, p_owner: user.id });
    let stored = await mine();
    if (stored.error) stored = await mine();
    if (stored.error) {
      if (!upsert) {
        const gone = await admin.storage.from(bucket).remove([path]);
        if (gone.error) console.error("[photo-upload] unowned photo not removed:", bucket, gone.error.message);
      }
      throw new Error(`owner not recorded: ${stored.error.message}`);
    }
    return answer({ Id: up.data?.id, Key: up.data?.fullPath ?? `${bucket}/${path}` }, 200);
  } catch (e) {
    console.error("[photo-upload] failed:", caughtMessage(e));
    return refuse(500, "internal", "The photo could not be saved. Please try again.");
  }
});
