/**
 * Jobs find audit 12-27, the database half (JFI-07, 09, 15, 18, 21, 26), over the REAL functions: every migration is
 * replayed into PGlite, then 20261228061304-061358 are applied three times.
 *
 *   npx tsx src/test/pglite/jobsFind1227.pglite.mjs                       GREEN
 *   NEW_MIGRATION=skip npx tsx src/test/pglite/jobsFind1227.pglite.mjs    RED: the functions as they were
 */
import { readdirSync, readFileSync } from "node:fs";
import { jobSearchPatterns } from "../../lib/jobSearchWords.ts";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const FIRST = "20261228061304";
/** This audit's own five by stamp: a Declutter migration (20261228061307) landed between them. */
const MINE = [FIRST, "20261228061311", "20261228061327", "20261228061342", "20261228061358"];
const SKIP = process.env.NEW_MIGRATION === "skip";
const db = await allMigrationsDb({ before: FIRST });
const mine = readdirSync(MIGRATIONS_DIR).filter((f) => MINE.includes(f.slice(0, 14))).sort();
if (mine.length !== 5) throw new Error(`expected 5 migrations, found ${mine.length}`);
if (!SKIP) for (let pass = 1; pass <= 3; pass++) for (const f of mine) await db.exec(readFileSync(MIGRATIONS_DIR + f, "utf8"));

let failed = 0;
const check = (cond, name, got) => {
  if (!cond) failed++;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond ? "" : `  got ${JSON.stringify(got)}`}`);
};
const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
const refusal = async (fn) => { try { await fn(); return null; } catch (e) { return e.message; } };
const POSTER = "00000000-0000-4000-8000-0000000000a1";
const HELPR = "00000000-0000-4000-8000-0000000000b1";
const OTHER = "00000000-0000-4000-8000-0000000000c1";
let seq = 0;
const uuid = () => `00000000-0000-4000-9000-${String(++seq).padStart(12, "0")}`;
const seed = async (fn) => {
  await db.exec("SET session_replication_role = replica");
  try { await fn(); } finally { await db.exec("SET session_replication_role = origin"); }
};
const insert = (table, row) => {
  const cols = Object.keys(row);
  return db.query(`INSERT INTO public.${table} (${cols.join(",")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
};
const as = async (user, sql, args = []) => {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [user ?? ""]);
  try { return await rows(sql, args); } finally { await db.query("SELECT set_config('request.jwt.claim.sub', '', false)"); }
};
const ymd = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date(Date.now() + days * 86_400_000));

await seed(async () => {
  for (const [id, name] of [[POSTER, "Dana Poster"], [HELPR, "Remy Helpr"], [OTHER, "Ada Other"]]) {
    const email = `${name.split(" ")[0].toLowerCase()}@jobs-proof.org`;
    await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [id, email]);
    await insert("profiles", { user_id: id, full_name: name, email, email_verified: true });
  }
});
async function job(over = {}) {
  const id = uuid();
  await seed(() => insert("jobs", {
    id, customer_id: POSTER, title: "Clean out a garage", description: "Boxes and tools.", category: "cleaning", budget: 100, status: "open",
    payment_status: "escrow", location: "1 Main St, Lafayette, LA 70501", parish: "Lafayette", zip_code: "70501", date_needed: ymd(5),
    created_at: new Date(Date.now() - 86_400_000).toISOString(), is_seed: false, is_flexible_schedule: !over.start_time, ...over,
  }));
  return id;
}

// JFI-07: the database builds the very expressions the app does, and matches the same jobs.
const QUERIES = ["clean garage", "Mowing", "yard mow", "lawn", "couch moving", "movers", "the garage", "the", "limpiar garaje", "césped", "Jardín",
  "mudanza", "berries", "party", "assembly", "fixed fence", "boxes", "cat", "tv", "a", "!!", "", "  ", "caring", "ceiling speed bed shed", "New Orleans",
  "one two three four five six seven eight", "50% off (now), please", "dresses glasses", "trimming trimmed trims", "llave", "rug-cleaning/washing",
  // Accents outside Spanish, an accent typed as its own mark, and a search far too long to mean anything.
  "dọn dẹp", "ce\u0301sped", "JARDI\u0301N", "\u{1F600}".repeat(150) + " mow the lawn " + "z".repeat(100), "x".repeat(10_000), "cleaning garage ".repeat(1_000)];
const short = (q) => JSON.stringify(q.length > 60 ? `${q.slice(0, 20)}... (${q.length})` : q);
const JOBS = [
  ["Clean out a garage", "Boxes and tools.", "cleaning"], ["Mow my yard and trim the hedges", null, "yard_work"], ["Remove a stump", "", "other"],
  ["Help moving a couch and two dressers", "Second floor.", "moving"], ["Cuidar el JARDÍN", "Cortar el césped", "yard_work"], ["Backyard help", "", "other"],
  ["Lay carpet", "", "flooring"], ["Set up a birthday party", "", "events"], ["Mount a TV", "", "handyman"],
];
if (SKIP) check(false, "JFI-07: job_search_patterns exists");
else {
  let compared = 0;
  for (const q of QUERIES) {
    const [{ p }] = await rows("SELECT public.job_search_patterns($1) AS p", [q]);
    const want = q.trim() ? jobSearchPatterns(q) : null;
    check(JSON.stringify(p) === JSON.stringify(want), `same expressions for ${short(q)}`, q.length > 60 ? "too long to print" : { p, want });
    for (const [title, description, category] of JOBS) {
      const [{ hit, label }] = await rows("SELECT public.job_search_hits(public.job_search_patterns($1), $2, $3, $4, 'Lafayette, LA', 'Lafayette') AS hit, public.job_category_label($4) AS label", [q, title, description, category]);
      const words = `${label} ${{ moving: "Moving help", events: "Event help", declutter_help: "Declutter help" }[category] ?? ""}`;
      const js = want === null || (want.length > 0 && want.every((w) => [title, description ?? "", words, "Lafayette, LA", "Lafayette"].some((f) => new RegExp(w, "i").test(f))));
      compared++;
      if (hit !== js) check(false, `${short(q)} on ${JSON.stringify(title)}`, { sql: hit, js });
    }
  }
  check(compared === QUERIES.length * JOBS.length, `${compared} matches agree in SQL and TypeScript`);
  const found = async (q) => (await rows("SELECT t.title FROM unnest($2::text[]) AS t(title) WHERE public.job_search_hits(public.job_search_patterns($1), t.title, NULL, 'other', NULL, NULL)", [q, ["Mow my yard", "Cortar el césped", "Dog sitting", "Paint a new door"]])).map((r) => r.title);
  check((await found("dọn dẹp")).length === 0, "\"dọn dẹp\" is two words, not single letters that match almost any job", await found("dọn dẹp"));
  check((await found("ce\u0301sped")).join() === "Mow my yard,Cortar el césped", "\"césped\" typed with a separate accent mark is one word", await found("ce\u0301sped"));
}

// The alert itself, and "N new".
await seed(async () => {
  for (const [name, query] of [["a", "clean garage"], ["b", "couch"]]) await insert("saved_searches", { user_id: HELPR, name, query, section: "jobs", notify_enabled: true, created_at: new Date(Date.now() - 172_800_000).toISOString() });
});
const alerted = await job({ payment_status: "unpaid" });
await db.query("UPDATE public.jobs SET payment_status = 'escrow' WHERE id = $1", [alerted]);
const queued = await rows("SELECT search_name FROM public.saved_search_alert_queue WHERE job_id = $1", [alerted]);
check(queued.length === 1 && queued[0].search_name === "a", "an alert for \"clean garage\" is queued for \"Clean out a garage\", and none for \"couch\"", queued);
const counts = await as(HELPR, "SELECT s.name, c.new_count FROM public.saved_search_new_counts() c JOIN public.saved_searches s ON s.id = c.search_id ORDER BY 1");
check(counts[0]?.new_count === 1 && counts[1]?.new_count === 0, "\"N new\" counts it for that search only", counts);

// The alert runs inside the write that marks a job paid, so no saved search may slow or stop that write.
if (!SKIP) {
  const save = (query) => insert("saved_searches", { user_id: HELPR, name: "long", query, section: "jobs", notify_enabled: true });
  check(/saved_searches_query_length/.test(await refusal(() => seed(() => save("x".repeat(201)))) ?? ""), "a search over 200 characters is not saved");
  check(await refusal(() => seed(() => save("é".repeat(200)))) === null, "one of 200 is");
  // Ten rows, all one member may keep, from before the limit: one 10,000-letter word each.
  await db.exec("ALTER TABLE public.saved_searches DROP CONSTRAINT IF EXISTS saved_searches_query_length");
  await seed(async () => { for (let i = 0; i < 10; i++) await save(String.fromCharCode(98 + i).repeat(10_000)); });
  const pay = async (id) => { const t = Date.now(); await db.query("UPDATE public.jobs SET payment_status = 'escrow' WHERE id = $1", [id]); return Date.now() - t; };
  const status = async (id) => (await rows("SELECT payment_status FROM public.jobs WHERE id = $1", [id]))[0].payment_status;
  const slow = await job({ payment_status: "unpaid", description: "Boxes and tools. ".repeat(25) });
  const ms = await pay(slow);
  console.log(`     marked paid in ${ms} ms with ten 10,000-letter searches saved`);
  check(ms < 2_000 && await status(slow) === "escrow", "a job is marked paid in under 2 seconds with ten 10,000-letter searches saved", ms);
  // An alert that throws is logged, and the job is still paid.
  await db.exec("ALTER TABLE public.saved_search_alert_queue ADD CONSTRAINT proof_refuses_all CHECK (false) NOT VALID");
  const broken = await job({ payment_status: "unpaid" });
  const said = await refusal(() => pay(broken));
  await db.exec("ALTER TABLE public.saved_search_alert_queue DROP CONSTRAINT proof_refuses_all");
  check(said === null && await status(broken) === "escrow", "a job is still marked paid when its alerts fail", said);
  const logged = await rows("SELECT severity FROM public.error_logs WHERE tags->>'source' = 'notify_saved_searches_on_new_job' AND context->>'job_id' = $1", [broken]);
  check(logged.length === 1 && logged[0].severity === "error", "and the failure is in error_logs", logged);
  await seed(() => db.query("DELETE FROM public.jobs WHERE id = ANY ($1)", [[slow, broken]]));
  await seed(() => db.query("DELETE FROM public.saved_searches WHERE name = 'long'"));

  // "N new" works a search's words out once a search, not once a job.
  const [{ body }] = await rows("SELECT prosrc AS body FROM pg_proc WHERE oid = 'public.saved_search_new_counts()'::regprocedure");
  const more = [await job(), await job(), await job()];
  // Counted, not read off the plan: EXPLAIN prints a value handed down from the step above as the expression it came from.
  const measure = async (label, sql) => {
    await db.exec("BEGIN; SET LOCAL track_functions = 'all'");
    // A rollback does not reset the counter, so it is read on both sides of the run.
    const total = async () => (await rows("SELECT COALESCE(sum(calls), 0)::int AS n FROM pg_stat_xact_user_functions WHERE funcname = 'job_search_patterns'"))[0].n;
    const start = await total();
    const counted = await as(HELPR, sql);
    const calls = (await total()) - start;
    const plan = (await rows(`EXPLAIN (VERBOSE, COSTS OFF) ${sql}`)).map((r) => r["QUERY PLAN"]).filter((l) => /job_search_|->|SubPlan/.test(l));
    await db.exec("ROLLBACK");
    console.log(`     ${label}: ${calls} calls for ${counted.length} searches; the plan's top:\n${plan.filter((l) => !/declutter|user_blocks/.test(l)).slice(0, 9).map((l) => `       ${l.slice(0, 150)}`).join("\n")}`);
    return { calls, searches: counted.length };
  };
  const before = await measure("without OFFSET 0", body.replace(" OFFSET 0)", ")"));
  const after = await measure("as shipped", body);
  check(before.calls > after.calls && after.calls === after.searches, "a search's words are worked out once, however many jobs are open", { before, after });
  await seed(() => db.query("DELETE FROM public.jobs WHERE id = ANY ($1)", [more]));
}

// JFI-21
await seed(async () => { await db.query("INSERT INTO public.louisiana_zip_parishes (zip_code, parish, latitude, longitude) VALUES ('70501', 'Lafayette', 30.23, -92.0) ON CONFLICT DO NOTHING"); });
const placed = await job({ latitude: 30.21, longitude: -92.01 });
const pins = await as(null, "SELECT * FROM public.get_open_jobs_for_map()");
check(pins.find((p) => p.id === placed)?.area_only === false && pins.find((p) => p.id === alerted)?.area_only === true, "a pin says when only its area is known", pins.map((p) => [p.id, p.area_only]));

// JFI-15 and JFI-18
const ask = (id, slots, who = HELPR) => as(who, "SELECT public.request_job_visit($1, $2, NULL) AS r", [id, slots]);
const at = (days, hm) => `${ymd(days)} ${hm}`;
const said = await job();
await seed(() => insert("applications", { job_id: said, helper_id: HELPR, status: "rejected" }));
check(/visit_application_closed/.test(await refusal(() => ask(said, [at(2, "10:00")])) ?? ""), "a Helpr who was turned down cannot ask to see the job");
check(await refusal(() => ask(said, [at(2, "10:00")], OTHER)) === null, "someone else still can");
const timed = await job({ date_needed: ymd(3), start_time: "09:00" });
check(/visit_time_after_start/.test(await refusal(() => ask(timed, [at(2, "10:00"), at(3, "09:00")])) ?? ""), "no visit at or after the job's start");
check(await refusal(() => ask(timed, [at(3, "08:00")])) === null, "a visit just before the start is fine");
const [note] = await rows("SELECT message FROM public.notifications WHERE job_id = $1 AND title = 'Visit request'", [timed]);
check(/ before applying\./.test(note?.message ?? ""), "a set-price job is looked at before applying", note);
const anyDay = await job({ date_needed: ymd(1), date_window_end: ymd(6) });
check(await refusal(() => ask(anyDay, [at(5, "10:00")])) === null, "an any-day job takes a visit up to its last day");
const [visit] = await rows("SELECT id FROM public.job_visits WHERE job_id = $1", [timed]);
check(/visit_time_after_start/.test(await refusal(() => as(POSTER, "SELECT public.answer_job_visit($1, 'suggest', $2)", [visit?.id, at(4, "10:00")])) ?? ""), "the poster cannot suggest a time after the start");
check(await refusal(() => as(POSTER, "SELECT public.answer_job_visit($1, 'accept', $2)", [visit?.id, at(3, "08:00")])) === null, "and can accept the one offered");

// JFI-09
const label = async (days) => (await rows("SELECT to_char($1::date, 'Dy, Mon FMDD') AS l", [ymd(days)]))[0].l;
await db.query("INSERT INTO public.applications (job_id, helper_id, status) VALUES ($1, $2, 'pending')", [anyDay, OTHER]).catch(async () => {
  // The apply gates need a full member; the notice's own trigger is what is under test.
  await db.exec("ALTER TABLE public.applications DISABLE TRIGGER USER; ALTER TABLE public.applications ENABLE TRIGGER " + (await rows("SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.applications'::regclass AND tgfoid = 'public.notify_on_application'::regproc LIMIT 1"))[0].tgname);
  await db.query("INSERT INTO public.applications (job_id, helper_id, status) VALUES ($1, $2, 'pending')", [anyDay, OTHER]);
});
const [applied] = await rows("SELECT message FROM public.notifications WHERE title = 'New application' ORDER BY created_at DESC LIMIT 1");
check(applied?.message.includes(`before ${await label(6)}.`), "the poster of an any-day job is told to pick by its last day", applied);

// JFI-26
if (SKIP) check(false, "JFI-26: get_open_job_license_need exists");
else {
  const needs = async (id, who) => (await as(who, "SELECT public.get_open_job_license_need($1) AS n", [id]))[0].n;
  const licensed = await job({ credential_tier: 2 });
  check(await needs(licensed, null) === 2 && await needs(licensed, HELPR) === 2, "an open licensed job says 2 to a guest and an unlicensed member");
  check(await needs(licensed, POSTER) === null, "nothing to its own poster");
  check(await needs(placed, null) === null, "nothing for a job anyone can see");
  for (const [why, over] of [["closed", { status: "completed" }], ["unpaid", { payment_status: "unpaid" }], ["expired", { expires_at: new Date(Date.now() - 1000).toISOString() }], ["past", { date_needed: ymd(-2) }]]) {
    check(await needs(await job({ credential_tier: 3, ...over }), null) === null, `nothing for a licensed job that is ${why}`);
  }
  await seed(() => insert("user_blocks", { blocker_id: POSTER, blocked_id: HELPR }));
  check(await needs(licensed, HELPR) === null, "nothing to someone the poster blocked");
}
const [{ anon, authed }] = SKIP ? [{ anon: false, authed: false }] : await rows("SELECT has_function_privilege('anon', 'public.job_search_patterns(text)', 'EXECUTE') AS anon, has_function_privilege('authenticated', 'public.job_search_hits(text[],text,text,text,text,text)', 'EXECUTE') AS authed");
check(!anon && !authed, "the search helpers are not callable by members");

console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
