/**
 * Homes rent tracker, PAY DIRECT (owner D2/D10/D11; R1-R5; 20261019073106).
 * One record both sides see, inside the home's card: under "Homes you rent"
 * for the tenant and under each connected tenant for the landlord. No money moves
 * through the app: the tenant pays the landlord directly.
 *
 *   Tenant:   the schedule, what is owed, how the landlord takes payment,
 *             "I paid" (waits for the landlord), the history and receipts.
 *   Landlord: set or change the schedule (late fee warning, D10) and the
 *             lease end date, "Rent received" / "Not received" (with a reason
 *             the tenant sees), record a payment, forgive a charge (it asks
 *             first, tells the tenant and can be put back for 30 days, HOM-06),
 *             take back or correct a received payment within 30 days (with a
 *             reason), the history and receipts.
 *   After the tenancy ends both sides can still record, confirm and dispute
 *   for 90 days; then the record is read-only (lead review #3).
 */
import { ListRow } from "@/components/ui/ListRow";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { rentalsErrorMessage } from "@/lib/rentals/copy";
import {
  canDispute,
  centralToday,
  correctionLine,
  dayLabel,
  shortDayLabel,
  fetchRentLedger,
  lateFeeLine,
  money,
  payMethodLabel,
  paymentStatusLabel,
  planLine,
  unwaiveRentCharge,
  waiveRentCharge,
  type RentLedger,
  type RentPayment,
} from "@/lib/rentals/rent";
import { saveRentReceipt } from "@/lib/rentals/rentReceipt";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { CorrectForm, DecideRow, DisputeForm, PaymentForm, PlanForm } from "./RentForms";

const rentKey = (tenancyId: string) => ["rent-ledger", tenancyId];

/** The balance, top right of the card: a small label over the amount, so neither wraps at 320/375. */
function BalanceLine({ cents, side }: { cents: number; side: RentLedger["side"] }) {
  const [label, amount] = cents > 0 ? [side === "tenant" ? t("hm.rent.youOwe") : t("hm.rent.owedToYou"), money(cents)] : cents < 0 ? [t("hm.rent.ahead"), money(-cents)] : ["", t("hm.rent.paidUp")];
  return (
    <p className="shrink-0 text-right" data-testid="rent-balance">
      {label && <span className="block whitespace-nowrap text-xs text-muted-foreground">{label}</span>}
      <span className="block whitespace-nowrap text-base font-semibold">{amount}</span>
    </p>
  );
}

function PaymentRow({ l, p, onDone }: { l: RentLedger; p: RentPayment; onDone: () => void }) {
  const [open, setOpen] = useState<"fix" | "dispute" | null>(null);
  const mayFix = l.open && l.side === "landlord" && p.correctable_until != null;
  const mayDispute = l.open && l.side === "tenant" && canDispute(p);
  const finish = () => {
    setOpen(null);
    onDone();
  };
  return (
    <li>
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="block">
            {t("hm.rent.paidLine", { amount: money(p.amount_cents), when: shortDayLabel(p.paid_on) })}
          </span>
          {/* A reversal's own line says "Taken back by the landlord: <reason>", so the bare status would repeat it. */}
          {!(p.status === "reversed" && p.corrections.some((c) => c.action === "reverse")) && (
            <span className="block text-xs text-muted-foreground">
              {payMethodLabel(p.method)} · {paymentStatusLabel(p.status)}
              {p.status === "declined" && p.decline_reason ? `: ${p.decline_reason}` : ""}
            </span>
          )}
          {/* A taken-back payment: its method and the reason on one line (coordinator, 2026-10-19). */}
          {p.corrections.map((c, i) => (
            <span key={c.at} className="block text-xs text-muted-foreground">
              {p.status === "reversed" && c.action === "reverse" && i === p.corrections.length - 1 ? `${payMethodLabel(p.method)} · ` : ""}
              {correctionLine(c)}
            </span>
          ))}
          {p.disputes.map((d) => (
            <span key={d.at} className="block text-xs">
              {t(l.side === "tenant" ? "hm.rent.youDisputed" : "hm.rent.theyDisputed", { why: d.reason })}
            </span>
          ))}
        </span>
        <span className="flex shrink-0 gap-1">
          {p.status === "confirmed" && (
            <Button type="button" size="sm" variant="outline" onClick={() => void saveRentReceipt(l, p)}>
              {t("hm.rent.receipt")}
            </Button>
          )}
          {mayFix && (
            <Button type="button" size="sm" variant="outline" aria-expanded={open === "fix"} onClick={() => setOpen(open === "fix" ? null : "fix")}>
              {t("hm.rent.fix")}
            </Button>
          )}
          {mayDispute && (
            <Button type="button" size="sm" variant="outline" aria-expanded={open === "dispute"} onClick={() => setOpen(open === "dispute" ? null : "dispute")}>
              {t("hm.rent.dispute")}
            </Button>
          )}
        </span>
      </div>
      {open === "fix" && <CorrectForm p={p} onDone={finish} />}
      {open === "dispute" && <DisputeForm p={p} onDone={finish} />}
    </li>
  );
}

function History({ l, onDone }: { l: RentLedger; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<RentLedger["charges"][number] | null>(null);
  const onError = (e: unknown) => toast.error(rentalsErrorMessage(e));
  const waive = useMutation({
    mutationFn: (chargeId: string) => waiveRentCharge(chargeId),
    onSuccess: () => {
      setAsking(null);
      toast(t("hm.rent.forgiven"));
      onDone();
    },
    onError,
  });
  const restore = useMutation({
    mutationFn: (chargeId: string) => unwaiveRentCharge(chargeId),
    onSuccess: () => {
      toast(t("hm.rent.restored"));
      onDone();
    },
    onError,
  });
  const today = centralToday();
  const charges = l.charges.filter((c) => c.due_on <= today).slice().reverse();
  const payments = l.payments.slice().reverse();
  if (charges.length === 0 && payments.length === 0) return null;
  const kind = (c: RentLedger["charges"][number]) => (c.kind === "rent" ? t("hm.rent.rent") : t("hm.rent.fee"));
  return (
    <div className="text-sm">
      <ListRow variant="flush"
        className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left font-medium px-0 py-0"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span>{t("hm.rent.history")}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </ListRow>
      {open && (
      <ul className="mt-1 space-y-1.5" aria-label={t("hm.rent.historyList")}>
        {payments.map((p) => (
          <PaymentRow key={p.id} l={l} p={p} onDone={onDone} />
        ))}
        {charges.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-2">
            <span className={c.waived ? "text-muted-foreground" : ""}>
              <span className={c.waived ? "line-through" : ""}>{t("hm.rent.chargeLine", { what: kind(c), amount: money(c.amount_cents), when: shortDayLabel(c.due_on) })}</span>
              {c.waived ? ` · ${t("hm.rent.forgivenTag")}` : ""}
            </span>
            {l.side === "landlord" && l.open && !c.waived && (
              <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(c)} aria-label={t("hm.rent.forgiveAria", { what: kind(c), when: dayLabel(c.due_on) })}>
                {t("hm.rent.forgive")}
              </Button>
            )}
            {l.side === "landlord" && l.open && c.waived && c.restorable && (
              <Button type="button" size="sm" variant="ghost" disabled={restore.isPending} onClick={() => restore.mutate(c.id)} aria-label={t("hm.rent.restoreAria", { what: kind(c), when: dayLabel(c.due_on) })}>
                {t("hm.rent.restore")}
              </Button>
            )}
          </li>
        ))}
      </ul>
      )}
      <BrandConfirmDialog
        open={asking !== null}
        onOpenChange={(o) => { if (!o && !waive.isPending) setAsking(null); }}
        title={asking ? t("hm.rent.forgiveTitle", { amount: money(asking.amount_cents) }) : ""}
        description={asking ? t("hm.rent.forgiveBody", { what: kind(asking).toLowerCase(), when: dayLabel(asking.due_on) }) : ""}
        primaryLabel={waive.isPending ? t("hm.working") : t("hm.rent.forgiveYes")}
        primaryTone="sienna"
        primaryDisabled={waive.isPending}
        primaryHaptic="warning"
        onPrimary={(e) => {
          e.preventDefault();
          if (asking && !waive.isPending) waive.mutate(asking.id);
        }}
        secondaryLabel={t("hm.rent.forgiveNo")}
      />
    </div>
  );
}

export function RentPanel({ tenancyId }: { tenancyId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: rentKey(tenancyId), queryFn: () => fetchRentLedger(tenancyId) });
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const done = () => {
    setEditing(false);
    setPaying(false);
    void qc.invalidateQueries({ queryKey: rentKey(tenancyId) });
  };
  if (q.isError) return <ErrorState variant="inline" title={t("hm.rent.loadFailed")} onRetry={() => void q.refetch()} />;
  if (!q.data) return <div role="status" className="h-10 animate-pulse rounded-xl bg-muted" aria-label={t("hm.rent.loading")} />;
  const l = q.data;
  // An ended tenancy that never had rent tracked has no rent card.
  if (l.tenancy_status === "ended" && !l.plan && l.charges.length === 0 && l.payments.length === 0) return null;
  const toConfirm = l.payments.filter((p) => p.status === "reported");
  return (
    <section className="space-y-2 border-t border-border pt-3" aria-label={t("hm.rent.rent")}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">{t("hm.rent.rent")}</p>
          {l.plan ? (
            <p className="text-xs text-muted-foreground">
              {planLine(l.plan)}
              {l.plan.next_due_on ? ` · ${t("hm.rent.nextDue", { when: dayLabel(l.plan.next_due_on) })}` : ""}
              {l.lease_ends_on ? ` · ${t("hm.rent.leaseEndsOn", { when: dayLabel(l.lease_ends_on) })}` : ""}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              {l.side === "tenant" ? t("hm.rent.noPlanTenant") : t("hm.rent.noPlanLandlord")}
            </p>
          )}
        </div>
        {l.plan && <BalanceLine cents={l.balance_cents} side={l.side} />}
      </div>
      {l.plan && (
        <p className="text-xs text-muted-foreground">
          {lateFeeLine(l.plan)} {t(l.side === "tenant" ? "hm.rent.paidDirectTenant" : "hm.rent.paidDirectLandlord", { ways: l.plan.pay_methods.map((m) => payMethodLabel(m)).join(", ") })}
        </p>
      )}
      {l.tenancy_status === "ended" && !l.kept_until && (
        <p className="rounded-xl bg-muted px-3 py-2 text-xs">
          {l.open && l.open_until ? t("hm.rent.endedOpen", { when: dayLabel(l.open_until) }) : t("hm.rent.endedClosed")}
        </p>
      )}
      {l.side === "landlord" && l.open && toConfirm.map((p) => <DecideRow key={p.id} p={p} tenancyId={tenancyId} onDone={done} />)}
      {l.side === "tenant" && toConfirm.length > 0 && (
        <p className="text-xs">
          {toConfirm.length === 1 ? t("hm.rent.waitingOne") : t("hm.rent.waitingN", { n: toConfirm.length })}
        </p>
      )}
      {l.side === "landlord" && l.tenancy_status === "active" && (editing || !l.plan) && (
        <PlanForm tenancyId={tenancyId} plan={l.plan} charged={l.charges.some((c) => c.kind === "rent")} leaseEndsOn={l.lease_ends_on} onDone={done} onCancel={l.plan ? () => setEditing(false) : undefined} />
      )}
      {paying && l.plan && l.open && <PaymentForm tenancyId={tenancyId} side={l.side} methods={l.plan.pay_methods} onDone={done} onCancel={() => setPaying(false)} />}
      <div className="flex flex-wrap gap-2">
        {l.plan && l.open && !paying && (
          <Button type="button" size="sm" variant={l.side === "tenant" ? "default" : "outline"} onClick={() => setPaying(true)}>
            {l.side === "tenant" ? t("hm.rent.iPaid") : t("hm.rent.record")}
          </Button>
        )}
        {l.side === "landlord" && l.tenancy_status === "active" && l.plan && !editing && (
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(true)}>
            {t("hm.rent.change")}
          </Button>
        )}
      </div>
      <History l={l} onDone={done} />
    </section>
  );
}
