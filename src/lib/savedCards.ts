import { supabase } from "@/integrations/supabase/client";

/** One card Stripe keeps for the member (supabase/functions/saved-cards). The full number never reaches us. */
export interface SavedCard {
  id: string;
  brand: string;
  last4: string;
  exp_month: number | null;
  exp_year: number | null;
}

export type RemoveCardProblem = "job" | "shop_order" | "series" | "membership" | "other";
const USES: readonly string[] = ["job", "shop_order", "series", "membership"];

export const savedCardsKey = (userId: string | undefined) => ["saved-cards", userId ?? null] as const;

const BRANDS: Record<string, string> = {
  visa: "Visa", mastercard: "Mastercard", amex: "American Express", discover: "Discover",
  diners: "Diners Club", jcb: "JCB", unionpay: "UnionPay",
};

/** "Visa ···· 4242". An unknown brand is "Card". */
export const cardLabel = (card: SavedCard, unknown: string): string => `${BRANDS[card.brand] ?? unknown} ···· ${card.last4}`;

export async function listSavedCards(): Promise<SavedCard[]> {
  const { data, error } = await supabase.functions.invoke("saved-cards", { body: { action: "list" } });
  if (error) throw error;
  const cards = (data as { cards?: SavedCard[] } | null)?.cards;
  if (!Array.isArray(cards)) throw new Error("saved-cards answered without a card list");
  return cards;
}

/** Removes one card. A card still promised to something says what; anything else that went wrong is "other". */
export async function removeSavedCard(id: string): Promise<{ removed: true } | { removed: false; problem: RemoveCardProblem }> {
  const { data, error } = await supabase.functions.invoke("saved-cards", { body: { action: "remove", payment_method_id: id } });
  if (!error) return (data as { removed?: unknown } | null)?.removed === true ? { removed: true } : { removed: false, problem: "other" };
  const response = (error as { context?: Response }).context;
  let answer: { error?: unknown; use?: unknown } | null = null;
  try {
    answer = response && typeof response.clone === "function" ? await response.clone().json() : null;
  } catch (e) {
    console.warn("[saved-cards] error body was not JSON", e);
  }
  // Already gone (removed on another device): what the member asked for is true.
  if (answer?.error === "card_not_found") return { removed: true };
  const use = String(answer?.use ?? "");
  return { removed: false, problem: USES.includes(use) ? (use as RemoveCardProblem) : "other" };
}
