/**
 * Stripe sends a buyer who tipped their delivery Helpr back to /declutter?view=cart&tipped=1 (declutter-checkout's tip
 * page). Nothing read the flag: they landed on Buying with the tip still on offer and no word that it had gone through.
 * Now it says so once, reads their tips again (and a little later: the tip is recorded when Stripe's own notice reaches
 * us, usually seconds after the return) and drops the flag, so a refresh does not say it twice. As useBumpReturn.
 * Guard: src/test/deliveryTipNeverPaidTwice.test.tsx.
 */
import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import "@/lib/i18n/enDeclDeliver";
import { ensureLangLoaded, t } from "@/lib/i18n/language";

const REREAD_MS = [4_000, 15_000];

export function useDeliveryTipReturn(): void {
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const back = params.get("tipped") === "1";
  useEffect(() => {
    if (!back) return;
    void ensureLangLoaded().then(() => toast(t("ddw.tip.paidBack"), { id: "delivery-tip-paid" }));
    const reread = () => void qc.invalidateQueries({ queryKey: ["declutter", "delivery-tips"] });
    reread();
    // Not cleared on unmount or when the flag goes: they only mark a small read stale.
    for (const ms of REREAD_MS) setTimeout(reread, ms);
    setParams((p) => { const next = new URLSearchParams(p); next.delete("tipped"); return next; }, { replace: true });
  }, [back, qc, setParams]);
}
