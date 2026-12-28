/**
 * SH12 shop FAQs (migration 20261019072541_shops_faqs.sql): up to 10
 * question + answer pairs on a shop's page, written by its owner. The server
 * checks every rule (owner only, lengths, no phone numbers, emails or links);
 * the limits here only shape the form.
 */
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcErrorMessage } from "./rpcErrorCopy";
import { cancelPolicyText, ORDER_HOLD_TEXT, type CancelPolicy, type ReadyTapCancel } from "./orders";
import { shopWords } from "./shopWords";
import { wordInLang } from "@/lib/i18n/inLang";

/** A type, not an interface: saveMyShopFaqs hands a ShopFaq[] to the RPC as Json, which needs the implicit index signature. */
export type ShopFaq = {
  question: string;
  answer: string;
};

export const FAQ_MAX = 10;
export const FAQ_QUESTION_MAX = 140;
export const FAQ_ANSWER_MAX = 600;

/** The RPC's error with its plain-words copy (read at each call site) as userMessage. */
function rpcFail(error: { message: string }, words: string | null | undefined): never {
  throw Object.assign(new Error(error.message), error, words ? { userMessage: words } : {});
}

/**
 * The FAQs a viewer may see: [] when the shop has none, and also [] when the
 * function is not deployed yet (PGRST202: migrations land on merge) or the
 * shop is not visible (NULL), so the page simply shows no FAQ card.
 */
export async function fetchShopFaqs(shopId: string): Promise<ShopFaq[]> {
  const { data, error } = await supabase.rpc("shops_shop_faqs", { p_shop_id: shopId });
  if (isMissingRpcNamed(error, "shops_shop_faqs")) return [];
  if (error) rpcFail(error, rpcErrorMessage("shops_shop_faqs", error));
  return Array.isArray(data) ? (data as unknown as ShopFaq[]) : [];
}

/**
 * SHO-039: what the server keeps of a list: each question and answer trimmed, blank rows dropped. The editor puts
 * this back into its rows after a save, so the form matches what was stored.
 */
export function cleanFaqs(faqs: readonly ShopFaq[]): ShopFaq[] {
  return faqs
    .map((f) => ({ question: f.question.trim(), answer: f.answer.trim() }))
    .filter((f) => f.question !== "" || f.answer !== "");
}

/**
 * SHO-039: two lists hold the same questions, field by field. Never JSON.stringify: shops_shop_faqs builds its rows
 * with jsonb_build_object, and jsonb sends the keys as {answer, question}, while a row added on the form is
 * {question, answer}, so the strings never matched again after a save.
 */
export function sameFaqs(a: readonly ShopFaq[], b: readonly ShopFaq[]): boolean {
  return a.length === b.length && a.every((r, i) => r.question === b[i].question && r.answer === b[i].answer);
}

/** Replace the caller's own shop's FAQs; blank rows are dropped first. Returns how many were saved. */
export async function saveMyShopFaqs(faqs: ShopFaq[]): Promise<number> {
  const rows = cleanFaqs(faqs);
  const { data, error } = await supabase.rpc("shops_set_my_faqs", { p_faqs: rows });
  if (error) rpcFail(error, rpcErrorMessage("shops_set_my_faqs", error));
  // The count is the proof of the write: no number means nothing we can trust was saved.
  if (typeof data !== "number") throw Object.assign(new Error("faqs_not_saved"), { userMessage: "Your questions didn't save. Try again." });
  return data;
}

/** SH12 "Shop policies": the two rules a buyer reads before paying (shops_shop_policies, same visibility as FAQs). */
export interface ShopPolicies {
  cancel_policy: CancelPolicy;
  ready_tap_cancel: ReadyTapCancel;
  /** SHO-160 (20261216120700): which kinds of order the shop's live items make. Absent from an older server. */
  has_dated_items?: boolean;
  has_preorders?: boolean;
  has_downloads?: boolean;
}

/** null when the shop isn't visible, or the function isn't deployed yet (PGRST202): no card. */
export async function fetchShopPolicies(shopId: string): Promise<ShopPolicies | null> {
  const { data, error } = await supabase.rpc("shops_shop_policies", { p_shop_id: shopId });
  if (isMissingRpcNamed(error, "shops_shop_policies")) return null;
  if (error) rpcFail(error, rpcErrorMessage("shops_shop_policies", error));
  return (data as unknown as ShopPolicies | null) ?? null;
}

/** One short line each, in the order sheet's own words (cancelPolicyText, ORDER_HOLD_TEXT): never a second copy.
 * SHO-511: in the member's language, as the order sheet shows them. */
export function shopPolicyLines(p: ShopPolicies): { key: "cancel" | "payment" | "preorder" | "download"; label: string; text: string }[] {
  // SHO-160: the held-card and cancel lines describe a dated order only. A preorder is paid in full at once, a download
  // at checkout; each gets its own line. An older server (no flags) keeps the two lines it always showed.
  const flags = p.has_dated_items !== undefined || p.has_preorders !== undefined || p.has_downloads !== undefined;
  const dated = !flags || p.has_dated_items === true;
  const lines: { key: "cancel" | "payment" | "preorder" | "download"; label: string; text: string }[] = [];
  if (dated) {
    lines.push({ key: "cancel", label: wordInLang("shb.sp.cancelling", "Cancelling"), text: cancelPolicyText(p.cancel_policy, p.ready_tap_cancel).label });
    lines.push({ key: "payment", label: wordInLang("shb.sp.paying", "Paying"), text: shopWords(ORDER_HOLD_TEXT) });
  }
  if (p.has_preorders === true) {
    lines.push({ key: "preorder", label: wordInLang("shb.sp.preorders", "Preorders"), text: wordInLang("shb.sp.preorderLine", "You're charged in full when you order. If it misses its goal or isn't ready in time, you get a full refund automatically.") });
  }
  if (p.has_downloads === true) {
    // SSH-21: the rule a buyer otherwise met only after paying (shop_lock_open_charged_order, shops_report_digital_problem).
    lines.push({ key: "download", label: wordInLang("shb.sp.downloads", "Downloads"), text: `${wordInLang("shb.sp.downloadLine", "You pay when you buy. Your download is in Shops > Orders as soon as you pay.")} ${wordInLang("shb.sp.dl.noCancel", "A download can't be cancelled. If the file is broken or not as described, tell us within 72 hours.")}` });
  }
  return lines;
}
