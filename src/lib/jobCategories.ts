import type { Database } from "@/integrations/supabase/types";
import { formatCategory } from "./format";

/**
 * THE canonical job-category table: value → label → display order.
 *
 * Every surface that lists or labels a category (post-a-job picker, browse
 * filter chips, the map popup, admin, saved searches) reads from here. It
 * used to be four hand-maintained copies, which had drifted three ways:
 * different order, `storm_prep` rendering as "Storm prep" when filtering but
 * "Storm" when posting, and the browse filter offering categories the poster
 * couldn't select.
 *
 * ORDER is the post-a-job popularity order (most-requested first, "Other"
 * last as the escape hatch) — deliberate, and now shared everywhere.
 *
 * VALUES are the `job_category` Postgres enum and are fixed; this is a
 * presentation-layer table only. `JobCategory` is typed off the generated
 * enum so adding/removing a DB value fails the build here first.
 */
export type JobCategory = Database["public"]["Enums"]["job_category"];

/** Sentence case, the one label source for every category name (spec v2; audit #21, 2026-10-21). */
export const JOB_CATEGORY_LABELS: Record<JobCategory, string> = {
  cleaning: "Cleaning",
  yard_work: "Yard work",
  handyman: "Handyman",
  moving: "Moving",
  errands: "Errands",
  // "Sell it for me" (owner 2026-10-19): a Helpr photographs and lists a
  // seller's Declutter items with them, in person. Untaxed like errands.
  // V-171 (audit 12-21): it read "Declutter help", which only means something to a member who knows Declutter.
  declutter_help: "Clearing out stuff",
  delivery: "Delivery",
  pet_care: "Pet care",
  assembly: "Assembly",
  painting: "Painting",
  storm_prep: "Storm prep",
  events: "Events",
  // Trades (owner decision T1, 2026-10-14): every common trade gets its own
  // category, and "Other" stays last as the escape hatch for anything else.
  electrical: "Electrical",
  plumbing: "Plumbing",
  hvac: "HVAC",
  roofing: "Roofing",
  welding: "Welding",
  carpentry: "Carpentry",
  auto_repair: "Auto & small engine",
  appliance_repair: "Appliance repair",
  flooring: "Flooring & tile",
  concrete_masonry: "Concrete & masonry",
  fencing: "Fencing",
  pressure_washing: "Pressure washing",
  other: "Other",
};

/** Canonical ordered value list. */
export const JOB_CATEGORY_VALUES = Object.keys(JOB_CATEGORY_LABELS) as JobCategory[];

/** Canonical ordered `{ value, label }` list for pickers and chip rows. */
export const JOB_CATEGORIES: ReadonlyArray<{ value: JobCategory; label: string }> =
  JOB_CATEGORY_VALUES.map((value) => ({ value, label: JOB_CATEGORY_LABELS[value] }));

/**
 * The wording a category's SKILL chip uses on the profile editor (saved into
 * profiles.skills). "Moving" and "Events" get a nudge ("Moving help" / "Event
 * Help") since they describe a skill offered, not a job being posted. "Declutter
 * help" stays the SAVED word (members already have it in profiles.skills, find_helprs
 * and ?skill= links match on it); skillWords() below is how it reads. Mirrored
 * by supabase/functions/_shared/categorySkillMatch.ts SKILL_CHIP_LABELS, which
 * job-match scoring reads (Q1832; src/test/edge/instant-job-match.test.ts).
 */
export function skillChipLabel(value: JobCategory): string {
  return value === "moving" ? "Moving help" : value === "events" ? "Event help" : value === "declutter_help" ? "Declutter help" : JOB_CATEGORY_LABELS[value];
}

/** V-171: saved skills text (one skill or the whole comma line) in the words the app shows. Never save the result. */
export function skillWords(saved: string): string {
  return saved.replace(/\bdeclutter help\b/gi, JOB_CATEGORY_LABELS.declutter_help);
}

/**
 * The categories whose shown name contains the typed search (case-insensitive), so Browse's search finds a job by
 * the category it sits under, not only by its title and description (audit 2026-10-28 A2-C22: "yard" found nothing
 * though the job was under "Yard work"). The list (useDashboardFilters) and its server count (useDashboardJobsCount)
 * both read this one helper, so they agree. Guard: src/test/browseSearchMatchesCategory.test.ts.
 */
export function categoriesMatchingSearch(query: string): JobCategory[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return JOB_CATEGORY_VALUES.filter((c) => JOB_CATEGORY_LABELS[c].toLowerCase().includes(q) || skillChipLabel(c).toLowerCase().includes(q));
}

/** Label for a category value, falling back to the raw value. */
export function jobCategoryLabel(value: string): string {
  return JOB_CATEGORY_LABELS[value as JobCategory] ?? formatCategory(value);
}
