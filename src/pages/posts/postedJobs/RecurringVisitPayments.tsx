import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CreditCard, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { unwrap, functionErrorMessage } from "@/lib/supabaseResult";
import { report } from "@/lib/errorLogger";
import { hapticError } from "@/lib/haptics";
import { isNativePlatform } from "@/lib/nativeInit";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { todayYmd } from "@/lib/jobDate";
import { formatJobDate } from "@/lib/dateUtils";
import { cn } from "@/lib/utils";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { wordInLang } from "@/lib/i18n/inLang";
import { formatPriceExact } from "@/lib/format";

/** The day before a "YYYY-MM-DD" visit, at noon UTC so the shift never lands a day early. */
function dayBefore(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Q210(b): recurring visits of $300 or more are never charged off-session
 * (owner, 2026-09-27) — 3D Secure needs the payer there. charge-recurring-visits
 * parks each one in recurring_visit_payments as 'pending' and notifies the
 * payer; this is where they tap to pay it. create-payment (action
 * "recurring_visit") opens a Stripe Checkout for exactly the parked amount, and
 * the webhook marks it paid. Nothing renders when nothing is waiting.
 */
type PendingVisitPayment = {
  id: string;
  visit_date: string;
  amount_cents: number;
  parent_job_id: string;
  jobs: { title: string | null } | null;
};

/** `className` places it (Q1465: JobListPage insets it above the empty state). */
export function RecurringVisitPayments({ userId, className }: { userId: string; className?: string }) {
  const [payingId, setPayingId] = useState<string | null>(null);
  const inFlight = useRef(false);

  const { data, error, refetch } = useQuery({
    queryKey: ["recurring-visit-payments", userId],
    enabled: !!userId,
    staleTime: 30_000,
    queryFn: async () => {
      // The server refuses a visit whose Louisiana date has arrived (create-payment
      // louisianaToday, Q1203), so match it: from 19:00 CDT the UTC date is already
      // tomorrow, which hid a payable visit (lh-money-escrow review of Q1247).
      const today = todayYmd();
      // Q1247 (b): create-payment also refuses a visit of a series that is
      // over ("This series has ended": series_ended_on set, or the parent
      // cancelled). Its row stays pending until the daily sweep expires it, so
      // the card leaves it out instead of offering a Pay button that fails.
      return unwrap(
        await supabase
          .from("recurring_visit_payments")
          .select("id, visit_date, amount_cents, parent_job_id, jobs!recurring_visit_payments_parent_job_id_fkey!inner(title, series_ended_on, status)")
          .eq("payer_id", userId)
          .eq("status", "pending")
          .gt("visit_date", today)
          .is("jobs.series_ended_on", null)
          .neq("jobs.status", "cancelled")
          .order("visit_date", { ascending: true }),
      ) as unknown as PendingVisitPayment[];
    },
  });

  if (error) {
    return (
      <div role="alert" className={cn("rounded-ds-md border border-destructive/40 p-3 text-sm", className)}>
        We couldn't check for visits waiting on payment.{" "}
        <InlineTextButton className="underline" onClick={() => void refetch()}>
          Try again
        </InlineTextButton>
      </div>
    );
  }
  // Loading and "none waiting" both render nothing: this is an optional notice
  // above the list, and a spinner here would flash on every visit to Posts.
  if (!data || data.length === 0) return null;

  const pay = async (row: PendingVisitPayment) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPayingId(row.id);
    try {
      const { data: res, error: fnErr } = await supabase.functions.invoke("create-payment", {
        body: { action: "recurring_visit", paymentId: row.id, native: isNativePlatform },
      });
      const url = res?.url as string | undefined;
      if (fnErr || res?.error || !url) {
        const message = (
          res?.error ||
          (fnErr ? await functionErrorMessage(fnErr, "Payment setup failed") : "Payment setup failed")
        ).replace(/[.\s]+$/, "");
        report(new Error(`recurring visit payment failed: ${message}`), {
          tags: { source: "RecurringVisitPayments" },
          context: { payment_id: row.id },
        });
        hapticError();
        toast.error(`Couldn't start payment: ${message}.`);
        void refetch();
        return;
      }
      await openExternalUrl(url, () => void refetch());
    } catch (err) {
      report(err, { tags: { source: "RecurringVisitPayments" }, context: { payment_id: row.id } });
      hapticError();
      toast.error("We couldn't set up payment just yet. Please try again.");
    } finally {
      inFlight.current = false;
      setPayingId(null);
    }
  };

  return (
    <section aria-label="Visits waiting on payment" className={cn("flex flex-col gap-2", className)}>
      {data.map((row) => {
        // JOB-525: the app's money format ("$350", "$350.50"), not toFixed's "$350.00".
        const dollars = formatPriceExact(row.amount_cents / 100);
        const busy = payingId === row.id;
        return (
          <div key={row.id} className="rounded-ds-md border border-border bg-card p-3 flex flex-col gap-2">
            <div className="text-sm">
              {/* FTU-0398 (audit 12-03): "Confirm" clashed with the job's other Confirm steps, and the card never said by
                  when. charge-recurring-visits' sweep expires a pending visit once its date arrives (visit_date <= today),
                  so the last day to pay is the day before the visit. */}
              <p className="font-semibold">{wordInLang("jw.visitPayTitle", `Pay for your ${formatJobDate(row.visit_date)} visit`, { date: formatJobDate(row.visit_date) })}</p>
              <p className="text-muted-foreground">
                {row.jobs?.title ? `"${row.jobs.title}"` : "Your repeating job"} on {formatJobDate(row.visit_date)} is ${dollars}.{" "}
                {wordInLang(
                  "jw.visitPayBody",
                  // JOB-525: name the $300 rule (charge-recurring-visits never charges these off-session) and why.
                  `Payments of $300 or more need your OK, so your bank can check it's you. Pay by ${formatJobDate(dayBefore(row.visit_date))} or this visit isn't booked, and you won't be charged for it.`,
                  { deadline: formatJobDate(dayBefore(row.visit_date)) },
                )}
              </p>
            </div>
            <Button
              type="button"
              className="btn-grad-primary btn-press self-start"
              disabled={payingId !== null}
              onClick={() => void pay(row)}
            >
              {busy ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <CreditCard className="w-4 h-4 mr-1.5" />}
              Pay ${dollars}
            </Button>
          </div>
        );
      })}
    </section>
  );
}
