/**
 * Fix queue 1203 FTU-1325: /declutter?tab=wanted&answer=<id> with no ?item (the "I have this" on a profile,
 * wantedAnswerHref). Once the posts near the seller have loaded, it opens I have this on that post with no listing
 * picked, so the seller can offer one they already have. A post they already answered says so. A post that is closed
 * or out of reach falls back to the quick list the profile handed over in router state, or says why.
 */
import { useEffect } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import type { WantedNear } from "@/lib/declutter/wanted";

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

export function useWantedAnswerLink(near: NearPosts, open: (post: WantedNear) => void, goneMessage: string): void {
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
    if (!post && quickList) {
      navigate(quickList, { replace: true });
      return;
    }
    if (post && !post.replied) open(post);
    else if (post) toast("You already answered this post.");
    else toast.error(goneMessage);
    // Used up once read, so Back or a reload doesn't open it again.
    const next = new URLSearchParams(params);
    next.delete("answer");
    setParams(next, { replace: true });
  }, [answerId, viaAlert, isLoading, isError, data, quickList, open, goneMessage, navigate, params, setParams]);
}
