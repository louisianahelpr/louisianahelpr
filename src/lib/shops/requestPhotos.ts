/**
 * SHO-327: photos on a custom order request (20261222070303). They live in a PRIVATE bucket no member can read or
 * write: the edge function shop-request-photos signs each upload and each viewing link after the database says who may
 * (the buyer adds; only that buyer and that shop's owner see them), and reads the bytes itself before a photo counts.
 */
import { supabase } from "@/integrations/supabase/client";
import { cleanListingPhoto, LISTING_PHOTO_UPLOAD_TYPES } from "@/lib/declutter/photos";
import { report } from "@/lib/errorLogger";
import { functionInvokeError } from "@/lib/supabaseResult";

const BUCKET = "shop-request-photos";
/** The most photos on one request (shops_custom_request_photo_slot checks it too). */
export const REQUEST_PHOTOS_MAX = 3;

async function invokeRequestPhotos(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.functions.invoke("shop-request-photos", { body });
  // Throws the function's own code and keeps the response, so a refused read is not sent twice.
  if (error) throw await functionInvokeError(error);
  return (data ?? {}) as Record<string, unknown>;
}

async function addOne(requestId: string, file: File): Promise<void> {
  const cleaned = await cleanListingPhoto(file);
  if (!LISTING_PHOTO_UPLOAD_TYPES.includes(cleaned.type)) throw new Error("photo_not_an_image");
  const { path, token } = await invokeRequestPhotos({ action: "upload_url", request_id: requestId });
  if (typeof path !== "string" || typeof token !== "string") throw new Error("request_photos_unavailable");
  const { error } = await supabase.storage.from(BUCKET).uploadToSignedUrl(path, token, cleaned, { contentType: cleaned.type });
  // Gives the place back, so a retry isn't refused as a fourth photo. The daily purge clears it if this fails too.
  // True when the photo turns out to be on the request already: its check passed and only the answer was lost.
  const giveBack = async (): Promise<boolean> => {
    try {
      await invokeRequestPhotos({ action: "remove", path });
    } catch (e) {
      if (e instanceof Error && e.message === "photo_already_added") return true;
      report(e, { tags: { area: "shops-request-photos", action: "free-place" } });
    }
    return false;
  };
  if (error) {
    await giveBack();
    throw error;
  }
  try {
    await invokeRequestPhotos({ action: "confirm", path });
  } catch (e) {
    // The function already deleted a file that isn't a photo, so there is no place to give back.
    if (e instanceof Error && e.message === "photo_not_an_image") throw e;
    if (!(await giveBack())) throw e;
  }
}

/** Adds the photos one at a time; returns the ones that did not go, so the member can try them again. */
export async function addRequestPhotos(requestId: string, files: File[]): Promise<File[]> {
  const left: File[] = [];
  for (const file of files.slice(0, REQUEST_PHOTOS_MAX)) {
    try {
      await addOne(requestId, file);
    } catch (e) {
      report(e, { tags: { area: "shops-request-photos", action: "add" } });
      left.push(file);
    }
  }
  return left;
}

/** One request's photos as short-lived links (10 minutes), for its buyer or its shop's owner. */
export async function fetchRequestPhotos(requestId: string): Promise<string[]> {
  const { photos } = await invokeRequestPhotos({ action: "view", request_ids: [requestId] });
  if (!Array.isArray(photos)) throw new Error("request_photos_unavailable");
  return photos
    .filter((p: { request_id?: unknown; url?: unknown }) => p?.request_id === requestId && typeof p.url === "string")
    .map((p: { url: string }) => p.url);
}
