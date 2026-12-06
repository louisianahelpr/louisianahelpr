/**
 * Fix queue 1203 FTU-1325: /declutter?tab=wanted&answer=<id> with no ?item (the "I have this" on a profile,
 * wantedAnswerHref). Once the posts near the seller have loaded, it opens I have this on that post with no listing
 * picked, so the seller can offer one they already have. A post they already answered says so.
 * Fix queue 1203 DEC-420: a post missing from a full read of the posts near the seller is closed or farther than its
 * poster will travel, so a listing made for it could never answer it; that says why instead of opening the sell flow.
 * Only when the read failed or came back at its cap (the server sends at most WANTED_NEAR_CAP) may the post still be
 * in reach, and then the quick list the profile handed over in router state is the way to answer it.
 */
import { useEffect } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import type { WantedNear } from "@/lib/declutter/wanted";

/** declutter_wanted_browse's LIMIT: a read this long may have left an in-reach post off. */
export const WANTED_NEAR_CAP = 50;

interface NearPosts {
  data: WantedNear[] | undefined;
  isLoading: boolean;
  isError: boolean;
}

/** The profile's quick-list link, when it handed one over; only a sell-flow path is trusted. */
function quickListFrom(state: unknown): string | null {
  const v = (state as { quickList?: unknown } | null)?.quickList;
  return typeof v === "string" && v.startsWith("/declutter/sell?") ? v : null;
}

/** The two things the link can have to say, already in the member's language (tr). */
interface AnswerLinkWords {
  gone: string;
  alreadyAnswered: string;
}

export function useWantedAnswerLink(near: NearPosts, open: (post: WantedNear) => void, words: AnswerLinkWords): void {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const answerId = params.get("answer");
  const viaAlert = params.has("item");
  const quickList = quickListFrom(location.state);
  const { data, isLoading, isError } = near;
  useEffect(() => {
    if (!answerId || viaAlert || isLoading) return;
    const post = isError ? undefined : (data ?? []).find((w) => w.id === answerId);
    const maybeInReach = isError || (data?.length ?? 0) >= WANTED_NEAR_CAP;
    if (!post && quickList && maybeInReach) {
      navigate(quickList, { replace: true });
      return;
    }
    if (post && !post.replied) open(post);
    else if (post) toast(words.alreadyAnswered);
    else toast.error(words.gone);
    // Used up once read, so Back or a reload doesn't open it again.
    const next = new URLSearchParams(params);
    next.delete("answer");
    setParams(next, { replace: true });
  }, [answerId, viaAlert, isLoading, isError, data, quickList, open, words.gone, words.alreadyAnswered, navigate, params, setParams]);
}

/**
 * A seller with no area set never mounts the posts near them (WantedNearSection needs one), so the hook above never
 * runs and ?answer would just sit there. When the area is known to be missing and the profile handed over its quick
 * list, go there instead, so the seller can still list the item.
 */
export function useAnswerLinkWithoutArea(noArea: boolean): void {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const go = noArea && params.has("answer") && !params.has("item") ? quickListFrom(location.state) : null;
  useEffect(() => {
    if (go) navigate(go, { replace: true });
  }, [go, navigate]);
}
