#!/usr/bin/env node
/**
 * PGlite proof for the Homes audit of 12-27 (HOM-01 to HOM-45), on every migration replayed in order: a real landlord,
 * tenant and stranger call the real functions as signed-in members.
 *
 *   node src/test/pglite/homesAudit1227.pglite.mjs                 # GREEN (each migration applied 3x)
 *   SKIP=<part of a file name> node src/test/pglite/homesAudit1227.pglite.mjs   # RED: without that migration
 *   ONLY=HOM-03 node src/test/pglite/homesAudit1227.pglite.mjs     # one section
 *   EXTRA=<folder> node src/test/pglite/homesAudit1227.pglite.mjs  # after another branch's waiting migrations
 */
import { readFileSync, readdirSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

// PGlite puts its whole source in a crash report: the words alone are enough.
process.on("uncaughtException", (e) => { console.log(`CRASHED: ${e.message}`); process.exit(1); });

const FIRST = "20261228140254";
const MIGS = readdirSync(MIGRATIONS_DIR).filter((f) => f >= FIRST && f.endsWith(".sql")).sort();
const db = await allMigrationsDb({ before: FIRST });
const errors = [];
// Another branch's waiting migrations, applied before these as the release will: EXTRA=<its supabase/migrations folder>.
if (process.env.EXTRA) {
  const here = new Set(readdirSync(MIGRATIONS_DIR));
  for (const f of readdirSync(process.env.EXTRA).filter((x) => x < FIRST && x.endsWith(".sql") && !here.has(x)).sort()) {
    console.log(`EXTRA ${f}`);
    try { await db.exec(readFileSync(`${process.env.EXTRA}/${f}`, "utf8")); } catch (e) { errors.push(`EXTRA ${f}: ${e.message}`); await db.exec("ROLLBACK"); }
  }
}
for (const m of MIGS) {
  if (process.env.SKIP && m.includes(process.env.SKIP)) { console.log(`SKIP ${m} (expect FAILs)`); continue; }
  for (let i = 1; i <= 3; i++) {
    try { await db.exec(readFileSync(MIGRATIONS_DIR + m, "utf8")); } catch (e) { errors.push(`${m} (time ${i}): ${e.message}`); await db.exec("ROLLBACK"); }
  }
}

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 400)}`}`); };
check("every new migration applies 3 times", errors.length === 0, errors);
const q = async (sql, params) => (await db.query(sql, params)).rows;

const ID = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const L = ID(1), T = ID(2), S = ID(3), T2 = ID(4);
await db.exec(`
  CREATE OR REPLACE FUNCTION public.get_supabase_url() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'https://x.test' $f$;
  CREATE OR REPLACE FUNCTION public.get_service_role_key() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'k' $f$;
  INSERT INTO vault.secrets(name, secret) VALUES ('supabase_url', 'https://x.test'), ('service_role_key', 'k');
  UPDATE public.feature_switches SET audience = 'testers' WHERE key = 'rentals';
  SET session_replication_role = replica;`);
for (const [id, first] of [[L, "Lena"], [T, "Tomas"], [S, "Sid"], [T2, "Tia"]]) {
  await q("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${first.toLowerCase()}@homes-proof.dev`]);
  await q(`INSERT INTO public.profiles(user_id, full_name, email, email_verified, date_of_birth, stripe_identity_verified)
           VALUES ($1, $2, $3, true, '1990-01-01', true) ON CONFLICT (user_id) DO NOTHING`, [id, `${first} Example`, `${first.toLowerCase()}@homes-proof.dev`]);
  await q("INSERT INTO public.notification_preferences(user_id) VALUES ($1) ON CONFLICT DO NOTHING", [id]);
}
// The hidden switch, on for these four only; a fifth, ordinary member (ID 5) stays outside it.
await db.exec(`CREATE OR REPLACE FUNCTION public.feature_enabled_for_user(p_key text, p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $f$ SELECT p_user_id IS NOT NULL AND p_user_id <> '${ID(5)}' $f$;
  -- The ID rule has its own proof (landlordIdReview.pglite.mjs); here every landlord has passed it.
  CREATE OR REPLACE FUNCTION public.is_identity_verified(p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT true $f$;`);
await q("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, 'o@homes-proof.dev', now())", [ID(5)]);
await db.exec("SET session_replication_role = origin");

/** Call as a signed-in member (role authenticated). Answers the rows, or { error, code }. */
async function as(uid, sql, params) {
  await db.exec("BEGIN");
  try {
    await q("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', $2, true)",
      [uid, JSON.stringify({ sub: uid, role: "authenticated" })]);
    await db.exec("SET LOCAL ROLE authenticated");
    const rows = await q(sql, params);
    await db.exec("COMMIT");
    return rows;
  } catch (e) {
    await db.exec("ROLLBACK");
    return { error: e.message, code: e.code };
  }
}
const one = async (uid, sql, params) => { const r = await as(uid, sql, params); return Array.isArray(r) ? r[0]?.v : r; };
const notices = (uid) => q("SELECT title, message, link, type FROM public.notifications WHERE user_id = $1 ORDER BY created_at, id", [uid]);
const clearNotices = () => db.exec("DELETE FROM public.sms_messages; DELETE FROM public.notifications; DELETE FROM net.http_request_queue;");
const calls = async (fn) => (await q("SELECT url, body FROM net.http_request_queue")).filter((c) => c.url.endsWith(`/${fn}`)).map((c) => c.body);
const section = async (name, run) => {
  if (process.env.ONLY && !name.startsWith(process.env.ONLY)) return;
  console.log(`\n${name}`);
  try { await run(); } catch (e) { check(`${name} ran to the end`, false, e.message); }
};

// The world: Lena owns an approved duplex with units A and B; Tomas rents A.
const PROP = await one(L, "SELECT public.rentals_create_property('Oak Street duplex', '214 Oak Street', 'Lafayette', '70501') AS v");
if (typeof PROP !== "string") throw new Error(`no property: ${JSON.stringify(PROP)}`);
await q("UPDATE public.rental_properties SET ownership_status = 'approved' WHERE id = $1", [PROP]);
const UNIT = await one(L, "SELECT public.rentals_add_unit($1, 'A') AS v", [PROP]);
/** A new tenancy: an invite, accepted, and (once landlords confirm who joined) confirmed. */
async function join(tenant, unit = UNIT) {
  const token = await one(L, "SELECT public.rentals_invite_tenant($1) AS v", [unit]);
  if (typeof token !== "string") throw new Error(`no invite: ${JSON.stringify(token)}`);
  const id = await one(tenant, "SELECT public.rentals_accept_invite($1) AS v", [token]);
  if (typeof id !== "string") throw new Error(`did not join: ${JSON.stringify(id)}`);
  const [t] = await q("SELECT status FROM public.rental_tenancies WHERE id = $1", [id]);
  if (t?.status === "joining") await one(L, "SELECT public.rentals_confirm_tenant($1, true) AS v", [id]);
  return { id, token };
}
const HOME = (await join(T)).id;
await clearNotices();

await section("HOM-03 an emergency reaches the landlord on one tap, at any hour, and the answer says how", async () => {
  await db.exec(`UPDATE public.notification_preferences SET push_enabled = false, email_enabled = false, job_updates = false, email_job_updates = false,
    quiet_start = '00:00', quiet_end = '23:59' WHERE user_id = '${L}'`);
  await q("INSERT INTO public.push_tokens(user_id, token, platform) VALUES ($1, 'tok-lena', 'ios')", [L]);
  await q("INSERT INTO public.sms_consent(user_id, phone_e164, sms_opt_in, opted_in_at) VALUES ($1, '+12255550123', true, now())", [L]);
  const r = await one(T, "SELECT public.rentals_report_emergency($1, 'plumbing') AS v", [HOME]);
  check("one tap files the request", typeof r?.request_id === "string", r);
  check("the answer names every way it went", r?.told?.app === true && r?.told?.phone === true && r?.told?.email === true, r);
  const n = await notices(L);
  check("the landlord has the notice, opening the request", n.length === 1 && n[0].title === "Emergency at your rental" && n[0].link.startsWith(`/rentals/requests/${r?.request_id}`), n);
  const push = await calls("send-push-notification");
  check("the push goes with pushes and the category off, and carries must_reach", push.length === 1 && push[0].must_reach === true, push);
  const email = await calls("send-notification-email");
  check("the email goes and carries must_reach", email.length === 1 && email[0].must_reach === true && email[0].user_id === L, email);
  const [sms] = await q("SELECT kind, due_at <= now() AS due FROM public.sms_messages WHERE user_id = $1", [L]);
  check("the text is due at once", sms?.kind === "home_emergency" && sms?.due === true, sms);
  // At 3 AM: the hour nothing but an urgent text goes out, whatever time this proof runs.
  const sent = await q("SELECT * FROM public.sms_claim_due(10, true, ((public.shop_local_today() + 1) + time '03:00') AT TIME ZONE 'America/Chicago')");
  check("the text is not held for the switch, the cap or quiet hours, at 3 AM",sent.length === 1, await q("SELECT status, reason FROM public.sms_messages"));
  const again = await one(T, "SELECT public.rentals_report_emergency($1, 'plumbing') AS v", [HOME]);
  check("a second tap finds the same request and tells nobody twice", again?.request_id === r?.request_id && (await notices(L)).length === 1, again);

  const stranger = await one(S, "SELECT public.rentals_report_emergency($1, 'plumbing') AS v", [HOME]);
  check("a stranger cannot report for this home", stranger?.error === "tenancy_not_found", stranger);
  const notOpen = await one(ID(5), "SELECT public.rentals_report_emergency($1, 'plumbing') AS v", [HOME]);
  check("a member outside the hidden switch is refused", /feature_disabled/.test(notOpen?.error ?? ""), notOpen);
  const D = "SELECT public.rentals_add_request_details($1, 'plumbing', $2, 'any time', true, true, 'gate 1234', NULL) AS v";
  check("only the tenant who reported it adds the details", (await one(S, D, [r?.request_id, "Water all over the kitchen floor"]))?.error === "request_not_found");
  check("the details still pass the message filter", (await one(T, D, [r?.request_id, "Call me at 337-555-0123 please"]))?.error === "contact_info_not_allowed");
  await one(T, D, [r?.request_id, "Water all over the kitchen floor"]);
  const [row] = await q("SELECT description, details_pending, access_notes, emergency_told FROM public.maintenance_requests WHERE id = $1", [r?.request_id]);
  check("the details land on the same request", row?.description === "Water all over the kitchen floor" && row?.details_pending === false && row?.access_notes === "gate 1234", row);
  check("what went out is kept on the request", row?.emergency_told?.app === true, row);
  check("the landlord hears there are details", (await notices(L)).some((x) => x.title === "Emergency details added"), await notices(L));
  check("details are added once", (await one(T, D, [r?.request_id, "Something else entirely"]))?.error === "request_not_found");

  await clearNotices();
  await db.exec(`DELETE FROM public.push_tokens; UPDATE public.profiles SET email = NULL WHERE user_id = '${L}'; UPDATE public.maintenance_requests SET created_at = now() - interval '1 hour'`);
  const quiet = await one(T, "SELECT public.rentals_report_emergency($1, NULL) AS v", [HOME]);
  check("with no phone and no email the answer claims neither", quiet?.told?.app === true && quiet?.told?.phone === false && quiet?.told?.email === false, quiet);
  await db.exec(`UPDATE public.profiles SET email = 'lena@homes-proof.dev' WHERE user_id = '${L}'`);
  await clearNotices();
  const full = await one(T, "SELECT public.rentals_file_request($1, 'plumbing', 'The pipe burst in the wall', 'emergency', '', false, false, '', NULL) AS v", [HOME]);
  const [told] = await q("SELECT emergency_told FROM public.maintenance_requests WHERE id = $1", [typeof full === "string" ? full : null]);
  check("an emergency sent with the whole form uses the same alert", told?.emergency_told?.email === true && (await calls("send-notification-email"))[0]?.must_reach === true, told);
  await db.exec(`UPDATE public.notification_preferences SET push_enabled = true, email_enabled = true, job_updates = true, email_job_updates = true, quiet_start = NULL, quiet_end = NULL WHERE user_id = '${L}'`);
  await clearNotices();
  await q("INSERT INTO public.push_tokens(user_id, token, platform) VALUES ($1, 'tok-lena', 'ios')", [L]);
  await one(T, "SELECT public.rentals_file_request($1, 'plumbing', 'The sink drips a little', 'soon', '', false, false, '', NULL) AS v", [HOME]);
  check("an ordinary request does not carry must_reach", (await calls("send-push-notification"))[0]?.must_reach === false, await calls("send-push-notification"));
});

await section("HOM-02 HOM-17 the landlord says who joins, and an invite says what it is", async () => {
  const UNITB = await one(L, "SELECT public.rentals_add_unit($1, 'B') AS v", [PROP]);
  const invite = () => one(L, "SELECT public.rentals_invite_tenant($1) AS v", [UNITB]);
  const read = (uid, token) => one(uid, "SELECT public.rentals_invite($1) AS v", [token]);
  const token = await invite();
  check("HOM-31 a link never reads as a phone number", /^[a-p]{64}$/.test(token) && (await q(`SELECT count(*)::int AS n FROM generate_series(1, 1000) g
    WHERE public.contact_leak_reason('Here is your invite: https://www.louisianahelpr.com/rentals/invite/' || translate(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), '0123456789', 'ghijklmnop')) IS NOT NULL`))[0].n === 0, token);
  await clearNotices();
  const open =await read(S, token);
  check("an open link names the home, the city and the landlord, never the street", open?.state === "open" && open.label === "Oak Street duplex" && open.unit_label === "B" && open.city === "Lafayette" && open.landlord_name === "Lena E." && !JSON.stringify(open).includes("214"), open);
  check("a made-up link is dead and names nothing", JSON.stringify(await read(S, "not-a-real-link")) === '{"state":"dead"}' && (await read(S, "a".repeat(64)))?.state === "dead");
  check("the landlord's own link says so", (await read(L, token))?.state === "own");
  const id = await one(S, "SELECT public.rentals_accept_invite($1) AS v", [token]);
  const [row] = await q("SELECT status, tenant_id FROM public.rental_tenancies WHERE id = $1", [id]);
  check("joining asks; it does not let them in", row?.status === "joining" && row.tenant_id === S, row);
  check("a joiner reads no address", (await as(S, "SELECT * FROM public.rentals_my_homes()")).length === 0);
  check("a joiner reads no rent, deposit or lease, and files nothing",
    (await one(S, "SELECT public.rentals_deposit($1) AS v", [id]))?.error === "tenancy_not_found"
    && (await one(S, "SELECT public.rentals_lease($1) AS v", [id]))?.error === "tenancy_not_found"
    && (await one(S, "SELECT public.rentals_report_emergency($1, 'other') AS v", [id]))?.error === "tenancy_not_found");
  const n = await notices(L);
  check("the landlord is asked by name, with the link to that home", n.length === 1 && n[0].title === "Is this your tenant?" && n[0].message.startsWith("Sid E. opened your invite for Oak Street duplex, B") && n[0].link.startsWith(`/rentals?tab=own&home=${id}`), n);
  check("opening the same link again says it waits, and joins once", (await read(S, token))?.state === "waiting" && (await one(S, "SELECT public.rentals_accept_invite($1) AS v", [token])) === id);
  check("the used link is dead for anyone else", (await read(T2, token))?.state === "dead" && (await one(T2, "SELECT public.rentals_accept_invite($1) AS v", [token]))?.error === "invite_not_found");
  // Everything a member can call or select, as someone who is only waiting, and again after a no. Nothing may name the
  // street (214 Oak Street), and the rent record is not there at all.
  const reads = async () => ({
    ledger: await one(S, "SELECT public.rentals_rent_ledger($1) AS v", [id]),
    deposit: await one(S, "SELECT public.rentals_deposit($1) AS v", [id]),
    lease: await one(S, "SELECT public.rentals_lease($1) AS v", [id]),
    leases: await one(S, "SELECT public.rentals_my_leases() AS v"),
    homes: await as(S, "SELECT * FROM public.rentals_my_homes()"),
    people: await as(S, "SELECT * FROM public.rentals_my_people()"),
    deposits: await as(S, "SELECT * FROM public.rentals_my_ended_deposits()"),
    invite: await read(S, token),
    talk: await one(S, "SELECT public.rentals_open_home_talk($1) AS v", [id]),
    talks: await one(S, "SELECT public.rentals_my_talks() AS v"),
    payment: await one(S, "SELECT public.rentals_add_rent_payment($1, 1000, public.shop_local_today(), 'zelle') AS v", [id]),
    forwarding: await one(S, "SELECT public.rentals_set_forwarding_address($1, '9 New Street, Lafayette, LA 70501') AS v", [id]),
    tenancies: await as(S, "SELECT * FROM public.rental_tenancies"),
    properties: await as(S, "SELECT id, street_address FROM public.rental_properties"),
    units: await as(S, "SELECT * FROM public.rental_units"),
    requests: await as(S, "SELECT * FROM public.maintenance_requests"),
    plans: await as(S, "SELECT * FROM public.rental_rent_plans"),
    charges: await as(S, "SELECT * FROM public.rental_rent_charges"),
    payments: await as(S, "SELECT * FROM public.rental_rent_payments"),
    myData: (await q("SELECT public.export_my_data($1) AS v", [S]))[0].v,
  });
  const shut = (r) => ["ledger", "deposit", "lease", "talk", "payment", "forwarding"].filter((k) => r[k]?.error !== "tenancy_not_found");
  const filled = (r) => ["leases", "homes", "deposits", "talks", "properties", "units", "requests", "plans", "charges", "payments"].filter((k) => !Array.isArray(r[k]) || r[k].length > 0);
  const waiting = await reads();
  check("waiting: the rent record, deposit, lease and chat answer tenancy_not_found", shut(waiting).length === 0, shut(waiting).map((k) => [k, waiting[k]]));
  check("waiting: every list is empty", filled(waiting).length === 0, filled(waiting).map((k) => [k, waiting[k]]));
  check("waiting: no answer names the street, the download of their own data included", waiting.myData && !waiting.myData.error && !JSON.stringify(waiting).includes("214 Oak"), Object.keys(waiting).filter((k) => JSON.stringify(waiting[k])?.includes("214 Oak")));
  check("waiting: the landlord has no rent record to open yet either", (await one(L, "SELECT public.rentals_rent_ledger($1) AS v", [id]))?.error === "tenancy_not_found");
  const YES = "SELECT public.rentals_confirm_tenant($1, $2) AS v";
  check("only the landlord answers", (await one(S, YES, [id, true]))?.error === "tenancy_not_found" && (await one(T, YES, [id, true]))?.error === "tenancy_not_found");
  await one(L, YES, [id, false]);
  check("no: the link is closed and the person is told", (await q("SELECT status FROM public.rental_tenancies WHERE id = $1", [id]))[0].status === "revoked" && (await notices(S)).some((x) => x.title === "Your landlord didn't confirm you"));
  const refused = await reads();
  check("refused: the rent record, deposit, lease and chat answer tenancy_not_found", shut(refused).length === 0, shut(refused).map((k) => [k, refused[k]]));
  check("refused: every list is empty, the people list too", filled(refused).length === 0 && refused.people.length === 0 && refused.invite?.state === "dead", filled(refused).map((k) => [k, refused[k]]));
  check("refused: no answer names the street", refused.myData && !refused.myData.error && !JSON.stringify(refused).includes("214 Oak"), Object.keys(refused).filter((k) => JSON.stringify(refused[k])?.includes("214 Oak")));
  check("no: the same link cannot be used again", (await one(S, "SELECT public.rentals_accept_invite($1) AS v", [token]))?.error === "invite_not_found");
  const token2 = await invite();
  const id2 = await one(T2, "SELECT public.rentals_accept_invite($1) AS v", [token2]);
  await one(L, YES, [id2, true]);
  check("yes: the home opens to them", (await as(T2, "SELECT * FROM public.rentals_my_homes()"))[0]?.street_address === "214 Oak Street");
  check("a tenant's own used link takes them home", (await read(T2, token2))?.state === "joined" && (await one(T2, "SELECT public.rentals_accept_invite($1) AS v", [token2])) === id2);
  const people = await as(L, "SELECT * FROM public.rentals_my_people()");
  check("the landlord sees each tenant by name", people.some((p) => p.tenancy_id === id2 && p.name === "Tia E." && p.side === "landlord") && people.some((p) => p.name === "Tomas E."), people);
  const mine = await as(T2, "SELECT * FROM public.rentals_my_people()");
  check("a tenant sees only their own landlord", mine.length === 1 && mine[0].name === "Lena E.", mine);
  const token3 = await invite();
  const id3 = await one(S, "SELECT public.rentals_accept_invite($1) AS v", [token3]);
  await one(S, "SELECT public.rentals_end_tenancy($1) AS v", [id3]);
  check("someone who only asked can take it back", (await q("SELECT status FROM public.rental_tenancies WHERE id = $1", [id3]))[0].status === "revoked");
  check("outside the hidden switch an invite says nothing", /feature_disabled/.test((await read(ID(5), token3))?.error ?? ""));
});

/** The Louisiana day, n days from today. */
const day = async (n = 0) => (await q("SELECT to_char(public.shop_local_today() + $1::int, 'YYYY-MM-DD') AS d", [n]))[0].d;
const plan = (uid, home, fields) => one(uid, "SELECT public.rentals_set_rent_plan($1, $2::jsonb) AS v", [home, JSON.stringify({ frequency: "monthly", grace_days: 3, late_fee_cents: 5000, pay_methods: ["zelle"], ...fields })]);
const ledger = (uid, home) => one(uid, "SELECT public.rentals_rent_ledger($1) AS v", [home]);

await section("HOM-05 changing the schedule never charges the same rent twice", async () => {
  // Day 1 to 28 only: a first due date 10 to 13 days ago that is one.
  let back = -10; while (Number((await day(back)).slice(8)) > 28) back--;
  await db.exec("DELETE FROM public.rental_rent_charges; DELETE FROM public.rental_rent_payments; DELETE FROM public.rental_rent_plans;");
  await q("INSERT INTO public.rental_rent_plans(tenancy_id, amount_cents, frequency, first_due_on, grace_days, late_fee_cents, pay_methods) VALUES ($1, 125000, 'monthly', $2, 3, 0, '{zelle}')", [HOME, await day(back)]);
  await q("SELECT public.rentals_rent_sweep()");
  await one(L, "SELECT public.rentals_add_rent_payment($1, 125000, $2, 'zelle') AS v", [HOME, await day(back)]);
  const before = await ledger(L, HOME);
  check("the rent that came due is paid", before?.balance_cents === 0 && before.charges.length === 1, before);
  let today = 0; while (Number((await day(today)).slice(8)) > 28) today++;
  const early = await plan(L, HOME, { amount_cents: 125000, first_due_on: await day(today) });
  check("a new schedule that starts before the next rent is refused", early?.error === "rent_starts_too_early", early);
  await plan(L, HOME, { amount_cents: 125000, first_due_on: before.plan.next_due_on, late_fee_cents: 7500 });
  await q("SELECT public.rentals_rent_sweep()");
  const after = await ledger(L, HOME);
  check("changing only the late fee owes nothing new", after?.balance_cents === 0 && after.charges.length === 1 && after.plan.late_fee_cents === 7500 && after.plan.next_due_on === before.plan.next_due_on, after);
  await db.exec("DELETE FROM public.rental_rent_charges; DELETE FROM public.rental_rent_payments; DELETE FROM public.rental_rent_plans;");
  await q("INSERT INTO public.rental_rent_plans(tenancy_id, amount_cents, frequency, first_due_on, grace_days, late_fee_cents, pay_methods) VALUES ($1, 125000, 'monthly', $2, 3, 0, '{zelle}')", [HOME, await day(back)]);
  await plan(L, HOME, { amount_cents: 130000, first_due_on: before.plan.next_due_on });
  const kept = await ledger(L, HOME);
  check("rent the old schedule already owed is kept at its own amount", kept?.balance_cents === 125000 && kept.charges[0]?.amount_cents === 125000, kept);

  // A start typed far out by mistake can be moved back, but never onto a rent already charged.
  const real = before.plan.next_due_on;
  let far = 300; while (Number((await day(far)).slice(8)) > 28) far++;
  const saved = (r) => !r?.error;
  check("a mistyped start is saved as typed", saved(await plan(L, HOME, { amount_cents: 130000, first_due_on: await day(far) })));
  const typo = await ledger(L, HOME);
  check("the record still says the first day a change may start", typo?.plan.first_due_on === await day(far) && typo.plan.earliest_start_on === real, typo?.plan);
  check("it still can't start before the next rent, whatever the new frequency", (await plan(L, HOME, { frequency: "weekly", amount_cents: 30000, first_due_on: await day(today) }))?.error === "rent_starts_too_early");
  // Mistyped twice, the second time with the frequency too: the day comes from the rent really charged.
  await plan(L, HOME, { frequency: "weekly", amount_cents: 130000, first_due_on: await day(far) });
  check("a week after the last rent is not enough when that rent was a month's", (await plan(L, HOME, { frequency: "weekly", amount_cents: 30000, first_due_on: await day(7) }))?.error === "rent_starts_too_early");
  check("moved back to the next rent day", saved(await plan(L, HOME, { amount_cents: 130000, first_due_on: real })));
  await q("SELECT public.rentals_rent_sweep()");
  const back2 = await ledger(L, HOME);
  check("fixed: the same one rent is owed, and the next one is on its day", back2?.balance_cents === 125000 && back2.charges.length === 1 && back2.plan.next_due_on === real, back2);
  // The reviewer's case: weekly from today, a change typed 300 days out, fixed to next week.
  await db.exec("DELETE FROM public.rental_rent_charges; DELETE FROM public.rental_rent_payments; DELETE FROM public.rental_rent_plans;");
  const weekly = async (n) => plan(L, HOME, { frequency: "weekly", amount_cents: 30000, first_due_on: await day(n) });
  await weekly(2);
  check("before any rent is charged a start can move freely", saved(await weekly(300)) && saved(await weekly(0)));
  await q("SELECT public.rentals_rent_sweep()");
  await weekly(300);
  check("weekly: tomorrow is too early, next week is fine", (await weekly(1))?.error === "rent_starts_too_early" && saved(await weekly(7)), await ledger(L, HOME));
  // As the sections below expect it: the monthly rent, one charge owed.
  await db.exec("DELETE FROM public.rental_rent_charges; DELETE FROM public.rental_rent_payments; DELETE FROM public.rental_rent_plans;");
  await q("INSERT INTO public.rental_rent_plans(tenancy_id, amount_cents, frequency, first_due_on, grace_days, late_fee_cents, pay_methods) VALUES ($1, 125000, 'monthly', $2, 3, 0, '{zelle}')", [HOME, await day(back)]);
  await plan(L, HOME, { amount_cents: 130000, first_due_on: real });
});

await section("HOM-06 a forgiven rent is told and can be put back", async () => {
  await clearNotices();
  const [c] = (await ledger(L, HOME)).charges;
  check("the tenant cannot forgive or put back", (await one(T, "SELECT public.rentals_waive_rent_charge($1) AS v", [c.id]))?.error === "charge_not_found" && (await one(T, "SELECT public.rentals_unwaive_rent_charge($1) AS v", [c.id]))?.error === "charge_not_found");
  await one(L, "SELECT public.rentals_waive_rent_charge($1) AS v", [c.id]);
  let n = await notices(T);
  check("the tenant hears it, at their home", n.length === 1 && n[0].title === "Rent forgiven" && n[0].message.includes("$1,250.00") && n[0].link.startsWith(`/rentals?tab=rent&home=${HOME}`), n);
  const w = await ledger(L, HOME);
  check("the ledger says it can be put back", w.balance_cents === 0 && w.charges[0].waived === true && w.charges[0].restorable === true, w.charges);
  await one(L, "SELECT public.rentals_unwaive_rent_charge($1) AS v", [c.id]);
  n = await notices(T);
  check("put back: owed again, and told", (await ledger(T, HOME)).balance_cents === 125000 && n.some((x) => x.title === "Rent put back"), n);
  await q("UPDATE public.rental_rent_charges SET late_fee_cents = 5000, grace_days = 0 WHERE id = $1", [c.id]);
  await q("SELECT public.rentals_rent_sweep()");
  check("a rent put back never earns a late fee", (await ledger(T, HOME)).charges.every((x) => x.kind === "rent"));
  await q("UPDATE public.rental_rent_charges SET waived_at = now() - interval '31 days' WHERE id = $1", [c.id]);
  check("after 30 days it stays forgiven", (await ledger(L, HOME)).charges[0].restorable === false && (await one(L, "SELECT public.rentals_unwaive_rent_charge($1) AS v", [c.id]))?.error === "charge_not_restorable");
});

await section("HOM-28 HOM-43 a property can be fixed or removed without breaking the proof rule", async () => {
  const add = (z, uid = L) => one(uid, "SELECT public.rentals_create_property('Elm house', '9 Elm Street', 'Lafayette', $1) AS v", [z]);
  await db.exec("INSERT INTO public.louisiana_zip_parishes(zip_code, parish, city) VALUES ('70501', 'Lafayette', 'Lafayette'), ('70582', 'St. Martin', 'St. Martinville') ON CONFLICT DO NOTHING");
  check("Houston is refused in words", (await add("77002"))?.error === "zip_not_in_louisiana");
  const p = await add("70501");
  const fix = (uid, street, label = "Elm house", zip = "70501") => one(uid, "SELECT public.rentals_update_property($1, $2, $3, 'Lafayette', $4) AS v", [p, label, street, zip]);
  await q("UPDATE public.rental_properties SET ownership_status = 'pending_review', ownership_proof_path = $2, ownership_submitted_at = now() WHERE id = $1", [p, `${L}/rentals/${p}/proof.pdf`]);
  check("only the owner fixes it", (await fix(T, "19 Elm Street"))?.error === "property_not_found");
  check("a new name keeps the proof waiting", (await fix(L, "9 Elm Street", "Elm cottage")) === false && (await q("SELECT ownership_status AS s FROM public.rental_properties WHERE id = $1", [p]))[0].s === "pending_review");
  const moved = await fix(L, "19 Elm Street");
  const [row] = await q("SELECT street_address, ownership_status, ownership_proof_path FROM public.rental_properties WHERE id = $1", [p]);
  check("a new address needs its own proof", moved === true && row.street_address === "19 Elm Street" && row.ownership_status === "needs_proof" && row.ownership_proof_path === null, row);
  check("a bad ZIP is refused here too", (await fix(L, "19 Elm Street", "Elm house", "77002"))?.error === "zip_not_in_louisiana");
  await q("UPDATE public.rental_properties SET ownership_status = 'approved' WHERE id = $1", [p]);
  check("an approved address can't move", (await fix(L, "21 Elm Street"))?.error === "address_is_approved");
  const u = await one(L, "SELECT public.rentals_add_unit($1, 'Man') AS v", [p]);
  await one(L, "SELECT public.rentals_rename_unit($1, 'Main') AS v", [u]);
  check("a unit is renamed", (await q("SELECT label FROM public.rental_units WHERE id = $1", [u]))[0].label === "Main");
  const inviteOnly = await one(L, "SELECT public.rentals_invite_tenant($1) AS v", [u]);
  check("an unused invite does not hold a unit", typeof inviteOnly === "string" && (await one(L, "SELECT public.rentals_remove_unit($1) AS v", [u])) !== undefined && (await q("SELECT 1 FROM public.rental_units WHERE id = $1", [u])).length === 0);
  await one(L, "SELECT public.rentals_remove_property($1) AS v", [p]);
  check("an empty property is removed", (await q("SELECT 1 FROM public.rental_properties WHERE id = $1", [p])).length === 0);
  check("a home with a tenant stays, records and all", (await one(L, "SELECT public.rentals_remove_property($1) AS v", [PROP]))?.error === "place_in_use" && (await one(L, "SELECT public.rentals_remove_unit($1) AS v", [UNIT]))?.error === "place_in_use");
  check("someone else removes nothing", (await one(T, "SELECT public.rentals_remove_property($1) AS v", [PROP]))?.error === "property_not_found");
  const taken = await add("70501");
  await q("UPDATE public.rental_properties SET listings_taken_down_at = now() WHERE id = $1", [taken]);
  check("a taken-down home can't be moved or removed to escape it", (await one(L, "SELECT public.rentals_remove_property($1) AS v", [taken]))?.error === "property_taken_down" && (await one(L, "SELECT public.rentals_update_property($1, 'Elm house', '77 Pine Street', 'Lafayette', '70501') AS v", [taken]))?.error === "property_taken_down");
});

await section("HOM-19 HOM-20 HOM-27 HOM-37 finding a home, and how a listing ends", async () => {
  await db.exec("SET session_replication_role = replica");
  const list = async (id, rent, freq, city, zip, unit = null) => {
    const prop = unit ? PROP : ID(id);
    if (!unit) await q("INSERT INTO public.rental_properties(id, owner_id, label, street_address, city, zip_code, ownership_status) VALUES ($1, $2, 'House', '1 Some Street', $3, $4, 'approved')", [prop, L, city, zip]);
    unit ??= (await q("INSERT INTO public.rental_units(property_id, owner_id, label) VALUES ($1, $2, 'Main') RETURNING id", [prop, L]))[0].id;
    const [r] = await q(`INSERT INTO public.rental_listings(owner_id, property_id, unit_id, kind, status, headline, rent_cents, rent_frequency, beds, baths, available_on, published_at, expires_at, slug)
      VALUES ($1, $2, $3, 'rent', 'live', $4, $5, $6, 2, 1, '2027-01-01', now(), now() + interval '20 days', substr(md5($4), 1, 12)) RETURNING id`, [L, prop, unit, `Home ${id} here`, rent, freq]);
    return r.id;
  };
  const weekly = await list(6, 45000, "weekly", "St. Martinville", "70582");
  const cheap = await list(7, 49000, "monthly", "Laffayette", "70501");
  const rented = await list(8, 125000, "monthly", null, null, UNIT);
  await db.exec("SET session_replication_role = origin");
  const browse = async (city, max = null) => { const r = await as(T, "SELECT id FROM public.rentals_browse_listings($1, NULL, $2)", [city, max]); return Array.isArray(r) ? r.map((x) => x.id) : r; };
  check("$450 a week is not under $500 a month", JSON.stringify(await browse(null, 50000)) === JSON.stringify([cheap]), await browse(null, 50000));
  check("$450 a week is under $2,000 a month", (await browse(null, 200000)).includes(weekly));
  for (const typed of ["Lafayette, LA", "Lafay", "lafayette louisiana", "70501", "705", "Lafayette 70501"]) {
    const got = await browse(typed);
    check(`"${typed}" finds the Lafayette homes, the misspelled one too`, Array.isArray(got) && got.includes(cheap) && got.includes(rented), got);
  }
  check("St Martinville, Saint Martinville and St. Martinville are one town", (await browse("St Martinville")).includes(weekly) && (await browse("Saint Martinville, LA")).includes(weekly) && !(await browse("St Martinville")).includes(cheap));
  check("a town with nothing finds nothing", (await browse("Houma")).length === 0 && (await browse("%")).length === 0);

  await one(T, "SELECT public.rentals_set_saved_home($1, true) AS v", [cheap]);
  await db.exec("SET session_replication_role = replica");
  await q(`INSERT INTO public.rental_listings(id, owner_id, property_id, unit_id, kind, status, headline, rent_cents, rent_frequency, beds, baths, available_on, slug)
    SELECT gen_random_uuid(), $1, $2, (SELECT id FROM public.rental_units WHERE property_id = $2 LIMIT 1), 'rent', 'removed', 'Gone home', 90000, 'monthly', 1, 1, '2027-01-01', substr(md5(g::text), 1, 12) FROM generate_series(1, 120) g`, [L, ID(6)]);
  await q("INSERT INTO public.saved_homes(user_id, listing_id) SELECT $1, id FROM public.rental_listings WHERE headline = 'Gone home'", [T]);
  await db.exec("SET session_replication_role = origin");
  check("homes no longer listed don't fill the 100", (await one(T, "SELECT public.rentals_set_saved_home($1, true) AS v", [weekly])) === true);

  await clearNotices();
  await q("UPDATE public.rental_listings SET expires_at = now() + interval '2 days' WHERE id = $1", [cheap]);
  await q("SELECT public.rentals_rent_sweep()"); await q("SELECT public.rentals_rent_sweep()");
  let n = (await notices(L)).filter((x) => /listing/i.test(x.title));
  check("3 days before the end the owner is told once, with the page that renews it", n.length === 1 && n[0].title === "Your listing ends soon" && n[0].link === `/rentals/listings/${cheap}/edit`, n);
  await q("UPDATE public.rental_listings SET expires_at = now() + interval '1 minute' WHERE id = $1", [cheap]);
  await q("SELECT public.rentals_rent_sweep()");
  n = (await notices(L)).filter((x) => /listing/i.test(x.title));
  check("and on the last day", n.some((x) => x.title === "Last day for your listing"), n);
});

const LEASE = { term_kind: "fixed", start_date: "2027-02-01", end_date: "2028-01-31", early_move_in: false, monthly_notice_days: "30", rent_amount: "$1,250.00", rent_due_day: "1", late_after_day: "5", first_rent_amount: "1250", deposit_amount: "1250", late_fee: "50" };
await section("HOM-09 impossible lease terms are refused by the server", async () => {
  const bad = async (over) => (await q("SELECT public.rentals_lease_bad_terms($1::jsonb) AS v", [JSON.stringify({ ...LEASE, ...over })]))[0].v.join(",");
  check("a real lease passes", (await bad({})) === "", await bad({}));
  check("the finding's own lease is refused, each answer named", (await bad({ end_date: "2026-02-01", rent_due_day: "45", monthly_notice_days: "2" })) === "end_date,late_after_day,monthly_notice_days,rent_due_day", await bad({ end_date: "2026-02-01", rent_due_day: "45", monthly_notice_days: "2" }));
  check("no rent, no such day, words for money", (await bad({ rent_amount: "0", start_date: "2027-02-30", deposit_amount: "one month" })) === "deposit_amount,end_date,rent_amount,start_date" || (await bad({ rent_amount: "0", start_date: "2027-02-30", deposit_amount: "one month" })) === "deposit_amount,rent_amount,start_date", await bad({ rent_amount: "0", start_date: "2027-02-30", deposit_amount: "one month" }));
  check("month to month needs no end date", (await bad({ term_kind: "monthly", end_date: undefined })) === "");
  // The real send, with every blank filled.
  const keys = (await q("SELECT public.rentals_lease_missing('la-2026-10-14', '{}'::jsonb) AS v"))[0].v;
  const YES = ["as_is", "pets_allowed", "no_smoking_property", "picture_hooks_ok", "ac_landlord", "filters_supplied", "sale_ends_lease", "early_exit", "accelerate", "notice_waiver", "federal_mortgage", "assume_condition", "built_before_1978", "flood_disclosure", "daily_late", "early_move_in"];
  const full = (over) => ({ ...Object.fromEntries(keys.map((k) => [k, YES.includes(k) ? false : "x"])), ...LEASE, foreclosure: "none", insurance: "recommended", ...over });
  const send = async (fields) => {
    const id = await one(L, "SELECT public.rentals_lease_save($1, 'la-2026-10-14', $2::jsonb) AS v", [HOME, JSON.stringify(fields)]);
    if (typeof id !== "string") return id;
    const r = await one(L, "SELECT public.rentals_lease_send($1, 'la-2026-10-14', $2::jsonb, $3, 'Lena Example', true, '{}') AS v", [id, JSON.stringify(fields), "a".repeat(64)]);
    return r?.error ?? id;
  };
  check("sending an impossible lease is refused", (await send(full({ end_date: "2026-02-01" }))) === "lease_terms_impossible");
  await clearNotices();
  const id = await send(full({}));
  check("a real one is sent, and its notice opens the tenant's home", /^[0-9a-f-]{36}$/.test(id) && (await notices(T)).some((x) => x.title === "Lease ready to sign" && x.link.startsWith(`/rentals?tab=rent&home=${HOME}`)), [id, await notices(T)]);
  await db.exec("SET session_replication_role = replica; UPDATE public.rental_listings SET status = 'live', expires_at = now() + interval '9 days' WHERE headline = 'Home 8 here'; SET session_replication_role = origin;");
  const [l] = await q("SELECT sent_at::text AS s, body_sha256 AS h FROM public.rental_leases WHERE id = $1", [id]);
  const signed = await one(T, "SELECT public.rentals_lease_sign($1, $2::timestamptz, $3, 'Tomas Example', true, '{}') AS v", [id, l.s, l.h]);
  const [li] = await q("SELECT status FROM public.rental_listings WHERE headline = 'Home 8 here'");
  if (li) check("HOM-27 signing the lease takes the home out of Browse", li.status === "leased", [li, signed]);
});

await section("HOM-42 the receipt can name both people and the street", async () => {
  const l = await ledger(T, HOME);
  check("names and the street, to the two sides only", l?.tenant_name === "Tomas E." && l.landlord_name === "Lena E." && l.home.street_address === "214 Oak Street" && (await ledger(S, HOME))?.error === "tenancy_not_found", l);
});

await section("HOM-14 HOM-15 HOM-35 a repair ends the way it really ended", async () => {
  const file = async (words = "The back door lock is broken", urgency = "soon") => one(T, "SELECT public.rentals_file_request($1, 'repairs', $2, $3, '', false, false, '', NULL) AS v", [HOME, words, urgency]);
  const status = async (id) => (await q("SELECT status FROM public.maintenance_requests WHERE id = $1", [id]))[0].status;
  const NO = "SELECT public.rentals_decline_request($1, $2, $3) AS v";
  const a = await file();
  await clearNotices();
  await one(L, NO, [a, "handle_myself", null]);
  check("'I'll handle it myself' is not a no", (await status(a)) === "landlord_handling" && (await notices(T))[0]?.title === "Your landlord is taking care of it", await notices(T));
  const FIXED = "SELECT public.rentals_tenant_answer_fixed($1, $2, $3) AS v";
  check("a stranger can't answer for the tenant", (await one(S, FIXED, [a, true, null]))?.error === "request_not_found");
  await one(T, FIXED, [a, false, "Still sticks"]);
  check("not fixed: it stays open and the landlord hears it", (await status(a)) === "landlord_handling" && (await notices(L)).some((x) => x.title === "Tenant says it's NOT fixed"));
  await one(T, FIXED, [a, true, null]);
  check("fixed: it closes", (await status(a)) === "done");
  const b = await file();
  await one(L, "SELECT public.rentals_approve_request($1) AS v", [b]);
  await one(L, NO, [b, "not_my_responsibility", null]);
  check("an approved request with no job can be turned down", (await status(b)) === "declined");
  const c = await file();
  await one(L, "SELECT public.rentals_approve_request($1) AS v", [c]);
  await one(L, "SELECT public.rentals_close_request($1) AS v", [c]);
  check("or marked done, and the tenant is asked", (await status(c)) === "done" && (await notices(T)).some((x) => x.title === "Was your repair fixed?"));
  await one(T, FIXED, [c, false, null]);
  check("the tenant's no opens it again, and a job can then be posted", (await status(c)) === "landlord_handling" && (await one(L, "SELECT public.rentals_approve_request($1) AS v", [c])) !== undefined && (await status(c)) === "approved");
  // With a paid job.
  const JOB = ID(9);
  await db.exec("SET session_replication_role = replica");
  await q(`INSERT INTO public.jobs(id, title, description, category, budget, location, parish, customer_id, helper_id, status, payment_status, date_needed, start_time, helper_confirmed_at)
    VALUES ($1, 'Lock', 'x', 'handyman', 90, 'x', 'Lafayette', $2, $3, 'accepted', 'escrow', '2027-01-02', '09:00', now())`, [JOB, L, S]);
  await q("UPDATE public.maintenance_requests SET job_id = $2, visit_job_id = $2, visit_proposed_for = '2027-01-02T15:00:00Z', visit_proposed_at = now() WHERE id = $1", [c, JOB]);
  await db.exec("SET session_replication_role = origin");
  check("a repair with a live job can't be turned down or closed over", (await one(L, NO, [c, "handle_myself", null]))?.error === "repair_has_a_job" && (await one(L, "SELECT public.rentals_close_request($1) AS v", [c]))?.error === "repair_has_a_job");
  const VISIT = "SELECT public.rentals_decline_visit($1, $2::timestamptz, $3) AS v";
  await clearNotices();
  check("a time that changed since is refused", (await one(T, VISIT, [c, "2027-01-03T15:00:00Z", null]))?.error === "visit_time_changed");
  check("no phone numbers in the note", (await one(T, VISIT, [c, "2027-01-02T15:00:00Z", "call 337-555-0123"]))?.error === "contact_info_not_allowed");
  await one(T, VISIT, [c, "2027-01-02T15:00:00Z", "I work until 5"]);
  const [v] = await q("SELECT visit_proposed_for, visit_declined_at IS NOT NULL AS d FROM public.maintenance_requests WHERE id = $1", [c]);
  check("'that time doesn't work' reaches the Helpr with the note", v.visit_proposed_for === null && v.d === true && (await notices(S)).some((x) => x.title === "The tenant can't do that time" && x.message.includes("I work until 5")), await notices(S));
  await one(S, "SELECT public.rentals_propose_visit($1, now() + interval '3 days') AS v", [JOB]);
  check("the Helpr's next offer is told at once", (await notices(T)).some((x) => x.title === "A Helpr offered a visit time"), await notices(T));
  await db.exec(`SET session_replication_role = replica; DELETE FROM public.jobs WHERE id = '${JOB}'; SET session_replication_role = origin;`);
});

await section("HOM-22 HOM-23 every home has a chat, and an unread message is followed up", async () => {
  const OPEN = "SELECT public.rentals_open_home_talk($1) AS v", SEND = "SELECT public.rentals_send_talk_message($1, $2) AS v", VIEW = "SELECT public.rentals_talk_view($1) AS v";
  await clearNotices();
  const talk = await one(T, OPEN, [HOME]);
  check("a tenant opens the chat about their home, and the landlord opens the same one", typeof talk === "string" && (await one(L, OPEN, [HOME])) === talk, talk);
  check("a stranger opens nothing and reads nothing", (await one(S, OPEN, [HOME]))?.error === "tenancy_not_found" && (await one(S, VIEW, [talk]))?.error === "talk_not_found" && (await one(S, SEND, [talk, "hello"]))?.error === "talk_not_found");
  await one(T, SEND, [talk, "The rent went out Monday."]);
  const n = await notices(L);
  check("the landlord is told, with a link that opens the chat", n.length === 1 && n[0].link.startsWith(`/messages?section=homes&home_talk=${talk}`) && !n[0].message.includes("Monday"), n);
  const v = await one(L, VIEW, [talk]);
  check("each side sees the other's first name only", v?.other_label === "Tomas" && v.side === "owner" && v.open === true && v.listing_headline === "Oak Street duplex, A", v);
  check("phone numbers stay out", /contact details/.test((await one(T, SEND, [talk, "call 337-555-0123"]))?.error ?? ""));
  const mine = await one(L, "SELECT public.rentals_my_talks() AS v");
  check("it is in the landlord's inbox, unread", mine?.some((x) => x.talk_id === talk && x.unread === true && x.tenancy_id === HOME), mine);
  const exported = await q("SELECT public.export_my_data($1) AS v", [L]);
  check("the landlord's data export carries it", exported[0].v.home_talks.some((x) => x.id === talk) && exported[0].v.home_talk_messages.some((x) => x.talk_id === talk));
  await clearNotices();
  const at = async (h) => (await q("SELECT public.sweep_chat_unread_reminders(((public.shop_local_today() + 1) + make_interval(hours => $1)) AT TIME ZONE 'America/Chicago') AS v", [h]))[0].v;
  await q("UPDATE public.home_talk_messages SET created_at = ((public.shop_local_today() + 1) + interval '9 hours') AT TIME ZONE 'America/Chicago' WHERE talk_id = $1", [talk]);
  const first = await at(10), same = await at(10), second = await at(12), third = await at(15);
  check("reminded once at 15 minutes, once at 2 hours, then no more", first.home_chats === 1 && same.home_chats === 0 && second.home_chats === 1 && third.home_chats === 0 && !first.failed, [first, same, second, third]);
  await one(L, "SELECT public.rentals_mark_talk_read($1) AS v", [talk]);
});

await section("HOM-16 every notice opens the right side of Homes", async () => {
  const defs = await q("SELECT p.proname, pg_get_functiondef(p.oid) AS d FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.proname LIKE 'rentals\\_%'");
  check("no Homes function links a notice to bare /rentals", defs.filter((x) => x.d.includes("'/rentals'")).length === 0, defs.filter((x) => x.d.includes("'/rentals'")).map((x) => x.proname));
  await clearNotices();
  await one(T, "SELECT public.rentals_add_rent_payment($1, 1000, public.shop_local_today(), 'zelle') AS v", [HOME]);
  await one(L, "SELECT public.rentals_add_rent_payment($1, 1000, public.shop_local_today(), 'zelle') AS v", [HOME]);
  check("a payment to confirm opens Owning, a payment recorded opens Renting", (await notices(L))[0]?.link.startsWith(`/rentals?tab=own&home=${HOME}`) && (await notices(T))[0]?.link.startsWith(`/rentals?tab=rent&home=${HOME}`), [await notices(L), await notices(T)]);
  await clearNotices();
  await one(T, "SELECT public.rentals_end_tenancy($1, public.shop_local_today()) AS v", [HOME]);
  check("an ended tenancy opens the landlord's side", (await notices(L)).some((x) => x.title === "Tenancy ended" && x.link.startsWith("/rentals?tab=own&home=")), await notices(L));
});

// NEXT SECTIONS

console.log(`\n${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
