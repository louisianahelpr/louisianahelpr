/**
 * SEQ-01 (security audit 12-27): one-time tokens from emailed links, held in memory instead of the address bar.
 *
 * A password reset link, a sign-up confirm link and a gift card claim link each carry a token that is still unused
 * while the page is open. Anything that reads the page's address (Meta's script, Vercel, PostHog, Sentry, a Referer
 * header) got it too. So the first thing the app does (src/main.tsx, before React, analytics or error reporting) is
 * take the token out of the address: `cleanLandingAddress()`. In the iPhone and Android app a link arrives as an event
 * and not as a page load, so src/lib/deepLinkRouter.ts passes it through `holdLinkSecrets()` before it navigates.
 *
 * The page that needs a token reads it here (`heldLinkSecret`, or src/pages/auth/useHeldLink.ts in a component) and calls
 * `spendLinkSecret` once it is used. A copy sits in this tab's sessionStorage so a refresh still works; it goes with
 * the tab, and a second tab opened on the same link holds its own.
 *
 * Not here: a Secret Santa reveal link and a Homes invite link (the token is the page's own path, and people bookmark
 * the first) and a Supabase sign-in return (the Supabase client reads and clears that one itself). redactInviteToken
 * keeps those from every outside service, and the Meta Pixel never starts on them.
 *
 * Imports nothing: it runs before everything else. Guard: src/test/linkTokensNeverLeave.test.ts.
 */

/** auth: a reset or confirm token. gift: a gift card claim. unsub: a signed unsubscribe or price-alert link. */
export type LinkSecretKind = "auth" | "gift" | "unsub";

/** Each kind: the secret that makes a link one of it, then what only means something beside that secret. */
const KINDS: Record<LinkSecretKind, readonly string[]> = {
  auth: ["token_hash", "type"],
  gift: ["claim"],
  unsub: ["sig", "e", "list", "confirm"],
};

/** Where a kind is kept in sessionStorage, and the event the window gets when one arrives or is spent. */
const KEY = "helpr.heldLink.";
export const LINK_SECRET_EVENT = "helpr:held-link";
const memory = new Map<LinkSecretKind, string | null>();

/** The query of the link that brought this kind of secret ("token_hash=..&type=.."), or null. */
export function heldLinkSecret(kind: LinkSecretKind): string | null {
  try {
    return memory.get(kind) || sessionStorage.getItem(KEY + kind);
  } catch {
    return null; // storage blocked: memory only, so a refresh of this page asks for the email's link again
  }
}

function keep(kind: LinkSecretKind, v: string): void {
  memory.set(kind, v);
  try {
    sessionStorage.setItem(KEY + kind, v);
  } catch {
    /* storage blocked: memory only, as above */
  }
  window.dispatchEvent(new Event(LINK_SECRET_EVENT));
}

/** The token was used, or the server said it is dead: forget it, so a later visit to the page starts clean. */
export const spendLinkSecret = (kind: LinkSecretKind) => keep(kind, "");

/**
 * Keep the secrets of an address and return the address without them. An address inside the address (/login?redirect=)
 * is treated the same way.
 */
export function holdLinkSecrets(address: string): string {
  const [, path, query, hash] = /^([^?#]*)\??([^#]*)(.*)$/s.exec(address)!;
  const params = new URLSearchParams(query);
  let changed = false;
  for (const [kind, names] of Object.entries(KINDS)) {
    if (!params.get(names[0])) continue;
    keep(kind as LinkSecretKind, query);
    names.forEach((k) => params.delete(k));
    changed = true;
  }
  const inner = params.get("redirect");
  const clean = inner && holdLinkSecrets(inner);
  if (clean !== inner) {
    params.set("redirect", clean!);
    changed = true;
  }
  // Nothing taken: the very same text, not a re-encoded copy. (Not params.size: Safari before 17 has none.)
  return changed ? `${path}?${params}`.replace(/\?$/, "") + hash : address;
}

/** The page's own address, once, before anything can read it. Same history entry, so Back and refresh are unchanged. */
export function cleanLandingAddress(): void {
  try {
    const { pathname, search, hash } = window.location;
    const address = pathname + search + hash;
    const clean = holdLinkSecrets(address);
    if (clean !== address) window.history.replaceState(window.history.state, "", clean);
  } catch {
    /* A page must open whatever its address holds. The token then stays in the address, where every outside service
       still refuses it (redactInviteToken, and the Meta Pixel does not start). */
  }
}

/**
 * Someone signed out: the next person on this device does not get the reset, confirm or unsubscribe link this one
 * opened. A gift claim stays: the server gives it only to the email it was sent to, and someone may log out to use that
 * email before they reach the gift tab.
 */
export function forgetHeldLinks(): void {
  spendLinkSecret("auth");
  spendLinkSecret("unsub");
}

/** Tests only: as a fresh page load (memory gone, sessionStorage kept). */
export function reloadLinkSecretsForTests(): void {
  memory.clear();
}
