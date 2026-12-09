/**
 * Q2437: what one "Find a Helpr" card says, pure so it can be tested.
 * No rate of any kind (the poster sets the price), no address (the town the
 * member typed, else their parish).
 */
import { wordInLang as w } from "@/lib/i18n/inLang";

/** One row of public.find_helprs. */
export interface DirectoryHelpr {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  skills: string | null;
  town: string | null;
  parish: string | null;
  is_id_verified: boolean | null;
}

/** The get_public_profile_stats columns a card reads. */
export interface DirectoryStats {
  user_id: string;
  review_count: number | null;
  avg_rating: number | string | null;
  completed_jobs_as_helper: number | null;
}

const SHOWN_SKILLS = 4;

/** FTU-0204: "4.8 (3 reviews)" and "5 jobs done" in the reader's language (wordInLang hands English back as given). */
function ratingWords(avg: string, n: number): string {
  const vars = { avg, n };
  const line = n === 1 ? w("pub.helprs.ratingOne", `${avg} (1 review)`, vars) : w("pub.helprs.ratingMany", `${avg} (${n} reviews)`, vars);
  return line.replace("{avg}", avg).replace("{n}", String(n));
}
function jobsDoneWords(n: number): string {
  return (n === 1 ? w("pub.helprs.jobDoneOne", "1 job done", { n }) : w("pub.helprs.jobsDone", `${n} jobs done`, { n })).replace("{n}", String(n));
}

/**
 * FTU-0207: the cards print "Lafayette Parish", but a parish is stored as "Lafayette", so typing it the way the card
 * prints it found nobody. A trailing ", LA" / " Louisiana" and " Parish" come off before the search (find_helprs does
 * the same on the server, 20261209233000).
 */
export function normalizeTownSearch(typed: string): string {
  return typed.trim().replace(/[,\s]+(la|louisiana)\.?$/i, "").replace(/\s+parish$/i, "").trim();
}

export function directoryCardFacts(h: DirectoryHelpr, s: DirectoryStats | undefined) {
  const skills = (h.skills ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const reviews = Number(s?.review_count ?? 0);
  const avg = s?.avg_rating === null || s?.avg_rating === undefined ? null : Number(s.avg_rating);
  const done = Number(s?.completed_jobs_as_helper ?? 0);
  const parish = h.parish?.trim() ? `${h.parish.trim()} Parish` : null;
  return {
    name: h.full_name?.trim() || "A neighbor",
    place: h.town?.trim() || parish,
    // "New" stays the English marker the page tests for; the page shows it in the reader's language (FTU-0204).
    rating: reviews > 0 && avg !== null && Number.isFinite(avg) ? ratingWords(avg.toFixed(1), reviews) : "New",
    // L016 (landing audit 11-09): 28 of 30 cards read "New · 0 jobs done". Zero says nothing "New" did not; it is left out.
    jobsDone: done > 0 ? jobsDoneWords(done) : null,
    skills: skills.slice(0, SHOWN_SKILLS),
    // Exec review 12-07 E8: "+N more" opens the rest of the card's skills, so the card carries them all.
    allSkills: skills,
    moreSkills: Math.max(0, skills.length - SHOWN_SKILLS),
  };
}
