/**
 * The phrases the word check found in a listing, said back to its owner (HOM-12). These are the owner's own words named to
 * them, never copy a renter or buyer reads. src/test/homesAudit1227/fairHousingWords.test.ts holds the table equal to what
 * the server can answer.
 */
import { wordInLang } from "@/lib/i18n/inLang";

/** What the word check can answer (rentals_listing_wording_flags, homes_sale_wording_flags): each phrase under its own key. */
export const WORDING_FLAG_LABEL: Record<string, string> = {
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

/** The phrases a listing has to rewrite, in the reader's language; one this app doesn't know stays as the server wrote it. */
export const wordingFlagWords = (flags: string[]): string =>
  flags
    .map((f) => {
      const key = f.replace(/ /g, "_");
      return key in WORDING_FLAG_LABEL ? wordInLang(`hm.flag.${key}`, WORDING_FLAG_LABEL[key]) : f;
    })
    .join(", ");
