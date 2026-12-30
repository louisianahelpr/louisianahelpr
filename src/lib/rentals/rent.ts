/**
 * Homes rent tracker, PAY DIRECT (owner D2/D10/D11; R1-R5 in
 * docs/specs/landlord-hub-prep.md; 20261019073106). No money moves through the
 * app: the tenant pays the landlord directly and both sides keep ONE record.
 * Every write is an RPC (the tables have no client write privilege); the record
 * is read through rentals_rent_ledger, which answers only the tenancy's two sides.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";
import { homeName, RentalsCopyError } from "./copy";
import { unwrap } from "@/lib/supabaseResult";
import { PAYMENT_STATUS_LABEL, PAY_METHOD_LABEL, RENT_FREQUENCIES, type PayMethod, type PaymentMethod, type RentFrequency } from "./rentWords";

export { RENT_FREQUENCIES };
export type { PayMethod, PaymentMethod, RentFrequency };

export const PAY_METHODS = Object.keys(PAY_METHOD_LABEL).filter((m) => m !== "other") as PayMethod[];
export const payMethodLabel = (m: PaymentMethod): string => wordInLang(`hm.pay.${m}`, PAY_METHOD_LABEL[m] ?? m);
export const frequencyLabel = (f: RentFrequency): string => wordInLang(`hm.freq.${f}`, RENT_FREQUENCIES.find((x) => x.value === f)?.label ?? f);

export interface RentPlan {
  amount_cents: number;
  frequency: RentFrequency;
  first_due_on: string;
  grace_days: number;
  late_fee_cents: number;
  pay_methods: PayMethod[];
  next_due_on: string | null;
  /** The first day a changed schedule may start, counted from the last rent charged. Null while none was; absent from an older server. */
  earliest_start_on?: string | null;
}
interface RentCharge {
  id: string;
  kind: "rent" | "late_fee";
  due_on: string;
  amount_cents: number;
  waived: boolean;
  /** Forgiven in the last 30 days: the landlord can still put it back (HOM-06). */
  restorable?: boolean;
}
export interface RentPayment {
  id: string;
  amount_cents: number;
  paid_on: string;
  method: PaymentMethod;
  reported_by: "tenant" | "landlord";
  status: "reported" | "confirmed" | "declined" | "reversed";
  decline_reason: string | null;
  decided_at: string | null;
  /** The landlord's changes within 30 days of confirming, oldest first (lead review #7). */
  corrections: RentCorrection[];
  /** Set while the landlord may still correct or reverse it. */
  correctable_until: string | null;
  /** The tenant's disputes, oldest first: one per decline and one per later change. */
  disputes: Array<{ at: string; reason: string }>;
}
export interface RentCorrection {
  at: string;
  action: "edit" | "reverse";
  reason: string;
  from: { amount_cents: number; paid_on: string };
  to?: { amount_cents: number; paid_on: string };
}
export interface RentLedger {
  side: "tenant" | "landlord";
  tenancy_status: "active" | "ended";
  lease_ends_on: string | null;
  /** Writes stay open while live and for 90 days after the end (then read-only). */
  open: boolean;
  open_until: string | null;
  home: { label: string; unit_label: string; street_address?: string; city: string; zip_code: string } | null;
  /** HOM-32: the landlord's account is gone and this is the tenant's own copy, kept until this day. */
  kept_until?: string | null;
  /** The two people, for the receipt (HOM-42): first name and last initial. Absent from an older server. */
  tenant_name?: string | null;
  landlord_name?: string | null;
  plan: RentPlan | null;
  balance_cents: number;
  charges: RentCharge[];
  payments: RentPayment[];
}

export async function fetchRentLedger(tenancyId: string): Promise<RentLedger> {
  // A read: a failure shows the panel's own load-error line, so it throws through unwrap() (status kept, Q1182).
  const data = unwrap(await supabase.rpc("rentals_rent_ledger", { p_tenancy_id: tenancyId }));
  const l = (data ?? {}) as unknown as Partial<RentLedger>;
  return {
    side: l.side === "landlord" ? "landlord" : "tenant",
    tenancy_status: l.tenancy_status === "ended" ? "ended" : "active",
    lease_ends_on: l.lease_ends_on ?? null,
    open: l.open ?? false,
    open_until: l.open_until ?? null,
    home: l.home ?? null,
    kept_until: l.kept_until ?? null,
    tenant_name: l.tenant_name ?? null,
    landlord_name: l.landlord_name ?? null,
    plan: l.plan ?? null,
    balance_cents: l.balance_cents ?? 0,
    charges: l.charges ?? [],
    payments: (l.payments ?? []).map((p) => ({ ...p, corrections: p.corrections ?? [], correctable_until: p.correctable_until ?? null,
      disputes: p.disputes ?? [] })),
  };
}

export interface RentPlanInput {
  amount_cents: number;
  frequency: RentFrequency;
  first_due_on: string;
  grace_days: number;
  late_fee_cents: number;
  pay_methods: PayMethod[];
  /** Optional; a new one is at least 30 days out (the landlord sees a moved-out tenant's address only after it). */
  lease_ends_on: string | null;
}

export async function setRentPlan(tenancyId: string, plan: RentPlanInput): Promise<void> {
  const fields = plan as unknown as Json;
  const { error } = await supabase.rpc("rentals_set_rent_plan", { p_tenancy_id: tenancyId, p_fields: fields });
  if (error) throw new RentalsCopyError(rpcErrorMessage("rentals_set_rent_plan", error), error);
}

/** The tenant's "I paid" (waits for the landlord) or the landlord's record (confirmed at once). */
export async function addRentPayment(tenancyId: string, amountCents: number, paidOn: string, method: PaymentMethod): Promise<string> {
  const { data, error } = await supabase.rpc("rentals_add_rent_payment", {
    p_tenancy_id: tenancyId,
    p_amount_cents: amountCents,
    p_paid_on: paidOn,
    p_method: method,
  });
  if (error) throw new RentalsCopyError(rpcErrorMessage("rentals_add_rent_payment", error), error);
  if (!data) throw new Error("empty_response");
  return data as string;
}

/** The landlord's "Rent received", or a decline with a reason the tenant sees. */
export async function decideRentPayment(paymentId: string, received: boolean, reason?: string): Promise<void> {
  const { error } = await supabase.rpc("rentals_decide_rent_payment", { p_payment_id: paymentId, p_received: received, p_reason: reason });
  if (error) throw new RentalsCopyError(rpcErrorMessage("rentals_decide_rent_payment", error), error);
}

/** The landlord takes back or corrects a received payment, within 30 days, with a reason the tenant sees. */
export async function correctRentPayment(
  paymentId: string,
  change: { action: "reverse" } | { action: "edit"; amountCents: number; paidOn: string },
  reason: string,
): Promise<void> {
  const { error } = await supabase.rpc("rentals_correct_rent_payment", {
    p_payment_id: paymentId,
    p_action: change.action,
    p_amount_cents: change.action === "edit" ? change.amountCents : null,
    p_paid_on: change.action === "edit" ? change.paidOn : null,
    p_reason: reason,
  });
  if (error) throw new RentalsCopyError(rpcErrorMessage("rentals_correct_rent_payment", error), error);
}

/** The tenant disputes a payment that was turned down, taken back or changed (the app records it, never decides it). */
export async function disputeRentPayment(paymentId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc("rentals_dispute_rent_payment", { p_payment_id: paymentId, p_reason: reason });
  if (error) throw new RentalsCopyError(rpcErrorMessage("rentals_dispute_rent_payment", error), error);
}

/**
 * May the tenant dispute this payment now? Declined, reversed or changed; each landlord decision or change
 * once; within 30 days of the last one (the server's rule in rentals_dispute_rent_payment).
 */
export function canDispute(p: RentPayment, now = Date.now()): boolean {
  if (!(p.status === "declined" || p.status === "reversed" || p.corrections.length > 0)) return false;
  const times = [p.decided_at, ...p.corrections.map((c) => c.at)].filter((t): t is string => !!t).map((t) => Date.parse(t));
  if (times.length === 0) return false;
  const last = Math.max(...times);
  return now - last <= 30 * 24 * 3600 * 1000 && !p.disputes.some((d) => Date.parse(d.at) >= last);
}

export function correctionLine(c: RentCorrection): string {
  return c.action === "reverse"
    ? wordInLang("hm.corr.back", "Taken back by the landlord: {why}", { why: c.reason })
    : wordInLang("hm.corr.edit", "Changed from {amount} on {when}: {why}", { amount: money(c.from.amount_cents), when: dayLabel(c.from.paid_on), why: c.reason });
}

/** The landlord forgives a rent or a late fee. The tenant is told; it can be put back for 30 days. */
export async function waiveRentCharge(chargeId: string): Promise<void> {
  const { error } = await supabase.rpc("rentals_waive_rent_charge", { p_charge_id: chargeId });
  if (error) throw new RentalsCopyError(rpcErrorMessage("rentals_waive_rent_charge", error), error);
}
export async function unwaiveRentCharge(chargeId: string): Promise<void> {
  const { error } = await supabase.rpc("rentals_unwaive_rent_charge", { p_charge_id: chargeId });
  if (error) throw new RentalsCopyError(rpcErrorMessage("rentals_unwaive_rent_charge", error), error);
}

// --- words ------------------------------------------------------------------

export function money(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

const locale = () => (getLang() === "es" ? "es-US" : "en-US");

/** A calendar date ("2026-11-01") in words, read as that day (never shifted by the time zone). */
export function dayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale(), { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
}

/** A short day for list rows: "Oct 2" this year (Louisiana date), "Oct 2, 2025" otherwise. */
export function shortDayLabel(isoDate: string, now = new Date()): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const sameYear = String(y) === centralToday(now).slice(0, 4);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale(), { timeZone: "UTC", month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

/** Today in Central time as YYYY-MM-DD (the date the server's checks use). */
export function centralToday(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

/** The Louisiana day a moment fell on ("2026-12-28T01:30Z" is Dec 27): HOM-39 cut the UTC date instead. */
export const centralDay = (iso: string): string => centralToday(new Date(iso));

/** Grace days as typed: a whole number from 0 to 30, else null (HOM-04: "5 days" was saved as 0). Blank is 0. */
export function graceDays(typed: string): number | null {
  const s = typed.trim();
  if (s === "") return 0;
  return /^\d{1,2}$/.test(s) && Number(s) <= 30 ? Number(s) : null;
}

export function planLine(plan: RentPlan): string {
  return `${money(plan.amount_cents)} ${frequencyLabel(plan.frequency).toLowerCase()}`;
}

export function lateFeeLine(plan: RentPlan): string {
  if (plan.late_fee_cents === 0) return wordInLang("hm.fee.none", "No late fee.");
  const amount = money(plan.late_fee_cents);
  if (plan.grace_days === 0) return wordInLang("hm.fee.next", "Late fee {amount} if rent is still open the day after it's due.", { amount });
  if (plan.grace_days === 1) return wordInLang("hm.fee.one", "Late fee {amount} if rent is still open more than 1 day after the due date.", { amount });
  return wordInLang("hm.fee.days", "Late fee {amount} if rent is still open more than {n} days after the due date.", { amount, n: plan.grace_days });
}

/**
 * D10: the late fee is the landlord's to set; the app warns, never caps. Louisiana
 * asks that a late fee be reasonable; a fee over 10% of the rent is the line most
 * often questioned, so the landlord sees this before saving.
 */
export function lateFeeWarning(amountCents: number, lateFeeCents: number): string | null {
  if (amountCents <= 0 || lateFeeCents <= amountCents * 0.1) return null;
  return wordInLang("hm.fee.warn", "That late fee is more than 10% of the rent. A late fee must be reasonable; a court can refuse one that isn't.");
}

export const paymentStatusLabel = (s: RentPayment["status"]): string => wordInLang(`hm.pst.${s}`, PAYMENT_STATUS_LABEL[s]);

// --- receipts (R5) ----------------------------------------------------------

/**
 * Which rents a payment went to, oldest first: payments fill the charges in the order they came due, so this payment
 * covers what is left after every earlier confirmed one. Forgiven charges are skipped. What reaches past the last charge
 * is paid ahead.
 */
export function rentCoveredBy(l: Pick<RentLedger, "charges" | "payments">, p: Pick<RentPayment, "id">): { due_on: string; kind: "rent" | "late_fee"; amount_cents: number }[] {
  const paid = l.payments.filter((x) => x.status === "confirmed");
  const at = paid.findIndex((x) => x.id === p.id);
  if (at < 0) return [];
  let before = paid.slice(0, at).reduce((n, x) => n + x.amount_cents, 0);
  let left = paid[at].amount_cents;
  const out: { due_on: string; kind: "rent" | "late_fee"; amount_cents: number }[] = [];
  for (const c of l.charges) {
    if (c.waived) continue;
    const already = Math.min(before, c.amount_cents);
    before -= already;
    const part = Math.min(left, c.amount_cents - already);
    if (part > 0) out.push({ due_on: c.due_on, kind: c.kind, amount_cents: part });
    left -= part;
    if (left <= 0) break;
  }
  return out;
}

/** One receipt per confirmed payment, the same for both sides, in English: it is a record for a third party (HOM-42). */
export function rentReceiptRows(l: RentLedger, p: RentPayment): [label: string, value: string][] {
  const en = (isoDate: string) => {
    const [y, m, d] = isoDate.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
  };
  const h = l.home;
  const covers = rentCoveredBy(l, p).map((c) => `${c.kind === "rent" ? "Rent" : "Late fee"} due ${en(c.due_on)} (${money(c.amount_cents)})`);
  return [
    ["Receipt no.", p.id.slice(0, 8).toUpperCase()],
    ["Paid by", l.tenant_name ?? "The tenant"],
    ["Paid to", l.landlord_name ?? "The landlord"],
    ["Home", h ? [h.street_address ? homeName(h.street_address, h.unit_label) : homeName(h.label, h.unit_label), `${h.city}, LA ${h.zip_code}`].join(", ") : ""],
    ["Amount", money(p.amount_cents)],
    ["For", covers.length > 0 ? covers.join("; ") : "Rent paid ahead"],
    ["Paid on", en(p.paid_on)],
    ["How", `${PAY_METHOD_LABEL[p.method] ?? p.method}, directly to the landlord`],
    ["Received, says the landlord", p.decided_at ? en(centralDay(p.decided_at)) : ""],
  ];
}

export function rentReceiptFileName(p: RentPayment): string {
  return `rent-receipt-${p.paid_on}-${p.id.slice(0, 8)}.pdf`;
}

// --- the security deposit, track only (D6; 20261019082216) -------------------

export interface DepositDeduction {
  reason: string;
  amount_cents: number;
}
export interface DepositRecord {
  side: "tenant" | "landlord";
  tenancy_status: "active" | "ended";
  ended_by: "tenant" | "landlord" | null;
  lease_ends_on: string | null;
  /** The day the lease ended, which the return clock counts from (HOM-13). Null while live; absent from an older server. */
  lease_ended_on?: string | null;
  /** HOM-32: the landlord's account is gone and this is the tenant's own copy, kept until this day. */
  kept_until?: string | null;
  /** The landlord may still record it (live, or ended within 30 days with none recorded). */
  can_record: boolean;
  /** The tenant's own always; the landlord's only once the tenant ended it or the lease end date passed. */
  forwarding_address: string | null;
  has_forwarding_address: boolean;
  address_visible_to_landlord: boolean;
  deposit: {
    amount_cents: number;
    received_on: string;
    return_by: string | null;
    returned_cents: number | null;
    deductions: DepositDeduction[];
    returned_on: string | null;
    settled_at: string | null;
  } | null;
}

export async function fetchDeposit(tenancyId: string): Promise<DepositRecord> {
  // A read: a failure shows the panel's own load-error line, so it throws through unwrap() (status kept, Q1182).
  const data = unwrap(await supabase.rpc("rentals_deposit", { p_tenancy_id: tenancyId }));
  const d = (data ?? {}) as unknown as Partial<DepositRecord>;
  return {
    side: d.side === "landlord" ? "landlord" : "tenant",
    tenancy_status: d.tenancy_status === "ended" ? "ended" : "active",
    ended_by: d.ended_by ?? null,
    lease_ends_on: d.lease_ends_on ?? null,
    can_record: d.can_record ?? false,
    forwarding_address: d.forwarding_address ?? null,
    has_forwarding_address: d.has_forwarding_address ?? false,
    address_visible_to_landlord: d.address_visible_to_landlord ?? false,
    deposit: d.deposit ?? null,
  };
}

/** What the tenant is told about who sees their forwarding address (lead review #4). */
export function addressShareLine(r: DepositRecord): string {
  if (r.address_visible_to_landlord) return wordInLang("hm.addr.sees", "Your landlord can see this address.");
  if (r.tenancy_status === "ended" && r.lease_ends_on) return wordInLang("hm.addr.onEnd", "Your landlord sees it on {when}, when the lease ends.", { when: dayLabel(r.lease_ends_on) });
  if (r.lease_ends_on) return wordInLang("hm.addr.leaveOrEnd", "Your landlord sees it once you end the tenancy here, or after the lease ends {when}.", { when: dayLabel(r.lease_ends_on) });
  return wordInLang("hm.addr.leave", "Your landlord sees it once you end the tenancy here.");
}

export async function setDeposit(tenancyId: string, amountCents: number, receivedOn: string): Promise<void> {
  const { error } = await supabase.rpc("rentals_set_deposit", { p_tenancy_id: tenancyId, p_amount_cents: amountCents, p_received_on: receivedOn });
  if (error) throw new RentalsCopyError(rpcErrorMessage("rentals_set_deposit", error), error);
}

export async function setForwardingAddress(tenancyId: string, address: string): Promise<void> {
  const { error } = await supabase.rpc("rentals_set_forwarding_address", { p_tenancy_id: tenancyId, p_address: address });
  if (error) throw new RentalsCopyError(rpcErrorMessage("rentals_set_forwarding_address", error), error);
}

/** Final: what was returned, and each amount kept with its reason (the itemized statement the tenant gets). */
export async function settleDeposit(tenancyId: string, returnedCents: number, deductions: DepositDeduction[], returnedOn: string): Promise<void> {
  const items = deductions as unknown as Json;
  const { error } = await supabase.rpc("rentals_settle_deposit", {
    p_tenancy_id: tenancyId,
    p_returned_cents: returnedCents,
    p_deductions: items,
    p_returned_on: returnedOn,
  });
  if (error) throw new RentalsCopyError(rpcErrorMessage("rentals_settle_deposit", error), error);
}

/** Deposits of tenancies that ENDED (either side), still to settle or settled lately: shown after move-out. */
export interface EndedDeposit {
  tenancy_id: string;
  side: "tenant" | "landlord";
  label: string;
  unit_label: string;
  settled: boolean;
  /** HOM-32: set when the landlord's account is gone; the tenant keeps the record until this day. Absent from an older server. */
  kept_until?: string | null;
}
export async function fetchMyEndedDeposits(): Promise<EndedDeposit[]> {
  // A read: a failure shows the panel's own load-error line, so it throws through unwrap() (status kept, Q1182).
  const data = unwrap(await supabase.rpc("rentals_my_ended_deposits"));
  return (data ?? []) as EndedDeposit[];
}
