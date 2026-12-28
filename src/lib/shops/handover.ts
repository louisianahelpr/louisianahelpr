/**
 * Shops handover and payout (Shops M2, migration 20261018211820_shops_handover_payout;
 * docs/specs/local-shops-prep.md L23, L40; owner pop-up 2026-10-18: each shop
 * picks "left out" or "in person", NO codes anywhere).
 *
 *   left out ('porch'): the shop marks the order ready WITH a photo; the buyer
 *     taps "I got it"; else the shop is paid 48 h after the later of the photo
 *     and the start of the ready day (H5; shop_handover_sweep's rule).
 *   in person ('in_person'): the buyer taps "I got it", or the shop taps
 *     "Handed over" and the shop is paid 48 h later unless the buyer reports a
 *     problem (H5, Declutter's 10-30 rule, migration 20261105182903). If nobody
 *     taps, the money stays held and both are nudged; nothing pays on its own.
 *
 * Every RPC refusal comes back with its plain words (rpcErrorMessage). The
 * shop's payout is written by the server at the handover and sent by the money
 * cron; members only read their own rows (RLS).
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { t } from "@/lib/i18n/language";
// SHO-441: the by-hand payout lines are screen words (shb.payout.*, shb.pickupErr.*). Their dictionary rides with the
// screen that draws them (ShopHandoverActions imports enShopsBrowse), not here: this module sits in signed-in-deep, and
// a register-on-import there gave that chunk a side effect every importer had to fetch (Q178, 12-03 train).
import { cleanListingPhoto, LISTING_PHOTO_UPLOAD_TYPES } from "@/lib/declutter/photos";
import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { isStorageObjectPath } from "@/lib/storagePath";
import { rpcErrorMessage, SHOPS_PICKUP_DELIVERY_COPY } from "./rpcErrorCopy";
import { chargeOrderRest } from "./orders";
import { SHOPS_ERROR_COPY } from "./errors";
import { handoverUntil } from "./handoverWords";
import { shopLocale } from "./shopLocale";
import { isMissingRpcNamed } from "@/lib/missingRpc";

export type HandoverMode = "porch" | "in_person";

/** The two choices in the words a buyer reads before paying; `shop` is what the shop reads when it picks (SHO-083:
 * in the shop's own voice; SHO-073: the porch choice names what a missing ready photo costs, as shop_refund_sweep does). */
export const HANDOVER_MODE_TEXT: Record<HandoverMode, { label: string; detail: string; shop: { label: string; detail: string } }> = {
  in_person: {
    shop: {
      label: "Hand it over in person (default)",
      detail: "You hand the order to the buyer. They tap \"I got it\", or you tap \"Handed over\" and you're paid 48 hours later unless they report a problem.",
    },
    label: "Pick up in person",
    detail: "The buyer picks the order up from you and taps \"I got it\". Or you tap \"Handed over\", and you're paid 48 hours later unless the buyer reports a problem.",
  },
  porch: {
    shop: {
      label: "Leave it out with a photo",
      detail: "You leave the order out at your pickup spot and take a photo. You're paid 48 hours after the photo, or after the ready day starts if that's later, unless the buyer reports a problem. No ready photo by 3 days after the ready date: the buyer is refunded in full, the card cost comes out of your next payout, and it counts as a Shops strike.",
    },
    label: "Left out for pickup",
    detail: "You leave the order out and take a photo of it. The buyer taps \"I got it\". With your photo, you're paid 48 hours after the photo (or after the ready day starts, if that is later) unless the buyer reports a problem.",
  },
};
export const HANDOVER_MODES = Object.keys(HANDOVER_MODE_TEXT) as HandoverMode[];

/** The handover row both sides read (no code: there is none). */
export interface ShopHandover {
  ready_at: string | null;
  ready_photo_path: string | null;
  confirmed_at: string | null;
  confirmed_how: "buyer" | "auto" | "admin" | null;
  problem_at: string | null;
  /** H5: the shop's "Handed over" tap (in person); the buyer then has 48 hours. */
  shop_confirmed_at?: string | null;
  /** The open problem's words (both sides read them); who opened it shows in how they start (problemIsBuyers). */
  problem_note?: string | null;
  /** SHO-255: when the shop last gave its side of the open problem (its words are for admins only). */
  shop_side_at?: string | null;
  /** SHO-255 review: when the buyer took a report back; a taken-back report can't be sent again (20261209091011). */
  problem_withdrawn_at?: string | null;
  /** SHO-300: the shop said the buyer missed the order; the buyer has 48 hours to answer. */
  no_show_at?: string | null;
  /** SMA-01: from when the shop may report a no-show (later when the buyer was told late that it was ready). */
  no_show_from?: string | null;
  /** SHO-263: the buyer reported a problem in the 24 hours after "I got it". */
  reported_after_at?: string | null;
}

/** A payout the shop reads on its dashboard. */
export interface ShopPayout {
  id: string;
  order_id: string;
  items_cents: number;
  debt_cents: number;
  /** H4: the one-time account setup fee taken from this payout (also inside debt_cents). 0 on almost every row. */
  setup_fee_cents?: number | null;
  amount_cents: number;
  status: "pending" | "succeeded" | "failed" | "nothing_due" | "held_for_review" | "settled_by_hand";
  /** SHO-441: how many times sending it was tried; at 12 the money job stops and Louisiana Helpr sends it by hand. */
  attempts?: number | null;
  created_at: string;
  executed_at: string | null;
  /** SHO-263: when the money is sent (24 hours after the buyer's "I got it"). */
  next_attempt_at?: string | null;
}

function rpcFail(error: { message: string }, words: string | null | undefined): never {
  throw Object.assign(new Error(error.message), error, words ? { userMessage: words } : {});
}

export const handoverModeOf = (row: unknown): HandoverMode => ((row as { handover_mode?: HandoverMode } | null)?.handover_mode ?? "in_person");
export async function fetchHandoverMode(shopId: string): Promise<HandoverMode> {
  return handoverModeOf(unwrap(await supabase.from("shops").select("handover_mode").eq("id", shopId).maybeSingle()));
}

export async function setHandoverMode(mode: HandoverMode): Promise<HandoverMode> {
  const { data, error } = await supabase.rpc("shops_set_handover_mode", { p_mode: mode });
  if (error) rpcFail(error, rpcErrorMessage("shops_set_handover_mode", error));
  return data as HandoverMode;
}

/** The handover rows of the given orders (RLS: the member's own orders only), by order id. */
export async function fetchHandovers(orderIds: string[]): Promise<Map<string, ShopHandover>> {
  if (orderIds.length === 0) return new Map();
  const base = "order_id, ready_at, ready_photo_path, confirmed_at, confirmed_how, problem_at, shop_confirmed_at, problem_note";
  const pick = (cols: string) => supabase.from("shop_handovers").select(cols).in("order_id", orderIds);
  let res = await pick(`${base}, shop_side_at, problem_withdrawn_at, no_show_at, reported_after_at, no_show_from`);
  // SMA-01: no_show_from is new (20261228132711); before it is live the card reads the row without it.
  if (res.error?.code === "42703" || res.error?.code === "42501") res = await pick(`${base}, shop_side_at, problem_withdrawn_at, no_show_at, reported_after_at`);
  // SHO-263/SHO-300: no_show_at and reported_after_at are new (20261222200302). Until that migration is live they are
  // missing (42703) or not readable (42501), and the card still loads without them.
  if (res.error?.code === "42703" || res.error?.code === "42501") res = await pick(`${base}, shop_side_at, problem_withdrawn_at`);
  // SHO-255: shop_side_at and problem_withdrawn_at are new (20261209061500). Until that migration is live the columns
  // are missing (42703), and the card must still load, so it reads without them.
  if (res.error?.code === "42703") res = await pick(base);
  const rows = unwrap(res) as unknown as Array<ShopHandover & { order_id: string }> | null;
  return new Map((rows ?? []).map((r) => [r.order_id, r]));
}

/**
 * The shop's payouts for the given orders, newest first (RLS: its own orders only). SHO-258: read by the card's own
 * order ids, so an older order never loses its payout line behind a newest-100 cut.
 */
export async function fetchMyShopPayouts(orderIds: string[]): Promise<ShopPayout[]> {
  if (orderIds.length === 0) return [];
  const base = "id, order_id, items_cents, debt_cents, setup_fee_cents, amount_cents, status, attempts, created_at, executed_at";
  const pick = (cols: string) => supabase.from("shop_payouts").select(cols)
    .in("order_id", orderIds).order("created_at", { ascending: false });
  let res = await pick(`${base}, next_attempt_at`);
  // SHO-263: next_attempt_at becomes readable with 20261222200302; before that the read is refused (42501), and the
  // payout line still shows without its date.
  if (res.error?.code === "42501" || res.error?.code === "42703") res = await pick(base);
  return (unwrap(res) ?? []) as unknown as ShopPayout[];
}

/**
 * SMA-11: what still keeps a shop from closing once its orders are done (shops_close_my_shop's shop_has_unsettled_orders
 * covers both): a buyer's open problem report, or a payout not sent yet. null: nothing.
 */
export async function fetchShopCloseBlock(shopId: string): Promise<"problem" | "payout" | null> {
  const [problems, payouts] = await Promise.all([
    supabase.from("shop_handovers").select("order_id, shop_orders!inner(shop_id, status)").eq("shop_orders.shop_id", shopId)
      .not("shop_orders.status", "in", "(refunded,partially_refunded)").not("problem_at", "is", null).is("confirmed_at", null).limit(1),
    supabase.from("shop_payouts").select("id, shop_orders!inner(shop_id)").eq("shop_orders.shop_id", shopId)
      .in("status", ["pending", "failed"]).limit(1),
  ]);
  if ((unwrap(problems) ?? []).length > 0) return "problem";
  return (unwrap(payouts) ?? []).length > 0 ? "payout" : null;
}

const SHOP_HANDOVER_BUCKET = "shop-handover";
/**
 * Clean (metadata stripped, like listing photos) and upload the shop's ready
 * photo to `<uid>/shops/handover/<order>/<file>`, the only path the SQL takes.
 * The bucket is PRIVATE: a left-out order's photo shows where the shop is.
 */
export async function uploadReadyPhoto(userId: string, orderId: string, file: File): Promise<string> {
  const cleaned = await cleanListingPhoto(file);
  if (!LISTING_PHOTO_UPLOAD_TYPES.includes(cleaned.type)) throw new Error("photo_not_uploaded");
  const nonce = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now());
  const path = `${userId}/shops/handover/${orderId}/${nonce}.jpg`;
  const { error } = await supabase.storage.from(SHOP_HANDOVER_BUCKET).upload(path, cleaned, {
    contentType: "image/jpeg",
    upsert: false,
    cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL,
  });
  if (error) throw Object.assign(new Error("photo_not_uploaded"), { userMessage: "That photo didn't finish uploading. Try again." });
  return path;
}

/** A short-lived link to the ready photo (the two sides and admins may read it). */
export async function readyPhotoUrl(path: string): Promise<string | null> {
  if (!isStorageObjectPath(path)) return null;
  const { data, error } = await supabase.storage.from(SHOP_HANDOVER_BUCKET).createSignedUrl(path, 600);
  if (error) {
    console.warn("[shops] ready photo link failed", error.message);
    return null;
  }
  return data?.signedUrl ?? null;
}

/** The shop: ready (left out: photoPath required; in person: optional). */
/**
 * SHO-267: the server's answer ('ready', or 'already_handed_over' when the buyer finished the order first), so the
 * toast never says "The buyer is told" for a tap that told nobody.
 */
export async function markReady(orderId: string, photoPath: string | null): Promise<string | null> {
  const { data, error } = await supabase.rpc("shops_mark_ready", { p_order_id: orderId, p_photo_path: photoPath as string });
  // SHO-265: a deposit order's ready photo waits for the rest (charged from the ready date); say so to the shop, never
  // "We've asked the buyer to pay it" (nobody was asked yet).
  if (error) rpcFail(error, balanceNotPaid(error) ? wordsOr("sho.ho.photoAfterRestErr") : rpcErrorMessage("shops_mark_ready", error));
  return rpcResult(data);
}

/** SHO-265: the balance gate's refusal (trg_shop_handovers_balance_gate), whatever RPC it came through. */
function balanceNotPaid(error: { message?: string }): boolean {
  return /balance_not_paid/.test(error.message ?? "");
}
/** A Shops sentence once its dictionary is loaded (the screen loads it); the generic balance words before then. */
function wordsOr(key: "sho.ho.photoAfterRestErr" | "sho.ho.payRestFirst"): string {
  const words = t(key);
  return words && words !== key ? words : SHOPS_ERROR_COPY.balance_not_paid;
}

/** The `result` of a handover RPC's jsonb answer (null when it has none). */
function rpcResult(data: unknown): string | null {
  const r = (data as { result?: unknown } | null)?.result;
  return typeof r === "string" ? r : null;
}

/** The shop (in person): "Handed over". Never finishes the order: the buyer has 48 hours to report a problem. */
export async function markHandedOver(orderId: string): Promise<string | null> {
  // SHO-267: 'marked', 'already_marked', or 'already_handed_over' (the buyer tapped "I got it" first): no error on the
  // last two, so the caller words the toast from the answer, never "The buyer has 48 hours" on a finished order.
  const { data, error } = await supabase.rpc("shops_mark_handed_over", { p_order_id: orderId });
  if (!error) return rpcResult(data);
  // Custom orders (50% deposit): the rest is not paid yet. The tap tries the saved card once, then hands over only
  // if it took; otherwise the refusal's own words stand (the buyer has been asked to pay it).
  if (/balance_not_paid/.test(error.message ?? "")) {
    const { paid } = await chargeOrderRest(orderId);
    if (paid) {
      const again = await supabase.rpc("shops_mark_handed_over", { p_order_id: orderId });
      if (!again.error) return rpcResult(again.data);
      rpcFail(again.error, rpcErrorMessage("shops_mark_handed_over", again.error));
    }
  }
  rpcFail(error, rpcErrorMessage("shops_mark_handed_over", error));
}

/**
 * SHO-251: a Helpr delivery's "I got it" refusals in the member's language. The table's English (SHOPS_PICKUP_DELIVERY_COPY)
 * is also the English of each shb.pickupErr.* key; every other code keeps rpcErrorMessage's words.
 */
function pickupWords(words: string | null): string | null {
  const code = (Object.keys(SHOPS_PICKUP_DELIVERY_COPY) as (keyof typeof SHOPS_PICKUP_DELIVERY_COPY)[])
    .find((c) => SHOPS_PICKUP_DELIVERY_COPY[c] === words);
  return code ? t(`shb.pickupErr.${code}`) : words;
}

/** The buyer: "I got it". The shop is owed right away. */
export async function confirmPickup(orderId: string): Promise<void> {
  const { error } = await supabase.rpc("shops_confirm_pickup", { p_order_id: orderId });
  // SHO-265: the buyer reads the buyer's step (pay the rest), not a sentence about "the buyer".
  if (error) rpcFail(error, balanceNotPaid(error) ? wordsOr("sho.ho.payRestFirst") : pickupWords(rpcErrorMessage("shops_confirm_pickup", error)));
}

/**
 * S018 (Shops audit 11-12): the buyer's optional problem photo, cleaned like every listing photo (metadata/GPS
 * stripped), into `<uid>/shops/problem/<order>/<file>` of the same PRIVATE bucket (20261112090512). Only the buyer and
 * an admin can read it; the shop never does.
 */
async function uploadProblemPhoto(userId: string, orderId: string, file: File): Promise<string> {
  const cleaned = await cleanListingPhoto(file);
  if (!LISTING_PHOTO_UPLOAD_TYPES.includes(cleaned.type)) throw new Error("photo_not_uploaded");
  const nonce = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now());
  const path = `${userId}/shops/problem/${orderId}/${nonce}.jpg`;
  // Never overwrites (upsert off), as the ready photo.
  const { error } = await supabase.storage.from(SHOP_HANDOVER_BUCKET).upload(path, cleaned, { contentType: "image/jpeg", cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL, upsert: false });
  if (error) throw Object.assign(new Error("photo_not_uploaded"), { userMessage: "That photo didn't finish uploading. Try again." });
  return path;
}

/** True for a buyer's problem photo path (shop-handover bucket); a Helpr's answer photo lives in helpr-tasks. */
export function isShopProblemPhotoPath(path: string | null | undefined): boolean {
  return typeof path === "string" && path.split("/")[1] === "shops" && path.split("/")[2] === "problem";
}

/**
 * The buyer did not get it: no automatic finish and no payout until Louisiana Helpr decides. With a photo, the photo
 * is uploaded first; a refused report removes its unsent upload (the server's DELETE policy allows only that).
 */
export async function reportNotReceived(orderId: string, note: string, photo?: { userId: string; file: File } | null): Promise<void> {
  const photoPath = photo ? await uploadProblemPhoto(photo.userId, orderId, photo.file) : null;
  const { error } = await supabase.rpc("shops_report_not_received", {
    p_order_id: orderId,
    p_note: note.trim(),
    ...(photoPath ? { p_photo_path: photoPath } : {}),
  });
  if (error) {
    if (photoPath) {
      const removed = await supabase.storage.from(SHOP_HANDOVER_BUCKET).remove([photoPath]);
      if (removed.error) console.warn("[shops] unsent problem photo not removed", removed.error.message);
    }
    rpcFail(error, rpcErrorMessage("shops_report_not_received", error));
  }
}

/**
 * SSH-02: the buyer has the order and something is wrong with it, before they tapped "I got it" (shops_report_wrong). The
 * shop is not paid until Louisiana Helpr looks at it, as with "I didn't get it".
 */
export async function reportWrongOrder(orderId: string, note: string, photo?: { userId: string; file: File } | null): Promise<void> {
  const photoPath = photo ? await uploadProblemPhoto(photo.userId, orderId, photo.file) : null;
  const { error } = await supabase.rpc("shops_report_wrong", {
    p_order_id: orderId, p_note: note.trim(), ...(photoPath ? { p_photo_path: photoPath } : {}),
  });
  if (error) {
    await dropUnsentProblemPhoto(photoPath);
    if (isMissingRpcNamed(error, "shops_report_wrong")) rpcFail(error, notLiveYet());
    rpcFail(error, rpcErrorMessage("shops_report_wrong", error));
  }
}

/** A problem photo whose report was refused is taken back out of storage; a failed clean-up is only logged. */
async function dropUnsentProblemPhoto(photoPath: string | null): Promise<void> {
  if (!photoPath) return;
  const removed = await supabase.storage.from(SHOP_HANDOVER_BUCKET).remove([photoPath]);
  if (removed.error) console.warn("[shops] unsent problem photo not removed", removed.error.message);
}

/**
 * SHO-263: the buyer tapped "I got it" and something is wrong. For 24 hours they can still say so
 * (shops_report_problem_after_handover), and the shop is not paid until Louisiana Helpr looks at it.
 */
export async function reportProblemAfterHandover(orderId: string, note: string, photo?: { userId: string; file: File } | null): Promise<void> {
  const photoPath = photo ? await uploadProblemPhoto(photo.userId, orderId, photo.file) : null;
  const { error } = await supabase.rpc("shops_report_problem_after_handover", {
    p_order_id: orderId, p_note: note.trim(), ...(photoPath ? { p_photo_path: photoPath } : {}),
  });
  if (error) {
    await dropUnsentProblemPhoto(photoPath);
    if (isMissingRpcNamed(error, "shops_report_problem_after_handover")) rpcFail(error, notLiveYet());
    rpcFail(error, rpcErrorMessage("shops_report_problem_after_handover", error));
  }
}

/** SHO-300/SHO-364: the buyer's "I was there" on a reported no-show (shops_contest_no_show). The note is optional. */
export async function contestNoShow(orderId: string, note: string, photo?: { userId: string; file: File } | null): Promise<void> {
  const photoPath = photo ? await uploadProblemPhoto(photo.userId, orderId, photo.file) : null;
  const { error } = await supabase.rpc("shops_contest_no_show", {
    p_order_id: orderId, ...(note.trim() ? { p_note: note.trim() } : {}), ...(photoPath ? { p_photo_path: photoPath } : {}),
  });
  if (error) {
    await dropUnsentProblemPhoto(photoPath);
    if (isMissingRpcNamed(error, "shops_contest_no_show")) rpcFail(error, notLiveYet());
    rpcFail(error, rpcErrorMessage("shops_contest_no_show", error));
  }
}

/**
 * SHO-255: true when the open problem is the buyer's own report, the one they may take back. The 60-day hold
 * (shop_handover_sweep), a Helpr's answer (shop_helpr_answer_no_show), a Helpr's "can't finish" (helpr_task_cant_finish)
 * and a Helpr's "the shop wasn't there" (shop_delivery_on_task_event) write their own words; shops_withdraw_problem
 * refuses those (problem_not_yours), and shops_admin_queue tells them apart the same way.
 */
const NOT_THE_BUYERS_PROBLEM = [
  "Nobody has said anything about this handover for 60 days",
  "The Helpr answers the shop's \"didn't come\" report:",
  "The Helpr can't finish the delivery:",
  "The Helpr says the shop wasn't there for the pickup",
] as const;

export function problemIsBuyers(h: Pick<ShopHandover, "problem_at" | "problem_note"> | null | undefined): boolean {
  if (!h?.problem_at) return false;
  const note = h.problem_note ?? "";
  return !NOT_THE_BUYERS_PROBLEM.some((start) => note.startsWith(start));
}

/**
 * SHO-255: the shop's side of an open problem, with an optional photo. The photo is cleaned like every listing photo
 * into `<uid>/shops/side/<order>/<file>` of the private shop-handover bucket (only the shop and admins read it).
 */
export async function addProblemSide(orderId: string, note: string, photo?: { userId: string; file: File } | null): Promise<void> {
  let photoPath: string | null = null;
  if (photo) {
    const cleaned = await cleanListingPhoto(photo.file);
    if (!LISTING_PHOTO_UPLOAD_TYPES.includes(cleaned.type)) throw new Error("photo_not_uploaded");
    const nonce = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now());
    photoPath = `${photo.userId}/shops/side/${orderId}/${nonce}.jpg`;
    const { error } = await supabase.storage.from(SHOP_HANDOVER_BUCKET).upload(photoPath, cleaned, { contentType: "image/jpeg", cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL, upsert: false });
    if (error) throw Object.assign(new Error("photo_not_uploaded"), { userMessage: "That photo didn't finish uploading. Try again." });
  }
  const words = note.trim();
  const { error } = await supabase.rpc("shops_add_problem_side", photoPath === null
    ? { p_order_id: orderId, p_note: words }
    : { p_order_id: orderId, p_note: words, p_photo_path: photoPath });
  if (error) {
    // SHO-255 review: a refused side leaves no photo behind (as reportNotReceived; the DELETE policy allows only a
    // side photo no handover row holds, 20261209091011).
    if (photoPath) {
      const removed = await supabase.storage.from(SHOP_HANDOVER_BUCKET).remove([photoPath]);
      if (removed.error) console.warn("[shops] unsent side photo not removed", removed.error.message);
    }
    if (isMissingRpcNamed(error, "shops_add_problem_side")) rpcFail(error, notLiveYet());
    rpcFail(error, rpcErrorMessage("shops_add_problem_side", error));
  }
  await removeReplacedSidePhotos(photo?.userId ?? null, orderId, photoPath);
}

/**
 * SHO-255 review: a side sent again replaces the earlier photo (or drops it), so the earlier upload is no longer on
 * the order. Remove the shop's other photos in this order's side folder. Only the uploader can list the folder, and
 * the DELETE policy refuses any photo a handover row still holds, so this can never take away the one just sent.
 * Best effort: the side is already saved, so a failure here only leaves a file behind.
 */
async function removeReplacedSidePhotos(userId: string | null, orderId: string, keep: string | null): Promise<void> {
  // The session is read locally (no network call); a side sent with no photo still clears the earlier one.
  const uid = userId ?? (await supabase.auth.getSession()).data.session?.user.id ?? null;
  if (!uid) return;
  const folder = `${uid}/shops/side/${orderId}`;
  const listed = await supabase.storage.from(SHOP_HANDOVER_BUCKET).list(folder);
  if (listed.error) {
    console.warn("[shops] earlier side photos not listed", listed.error.message);
    return;
  }
  const stale = (listed.data ?? []).map((f) => `${folder}/${f.name}`).filter((path) => path !== keep);
  if (stale.length === 0) return;
  const removed = await supabase.storage.from(SHOP_HANDOVER_BUCKET).remove(stale);
  if (removed.error) console.warn("[shops] earlier side photos not removed", removed.error.message);
}

/**
 * A build newer than the database (the RPC not deployed yet) says so instead of failing silently, in the member's
 * language (shb.err.notLiveYet; the English line when the Shops words are not loaded).
 */
function notLiveYet(): string {
  const words = t("shb.err.notLiveYet");
  return words && words !== "shb.err.notLiveYet" ? words : SHOPS_ERROR_COPY.not_live_yet;
}

/** SHO-255: the buyer takes their report back ("I got it after all"). A pickup or delivery is then their "I got it"; a download is paid by its 72-hour sweep. */
export async function withdrawProblem(orderId: string): Promise<void> {
  const { error } = await supabase.rpc("shops_withdraw_problem", { p_order_id: orderId });
  if (error && isMissingRpcNamed(error, "shops_withdraw_problem")) rpcFail(error, notLiveYet());
  if (error) rpcFail(error, pickupWords(rpcErrorMessage("shops_withdraw_problem", error)));
}

/** SHO-441: shop_payouts_due takes attempts < 12; a payout tried this many times is sent by hand. */
export const SHOP_PAYOUT_MAX_TRIES = 12;

/** SHO-258: a cancelled order the shop is still paid for (shop_owe_shop writes its payout row). */
const SHOP_PAID_CLOSE_REASONS: ReadonlySet<string> = new Set(["buyer_cancelled_late", "buyer_no_show"]);
/** SHO-258: the orders whose card shows the shop's payout line: handed over, or a late cancel / no-show the shop is paid for. */
export function shopPayoutLineShows(o: { status: string; close_reason?: string | null }): boolean {
  return o.status === "handed_over" || (o.status === "cancelled" && SHOP_PAID_CLOSE_REASONS.has(o.close_reason ?? ""));
}

/** "Mon, Dec 8" in Louisiana time (a payout's executed_at). */
function payoutDayText(iso: string): string {
  return new Date(iso).toLocaleDateString(shopLocale(), { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });
}

/**
 * SHO-266: where a pending payout stands for this shop: payouts work ("ready"), no payout account yet ("needs_setup"),
 * payout setup not offered right now ("blocked"), or not known (null: the neutral words).
 */
export type ShopPayoutSetup = "ready" | "needs_setup" | "checking" | "blocked" | null;

/** The payout line under a handed-over order, in the shop's words. SHO-258: every status has words (never blank). */
export function payoutText(
  p: Pick<ShopPayout, "status" | "amount_cents" | "debt_cents" | "setup_fee_cents" | "attempts"> & Partial<Pick<ShopPayout, "executed_at" | "next_attempt_at">> & { /** The order's own handover time. */ handed_over_at?: string | null },
  payoutSetup: ShopPayoutSetup = null,
): string {
  const dollars = (c: number) => `$${(c / 100).toFixed(2)}`;
  // H4: the one-time setup fee is counted inside debt_cents on the server; it is named apart from card fees.
  const setup = Math.max(0, Number(p.setup_fee_cents ?? 0));
  const cardDebt = Math.max(0, p.debt_cents - setup);
  // SMA-15: these were English in a Spanish screen (whole sentences, so nothing is glued together in Spanish).
  const debt = cardDebt > 0 && setup > 0 ? ` ${t("shb.payout.debtBoth", { card: dollars(cardDebt), setup: dollars(setup) })}`
    : cardDebt > 0 ? ` ${t("shb.payout.debtCard", { card: dollars(cardDebt) })}`
      : setup > 0 ? ` ${t("shb.payout.debtSetup", { setup: dollars(setup) })}` : "";
  switch (p.status) {
    // SHO-266: the day it went out, and when the bank shows it.
    case "succeeded": return p.executed_at
      ? t("shb.payout.sentOn", { amount: dollars(p.amount_cents), date: payoutDayText(p.executed_at), debt })
      : t("shb.payout.sent", { amount: dollars(p.amount_cents), debt });
    case "nothing_due": return t("shb.payout.nothingDue", { card: dollars(cardDebt) });
    // Not "on its way": a pending payout may still wait for payout setup, a payout hold or a review (money review 6).
    // SHO-441: after 12 tries the money job stops (shop_payouts_due takes attempts < 12); an admin sends it by hand.
    case "failed": if (Number(p.attempts ?? 0) >= SHOP_PAYOUT_MAX_TRIES) return t("shb.payout.byHand", { amount: dollars(p.amount_cents) });
      return t("shb.payout.failed", { amount: dollars(p.amount_cents), debt });
    // SHO-258: true for a shop that is set up and one that is not (the old words read as if every shop still had a step).
    // SHO-266: said for where this shop stands, never "in Settings" (not a screen) or a hold that isn't there.
    case "pending": {
      // SHO-263: after the buyer's "I got it" the money waits 24 hours, so the line names when it goes out.
      const sendsAt = p.next_attempt_at ? Date.parse(p.next_attempt_at) : Number.NaN;
      if ((payoutSetup === "ready" || payoutSetup === null) && p.attempts === 0 && sendsAt > Date.now()) {
        // SMA-14: that reason is true for 24 hours after the handover only; a payout put off after that says so plainly.
        const buyerTimeEnds = p.handed_over_at ? Date.parse(p.handed_over_at) + 24 * 3_600_000 : Number.NaN;
        if (!(buyerTimeEnds > Date.now())) return t("shb.payout.pendingStill", { amount: dollars(p.amount_cents), debt });
        return t("shb.payout.pendingWait", { amount: dollars(p.amount_cents), debt, when: handoverUntil(sendsAt) });
      }
      if (payoutSetup === "ready") return t("shb.payout.pendingReady", { amount: dollars(p.amount_cents), debt });
      if (payoutSetup === "needs_setup") return t("shb.payout.pendingNeedsSetup", { amount: dollars(p.amount_cents), debt });
      if (payoutSetup === "checking") return t("shb.payout.pendingChecking", { amount: dollars(p.amount_cents), debt }); // FTU-1437
      if (payoutSetup === "blocked") return t("shb.payout.pendingBlocked", { amount: dollars(p.amount_cents), debt });
      return t("shb.payout.pending", { amount: dollars(p.amount_cents), debt });
    }
    // SHO-258: an admin is holding this payout (a refund made in Stripe, a payee check): it was a blank line.
    case "held_for_review": return t("shb.payout.heldForReview", { amount: dollars(p.amount_cents), debt });
    // SHO-441: what an admin's "Mark settled by hand" leaves.
    case "settled_by_hand": return t("shb.payout.sentByHand", { amount: dollars(p.amount_cents) });
    default: return t("shb.payout.pending", { amount: dollars(p.amount_cents), debt });
  }
}
