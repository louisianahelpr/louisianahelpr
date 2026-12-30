/**
 * Homes -> Rent listings: the fixed choices and their words. Pure, no I/O.
 * Every list here mirrors a CHECK in 20261019043000_rentals_listings.sql
 * (src/test/rentalsListingCopy.test.ts pins both ways). There is no choice
 * about WHO may live in a home (fair housing, spec 6a): only facts about it.
 * The tables stay in English; `labels()` and the line helpers give a Spanish
 * reader the Spanish (esHomesTables.ts, hm.lc.*).
 */
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";

export const RENT_FREQUENCY_LABEL: Record<string, string> = { monthly: "month", biweekly: "2 weeks", weekly: "week" };

export const PETS_LABEL: Record<string, string> = {
  none: "No pets",
  cats: "Cats OK",
  dogs: "Dogs OK",
  cats_dogs: "Cats and dogs OK",
  ask: "Ask about pets",
};

/** Q62: assistance animals are not pets; a "No pets" home says so on its page. */
export const ASSISTANCE_ANIMALS_LINE = "Assistance animals are welcome. They are not pets, and no pet fee applies.";

export const PARKING_LABEL: Record<string, string> = {
  none: "No parking",
  street: "Street parking",
  driveway: "Driveway",
  garage: "Garage",
  lot: "Parking lot",
};

export const UTILITY_LABEL: Record<string, string> = {
  water: "Water",
  sewer: "Sewer",
  trash: "Trash",
  electricity: "Electricity",
  gas: "Gas",
  internet: "Internet",
  lawn_care: "Lawn care",
};

/** Q63: facts about the home's access, never about a person. */
export const ACCESSIBILITY_LABEL: Record<string, string> = {
  step_free_entrance: "Step-free entrance",
  ground_floor: "Ground floor",
  elevator: "Elevator",
  wide_doorways: "Wide doorways",
  roll_in_shower: "Roll-in shower",
  grab_bars: "Grab bars",
  accessible_parking: "Accessible parking",
};

/** Q61: Yes or Ask, never No. */
export const VOUCHERS_LABEL: Record<string, string> = { yes: "Housing vouchers accepted", ask: "Ask about housing vouchers" };

const LISTING_STATUS_LABEL: Record<string, string> = {
  draft: "Draft, not showing",
  live: "Showing",
  paused: "Paused, not showing",
  leased: "Rented",
  sold: "Sold",
  removed: "Removed",
};

/** What the word check can answer (rentals_listing_wording_flags, homes_sale_wording_flags): each phrase under its own key. */
const WORDING_FLAG_LABEL: Record<string, string> = {
  no_kids: "no kids",
  adults_only: "adults only",
  no_families: "no families",
  singles_only: "singles only",
  couples_only: "couples only",
  perfect_for: "perfect for",
  mature: "mature",
  seniors_only: "seniors only",
  men_or_women_only: "men or women only",
  religion: "religion",
  race_or_origin: "race or origin",
  citizens_only: "citizens only",
  english_only: "english only",
  no_disabilities: "no disabilities",
  no_vouchers: "no vouchers",
  no_military: "no military",
  hairstyle: "hairstyle",
  no_pregnant: "no pregnant",
  or_best_offer: "or best offer",
  negotiable: "negotiable",
  make_an_offer: "make an offer",
};

/** Every table above with the short name its Spanish keys carry (hm.lc.<name>.<value>). */
export const LISTING_TABLES = {
  flag: WORDING_FLAG_LABEL,
  every: RENT_FREQUENCY_LABEL,
  pets: PETS_LABEL,
  parking: PARKING_LABEL,
  util: UTILITY_LABEL,
  access: ACCESSIBILITY_LABEL,
  vouch: VOUCHERS_LABEL,
  status: LISTING_STATUS_LABEL,
} as const;
/** How many homes one Browse read brings (the default of rentals_browse_listings). */
export const BROWSE_PAGE = 30;

type ListingTable = keyof typeof LISTING_TABLES;

/** One choice in the reader's language. */
export const listingWord = (table: ListingTable, value: string): string =>
  value in LISTING_TABLES[table] ? wordInLang(`hm.lc.${table}.${value}`, LISTING_TABLES[table][value]) : value;
/** A whole table in the reader's language, for a picker. */
/** The phrases a listing has to rewrite, in the reader's language. */
export const wordingFlagWords = (flags: string[]): string =>
  flags.map((f) => { const key = f.replace(/ /g, "_"); return key in WORDING_FLAG_LABEL ? listingWord("flag", key) : f; }).join(", ");

export const listingWords = (table: ListingTable): Record<string, string> =>
  Object.fromEntries(Object.keys(LISTING_TABLES[table]).map((k) => [k, listingWord(table, k)]));

/** A live listing past its 30 days (Q64) is not showing: the landlord renews it. */
export function listingShowing(status: string, expiresAt: string | null, now = Date.now()): boolean {
  return status === "live" && !!expiresAt && new Date(expiresAt).getTime() > now;
}

export function listingStatusLabel(status: string, expiresAt: string | null, now = Date.now()): string {
  if (status === "live" && !listingShowing(status, expiresAt, now)) return wordInLang("hm.lc.expired", "Expired, renew to show it again");
  return listingWord("status", status);
}

export function rentLine(cents: number, frequency: string): string {
  const dollars = (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents % 100 === 0 ? 0 : 2 });
  return `${dollars} / ${listingWord("every", frequency)}`;
}

/** A sale price, whole dollars: "$245,000". */
export function priceLine(cents: number): string {
  return (Number(cents) / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

/**
 * Homes -> Buy, said on every for-sale page (owner 2026-10-18): the owner
 * lists it, nobody takes a commission, and a title company or attorney
 * handles the closing. Never words about offers or negotiating.
 */
export const SALE_HOW_IT_WORKS = "Listed by its verified owner. No commission. A title company or attorney handles the closing.";
export const saleHowItWorks = (): string => wordInLang("hm.lc.saleHow", SALE_HOW_IT_WORKS);
export const assistanceAnimalsLine = (): string => wordInLang("hm.lc.assist", ASSISTANCE_ANIMALS_LINE);

export function bedsBathsLine(beds: number, baths: number): string {
  const b = Number(beds);
  const bedText = b === 0 ? wordInLang("hm.lc.studio", "Studio") : b === 1 ? wordInLang("hm.lc.bed", "1 bed") : wordInLang("hm.lc.beds", "{n} beds", { n: b });
  const ba = Number(baths);
  return `${bedText} · ${ba === 1 ? wordInLang("hm.lc.bath", "1 bath") : wordInLang("hm.lc.baths", "{n} baths", { n: ba })}`;
}

export const sqFtLine = (n: number): string => wordInLang("hm.lc.sqft", "{n} sq ft", { n: Number(n).toLocaleString("en-US") });

/** A card's facts line: "3 beds · 2 baths · 1,450 sq ft" (square feet only when the owner gave them). */
export function factsLine(beds: number, baths: number, sqFt: number | null | undefined): string {
  return `${bedsBathsLine(beds, baths)}${sqFt ? ` · ${sqFtLine(sqFt)}` : ""}`;
}

/** The ISO date (YYYY-MM-DD) as a short Central-time-free date: dates have no time zone. */
export function availableLine(isoDate: string, today = new Date()): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const when = new Date(Date.UTC(y, m - 1, d));
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  if (when.getTime() <= todayUtc) return wordInLang("hm.lc.now", "Available now");
  return wordInLang("hm.lc.from", "Available {when}", {
    when: when.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }),
  });
}

/** How long the lease runs, on the listing page. */
export function leaseLengthLine(min: number | null, max: number | null): string {
  if (min && max) return min === max ? wordInLang("hm.lc.months", "{n} months", { n: min }) : wordInLang("hm.lc.monthsTo", "{a} to {b} months", { a: min, b: max });
  if (min) return wordInLang("hm.lc.atLeast", "At least {n} months", { n: min });
  if (max) return wordInLang("hm.lc.upTo", "Up to {n} months", { n: max });
  return wordInLang("hm.lc.ask", "Ask the owner");
}
