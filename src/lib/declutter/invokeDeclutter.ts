import { supabase } from "@/integrations/supabase/client";
import { isNativePlatform } from "@/lib/nativeInit";

/**
 * A Declutter edge function's answer, or its refusal CODE as the error message
 * (declutterErrorMessage maps the code to plain words). The functions answer
 * `{ error: "<code>" }` on a refusal.
 */
export async function invokeDeclutter(fn: "declutter-card" | "declutter-checkout" | "ship-rates", body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.functions.invoke(fn, { body: { ...body, native: isNativePlatform } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const parsed: { error?: unknown; code?: unknown; reason?: unknown } | null = ctx && typeof ctx.json === "function"
      ? await ctx.clone().json().catch((parseErr: unknown) => {
          // A body that is not JSON carries no code: fall through to the generic message.
          console.warn(`[declutter] ${fn} error body was not JSON`, parseErr);
          return null;
        })
      : null;
    // DEC-128: a Stripe mode refusal carries Jobs-worded sentences in `error`; its reason picks Declutter words.
    if (parsed?.code === "stripe_mode_refused" && typeof parsed.reason === "string") throw new Error(`stripe_mode_${parsed.reason}`);
    if (ctx?.status === 429) throw new Error("declutter_rate_limited");
    const code = typeof parsed?.error === "string" && parsed.error ? parsed.error : "payment_unavailable";
    // DEC-128: the payment functions' own "Please try again." sentence is not a code: it reads as payment_unavailable
    // (try again, nothing was charged). ship-rates keeps its sentence: ShipToMe shows it as is.
    // declutter-card's sentence is about the card page, so it gets card-page words.
    if (fn !== "ship-rates" && /\s/.test(code) && code.endsWith(".")) throw new Error(fn === "declutter-card" ? "card_page_unavailable" : "payment_unavailable");
    throw new Error(code);
  }
  return (data ?? {}) as Record<string, unknown>;
}
