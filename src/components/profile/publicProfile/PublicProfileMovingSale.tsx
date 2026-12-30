/**
 * The moving-sale banner on the shareable profile /u/<handle> (profile leftovers 11-05: "See the whole sale" on an item
 * goes to /user/<seller>, which now forwards a member to /u, and /u had no sale). The SAME MovingSaleBanner /user draws,
 * with its own switches (declutter + declutter_moving_out, off for guests) and its own read.
 *
 * The page knows only the handle. Your own page: your own id. Someone else's: the id from rpc_hire_target_by_handle on
 * the key PublicProfileMemberActions already reads (signed-in only; nothing across a block), so no second request.
 * Guests (DEC-311): GuestMovingSale, from declutter_public_moving_sale by the handle, since "Share sale" sends people here
 * who are mostly not members yet. Guard: src/test/publicProfileMovingSale.test.tsx, src/test/declutterDec1213.test.tsx.
 */
import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { hireTargetByHandle } from "@/lib/hireMe";
import { useFeatureStatus } from "@/hooks/useFeature";
import { fetchSellerMovingSale } from "@/lib/declutter/movingSale";
import { GuestMovingSale } from "@/components/declutter/GuestMovingSale";
import { loadModule, untilReload } from "@/lib/loadModule";

/** SPQ-02: the member's banner brings Declutter's error words; it draws only after its own reads, so its code comes then. */
const MovingSaleBanner = lazy(() => loadModule(() => import("@/components/declutter/MovingSaleBanner"))
  .then((m) => (m ? { default: m.MovingSaleBanner } : untilReload())));

/**
 * FTU-0228 (fix queue 1203): does this member have a moving sale the viewer can see? true / false, or null while the
 * answer is not in yet. The same reads the banner makes (same query keys, so no second request). A phone opens such a
 * page on For sale, where the sale sits, even from an old share link without ?from=declutter.
 */
export function useMemberHasMovingSale(handle: string, currentUserId: string | null, isMe: boolean): boolean | null {
  const declutter = useFeatureStatus("declutter");
  const moving = useFeatureStatus("declutter_moving_out");
  const id = useQuery({
    queryKey: ["public-profile-member-id", handle, currentUserId],
    queryFn: () => hireTargetByHandle(handle),
    enabled: !isMe && !!currentUserId,
    staleTime: 5 * 60_000,
  });
  const sellerId = isMe ? currentUserId : id.data?.id ?? null;
  const on = declutter.on && moving.on;
  const sale = useQuery({ queryKey: ["declutter", "moving-sale", sellerId], queryFn: () => fetchSellerMovingSale(sellerId!), enabled: on && !!sellerId });
  if (!currentUserId) return false;
  if (!declutter.settled || !moving.settled) return null;
  if (!on) return false;
  if (!isMe && id.isPending) return null;
  if (!sellerId) return false;
  if (sale.isPending) return null;
  return !!sale.data;
}

export function PublicProfileMovingSale({ handle, currentUserId, isMe }: { handle: string; currentUserId: string | null; isMe: boolean }) {
  const q = useQuery({
    queryKey: ["public-profile-member-id", handle, currentUserId],
    queryFn: () => hireTargetByHandle(handle),
    enabled: !!currentUserId && !isMe,
    staleTime: 5 * 60_000,
  });
  const sellerId = isMe ? currentUserId : q.data?.id ?? null;
  if (currentUserId && !sellerId) return null;
  return (
    <div id="moving-sale" data-testid="pp-moving-sale" className="empty:hidden">
      {!currentUserId ? (
        <GuestMovingSale handle={handle} />
      ) : sellerId && <Suspense fallback={null}><MovingSaleBanner sellerId={sellerId} /></Suspense>}
    </div>
  );
}
