/**
 * SHO-502: a shop's special (migration 20261221209009_shop_specials.sql; docs/specs/local-shops-prep.md O10 / O12: free,
 * up to 30 days, apart from boosts). One per shop. The server checks every rule (own shop only, lengths, dates, no
 * contact details) and tells the shop's followers once when the special starts; the limits here only shape the form.
 */
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcErrorMessage } from "./rpcErrorCopy";
import { addDays } from "./preorders";

export type ShopSpecial = {
  title: string;
  body: string;
  /** Louisiana calendar days, YYYY-MM-DD. */
  starts_on: string;
  ends_on: string;
  /** Running today. Only the shop's owner and admins are ever sent one that isn't. */
  live: boolean;
};

export type ShopSpecialDraft = Pick<ShopSpecial, "title" | "body" | "starts_on" | "ends_on">;

export const SPECIAL_TITLE_MIN = 3;
export const SPECIAL_TITLE_MAX = 80;
export const SPECIAL_BODY_MAX = 300;
/** The last day is at most this many days after the first. */
export const SPECIAL_MAX_DAYS = 30;
/** How far ahead a special may start. */
export const SPECIAL_AHEAD_DAYS = 60;

export const shopSpecialKey = (shopId: string) => ["shops", "special", shopId] as const;

/** The RPC's error with its plain-words copy (read at each call site) as userMessage. */
function rpcFail(error: { message: string }, words: string | null | undefined): never {
  throw Object.assign(new Error(error.message), error, words ? { userMessage: words } : {});
}

/**
 * The special a viewer may see: null when there is none, when the shop isn't visible, and when the function is not
 * deployed yet (PGRST202: migrations land on merge), so the page simply shows no card.
 */
export async function fetchShopSpecial(shopId: string): Promise<ShopSpecial | null> {
  const { data, error } = await supabase.rpc("shops_shop_special", { p_shop_id: shopId });
  if (isMissingRpcNamed(error, "shops_shop_special")) return null;
  if (error) rpcFail(error, rpcErrorMessage("shops_shop_special", error));
  return asSpecial(data);
}

function asSpecial(data: unknown): ShopSpecial | null {
  const row = data as Partial<ShopSpecial> | null | undefined;
  return row && typeof row.title === "string" && typeof row.starts_on === "string" && typeof row.ends_on === "string"
    ? { title: row.title, body: row.body ?? "", starts_on: row.starts_on, ends_on: row.ends_on, live: row.live === true }
    : null;
}

/** Save the caller's own shop's special (replacing the one it has). Returns the special the server kept. */
export async function saveMyShopSpecial(s: ShopSpecialDraft): Promise<ShopSpecial> {
  const { data, error } = await supabase.rpc("shops_set_my_special", { p_title: s.title, p_body: s.body, p_starts_on: s.starts_on, p_ends_on: s.ends_on });
  if (error) rpcFail(error, rpcErrorMessage("shops_set_my_special", error));
  // The saved special is the proof of the write: without it nothing we can trust was saved.
  const saved = asSpecial(data);
  if (!saved) throw new Error("special_not_saved");
  return saved;
}

/** Take the caller's own special down. False = there was none left to take down, which is what they asked for. */
export async function removeMyShopSpecial(): Promise<boolean> {
  const { data, error } = await supabase.rpc("shops_remove_my_special");
  if (error) rpcFail(error, rpcErrorMessage("shops_remove_my_special", error));
  if (typeof data !== "boolean") throw new Error("special_not_removed");
  return data;
}

/** What is wrong with a draft before it is sent, or null. The same limits as shops_set_my_special. */
export function specialProblem(d: ShopSpecialDraft, today: string, keptStart: string | null = null): "title" | "dates" | null {
  const n = d.title.trim().length;
  if (n < SPECIAL_TITLE_MIN || n > SPECIAL_TITLE_MAX) return "title";
  if (!d.starts_on || !d.ends_on || d.ends_on < d.starts_on || d.ends_on < today || d.ends_on > addDays(d.starts_on, SPECIAL_MAX_DAYS)) return "dates";
  if (d.starts_on < today && d.starts_on !== keptStart) return "dates";
  return null;
}
