/**
 * Declutter slice 4 client calls (docs/specs/declutter-auctions.md rows 14-15,
 * 18-19, 25-28, 45, 52, 93-99; B49-B58): pickup booking, the handover card,
 * the buyer's "I got it" (no QR, no 4-digit code: owner 2026-10-18), porch photos, "They didn't show", "Report a problem", reviews,
 * the seller's payout status and the admin problems queue.
 *
 * Every write is a declutter_* RPC; every rule (who, when, how much) is in SQL
 * (20261015042253), so this file is never the protection. A refusal carries
 * its plain words (RPC_ERROR_COPY) as `userMessage`; screens show
 * declutterErrorMessage(err).
 */
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { orderCardPart } from "@/lib/declutter/orderCards";
import { isStorageObjectPath } from "@/lib/storagePath";
import { unwrap } from "@/lib/supabaseResult";
import { fetchOrderPickupTimes } from "@/lib/declutter/orderPickupTimes";
import { loadAdminRpcErrorCopy, rpcErrorMessage } from "@/lib/lifecycleErrors";
import { cleanListingPhoto, LISTING_PHOTO_UPLOAD_TYPES } from "@/lib/declutter/photos";
import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import type { SellerWindow } from "@/lib/declutter/pickupSlots";
import type { ProblemCase, ProblemTalkRow } from "@/lib/declutter/adminProblemCase";
import { assertLivePhoto } from "@/lib/declutter/livePhoto";

function rpcData<T>(result: { data: T; error: { message: string } | null }, words: (e: unknown) => string | null): T {
  if (!result.error) return result.data;
  try {
    unwrap(result);
  } catch (thrown) {
    const e = thrown as Error & { userMessage?: string };
    const msg = words(thrown);
    if (msg && Object.isExtensible(e)) e.userMessage = msg;
    throw e;
  }
  return result.data;
}

export interface MyBooking {
  order_id: string;
  slot_start: string | null;
  slot_end: string | null;
  porch_mode: "all_day" | "until" | null;
  porch_until: string | null;
  /** Each side may move a booked time once (CHECK 0-1, row 52). Older rows read as 0. */
  buyer_reschedules?: number;
  seller_reschedules?: number;
  /** DBU-03: when the pickup window the buyer picked ends (the order's pickup_slot_end, while the order's time is this
   *  booking's). slot_end is always 30 minutes after the start, so it is never the end of a porch window. */
  window_end?: string | null;
  /** Porch pickup DAY (yyyy-mm-dd, owner 2026-10-28; 20261028225038). Absent before that migration reaches prod. */
  pickup_day?: string | null;
  /** D-NEW11: when the buyer last said "I'm on my way". Absent before that migration reaches prod. */
  buyer_on_way_at?: string | null;
  /** DEC-179: when the seller reported the buyer missed the pickup (declutter_report_no_show clears slot_start). */
  buyer_missed_at?: string | null;
}

export type { MyPayout } from "@/lib/declutter/payoutReads";
export { fetchMyPayouts } from "@/lib/declutter/payoutReads";

export async function fetchMyBookings(orderIds: string[]): Promise<MyBooking[]> {
  if (orderIds.length === 0) return [];
  const [res, times] = await Promise.all([
    // "*": pickup_day (20261028225038) is read when it exists, and the read never fails before that migration is live.
    supabase.from("declutter_bookings").select("*").in("order_id", orderIds),
    fetchOrderPickupTimes(orderIds),
  ]);
  const rows = (unwrap(res) ?? []) as MyBooking[];
  const byOrder = new Map(times.map((t) => [t.id, t]));
  return rows.map((b) => {
    const o = byOrder.get(b.order_id);
    const same = !!b.slot_start && !!o?.pickup_slot_start && Date.parse(o.pickup_slot_start) === Date.parse(b.slot_start);
    return { ...b, window_end: same ? o.pickup_slot_end : null };
  });
}

/** D-NEW11: the buyer tells the seller they're coming, on the pickup day. It only sends a notice. */
export async function onMyWay(orderId: string): Promise<"on_way" | "already"> {
  return rpcData(await supabase.rpc("declutter_on_my_way", { p_order_id: orderId }), (e) => rpcErrorMessage("declutter_on_my_way", e)) as "on_way" | "already";
}

/** Book (or move) the 30-minute pickup slot. */
export async function bookPickup(orderId: string, slotStartIso: string): Promise<{ result: string }> {
  return rpcData(
    await supabase.rpc("declutter_book_pickup", { p_order_id: orderId, p_slot_start: slotStartIso }),
    (e) => rpcErrorMessage("declutter_book_pickup", e),
  ) as unknown as { result: string };
}

/**
 * The porch DAYS the buyer may pick (owner 2026-10-28: "make porch just pick a day"): today until the
 * 7-day pickup deadline, on the seller's pickup weekdays (declutter_porch_days, 20261028225038). Null while
 * that migration has not reached prod: the screen then books a time as before.
 */
export async function fetchPorchDays(orderId: string): Promise<string[] | null> {
  const res = await supabase.rpc("declutter_porch_days", { p_order_id: orderId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_porch_days")) return null;
  const rows = rpcData(res, (e) => rpcErrorMessage("declutter_porch_days", e)) as unknown;
  // A SETOF date comes back as plain "yyyy-mm-dd" strings.
  return Array.isArray(rows) ? rows.map((r) => String(r)) : [];
}

/** Book or move the porch day (declutter_book_porch_day): the item is out all that day once the seller posts the photo. */
export async function bookPorchDay(orderId: string, day: string): Promise<{ result: string }> {
  return rpcData(
    await supabase.rpc("declutter_book_porch_day", { p_order_id: orderId, p_day: day }),
    (e) => rpcErrorMessage("declutter_book_porch_day", e),
  ) as unknown as { result: string };
}

/** Porch timing (row 97): "out all day" or "out until <time>". */
export async function setPorchTime(orderId: string, mode: "all_day" | "until", untilIso: string | null): Promise<void> {
  rpcData(
    await supabase.rpc("declutter_set_porch_time", { p_order_id: orderId, p_mode: mode, p_until: untilIso as string }),
    (e) => rpcErrorMessage("declutter_set_porch_time", e),
  );
}

type HandoverResult =
  | { result: "handed_over"; payout_id: string | null; by: string }
  | { result: "already_handed_over" }
  /** The seller's "Picked up" on a paid sale: recorded, and it waits for the buyer (owner 10-30). */
  | { result: "seller_confirmed" };

/** The buyer's "I got it" ('buyer'): the only way a person confirms a Declutter handover (owner 2026-10-18). */
export async function confirmHandover(orderId: string): Promise<HandoverResult> {
  // nullable-arg: p_code is always NULL now that handovers have no code (20261018183715 ignores it).
  return rpcData(
    await supabase.rpc("declutter_confirm_handover", { p_order_id: orderId, p_method: "buyer", p_code: null as unknown as string }),
    (e) => rpcErrorMessage("declutter_confirm_handover", e),
  ) as unknown as HandoverResult;
}

/**
 * The seller's "Picked up" on a pickup at the door (big items, porch_ok off; owner 2026-10-18):
 * completes the handover like the buyer's "I got it". The photo is optional; with one, `where` is the device's
 * position, checked against the handover place (20261028235709: the pickup address, or the meeting spot).
 */
export async function sellerPickedUp(orderId: string, photoPath: string | null, where: { lat: number; lng: number } | null = null): Promise<HandoverResult> {
  const res = await supabase.rpc("declutter_seller_picked_up", {
    p_order_id: orderId,
    p_photo_path: photoPath as string,
    p_lat: (where?.lat ?? null) as number,
    p_lng: (where?.lng ?? null) as number,
  });
  if (res.error) await discardRefusedHandoverPhoto(photoPath);
  return rpcData(res, (e) => rpcErrorMessage("declutter_seller_picked_up", e)) as unknown as HandoverResult;
}

/**
 * Porch photo (row 26). Seller: "Set out". Buyer: "Picked up"; it pays the
 * seller right away unless a problem is open (row 99, owner 2026-10-15). Both
 * are taken at the address (`where`, within 200 m; the seller's since
 * 20261028235709).
 */
export async function porchPhoto(
  orderId: string,
  photoPath: string,
  where: { lat: number; lng: number } | null,
): Promise<{ result: "set_out" | "picked_up" | "already_handed_over"; paid?: boolean; distance_m?: number }> {
  const res = await supabase.rpc("declutter_porch_photo", {
    p_order_id: orderId,
    p_photo_path: photoPath,
    p_lat: (where?.lat ?? null) as number,
    p_lng: (where?.lng ?? null) as number,
  });
  if (res.error) await discardRefusedHandoverPhoto(photoPath);
  return rpcData(res, (e) => rpcErrorMessage("declutter_porch_photo", e)) as unknown as { result: "set_out" | "picked_up" | "already_handed_over"; paid?: boolean; distance_m?: number };
}

/**
 * Clean (metadata stripped, like listing photos) and upload one handover
 * photo to `<uid>/declutter/handover/<order>/<file>`, the only path the SQL
 * accepts. Returns the path for porchPhoto / reportProblem.
 *
 * The bucket is PRIVATE (20261017055502): a porch photo shows the seller's
 * home, so it is never a public URL. Only the two sides of the order and
 * admins can read it, through a signed URL (storage createSignedUrl).
 */
const DECLUTTER_HANDOVER_BUCKET = "declutter-handover";
/** Clean a photo (metadata stripped, shrunk) into the one type the handover bucket's uploads use, or refuse it. */
async function cleanHandoverPhoto(file: File): Promise<File> {
  const cleaned = await cleanListingPhoto(file);
  if (!LISTING_PHOTO_UPLOAD_TYPES.includes(cleaned.type)) throw new Error("photo_not_uploaded");
  return cleaned;
}
/** Upload a cleaned photo to `path` in the private handover bucket: immutable, never overwriting. */
async function putHandoverPhoto(path: string, cleaned: File): Promise<string> {
  const { error } = await supabase.storage.from(DECLUTTER_HANDOVER_BUCKET).upload(path, cleaned, {
    contentType: "image/jpeg",
    upsert: false,
    cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL,
  });
  if (error) throw new Error("photo_not_uploaded");
  return path;
}
const photoNonce = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now()));
export async function uploadHandoverPhoto(userId: string, orderId: string, file: File): Promise<string> {
  // Live camera only (20261029002010): a photo taken more than 10 minutes ago is refused before it is uploaded.
  assertLivePhoto(file);
  const cleaned = await cleanHandoverPhoto(file);
  const nonce = photoNonce();
  const path = `${userId}/declutter/handover/${orderId}/${nonce}.jpg`;
  return putHandoverPhoto(path, cleaned);
}

/**
 * Declutter audit 1a #10: when a handover photo RPC (porch photo, seller "Picked up", seller "Delivered") refuses
 * the photo it was given (wrong place, too old, before the booked day), remove the uploaded file so a photo of
 * the member's home does not stay in storage. Best effort: it never throws and never replaces the RPC's own
 * error. The storage policy (20261029222816) lets the uploader delete only their own handover-folder file while
 * no handover row holds it, so a photo the RPC did attach is never removed here.
 */
export async function discardRefusedHandoverPhoto(path: string | null | undefined): Promise<void> {
  if (!isStorageObjectPath(path)) return;
  try {
    const { error } = await supabase.storage.from(DECLUTTER_HANDOVER_BUCKET).remove([path]);
    if (error) console.warn("[declutter] refused handover photo not removed", error.message);
  } catch (e) {
    // Best effort: the member sees the RPC's refusal, never this cleanup's failure.
    console.warn("[declutter] refused handover photo not removed", e instanceof Error ? e.message : String(e));
  }
}

/**
 * Audit 1b D2-7: one photo for a problem report or a refund request, cleaned and shrunk like every Declutter photo
 * (cleanListingPhoto: metadata stripped, at most 1920 px), to `<uid>/declutter/problem/<order>/<file>` (the signed-in
 * member's own folder), the folder declutter_handover_photo_access and declutter_report_problem accept. Evidence, not
 * a handover: a photo taken earlier (the damage when it was opened) is fine, so there is no live-camera check.
 */
export async function uploadProblemPhoto(orderId: string, file: File): Promise<string> {
  const { data: auth } = await supabase.auth.getSession();
  const uid = auth.session?.user.id;
  if (!uid) throw new Error("not_authenticated");
  const problemPhoto = await cleanHandoverPhoto(file);
  return putHandoverPhoto(`${uid}/declutter/problem/${orderId}/${photoNonce()}.jpg`, problemPhoto);
}

/**
 * DEC-492: the one photo a member may add to a strike appeal, cleaned and shrunk like every Declutter photo, to
 * `<uid>/declutter/appeal/<strike>/<file>` in the private bucket: only they and an admin (once it is on the appeal) read
 * it, and only while the strike is theirs, active and not yet appealed may it be uploaded (20261215195441).
 */
export async function uploadStrikeAppealPhoto(strikeId: string, file: File): Promise<string> {
  const { data: auth } = await supabase.auth.getSession();
  const uid = auth.session?.user.id;
  if (!uid) {
    throw new Error("not_authenticated");
  }
  const appealPhoto = await cleanHandoverPhoto(file);
  return putHandoverPhoto(`${uid}/declutter/appeal/${strikeId}/${photoNonce()}.jpg`, appealPhoto);
}

/**
 * Audit 11-10 F389: one photo on an order-chat message ("is it scratched?"), cleaned and shrunk like every Declutter
 * photo, to `<uid>/declutter/talk/<order>/<file>` in the same private bucket (20261112060000): only the order's two
 * sides read it (never across a block or a ban), and only while the chat is open may it be uploaded. The camera roll
 * is fine: it is a picture of the item, not proof of a handover.
 */
export async function uploadOrderTalkPhoto(orderId: string, file: File): Promise<string> {
  const { data: auth } = await supabase.auth.getSession();
  if (!auth.session?.user.id) throw new Error("not_authenticated");
  const uid = auth.session.user.id;
  const talkPhoto = await cleanHandoverPhoto(file);
  return putHandoverPhoto(`${uid}/declutter/talk/${orderId}/${photoNonce()}.jpg`, talkPhoto);
}

/** Boards 71/72/159: where the handover stands, for either side (declutter_my_handover; never a code). */
export interface MyHandover {
  order_id: string;
  status: "paid" | "handed_over";
  side: "buyer" | "seller";
  confirmed_at: string | null;
  /** Who made the handover: "buyer" ("I got it"), "seller", "auto", "admin"... (declutter_my_handover). */
  confirmed_by?: string | null;
  set_out_at: string | null;
  set_out_photo_path: string | null;
  /** Board 159 / Q2266: the seller's "Where exactly?" note (absent until 20261021023158 is on prod). */
  set_out_note?: string | null;
  picked_up_at: string | null;
  /** The seller's "Picked up" (owner 10-30, 20261031004529). Absent before that migration reaches prod. */
  seller_confirmed_at?: string | null;
  /** The buyer's no-show report, and when the seller's 24 hours to answer end. */
  no_show_reported_at?: string | null;
  no_show_answer_by?: string | null;
  /** DEC-175 (20261215210440): the seller's "the buyer missed it again", and when the buyer's 24 hours to answer end. */
  buyer_no_show_reported_at?: string | null;
  buyer_no_show_answer_by?: string | null;
  /** DEC-173 (Q4-95): the buyer's read only; the seller can't sell right now (declutter_seller_out). Absent before 20261210231722. */
  seller_out?: boolean;
}

export async function fetchMyHandover(orderId: string): Promise<MyHandover> {
  // One batched read for every order card asked in the same tick (orderCards; builder4b-1115 1b); alone when it has no answer.
  return orderCardPart(orderId, "handover", () => fetchMyHandoverAlone(orderId));
}

async function fetchMyHandoverAlone(orderId: string): Promise<MyHandover> {
  const res = await supabase.rpc("declutter_my_handover", { p_order_id: orderId });
  if (res.error) {
    const words = rpcErrorMessage("declutter_my_handover", res.error);
    throw Object.assign(new Error(res.error.message), words ? { userMessage: words } : {});
  }
  return res.data as unknown as MyHandover;
}

/**
 * Board 159 / Q2266: the seller's "Where exactly?" note, sent right after the porch photo. Returns the note as
 * saved, or "not_deployed" while migration 20261021023158 has not reached prod (the photo still went through).
 */
export async function porchNote(orderId: string, note: string): Promise<string | null | "not_deployed"> {
  const res = await supabase.rpc("declutter_porch_note", { p_order_id: orderId, p_note: note });
  if (res.error && isMissingRpcNamed(res.error, "declutter_porch_note")) return "not_deployed";
  return rpcData(res, (e) => rpcErrorMessage("declutter_porch_note", e)) as string | null;
}

/** A short-lived link to a handover photo (the two sides and admins may read it). */
export async function handoverPhotoUrl(path: string): Promise<string | null> {
  // Sign only a storage path, never a URL or anything else a row might hold (signedUrlOnlyForStoragePaths).
  if (!isStorageObjectPath(path)) return null;
  const { data, error } = await supabase.storage.from(DECLUTTER_HANDOVER_BUCKET).createSignedUrl(path, 600);
  if (error) {
    console.warn("[declutter] handover photo link failed", error.message);
    return null;
  }
  return data?.signedUrl ?? null;
}

/** "They didn't show", 15 minutes after the booked time (row 94). */
/** The seller's answer to a buyer's no-show report: a problem for Louisiana Helpr, with the money held. */
/** DEC-241 (fix queue 12-03 Q4-95): the seller's answer carries up to 3 photos from their problem folder, as the server takes. */
export async function answerNoShow(orderId: string, note: string, photoPaths: string[] = []): Promise<void> {
  rpcData(await supabase.rpc("declutter_answer_no_show", { p_order_id: orderId, p_note: note, p_photo_paths: photoPaths }), (e) => rpcErrorMessage("declutter_answer_no_show", e));
}

/**
 * DEC-175 (owner 2026-12-15 Q14 "A"): the buyer's answer to the seller's "missed it again", with up to 3 photos from
 * their problem folder: a problem for Louisiana Helpr, with the money held.
 */
export async function answerBuyerNoShow(orderId: string, note: string, photoPaths: string[] = []): Promise<void> {
  rpcData(await supabase.rpc("declutter_answer_buyer_no_show", { p_order_id: orderId, p_note: note, p_photo_paths: photoPaths }), (e) => rpcErrorMessage("declutter_answer_buyer_no_show", e));
}

/**
 * FTU-0810 (fix queue 12-03 Q4-95, 20261210231722): the seller who really missed it says so. The order closes now the
 * way an unanswered report closes at its 24 hours: the buyer gets everything back and the seller gets the strike.
 */
export async function sellerMissedIt(orderId: string): Promise<void> {
  rpcData(await supabase.rpc("declutter_seller_missed_it", { p_order_id: orderId }), (e) => rpcErrorMessage("declutter_seller_missed_it", e));
}

export async function reportNoShow(orderId: string): Promise<{ result: string }> {
  return rpcData(
    await supabase.rpc("declutter_report_no_show", { p_order_id: orderId }),
    (e) => rpcErrorMessage("declutter_report_no_show", e),
  ) as unknown as { result: string };
}

export type ProblemReason = "not_as_described" | "damaged" | "not_received" | "no_show" | "safety" | "other";

/** "Report a problem" (rows 15, 67, 96): any time until the seller is paid; it holds the money. */
export async function reportProblem(orderId: string, reason: ProblemReason, note: string, photoPaths: string[]): Promise<string> {
  return rpcData(
    await supabase.rpc("declutter_report_problem", { p_order_id: orderId, p_reason: reason, p_note: note, p_photo_paths: photoPaths }),
    (e) => rpcErrorMessage("declutter_report_problem", e),
  ) as string;
}

/** F360a (owner 11-11): what the reporting buyer says would make it right. Words only: no refund rule reads it. */
export type ProblemWants = "refund" | "swap_fix";

/**
 * F360a (20261111204024): the buyer who reported an OPEN problem saves "Refund me" or "Swap / fix it". A build newer
 * than the database (PGRST202) says so instead of failing silently; the report itself is already sent.
 */
export async function setProblemWants(problemId: string, wants: ProblemWants): Promise<ProblemWants> {
  const res = await supabase.rpc("declutter_problem_set_wants", { p_problem_id: problemId, p_wants: wants });
  if (res.error && isMissingRpcNamed(res.error, "declutter_problem_set_wants")) {
    throw new Error("Your report is sent. Saving what you'd like isn't available yet, so say it in the order chat.");
  }
  return rpcData(res, (e) => rpcErrorMessage("declutter_problem_set_wants", e)) as unknown as ProblemWants;
}

/** D2-3 (20261029225634): an order's newest problem as either side reads it (RLS: the two sides and admins). */
export interface OrderProblem {
  id: string;
  /** "system": nobody's report, a sale held 60 days with nobody speaking (20261031004529). */
  reporter_side: "buyer" | "seller" | "helpr" | "system";
  reason: ProblemReason;
  note: string;
  photo_paths: string[];
  // "withdrawn": the reporter took it back (B100, 20261030134109).
  status: "open" | "decided" | "withdrawn";
  created_at: string;
  /** The other side's words and photos; absent before 20261029225634 reaches prod. */
  other_side_note?: string | null;
  other_side_photo_paths?: string[];
  other_side_at?: string | null;
  /** DB-12 (20261030080104): what Louisiana Helpr decided, and when; null while open, absent before it reaches prod. */
  decision?: "refund_buyer" | "refund_part" | "pay_seller" | "delivery_damage" | "redeliver" | null;
  decided_at?: string | null;
}

/**
 * Audit 1030 DB-1: through the party-scoped read declutter_order_problem (20261030044444: buyer, seller or admin;
 * only the card's columns). The old select("*") was refused 42501 on prod for every member: authenticated's column
 * grant has no other_side_* or decided_by. Until the read is deployed (PGRST202) the granted columns are read, so the
 * card shows the report without the other side's words, instead of nothing.
 */
export async function fetchOrderProblem(orderId: string): Promise<OrderProblem | null> {
  // One batched read for every order card asked in the same tick (orderCards); alone for an order not the caller's (admins).
  return orderCardPart(orderId, "problem", () => fetchOrderProblemAlone(orderId));
}

async function fetchOrderProblemAlone(orderId: string): Promise<OrderProblem | null> {
  const res = await supabase.rpc("declutter_order_problem", { p_order_id: orderId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_order_problem")) {
    const rows = unwrap(
      await supabase.from("declutter_problems").select("id, reporter_side, reason, note, photo_paths, status, created_at")
        .eq("order_id", orderId).order("created_at", { ascending: false }).limit(1),
    );
    return ((rows ?? [])[0] ?? null) as OrderProblem | null;
  }
  return (rpcData(res, (e) => rpcErrorMessage("declutter_order_problem", e)) ?? null) as unknown as OrderProblem | null;
}

/**
 * B100 (owner 2026-10-30, 20261030134109): the member who reported an OPEN problem takes it back, until Louisiana
 * Helpr decides. The payout hold lifts and the 24-hour clocks run on from where they started. "already" when it was
 * taken back before. A build newer than the database (the RPC not deployed yet) says so instead of failing silently.
 */
export async function withdrawProblem(problemId: string): Promise<{ result: "withdrawn" | "already"; problem_id: string }> {
  const res = await supabase.rpc("declutter_withdraw_problem", { p_problem_id: problemId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_withdraw_problem")) {
    throw new Error("Taking back a report isn't available yet. Try again in a few minutes.");
  }
  return rpcData(res, (e) => rpcErrorMessage("declutter_withdraw_problem", e)) as unknown as { result: "withdrawn" | "already"; problem_id: string };
}

/** D2-3: the OTHER side of the sale adds their words (and up to 3 problem-folder photos) to an open problem. */
export async function addProblemSide(problemId: string, note: string, photoPaths: string[] = []): Promise<{ result: "added"; problem_id: string }> {
  return rpcData(
    await supabase.rpc("declutter_problem_add_side", { p_problem_id: problemId, p_note: note, p_photo_paths: photoPaths }),
    (e) => rpcErrorMessage("declutter_problem_add_side", e),
  ) as unknown as { result: "added"; problem_id: string };
}

/** Audit 1b D2-2: an order's open problem, as both sides see it on their order card. */
export interface OpenProblem {
  id: string;
  order_id: string;
  // "helpr": the Helpr on a Helpr delivery can report too (declutter_problems allows it; NIGHT-BUYINGopenpr-8 saw one).
  reporter_side: "buyer" | "seller" | "helpr" | "system";
  reason: ProblemReason;
  /** F360a (20261111204024): the reporting buyer's "Refund me" / "Swap / fix it"; absent before that is deployed. */
  buyer_wants?: ProblemWants | null;
  /** FTU-0820 (20261203201500): when we usually decide, 48 h after it opened; display only. Null on older problems. */
  decide_by?: string | null;
  /** DEC-569 review: the report's words; a 'system' problem's note says which system problem it is (isCheckProblem, ./checkProblem). */
  note?: string | null;
}

/**
 * Audit 1b D2-2: the open problems on these orders. Both sides read their own orders' problems
 * (RLS "declutter problems: the two sides and admins read", 20261015042253; column grant without decided_by).
 */
export async function fetchOpenProblems(orderIds: string[]): Promise<OpenProblem[]> {
  if (!orderIds.length) return [];
  const res = await supabase.from("declutter_problems").select("id, order_id, reporter_side, reason, buyer_wants, decide_by, note")
    .in("order_id", orderIds).eq("status", "open");
  // F360a: until 20261111204024 is live the column does not exist (42703 / PGRST204 naming buyer_wants); the problems
  // are read as before, without the buyer's choice. Not silent: said here. Any other error is thrown as before.
  if (res.error && /42703|PGRST204/.test(String(res.error.code ?? "")) && /buyer_wants/.test(res.error.message ?? "")) {
    console.warn("[declutter] the buyer's refund-or-swap choice is not readable yet; reading problems without it", res.error);
    const q = supabase.from("declutter_problems").select("id, order_id, reporter_side, reason, decide_by, note");
    return (unwrap(await q.in("order_id", orderIds).eq("status", "open")) ?? []) as OpenProblem[];
  }
  const rows = unwrap(res);
  return (rows ?? []) as OpenProblem[];
}

/** A review after the handover (row 45), both ways, blind until both or 14 days. */
/**
 * Q2265: `tags` go only when chosen, so the call works before and after migration 20261021023530. Before it
 * reaches prod a call WITH tags finds no 4-argument function (PGRST202): the review is sent without them, and
 * `tagsDropped` says so, so the sheet can tell the member (lh-authz-rls review #3).
 */
/**
 * A3-76: has the caller's own side of this order left its review (declutter_i_reviewed, 20261102015451)? Never the
 * other side's (the blind rule). Null while that migration has not reached prod: the device's own mark still works.
 */
export async function fetchIReviewed(orderId: string): Promise<boolean | null> {
  const res = await supabase.rpc("declutter_i_reviewed", { p_order_id: orderId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_i_reviewed")) return null;
  return rpcData(res, (e) => rpcErrorMessage("declutter_i_reviewed", e)) === true;
}

/**
 * Q4-34 DEC-505: once the caller has reviewed, has the other side reviewed this order too (declutter_both_reviewed,
 * 20261208035019)? Both reviews then show at once, before the 14 days. False until the caller's own review is in, so it
 * never tells anyone the other side reviewed first (the blind rule). Null while that migration has not reached prod.
 */
export async function fetchBothReviewed(orderId: string): Promise<boolean | null> {
  const res = await supabase.rpc("declutter_both_reviewed", { p_order_id: orderId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_both_reviewed")) return null;
  return rpcData(res, (e) => rpcErrorMessage("declutter_both_reviewed", e)) === true;
}

export async function leaveReview(
  orderId: string,
  stars: number,
  comment: string | null,
  tags: readonly string[] = [],
): Promise<{ id: string; tagsDropped: boolean }> {
  const base = { p_order_id: orderId, p_stars: stars, p_comment: comment as string };
  // One call site for both tries (rpcErrorCopyCoverage reads each call site's copy).
  const send = (args: typeof base & { p_tags?: string[] }) => supabase.rpc("declutter_leave_review", args);
  let res = await send(tags.length ? { ...base, p_tags: [...tags] } : base);
  let tagsDropped = false;
  if (tags.length && res.error && isMissingRpcNamed(res.error, "declutter_leave_review")) {
    console.warn("[declutter] review tags not deployed yet; sending the review without them");
    tagsDropped = true;
    res = await send(base);
  }
  return { id: rpcData(res, (e) => rpcErrorMessage("declutter_leave_review", e)) as string, tagsDropped };
}

/**
 * The seller's pickup windows (deep audit #2 + #58; 20261028195840): for a live or reserved listing (any signed-in
 * member), or for an order (its paid buyer, its seller, its assigned Helpr) with the 7-day pickup deadline. Null
 * until the reads are deployed (PGRST202), so the screens fall back to what they showed before.
 */
export async function fetchItemPickupWindows(itemId: string, guest = false): Promise<SellerWindow[] | null> {
  if (guest) {
    // V-213: a guest reads declutter_guest_item_pickup_windows (20261204054627, anon only). It raises nothing of its
    // own (an item a guest may not open answers zero rows), so a failure is the transport's.
    const g = await supabase.rpc("declutter_guest_item_pickup_windows", { p_item_id: itemId });
    if (g.error && isMissingRpcNamed(g.error, "declutter_guest_item_pickup_windows")) return null;
    return (rpcData(g, () => null) ?? []) as SellerWindow[];
  }
  const res = await supabase.rpc("declutter_item_pickup_windows", { p_item_id: itemId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_item_pickup_windows")) return null;
  return (rpcData(res, (e) => rpcErrorMessage("declutter_item_pickup_windows", e)) ?? []) as SellerWindow[];
}

/** DEC-386: the weekdays (0 = Sunday .. 6 = Saturday, Central) on which the giver's pick can book a free ask for this
 *  item (declutter_free_ask_weekdays, 20261209211500; declutter_request_free_at refuses any other day). Null on an
 *  older server (every day, as before). */
export async function fetchFreeAskWeekdays(itemId: string): Promise<number[] | null> {
  const res = await supabase.rpc("declutter_free_ask_weekdays", { p_item_id: itemId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_free_ask_weekdays")) return null;
  return (rpcData(res, (e) => rpcErrorMessage("declutter_free_ask_weekdays", e)) ?? []) as number[];
}

export async function fetchOrderPickupWindows(orderId: string): Promise<{ windows: SellerWindow[]; latestPickupAt: string | null } | null> {
  const res = await supabase.rpc("declutter_order_pickup_windows", { p_order_id: orderId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_order_pickup_windows")) return null;
  const rows = (rpcData(res, (e) => rpcErrorMessage("declutter_order_pickup_windows", e)) ?? []) as (SellerWindow & { latest_pickup_at: string | null })[];
  return { windows: rows.map(({ weekday, starts, ends }) => ({ weekday, starts, ends })), latestPickupAt: rows[0]?.latest_pickup_at ?? null };
}

/** The exact pickup address: the paid buyer and the seller only (rows 27, 98). No point for the buyer until the seller confirms it (FTU-0850). */
export async function fetchItemAddress(itemId: string): Promise<{ pickup_address: string; pickup_lat: number | null; pickup_lng: number | null } | null> {
  const rows = rpcData(
    await supabase.rpc("declutter_item_address", { p_item_id: itemId }),
    (e) => rpcErrorMessage("declutter_item_address", e),
  );
  return (rows?.[0] ?? null) as { pickup_address: string; pickup_lat: number | null; pickup_lng: number | null } | null;
}

/**
 * Admin "Declutter problems" card: decide refund the buyer / pay the seller, by fault, optional strike.
 * `falseReport` (AL-5, 20261029000048): the report was false, so its reporter gets a Declutter strike for it. Sent
 * only when true, so the five-argument call stays valid against a database without the new parameter.
 */
export async function adminDecideProblem(
  problemId: string,
  decision: "refund_buyer" | "pay_seller" | "refund_part",
  /** "helpr" (LEAD-ADMIN-HELPR-FAULT, 20261101000817): a Helpr delivery the Helpr took and never brought; refund only. */
  fault: "seller" | "buyer" | "none" | "helpr",
  strike: boolean,
  note: string | null,
  falseReport = false,
  /** D2-14 (20261029231235): exactly this much of the item price back; only with "refund_part". */
  partCents: number | null = null,
): Promise<Record<string, unknown>> {
  const res = await supabase.rpc("declutter_admin_decide_problem", {
    p_problem_id: problemId, p_decision: decision, p_fault: fault, p_strike: strike, p_note: note as string,
    ...(falseReport ? { p_false_report: true } : {}),
    ...(decision === "refund_part" && partCents !== null ? { p_part_cents: partCents } : {}),
  });
  // Admin-only copy is fetched only on a refusal (lifecycleErrors.ts, loadAdminRpcErrorCopy).
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_decide_problem", e) ?? null) as unknown as Record<string, unknown>;
}

/**
 * Admin "Declutter problems" card, a delivery the Helpr has (row 43, slice 5):
 * damaged in delivery. The buyer gets everything back, the seller is still
 * paid, the Helpr is not paid and gets a delivery strike
 * (declutter_admin_decide_delivery_damage, 20261017055505).
 */
export async function adminDecideDeliveryDamage(problemId: string, note: string | null): Promise<Record<string, unknown>> {
  const res = await supabase.rpc("declutter_admin_decide_delivery_damage", { p_problem_id: problemId, p_note: note as string });
  // Admin-only copy is fetched only on a refusal, as for adminDecideProblem.
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_decide_delivery_damage", e) ?? null) as unknown as Record<string, unknown>;
}

/** BUY-36 (20261031231150): a delivery the Helpr has and can't finish: nobody's fault, or the Helpr's. */
export async function adminDecideStuckDelivery(problemId: string, fault: "none" | "helpr", note: string | null): Promise<Record<string, unknown>> {
  const res = await supabase.rpc("declutter_admin_decide_stuck_delivery", { p_problem_id: problemId, p_fault: fault, p_note: note as string });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_decide_stuck_delivery", e) ?? null) as unknown as Record<string, unknown>;
}

/**
 * DEC-204 (fix queue Q4-02, 20261207034903): "Send it to another Helpr" after a Helpr's "the seller wasn't there". The
 * problem closes as 'redeliver', the delivery goes back up for Helprs and the sale goes on; no money moves. Whose fault:
 * the seller's or nobody's; a strike only on the seller.
 */
export async function adminRedeliverProblem(problemId: string, fault: "seller" | "none", strike: boolean, note: string | null): Promise<Record<string, unknown>> {
  const res = await supabase.rpc("declutter_admin_redeliver_problem", { p_problem_id: problemId, p_fault: fault, p_strike: strike, p_note: note as string });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_redeliver_problem", e) ?? null) as unknown as Record<string, unknown>;
}

/**
 * A2-13 (audit2 SH2-4, 2026-10-28): what the admin needs to decide a problem
 * without opening the database: the item, what was paid, both people and the
 * handover photos with their time and place. RLS gives an admin
 * declutter_problems and profiles but not the order, its items or the
 * handover, so these come from the admin-only declutter_admin_open_problems
 * (builder 1). Until it is on prod the card shows what it always showed.
 */
export interface AdminProblemDetail {
  handover: string | null;
  /** The order's status ('paid', 'handed_over', ...): a part refund is offered only after the handover (D2-14). */
  order_status?: string | null;
  items_cents: number | null;
  bundle_discount_cents: number | null;
  delivery_cents: number | null;
  premium_cents: number | null;
  tax_cents: number | null;
  total_cents: number | null;
  paid_at: string | null;
  item_titles: string[];
  item_photo_paths: string[];
  buyer_name: string | null;
  seller_name: string | null;
  set_out_photo_path: string | null;
  set_out_at: string | null;
  picked_up_photo_path: string | null;
  picked_up_at: string | null;
  picked_up_distance_m: number | null;
  confirmed_at: string | null;
  confirmed_by: string | null;
  /** True when a Helpr carries this order: only then is "Damaged in delivery" a decision (audit2 SH2-4). */
  helpr_delivery: boolean | null;
  /** D2-3 / D2-14 (20261029231235): the other side's words and photos, and the seller's last part offer. Absent before. */
  other_side_note?: string | null;
  other_side_photo_paths?: string[] | null;
  /**
   * DEC-236 (20261213072439): on a Helpr- or system-reported problem the buyer's own side (other_side_* is then the
   * seller's). Absent before.
   */
  buyer_side_note?: string | null;
  buyer_side_photo_paths?: string[] | null;
  refund_offer_cents?: number | null;
  /**
   * DEC-155 (Q1-06 review, 20261203201746): the porch photo from a missed pickup. The seller's missed-pickup report
   * clears set_out_photo_path for the rebooked pickup and keeps the old photo here as evidence. Absent before.
   */
  missed_set_out_photo_path?: string | null;
  /** DEC-577 (20261209205500): the two people's ids (for their profiles and a message) and active Declutter strikes. */
  buyer_id?: string | null;
  seller_id?: string | null;
  buyer_strikes?: number | null;
  seller_strikes?: number | null;
  /** DEC-257: what the buyer asked for on their report. Absent before 20261209205500. */
  buyer_wants?: "refund" | "swap_fix" | null;
  /** DEC-244: the refund request behind the problem (its words, photos, state, return proof, the seller's answer). */
  refund_reason?: string | null;
  refund_note?: string | null;
  refund_photo_paths?: string[] | null;
  refund_status?: string | null;
  return_way?: string | null;
  return_dropped_off_at?: string | null;
  return_photo_path?: string | null;
  returned_photo_path?: string | null;
  refund_seller_note?: string | null;
  /**
   * DEC-604 (20261213073124): the problem's case facts and its chat, in the list read itself (the card then makes no
   * case or talk read of its own). Absent (undefined) before that migration; null case = no row.
   */
  case_facts?: ProblemCase | null;
  talk?: ProblemTalkRow[] | null;
}
export interface AdminProblem {
  id: string;
  order_id: string;
  /** "system": nobody's report, a sale held 60 days with nobody speaking (20261031004529). */
  reporter_side: "buyer" | "seller" | "helpr" | "system";
  reason: string;
  note: string;
  photo_paths: string[] | null;
  created_at: string;
  /** null while declutter_admin_open_problems is not on prod. */
  detail: AdminProblemDetail | null;
  /** A3-74 (20261102041000): a refund Louisiana Helpr decides usually by then (display only). */
  decide_by?: string | null;
}

/**
 * A3-74 (lead 11-01): the queue shows each problem's decide_by and puts the overdue ones first (oldest due first), the
 * rest in the order they came. Read straight from declutter_problems (admins read every problem). A failed read keeps
 * the queue as it was, reported (a missing time must never blank the decisions).
 */
export async function withDecideBy(rows: AdminProblem[], now = Date.now()): Promise<AdminProblem[]> {
  if (!rows.length) return rows;
  const res = await supabase.from("declutter_problems").select("id, decide_by").in("id", rows.map((r) => r.id));
  if (res.error) {
    const { report } = await import("@/lib/errorLogger");
    report(res.error, { severity: "warning", tags: { source: "DeclutterProblemsCard.decideBy" } });
    return rows;
  }
  const by = new Map((res.data ?? []).map((d: { id: string; decide_by: string | null }) => [d.id, d.decide_by]));
  const out = rows.map((r) => ({ ...r, decide_by: by.get(r.id) ?? null }));
  const due = (r: AdminProblem) => (r.decide_by ? new Date(r.decide_by).getTime() : Infinity);
  const overdue = out.filter((r) => due(r) < now).sort((a, b) => due(a) - due(b));
  return [...overdue, ...out.filter((r) => !(due(r) < now))];
}
type AdminProblemRow = Omit<AdminProblemDetail, "item_titles" | "item_photo_paths"> & {
  problem_id: string; order_id: string; reporter_side: AdminProblem["reporter_side"]; reason: string; note: string;
  problem_photo_paths: string[] | null; reported_at: string; item_titles: string[] | null; item_photo_paths: string[] | null;
};

/**
 * `includeTest`: the admin's "Show test listings" switch (audit 1028 part 2, D2-4). The server hides every problem on
 * a test (is_seed) order unless p_include_test, so without it a test-account problem could never be decided in the UI.
 */
export async function fetchOpenProblemsWithDetail(includeTest = false, opts: { withCase?: boolean } = {}): Promise<AdminProblem[]> {
  // DEC-604 review: a count (the admin rail badge) asks withCase false, so the server runs no per-problem case or chat
  // read. Only sent when false, so the card's call is the same one-argument call an older server answers.
  const res = await supabase.rpc("declutter_admin_open_problems",
    opts.withCase === false ? { p_include_test: includeTest, p_with_case: false } : { p_include_test: includeTest });
  if (res.error && isMissingRpcNamed(res.error, "declutter_admin_open_problems")) {
    const rows = (await fetchOpenProblemsForAdmin()) as Omit<AdminProblem, "detail">[];
    return rows.map((r) => ({ ...r, detail: null }));
  }
  // Admin-only copy is fetched only on a refusal (lifecycleErrors.ts, loadAdminRpcErrorCopy).
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  const rows = (rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_open_problems", e) ?? null) ?? []) as unknown as AdminProblemRow[];
  return rows.map(({ problem_id, problem_photo_paths, reported_at, order_id, reporter_side, reason, note, item_titles, item_photo_paths, ...d }) => ({
    id: problem_id, order_id, reporter_side, reason, note, photo_paths: problem_photo_paths, created_at: reported_at,
    detail: { ...d, item_titles: item_titles ?? [], item_photo_paths: item_photo_paths ?? [] },
  }));
}

/** Open problems for the admin card (RLS: admins read every problem). */
export async function fetchOpenProblemsForAdmin() {
  const rows = unwrap(
    await supabase
      .from("declutter_problems")
      .select("id, order_id, reporter_side, reason, note, photo_paths, created_at")
      .eq("status", "open")
      .order("created_at", { ascending: true }),
  );
  return rows ?? [];
}

/**
 * DEC-383 (fix queue 12-03, small call S3): either side calls off a booked free pickup before its time, with no strike
 * and no pause (declutter_cancel_free_pickup, 20261210180000). The giver chooses whether the item goes back up
 * (`backUp`, so the others who asked can be picked) or stays down ("It's gone").
 */
export async function cancelFreePickup(orderId: string, backUp = true): Promise<{ result: "cancelled"; side: "buyer" | "seller"; back_up: boolean }> {
  return rpcData(
    await supabase.rpc("declutter_cancel_free_pickup", { p_order_id: orderId, p_back_up: backUp }),
    (e) => rpcErrorMessage("declutter_cancel_free_pickup", e),
  ) as unknown as { result: "cancelled"; side: "buyer" | "seller"; back_up: boolean };
}
