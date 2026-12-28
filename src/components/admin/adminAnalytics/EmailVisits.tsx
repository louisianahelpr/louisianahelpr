import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { AdminCard } from "@/components/admin/AdminViewShell";
import { ErrorState } from "@/components/ui/ErrorState";

/** One row of admin_email_visit_report (20261228113311): counts only. */
interface VisitRow {
  email_name: string;
  sent: number;
  visits: number;
  members: number;
}

const DAYS = 30;

/** "come_back_2" reads "Come back 2": the email's own name is its label in the send log. */
const words = (name: string) => name.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/**
 * GRO-19: which of our emails bring people back, counted from the word each email's links carry. Only visits on the
 * website are counted: a link that opens the iPhone app is not.
 */
export function EmailVisits() {
  const q = useQuery({
    queryKey: ["admin", "email-visits", DAYS],
    queryFn: async () => {
      const res = await supabase.rpc("admin_email_visit_report", { p_days: DAYS });
      // Merge-to-deploy window: the function is not on the database yet, so the card stays out (PGRST202).
      if (res.error && isMissingRpcNamed(res.error, "admin_email_visit_report")) return null;
      return (unwrap(res) ?? []) as VisitRow[];
    },
  });
  if (q.data === null) return null;
  const title = "Emails that bring people back";
  if (q.isError) {
    return (
      <AdminCard title={title}>
        <ErrorState title="Couldn't load email visits" onRetry={() => void q.refetch()} />
      </AdminCard>
    );
  }
  const rows = q.data ?? [];
  return (
    <AdminCard title={title} subtitle={`Last ${DAYS} days · website visits from a link in the email · app visits are not counted`}>
      <div data-testid="email-visits">
        {q.isLoading ? (
          <p className="text-ds-14 text-muted-foreground">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-ds-14 text-muted-foreground">No visits from an email link in this window yet.</p>
        ) : (
          <table className="w-full text-ds-14">
            <thead>
              <tr className="text-left text-ds-13 text-muted-foreground">
                <th scope="col" className="py-2 font-semibold">Email</th>
                <th scope="col" className="py-2 pl-3 text-right font-semibold">Sent</th>
                <th scope="col" className="py-2 pl-3 text-right font-semibold">Visits</th>
                <th scope="col" className="py-2 pl-3 text-right font-semibold">Members</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {rows.map((r) => (
                <tr key={r.email_name}>
                  <td className="py-2.5 font-semibold text-foreground break-words">{words(r.email_name)}</td>
                  <td className="py-2.5 text-right tabular-nums">{r.sent}</td>
                  <td className="py-2.5 text-right tabular-nums">{r.visits}</td>
                  <td className="py-2.5 text-right tabular-nums">{r.members}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </AdminCard>
  );
}
