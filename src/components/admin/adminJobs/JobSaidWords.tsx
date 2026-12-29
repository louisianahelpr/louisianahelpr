import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { formatTimestamp } from "@/lib/format";
import { unwrap } from "@/lib/supabaseResult";

interface Said { what: string; words: string; at: string | null }

/**
 * Q2919: what the two people wrote about this job outside a dispute. A danger in it texts the owner with a link to this job
 * (notify_ops_case_safety, 20261229040948), so the words have to be here: why the poster cancelled, why a Helpr left, and
 * what a refund or Guarantee request says. (What is wrong with the work is the Revision Note above.)
 */
export function JobSaidWords({ jobId, cancelled }: { jobId: string; cancelled: string | null }) {
  const [rows, setRows] = useState<Said[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setRows([]);
    setFailed(false);
    void (async () => {
      try {
        const [refunds, claims, left] = await Promise.all([
          supabase.from("refund_requests").select("reason, created_at").eq("job_id", jobId).order("created_at").limit(20),
          supabase.from("job_guarantee_claims").select("note, poster_reject_note, created_at, updated_at").eq("job_id", jobId).order("created_at").limit(5),
          supabase.from("user_violations").select("description, created_at").eq("job_id", jobId).eq("violation_type", "job_denial").order("created_at").limit(20),
        ]);
        const said: Said[] = [
          ...(unwrap(left) ?? []).map((v) => ({ what: "A Helpr left the job", words: v.description ?? "", at: v.created_at })),
          ...(unwrap(refunds) ?? []).map((r) => ({ what: "The poster asked for a refund", words: r.reason, at: r.created_at })),
          ...(unwrap(claims) ?? []).flatMap((c) => [
            { what: "The poster asked for the Helpr Guarantee", words: c.note, at: c.created_at },
            { what: "The poster said the fix didn't work", words: c.poster_reject_note ?? "", at: c.updated_at },
          ]),
        ];
        if (live) setRows(said.filter((s) => s.words.trim() !== ""));
      } catch (err: unknown) {
        report(err, { severity: "warning", tags: { source: "AdminJobs.jobSaidWords" }, context: { jobId } });
        if (live) setFailed(true);
      }
    })();
    return () => { live = false; };
  }, [jobId]);
  const all: Said[] = [...(cancelled?.trim() ? [{ what: "Why it was cancelled", words: cancelled, at: null }] : []), ...rows];
  if (all.length === 0 && !failed) return null;
  return (
    <div className="rounded-ds-sm bg-secondary/30 p-3 space-y-2" data-testid="job-said-words">
      <p className="text-ds-11 text-muted-foreground">What was written about this job</p>
      {all.map((s, i) => (
        <p key={i} className="text-ds-13 text-foreground [overflow-wrap:anywhere]">
          <span className="font-semibold">{s.what}{s.at ? `, ${formatTimestamp(s.at)}` : ""}:</span> “{s.words}”
        </p>
      ))}
      {failed && <p className="text-ds-13 text-foreground" role="status">Couldn’t read everything written about this job. Close it and open it again.</p>}
    </div>
  );
}
