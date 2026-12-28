import { safeStorage } from "@/lib/safeStorage";
import { authUserChangedFrom, signedInUserId } from "@/lib/authUserChanged";

/**
 * JPO-01/JPO-02: whose half-finished job post is on this device. The draft holds a street address, gate codes and
 * prices, and it used to carry no name: after one member logged out, the next one on the same phone was offered it.
 *
 * `owner` is the member who typed it, "guest" when nobody was signed in (kept through sign-up, by design: owner
 * 2026-11-20), and missing on a draft an older build wrote or one typed before the sign-in was known.
 *  - Read: a member's draft is only theirs. For anybody else, a guest included, it reads as none.
 *  - Log out: everything but a guest's draft leaves the device. A signed-in member's draft is also kept on their
 *    account (jobPostDraftAccount.ts), so it comes back when they log in.
 * A small file of its own: log out reads it, and must not pull Post a job's code in.
 */
export const POST_DRAFT_KEY = "helpr_draft_job";
/** The job the kept draft was last sent to Checkout for (Q769). */
export const POST_DRAFT_CHECKOUT_KEY = "helpr_draft_checkout_job";
const GUEST = "guest";

interface Owned { owner?: string }

/** Who a draft written now belongs to; `before` when the sign-in is not known yet. */
export function postDraftOwnerNow(before?: string): string | undefined {
  const id = signedInUserId();
  return id === undefined ? before : id ?? GUEST;
}

/** Another member's draft: never shown here. */
export function isAnothersPostDraft(d: Owned | null): boolean {
  return !!d?.owner && d.owner !== GUEST && authUserChangedFrom(d.owner);
}

/** Log out: the draft and the checkout it was sent to leave the device, unless a guest typed it. */
export function clearPostDraftAtSignOut(): void {
  try {
    const raw = safeStorage.getItem(POST_DRAFT_KEY);
    if (raw && (JSON.parse(raw) as Owned | null)?.owner === GUEST) return;
  } catch (err) {
    console.warn("[post-job] could not read the saved draft at log out; it is removed", err);
  }
  safeStorage.removeItem(POST_DRAFT_KEY);
  safeStorage.removeItem(POST_DRAFT_CHECKOUT_KEY);
}
