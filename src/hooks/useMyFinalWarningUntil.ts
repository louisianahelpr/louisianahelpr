import { useEffect, useState } from "react";
import { report } from "@/lib/errorLogger";
import { isMissingRpcNamed } from "@/lib/missingRpc";

/**
 * FTU-1652 (owner, Dec 22): the day the signed-in member's own final warning ends (90 days after their newest strike).
 *
 * my_final_warning_until() reads auth.uid() only and applies the same rule the sweep uses to end it. NULL (no end date:
 * no strike to count from, or an open review), not deployed yet, a failed read, or a date already past (the sweep has not
 * run yet): null, and the banner says "Final warning:" with no date. Asked only when `enabled`, so nobody else pays a
 * request. Plain state, not React Query, for the reason useMyBanReviewOpen gives.
 */
export function useMyFinalWarningUntil(userId: string | null | undefined, enabled: boolean): Date | null {
  const [got, setGot] = useState<{ userId: string; until: Date | null } | null>(null);
  const ask = enabled && Boolean(userId);

  useEffect(() => {
    if (!ask || !userId) return;
    let live = true;
    void (async () => {
      try {
        const { supabase } = await import("@/integrations/supabase/client");
        const { data, error } = await supabase.rpc("my_final_warning_until");
        if (error) {
          if (!isMissingRpcNamed(error, "my_final_warning_until")) report(error, { severity: "warning", tags: { source: "useMyFinalWarningUntil" } });
          return;
        }
        const until = typeof data === "string" ? new Date(data) : null;
        if (live) setGot({ userId, until: until && until.getTime() > Date.now() ? until : null });
      } catch (err) {
        report(err, { severity: "warning", tags: { source: "useMyFinalWarningUntil.load" } });
      }
    })();
    return () => {
      live = false;
    };
  }, [ask, userId]);

  return ask && got && got.userId === userId ? got.until : null;
}
