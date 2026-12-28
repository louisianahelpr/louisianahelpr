import { useState, useSyncExternalStore } from "react";
import { heldLinkSecret, LINK_SECRET_EVENT, type LinkSecretKind } from "@/lib/linkSecrets";

const onLinkSecret = (told: () => void) => {
  window.addEventListener(LINK_SECRET_EVENT, told);
  return () => window.removeEventListener(LINK_SECRET_EVENT, told);
};

/** The live value: null as soon as the link is spent. */
export function useLinkSecret(kind: LinkSecretKind): string | null {
  return useSyncExternalStore(onLinkSecret, () => heldLinkSecret(kind) || null);
}

/**
 * The link this page was opened with, as a query string ("token_hash=..&type=.."), or null. It stays the same after
 * the link is spent, so the page can go on showing its result, and changes only when another link arrives (opened in
 * the app while the page is on screen).
 */
export function useHeldLink(kind: LinkSecretKind): string | null {
  const live = useLinkSecret(kind);
  const [link, setLink] = useState(live);
  if (live !== null && live !== link) setLink(live);
  return live ?? link;
}

/**
 * The path Login and Sign up keep for after the email round trip (rememberSignupRedirect). The address no longer
 * carries a gift's claim token, and the confirm email opens in another tab, where this tab's copy is not: the kept path
 * carries it, as it always did, and `holdLinkSecrets(postAuthDestination())` takes it out again.
 */
export function withHeldGift(path: string | null): string | null {
  const claim = path?.startsWith("/profile?tab=gift_card") && new URLSearchParams(heldLinkSecret("gift") ?? "").get("claim");
  return claim ? `${path}&claim=${encodeURIComponent(claim)}` : path;
}
