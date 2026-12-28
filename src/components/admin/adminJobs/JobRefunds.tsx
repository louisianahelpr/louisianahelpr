import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { formatTimestamp } from "@/lib/format";
import { unwrap } from "@/lib/supabaseResult";
import { usd } from "./refundPlan";

interface Row { id: string; amount_cents: number; created_at: string; reason: string | null }

/** ADM-02: a part refund leaves the job as it was, so the job itself says what already went back, and when. */
export function JobRefunds({ jobId }: { jobId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setRows(null);
    setFailed(false);
    void (async () => {
      try {
        const data = unwrap(await supabase.from("payment_refunds").select("id, amount_cents, created_at, reason")
          .eq("job_id", jobId).order("created_at", { ascending: false }).limit(50));
        if (live) setRows(Array.isArray(data) ? data : []);
      } catch (err: unknown) {
        report(err, { severity: "warning", tags: { source: "AdminJobs.jobRefunds" }, context: { jobId } });
        if (live) setFailed(true);
      }
    })();
    return () => { live = false; };
  }, [jobId]);
  if (failed) return <p className="text-ds-13 text-foreground" role="status">Couldn’t read this job’s past refunds.</p>;
  if (!rows || rows.length === 0) return null;
  return (
    <div className="rounded-ds-sm bg-secondary/30 p-3" data-testid="job-refunds">
      <p className="text-ds-11 text-muted-foreground">Refunded to the poster</p>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.id} className="text-ds-13 text-foreground [overflow-wrap:anywhere]">
            <span className="font-semibold">{usd(r.amount_cents)}</span> on {formatTimestamp(r.created_at)}{r.reason ? `: ${r.reason}` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}
