/**
 * DEC-501 (fix queue 12-03, Q4-34): the block sheet names each Declutter sale waiting at checkout between the two
 * members, and what the block does to it. A seller who blocks the buyer cancels the sale and takes the strike the
 * Terms already give; a buyer who blocks the seller just has it taken out of the cart, with no strike
 * (trg_declutter_end_waiting_sales_across_block, 20261209150000). declutter_block_preview reads only the caller's own
 * lines. A failed read shows nothing, never "nothing waiting": the server still ends the sales the same way.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclReview";

type Waiting = { title: string; my_side: string };

export function BlockWaitingSales({ open, otherId, otherName }: { open: boolean; otherId: string; otherName: string }) {
  useLanguage();
  const [rows, setRows] = useState<Waiting[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setRows([]);
    (async () => {
      const { data, error } = await supabase.rpc("declutter_block_preview", { p_other: otherId });
      if (error) {
        // PGRST202 while the web ships before db-deploy; anything else is logged. Either way the sheet stays quiet.
        if (error.code !== "PGRST202") console.error("[BlockWaitingSales] preview failed:", error);
        return;
      }
      if (!cancelled) setRows((data ?? []) as Waiting[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, otherId]);

  return (
    <>
      {rows.map((r, i) => (
        <li key={i} data-block-waiting-sale={r.my_side}>
          {r.my_side === "seller"
            ? t("dcr.block.sellerWaiting", { title: r.title, name: otherName })
            : t("dcr.block.buyerWaiting", { title: r.title })}
        </li>
      ))}
    </>
  );
}
