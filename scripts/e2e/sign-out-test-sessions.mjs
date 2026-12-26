#!/usr/bin/env node
/**
 * Signs out every test session this checkout minted (SEC-02). The last step of
 * every CI job that can mint one (.github/actions/sign-out-test-sessions), and
 * the command to run by hand after a local script that signs in.
 *
 * Exit 1 when a session could not be ended: a test login left open is a red run.
 * How it works, and why: scripts/lib/mintedSessions.mjs.
 */
import { mintAdminSession, resolveServiceKey } from "../lib/adminSession.mjs";
import { assertFreshCheckout } from "../lib/freshCheckout.mjs";
import { endMintedSessions } from "../lib/mintedSessions.mjs";

assertFreshCheckout(import.meta.url);

const serviceKey = resolveServiceKey();
// Last resort for a session whose tokens no longer answer. CI only: there the
// job holds the shared accounts, so signing one out everywhere stops nobody.
const endAllFor =
  process.env.CI && serviceKey
    ? (rec) => mintAdminSession({ email: rec.email, serviceKey, supabaseUrl: rec.supabaseUrl, anonKey: rec.anonKey, sessionsDir: null })
    : null;

const { failed } = await endMintedSessions({ endAllFor });
for (const f of failed) console.log(`::error title=Test session still signed in::${f}`);
process.exit(failed.length ? 1 : 0);
