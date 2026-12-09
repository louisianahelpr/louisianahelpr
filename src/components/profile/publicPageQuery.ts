import { fetchPublicProfile } from "@/lib/profileLink/api";

/**
 * The "does my page open?" read (public_profile_by_handle, the /u page's own read and cache key). Shared so Home can
 * start it the moment the handle is known instead of when this card mounts (home LCP, prod-audit 43650083979 11-14:
 * on a phone the card's line was /home's largest paint at 9.8 s, mounted only after the top cards settled and only
 * then asking). Guard: src/test/homeStartsYourPageRead.test.ts. Its own module (V-007, fix queue 12-3 Q3-04) so
 * useMyPageHidden reads the same key without loading the YourPageLink card.
 */
export const publicPageQuery = (handle: string) => ({
  queryKey: ["public-profile", handle] as const,
  queryFn: () => fetchPublicProfile(handle),
  staleTime: 10 * 60_000,
});
