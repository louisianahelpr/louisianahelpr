#!/usr/bin/env node
/**
 * PGlite proof for 20261208121604_contact_leak_dm_me_hit_me_up_not_payment.sql (FTU-0461, fix queue Q4-16).
 *
 *   node src/test/pglite/contactLeakDmMeHitMeUp.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/contactLeakDmMeHitMeUp.pglite.mjs   # RED (the definition before it)
 *
 * Before: contact_leak_reason verbatim from the newest migration (20261030150556_contact_leak_call_me_spanish), md5
 * pinned. Applies the migration 3x and runs the real Postgres regex engine on each case:
 *   - "dm me" / "hit me up" alone pass; next to a phone number or email they are still refused;
 *   - everything else the gate refused before is still refused (payment apps, phrases, whatsapp, email, digits);
 *   - grants unchanged: authenticated executes it, anon does not.
 */
import { PGlite, SCHEMA, readMigration, loadLive, makeCheck } from "./messageAlertsWorld.mjs";

const NEW = "20261208121604_contact_leak_dm_me_hit_me_up_not_payment.sql";
const SKIP = process.env.NEW_MIGRATION === "skip";
const { check, state } = makeCheck();

const db = new PGlite();
await db.exec(SCHEMA);
// The NEWEST definition, 20261030150556_contact_leak_call_me_spanish. Pinned so a later restatement cannot slip in.
await loadLive(db, "contact_leak_reason", NEW, "e77858cc708e091b44f74498ef65b648");
await db.exec(`REVOKE ALL ON FUNCTION public.contact_leak_reason(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contact_leak_reason(text) TO authenticated, service_role;`);
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(readMigration(NEW));

const reason = async (t) => (await db.query(`SELECT public.contact_leak_reason($1) AS r`, [t])).rows[0].r;

const PASSES = [
  "hit me up when you're close",
  "dm me when you're outside",
  "Hit me up if the gate is locked",
  "Call me when you get here",
];
for (const t of PASSES) check(`passes: "${t}"`, (await reason(t)) === null, String(await reason(t)));

const REFUSED = [
  ["hit me up at 504-555-0100", "Phone number detected"],
  ["dm me jane.doe@gmail.com", "Email address detected"],
  ["venmo works", "Off-platform payment service mentioned"],
  ["cash only please", "Off-platform payment intent detected"],
  ["dm me on whatsapp", "Off-platform payment intent detected"],
  ["skip the fee and pay outside", "Off-platform payment intent detected"],
  ["reach me at the shop", "Off-platform payment intent detected"],
  ["one two three four five six seven", "Phone number detected"],
];
for (const [t, want] of REFUSED) check(`refused: "${t}" -> ${want}`, (await reason(t)) === want, String(await reason(t)));

check("the app's own location share still passes", (await reason("📍 Location: 30.451468,-91.187146")) === null);

const g = (await db.query(`SELECT has_function_privilege('anon', 'public.contact_leak_reason(text)', 'EXECUTE') a,
  has_function_privilege('authenticated', 'public.contact_leak_reason(text)', 'EXECUTE') b`)).rows[0];
check("grants unchanged: authenticated executes, anon does not", g.a === false && g.b === true, JSON.stringify(g));

console.log(`\n${state.failures === 0 ? "ALL PASS" : `${state.failures} FAILED`}${SKIP ? " (NEW_MIGRATION=skip)" : ""}`);
process.exit(state.failures === 0 ? 0 : 1);
