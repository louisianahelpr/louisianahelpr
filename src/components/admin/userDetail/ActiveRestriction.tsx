/**
 * JOB-579 (Jobs audit): User detail > Actions shows a member's active application restriction (Restrict applications,
 * helper_shadowbans) with its reason, end date and who set it, and an admin can lift it early. Before, nothing read the
 * table: a restriction set by mistake could not be seen or undone until it expired. Lift goes through
 * admin_lift_helper_restriction (admin only, ends every active row, audited). Nothing shows when none is active.
 */
import { useState } from "react";
import { confirmConsequential } from "@/lib/toastPolicy";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { rpcErrorMessage } from "@/components/admin/adminRpcErrorCopy";
import { userFacingError } from "@/lib/userFacingError";
import { formatShortDate } from "@/lib/format";

const activeRestrictionKey = (userId: string) => ["admin-helper-restriction", userId] as const;

type Restriction = { id: string; reason: string; expires_at: string; started_at: string; created_by: string };

async function fetchActiveRestrictions(userId: string): Promise<Restriction[]> {
  // Admins read helper_shadowbans through "Admins can manage shadowbans" (20260418082439). Active = not yet expired,
  // the same test is_helper_shadowbanned applies.
  return unwrap(await supabase
    .from("helper_shadowbans")
    .select("id, reason, expires_at, started_at, created_by")
    .eq("helper_id", userId)
    .gt("expires_at", new Date().toISOString())
    .order("expires_at", { ascending: false })) ?? [];
}

const setBy = (createdBy: string) => (createdBy === "system" ? "set automatically" : "set by an admin");

export function ActiveRestriction({ userId, name }: { userId: string; name: string }) {
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const q = useQuery({ queryKey: activeRestrictionKey(userId), queryFn: () => fetchActiveRestrictions(userId) });
  const lift = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc("admin_lift_helper_restriction", { p_helper_id: userId })),
    onSuccess: () => confirmConsequential(`Restriction lifted. ${name} can apply to jobs again.`),
    onError: (e) => toast.error(rpcErrorMessage("admin_lift_helper_restriction", e) ?? userFacingError(e, "Couldn't lift the restriction. Try again.")),
    onSettled: () => { setConfirming(false); void qc.invalidateQueries({ queryKey: activeRestrictionKey(userId) }); },
  });

  if (q.isError) {
    return <ErrorState variant="inline" title="Couldn't check for an application restriction" body="An error here means unknown, not clear. Tap Try again." onRetry={() => void q.refetch()} />;
  }
  const rows = q.data ?? [];
  if (q.isLoading || rows.length === 0) return null;
  const latest = rows[0];
  return (
    <div className="space-y-2" data-testid="active-restriction">
      <h4 className="text-ds-11 sm:text-ds-13 font-semibold text-foreground uppercase tracking-wide">Application restriction</h4>
      <div className="rounded-ds-md border border-destructive/30 bg-destructive/5 p-3 space-y-2">
        <p className="text-ds-13 text-foreground flex items-start gap-2">
          <Ban className="w-4 h-4 mt-0.5 shrink-0 text-destructive-ink" aria-hidden />
          <span>
            Can't apply to jobs until <span className="font-semibold">{formatShortDate(latest.expires_at)}</span>
            {" "}({setBy(latest.created_by)} on {formatShortDate(latest.started_at)}).
          </span>
        </p>
        <p className="text-ds-11 text-muted-foreground">Reason: {latest.reason}</p>
        <Button size="sm" variant="outline" onClick={() => setConfirming(true)} disabled={lift.isPending}>
          End restriction
        </Button>
      </div>
      <BrandConfirmDialog
        open={confirming}
        onOpenChange={(open) => { if (!open && !lift.isPending) setConfirming(false); }}
        title="Lift this restriction?"
        description={`${name} can apply, accept direct offers and be booked again right away. It's logged for every admin.`}
        primaryLabel={lift.isPending ? "Ending…" : "End restriction"}
        primaryTone="sienna"
        primaryDisabled={lift.isPending}
        onPrimary={(e) => { e.preventDefault(); lift.mutate(); }}
        secondaryLabel="Cancel"
      />
    </div>
  );
}
