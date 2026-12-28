import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { AdminCard } from "@/components/admin/AdminViewShell";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { copyToClipboard } from "@/lib/nativeShare";
import { formatTimestamp } from "@/lib/format";
import { report } from "@/lib/errorLogger";
import { userFacingError } from "@/lib/userFacingError";
import { rpcErrorMessage } from "../adminRpcErrorCopy";
import { useOwnerAlerts, type OwnerAlert } from "./ownerAlerts";

/** ADM-07: the short list the home counts: what happened, what to do, and a button that clears it. */
export function OwnerAlertsCard() {
  const qc = useQueryClient();
  const { data: mine, isError, refetch } = useOwnerAlerts();
  const [busy, setBusy] = useState<string | null>(null);
  const handled = async (a: OwnerAlert) => {
    setBusy(a.id);
    const { error } = await supabase.rpc("admin_alert_handled", { p_id: a.id });
    setBusy(null);
    if (error) {
      report(error, { tags: { source: "OwnerAlertsCard.handled" } });
      toast.error(rpcErrorMessage("admin_alert_handled", error) ?? userFacingError(error, "Couldn’t clear that. Try again."));
      return;
    }
    void qc.invalidateQueries({ queryKey: ["admin-open-alerts"] });
  };
  const copy = async (a: OwnerAlert) => {
    const ok = await copyToClipboard(`${a.says} ${a.title} (${a.source}, ${a.count} times, last ${a.last_seen}, id ${a.id})`);
    toast(ok ? "Copied." : "Couldn’t copy. Try again.");
  };
  return (
    <AdminCard title="Needs you" surface="none" subtitle="Problems that touched members in the last 7 days, and every open one about money.">
      {isError ? (
        <p className="text-ds-13 text-foreground" role="status">Couldn’t check. <InlineTextButton onClick={() => void refetch()}>Try again</InlineTextButton></p>
      ) : !mine ? (
        <p className="text-ds-13 text-muted-foreground">Checking…</p>
      ) : mine.length === 0 ? (
        <p className="text-ds-13 text-foreground" data-testid="owner-alerts-none">Nothing needs you right now.</p>
      ) : (
        <ul className="space-y-2">
          {mine.map((a) => (
            <li key={a.id} data-quoted-log="" className="rounded-ds-md border border-border bg-card p-3 space-y-2" data-testid="owner-alert">
              <p className="text-ds-15 font-semibold text-foreground [overflow-wrap:anywhere]">{a.says}</p>
              <p className="text-ds-13 text-foreground">{a.count === 1 ? "Once" : `${a.count} times`}, last on {formatTimestamp(a.last_seen)}. {a.todo}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy === a.id} onClick={() => void handled(a)}>{busy === a.id ? "Clearing…" : "Mark Handled"}</Button>
                <Button size="sm" variant="outline" onClick={() => void copy(a)}>Copy Details</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </AdminCard>
  );
}
