#!/usr/bin/env node
/**
 * PGlite proof for Q2912's first half: a crash report written by a guest or a member is shortened to a fixed size and is
 * always kept. On every migration replayed in order, with the real triggers.
 *
 *   node src/test/pglite/errorLogRowSize.pglite.mjs                     # GREEN (the migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/errorLogRowSize.pglite.mjs  # RED: rows of any size are saved
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const MIG = "20261231054608_error_log_rows_have_a_size.sql";
const db = await allMigrationsDb({ before: "20261231054608" });
if (process.env.NEW_MIGRATION === "skip") console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");
else for (let i = 1; i <= 3; i++) { await db.exec(readFileSync(MIGRATIONS_DIR + MIG, "utf8")); console.log("apply", i, "ok"); }

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 300)}`}`); };
const ANN = "11111111-0000-4000-8000-000000000000";
await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, 'u1@example.test', now())", [ANN]);

/** Save one report as a role, the way the API does, and read back the one row it left. */
async function save(role, row) {
  await db.exec("DELETE FROM public.error_logs");
  const sub = role === "authenticated" ? ANN : "";
  await db.exec("BEGIN");
  try {
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true), set_config('request.jwt.claims', $3, true)", [sub, role, JSON.stringify(sub ? { sub, role } : { role })]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    const r = { message: "boom", stack: null, url: null, user_agent: null, tags: {}, context: {}, ...row };
    await db.query("INSERT INTO public.error_logs(severity, message, stack, url, user_agent, tags, context) VALUES ('error', $1, $2, $3, $4, $5::text::jsonb, $6::text::jsonb)",
      [r.message, r.stack, r.url, r.user_agent, JSON.stringify(r.tags), JSON.stringify(r.context)]);
    await db.exec("COMMIT");
  } catch (e) { await db.exec("ROLLBACK"); return { err: e.message }; }
  const { rows } = await db.query("SELECT e.*, octet_length(e.tags::text) AS tag_bytes, octet_length(e.context::text) AS context_bytes, octet_length(row_to_json(e)::text) AS bytes FROM public.error_logs e");
  return rows.length === 1 ? rows[0] : { err: `${rows.length} rows` };
}
const brief = (r) => ({ err: r.err, bytes: r.bytes, tags: JSON.stringify(r.tags ?? null).slice(0, 200) });
const BIG = 1_000_000;

for (const role of ["anon", "authenticated"]) {
  const who = role === "anon" ? "a guest" : "a member";
  const usual = { message: "m".repeat(1000), stack: "s".repeat(4000), url: "https://x.test/" + "u".repeat(480), user_agent: "a".repeat(500), tags: { source: "window.onerror", screen: "Home" }, context: { release: "abc", componentStack: "c".repeat(3000) } };
  let r = await save(role, usual);
  check(`${who}: the largest report the app sends is saved exactly as it was`, !r.err && ["message", "stack", "url", "user_agent"].every((k) => r[k] === usual[k]) && JSON.stringify(r.context) === JSON.stringify(usual.context) && r.tags.source === "window.onerror" && !("shortened" in r.tags), brief(r));

  r = await save(role, { message: "m".repeat(BIG), stack: "s".repeat(BIG), url: "https://x.test/" + "u".repeat(BIG), user_agent: "a".repeat(BIG), context: { a: "c".repeat(BIG) }, tags: { source: "window.onerror", screen: "Home", z: "t".repeat(BIG) } });
  check(`${who}: a 6 MB report is kept`, !r.err, brief(r));
  check(`${who}: and takes under 30 KB`, r.bytes < 30_000, brief(r));
  check(`${who}: message, stack, url and user agent are cut to their size`, r.message?.length === 2000 && r.stack?.length === 8000 && r.url?.length === 1000 && r.user_agent?.length === 1000, brief(r));
  check(`${who}: context says it was cut, how large it was, and how it began`, r.context?.shortened === true && r.context.bytes > BIG && r.context.start?.length === 4000 && r.context.start.startsWith('{"a": "ccc'), brief(r));
  check(`${who}: the tags the alerts read survive`, r.tags?.origin === "client" && r.tags.source === "window.onerror" && r.tags.screen === "Home" && r.tags.z?.length === 200, brief(r));
  check(`${who}: the row names what was cut`, r.tags?.shortened === "message,stack,url,user_agent,context,tags", brief(r));

  r = await save(role, { tags: { source: "x", ...Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`a${i}`, "v".repeat(50)])) } });
  check(`${who}: 5,000 small tags become at most 20 (with our own two stamps), source among them`, !r.err && Object.keys(r.tags).length <= 22 && r.tags.source === "x", brief(r));
  r = await save(role, { tags: { source: "x", ["k".repeat(BIG)]: 1 } });
  check(`${who}: a tag with a giant name is left out, the row kept`, !r.err && r.tag_bytes < 4000 && r.tags.source === "x", brief(r));
  r = await save(role, { tags: ["t".repeat(BIG)] });
  check(`${who}: a giant list in place of tags is cut too`, !r.err && r.tag_bytes < 4000 && r.tags.origin === "client", brief(r));
  r = await save(role, { context: ["c".repeat(BIG)] });
  check(`${who}: a giant list in place of context is cut too`, !r.err && r.context.shortened === true && r.context_bytes < 10_000, brief(r));
  r = await save(role, { message: "\u{1F600}".repeat(BIG), context: { a: '"\\\n'.repeat(BIG / 4) } });
  check(`${who}: emoji, quotes and line breaks cut cleanly`, !r.err && [...r.message].length === 2000 && r.context.shortened === true && r.context_bytes < 20_000, brief(r));
  // The cut falls inside the token: what is left of it is still hidden by zz_redact_links, which runs after.
  const secret = "SECRETSECRETSECRET";
  const lead = "x".repeat(1980) + " ?token=";
  r = await save(role, { message: lead + secret + "y".repeat(3000), context: { u: "https://x.test/?token=" + secret, pad: "p".repeat(BIG) } });
  check(`${who}: a link token is still hidden in a cut report`, !r.err && !/SECRET/.test(r.message + JSON.stringify(r.context)) && /redacted/.test(r.message) && /redacted/.test(r.context.start), brief(r));
}

const r = await save("service_role", { message: "m".repeat(9000), context: { report_ids: Array.from({ length: 600 }, () => ANN) }, tags: { source: "user-reports" } });
check("our own servers' rows are saved whole", !r.err && r.message.length === 9000 && r.context.report_ids?.length === 600 && !("shortened" in r.tags), brief(r));

// The limit on the number of rows still stands behind it.
await db.exec("DELETE FROM public.error_logs");
await db.exec("BEGIN; SET LOCAL ROLE anon; INSERT INTO public.error_logs(message) SELECT 'same' || repeat('z', 5000) FROM generate_series(1, 50); COMMIT;");
const kept = (await db.query("SELECT count(*)::int c FROM public.error_logs")).rows[0].c;
check("the per-minute limit still counts a cut report (20 of one kind)", kept === 20, kept);
const order = (await db.query("SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.error_logs'::regclass AND NOT tgisinternal AND tgtype & 7 = 7 ORDER BY tgname COLLATE \"C\"")).rows.map((x) => x.tgname);
check("the cut runs second, right after the origin stamp", order[0] === "trg_error_logs_00_stamp_origin" && order[1] === "trg_error_logs_00_stamp_size", order);
const may = (await db.query("SELECT r, coalesce(has_function_privilege(r, to_regprocedure('public.shorten_client_error_log()'), 'EXECUTE'), true) AS ok FROM unnest(ARRAY['anon', 'authenticated']) r")).rows;
check("no client may call the function itself", may.every((x) => x.ok === false), may);
const wait = (await db.query("SHOW lock_timeout")).rows[0].lock_timeout;
check("the migration puts lock_timeout back", wait === "0", wait);

console.log(`\n${checks} checks, ${fails} FAIL`);
if (checks < 31) { console.log("FAIL: the proof ran fewer checks than it has"); process.exit(1); }
process.exit(fails ? 1 : 0);
