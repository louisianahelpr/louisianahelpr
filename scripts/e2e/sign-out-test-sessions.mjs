#!/usr/bin/env node
/**
 * Signs out every test session this checkout minted (SEC-02). The last step of
 * every CI job that can mint one (.github/actions/sign-out-test-sessions), and
 * the command to run by hand after a local script that signs in.
 *
 * By hand, for sessions nobody recorded (a leak, or logins older than SEC-02):
 *   node scripts/e2e/sign-out-test-sessions.mjs --everywhere <test-account-email>…
 * ends EVERY session of each account named. Only while no suite is running on
 * them; the mint refuses an address that is not a test account.
 *
 * Exit 1 when a session could not be ended: a test login left open is a red run.
 * How it works, and why: scripts/lib/mintedSessions.mjs.
 */
import { DEFAULT_SUPABASE_URL, PUBLIC_ANON_KEY, mintAdminSession, resolveServiceKey } from "../lib/adminSession.mjs";
import { assertFreshCheckout } from "../lib/freshCheckout.mjs";
import { endEverySession, endMintedSessions } from "../lib/mintedSessions.mjs";

assertFreshCheckout(import.meta.url);

const serviceKey = resolveServiceKey();
// Last resort for a session whose tokens no longer answer. Only a job that holds
// the shared accounts' lock asks for it (the action's holds-shared-accounts):
// anywhere else, signing an account out everywhere would stop another run.
const mint = (rec) => mintAdminSession({ email: rec.email, serviceKey, supabaseUrl: rec.supabaseUrl, anonKey: rec.anonKey, sessionsDir: null });
const endAllFor = process.env.SIGN_OUT_EVERYWHERE === "true" && serviceKey ? mint : null;

const args = process.argv.slice(2);
if (args.length) {
  const [flag, ...emails] = args;
  if (flag !== "--everywhere" || !emails.length || emails.some((e) => !e.includes("@"))) {
    console.error("usage: sign-out-test-sessions.mjs [--everywhere <test-account-email>…]");
    process.exit(2);
  }
  let open = 0;
  for (const email of emails) {
    const outcome = await endEverySession({ email, supabaseUrl: DEFAULT_SUPABASE_URL, anonKey: PUBLIC_ANON_KEY }, mint).catch((e) => (e instanceof Error ? e.message : String(e)));
    if (outcome !== "signed out") open++;
    console.log(`${email}: ${outcome === "signed out" ? "signed out everywhere" : outcome}`);
  }
  process.exit(open ? 1 : 0);
}

const { failed } = await endMintedSessions({ endAllFor });
for (const f of failed) console.log(`::error title=Test session still signed in::${f}`);
process.exit(failed.length ? 1 : 0);
