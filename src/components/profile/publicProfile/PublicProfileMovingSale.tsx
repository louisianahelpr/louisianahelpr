/**
 * The moving-sale banner on the shareable profile /u/<handle> (profile leftovers 11-05: "See the whole sale" on an item
 * goes to /user/<seller>, which now forwards a member to /u, and /u had no sale). The SAME MovingSaleBanner /user draws,
 * with its own switches (declutter + declutter_moving_out, off for guests) and its own read.
 *
 * The page knows only the handle. Your own page: your own id. Someone else's: the id from rpc_hire_target_by_handle on
 * the key PublicProfileMemberActions already reads (signed-in only; nothing across a block), so no second request.
 * Guests (DEC-311): the banner reads the server's guest answer by handle (declutter_public_moving_sale), so a shared
 * "Share sale" link shows the sale to people who are not members. Guard: src/test/publicProfileMovingSale.test.tsx.
 */
import { useQuery } from "@tanstack/react-query";
import { MovingSaleBanner } from "@/components/declutter/MovingSaleBanner";
import { hireTargetByHandle } from "@/lib/hireMe";
import { useFeatureStatus } from "@/hooks/useFeature";
import { fetchPublicMovingSale, fetchSellerMovingSale } from "@/lib/declutter/movingSale";

/**
 * FTU-0228 (fix queue 1203): does this member have a moving sale the viewer can see? true / false, or null while the
 * answer is not in yet. The same reads the banner makes (same query keys, so no second request). A phone opens such a
 * page on For sale, where the sale sits, even from an old share link without ?from=declutter.
 */
export function useMemberHasMovingSale(handle: string, currentUserId: string | null, isMe: boolean, authReady = true): boolean | null {
  const declutter = useFeatureStatus("declutter");
  const moving = useFeatureStatus("declutter_moving_out");
  const id = useQuery({
    queryKey: ["public-profile-member-id", handle, currentUserId],
    queryFn: () => hireTargetByHandle(handle),
    enabled: !isMe && !!currentUserId,
    staleTime: 5 * 60_000,
  });
  const sellerId = isMe ? currentUserId : id.data?.id ?? null;
  const guest = useQuery({ queryKey: ["declutter", "moving-sale", "guest", handle], queryFn: () => fetchPublicMovingSale(handle), enabled: authReady && !currentUserId, staleTime: 60_000 });
  const on = declutter.on && moving.on;
  const sale = useQuery({ queryKey: ["declutter", "moving-sale", sellerId], queryFn: () => fetchSellerMovingSale(sellerId!), enabled: on && !!sellerId });
  if (!authReady) return null;
  if (!currentUserId) return guest.isPending ? null : !!guest.data;
  if (!declutter.settled || !moving.settled) return null;
  if (!on) return false;
  if (!isMe && id.isPending) return null;
  if (!sellerId) return false;
  if (sale.isPending) return null;
  return !!sale.data;
}

export function PublicProfileMovingSale({ handle, currentUserId, isMe, authReady = true }: { handle: string; currentUserId: string | null; isMe: boolean; authReady?: boolean }) {
  const q = useQuery({
    queryKey: ["public-profile-member-id", handle, currentUserId],
    queryFn: () => hireTargetByHandle(handle),
    enabled: !!currentUserId && !isMe,
    staleTime: 5 * 60_000,
  });
  const sellerId = isMe ? currentUserId : q.data?.id ?? null;
  if (!authReady) return null;
  if (!currentUserId) {
    return (
      <div id="moving-sale" data-testid="pp-moving-sale" className="empty:hidden">
        <MovingSaleBanner guestHandle={handle} />
      </div>
    );
  }
  if (!sellerId) return null;
  return (
    <div id="moving-sale" data-testid="pp-moving-sale" className="empty:hidden">
      <MovingSaleBanner sellerId={sellerId} />
    </div>
  );
}
