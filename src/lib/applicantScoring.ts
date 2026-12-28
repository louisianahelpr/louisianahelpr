// The set of tiers that get Priority Placement is asked of the shared perk
// matrix, never listed here. Imported straight from `_shared` (which depends on
// nothing) rather than through `@/lib/subscriptionTiers`, to keep this module
// free of the storefront's copy/price imports.
import { TIER_ORDER, hasPerk, tierRank } from "../../supabase/functions/_shared/tierPerks";

export interface ApplicantScore {
  userId: string;
  /**
   * QUALITY ONLY — ratings, history, credentials, proximity, trust graph.
   * Never contains a paid signal. This is what the "Helpr Recommended" badge
   * is allowed to read, and what a poster is shown as the reason to hire.
   */
  score: number;
  signals: string[]; // human-readable trust signals for the card
  /** Points added by Priority Placement. 0 for free/Basic/unknown/expired. */
  priorityBoost: number;
  /** `score + priorityBoost` — the ORDER of the list, and nothing else. */
  rankScore: number;
}

export interface ApplicantData {
  userId: string;
  avgRating: number | null;
  reviewCount: number;
  completedJobs: number;
  repeatHirePercent: number | null; // 0-100
  onTimePercent: number | null;     // 0-100
  credentialTier: number;           // 0-3 from helper_credentials
  /**
   * Proximity BAND rank: 1 = under 5 mi, 2 = 5-15, 3 = 15-30, 4 = 30+.
   * null when the applicant has no precise location on file (they declined
   * the permission), which is not the same as "far away" and scores nothing
   * either way.
   *
   * A rank, not a distance, all the way from the database: several exact
   * distances trilaterate to a home address, so no client-visible surface
   * carries one. See migration 20260907051731.
   */
  distanceBandRank: number | null;
  responseTimeMinutes: number | null;
  neighborCount: number;            // how many nearby addresses hired them (trust graph)
  /**
   * The applicant's ACTIVE membership tier, for the Priority Placement perk.
   * Must already have expiry folded in — `get_safe_profiles` does that in SQL
   * as of migration 20260901022522, so the raw field off that RPC is safe.
   * Omit or pass null to score with no placement bump at all.
   */
  priorityTier?: string | null;
}

/**
 * PRIORITY PLACEMENT — a BOUNDED boost, never an override.
 *
 * TIER_PERK_MATRIX grants "Priority Placement" to Pro and up ("application
 * floated higher in the poster's list"), and until now the app charged for it
 * and delivered nothing: useApplicantsState sorted the enriched applicants by
 * tier, and useApplicantComparison immediately re-sorted the same array by
 * scoreApplicant(), which takes no tier input. The tier sort was computed and
 * thrown away on every render.
 *
 * The fix has to answer "how much should money move a hiring decision?", and
 * the poster's interest settles it. A poster opens this list to find the best
 * person for their job. A tier that can outrank genuine quality does two bad
 * things at once: it sends the poster a worse helper, and it makes the perk
 * self-defeating, because a marketplace that surfaces worse helpers is worth
 * less to the helpers paying for placement. So the boost is capped BELOW the
 * smallest single quality increment the scorer can award:
 *
 *   one credential rung (unlicensed → licensed)     2.5 pts
 *   0 → 1 completed job                             4.5 pts
 *   a 0.3★ rating gap (4.6★ vs 4.9★)                2.1 pts
 *   PRIORITY_PLACEMENT_MAX_POINTS (Elite)           2.0 pts   ← strictly less
 *
 * on a scale whose maximum is 100. The consequence, stated plainly: the boost
 * decides between applicants who are genuinely close — which in this
 * marketplace is most of them, since new helpers arrive with no reviews and no
 * history and score identically — and it CANNOT lift a paying helper over one
 * who is measurably better. `applicantScoring.test.ts` pins that inequality so
 * a later "make the perk feel stronger" cannot quietly turn it into an
 * override.
 *
 * The boost also never touches `score`: the "Helpr Recommended" badge and the
 * signals on the card stay purely earned. Money can nudge the ORDER; it cannot
 * buy the endorsement.
 */
export const PRIORITY_PLACEMENT_MAX_POINTS = 2;

/**
 * Placement points for an ACTIVE tier.
 *
 * WHO gets points is asked of `hasPerk(tier, "priorityPlacement")`, never of a
 * tier list. It was `elite → full, pro → half, everything else → 0`, which
 * silently scored Plus at ZERO even though TIER_PERKS.plus.priorityPlacement
 * is true and the storefront sells Plus as "everything in Pro" (CC-019). Basic
 * still scores 0 because Basic genuinely does not include the perk — that now
 * follows from the matrix rather than from this function remembering it, as do
 * free, null, an expired tier already resolved to null upstream, and any
 * unrecognised string including the retired 'business'.
 *
 * HOW MANY points is a ladder position: the top tier gets the full boost and
 * every other entitled tier gets half, so a new rung between Pro and Elite
 * cannot accidentally outrank Elite.
 */
export function priorityPlacementPoints(tier: string | null | undefined): number {
  if (!hasPerk(tier, "priorityPlacement")) return 0;
  const topTier = TIER_ORDER[TIER_ORDER.length - 1];
  return tierRank(tier) >= tierRank(topTier)
    ? PRIORITY_PLACEMENT_MAX_POINTS
    : PRIORITY_PLACEMENT_MAX_POINTS / 2;
}

/** JPO-17: what "Helpr Recommended" needs behind it: this many finished jobs, or this many reviews. */
const RECOMMEND_MIN_EARNED = 3;
/** ...and this many points over the next applicant, so it is never a coin toss between two who are about the same. */
const RECOMMEND_LEAD_POINTS = 3;

/**
 * JPO-17 (audit 12-27): the one applicant the app may recommend, or null for nobody. The badge used to go to whoever
 * scored highest, and 0 beat nothing, so the first of three people with no jobs and no reviews wore it: the app
 * vouching for a stranger it knows nothing about. It takes something earned here, and being clearly ahead.
 */
export function recommendedApplicantId(rows: ReadonlyArray<{ id: string; score: number; completedJobs: number; reviewCount: number }>): string | null {
  if (rows.length < 2) return null;
  const [top, next] = [...rows].sort((a, b) => b.score - a.score);
  const earned = top.completedJobs >= RECOMMEND_MIN_EARNED || top.reviewCount >= RECOMMEND_MIN_EARNED;
  return earned && top.score - next.score >= RECOMMEND_LEAD_POINTS ? top.id : null;
}

export function scoreApplicant(a: ApplicantData): ApplicantScore {
  let score = 0;
  const signals: string[] = [];

  // Rating (0–5 → 0–35 pts)
  if (a.avgRating && a.reviewCount >= 3) {
    score += (a.avgRating / 5) * 35;
    if (a.avgRating >= 4.8) signals.push(`${a.avgRating.toFixed(1)}★`);
  }

  // Completed jobs (logarithmic, up to 20 pts)
  if (a.completedJobs > 0) {
    score += Math.min(20, Math.log10(a.completedJobs + 1) * 15);
    if (a.completedJobs >= 10) signals.push(`${a.completedJobs} job${a.completedJobs === 1 ? "" : "s"}`);
  }

  // Repeat hire % (up to 15 pts)
  if (a.repeatHirePercent != null) {
    score += (a.repeatHirePercent / 100) * 15;
    if (a.repeatHirePercent >= 50) signals.push(`${a.repeatHirePercent}% repeat hire`);
  }

  // On-time % (up to 10 pts)
  if (a.onTimePercent != null) {
    score += (a.onTimePercent / 100) * 10;
    if (a.onTimePercent >= 90) signals.push("On time");
  }

  // Credential tier (0–10 pts)
  score += a.credentialTier * 2.5;
  if (a.credentialTier >= 2) signals.push("Licensed");
  if (a.credentialTier >= 3) signals.push("Insured");

  // Proximity (closer = better, up to 5 pts). Stepped, because the input is
  // a band — there is no distance to decay smoothly over, by design.
  if (a.distanceBandRank != null) {
    score += [5, 3, 1, 0][a.distanceBandRank - 1] ?? 0;
  }

  // Neighbor trust (up to 5 pts)
  if (a.neighborCount > 0) {
    score += Math.min(5, a.neighborCount * 1.5);
    signals.push(`${a.neighborCount} neighbor${a.neighborCount > 1 ? "s" : ""} hired them`);
  }

  // Applied LAST and kept in its own field, so `score` remains the earned
  // number every other surface reads.
  const priorityBoost = priorityPlacementPoints(a.priorityTier);

  return { userId: a.userId, score, signals, priorityBoost, rankScore: score + priorityBoost };
}
