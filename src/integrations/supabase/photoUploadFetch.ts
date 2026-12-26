/**
 * Sends every photo upload to the photo-upload function instead of straight to storage (SEC-03).
 *
 * Storage keeps the exact bytes it is sent, so a photo's GPS position must come off before it gets there. The function
 * answers the way storage does, so this one place covers every `supabase.storage.from(x).upload(photo)` in the app (one-time upload links and videos go as before).
 *
 * If the function itself cannot be reached (no `x-photo-upload` on the answer: not deployed yet, or down), the photo
 * goes to storage as it used to. The server still decides: it cleans that photo within seconds, or refuses it once
 * public.photo_upload_door is closed.
 */
const UPLOAD = /^(.+)\/storage\/v1\/object\/((?!(?:sign|upload|public|authenticated|list|move|copy|info)\/)[^/?]+\/[^?]+)$/;

/** The photo an upload carries, as a plain body with its headers; null when it is not a photo. */
function photoRequest(init: RequestInit): RequestInit | null {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData)) return headers.get("content-type")?.startsWith("image/") ? init : null;
  // storage-js puts a file in a form, in a field with no name; Deno's form reader drops such a field.
  const file = init.body.get("");
  if (!(file instanceof Blob) || !file.type.startsWith("image/")) return null;
  headers.set("content-type", file.type);
  headers.set("cache-control", `max-age=${init.body.get("cacheControl") ?? 3600}`);
  return { ...init, headers, body: file };
}

export function photoUploadFetch(fetchImpl: typeof fetch): typeof fetch {
  return async (input, init) => {
    const method = init?.method?.toUpperCase();
    const target = typeof input === "string" && (method === "POST" || method === "PUT") ? UPLOAD.exec(input) : null;
    const photo = target && init ? photoRequest(init) : null;
    if (!target || !photo) return fetchImpl(input, init);
    try {
      const res = await fetchImpl(`${target[1]}/functions/v1/photo-upload/${target[2]}`, photo);
      if (res.headers.get("x-photo-upload")) return res;
    } catch (err) {
      // A cancelled upload stays cancelled. Anything else (a function that is not there fails its CORS check, which
      // reads as a network error) falls through to storage, whose own error is the one the caller sees.
      if (photo.signal?.aborted) throw err;
    }
    return fetchImpl(input, init);
  };
}
