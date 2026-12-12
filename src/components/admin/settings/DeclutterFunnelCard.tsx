import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { AdminCard } from "../AdminViewShell";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { funnelDetailWords } from "@/lib/declutter/funnelDetailWords";

/**
 * H3 (Declutter buy audit 11-08): where buyers drop off. The last 7 days of the first-party buy funnel
 * (declutter_funnel_counts, admins only, test accounts left out; migration 20261108203450): each step's events and
 * distinct people, and each Stripe decline code under "Payment failed". No card data, email or IP is stored.
 * Guard: src/test/declutterBuyFunnel.test.ts.
 */
type Row = { step: string; detail: string | null; events: number; people: number };

const STEP_WORDS: Record<string, string> = {
  item_view: "Viewed an item",
  buy_now_tap: "Tapped Buy now",
  checkout_opened: "Opened the payment page",
  returned_from_stripe: "Came back from the payment page",
  paid: "Paid",
  payment_failed: "Payment failed",
};

/** DEC-585: the SectionFunnel truth rule: a share of fewer than 5 viewers is "Not enough yet", never a number. */
const MIN_VIEWERS = 5;

/**
 * DEC-585: every step, always, in order (declutter_funnel_counts leaves out a step nobody reached, so "Paid" vanished
 * at 0 and the funnel looked like it ended early), each decline code right under "Payment failed".
 */
function funnelRows(data: Row[]): (Row & { sub: boolean })[] {
  const out: (Row & { sub: boolean })[] = [];
  for (const step of Object.keys(STEP_WORDS)) {
    const own = data.find((r) => r.step === step && !r.detail);
    out.push({ step, detail: null, events: own?.events ?? 0, people: own?.people ?? 0, sub: false });
    for (const r of data) if (r.step === step && r.detail) out.push({ ...r, sub: true });
  }
  for (const r of data) if (!(r.step in STEP_WORDS)) out.push({ ...r, sub: false });
  return out;
}

export function DeclutterFunnelCard() {
  const q = useQuery({
    queryKey: ["admin", "declutter-funnel", 7],
    queryFn: async () => (unwrap(await supabase.rpc("declutter_funnel_counts", { p_days: 7 })) ?? []) as Row[],
  });
  const viewers = (q.data ?? []).find((r) => r.step === "item_view" && !r.detail)?.people ?? 0;
  return (
    <AdminCard title="Declutter buyers, step by step (last 7 days)" subtitle="How far buyers get. People are counted once per account or device.">
      {q.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : q.isError ? (
        <>
          <ReportErrorScreen source="DeclutterFunnelCard" title="Couldn't load the Declutter buying numbers." />
          <p className="text-ds-13 text-destructive-ink" role="alert">Couldn't load the numbers. Try again later.</p>
        </>
      ) : (q.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No buying steps in the last 7 days.</p>
      ) : (
        <table className="w-full text-sm" data-declutter-funnel="">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1 font-medium">Step</th>
              <th className="py-1 text-right font-medium">People</th>
              <th className="py-1 text-right font-medium">Times</th>
              <th className="py-1 text-right font-medium">Of viewers</th>
            </tr>
          </thead>
          <tbody>
            {funnelRows(q.data ?? []).map((r) => (
              <tr key={`${r.step}:${r.detail ?? ""}`} className="border-t border-border">
                <td className={r.sub ? "py-1 pl-4 text-muted-foreground" : "py-1"}>{r.sub ? `· ${funnelDetailWords(r.detail)}` : STEP_WORDS[r.step] ?? r.step}</td>
                <td className="py-1 text-right tabular-nums">{r.people}</td>
                <td className="py-1 text-right tabular-nums">{r.events}</td>
                <td className="py-1 text-right tabular-nums">{r.sub ? "" : viewers >= MIN_VIEWERS ? `${Math.round((r.people / viewers) * 100)}%` : "Not enough yet"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </AdminCard>
  );
}
