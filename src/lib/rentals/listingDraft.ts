/**
 * What a landlord typed in a listing editor -> what the server saves, and what is wrong with each box (HOM-07). The
 * limits are the table's own CHECKs (20261019043000, 20261019061241; src/test/homesAudit1227/browse.test.tsx holds them
 * equal). A number is read once, with the app's one reader: what can't be read is an error under its own box, never a 0
 * and never a different number.
 */
import { plainAmount, typedCents } from "@/lib/moneyInput";
import type { MsgKey } from "@/lib/i18n/en";
import type { ListingFields, RentalListing, SaleListingFields } from "./listings";

export const LISTING_LIMITS = {
  headline: [5, 80],
  rent_cents: [5_000, 5_000_000],
  deposit_cents: [0, 5_000_000],
  sq_ft: [100, 20_000],
  lease_months: [1, 36],
  sale_price_cents: [1_000_000, 10_000_000_000],
  lot_sq_ft: [100, 50_000_000],
  year_built: [1700, 2100],
} as const;

type BoxError ={ key: MsgKey; vars?: Record<string, string | number> };
export type BoxErrors = Record<string, BoxError>;

const say = (key: string, vars?: BoxError["vars"]): BoxError => ({ key: key as MsgKey, vars });
const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US")}`;
const within = (n: number, [lo, hi]: readonly [number, number]) => n >= lo && n <= hi;

/** "1,450", "1450" or "1450 sq ft" is 1450; a blank is null; anything else is not a whole number (NaN). */
function wholeTyped(v: string): number | null {
  const s = v.replace(/\s*(sq\.?\s*ft\.?|pies²?|months?|meses|mes)\s*$/i, "").trim();
  if (s === "") return null;
  const n = plainAmount(s);
  return n !== null && Number.isInteger(Number(n)) ? Number(n) : Number.NaN;
}
function wholeError(v: string, limits: readonly [number, number]): BoxError | null {
  const n = wholeTyped(v);
  return n === null || within(n, limits) ? null : say("hm.le.bad.number", { lo: limits[0].toLocaleString("en-US"), hi: limits[1].toLocaleString("en-US") });
}
function moneyError(v: string, limits: readonly [number, number], needed: boolean): BoxError | null {
  if (v.trim() === "") return needed ? say("hm.le.bad.needed") : null;
  const cents = typedCents(v);
  if (cents === null) return say("hm.le.bad.money");
  return within(cents, limits) ? null : say("hm.le.bad.range", { lo: dollars(limits[0]), hi: dollars(limits[1]) });
}
function headlineError(v: string): BoxError | null {
  return within(v.trim().length, LISTING_LIMITS.headline) ? null : say("hm.le.bad.headline");
}
const only = (all: Record<string, BoxError | null>): BoxErrors => Object.fromEntries(Object.entries(all).filter((e): e is [string, BoxError] => e[1] !== null));

export type RentDraft = Omit<ListingFields, "rent_cents" | "deposit_cents" | "beds" | "baths" | "sq_ft" | "lease_months_min" | "lease_months_max"> & {
  rent: string;
  deposit: string;
  beds: string;
  baths: string;
  sq_ft: string;
  lease_min: string;
  lease_max: string;
};

export const EMPTY_RENT: RentDraft = {
  headline: "", description: "", rent: "", rent_frequency: "monthly", deposit: "", beds: "1", baths: "1", sq_ft: "", available_on: "",
  lease_min: "", lease_max: "", pets: "ask", pet_rules: "", parking: "none", utilities_included: [], accepts_vouchers: "ask", accessibility: [],
};

const typed = (n: number | null) => (n == null ? "" : String(n));

export function rentDraftOf(l: RentalListing): RentDraft {
  return {
    headline: l.headline,
    description: l.description,
    rent: l.rent_cents == null ? "" : String(l.rent_cents / 100),
    rent_frequency: l.rent_frequency as RentDraft["rent_frequency"],
    deposit: l.deposit_cents == null ? "" : String(l.deposit_cents / 100),
    beds: String(Number(l.beds)),
    baths: String(Number(l.baths)),
    sq_ft: typed(l.sq_ft),
    available_on: l.available_on ?? "",
    lease_min: typed(l.lease_months_min),
    lease_max: typed(l.lease_months_max),
    pets: l.pets as RentDraft["pets"],
    pet_rules: l.pet_rules,
    parking: l.parking as RentDraft["parking"],
    utilities_included: l.utilities_included,
    accepts_vouchers: l.accepts_vouchers as RentDraft["accepts_vouchers"],
    accessibility: l.accessibility,
  };
}

export function rentDraftErrors(d: RentDraft): BoxErrors {
  const min = wholeTyped(d.lease_min);
  const max = wholeTyped(d.lease_max);
  return only({
    headline: headlineError(d.headline),
    rent: moneyError(d.rent, LISTING_LIMITS.rent_cents, true),
    deposit: moneyError(d.deposit, LISTING_LIMITS.deposit_cents, false),
    sq_ft: wholeError(d.sq_ft, LISTING_LIMITS.sq_ft),
    available_on: d.available_on === "" ? say("hm.le.bad.day") : null,
    lease_min: wholeError(d.lease_min, LISTING_LIMITS.lease_months),
    lease_max: wholeError(d.lease_max, LISTING_LIMITS.lease_months)
      ?? (min !== null && max !== null && max < min ? say("hm.le.bad.longest") : null),
  });
}

/** Only for a draft rentDraftErrors has nothing to say about. */
export function rentFields(d: RentDraft): ListingFields {
  return {
    headline: d.headline.trim(),
    description: d.description.trim(),
    rent_cents: typedCents(d.rent) as number,
    rent_frequency: d.rent_frequency,
    deposit_cents: d.deposit.trim() === "" ? null : typedCents(d.deposit),
    beds: Number(d.beds),
    baths: Number(d.baths),
    sq_ft: wholeTyped(d.sq_ft),
    available_on: d.available_on,
    lease_months_min: wholeTyped(d.lease_min),
    lease_months_max: wholeTyped(d.lease_max),
    pets: d.pets,
    pet_rules: d.pet_rules.trim(),
    parking: d.parking,
    utilities_included: d.utilities_included,
    accepts_vouchers: d.accepts_vouchers,
    accessibility: d.accessibility,
  };
}

export interface SaleDraft {
  headline: string;
  description: string;
  price: string;
  beds: string;
  baths: string;
  sq_ft: string;
  lot_sq_ft: string;
  year_built: string;
  parking: SaleListingFields["parking"];
  accessibility: string[];
}

export const EMPTY_SALE: SaleDraft = {
  headline: "", description: "", price: "", beds: "3", baths: "2", sq_ft: "", lot_sq_ft: "", year_built: "", parking: "driveway", accessibility: [],
};

export function saleDraftOf(l: RentalListing): SaleDraft {
  return {
    headline: l.headline,
    description: l.description,
    price: l.sale_price_cents == null ? "" : String(Number(l.sale_price_cents) / 100),
    beds: String(Number(l.beds)),
    baths: String(Number(l.baths)),
    sq_ft: typed(l.sq_ft),
    lot_sq_ft: typed(l.lot_sq_ft),
    year_built: typed(l.year_built),
    parking: l.parking as SaleDraft["parking"],
    accessibility: l.accessibility,
  };
}

export function saleDraftErrors(d: SaleDraft): BoxErrors {
  const year = d.year_built.trim();
  return only({
    headline: headlineError(d.headline),
    price: moneyError(d.price, LISTING_LIMITS.sale_price_cents, true),
    sq_ft: wholeError(d.sq_ft, LISTING_LIMITS.sq_ft),
    lot_sq_ft: wholeError(d.lot_sq_ft, LISTING_LIMITS.lot_sq_ft),
    year_built: year === "" || (/^\d{4}$/.test(year) && within(Number(year), LISTING_LIMITS.year_built)) ? null : say("hm.le.bad.year"),
  });
}

/** Only for a draft saleDraftErrors has nothing to say about. */
export function saleFields(d: SaleDraft): SaleListingFields {
  return {
    headline: d.headline.trim(),
    description: d.description.trim(),
    sale_price_cents: typedCents(d.price) as number,
    beds: Number(d.beds),
    baths: Number(d.baths),
    sq_ft: wholeTyped(d.sq_ft),
    lot_sq_ft: wholeTyped(d.lot_sq_ft),
    year_built: d.year_built.trim() === "" ? null : Number(d.year_built),
    parking: d.parking,
    accessibility: d.accessibility,
  };
}
