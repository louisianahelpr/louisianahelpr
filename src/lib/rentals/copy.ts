import { typedCents } from "@/lib/moneyInput";
import type { JobCategory } from "@/lib/jobCategories";
import { wordInLang } from "@/lib/i18n/inLang";
import { getPublicSiteUrl } from "@/lib/authRedirects";
import { RENTALS_ERROR_COPY } from "./errorCopy";

export { RENTALS_ERROR_COPY };

/**
 * Rentals S1 (docs/specs/landlord-hub-prep.md, maintenance requests): the
 * words and fixed choices the screens use. Pure, no I/O. The RPC refusal
 * words are in ./errorCopy.ts (kept off the signed-in-shared chunk).
 */

/**
 * A Rentals RPC refusal already turned into words at its call site
 * (rpcErrorMessage, RPC_ERROR_COPY in src/lib/lifecycleErrors.ts). `cause` is
 * the original Supabase error; with no mapped words the message stays the raw
 * code, which rentalsErrorMessage maps below.
 */
export class RentalsCopyError extends Error {
  readonly worded: boolean;
  /** The app's own words for this refusal (null when none were mapped). Read by rentalsErrorMessage. */
  readonly words: string | null;
  constructor(words: string | null, readonly cause: unknown) {
    super(words ?? (cause && typeof cause === "object" && "message" in cause ? String((cause as { message: unknown }).message) : "error"));
    this.name = "RentalsCopyError";
    this.worded = words != null;
    this.words = words;
  }
}

/** Shown when a refusal has no mapped words: says what to do next (toastCopy.test.ts "no vague failure"). */
export const RENTALS_FALLBACK_COPY = "Couldn’t do that just now. Check your connection and try again.";

/** The server RAISEs the code as the error MESSAGE; show it in plain words. */
export function rentalsErrorMessage(err: unknown): string {
  const raw = err instanceof RentalsCopyError ? err.cause : err;
  const code = raw && typeof raw === "object" && "message" in raw ? String((raw as { message: unknown }).message).trim() : "";
  const known = RENTALS_ERROR_COPY[code];
  const own = err instanceof RentalsCopyError ? err.words : null;
  // HOM-33: the Spanish is by the server's code. Words written at the call site (a photo type, say) stay as they are.
  if (own != null && own !== known) return own;
  return known ? wordInLang(`hm.err.${code}`, known) : wordInLang("hm.err.fallback", RENTALS_FALLBACK_COPY);
}

/**
 * Maintenance categories. `jobCategory` is the job_category the drafted job
 * gets (a prefill: the landlord can change it on Post a Job). Plumbing,
 * electrical and HVAC draft into their trade categories (roadmap T1, landed
 * with trades), so Post a Job offers "Licensed pros only" (CREDENTIAL_TIER_CATEGORIES, Q43;
 * the licence heads-up was removed, owner 2026-10-21).
 * Still Handyman, deliberately: "Roof or ceiling leak" (a ceiling leak is as
 * often plumbing as roofing) and "Appliances" (appliance_repair is sales-tax
 * EXEMPT pending the owner's Q1831 while handyman is taxed; drafting it into
 * appliance_repair would drop tax on a likely-taxable repair before she rules).
 */
export const MAINTENANCE_CATEGORIES: ReadonlyArray<{ value: string; label: string; jobCategory: JobCategory }> = [
  { value: "plumbing", label: "Plumbing (leaks, drains, toilets)", jobCategory: "plumbing" },
  { value: "electrical", label: "Electrical (outlets, lights, breakers)", jobCategory: "electrical" },
  { value: "hvac", label: "Heating or air conditioning", jobCategory: "hvac" },
  { value: "appliance", label: "Appliances", jobCategory: "handyman" },
  { value: "repairs", label: "Doors, windows, walls, other repairs", jobCategory: "handyman" },
  { value: "roof", label: "Roof or ceiling leak", jobCategory: "handyman" },
  { value: "pests", label: "Pests", jobCategory: "other" },
  { value: "yard", label: "Yard and outside", jobCategory: "yard_work" },
  { value: "cleaning", label: "Cleaning", jobCategory: "cleaning" },
  { value: "other", label: "Something else", jobCategory: "other" },
];

export function maintenanceCategory(value: string) {
  return MAINTENANCE_CATEGORIES.find((c) => c.value === value) ?? MAINTENANCE_CATEGORIES[MAINTENANCE_CATEGORIES.length - 1];
}

/** The category in the reader's language (the table above stays the English: Post a Job drafts from it). */
export const categoryLabel = (value: string): string => {
  const c = maintenanceCategory(value);
  return wordInLang(`hm.cat.${c.value}`, c.label);
};

export type Urgency = "emergency" | "soon" | "whenever";

export const URGENCY_LABEL: Record<Urgency, string> = {
  emergency: "Emergency (danger or damage right now)",
  soon: "Soon (in the next few days)",
  whenever: "Whenever (not urgent)",
};
export const urgencyLabel = (u: string): string => (u in URGENCY_LABEL ? wordInLang(`hm.urg.${u}`, URGENCY_LABEL[u as Urgency]) : u);

/**
 * Q40 (owner): an emergency first tells the tenant to call 911 or their
 * utility, THEN alerts the landlord. The app never sends a Helpr on its own.
 */
export const EMERGENCY_STEPS: readonly string[] = [
  "If anyone is in danger, there's a fire, or you smell gas: leave and call 911 now.",
  "Gas smell: leave the home, then call your gas company's emergency line from outside.",
  "Sparks, burning smell or a power line down: call 911 and your power company.",
  "Flooding or a burst pipe: shut off the main water valve if you can do it safely.",
  "Sewage backing up: stop using water and call your landlord's emergency number if you have one.",
];
/** The same steps in the reader's language. */
export const emergencySteps = (): string[] => EMERGENCY_STEPS.map((s, i) => wordInLang(`hm.em.s${i + 1}`, s));

export type DeclineReason = "handle_myself" | "not_my_responsibility" | "already_scheduled" | "other";

/** Q46: the landlord must pick a reason the tenant sees. */
export const DECLINE_REASON_LABEL: Record<DeclineReason, string> = {
  handle_myself: "I'll handle it myself",
  not_my_responsibility: "Not my responsibility under the lease",
  already_scheduled: "Already scheduled",
  other: "Other (explain)",
};

export const declineReasonLabel = (k: string): string =>
  k in DECLINE_REASON_LABEL ? wordInLang(`hm.no.${k}`, DECLINE_REASON_LABEL[k as DeclineReason]) : k;

export type HomeSide = "landlord" | "tenant";
/** HOM-45: a repair's state in words for the person reading it, never for an outsider. */
export const REQUEST_STATUS_LABEL: Record<HomeSide, Record<string, string>> = {
  landlord: {
    submitted: "Waiting for you",
    approved: "Approved",
    landlord_handling: "You're taking care of it",
    declined: "You said no",
    withdrawn: "Your tenant took it back",
    done: "Done",
  },
  tenant: {
    submitted: "Waiting for your landlord",
    approved: "Approved",
    landlord_handling: "Your landlord is taking care of it",
    declined: "Turned down",
    withdrawn: "You took it back",
    done: "Done",
  },
};
export const FIXED_LABEL: Record<HomeSide, { yes: string; no: string }> = {
  landlord: { yes: "Your tenant says it's fixed", no: "Your tenant says it isn't fixed" },
  tenant: { yes: "You said it's fixed", no: "You said it isn't fixed" },
};
/** The one line for a repair: the tenant's answer once there is one, else its state. */
export function requestStatusLabel(r: { status: string; tenant_says_fixed: boolean | null }, side: HomeSide): string {
  if (r.tenant_says_fixed != null && r.status !== "withdrawn" && r.status !== "declined") {
    const a = r.tenant_says_fixed ? "yes" : "no";
    return wordInLang(`hm.fixed.${side}.${a}`, FIXED_LABEL[side][a]);
  }
  const en = REQUEST_STATUS_LABEL[side][r.status];
  return en ? wordInLang(`hm.st.${side}.${r.status}`, en) : r.status;
}

export const OWNERSHIP_STATUS_LABEL: Record<string, string> = {
  needs_proof: "Add ownership proof",
  pending_review: "Proof waiting for review",
  // Owner decision 2026-10-17: never which admin; the landlord sees the company.
  approved: "Approved by Louisiana Helpr",
  rejected: "Proof not accepted",
};
export const ownershipStatusLabel = (s: string): string => (s in OWNERSHIP_STATUS_LABEL ? wordInLang(`hm.own.${s}`, OWNERSHIP_STATUS_LABEL[s]) : s);

/** "Oak Street duplex, B". A house's one unit called Main adds nothing. */
export const homeName = (label: string, unit: string | null | undefined): string => (unit && unit !== "Main" ? `${label}, ${unit}` : label);

/**
 * The link a landlord shares with a tenant. Always the public site's address, never this page's own: inside the iPhone
 * app that is capacitor://localhost, which opens nothing on the tenant's phone (HOM-01).
 */
export function inviteUrl(token: string): string {
  return `${getPublicSiteUrl()}/rentals/invite/${token}`;
}

/** Dollars typed by a landlord -> cents, or null when blank/invalid. Pure. */
export function dollarsToCents(input: string): number | null {
  return typedCents(input);
}
