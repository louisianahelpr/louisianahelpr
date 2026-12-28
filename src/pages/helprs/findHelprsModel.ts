import { wordInLang as w } from "@/lib/i18n/inLang";
/**
 * Q2437: what one "Find a Helpr" card says, pure so it can be tested.
 * No rate of any kind (the poster sets the price), no address (the town the
 * member typed, else their parish).
 */

/** One row of public.find_helprs. */
export interface DirectoryHelpr {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  skills: string | null;
  town: string | null;
  parish: string | null;
  is_id_verified: boolean | null;
  /** FTU-0231: the member's /u handle (handle_for_user), null when the public page would not open. */
  handle?: string | null;
}

/** GRO-14: a member with no name on file read "A neighbor", which nobody can judge or hire: they are left out of the lists. */
export function namedHelprs(list: DirectoryHelpr[]): DirectoryHelpr[] {
  return list.filter((h) => !!h.full_name?.trim());
}

/** FTU-0231: straight to /u/<handle> (one read), else the /user/<id> forward as before. */
export function directoryProfilePath(h: Pick<DirectoryHelpr, "user_id" | "handle">, fallback: (id: string) => string): string {
  return h.handle ? `/u/${encodeURIComponent(h.handle)}` : fallback(h.user_id);
}

/** The get_public_profile_stats columns a card reads. */
export interface DirectoryStats {
  user_id: string;
  review_count: number | null;
  avg_rating: number | string | null;
  completed_jobs_as_helper: number | null;
}

const SHOWN_SKILLS = 4;

export function directoryCardFacts(h: DirectoryHelpr, s: DirectoryStats | undefined) {
  const skills = (h.skills ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const reviews = Number(s?.review_count ?? 0);
  const avg = s?.avg_rating === null || s?.avg_rating === undefined ? null : Number(s.avg_rating);
  const done = Number(s?.completed_jobs_as_helper ?? 0);
  const parish = h.parish?.trim() ? `${h.parish.trim()} Parish` : null;
  return {
    name: h.full_name?.trim() || w("pub.helprs.neighbor", "A neighbor"),
    place: h.town?.trim() || parish,
    // FTU-0204: the words in the reader's language ("New" stays the sentinel the page tests, drawn through pub.helprs.noReviews).
    rating: reviews > 0 && avg !== null && Number.isFinite(avg)
      ? reviews === 1
        ? w("pub.helprs.rating1", `${avg.toFixed(1)} (1 review)`, { avg: avg.toFixed(1) })
        : w("pub.helprs.ratingN", `${avg.toFixed(1)} (${reviews} reviews)`, { avg: avg.toFixed(1), n: reviews })
      : "New",
    // L016 (landing audit 11-09): 28 of 30 cards read "New · 0 jobs done". Zero says nothing "New" did not; it is left out.
    jobsDone: done > 0 ? (done === 1 ? w("pub.helprs.done1", "1 job done") : w("pub.helprs.doneN", `${done} jobs done`, { n: done })) : null,
    skills: skills.slice(0, SHOWN_SKILLS),
    // Exec review 12-07 E8: "+N more" opens the rest of the card's skills, so the card carries them all.
    allSkills: skills,
    moreSkills: Math.max(0, skills.length - SHOWN_SKILLS),
  };
}
