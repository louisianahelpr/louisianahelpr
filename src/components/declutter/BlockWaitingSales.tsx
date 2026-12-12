/**
 * DEC-501 (fix queue 12-03, Q4-34): the block sheet names each Declutter sale waiting at checkout between the two
 * members, and what the block does to it. A seller who blocks the buyer cancels the sale and takes the strike the
 * Terms already give; a buyer who blocks the seller just has it taken out of the cart, with no strike
 * (trg_declutter_end_waiting_sales_across_block, 20261209150000). declutter_block_preview reads only the caller's own
 * lines. A failed read shows nothing, never "nothing waiting": the server still ends the sales the same way.
 *
 * DEC-501 review: a seller's line costs a strike, so it sits in the same amber notice at the top of the sheet as the
 * jobs strike (BlockSellerWaitingNotice); a buyer's line, which costs nothing, stays a bullet (BlockBuyerWaitingSales).
 * The dialog reads once with useBlockWaitingSales and hands the rows to both.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclReview";

// DEC-501 review: is_free marks a free claim (price 0), which waits to be picked up, not paid for.
export type BlockWaitingSale = { title: string; my_side: string; is_free?: boolean };

export function useBlockWaitingSales(open: boolean, otherId: string): BlockWaitingSale[] {
  const [rows, setRows] = useState<BlockWaitingSale[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setRows([]);
    (async () => {
      try {
        const { data, error } = await supabase.rpc("declutter_block_preview", { p_other: otherId });
        if (error) {
          // Not deployed yet while the web ships before db-deploy; anything else is logged. Either way the sheet stays quiet.
          if (!isMissingRpcNamed(error, "declutter_block_preview")) console.error("[BlockWaitingSales] preview failed:", error);
          return;
        }
        if (!cancelled) setRows((data ?? []) as BlockWaitingSale[]);
      } catch (e) {
        // A thrown read (offline, client not ready) is logged and the sheet stays quiet, never an unhandled rejection.
        console.error("[BlockWaitingSales] preview threw:", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, otherId]);

  return rows;
}

/** The seller's lines: each one is a strike, so they read in the amber notice at the top, like the jobs strike. */
export function BlockSellerWaitingNotice({ rows, otherName }: { rows: BlockWaitingSale[]; otherName: string }) {
  useLanguage();
  const mine = rows.filter((r) => r.my_side === "seller");
  if (mine.length === 0) return null;
  return (
    <div role="alert" data-block-cost-notice="" data-block-waiting-notice="" className="mb-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/40">
      {mine.map((r, i) => (
        <p key={i} data-block-waiting-sale="seller" className="not-italic font-sans font-semibold text-ds-15 leading-snug text-foreground">
          {t(r.is_free ? "dcr.block.sellerWaitingFree" : "dcr.block.sellerWaiting", { title: r.title, name: otherName })}
        </p>
      ))}
    </div>
  );
}

/** The buyer's lines cost nothing, so they stay bullets in the list. */
export function BlockBuyerWaitingSales({ rows }: { rows: BlockWaitingSale[] }) {
  useLanguage();
  return (
    <>
      {rows.filter((r) => r.my_side !== "seller").map((r, i) => (
        <li key={i} data-block-waiting-sale={r.my_side}>
          {t("dcr.block.buyerWaiting", { title: r.title })}
        </li>
      ))}
    </>
  );
}
