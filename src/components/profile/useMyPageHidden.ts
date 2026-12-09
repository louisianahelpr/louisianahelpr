import { useQuery } from "@tanstack/react-query";
import { publicPageQuery } from "./publicPageQuery";

/**
 * V-007 (fix queue 12-3 Q3-04): true when your own /u page answers "no page" (public_profile_by_handle hides an
 * unconfirmed email, a ban, an under-18 or a test account). The same read and cache key as YourPageLink's hidden
 * notice, so the You card and your own profile stop calling a hidden page "Public profile" or offering to share it.
 * False while loading, on a failed read and with no handle: a network blip never hides a working link.
 */
export function useMyPageHidden(handle: string | null | undefined): boolean {
  const { data } = useQuery({ ...publicPageQuery(handle ?? ""), enabled: !!handle });
  return !!handle && data === null;
}
