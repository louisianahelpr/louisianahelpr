#!/usr/bin/env node
/**
 * PGlite proof for the owner's Homes yes of 2026-12-30 (questions 43 to 46; HOM-10, HOM-12, HOM-13, HOM-32), on every
 * migration replayed in order: real landlords, tenants and a stranger call the real functions as signed-in members.
 *
 *   node src/test/pglite/homesLaw1230.pglite.mjs                       # GREEN (each migration applied 3x)
 *   SKIP=<part of a file name> node src/test/pglite/homesLaw1230.pglite.mjs   # RED: without that migration
 *   ONLY=HOM-13 node src/test/pglite/homesLaw1230.pglite.mjs           # one section
 */
import { readFileSync, readdirSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

// PGlite puts its whole source in a crash report: the words alone are enough.
process.on("uncaughtException", (e) => { console.log(`CRASHED: ${e.message}`); process.exit(1); });

const FIRST = "20261230171101";
const MIGS = readdirSync(MIGRATIONS_DIR).filter((f) => f >= FIRST && f.endsWith(".sql")).sort();
const db = await allMigrationsDb({ before: FIRST });
const q = async (sql, params) => (await db.query(sql, params)).rows;
let n = 0, bad = 0;
const check = (what, ok, saw) => {
  n += 1;
  if (!ok) bad += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${what}${ok || saw === undefined ? "" : ` | saw ${JSON.stringify(saw)?.slice(0, 600)}`}`);
};

const ID = (x) => `${String(x).repeat(8)}-0000-4000-8000-000000000000`;
const L = ID(1), T = ID(2), S = ID(3), T2 = ID(4), T3 = ID(6);
await db.exec(`
  INSERT INTO vault.secrets(name, secret) VALUES ('supabase_url', 'https://x.test'), ('service_role_key', 'k');
  UPDATE public.feature_switches SET audience = 'testers' WHERE key = 'rentals';
  SET session_replication_role = replica;`);
for (const [id, first] of [[L, "Lena"], [T, "Sam"], [S, "Sid"], [T2, "Alex"], [T3, "Kim"]]) {
  await q("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${first.toLowerCase()}@homes-proof.dev`]);
  await q(`INSERT INTO public.profiles(user_id, full_name, email, email_verified, date_of_birth, stripe_identity_verified)
           VALUES ($1, $2, $3, true, '1990-01-01', true) ON CONFLICT (user_id) DO NOTHING`, [id, `${first} Example`, `${first.toLowerCase()}@homes-proof.dev`]);
  await q("INSERT INTO public.notification_preferences(user_id) VALUES ($1) ON CONFLICT DO NOTHING", [id]);
}
// The hidden switch, on for these; a member with ID 5 stays outside it. The ID rule has its own proof.
await db.exec(`CREATE OR REPLACE FUNCTION public.feature_enabled_for_user(p_key text, p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $f$ SELECT p_user_id IS NOT NULL AND p_user_id <> '${ID(5)}' $f$;
  CREATE OR REPLACE FUNCTION public.is_identity_verified(p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT true $f$;`);
await q("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, 'o@homes-proof.dev', now())", [ID(5)]);
await db.exec("SET session_replication_role = origin");

/** Call as a signed-in member (role authenticated). Answers the rows, or { error, code }. */
async function as(uid, sql, params) {
  await db.exec("BEGIN");
  try {
    await q("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true), set_config('request.jwt.claims', $3, true)",
      [uid ?? "", uid ? "authenticated" : "anon", uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);
    await db.exec(`SET LOCAL ROLE ${uid ? "authenticated" : "anon"}`);
    const rows = await q(sql, params);
    await db.exec("COMMIT");
    return rows;
  } catch (e) {
    await db.exec("ROLLBACK");
    return { error: e.message, code: e.code };
  }
}
const one = async (uid, sql, params) => { const r = await as(uid, sql, params); return Array.isArray(r) ? r[0]?.v : r; };
/** The server itself (the service key), as the edge functions and the daily jobs call. */
const server = async (sql, params) => { try { return (await q(sql, params))[0]?.v; } catch (e) { return { error: e.message, code: e.code }; } };
const notices = (uid) => q("SELECT title, message, link FROM public.notifications WHERE user_id = $1 ORDER BY created_at, id", [uid]);
const clearNotices = () => db.exec("DELETE FROM public.sms_messages; DELETE FROM public.notifications; DELETE FROM net.http_request_queue;");
const [{ today }] = await q("SELECT public.shop_local_today()::text AS today");
const day = (offset) => new Date(Date.parse(`${today}T12:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
const section = async (name, run) => {
  if (process.env.ONLY && !name.startsWith(process.env.ONLY)) return;
  console.log(`\n${name}`);
  try { await run(); } catch (e) { check(`${name} ran to the end`, false, e.message); }
};

/** A property of Lena's with one unit. */
async function place(label, street) {
  const prop = await one(L, "SELECT public.rentals_create_property($1, $2, 'Lafayette', '70501') AS v", [label, street]);
  if (typeof prop !== "string") throw new Error(`no property: ${JSON.stringify(prop)}`);
  await q("UPDATE public.rental_properties SET ownership_status = 'approved' WHERE id = $1", [prop]);
  return { prop, unit: await one(L, "SELECT public.rentals_add_unit($1, 'A') AS v", [prop]) };
}
/** A live tenancy: invited, joined, confirmed, and connected `ago` days back. */
async function join(tenant, unit, ago = 200) {
  const token = await one(L, "SELECT public.rentals_invite_tenant($1) AS v", [unit]);
  const id = await one(tenant, "SELECT public.rentals_accept_invite($1) AS v", [token]);
  if (typeof id !== "string") throw new Error(`did not join: ${JSON.stringify([token, id])}`);
  await one(L, "SELECT public.rentals_confirm_tenant($1, true) AS v", [id]);
  await q("UPDATE public.rental_tenancies SET accepted_at = now() - make_interval(days => $2) WHERE id = $1", [id, ago]);
  return id;
}
const END = "SELECT public.rentals_end_tenancy($1, $2::date) AS v";
const status = async (id) => (await q("SELECT status FROM public.rental_tenancies WHERE id = $1", [id]))[0]?.status;

// A tenancy that ended BEFORE this work (an old row), made through the old door.
const OLD = await place("Old house", "9 Elm Street");
const oldT = await join(S, OLD.unit);
await one(L, "SELECT public.rentals_set_deposit($1, 90000, $2::date) AS v", [oldT, day(-150)]);
await one(L, "SELECT public.rentals_end_tenancy($1) AS v", [oldT]);

const errors = [];
for (const m of MIGS) {
  if (process.env.SKIP && m.includes(process.env.SKIP)) { console.log(`SKIP ${m} (expect FAILs)`); continue; }
  for (let i = 1; i <= 3; i++) {
    try { await db.exec(readFileSync(MIGRATIONS_DIR + m, "utf8")); } catch (e) { errors.push(`${m} (time ${i}): ${e.message}`); await db.exec("ROLLBACK"); }
  }
}
check("every new migration applies 3 times", errors.length === 0, errors);

await section("HOM-13 the deposit deadline counts from the day the lease ended", async () => {
  const { unit } = await place("Oak house", "1 Oak Street");
  const t = await join(T, unit);
  await one(L, "SELECT public.rentals_set_deposit($1, 120000, $2::date) AS v", [t, day(-190)]);
  check("a stranger cannot end it", (await one(S, END, [t, day(-20)]))?.error === "tenancy_not_found");
  check("nor someone signed out", /permission denied/.test((await one(null, END, [t, day(-20)]))?.error ?? ""));
  const none = await one(L, END, [t, null]);
  check("no day is refused, never read as today", none?.error === "lease_end_day_required" && none?.code === "22023", none);
  const short = await one(L, "SELECT public.rentals_end_tenancy($1) AS v", [t]);
  check("the old call without a day is refused the same way", short?.error === "lease_end_day_required", short);
  check("a day to come is refused", (await one(L, END, [t, day(1)]))?.error === "bad_lease_end_day");
  check("a day before the two were connected is refused", (await one(L, END, [t, day(-201)]))?.error === "bad_lease_end_day");
  check("nothing changed after the refusals", (await status(t)) === "active");
  await clearNotices();
  check("the landlord ends it twenty days late, with the real day", (await one(L, END, [t, day(-20)]))?.error === undefined);
  const again = await one(L, END, [t, day(-1)]);
  const [row] = await q("SELECT status, lease_ended_on::text AS on, ended_by FROM public.rental_tenancies WHERE id = $1", [t]);
  check("a second tap is refused and the first day stays", again?.error === "tenancy_not_found" && row?.on === day(-20) && row?.ended_by === "landlord", [again, row]);
  const [{ due }] = await q("SELECT ($1::date + interval '1 month')::date::text AS due", [day(-20)]);
  const dl = await one(L, "SELECT public.rentals_deposit($1) AS v", [t]);
  const dt = await one(T, "SELECT public.rentals_deposit($1) AS v", [t]);
  check("both sides read the same day and the same deadline, a month after it", dl?.deposit?.return_by === due && dt?.deposit?.return_by === due && dl?.lease_ended_on === day(-20), [dl, due]);
  const told = await notices(T);
  check("the tenant is told the day the landlord gave", told.length === 1 && told[0].message.includes("They say the lease ended") && told[0].message.includes("message them under Homes"), told);
  await clearNotices();
  await q("SELECT public.rentals_deposit_sweep()");
  const [reminder] = (await notices(L)).filter((x) => /deposit/i.test(x.title) && x.link.includes(t));
  const [{ words }] = await q("SELECT to_char($1::date, 'FMMon FMDD') AS words", [due]);
  check("the reminder names that deadline", reminder?.message.includes(words), [reminder, words]);

  const t2 = await join(T2, unit);
  await one(L, "SELECT public.rentals_set_deposit($1, 50000, $2::date) AS v", [t2, day(-190)]);
  await clearNotices();
  await one(T2, END, [t2, day(-40)]);
  const [toL] = await notices(L);
  check("the landlord is told the day and the deadline when the tenant leaves", /They say the lease ended .*by .* \(La\. R\.S\. 9:3251\)/.test(toL?.message ?? ""), toL);
  await clearNotices();
  await q("SELECT public.rentals_deposit_sweep()");
  check("a lease that ended 40 days ago is overdue at once", (await notices(L)).some((x) => x.title === "Deposit return is overdue"), await notices(L));

  const o = await one(L, "SELECT public.rentals_deposit($1) AS v", [oldT]);
  const [{ olddue }] = await q("SELECT ((ended_at AT TIME ZONE 'America/Chicago')::date + interval '1 month')::date::text AS olddue FROM public.rental_tenancies WHERE id = $1", [oldT]);
  check("a tenancy that ended before this keeps the deadline it had", o?.deposit?.return_by === olddue, [o, olddue]);

  const token = await one(L, "SELECT public.rentals_invite_tenant($1) AS v", [unit]);
  const [inv] = await q("SELECT id FROM public.rental_tenancies WHERE unit_id = $1 AND status = 'invited'", [unit]);
  check("an unused invite is still cancelled without a day", typeof token === "string" && (await one(L, "SELECT public.rentals_end_tenancy($1) AS v", [inv.id]))?.error === undefined && (await status(inv.id)) === "revoked");
  const [{ jan }] = await q("SELECT public.rentals_deposit_due('2027-01-31', now())::text AS jan");
  check("one month after Jan 31 is Feb 28", jan === "2027-02-28", jan);
  const fns = await q("SELECT p.oid::regprocedure::text AS f, p.proacl::text AS acl FROM pg_proc p WHERE proname IN ('rentals_end_tenancy', 'rentals_deposit_due')");
  check("one door to end a tenancy, never open to a signed-out visitor; the counter is server-only",
    fns.length === 2 && fns.every((x) => !/(^|[{,])(anon)?=X/.test(x.acl)) && !/authenticated=X/.test(fns.find((x) => x.f.startsWith("rentals_deposit_due")).acl), fns);
});

await section("HOM-12 the fair housing word check, in English and Spanish", async () => {
  const flags = async (t) => (await q("SELECT public.rentals_listing_wording_flags($1) AS v", [t]))[0].v;
  const CAUGHT = [
    ["Adults preferred", "adults only"], ["Adults-only building", "adults only"], ["We prefer quiet adults", "adults only"],
    ["Not suitable for children", "no kids"], ["Unsuitable for small children", "no kids"], ["Children are not allowed", "no kids"], ["Ideal for a childless couple", "no kids"],
    ["Must speak English", "english only"], ["English is required", "english only"],
    ["Christian landlord looking for God-fearing tenant", "religion"], ["No Muslims", "religion"],
    ["No ESA or service dogs", "no disabilities"], ["No pets or service animals", "no disabilities"], ["Service animals not allowed", "no disabilities"],
    ["No blacks", "race or origin"], ["Whites only", "race or origin"], ["Nice white family wanted", "race or origin"],
    ["Females preferred", "men or women only"], ["No veterans", "no military"], ["No braids", "hairstyle"],
    ["Section 8 not accepted", "no vouchers"], ["No housing vouchers accepted", "no vouchers"], ["We don't accept vouchers", "no vouchers"],
    ["Solo adultos, no niños", "adults only"], ["Solo adultos, no niños", "no kids"], ["SÓLO ADULTOS", "adults only"], ["Se prefieren adultos", "adults only"],
    ["No se aceptan niños", "no kids"], ["Pareja sin hijos", "no kids"], ["Niños no.", "no kids"], ["No menores de edad", "no kids"], ["No apto para niños", "no kids"], ["No se rentan a familias", "no families"],
    ["No se aceptan familias", "no families"], ["Solo mujeres", "men or women only"], ["Se prefiere una mujer", "men or women only"],
    ["Solo cristianos", "religion"], ["Buscamos familia católica", "religion"], ["Inquilino temeroso de Dios", "religion"],
    ["Solo hispanos", "race or origin"], ["Preferimos una familia blanca", "race or origin"], ["No mexicanos", "race or origin"],
    ["Solo ciudadanos", "citizens only"], ["No inmigrantes", "citizens only"], ["Debe hablar inglés", "english only"], ["Tiene que hablar inglés", "english only"],
    ["No se aceptan personas con discapacidad", "no disabilities"], ["No animales de servicio", "no disabilities"],
    ["No aceptamos sección 8", "no vouchers"], ["No militares", "no military"], ["No embarazadas", "no pregnant"], ["Ideal para una pareja", "perfect for"],
    ["Solo jubilados", "seniors only"], ["Solo parejas", "couples only"], ["Solo solteros", "singles only"], ["No rastas ni trenzas", "hairstyle"],
  ];
  const missed = [];
  for (const [text, want] of CAUGHT) if (!(await flags(text)).includes(want)) missed.push([text, want, await flags(text)]);
  check(`each of ${CAUGHT.length} phrases about who may live there is caught`, CAUGHT.length > 45 && missed.length === 0, missed);
  const FINE = [
    "Bright white family room with new floors", "Black family sofa included", "White family-size kitchen", "Big white family bathroom", "White cabinets, black counters",
    "Near the church and two schools. Quiet street.", "Baptist hospital is 5 minutes away", "Close to the military base", "No pets. Service animals welcome", "No smoking",
    "Assistance animals are welcome", "Great for families", "Children welcome", "Two bedrooms, one bath, big yard", "Housing vouchers accepted", "Not wheelchair accessible yet, two steps at the door",
    "Sala familiar blanca con piso nuevo", "Cocina con muebles blancos", "Se aceptan niños y mascotas", "Animales de servicio bienvenidos", "Cerca de la iglesia católica", "Se habla inglés y español",
    "Aceptamos sección 8", "Casa familiar con patio grande", "Hay parque para niños cerca", "Dos cuartos, un baño", "Contratos no menores de 12 meses", "Parque para niños no lejos", "No fumar", "", "Freshly painted: solo negotiable closets",
  ];
  const wrong = [];
  for (const text of FINE) { const f = await flags(text); if (f.length > 0) wrong.push([text, f]); }
  check(`${FINE.length} plain facts about a home pass, a white family room among them`, FINE.length > 25 && wrong.length === 0, wrong);
  check("no text is no flag", JSON.stringify(await flags(null)) === "[]", await flags(null));
  const accents = "No nin\u0303os"; // the n and its tilde as two characters, as some keyboards send it
  check("an accent sent as two characters is read the same", (await flags(accents)).includes("no kids"), await flags(accents));
  const [{ sale }] = await q("SELECT public.homes_sale_wording_flags('Adults preferred. Make an offer') AS sale");
  check("a sale listing gets the same check, once each", JSON.stringify(sale) === JSON.stringify(["adults only", "make an offer"]), sale);
  check("the check is server-only", /permission denied/.test((await one(L, "SELECT public.rentals_listing_wording_flags('x') AS v"))?.error ?? ""));
});

await section("HOM-32 a landlord's account goes, the tenant's rent and deposit records stay three years", async () => {
  const LL = ID(7), RT = ID(8), RT2 = ID(9);
  await db.exec("SET session_replication_role = replica");
  for (const [id, first] of [[LL, "Lou"], [RT, "Rita"], [RT2, "Rob"]]) {
    await q("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${first.toLowerCase()}@homes-proof.dev`]);
    await q(`INSERT INTO public.profiles(user_id, full_name, email, email_verified, date_of_birth, stripe_identity_verified) VALUES ($1, $2, $3, true, '1990-01-01', true)`,
      [id, `${first} Example`, `${first.toLowerCase()}@homes-proof.dev`]);
    await q("INSERT INTO public.notification_preferences(user_id) VALUES ($1) ON CONFLICT DO NOTHING", [id]);
  }
  await db.exec("SET session_replication_role = origin");
  const prop = await one(LL, "SELECT public.rentals_create_property('Pine house', '7 Pine Street', 'Lafayette', '70501') AS v");
  await q("UPDATE public.rental_properties SET ownership_status = 'approved' WHERE id = $1", [prop]);
  const unit = await one(LL, "SELECT public.rentals_add_unit($1, 'B') AS v", [prop]);
  const joinLL = async (tenant) => {
    const token = await one(LL, "SELECT public.rentals_invite_tenant($1) AS v", [unit]);
    const id = await one(tenant, "SELECT public.rentals_accept_invite($1) AS v", [token]);
    await one(LL, "SELECT public.rentals_confirm_tenant($1, true) AS v", [id]);
    await q("UPDATE public.rental_tenancies SET accepted_at = now() - interval '200 days' WHERE id = $1", [id]);
    return id;
  };
  const t = await joinLL(RT), bare = await joinLL(RT2);
  await one(LL, "SELECT public.rentals_set_rent_plan($1, $2::jsonb) AS v", [t, JSON.stringify({ amount_cents: 100000, frequency: "monthly", first_due_on: `${day(20).slice(0, 8)}05` > today ? `${day(20).slice(0, 8)}05` : `${day(40).slice(0, 8)}05`, grace_days: 5, late_fee_cents: 5000, pay_methods: ["zelle"], lease_ends_on: null })]);
  await one(LL, "SELECT public.rentals_add_rent_payment($1, 80000, $2::date, 'zelle') AS v", [t, today]);
  await one(LL, "SELECT public.rentals_set_deposit($1, 120000, $2::date) AS v", [t, day(-190)]);
  await one(RT, "SELECT public.rentals_set_forwarding_address($1, '500 New Street, Lafayette, LA 70503') AS v", [t]);
  const LEDGER = "SELECT public.rentals_rent_ledger($1) AS v", DEP = "SELECT public.rentals_deposit($1) AS v", ENDED = "SELECT coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) AS v FROM public.rentals_my_ended_deposits() e";
  const before = await one(RT, LEDGER, [t]);
  check("the tenancy has a schedule, a payment and a deposit", before?.plan?.amount_cents === 100000 && before?.payments?.length === 1 && before?.landlord_name === "Lou E.", before);

  const WAIT = "SELECT public.rentals_deposit_to_settle($1) AS v";
  check("a deposit with no statement holds the deletion", (await server(WAIT, [LL])) === t, await server(WAIT, [LL]));
  check("it never holds the tenant's own deletion, nor a landlord with none, nor nobody", (await server(WAIT, [RT])) === null && (await server(WAIT, [S])) === null && (await server(WAIT, [null])) === null);
  for (const f of ["rentals_deposit_to_settle($1)", "rentals_keep_records($1)", "rentals_keep_record($1)", "rentals_rent_ledger_of($1, $1)", "rentals_deposit_of($1, $1)", "rentals_kept_record($1, $1, 'rent')"]) {
    check(`no member can call ${f.split("(")[0]}`, /permission denied/.test((await one(LL, `SELECT public.${f} AS v`, [LL]))?.error ?? ""));
  }
  check("no member can read or write the kept copies", /permission denied/.test((await one(RT, "SELECT count(*) AS v FROM public.rental_kept_records"))?.error ?? ""));
  await one(LL, END, [t, day(-3)]);
  check("ending the tenancy does not settle the deposit", (await server(WAIT, [LL])) === t);
  await one(LL, "SELECT public.rentals_settle_deposit($1, 90000, $2::jsonb, $3::date) AS v", [t, JSON.stringify([{ reason: "Broken window", amount_cents: 30000 }]), today]);
  check("once the statement is sent, nothing holds it", (await server(WAIT, [LL])) === null);

  const settled = { rent: await one(RT, LEDGER, [t]), dep: await one(RT, DEP, [t]) };
  check("the records are kept before anything is removed (one; the other home had none)", (await server("SELECT public.rentals_keep_records($1) AS v", [LL])) === 1);
  check("nobody at all keeps nothing", (await server("SELECT public.rentals_keep_records(NULL) AS v")) === 0);
  await q("UPDATE public.profiles SET full_name = 'Deleted User' WHERE user_id = $1", [LL]);
  check("a deletion tried again keeps the landlord's name", (await server("SELECT public.rentals_keep_records($1) AS v", [LL])) === 1
    && (await q("SELECT rent ->> 'landlord_name' AS n FROM public.rental_kept_records WHERE tenancy_id = $1", [t]))[0]?.n === "Lou E.");
  check("while the tenancy is still here the tenant reads the live record", JSON.stringify((await one(RT, LEDGER, [t]))?.kept_until) === undefined);
  await clearNotices();
  await q("DELETE FROM auth.users WHERE id = $1", [LL]);
  check("the property and the tenancy are gone with the account", (await q("SELECT 1 FROM public.rental_tenancies WHERE id = ANY($1)", [[t, bare]])).length === 0);

  const rent = await one(RT, LEDGER, [t]), dep = await one(RT, DEP, [t]);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  check("the tenant still reads every charge and payment, the balance, the home and the landlord's name",
    same(rent?.payments, settled.rent.payments) && same(rent?.charges, settled.rent.charges) && rent?.balance_cents === settled.rent.balance_cents && same(rent?.home, settled.rent.home)
      && rent?.home?.street_address === "7 Pine Street" && rent?.landlord_name === "Lou E.", rent);
  check("and the deposit with its itemized statement", same(dep?.deposit, settled.dep.deposit) && dep?.deposit?.deductions?.[0]?.reason === "Broken window", dep);
  const [{ until }] = await q("SELECT (public.shop_local_today() + interval '3 years')::date::text AS until");
  check("read-only, for three years", rent?.open === false && rent?.kept_until === until && dep?.kept_until === until, [rent?.kept_until, until]);
  const list = await one(RT, ENDED);
  check("their Homes screen lists it, and says until when", list?.length === 1 && list[0].tenancy_id === t && list[0].side === "tenant" && list[0].label === "Pine house" && list[0].kept_until === until && list[0].settled === true, list);
  const told = await notices(RT), told2 = await notices(RT2);
  check("the tenant is told once, with the day", told.length === 1 && told[0].title === "Your landlord's account is closed" && told[0].message.includes("Pine house") && told[0].message.includes(until.slice(0, 4)), told);
  check("a tenant with nothing recorded is told so, and has no copy", told2.length === 1 && told2[0].message.includes("No rent or deposit was recorded") && (await one(RT2, ENDED))?.length === 0, told2);
  check("nobody else reads the copy", (await one(S, LEDGER, [t]))?.error === "tenancy_not_found" && (await one(RT2, DEP, [t]))?.error === "tenancy_not_found");
  check("nothing can be written to it", (await one(RT, "SELECT public.rentals_add_rent_payment($1, 1000, $2::date, 'zelle') AS v", [t, today]))?.error === "tenancy_not_found");
  const mine = await server("SELECT public.export_my_data($1) -> 'rental_kept_records' AS v", [RT]);
  check("Download my data has it", mine?.length === 1 && mine[0].tenancy_id === t, mine);

  await q("UPDATE public.rental_kept_records SET kept_until = $2::date WHERE tenancy_id = $1", [t, today]);
  await q("SELECT public.rentals_deposit_sweep()");
  check("it is there on its last day", (await one(RT, LEDGER, [t]))?.payments?.length === 1);
  await q("UPDATE public.rental_kept_records SET kept_until = $2::date WHERE tenancy_id = $1", [t, day(-1)]);
  check("the day after, it is over even before the sweep", (await one(RT, LEDGER, [t]))?.error === "tenancy_not_found");
  await q("SELECT public.rentals_deposit_sweep()");
  check("and the daily sweep deletes it", (await q("SELECT 1 FROM public.rental_kept_records")).length === 0);

  // The net: an account removed without the purge step (a direct delete) still leaves the tenant's copy.
  const { unit: u2 } = await place("Net house", "8 Net Street");
  const t9 = await join(RT, u2);
  await one(L, "SELECT public.rentals_set_deposit($1, 70000, $2::date) AS v", [t9, day(-190)]);
  await db.exec("BEGIN");
  await q("DELETE FROM auth.users WHERE id = $1", [L]);
  const [net] = await q("SELECT rent #>> '{home,street_address}' AS street, deposit #>> '{deposit,amount_cents}' AS amount FROM public.rental_kept_records WHERE tenancy_id = $1", [t9]);
  await db.exec("ROLLBACK");
  check("a delete that skips the purge still keeps the copy, street and all", net?.street === "8 Net Street" && net?.amount === "70000", net);
  await server("SELECT public.rentals_keep_records($1) AS v", [L]);
  await q("DELETE FROM auth.users WHERE id = $1", [RT]);
  check("the copy is the tenant's: it goes with their account", (await q("SELECT 1 FROM public.rental_kept_records WHERE tenant_id = $1", [RT])).length === 0);
  await db.exec("DELETE FROM public.rental_kept_records");
});

await section("HOM-10 every adult on a lease signs, and it counts as signed only then", async () => {
  const names = async (t) => (await q("SELECT public.rentals_lease_adults($1) AS v", [t]))[0].v.join(" + ");
  const READ = [
    ["Sam Renter, Alex Roommate", "Sam Renter + Alex Roommate"], ["Sam Renter and Alex Roommate", "Sam Renter + Alex Roommate"], ["Juan Pérez y María López", "Juan Pérez + María López"],
    ["Sam Renter & Alex Roommate; Kim Third", "Sam Renter + Alex Roommate + Kim Third"], ["Sam Renter, Jr., Alex Roommate", "Sam Renter Jr. + Alex Roommate"],
    ["Andy Sandoval", "Andy Sandoval"], ["  Sam   Renter ,, ", "Sam Renter"], ["", ""],
  ];
  const off = [];
  for (const [t, want] of READ) if ((await names(t)) !== want) off.push([t, await names(t)]);
  check("the adults are read out of the names as written", off.length === 0 && (await q("SELECT cardinality(public.rentals_lease_adults(NULL)) AS n"))[0].n === 0, off);
  const badNames = async (t) => (await q("SELECT public.rentals_lease_bad_terms($1::jsonb) AS v", [JSON.stringify({ tenant_names: t })]))[0].v.includes("tenant_names");
  check("the same name twice, or a first name alone, is not a list of adults; one name alone is fine",
    (await badNames("Sam Renter, sam renter")) && (await badNames("Sam and Alex Renter")) && !(await badNames("Sam Renter, Alex Roommate")) && !(await badNames("Cher")) && !(await badNames("")));

  const { unit } = await place("Two house", "2 Pair Street");
  const a = await join(T, unit);
  const keys = (await q("SELECT public.rentals_lease_missing('la-2026-10-14', '{}'::jsonb) AS v"))[0].v;
  const YES = ["as_is", "pets_allowed", "no_smoking_property", "picture_hooks_ok", "ac_landlord", "filters_supplied", "sale_ends_lease", "early_exit", "accelerate", "notice_waiver", "federal_mortgage", "assume_condition", "built_before_1978", "flood_disclosure", "daily_late", "early_move_in"];
  const full = (over) => ({ ...Object.fromEntries(keys.map((k) => [k, YES.includes(k) ? false : "x"])), term_kind: "fixed", start_date: "2027-01-01", end_date: "2027-12-31",
    rent_amount: "1200", first_rent_amount: "1200", deposit_amount: "1200", late_fee: "50", rent_due_day: "1", late_after_day: "5", monthly_notice_days: "10", foreclosure: "none", insurance: "recommended",
    tenant_names: "Sam Renter, Alex Roommate", ...over });
  const save = (t, f) => one(L, "SELECT public.rentals_lease_save($1, 'la-2026-10-14', $2::jsonb) AS v", [t, JSON.stringify(f)]);
  const send = async (id, f) => one(L, "SELECT public.rentals_lease_send($1, 'la-2026-10-14', $2::jsonb, $3, 'Lena Example', true, '{}') AS v", [id, JSON.stringify(f), "a".repeat(64)]);
  const lease = async (id) => (await q("SELECT status, sent_at::text AS s, body_sha256 AS h, tenant_signed_name, tenancy_id FROM public.rental_leases WHERE id = $1", [id]))[0];
  const sign = async (uid, id, name, over = {}) => { const l = await lease(id); return one(uid, "SELECT public.rentals_lease_sign($1, $2::timestamptz, $3, $4, $5, '{}') AS v", [id, over.sent ?? l.s, over.hash ?? l.h, name, over.consent === undefined ? true : over.consent]); };
  const READL = "SELECT public.rentals_lease($1) AS v", MINE = "SELECT public.rentals_my_leases() AS v";
  const f = full({});

  const id = await save(a, f);
  check("a second name is refused while that adult can't sign", (await send(id, f))?.error === "lease_adults_not_joined" && (await lease(id)).status === "draft", id);
  const b = await join(T2, unit);
  const c = await join(T3, unit);
  check("nor may the lease leave out someone who lives there", (await send(id, f))?.error === "lease_adults_missing");
  await one(L, END, [c, today]);
  await clearNotices();
  check("with each adult joined, it is sent", (await send(id, f))?.error === undefined && (await lease(id)).status === "sent");
  check("each adult is told, on their own home", (await notices(T))[0]?.link.includes(a) && (await notices(T2))[0]?.link.includes(b) && (await notices(T2))[0]?.title === "Lease ready to sign", [await notices(T), await notices(T2)]);
  const rb = await one(T2, READL, [b]);
  check("the second adult reads the whole lease on their own card", rb?.open?.id === id && rb?.open?.fields?.rent_amount === "1200" && rb?.open?.you_signed === false && rb?.open?.adults?.length === 2, rb?.open);
  const lb = await one(L, READL, [b]);
  check("the landlord sees on that card that this person is on the other lease", lb?.open === null && lb?.on_lease_with?.adults?.length === 2 && lb?.adults_here === 2, lb);
  check("a stranger, and someone who moved out, can't sign", (await sign(S, id, "Alex Roommate"))?.error === "lease_not_found" && (await sign(T3, id, "Alex Roommate"))?.error === "lease_not_found");
  check("nor the landlord", (await sign(L, id, "Alex Roommate"))?.error === "lease_not_found");
  check("nor a name the lease doesn't have", (await sign(T, id, "Sam Rent"))?.error === "lease_name_not_on_lease");
  check("nor no name, no consent, other words or an older version", (await sign(T, id, null))?.error === "bad_signature" && (await sign(T, id, "Sam Renter", { consent: null }))?.error === "lease_consent_required"
    && (await sign(T, id, "Sam Renter", { hash: "b".repeat(64) }))?.error === "lease_changed" && (await sign(T, id, "Sam Renter", { sent: "2026-01-01T00:00:00Z" }))?.error === "lease_changed");
  await clearNotices();
  check("the first adult signs", (await sign(T, id, "sam  renter"))?.error === undefined);
  const half = await lease(id);
  check("AND IT IS NOT SIGNED YET", half.status === "sent" && half.tenant_signed_name === null, half);
  const ra = await one(T, READL, [a]);
  check("the screens say who signed, and nobody has a signed lease", ra?.open?.you_signed === true && ra?.open?.signed_by?.[0]?.name === "Sam Renter" && ra?.signed?.length === 0 && (await one(T, MINE))?.length === 0, ra?.open);
  check("only the landlord is told, with how many are left", (await notices(L)).length === 1 && (await notices(L))[0].message.includes("Sam Renter signed the lease") && (await notices(L))[0].message.includes("1 to go") && (await notices(T2)).length === 0, await notices(L));
  check("a second tap is refused", (await sign(T, id, "Alex Roommate"))?.error === "lease_you_signed");
  check("one name can't be signed twice", (await sign(T2, id, "Sam Renter"))?.error === "lease_name_not_on_lease");
  await clearNotices();
  check("the last adult signs", (await sign(T2, id, "Alex Roommate"))?.error === undefined);
  const done = await lease(id);
  check("and now it is signed", done.status === "signed" && done.tenant_signed_name === "sam renter", done);
  const sa = (await one(T, READL, [a]))?.signed?.[0], sb = (await one(T2, READL, [b]))?.signed?.[0], sl = (await one(L, READL, [b]))?.signed?.[0];
  check("both tenants and the landlord hold the same lease with both signatures", sa?.tenants?.length === 2 && JSON.stringify(sa.tenants) === JSON.stringify(sb?.tenants) && sl?.id === id && sb?.side === "tenant" && sa.signed_at === sa.tenants[1].at, [sa?.tenants, sb?.side]);
  check("everyone is told once", (await notices(L)).length === 1 && (await notices(T)).length === 1 && (await notices(T2)).length === 1 && (await notices(T2))[0].message.startsWith("Everyone signed the lease"), await notices(T2));
  check("signing again is refused", (await sign(T2, id, "Alex Roommate"))?.error === "lease_not_open");
  const mustRefuse = async (sql) => { try { await q(sql, [id]); return "changed"; } catch (e) { return e.message; } };
  check("a signature on a signed lease can't be changed or removed", (await mustRefuse("UPDATE public.rental_lease_signers SET signed_name = 'X Y' WHERE lease_id = $1")) === "lease_signed_is_final"
    && (await mustRefuse("DELETE FROM public.rental_lease_signers WHERE lease_id = $1")) === "lease_signed_is_final");

  // One name: as before, whatever way the tenant types it, and only this tenant.
  const g = full({ tenant_names: "Samuel Renter", rent_amount: "1300" });
  const one1 = await save(a, g);
  check("one adult named: only this tenant is asked, with a housemate at home", (await send(one1, g))?.error === undefined && (await q("SELECT user_id FROM public.rental_lease_signers WHERE lease_id = $1", [one1])).length === 1 && (await one(T2, READL, [b]))?.open === null);
  check("and the housemate can't sign it", (await sign(T2, one1, "Samuel Renter"))?.error === "lease_not_found");
  check("one signature makes it signed", (await sign(T, one1, "Sam Renter"))?.error === undefined && (await lease(one1)).status === "signed");

  // Taken back, sent back, or someone leaving: no signature stays.
  const two = await save(a, f);
  await send(two, f);
  await sign(T2, two, "Alex Roommate");
  await clearNotices();
  check("the second adult can ask for changes", (await one(T2, "SELECT public.rentals_lease_request_changes($1, 'Please allow my cat') AS v", [two]))?.error === undefined);
  check("every signature goes, and the other adult is told", (await lease(two)).status === "draft" && (await q("SELECT 1 FROM public.rental_lease_signers WHERE lease_id = $1", [two])).length === 0 && (await notices(T))[0]?.title === "Lease taken back" && (await notices(T2)).length === 0, await notices(T));
  await send(two, f);
  await sign(T2, two, "Alex Roommate");
  await one(L, "SELECT public.rentals_lease_withdraw($1) AS v", [two]);
  check("taking it back does too", (await lease(two)).status === "draft" && (await q("SELECT 1 FROM public.rental_lease_signers WHERE lease_id = $1", [two])).length === 0);
  await send(two, f);
  await sign(T2, two, "Alex Roommate");
  await clearNotices();
  await one(T2, END, [b, today]);
  check("an adult who signed and then left leaves no lease half signed", (await lease(two)).status === "draft" && (await sign(T, two, "Sam Renter"))?.error === "lease_not_found" && (await notices(L)).some((x) => x.title === "Lease back to you"), await notices(L));

  // The old row: sent before this, with no line of its own.
  const h = full({ tenant_names: "Sam Renter", rent_amount: "1400" });
  const three = await save(a, h);
  await send(three, h);
  await q("DELETE FROM public.rental_lease_signers WHERE lease_id = $1", [three]);
  await db.exec(readFileSync(MIGRATIONS_DIR + MIGS.find((m) => m.includes("every_adult")), "utf8"));
  check("a lease sent before this gets its tenant's line, and can still be signed", (await sign(T, three, "Sam Renter"))?.error === undefined && (await lease(three)).status === "signed");
  const four = await save(a, f);
  await db.exec("SET session_replication_role = replica");
  await q("UPDATE public.rental_leases SET status = 'sent', body_sha256 = $2, blanks_sha256 = public.rentals_lease_blanks_sha256(template_version, fields), landlord_signed_name = 'Lena Example', landlord_signed_at = now(), landlord_consent_at = now(), sent_at = now() WHERE id = $1", [four, "a".repeat(64)]);
  await db.exec("SET session_replication_role = origin");
  await db.exec(readFileSync(MIGRATIONS_DIR + MIGS.find((m) => m.includes("every_adult")), "utf8"));
  check("an old one that names two never becomes signed by one", (await sign(T, four, "Sam Renter"))?.error === undefined && (await lease(four)).status === "sent");

  const mine = await server("SELECT public.export_my_data($1) AS v", [T2]);
  check("Download my data gives the second adult the lease and their own signature", mine?.rental_leases?.some((x) => x.id === id) && mine?.rental_lease_signers?.length === 1 && mine.rental_lease_signers[0].user_id === T2, mine?.rental_lease_signers);
  for (const fn of ["rentals_lease_adults('a')", "rentals_name_key('a')", `rentals_adults_here('${unit}')`, `rentals_lease_unsend('${id}', NULL, NULL)`]) check(`no member can call ${fn.split("(")[0]}`, /permission denied/.test((await one(T, `SELECT public.${fn} AS v`))?.error ?? ""));
  check("no member can read or write the signatures", /permission denied/.test((await one(T, "SELECT count(*) AS v FROM public.rental_lease_signers"))?.error ?? ""));

  // The lease belongs to each person who signed it.
  await q("DELETE FROM auth.users WHERE id = $1", [L]);
  await q("DELETE FROM auth.users WHERE id = $1", [T]);
  check("the second adult keeps it after the landlord and the first adult are gone", (await one(T2, MINE))?.[0]?.id === id && (await one(T2, MINE))[0].tenants.length === 2);
  await q("DELETE FROM auth.users WHERE id = $1", [T2]);
  check("and it goes with the last of them", (await q("SELECT 1 FROM public.rental_leases WHERE id = $1", [id])).length === 0 && (await q("SELECT 1 FROM public.rental_lease_signers WHERE lease_id = $1", [id])).length === 0);
});

console.log(`\n${n - bad}/${n} passed`);
process.exit(bad > 0 ? 1 : 0);
