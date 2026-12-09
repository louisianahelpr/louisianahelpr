import { formatPrice } from "@/lib/format";
import { jobStatusColor } from "@/lib/statusColors";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";

/** The payment states where the poster's card has been charged (create-payment / stripe-webhook set `escrow`). */
const PAID = new Set(["escrow", "released", "paid", "captured"]);

/**
 * V-270 (visual audit 12-3): the poster's deal card showed a bare bold "$110" with nothing saying what it was or
 * whether it was paid. Under the price now: one short line read from the job's own payment_status ("Paid",
 * "Refunded", or "Your price" before any charge), and a green Completed tag on a completed job.
 * Owner 11-01 (A3-87): still no "held safely" line. Guard: src/test/fixQueue1203/q4-25-dealcard.test.tsx.
 */
export function PosterDealPrice({ budget, status, paymentStatus }: { budget: number; status: string | null | undefined; paymentStatus: string | null | undefined }) {
  const pay = paymentStatus === "refunded" ? t("msg.dc.payRefunded") : PAID.has(paymentStatus ?? "") ? t("msg.dc.payPaid") : t("msg.dc.payPrice");
  const done = status === "completed";
  const tag = jobStatusColor("completed");
  return (
    <div className="shrink-0 text-right" data-deal-paid="">
      <p className="font-sans font-bold text-ds-16 tabular-nums" style={{ color: "hsl(var(--ink-deep))" }}>${formatPrice(budget)}</p>
      <p data-deal-pay-state="" className="font-sans text-ds-12" style={{ color: "hsl(var(--muted-foreground))" }}>{pay}</p>
      {done && (
        <span data-deal-completed="" className="inline-block mt-1 px-2 py-0.5 rounded-full font-sans font-semibold text-ds-11" style={{ color: tag.text, backgroundColor: tag.bg }}>
          {t("msg.dc.completed")}
        </span>
      )}
    </div>
  );
}
