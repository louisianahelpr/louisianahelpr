/**
 * PGlite proof for the quiet-member email (audit 12-25 MSG-02, MSG-03) and where a member is (MSG-08):
 *   20261226052719_member_place_from_zip_or_parish
 *   20261226052724_quiet_member_email_has_a_limit
 *
 *   node src/test/pglite/quietMemberEmail.pglite.mjs             (green, the migrations run 3x)
 *   DEFECT=<n> node src/test/pglite/quietMemberEmail.pglite.mjs  (red: one planted defect, see DEFECTS)
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname, "utf8");
const NEW = ["20261226052719_member_place_from_zip_or_parish.sql", "20261226052724_quiet_member_email_has_a_limit.sql"].map(mig);
const DEFECTS = {
  1: ["AND l.status <> 'failed') < 2", "AND l.status <> 'failed') < 99"],
  2: ["l.created_at >= now() - interval '30 days'", "l.created_at >= now() - interval '1 day'"],
  3: ["BETWEEN now() - interval '60 days' AND now() - interval '14 days'", "IS NOT NULL"],
  4: ["     AND EXISTS (\n       SELECT 1 FROM open_jobs j\n         CROSS", "     AND EXISTS (SELECT 1) OR EXISTS (\n       SELECT 1 FROM open_jobs j\n         CROSS"],
  5: ["       AND j.is_seed IS NOT TRUE\n", ""],
  6: ["       AND NOT public.is_test_subject(j.customer_id)\n", ""],
};
if (process.env.DEFECT) {
  const [find, put] = DEFECTS[process.env.DEFECT];
  if (NEW[1].split(find).length !== 2) throw new Error("the planted defect no longer matches exactly once");
  NEW[1] = NEW[1].replace(find, put);
}
let passes = 0;
let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
  ok ? passes++ : failures++;
};
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, last_sign_in_at timestamptz, deleted_at timestamptz);
CREATE TABLE auth.sessions (user_id uuid, created_at timestamptz, updated_at timestamptz, refreshed_at timestamp);
CREATE TABLE public.login_history (user_id uuid, created_at timestamptz);
CREATE TABLE public.analytics_events (user_id uuid, created_at timestamptz);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, email text, full_name text, language text DEFAULT 'en', email_verified boolean DEFAULT true,
  marketing_consent boolean DEFAULT true, drip_step integer DEFAULT 3, is_seed boolean DEFAULT false, anonymized_at timestamptz,
  ban_status text DEFAULT 'active', auto_suspended_until timestamptz, last_drip_at timestamptz, latitude numeric, longitude numeric,
  zip_code text, parish text, updated_at timestamptz DEFAULT now());
CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, email_promotions boolean, email_enabled boolean DEFAULT true);
CREATE TABLE public.suppressed_emails (email text);
CREATE TABLE public.come_back_email_sends (user_id uuid, email_step smallint);
CREATE TABLE public.email_send_log (template_name text, recipient_email text, status text, created_at timestamptz);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.test_ids (user_id uuid);
CREATE TABLE public.louisiana_zip_parishes (zip_code text, parish text);
INSERT INTO public.louisiana_zip_parishes VALUES ('70560', 'Iberia'), ('71101', 'Caddo');
CREATE TABLE public.jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text DEFAULT 'open', is_seed boolean DEFAULT false, parent_job_id uuid,
  customer_id uuid, payment_status text DEFAULT 'held', date_needed date, date_window_end date, start_time time, offered_to_helper_id uuid,
  direct_offer_status text, parish text, latitude numeric, longitude numeric);
CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.test_ids t WHERE t.user_id = p) $$;
CREATE FUNCTION public.get_parish_for_zip(p_zip text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT z.parish FROM public.louisiana_zip_parishes z WHERE z.zip_code = p_zip $$;
CREATE FUNCTION public.job_payment_is_listed(p text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT p IN ('held', 'escrow') $$;
CREATE FUNCTION public.job_offer_cutoff(d date, t time) RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $$ SELECT (d + COALESCE(t, '23:59')) AT TIME ZONE 'America/Chicago' $$;
CREATE FUNCTION public.miles_between(a numeric, b numeric, c numeric, d numeric) RETURNS numeric LANGUAGE sql IMMUTABLE AS
  $$ SELECT (2 * 3958.8 * asin(least(1, sqrt(power(sin(radians(c - a) / 2), 2) + cos(radians(a)) * cos(radians(c)) * power(sin(radians(d - b) / 2), 2)))))::numeric $$;
CREATE FUNCTION public.touch() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.touch();
`);
for (let i = 1; i <= 3; i++) {
  for (const sql of NEW) {
    let err = "";
    try { await db.exec(sql); } catch (e) { err = e.message; }
    check(`applies (pass ${i} of 3)`, !err, err);
  }
}
let n = 0;
/** A member quiet for 20 days who lives in New Iberia (a ZIP, no position), unless the row says otherwise. */
async function member(row = {}, quietDays = 20) {
  const uid = id(++n);
  const r = { user_id: uid, email: `m${n}@mail.com`, full_name: "Pat", zip_code: "70560", ...row };
  await db.query("INSERT INTO auth.users VALUES ($1, now() - make_interval(days => $2))", [uid, quietDays]);
  await db.query(`INSERT INTO public.profiles (${Object.keys(r)}) VALUES (${Object.keys(r).map((_, i) => `$${i + 1}`)})`, Object.values(r));
  return uid;
}
const poster = await member({ marketing_consent: false });
const due = async () => (await db.query("SELECT user_id FROM public.win_back_recipients(500)")).rows.map((r) => r.user_id);

const near = await member();
check("MSG-02: no open job anywhere, nobody is mailed", (await due()).length === 0);
const testPoster = await member({ marketing_consent: false });
await db.exec(`INSERT INTO public.test_ids VALUES ('${testPoster}');
  INSERT INTO public.jobs (customer_id, is_seed, latitude, longitude) VALUES ('${poster}', true, 30.0, -91.8);
  INSERT INTO public.jobs (customer_id, latitude, longitude) VALUES ('${testPoster}', 30.0, -91.8);`);
check("MSG-02: a test job, or a test account's job, does not count", (await due()).length === 0);
await db.exec(`INSERT INTO public.jobs (customer_id, latitude, longitude, date_needed) VALUES ('${poster}', 30.0, -91.8, current_date - 3);
  INSERT INTO public.jobs (customer_id, latitude, longitude, payment_status) VALUES ('${poster}', 30.0, -91.8, 'failed');`);
check("MSG-02: a job whose day has passed, or that is not paid for, does not count", (await due()).length === 0);

const far = await member({ zip_code: "71101" });
const noPlace = await member({ zip_code: null });
const pos = await member({ zip_code: null, latitude: 30.1, longitude: -91.9 });
const parishOnly = await member({ zip_code: null, parish: "Iberia Parish" });
await db.exec(`INSERT INTO public.jobs (customer_id, latitude, longitude, date_needed) VALUES ('${poster}', 30.0, -91.8, current_date + 3)`);
let d = await due();
check("MSG-02: a real job near them: the member with a ZIP, a position or a parish is due", [near, pos, parishOnly].every((u) => d.includes(u)), JSON.stringify(d));
check("MSG-02: not one two hundred miles away, nor one whose place nobody knows", !d.includes(far) && !d.includes(noPlace), JSON.stringify(d));
check("MSG-02: never the poster of the job", !d.includes(poster));

const places = (await db.query("SELECT * FROM public.member_places($1)", [[near, pos, noPlace, parishOnly]])).rows;
check("MSG-08: a ZIP gives its parish's middle, a position is exact, nothing gives no row",
  places.length === 3 && places.find((p) => p.user_id === pos).exact === true && places.find((p) => p.user_id === near).exact === false
  && places.find((p) => p.user_id === near).parish === "Iberia" && Math.abs(places.find((p) => p.user_id === near).latitude - 30) < 0.5, JSON.stringify(places));

// MSG-03: who is quiet, and for how long.
const here = await member();
await db.query("INSERT INTO public.analytics_events VALUES ($1, now() - interval '2 days')", [here]);
const refreshed = await member();
await db.query("INSERT INTO auth.sessions VALUES ($1, now() - interval '40 days', now() - interval '3 days', now() - interval '3 days')", [refreshed]);
const gone = await member({}, 75);
d = await due();
check("MSG-03: someone who used the app 2 or 3 days ago is not quiet", !d.includes(here) && !d.includes(refreshed), JSON.stringify(d));
check("MSG-03: after 60 quiet days it stops, whatever profiles.updated_at says", !d.includes(gone), JSON.stringify(d));

// MSG-03: at most two, 30 days apart.
const sent = (uid, days) => db.query("INSERT INTO public.email_send_log SELECT 're_engagement', upper(email), 'sent', now() - make_interval(days => $2) FROM public.profiles WHERE user_id = $1", [uid, days]);
const once = await member();
await sent(once, 20);
const onceOld = await member();
await sent(onceOld, 35);
const twice = await member();
await sent(twice, 50);
await sent(twice, 35);
d = await due();
check("MSG-03: one 20 days ago: wait", !d.includes(once), JSON.stringify(d));
check("MSG-03: one 35 days ago: one more", d.includes(onceOld), JSON.stringify(d));
check("MSG-03: two already: never again", !d.includes(twice), JSON.stringify(d));

// The exclusions.
const out = {
  "the sign-up box is not ticked": await member({ marketing_consent: false }),
  "the email is not verified": await member({ email_verified: false }),
  "a seed account": await member({ is_seed: true }),
  "a deleted account": await member({ anonymized_at: new Date().toISOString() }),
  "a banned account": await member({ ban_status: "banned" }),
  "a suspended account": await member({ auto_suspended_until: new Date(Date.now() + 864e5).toISOString() }),
  "still in the welcome series": await member({ drip_step: 1 }),
  "mailed 3 days ago": await member({ last_drip_at: new Date(Date.now() - 3 * 864e5).toISOString() }),
};
const add = async (label, sql) => { out[label] = await member(); await db.query(sql, [out[label]]); };
await add("a test account", "INSERT INTO public.test_ids VALUES ($1)");
await add("Promotions is off", "INSERT INTO public.notification_preferences VALUES ($1, false, true)");
await add("Email is off", "INSERT INTO public.notification_preferences VALUES ($1, true, false)");
await add("the address bounced", "INSERT INTO public.suppressed_emails SELECT upper(email) FROM public.profiles WHERE user_id = $1");
await add("the founder's last note went out", "INSERT INTO public.come_back_email_sends VALUES ($1, 2)");
await add("they blocked the poster", `INSERT INTO public.user_blocks VALUES ($1, '${poster}')`);
d = await due();
for (const [label, uid] of Object.entries(out)) check(`left out: ${label}`, !d.includes(uid));

for (const role of ["anon", "authenticated"]) {
  for (const call of ["public.win_back_recipients(1)", "public.member_places(ARRAY[]::uuid[])"]) {
    await db.exec(`SET ROLE ${role}`);
    let err = "";
    try { await db.query(`SELECT * FROM ${call}`); } catch (e) { err = e.message; }
    await db.exec("RESET ROLE");
    check(`${role} cannot call ${call.split("(")[0]}`, /permission denied/.test(err), err);
  }
}
console.log(failures ? `${failures} FAILED, ${passes} passed` : `ALL PASS (${passes})`);
process.exit(failures ? 1 : 0);
