/**
 * The rent record's forms (RentPanel.tsx shows them): the schedule, a payment, the landlord's answer to one, a
 * correction and a dispute. Every box wears its name, and a number that can't be read as typed stops the save with the
 * reason under its own box: nothing is ever saved as something else (HOM-04).
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { dollarsToCents, rentalsErrorMessage } from "@/lib/rentals/copy";
import {
  PAY_METHODS,
  RENT_FREQUENCIES,
  addRentPayment,
  centralToday,
  correctRentPayment,
  dayLabel,
  decideRentPayment,
  disputeRentPayment,
  frequencyLabel,
  graceDays,
  lateFeeWarning,
  money,
  payMethodLabel,
  setRentPlan,
  type PayMethod,
  type PaymentMethod,
  type RentFrequency,
  type RentLedger,
  type RentPayment,
  type RentPlan,
} from "@/lib/rentals/rent";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { LabeledBox } from "./PropertyForm";

/** A calendar date n days after a YYYY-MM-DD date. */
function addDays(isoDate: string, n: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** `charged`: a rent has already come due, so a changed schedule starts on the next due date or later (HOM-05). */
export function PlanForm({ tenancyId, plan, charged, leaseEndsOn, onDone, onCancel }: {
  tenancyId: string; plan: RentPlan | null; charged: boolean; leaseEndsOn: string | null; onDone: () => void; onCancel?: () => void;
}) {
  const nextDue = charged ? plan?.next_due_on ?? null : null;
  // Counted from the last rent charged, so a start typed far out by mistake can be moved back.
  const nextRent = charged ? plan?.earliest_start_on ?? nextDue : null;
  const earliest = nextRent && nextRent > centralToday() ? nextRent : centralToday();
  const [amount, setAmount] = useState(plan ? String(plan.amount_cents / 100) : "");
  const [frequency, setFrequency] = useState<RentFrequency>(plan?.frequency ?? "monthly");
  const [first, setFirst] = useState(nextDue ?? (plan && plan.first_due_on >= centralToday() ? plan.first_due_on : ""));
  const [grace, setGrace] = useState(String(plan?.grace_days ?? 3));
  const [fee, setFee] = useState(plan ? String(plan.late_fee_cents / 100) : "0");
  const [methods, setMethods] = useState<PayMethod[]>(plan?.pay_methods ?? []);
  const [lease, setLease] = useState(leaseEndsOn ?? "");
  const [tried, setTried] = useState(false);
  // A NEW lease end date is at least 30 days out (the server refuses closer); an unchanged one stays as it is.
  const leaseMin = addDays(centralToday(), 30);
  const amountCents = dollarsToCents(amount);
  const feeCents = fee.trim() === "" ? 0 : dollarsToCents(fee);
  const days = graceDays(grace);
  const warning = amountCents != null && feeCents != null ? lateFeeWarning(amountCents, feeCents) : null;
  const wrong = {
    amount: amountCents == null || amountCents < 100 ? t("hm.rent.badAmount") : null,
    first: first === "" ? t("hm.rent.pickDay")
      : first < earliest ? t("hm.rent.tooEarly", { when: dayLabel(earliest) })
        : frequency === "monthly" && Number(first.slice(8)) > 28 ? t("hm.rent.day28") : null,
    grace: days == null ? t("hm.rent.badGrace") : null,
    fee: feeCents == null ? t("hm.rent.badFee") : null,
  };
  const show = (e: string | null) => (tried ? e : null);
  const skips = nextRent && first > nextRent ? t("hm.rent.skips", { when: dayLabel(nextRent) }) : null;
  const m = useMutation({
    mutationFn: () =>
      setRentPlan(tenancyId, {
        amount_cents: amountCents ?? 0,
        frequency,
        first_due_on: first,
        grace_days: days ?? 0,
        late_fee_cents: feeCents ?? 0,
        pay_methods: methods,
        lease_ends_on: lease === "" ? null : lease,
      }),
    onSuccess: () => {
      toast(t("hm.rent.planSaved"));
      onDone();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  const toggle = (p: PayMethod) => setMethods((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));
  return (
    <form
      className="space-y-3"
      noValidate
      aria-label={t("hm.rent.schedule")}
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!Object.values(wrong).some(Boolean)) m.mutate();
      }}
    >
      {/* Under each other on a phone: "Every 2 weeks" was cut in half a line. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:gap-2">
        <LabeledBox label={t("hm.rent.amount")} error={show(wrong.amount)} className="flex-1">
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </LabeledBox>
        <LabeledBox label={t("hm.rent.howOften")} className="flex-1">
          <NativeSelect value={frequency} onChange={(e) => setFrequency(e.target.value as RentFrequency)}>
            {RENT_FREQUENCIES.map((f) => (
              <option key={f.value} value={f.value}>
                {frequencyLabel(f.value)}
              </option>
            ))}
          </NativeSelect>
        </LabeledBox>
      </div>
      <LabeledBox
        label={charged ? t("hm.rent.newStarts") : t("hm.rent.firstDue")}
        hint={charged ? t("hm.rent.newStartsHint") : frequency === "monthly" ? t("hm.rent.day28") : undefined}
        error={show(wrong.first)}
      >
        <Input className="min-w-0" type="date" min={earliest} value={first} onChange={(e) => setFirst(e.target.value)} />
      </LabeledBox>
      {skips && <p role="status" className="rounded-xl bg-muted px-3 py-2 text-xs">{skips}</p>}
      <div className="flex gap-2">
        <LabeledBox label={t("hm.rent.grace")} hint={t("hm.rent.graceHint")} error={show(wrong.grace)} className="flex-1">
          <Input inputMode="numeric" value={grace} onChange={(e) => setGrace(e.target.value)} />
        </LabeledBox>
        <LabeledBox label={t("hm.rent.lateFee")} hint={t("hm.rent.lateFeeHint")} error={show(wrong.fee)} className="flex-1">
          <Input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} />
        </LabeledBox>
      </div>
      <LabeledBox label={t("hm.rent.leaseEnds")} hint={t("hm.rent.leaseEndsHint")}>
        <Input
          className="min-w-0"
          type="date"
          min={lease !== "" && lease === leaseEndsOn ? undefined : leaseMin}
          value={lease}
          onChange={(e) => setLease(e.target.value)}
        />
      </LabeledBox>
      {warning && (
        <p role="alert" className="rounded-xl bg-muted px-3 py-2 text-xs">
          {warning}
        </p>
      )}
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">{t("hm.rent.ways")}</legend>
        <div className="flex flex-wrap gap-2">
          {PAY_METHODS.map((p) => (
            <label key={p} className="flex min-h-11 items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs">
              <input type="checkbox" className="h-[18px] w-[18px] min-h-0 min-w-0 shrink-0" style={{ accentColor: "hsl(var(--primary))" }} checked={methods.includes(p)} onChange={() => toggle(p)} />
              {payMethodLabel(p)}
            </label>
          ))}
        </div>
        {methods.length === 0 && <p className="text-xs text-muted-foreground">{t("hm.rent.pickWay")}</p>}
      </fieldset>
      <div className="flex gap-2">
        {onCancel && (
          <Button type="button" size="sm" variant="outline" onClick={onCancel}>
            {t("hm.cancel")}
          </Button>
        )}
        <Button type="submit" size="sm" disabled={m.isPending || methods.length === 0}>
          {m.isPending ? t("hm.saving") : t("hm.rent.savePlan")}
        </Button>
      </div>
    </form>
  );
}

export function PaymentForm({ tenancyId, side, methods, onDone, onCancel }: { tenancyId: string; side: RentLedger["side"]; methods: PayMethod[]; onDone: () => void; onCancel: () => void }) {
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(centralToday());
  const [method, setMethod] = useState<PaymentMethod>(methods[0] ?? "other");
  const [tried, setTried] = useState(false);
  const cents = dollarsToCents(amount);
  const bad = cents == null || cents <= 0;
  const m = useMutation({
    mutationFn: () => addRentPayment(tenancyId, cents ?? 0, paidOn, method),
    onSuccess: () => {
      setAmount("");
      toast(side === "tenant" ? t("hm.rent.sentToConfirm") : t("hm.rent.recorded"));
      onDone();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  const options: PaymentMethod[] = [...methods.filter((x) => x !== ("other" as PayMethod)), "other"];
  return (
    <form
      className="space-y-3"
      noValidate
      aria-label={side === "tenant" ? t("hm.rent.iPaid") : t("hm.rent.record")}
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!bad && paidOn) m.mutate();
      }}
    >
      <div className="flex gap-2">
        <LabeledBox label={t("hm.rent.paidAmount")} error={tried && bad ? t("hm.rent.badAmount") : null} className="flex-1">
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </LabeledBox>
        <LabeledBox label={t("hm.rent.paidOn")} error={tried && !paidOn ? t("hm.rent.pickDay") : null} className="flex-1">
          <Input className="min-w-0" type="date" max={centralToday()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        </LabeledBox>
      </div>
      <LabeledBox label={t("hm.rent.howPaid")}>
        <NativeSelect value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
          {options.map((o) => (
            <option key={o} value={o}>
              {payMethodLabel(o)}
            </option>
          ))}
        </NativeSelect>
      </LabeledBox>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onCancel}>
          {t("hm.cancel")}
        </Button>
        <Button type="submit" size="sm" disabled={m.isPending}>
          {m.isPending ? t("hm.req.sending") : side === "tenant" ? t("hm.rent.sendToLandlord") : t("hm.rent.recordButton")}
        </Button>
      </div>
    </form>
  );
}

export function DecideRow({ p, tenancyId, onDone }: { p: RentPayment; tenancyId: string; onDone: () => void }) {
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: (received: boolean) => decideRentPayment(p.id, received, received ? undefined : reason.trim()),
    onSuccess: (_d, received) => {
      toast(received ? t("hm.rent.markedReceived") : t("hm.rent.toldWhy"));
      onDone();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  return (
    <div className="space-y-2 rounded-xl bg-muted px-3 py-2 text-sm" data-testid={`rent-to-confirm-${tenancyId}`}>
      <p>{t("hm.rent.saysPaid", { amount: money(p.amount_cents), how: payMethodLabel(p.method), when: dayLabel(p.paid_on) })}</p>
      {declining ? (
        <div className="space-y-2">
          <LabeledBox label={t("hm.rent.whyNot")} hint={t("hm.rent.tenantSees")}>
            <Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          </LabeledBox>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" disabled={m.isPending || reason.trim().length < 3} onClick={() => m.mutate(false)}>
              {t("hm.send")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setDeclining(false)}>
              {t("hm.back")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={m.isPending} onClick={() => setDeclining(true)}>
            {t("hm.rent.notReceived")}
          </Button>
          <Button type="button" size="sm" disabled={m.isPending} onClick={() => m.mutate(true)}>
            {t("hm.rent.received")}
          </Button>
        </div>
      )}
    </div>
  );
}

export function CorrectForm({ p, onDone }: { p: RentPayment; onDone: () => void }) {
  const [amount, setAmount] = useState(String(p.amount_cents / 100));
  const [paidOn, setPaidOn] = useState(p.paid_on);
  const [reason, setReason] = useState("");
  const cents = dollarsToCents(amount);
  const bad = cents == null || cents <= 0;
  const m = useMutation({
    mutationFn: (action: "edit" | "reverse") =>
      action === "reverse"
        ? correctRentPayment(p.id, { action: "reverse" }, reason.trim())
        : correctRentPayment(p.id, { action: "edit", amountCents: cents ?? 0, paidOn }, reason.trim()),
    onSuccess: (_d, action) => {
      toast(action === "reverse" ? t("hm.rent.tookBack") : t("hm.rent.corrected"));
      onDone();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  const ready = reason.trim().length >= 3 && !m.isPending;
  return (
    <div role="group" className="mt-2 space-y-3 rounded-xl bg-muted px-3 py-2" aria-label={t("hm.rent.fixThis")}>
      <div className="flex gap-2">
        <LabeledBox label={t("hm.rent.rightAmount")} error={bad ? t("hm.rent.badAmount") : null} className="flex-1">
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </LabeledBox>
        <LabeledBox label={t("hm.rent.rightDay")} className="flex-1">
          <Input className="min-w-0" type="date" max={centralToday()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        </LabeledBox>
      </div>
      <LabeledBox label={t("hm.rent.whyChange")} hint={t("hm.rent.tenantSees")}>
        <Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      </LabeledBox>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={!ready} onClick={() => m.mutate("reverse")}>
          {t("hm.rent.takeBack")}
        </Button>
        <Button type="button" size="sm" disabled={!ready || bad} onClick={() => m.mutate("edit")}>
          {t("hm.rent.saveFix")}
        </Button>
      </div>
    </div>
  );
}

export function DisputeForm({ p, onDone }: { p: RentPayment; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: () => disputeRentPayment(p.id, reason.trim()),
    onSuccess: () => {
      toast(t("hm.rent.disputeSent"));
      onDone();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  return (
    <div role="group" className="mt-2 space-y-2 rounded-xl bg-muted px-3 py-2" aria-label={t("hm.rent.disputeThis")}>
      <LabeledBox label={t("hm.rent.whatHappened")} hint={t("hm.rent.landlordSees")}>
        <Input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      </LabeledBox>
      <Button type="button" size="sm" disabled={reason.trim().length < 3 || m.isPending} onClick={() => m.mutate()}>
        {t("hm.rent.sendDispute")}
      </Button>
    </div>
  );
}
