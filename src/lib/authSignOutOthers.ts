/**
 * "Sign out other devices" (ResetPassword after a password change, OA-006), apart from authSignOut.ts.
 *
 * Land #5225 (2026-12-09): its own module. authSignOut.ts rides home-shared-db on every signed-in first screen, and only
 * ResetPassword ends the OTHER sessions; with JOB-608's push revoke in it, it put /home 294.5 KB gz over its
 * critical-path budget (rounds to 295). The caps and their reports are authSignOut's own.
 */
import { supabase } from "@/integrations/supabase/client";
import { CAPPED, PUSH_CLEANUP_CAP_MS, capped, reportCap } from "@/lib/authSignOut";
import { loadModule } from "@/lib/loadModule";

/**
 * End every OTHER session of this account and keep this one: this device's
 * push token, cache and remembered route stay, because this device stays
 * signed in (ResetPassword after a password change, OA-006). Returns whether
 * the revoke succeeded; a throw (navigator-lock timeout) counts as failure.
 */
export async function signOutOtherDevices(): Promise<boolean> {
  // JOB-608: the other devices' push rows go too (this device's stay), while this session can still ask. Capped and
  // best-effort: the session revoke below never waits on it for long. revokePushDevices reports its own failures.
  const pushRevoke = (async () => {
    const push = await loadModule(() => import("@/lib/nativePush"));
    if (push) await push.revokePushDevices("this_device");
  })().catch((e: unknown) => reportCap(`other devices' push rows not removed (${e instanceof Error ? e.message : String(e)})`, "push"));
  if ((await capped(pushRevoke, PUSH_CLEANUP_CAP_MS)) === CAPPED) {
    reportCap(`other devices' push cleanup did not finish in ${PUSH_CLEANUP_CAP_MS / 1000}s`, "push");
  }
  try {
    const { error } = await supabase.auth.signOut({ scope: "others" });
    return !error;
  } catch (err) {
    console.error("[signOut] revoking other sessions threw", err);
    return false;
  }
}
