/**
 * Lease answers that can't be true (HOM-09): an end date before the start, rent due on day 45, 2 days' notice. A signed
 * lease is final, so these stop it before anyone signs, here and in the server's rentals_lease_bad_terms
 * (20261228141837). src/test/homesAudit1227/leaseTerms.test.ts holds the two lists of keys equal and runs the same
 * leases through both. Only filled blanks are judged: an empty one is missingLeaseFields'.
 */
import { wordInLang } from "@/lib/i18n/inLang";
import { typedCents } from "@/lib/moneyInput";
import { adultsAreClear } from "./leaseAdults";
import type { LeaseFields } from "./leaseTemplate";

/** Each key that is checked, with the words shown under its box. */
export const LEASE_TERM_WORDS: Record<string, string> = {
  tenant_names: "Write each adult's first and last name once, with commas between them.",
  start_date: "Pick a real day.",
  end_date: "The end date has to be after the start date.",
  early_move_in_date: "The early move-in has to be on or before the start date.",
  monthly_notice_days: "Louisiana asks for at least 10 days. Enter 10 to 365.",
  rent_amount: "Enter the rent as an amount, like 1200.",
  rent_due_day: "Pick a day from 1 to 28, so every month has it.",
  late_after_day: "Pick a day of the month that isn't before the day rent is due.",
  first_rent_amount: "Enter an amount, like 1200.",
  deposit_amount: "Enter an amount, like 1200. For no deposit, enter 0.",
  late_fee: "Enter an amount, like 50. For no late fee, enter 0.",
};

/** The day, or null when the calendar has no such day. */
function realDay(v: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === v ? v : null;
}
const whole = (v: string, digits: number): number | null => (new RegExp(`^\\d{1,${digits}}$`).test(v) ? Number(v) : null);

/** The keys whose answer can't be true, in the order above. */
export function leaseTermProblems(f: LeaseFields): string[] {
  const text = (k: string) => (typeof f[k] === "string" ? (f[k] as string).trim() : "");
  const starts = realDay(text("start_date"));
  const ends = realDay(text("end_date"));
  const early = realDay(text("early_move_in_date"));
  const due = whole(text("rent_due_day"), 3);
  const late = whole(text("late_after_day"), 3);
  const notice = whole(text("monthly_notice_days"), 4);
  const rent = typedCents(text("rent_amount"));
  const bad: Record<string, boolean> = {
    tenant_names: !adultsAreClear(text("tenant_names")),
    start_date: !starts,
    end_date: f.term_kind === "fixed" && (!ends || (!!starts && ends <= starts)),
    early_move_in_date: f.early_move_in === true && (!early || (!!starts && early > starts)),
    monthly_notice_days: notice == null || notice < 10 || notice > 365,
    rent_amount: rent == null || rent <= 0,
    rent_due_day: due == null || due < 1 || due > 28,
    late_after_day: late == null || late < 1 || late > 31 || (due != null && late < due),
    first_rent_amount: typedCents(text("first_rent_amount")) == null,
    deposit_amount: typedCents(text("deposit_amount")) == null,
    late_fee: typedCents(text("late_fee")) == null,
  };
  return Object.keys(LEASE_TERM_WORDS).filter((k) => text(k) !== "" && bad[k]);
}

export const leaseTermWords = (key: string): string => wordInLang(`hm.lt.${key}`, LEASE_TERM_WORDS[key] ?? "");
