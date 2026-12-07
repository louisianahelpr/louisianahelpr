/**
 * DEC-569 (fix queue 12-03): payout holds whose person has NO job payout batch in the queue above. The database puts a
 * hold on a Declutter seller when a sold listing fails its check or never gets one (payout_holds, 20261109224952), and
 * the admin alert links here (/admin?view=payouts). The Hold tab lists only job batches (get_payout_batches reads jobs
 * only), so before this card a Declutter-only seller's hold showed nowhere and could not be lifted. The hold's own
 * reason names the listing and the order. Release and Deny go through the same admin RPCs as a batch row
 * (usePayoutHolds: audited in SQL, and Release also tells Stripe to switch automatic payouts back on).
 * Test accounts' holds are never shown (owner 2026-11-04).
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Play } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { AdminCard } from "@/components/admin/AdminViewShell";
import { NESTED_EMPTY_SURFACE } from "@/components/admin/adminEmptyState";
import { withoutTestPeople } from "@/components/admin/seedRows";

export type HoldRow = {
  helper_id: string;
  reason: string;
  held_at: string;
  denied_at: string | null;
  denied_reason: string | null;
};

async function fetchPeople(ids: string[]): Promise<{ names: Record<string, string>; real: Set<string> }> {
  const real = new Set((await withoutTestPeople(ids, (id) => [id])));
  const names: Record<string, string> = {};
  if (real.size > 0) {
    const data = unwrap(await supabase.from("profiles").select("user_id, full_name").in("user_id", [...real]));
    for (const p of (data ?? []) as Array<{ user_id: string; full_name: string | null }>) {
      if (p.full_name?.trim()) names[p.user_id] = p.full_name.trim();
    }
  }
  return { names, real };
}

export function HoldsWithNoJobPay({
  holdRows,
  batchHelperIds,
  onRelease,
  onDeny,
}: {
  holdRows: HoldRow[] | undefined;
  batchHelperIds: ReadonlySet<string>;
  onRelease: (helperId: string) => Promise<boolean>;
  onDeny: (helperId: string) => void;
}) {
  const rows = (holdRows ?? []).filter((h) => !batchHelperIds.has(h.helper_id));
  const ids = rows.map((h) => h.helper_id).sort();
  const { data: people, isError, refetch } = useQuery({
    queryKey: ["admin", "payout-holds-no-batch", "people", ids],
    queryFn: () => fetchPeople(ids),
    enabled: ids.length > 0,
    meta: { persist: false },
  });
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Until we know which holds belong to test accounts, show none (a test row never reaches a real admin screen).
  const shown = people ? rows.filter((h) => people.real.has(h.helper_id)) : [];
  if (shown.length === 0 && !isError) return null;

  return (
    <AdminCard
      title="Other payout holds"
      subtitle="These people have a payout hold but no job payout in the queue above. A hold on a Declutter sale names the listing and the order. Look at the listing first, then release the hold to pay the seller. To refund the buyer instead, use Sales waiting on a check in Admin, Declutter."
    >
      {isError && (
        <ErrorState
          surfaceStyle={NESTED_EMPTY_SURFACE}
          variant="inline"
          title="Couldn't load these holds."
          body="Tap Try again. The holds show here once they load."
          onRetry={() => void refetch()}
        />
      )}
      <ul className="space-y-2">
        {shown.map((h) => (
          <li key={h.helper_id} className="rounded-ds-md border border-border/60 p-3 text-ds-13" data-testid="hold-no-batch">
            <p className="font-semibold text-foreground">{people?.names[h.helper_id] ?? "Name not loaded"}</p>
            <p className="text-ds-11 text-muted-foreground">On hold since {format(new Date(h.held_at), "MMM d, yyyy h:mm a")}</p>
            <p className="mt-1 break-words text-ds-13">{h.reason}</p>
            {h.denied_at && <p className="mt-1 break-words text-ds-11 text-destructive-ink">Denied: {h.denied_reason ?? "no reason given"}</p>}
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" className="gap-1" disabled={busy} onClick={() => setConfirm(h.helper_id)}>
                <Play className="w-3 h-3" /> Release hold
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="ctl-tint-danger text-destructive-ink border-destructive/40"
                onClick={() => onDeny(h.helper_id)}
              >
                Deny
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <BrandConfirmDialog
        open={!!confirm}
        onOpenChange={(open) => { if (!open) setConfirm(null); }}
        title="Release this hold?"
        description="Their payouts start again on the normal schedule, including the sale this hold names. It's logged for every admin."
        primaryLabel={busy ? "Releasing…" : "Release and pay"}
        primaryTone="sienna"
        primaryHaptic="warning"
        primaryDisabled={busy}
        onPrimary={(e) => {
          e.preventDefault();
          const id = confirm;
          if (!id) return;
          setBusy(true);
          void onRelease(id).finally(() => { setBusy(false); setConfirm(null); });
        }}
        secondaryLabel="Cancel"
      />
    </AdminCard>
  );
}
