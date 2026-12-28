import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { categoriesMatchingSearch, skillChipLabel, type JobCategory } from "@/lib/jobCategories";
import { namedHelprs, type DirectoryHelpr, type DirectoryStats } from "@/pages/helprs/findHelprsModel";

/** FTU-0193: how many Helprs /search lists; "See all" opens Find a Helpr on the same skill. */
const HELPR_HITS_MAX = 3;

/**
 * FTU-0193 / FTU-1683 / FTU-0044 (fix queue 12-03): the job category the words name, by the same matcher Browse uses
 * (categoriesMatchingSearch: "yard" finds Yard work). When the whole phrase names none, each word of 4+ letters is
 * tried in turn, so "house cleaning" still finds Cleaning. "Other" never counts: it names no skill.
 */
export function helprCategoryFor(q: string): JobCategory | null {
  const pick = (words: string) => categoriesMatchingSearch(words).find((c) => c !== "other") ?? null;
  const whole = pick(q);
  if (whole) return whole;
  for (const word of q.trim().split(/\s+/)) {
    if (word.length < 4) continue;
    const hit = pick(word);
    if (hit) return hit;
  }
  return null;
}

/** /helprs takes the skill as the chip's English label (FindHelprs compares label === skill; find_helprs uses ILIKE). */
export function helprsHrefFor(category: JobCategory | null): string {
  return category ? `/helprs?skill=${encodeURIComponent(skillChipLabel(category))}` : "/helprs";
}

export type HelprHit = { helpr: DirectoryHelpr; stats: DirectoryStats | undefined };

/**
 * The Helprs who list the matched skill, through Find a Helpr's own read (public.find_helprs decides who is listed:
 * guests may look, never blocked, banned, under-18 or test accounts) and the ratings the profile page reads
 * (get_public_profile_stats). Nothing is read when the words name no skill.
 */
export function useHelprHits(q: string) {
  const category = helprCategoryFor(q);
  const skill = category ? skillChipLabel(category) : null;
  const query = useQuery({
    queryKey: ["search", "helprs", skill],
    enabled: !!skill,
    staleTime: 60_000,
    queryFn: async (): Promise<HelprHit[]> => {
      const res = await supabase.rpc("find_helprs", { p_skill: skill ?? undefined, p_limit: HELPR_HITS_MAX });
      // A build ahead of its migration lists no Helprs rather than failing the whole search.
      if (isMissingRpcNamed(res.error, "find_helprs")) return [];
      const helprs = namedHelprs((unwrap(res) ?? []) as DirectoryHelpr[]);
      if (helprs.length === 0) return [];
      const rows = (unwrap(await supabase.rpc("get_public_profile_stats", { p_user_ids: helprs.map((h) => h.user_id) })) ?? []) as DirectoryStats[];
      const stats = new Map(rows.map((r) => [r.user_id, r] as const));
      return helprs.map((helpr) => ({ helpr, stats: stats.get(helpr.user_id) }));
    },
  });
  // A refusal find_helprs has words for (account_restricted, search_too_long) is said where the Helprs would be, as
  // Find a Helpr says it; any other failure hides the group and leaves the rest of the search standing.
  const refusal = query.isError ? rpcErrorMessage("find_helprs", query.error) : null;
  return { category, on: !!skill, query, refusal };
}
