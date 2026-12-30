/**
 * Homes security deposit, TRACK ONLY (owner D6; R.S. 9:3251; 20261019082216).
 * Paid directly to the landlord; the app keeps one record and the return clock, one month from the day the lease ended
 * (HOM-13; the day is asked by EndTenancyButton).
 *
 *   Landlord: record the deposit (amount, day received; up to 30 days after
 *             the end if never recorded); after the tenancy ends, the return-by
 *             date and settle it: the amount returned and each amount kept with
 *             its reason (the itemized statement the tenant gets). Final, so it
 *             asks first, naming both amounts (HOM-06). The tenant's forwarding
 *             address shows only once the tenant ended the tenancy or the lease
 *             end date passed (lead review #4).
 *   Tenant:   the amount, give a forwarding address (before the deposit is
 *             recorded too) with a line saying when the landlord sees it, and
 *             the statement.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/input";
import { dollarsToCents, rentalsErrorMessage } from "@/lib/rentals/copy";
import {
  addressShareLine,
  centralToday,
  dayLabel,
  fetchDeposit,
  money,
  setDeposit,
  setForwardingAddress,
  settleDeposit,
  type DepositRecord,
} from "@/lib/rentals/rent";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { LabeledBox } from "./PropertyForm";

const depositKey = (tenancyId: string) => ["rent-deposit", tenancyId];

function RecordForm({ tenancyId, onDone }: { tenancyId: string; onDone: () => void }) {
  const [amount, setAmount] = useState("");
  const [on, setOn] = useState(centralToday());
  const [tried, setTried] = useState(false);
  const cents = dollarsToCents(amount);
  const bad = cents == null || cents < 100;
  const m = useMutation({
    mutationFn: () => setDeposit(tenancyId, cents ?? 0, on),
    onSuccess: () => {
      toast(t("hm.dep.recorded"));
      onDone();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  return (
    <form
      className="space-y-3"
      noValidate
      aria-label={t("hm.dep.recordForm")}
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!bad && on) m.mutate();
      }}
    >
      <div className="flex gap-2">
        <LabeledBox label={t("hm.dep.amount")} error={tried && bad ? t("hm.rent.badAmount") : null} className="flex-1">
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </LabeledBox>
        <LabeledBox label={t("hm.dep.dayReceived")} error={tried && !on ? t("hm.rent.pickDay") : null} className="flex-1">
          <Input className="min-w-0" type="date" max={centralToday()} value={on} onChange={(e) => setOn(e.target.value)} />
        </LabeledBox>
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={m.isPending}>
        {m.isPending ? t("hm.saving") : t("hm.dep.record")}
      </Button>
    </form>
  );
}

function AddressForm({ tenancyId, current, onDone }: { tenancyId: string; current: string | null; onDone: () => void }) {
  const [address, setAddress] = useState(current ?? "");
  const m = useMutation({
    mutationFn: () => setForwardingAddress(tenancyId, address),
    onSuccess: () => {
      toast(t("hm.dep.addressSaved"));
      onDone();
    },
    onError: (e) => toast.error(rentalsErrorMessage(e)),
  });
  return (
    <form
      className="space-y-2"
      aria-label={t("hm.dep.addressForm")}
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate();
      }}
    >
      <LabeledBox label={t("hm.dep.address")} hint={t("hm.dep.addressHint")}>
        <Input value={address} onChange={(e) => setAddress(e.target.value)} required />
      </LabeledBox>
      <Button type="submit" size="sm" variant="outline" disabled={m.isPending}>
        {m.isPending ? t("hm.saving") : t("hm.dep.saveAddress")}
      </Button>
    </form>
  );
}

interface KeptRow {
  id: number;
  reason: string;
  amount: string;
}

function SettleForm({ tenancyId, amountCents, onDone }: { tenancyId: string; amountCents: number; onDone: () => void }) {
  const [rows, setRows] = useState<KeptRow[]>([]);
  const [nextId, setNextId] = useState(1);
  const [on, setOn] = useState(centralToday());
  const [asking, setAsking] = useState(false);
  // HOM-40: a row nobody typed in is not an amount kept; it never blocks the statement and is never sent.
  const used = rows.filter((r) => r.reason.trim() !== "" || r.amount.trim() !== "");
  const problem = (r: KeptRow): string | null => {
    if (r.reason.trim() === "" && r.amount.trim() === "") return null;
    if ((dollarsToCents(r.amount) ?? 0) <= 0) return t("hm.dep.rowAmount");
    return r.reason.trim().length < 3 ? t("hm.dep.rowReason") : null;
  };
  const keptCents = used.reduce((a, r) => a + (dollarsToCents(r.amount) ?? 0), 0);
  const returned = amountCents - keptCents;
  const valid = returned >= 0 && used.every((r) => problem(r) === null) && on !== "";
  const m = useMutation({
    mutationFn: () =>
      settleDeposit(
        tenancyId,
        returned,
        used.map((r) => ({ reason: r.reason.trim(), amount_cents: dollarsToCents(r.amount) ?? 0 })),
        on,
      ),
    onSuccess: () => {
      setAsking(false);
      toast(t("hm.dep.settled"));
      onDone();
    },
    onError: (e) => {
      setAsking(false);
      toast.error(rentalsErrorMessage(e));
    },
  });
  const change = (id: number, part: Partial<KeptRow>) => setRows((cur) => cur.map((x) => (x.id === id ? { ...x, ...part } : x)));
  return (
    <form
      className="space-y-3"
      noValidate
      aria-label={t("hm.dep.settleForm")}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) setAsking(true);
      }}
    >
      {rows.map((r, i) => (
        <div key={r.id} className="flex items-start gap-2">
          <LabeledBox label={t("hm.dep.keptFor", { n: i + 1 })} error={problem(r)} className="flex-[2]">
            <Input placeholder={t("hm.dep.keptExample")} value={r.reason} onChange={(e) => change(r.id, { reason: e.target.value })} />
          </LabeledBox>
          <LabeledBox label={t("hm.dep.keptAmount", { n: i + 1 })} className="flex-1">
            <Input inputMode="decimal" value={r.amount} onChange={(e) => change(r.id, { amount: e.target.value })} />
          </LabeledBox>
          <Button type="button" size="sm" variant="ghost" className="mt-6 shrink-0" aria-label={t("hm.dep.removeRow", { n: i + 1 })} onClick={() => setRows((cur) => cur.filter((x) => x.id !== r.id))}>
            <Trash2 aria-hidden />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={rows.length >= 20}
        onClick={() => {
          setRows((cur) => [...cur, { id: nextId, reason: "", amount: "" }]);
          setNextId((n) => n + 1);
        }}
      >
        {rows.length === 0 ? t("hm.dep.keepPart") : t("hm.dep.keepMore")}
      </Button>
      <p className="text-sm">
        {t("hm.dep.youReturn")} <span className="font-semibold">{money(Math.max(0, returned))}</span>
        {keptCents > 0 ? `. ${t("hm.dep.youKeep", { amount: money(keptCents) })}` : ""}
      </p>
      {returned < 0 && (
        <p role="alert" className="text-xs text-destructive-ink">
          {t("hm.dep.tooMuch")}
        </p>
      )}
      <LabeledBox label={t("hm.dep.dayReturned")}>
        <Input className="min-w-0" type="date" max={centralToday()} value={on} onChange={(e) => setOn(e.target.value)} />
      </LabeledBox>
      <Button type="submit" size="sm" disabled={m.isPending || !valid}>
        {m.isPending ? t("hm.req.sending") : t("hm.dep.send")}
      </Button>
      <BrandConfirmDialog
        open={asking}
        onOpenChange={(o) => { if (!m.isPending) setAsking(o); }}
        title={t("hm.dep.sendTitle")}
        description={keptCents > 0
          ? t("hm.dep.sendBodyKept", { returned: money(returned), kept: money(keptCents), when: on ? dayLabel(on) : "" })
          : t("hm.dep.sendBodyAll", { returned: money(returned), when: on ? dayLabel(on) : "" })}
        primaryLabel={m.isPending ? t("hm.working") : t("hm.dep.send")}
        primaryDisabled={m.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          if (!m.isPending) m.mutate();
        }}
        secondaryLabel={t("hm.back")}
      />
    </form>
  );
}

function Statement({ d }: { d: NonNullable<DepositRecord["deposit"]> }) {
  return (
    <div className="space-y-1 text-sm" data-testid="deposit-statement">
      <p>
        {t("hm.dep.statement", { returned: money(d.returned_cents ?? 0), all: money(d.amount_cents), when: d.returned_on ? dayLabel(d.returned_on) : "" })}
      </p>
      {d.deductions.length > 0 ? (
        <ul className="list-disc pl-5 text-xs text-muted-foreground">
          {d.deductions.map((x, i) => (
            <li key={i}>
              {x.reason}: {money(x.amount_cents)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{t("hm.dep.nothingKept")}</p>
      )}
    </div>
  );
}

function AddressBlock({ r, tenancyId, onDone }: { r: DepositRecord; tenancyId: string; onDone: () => void }) {
  const [editing, setEditing] = useState(false);
  const finish = () => {
    setEditing(false);
    onDone();
  };
  if (r.side === "tenant") {
    return (
      <div className="space-y-1">
        {r.forwarding_address && !editing ? (
          <p className="flex items-center justify-between gap-2 text-xs">
            <span>{t("hm.dep.yourAddress", { address: r.forwarding_address })}</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(true)}>
              {t("hm.change")}
            </Button>
          </p>
        ) : (
          <AddressForm tenancyId={tenancyId} current={r.forwarding_address} onDone={finish} />
        )}
        <p className="text-xs text-muted-foreground" data-testid="address-share-line">
          {addressShareLine(r)}
        </p>
      </div>
    );
  }
  if (r.forwarding_address) return <p className="text-xs">{t("hm.dep.sendTo", { address: r.forwarding_address })}</p>;
  return (
    <p className="text-xs text-muted-foreground">
      {!r.has_forwarding_address
        ? t("hm.dep.noAddress")
        : r.lease_ends_on && r.tenancy_status === "ended"
          ? t("hm.dep.addressLater", { when: dayLabel(r.lease_ends_on) })
          : t("hm.dep.addressWaits")}
    </p>
  );
}

export function DepositPanel({ tenancyId }: { tenancyId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: depositKey(tenancyId), queryFn: () => fetchDeposit(tenancyId) });
  const done = () => void qc.invalidateQueries({ queryKey: depositKey(tenancyId) });
  if (q.isError) return <ErrorState variant="inline" title={t("hm.dep.loadFailed")} onRetry={() => void q.refetch()} />;
  if (!q.data) return null;
  const r = q.data;
  const { side, tenancy_status: status, deposit: d } = r;
  const endedLine = r.lease_ended_on ? t("hm.dep.leaseEnded", { when: dayLabel(r.lease_ended_on) }) : "";
  return (
    <section className="space-y-2 border-t border-border pt-3" aria-label={t("hm.dep.title")}>
      <p className="text-sm font-medium">{t("hm.dep.title")}</p>
      {!d ? (
        <>
          {r.can_record ? (
            <>
              <p className="text-xs text-muted-foreground">{status === "ended" ? t("hm.dep.lateRecord") : t("hm.dep.recordIt")}</p>
              <RecordForm tenancyId={tenancyId} onDone={done} />
            </>
          ) : (
            <p className="text-xs text-muted-foreground">{side === "tenant" ? t("hm.dep.noneTenant") : t("hm.dep.none")}</p>
          )}
          {side === "tenant" && !r.kept_until && <AddressBlock r={r} tenancyId={tenancyId} onDone={done} />}
        </>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            {t("hm.dep.line", { amount: money(d.amount_cents), when: dayLabel(d.received_on) })}
          </p>
          {d.settled_at ? (
            <Statement d={d} />
          ) : side === "tenant" ? (
            <>
              {status === "ended" && d.return_by && (
                <p className="text-sm font-semibold" data-testid="deposit-due">
                  {endedLine} {t(r.kept_until ? "hm.dep.wasDue" : "hm.dep.dueToYou", { when: dayLabel(d.return_by) })}
                </p>
              )}
              {/* HOM-32: a kept copy has no landlord to send an address to. */}
              {!r.kept_until && <AddressBlock r={r} tenancyId={tenancyId} onDone={done} />}
            </>
          ) : status === "ended" ? (
            <>
              <p className="text-sm font-semibold" data-testid="deposit-due">
                {endedLine} {t("hm.dep.returnBy", { when: d.return_by ? dayLabel(d.return_by) : "" })}
              </p>
              <AddressBlock r={r} tenancyId={tenancyId} onDone={done} />
              <SettleForm tenancyId={tenancyId} amountCents={d.amount_cents} onDone={done} />
            </>
          ) : (
            r.has_forwarding_address && <AddressBlock r={r} tenancyId={tenancyId} onDone={done} />
          )}
        </>
      )}
    </section>
  );
}
