import { useState } from "react";
import { useMyPageHidden } from "@/components/profile/useMyPageHidden";

/**
 * V-007 (fix queue 12-3 Q3-04): "On phone the notice is buried at the bottom" (Home at 375x812). Below 1280px Home is
 * one column and the side card (where "Your public profile is hidden right now" sits) comes after everything else, so
 * there Home draws the notice under Needs you instead; from 1280px the side column is beside it and keeps it.
 *
 * The answer is taken ONCE, when Home's columns first draw (`settled`): the read is prefetched beside the top cards, so
 * it has usually answered by then. A late answer never inserts the notice up top (that would push Needs you's
 * neighbours down after paint); it then shows in the side card as before. Same read and key as the notice itself.
 */
export function useHiddenPageUpTop(handle: string | null, settled: boolean): boolean {
  const hidden = useMyPageHidden(handle);
  const [upTop, setUpTop] = useState<boolean | null>(null);
  if (settled && upTop === null) setUpTop(hidden);
  return upTop === true;
}
