/**
 * MON-04: Stripe sends a seller who paid for a bump back to /declutter?view=selling&bumped=1 (declutter-checkout's bump
 * page). Nothing read the flag, so they landed on Selling with no word that the payment worked. Now it says so once,
 * re-reads the running bumps (again a little later: the bump turns on when Stripe's own notice reaches us, usually
 * seconds after the return) and drops the flag, so a refresh does not say it twice.
 * Guard: src/test/bumpReturnSaysPaid.test.tsx.
 */
import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import "@/lib/i18n/enListingParts";
import { ensureLangLoaded, t } from "@/lib/i18n/language";

const REREAD_MS = [4_000, 15_000];

export function useBumpReturn(): void {
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const back = params.get("bumped") === "1";
  useEffect(() => {
    if (!back) return;
    // The Spanish words first, as Shops' return does; one id, so a double effect shows one message.
    void ensureLangLoaded().then(() => toast(t("lp.bump.paidBack"), { id: "bump-paid" }));
    const reread = () => void qc.invalidateQueries({ queryKey: ["declutter", "bumped"] });
    reread();
    // Not cleared on unmount or when the flag goes: they only mark a small read stale.
    for (const ms of REREAD_MS) setTimeout(reread, ms);
    setParams((p) => { const next = new URLSearchParams(p); next.delete("bumped"); return next; }, { replace: true });
  }, [back, qc, setParams]);
}
