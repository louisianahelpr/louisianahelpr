/**
 * JOB-577 (Jobs audit): job payout holds (public.job_payout_holds). stripe-webhook places one on a job whose gift
 * difference payment came up short (Q1491), and every payout path then refuses that job; the dispute split's error
 * says "release it, then retry". No screen listed them, so the SQL editor was the only way out. This card lists them
 * (admin_job_payout_holds: title, amount, reason, age) and releases one, behind a confirm, through
 * admin_release_job_payout_hold (admin only, audited). Releasing moves no money; it lets the job's payout run.
 * Test jobs' holds are not shown (owner 2026-11-04). Nothing shows when there are none.
 */
import { useState } from "react";
import { confirmConsequential } from "@/lib/toastPolicy";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { Play } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { AdminCard } from "@/components/admin/AdminViewShell";
import { NESTED_EMPTY_SURFACE } from "@/components/admin/adminEmptyState";
import { userFacingError } from "@/lib/userFacingError";
import { rpcErrorMessage } from "@/components/admin/adminRpcErrorCopy";
import { formatPriceExact } from "@/lib/format";

const KEY = ["admin", "job-payout-holds"] as const;
const heldAgo = (iso: string) => {
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? "at an unknown time" : formatDistanceToNow(t, { addSuffix: true });
};

type JobHold = { job_id: string; title: string | null; budget: number | null; reason: string; held_at: string; held_by_system: boolean; is_seed: boolean };

export function JobPayoutHolds() {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<JobHold | null>(null);
  const q = useQuery({
    queryKey: KEY,
    queryFn: async () => ((unwrap(await supabase.rpc("admin_job_payout_holds")) ?? []) as JobHold[]).filter((h) => !h.is_seed),
    meta: { persist: false },
  });
  const release = useMutation({
    mutationFn: async (jobId: string) => unwrap(await supabase.rpc("admin_release_job_payout_hold", { p_job_id: jobId })),
    onSuccess: (released) => {
      if (released) confirmConsequential("Hold released. This job's payout can run now.");
      else toast.error("That hold was already released. The list is up to date now.");
    },
    onError: (e) => toast.error(rpcErrorMessage("admin_release_job_payout_hold", e) ?? userFacingError(e, "Couldn’t release the hold. Try again.")),
    onSettled: () => { setConfirm(null); void qc.invalidateQueries({ queryKey: KEY }); },
  });

  const rows = q.data ?? [];
  if (!q.isError && rows.length === 0) return null;
  return (
    <AdminCard
      title="Job payout holds"
      subtitle="A job's payment came up short (usually a gift card spent elsewhere), so its payout is held. Check the job's payment first, then release the hold to let its payout run."
    >
      {q.isError && (
        <ErrorState surfaceStyle={NESTED_EMPTY_SURFACE} variant="inline" title="Couldn't load job payout holds."
          body={rpcErrorMessage("admin_job_payout_holds", q.error) ?? "An error here means unknown, not clear. Tap Try again."} onRetry={() => void q.refetch()} />
      )}
      <ul className="space-y-2">
        {rows.map((h) => (
          <li key={h.job_id} className="rounded-ds-md border border-border/60 p-3 text-ds-13" data-testid="job-payout-hold">
            <p className="font-semibold text-foreground">{h.title?.trim() || "Untitled job"} · ${formatPriceExact(Number(h.budget ?? 0))}</p>
            <p className="text-ds-11 text-muted-foreground">
              Held {heldAgo(h.held_at)}{h.held_by_system ? " by the app" : " by an admin"}
            </p>
            <p className="mt-1 break-words text-ds-13">{h.reason}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" className="gap-1" disabled={release.isPending} onClick={() => setConfirm(h)}>
                <Play className="w-3 h-3" /> Release Hold
              </Button>
              <Button size="sm" variant="ghost" asChild>
                <a href={`/admin?view=jobs&job=${encodeURIComponent(h.job_id)}`}>Open in Jobs</a>
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <BrandConfirmDialog
        open={!!confirm}
        onOpenChange={(open) => { if (!open && !release.isPending) setConfirm(null); }}
        title="Release this job's payout hold?"
        description={`"${confirm?.title?.trim() || "This job"}" can pay out again on the normal schedule. Release only once its payment is reconciled. It's logged for every admin.`}
        primaryLabel={release.isPending ? "Releasing…" : "Release Hold"}
        primaryTone="sienna"
        primaryHaptic="warning"
        primaryDisabled={release.isPending}
        onPrimary={(e) => { e.preventDefault(); if (confirm) release.mutate(confirm.job_id); }}
        secondaryLabel="Cancel"
      />
    </AdminCard>
  );
}
