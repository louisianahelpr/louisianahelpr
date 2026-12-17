import { categoryLabels } from "@/components/job-card/activityConstants";
import { formatCategory } from "@/lib/format";
import { wordInLang } from "@/lib/i18n/inLang";
import { jobCategoryGroupOf, JOB_CATEGORY_GROUPS, sentenceCaseLabel } from "@/lib/jobCategoryGroups";

/** A label's words, lower case, plural "s" dropped, joiners ("and", "&") left out: "Pets" and "Pet care" share "pet". */
function stems(label: string): Set<string> {
  return new Set(
    label
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length > 1 && w !== "and")
      .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)),
  );
}

/**
 * The job page's eyebrow: "Home · Cleaning", the group then the category. When the category already says the group
 * ("Yard · Yard work", "Events · Events", "Moving and errands · Moving", "Pets · Pet care", "Auto · Auto & small
 * engine") it is the category alone (audit 2026-10-29 A2-L16). Guard: src/test/jobEyebrowNoRepeat.test.ts.
 */
export function jobEyebrow(category: string): string {
  const label = sentenceCaseLabel(categoryLabels[category] ?? formatCategory(category));
  const id = jobCategoryGroupOf(category);
  const group = !id || id === "other" ? null : JOB_CATEGORY_GROUPS.find((g) => g.id === id)?.label ?? null;
  // Audit 12-1 High #1: the words are the member's language ("Mudanzas", "Hogar · Limpieza"); the repeat check
  // reads the English, so both languages drop the same group.
  const word = wordInLang(`jc.${category}`, label);
  if (!group) return word;
  const own = stems(label);
  return [...stems(group)].some((w) => own.has(w)) ? word : `${wordInLang(`postJob.group.${id}`, group)} · ${word}`;
}

/**
 * V-143 (visual audit 12-3): from these statuses on, the job page's When row is the PLAN and reads "Scheduled for"
 * ("Finished 3:36 PM" under "When 6:00 PM" read as an error; an early finish is a fact).
 */
export const WHEN_IS_PLAN_STATUSES: ReadonlySet<string> = new Set(["in_progress", "completed", "revision_requested", "disputed", "paid"]);
