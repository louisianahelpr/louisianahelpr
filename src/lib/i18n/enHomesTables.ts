/**
 * The English side of esHomesTables.ts, built from the tables that draw the words, so it can never say anything else.
 * Only en.ts reads this file, and en.ts is only a type to the app (and a value to tests): no page carries it. A screen
 * reads these words through wordInLang, with the table's own English as the English.
 */
import type { esHomesTables } from "./esHomesTables";
import { RENTALS_ERROR_COPY } from "@/lib/rentals/errorCopy";
import { HOME_TALK_ERROR_COPY } from "@/lib/rentals/talkRpcErrorCopy";
import { DECLINE_REASON_LABEL, FIXED_LABEL, OWNERSHIP_STATUS_LABEL, RENTALS_FALLBACK_COPY, REQUEST_STATUS_LABEL } from "@/lib/rentals/copy";
import { PAYMENT_STATUS_LABEL, PAY_METHOD_LABEL, RENT_FREQUENCIES } from "@/lib/rentals/rentWords";
import { ASSISTANCE_ANIMALS_LINE, LISTING_TABLES, SALE_HOW_IT_WORKS } from "@/lib/rentals/listingCopy";
import { WORDING_FLAG_LABEL } from "@/lib/rentals/wordingFlags";
import { LEASE_FIELDS, LEASE_INITIALED, LEASE_STEPS, leaseOptionKey } from "@/lib/rentals/leaseTemplate";
import { LEASE_TERM_WORDS } from "@/lib/rentals/leaseTerms";

type HomesTableKey = keyof typeof esHomesTables;
const under = (prefix: string, table: Record<string, string>) => Object.entries(table).map(([k, v]) => [`${prefix}.${k}`, v] as const);

export const enHomesTables = Object.fromEntries([
  ...under("hm.err", { fallback: RENTALS_FALLBACK_COPY, ...RENTALS_ERROR_COPY }),
  ...under("hm.te", HOME_TALK_ERROR_COPY),
  ...under("hm.no", DECLINE_REASON_LABEL),
  ...under("hm.st.landlord", REQUEST_STATUS_LABEL.landlord),
  ...under("hm.st.tenant", REQUEST_STATUS_LABEL.tenant),
  ...under("hm.fixed.landlord", FIXED_LABEL.landlord),
  ...under("hm.fixed.tenant", FIXED_LABEL.tenant),
  ...under("hm.own", OWNERSHIP_STATUS_LABEL),
  ...under("hm.pay", PAY_METHOD_LABEL),
  ...under("hm.freq", Object.fromEntries(RENT_FREQUENCIES.map((f) => [f.value, f.label]))),
  ...under("hm.pst", PAYMENT_STATUS_LABEL),
  ...Object.entries(LISTING_TABLES).flatMap(([name, table]) => under(`hm.lc.${name}`, table)),
  ...under("hm.flag", WORDING_FLAG_LABEL),
  ...under("hm.lt", LEASE_TERM_WORDS),
  ...LEASE_STEPS.flatMap((s) => under(`hm.ls.${s.id}`, { title: s.title, hint: s.hint })),
  ...LEASE_INITIALED.map((c) => [`hm.li.${c.key}`, c.label] as const),
  ...LEASE_FIELDS.flatMap((f) => [
    [`hm.lf.${f.key}`, f.label] as const,
    ...(f.hint ? [[`hm.lh.${f.key}`, f.hint] as const] : []),
    ...(f.options ?? []).map((o) => [leaseOptionKey(f, o), o.label] as const),
  ]),
  // Sentences written where they are used (homesInSpanish.test.ts holds each equal to the call).
  ["hm.lc.saleHow", SALE_HOW_IT_WORKS],
  ["hm.lc.assist", ASSISTANCE_ANIMALS_LINE],
  ["hm.lc.wire", "Never wire money from a message. Call your title company at a number you looked up yourself."],
  ["hm.corr.back", "Taken back by the landlord: {why}"],
  ["hm.corr.edit", "Changed from {amount} on {when}: {why}"],
  ["hm.fee.none", "No late fee."],
  ["hm.fee.next", "Late fee {amount} if rent is still open the day after it's due."],
  ["hm.fee.one", "Late fee {amount} if rent is still open more than 1 day after the due date."],
  ["hm.fee.days", "Late fee {amount} if rent is still open more than {n} days after the due date."],
  ["hm.fee.warn", "That late fee is more than 10% of the rent. A late fee must be reasonable; a court can refuse one that isn't."],
  ["hm.addr.sees", "Your landlord can see this address."],
  ["hm.addr.onEnd", "Your landlord sees it on {when}, when the lease ends."],
  ["hm.addr.leaveOrEnd", "Your landlord sees it once you end the tenancy here, or after the lease ends {when}."],
  ["hm.addr.leave", "Your landlord sees it once you end the tenancy here."],
  ["hm.lc.expired", "Expired, renew to show it again"],
  ["hm.lc.studio", "Studio"],
  ["hm.lc.bed", "1 bed"],
  ["hm.lc.beds", "{n} beds"],
  ["hm.lc.bath", "1 bath"],
  ["hm.lc.baths", "{n} baths"],
  ["hm.lc.sqft", "{n} sq ft"],
  ["hm.lc.now", "Available now"],
  ["hm.lc.from", "Available {when}"],
  ["hm.lc.months", "{n} months"],
  ["hm.lc.monthsTo", "{a} to {b} months"],
  ["hm.lc.atLeast", "At least {n} months"],
  ["hm.lc.upTo", "Up to {n} months"],
  ["hm.lc.ask", "Ask the owner"],
]) as Record<HomesTableKey, string>;
