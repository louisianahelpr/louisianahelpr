import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";

/**
 * JOB-393 / V-334: the card automatic tips are charged to (the wallet's default card, the only one auto-tip-charge
 * charges), read once after the page mounts through the read-only wallet-card edge function, so it never sits on
 * first paint. "unknown" when the read failed: the page then says nothing about the card and changes nothing.
 */
export type WalletCardState =
  | { status: "loading" }
  | { status: "card"; brand: string; last4: string }
  | { status: "none" }
  | { status: "unknown" };

export function useWalletCard(userId: string | null | undefined): WalletCardState {
  const [state, setState] = useState<WalletCardState>({ status: "loading" });
  useEffect(() => {
    if (!userId) return;
    let live = true;
    void (async () => {
      try {
        const { data, error } = await supabase.functions.invoke("wallet-card", { body: {} });
        if (error) throw error;
        const card = (data as { card?: { brand?: unknown; last4?: unknown } | null } | null)?.card;
        const next: WalletCardState = card && typeof card.last4 === "string" && /^\d{4}$/.test(card.last4)
          ? { status: "card", brand: typeof card.brand === "string" ? card.brand : "card", last4: card.last4 }
          : data && (data as { card?: unknown }).card === null ? { status: "none" } : { status: "unknown" };
        if (live) setState(next);
      } catch (err) {
        report(err, { tags: { source: "useWalletCard" } });
        if (live) setState({ status: "unknown" });
      }
    })();
    return () => { live = false; };
  }, [userId]);
  return state;
}
