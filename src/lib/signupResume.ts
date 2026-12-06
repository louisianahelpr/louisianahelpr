import { peekSignupRedirect } from "@/lib/jobIntent";
import { CONFIRM_LINK_RESUME_PATHS, type ConfirmLinkResume } from "../../supabase/functions/_shared/confirmLink";

/**
 * FTU-0141: whether this browser's pending `?redirect=` is a guest's kept job post ("post") or Declutter listing
 * ("sell"), NOT cleared, so Signup and the resend put it in the confirm link and /signup-pending can say where it is.
 *
 * Its own module, not jobIntent.ts: jobIntent is on every page's boot, and its import of confirmLink carried that
 * whole module onto boot (Q178 critical-path budget, land #5149). Only Signup and /signup-pending read this.
 */
export function peekSignupResume(): ConfirmLinkResume | null {
  const safe = peekSignupRedirect();
  if (safe === CONFIRM_LINK_RESUME_PATHS.post) return "post";
  if (safe === CONFIRM_LINK_RESUME_PATHS.sell) return "sell";
  return null;
}
