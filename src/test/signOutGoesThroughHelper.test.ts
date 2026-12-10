/**
 * Every sign-out goes through signOutWithPushCleanup (src/lib/authSignOut.ts),
 * which defaults to scope "local". A direct supabase.auth.signOut() call
 * inherits supabase-js's default of scope "global" and logs the account out on
 * every device, which is how a phone Log Out signed the web out (2026-09-12).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readdirSync } from "./helpers/trackedFiles";

const offenders = (src: string) =>
  src
    .split("\n")
    .filter((l) => /\.auth\.signOut\s*\(/.test(l) && !/^\s*(\/\/|\*)/.test(l));

describe("sign-out goes through the scoped helper", () => {
  it("catches a direct call and ignores comments", () => {
    expect(offenders("await supabase.auth.signOut();")).toHaveLength(1);
    expect(offenders("  // `auth.signOut()` can throw")).toHaveLength(0);
  });

  it("no direct supabase.auth.signOut() outside authSignOut.ts", () => {
    const hits: string[] = [];
    (function walk(d: string) {
      for (const dirent of readdirSync(d, { withFileTypes: true })) {
        const n = dirent.name;
        const p = join(d, n);
        if (dirent.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(n) && !/\.test\./.test(n) && p !== join("src", "lib", "authSignOut.ts"))
          for (const l of offenders(readFileSync(p, "utf8"))) hits.push(`${p}: ${l.trim()}`);
      }
    })("src");
    // Q1596 (b102-auth-vanished, lh-authz-rls approve): the client's own LOCAL sign-out after a stored session
    // vanished is an involuntary end, not a user's Log Out, so it must not go through signOutWithPushCleanup
    // (that marks the sign-out intentional and imports this client). Exactly this one line is exempt.
    const VANISHED_LOCAL_SIGN_OUT = "src/integrations/supabase/client.ts: const { error } = await supabase.auth.signOut({ scope: 'local' });";
    // OA-006 (land #5225, 2026-12-09): "Sign out other devices" after a password change moved out of authSignOut.ts
    // into its own module (only ResetPassword uses it; /home's critical-path budget). It names scope "others"
    // explicitly, so it can never inherit the "global" default this guard exists for, and it keeps this device
    // signed in, so signOutWithPushCleanup (local/global, wipes this device) is the wrong path. Exactly this line.
    const OTHERS_SIGN_OUT = "src/lib/authSignOutOthers.ts: const { error } = await supabase.auth.signOut({ scope: \"others\" });";
    const exempt = [VANISHED_LOCAL_SIGN_OUT, OTHERS_SIGN_OUT];
    expect(hits.filter((h) => !exempt.includes(h)), "use signOutWithPushCleanup({ scope }) instead").toEqual([]);
    expect(hits.filter((h) => h === VANISHED_LOCAL_SIGN_OUT).length, "the Q1596 exemption still names a real line").toBe(1);
    expect(hits.filter((h) => h === OTHERS_SIGN_OUT).length, "the OA-006 exemption still names a real line").toBe(1);
  });
});

// PROVEN RED 2026-09-21: the mutation below (the session-timeout logout going
// straight to supabase.auth.signOut(), which defaults to scope "global" and so
// logs the account out on every device) fails the second test with
//   + ["src/hooks/useSessionTimeout.ts: await supabase.auth.signOut();"]
// This guard is a SOURCE-TEXT PIN. It cannot see the helper's behaviour; that
// is src/lib/authSignOut.test.ts, which pins the scope default and the
// persisted-token floor.
// @mutate src/hooks/useSessionTimeout.ts | await signOutWithPushCleanup(); | await supabase.auth.signOut();
