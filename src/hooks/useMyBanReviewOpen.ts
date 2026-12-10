import { useEffect, useState } from "react";
import { report } from "@/lib/errorLogger";
import { isMissingRpcNamed } from "@/lib/missingRpc";

/**
 * FTU-1633: is the signed-in member's own ban-review case still open?
 *
 * While a case is open, sweep_expired_auto_bans holds the restriction by
 * moving profiles.auto_suspended_until out one day on every run, so that
 * column is not a date anyone can be promised. AccountBanned and StrikeBanner
 * ask this first and say "Our team is still looking at your account" in place
 * of "Suspended until <date>".
 *
 * Only asks when `enabled` (a temp-banned member), so nobody else pays a
 * request. my_ban_review_is_open() reads auth.uid() only and returns a
 * boolean. Not deployed yet (PGRST202) or a failed read: false, and the
 * screen shows the date as it did before. Plain state, not React Query:
 * StrikeBanner mounts above every page and may render outside a provider.
 */
export function useMyBanReviewOpen(userId: string | null | undefined, enabled: boolean): boolean {
  const [open, setOpen] = useState<{ userId: string; open: boolean } | null>(null);
  const ask = enabled && Boolean(userId);

  useEffect(() => {
    if (!ask || !userId) return;
    let live = true;
    void (async () => {
      try {
        // Loaded on use: only a temp-banned member ever gets here, which keeps
        // the client off the boot path of StrikeBanner's chunk.
        const { supabase } = await import("@/integrations/supabase/client");
        const { data, error } = await supabase.rpc("my_ban_review_is_open");
        if (error) {
          if (!isMissingRpcNamed(error, "my_ban_review_is_open")) report(error, { severity: "warning", tags: { source: "useMyBanReviewOpen" } });
          if (live) setOpen({ userId, open: false });
          return;
        }
        if (live) setOpen({ userId, open: data === true });
      } catch (err) {
        // A chunk or network failure: the date shows as before, and it is reported.
        report(err, { severity: "warning", tags: { source: "useMyBanReviewOpen.load" } });
      }
    })();
    return () => {
      live = false;
    };
  }, [ask, userId]);

  return ask && open !== null && open.userId === userId && open.open;
}
