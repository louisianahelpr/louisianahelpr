/**
 * SPQ-02 (2026-12-30): a GUEST's cold /u/<handle> asks for the member's page from here, beside the page's code, and
 * fetchPublicProfile takes the answer once (src/lib/profileBootPrefetch.ts, the You landing's own hand-over). Before, the
 * read waited for the whole page to arrive and run: Slow 4G + 4x, 375, asked at 4.7 s and drawn at 5.8 s.
 * Only with no stored session at all: a member's page depends on who asks (blocks), so a member's own read decides.
 * A refusal or a failure hands nothing over, and the page asks as before. Guard: src/boot/publicProfileRead.test.ts.
 */
import { anyStoredSession } from "./storedSession";

/** Same string as the take module's KEY (the test takes the answer through it). */
const KEY = "__lhProfilePrefetch";
/** /u/ and a copy of HANDLE_PATTERN (src/lib/profileLink/api.ts; the test holds them equal). */
export const HANDLE_IN_PATH = /^\/u\/([a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){2,29})\/?$/;

export function startPublicProfileRead(pathname: string): void {
  const handle = HANDLE_IN_PATH.exec(pathname.toLowerCase())?.[1];
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (!handle || !base || !key || typeof fetch !== "function" || anyStoredSession()) return;
  const page = fetch(`${base.replace(/\/$/, "")}/rest/v1/rpc/public_profile_by_handle`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ p_handle: handle }),
  })
    .then(async (r) => (r.ok ? { handle, data: (await r.json()) as unknown } : null))
    // A failed prefetch is not an error: the page reads for itself.
    .catch(() => null);
  // userId and keys match no member and no switch list, so only the page part can be taken.
  (window as unknown as Record<string, unknown>)[KEY] = { at: Date.now(), userId: "", keys: "", switches: Promise.resolve(null), open: Promise.resolve(null), page };
}

// Started as the module loads (pathPageRoute.ts imports it on /u/<handle>).
startPublicProfileRead(location.pathname);
