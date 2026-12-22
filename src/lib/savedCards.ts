/** The member's own saved cards (audit V-322), read and removed through the saved-cards edge function. */
import { supabase } from "@/integrations/supabase/client";

export interface SavedCard {
  id: string;
  brand: string;
  last4: string;
  exp_month: number | null;
  exp_year: number | null;
}

/** A refusal from saved-cards; `code` is the server's short reason ("card_in_use"), "" when there is none. */
export class SavedCardError extends Error {
  constructor(readonly code: string) {
    super(code || "saved_cards_failed");
    this.name = "SavedCardError";
  }
}

async function call(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.functions.invoke("saved-cards", { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const parsed = ctx && typeof ctx.json === "function"
      ? ((await ctx.clone().json().catch(() => null)) as { error?: unknown } | null) // not JSON: no code
      : null;
    throw new SavedCardError(typeof parsed?.error === "string" ? parsed.error : "");
  }
  return (data ?? {}) as Record<string, unknown>;
}

export async function listSavedCards(): Promise<SavedCard[]> {
  const { cards } = await call({ action: "list" });
  if (!Array.isArray(cards)) throw new SavedCardError(""); // never read a broken answer as "no cards"
  return cards as SavedCard[];
}

export async function removeSavedCard(cardId: string): Promise<void> {
  const { removed } = await call({ action: "remove", card_id: cardId });
  if (removed !== true) throw new SavedCardError("");
}

const BRANDS: Record<string, string> = {
  visa: "Visa", mastercard: "Mastercard", amex: "American Express", discover: "Discover",
  diners: "Diners Club", jcb: "JCB", unionpay: "UnionPay", link: "Link",
};
/** The card company's own name, or null for one Stripe does not name. */
export const cardBrandName = (brand: string): string | null => BRANDS[brand] ?? null;
