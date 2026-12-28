#!/usr/bin/env node
/**
 * PGlite proof for the 12-27 admin audit's database fixes (ADM-05, 06, 07, 08, 10, 14, 15), on every migration replayed
 * in order, each new one applied 3 times.
 *
 *   node src/test/pglite/adminAudit1227.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/adminAudit1227.pglite.mjs  # RED: what the owner saw
 */
import { readFileSync, readdirSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const SLUGS = [
  "min_build_never_above_the_app_store", "admin_fraud_count_reads_its_list", "given_up_sale_refunds_are_held",
  "owner_hears_reports_and_disputes", "owner_daily_email_counts_what_waits", "admin_can_clear_an_app_problem",
  "admin_logs_leave_tests_out_before_they_page", "admin_declutter_money_lines",
];
const MIGS = readdirSync(MIGRATIONS_DIR).filter((f) => SLUGS.some((s) => f.endsWith(`_${s}.sql`))).sort();
if (MIGS.length !== SLUGS.length) throw new Error(`expected ${SLUGS.length} migrations, found ${MIGS.length}`);
const skip = process.env.NEW_MIGRATION === "skip";
const db = await allMigrationsDb({ before: MIGS[0].split("_")[0] });
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migrations (expect FAILs)");
else for (let i = 1; i <= 3; i++) { for (const m of MIGS) await db.exec(readFileSync(MIGRATIONS_DIR + m, "utf8")); console.log("apply", i, "ok"); }

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 400)}`}`); };
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [ANN, BEN, ADA] = [1, 2, 5].map(uid);

/** Run as a signed-in member, or as the service role. Returns { rows } or { err }. */
async function as(role, sub, sql, params = []) {
  await db.exec("BEGIN");
  try {
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true), set_config('request.jwt.claims', $3, true)",
      [sub ?? "", role, JSON.stringify(sub ? { sub, role, aal: "aal2" } : { role })]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    const { rows } = await db.query(sql, params);
    await db.exec("COMMIT");
    return { rows };
  } catch (e) {
    await db.exec("ROLLBACK");
    return { err: e.message, code: e.code };
  }
}
const admin = (sql, params) => as("authenticated", ADA, sql, params);
const member = (sql, params) => as("authenticated", BEN, sql, params);
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
/** Seed rows with triggers off, then back on. */
const quietly = async (fn) => { await db.exec("SET session_replication_role = replica"); await fn(); await db.exec("SET session_replication_role = origin"); };

await quietly(async () => {
  for (const [id, name, i] of [[ANN, "Ann Arceneaux", 1], [BEN, "Ben Breaux", 2], [ADA, "Ada Admin", 5]]) {
    await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `u${i}@bayoumail.net`]);
    await db.query("INSERT INTO public.profiles(user_id, full_name, email, email_verified, parish) VALUES ($1, $2, $3, true, 'Lafayette') ON CONFLICT (user_id) DO UPDATE SET full_name = excluded.full_name, email_verified = true", [id, name, `u${i}@bayoumail.net`]);
  }
  await db.query("INSERT INTO public.user_roles(user_id, role) VALUES ($1, 'admin')", [ADA]);
});

// ── ADM-10: the oldest build allowed never goes above what the App Store has ────────────────────────────────────────
{
  await db.exec("INSERT INTO public.platform_settings DEFAULT VALUES ON CONFLICT DO NOTHING");
  await quietly(() => db.exec(`UPDATE public.platform_settings SET min_supported_build = 7117${skip ? "" : ", app_store_build = 9301"}`));
  const set = (n) => admin("UPDATE public.platform_settings SET min_supported_build = $1 RETURNING min_supported_build AS n", [n]);
  const typo = await set(71170);
  check("ADM-10 an admin's typo above the App Store build is refused", /min_build_above_app_store/.test(typo.err ?? ""), typo);
  check("ADM-10 the setting did not move", (await one("SELECT min_supported_build AS n FROM public.platform_settings")).n === 7117);
  const ok = await set(9301);
  check("ADM-10 the App Store's own build is allowed", ok.rows?.[0]?.n === 9301, ok);
  const off = await set(0);
  check("ADM-10 0 always works", off.rows?.[0]?.n === 0, off);
  const lift = await admin("UPDATE public.platform_settings SET app_store_build = 999999 RETURNING 1");
  check("ADM-10 an admin can't raise the App Store build itself", /app_store_build_is_set_by_a_release/.test(lift.err ?? ""), lift);
}

// ── ADM-08: the fraud count, read from the real admin_ban_settlement_reviews ─────────────────────────────────────────
{
  await quietly(() => db.query("INSERT INTO public.fraud_flags (user_id, flag_type, resolved) VALUES ($1, 'manual', false)", [ANN]));
  const r = await admin("SELECT public.admin_queue_counts() AS c");
  check("ADM-08 the fraud count is a number, and counts the flagged member", r.rows?.[0]?.c?.fraud === 1, r.rows?.[0]?.c ?? r);
  const m = await as("authenticated", BEN, "SELECT public.admin_queue_counts() AS c");
  check("ADM-08 a member is still refused", /admin_only/.test(m.err ?? ""), m);
}

// ── ADM-15: a sale refund that gave up is on Held for review, and settles there ───────────────────────────────────────
const [GAVE_UP, RETRYING] = [uid(7), uid(8)];
{
  await quietly(async () => {
    for (const [id, attempts, pi] of [[GAVE_UP, 12, "pi_gaveup"], [RETRYING, 4, "pi_retry"]]) {
      await db.query(`INSERT INTO public.declutter_refunds (id, stripe_payment_intent_id, paid_cents, card_fee_cents, refund_cents, reason, fee_policy, status, attempts, last_error, is_seed)
        VALUES ($1, $2, 2000, 0, 2000, 'seller_out', 'full_seller_pays_fee', 'failed', $3, 'card_declined', false)`, [id, pi, attempts]);
    }
  });
  const held = async () => ((await admin("SELECT public.admin_payouts_held_for_review() AS h")).rows?.[0]?.h ?? []).filter((x) => x.kind === "declutter_refund");
  const h = await held();
  check("ADM-15 the refund that gave up is listed, once, and the one still being tried is not", h.length === 1 && h[0].id === GAVE_UP && h[0].gave_up === true && h[0].amount_cents === 2000, h);
  const settle = (id, ref, cents) => admin("SELECT public.admin_payout_settle_by_hand('declutter_refund', $1, $2, $3, 'Refunded in Stripe') AS s", [id, ref, cents]);
  const early = await settle(RETRYING, "re_early1", 2000);
  check("ADM-15 one still being tried can't be settled by hand", /not_held_for_review/.test(early.err ?? ""), early);
  const short = await settle(GAVE_UP, "re_short1", 500);
  check("ADM-15 a short refund is refused", /settle_amount_short/.test(short.err ?? ""), short);
  const done = await settle(GAVE_UP, "re_done1", 2000);
  check("ADM-15 settled with its Stripe refund id", done.rows?.[0]?.s?.status === "succeeded", done);
  check("ADM-15 it leaves the list", (await held()).length === 0);

  if (!skip) {
    // Paid part with a gift card: $20, $5 of it gift.
    const gid = (n) => `abababab-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const ORDER = "acacacac-0000-4000-8000-000000000001";
    const gift = (n, pi, giftCents, restored, hand) => quietly(async () => {
      await db.query(`INSERT INTO public.declutter_refunds (id, stripe_payment_intent_id, paid_cents, card_fee_cents, refund_cents, gift_refund_cents, reason, fee_policy, status, attempts, last_error, is_seed)
        VALUES ($1, $2, 2000, 0, 2000, $3, 'seller_out', 'full_seller_pays_fee', 'failed', 12, 'x', false)`, [gid(n), pi, giftCents]);
      if (restored) await db.query("INSERT INTO public.declutter_gift_restores (refund_key, order_id, credit_id, restore_cents) VALUES ($1, $2, $2, $3)", [`declutter_refund:${gid(n)}`, ORDER, restored]);
      if (hand) await db.query("INSERT INTO public.declutter_hand_refunds (stripe_refund_id, stripe_payment_intent_id, refund_row_id, amount_cents, livemode, hand_outcome) VALUES ($1, $2, $3, 1500, true, 'recorded')", [hand, pi, gid(n)]);
    });
    await gift(1, "pi_gift1", 500, 500, "re_gift1");
    await gift(2, "pi_gift2", 500, 0, "re_gift2");
    await gift(3, null, 2000, 0, null);
    await gift(4, null, 2000, 2000, null);
    const list = Object.fromEntries((await held()).map((x) => [Number(x.id.slice(-4)), x.amount_cents]));
    check("ADM-15 what is still owed: the card part, the gift too when it never went back, nothing once all of it did", JSON.stringify(list) === JSON.stringify({ 1: 1500, 2: 2000, 3: 2000 }), list);
    const a = await settle(gid(1), "re_gift1", 1500);
    const linked = await one("SELECT hand_outcome FROM public.declutter_hand_refunds WHERE stripe_refund_id = 're_gift1'");
    check("ADM-15 a part gift refund settles with the Stripe refund the webhook already saw", a.rows?.[0]?.s?.status === "succeeded" && linked.hand_outcome === "settled", { a, linked });
    const reused = await settle(gid(2), "re_gift1", 2000);
    check("ADM-15 a Stripe refund can't close a row whose gift part is still owed", /settle_gift_part_owed/.test(reused.err ?? ""), reused);
    const whole = await settle(gid(2), "other: card part re_gift2, gift part put back by hand", 2000);
    check("ADM-15 both parts said, it settles", whole.rows?.[0]?.s?.status === "settled_by_hand", whole);
    const giftOnly = await settle(gid(3), "other: put back on her gift balance", 2000);
    check("ADM-15 a gift-only refund can be settled", giftOnly.rows?.[0]?.s?.status === "settled_by_hand", giftOnly);
    await gift(5, "pi_gift5", 0, 0, null);
    const other = await settle(gid(5), "re_gift2", 2000);
    check("ADM-15 a Stripe refund of another payment is still refused", /ref_already_used/.test(other.err ?? ""), other);
    // A delivery refund sent back by hand in Stripe: the webhook wrote it down first.
    const did = (n) => `bcbcbcbc-0000-4000-8000-${String(n).padStart(12, "0")}`;
    await quietly(async () => {
      for (const [n, pi] of [[1, "pi_deliv1"], [2, "pi_deliv2"], [3, "pi_deliv1"], [4, "pi_deliv4"]]) {
        await db.query("INSERT INTO public.declutter_delivery_refunds (id, order_id, stripe_payment_intent_id, reason, refund_cents, status, attempts, is_seed) VALUES ($1, $2, $3, 'no_helpr', 800, 'failed', 12, false)", [did(n), did(90 + n), pi]);
      }
      for (const [ref, pi, cents] of [["re_deliv1", "pi_deliv1", 800], ["re_deliv4", "pi_deliv4", 300]]) await db.query("INSERT INTO public.declutter_hand_refunds (stripe_refund_id, stripe_payment_intent_id, amount_cents, livemode, hand_outcome) VALUES ($1, $2, $3, true, 'recorded')", [ref, pi, cents]);
    });
    const deliver = (n, ref) => admin("SELECT public.admin_payout_settle_by_hand('delivery_refund', $1, $2, 800, 'Refunded in Stripe') AS s", [did(n), ref]);
    const wrong = await deliver(2, "re_deliv1");
    check("ADM-15 a delivery refund can't take another payment's Stripe refund", /ref_already_used/.test(wrong.err ?? ""), wrong);
    const small = await deliver(4, "re_deliv4");
    check("ADM-15 nor one for less than it owes", /settle_amount_short/.test(small.err ?? ""), small);
    const taken = await deliver(1, "re_deliv1");
    const ledger = await one("SELECT refund_row_id, hand_outcome FROM public.declutter_hand_refunds WHERE stripe_refund_id = 're_deliv1'");
    check("ADM-15 its own, already seen by the webhook, settles it, and the ledger row points at no sale refund", taken.rows?.[0]?.s?.status === "succeeded" && ledger.refund_row_id === null, { taken, ledger });
    const twice = await deliver(3, "re_deliv1");
    check("ADM-15 and settles nothing else", /ref_already_used/.test(twice.err ?? ""), twice);
    await gift(6, "pi_deliv1", 0, 0, null);
    const asSale = await settle(gid(6), "re_deliv1", 2000);
    check("ADM-15 not a sale refund on the same payment either", /ref_already_used/.test(asSale.err ?? ""), asSale);
    await quietly(() => db.exec("DELETE FROM public.declutter_hand_refunds; DELETE FROM public.declutter_delivery_refunds WHERE id::text LIKE 'bcbc%'; DELETE FROM public.declutter_refunds WHERE id::text LIKE 'abab%'"));
  }
}

// ── ADM-05: a report and a dispute text the owner ─────────────────────────────────────────────────────────────────────
{
  await db.exec("CREATE TABLE IF NOT EXISTS public.zz_texts (body jsonb)");
  await db.exec("CREATE OR REPLACE FUNCTION public.sms_post_to_edge(p_body jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ INSERT INTO public.zz_texts VALUES (p_body) $$");
  // Night, by the clock on the wall in Louisiana (central time, winter), then a switch so the cases don't depend on now.
  const held = async (at) => (await one("SELECT public.sms_quiet_release($1::timestamptz, time '21:00', time '08:00') > $1::timestamptz AS q", [at])).q;
  check("ADM-05 night runs from 9 PM to 8 AM, and not a minute more",
    !(await held("2026-12-29T02:59:00Z")) && (await held("2026-12-29T03:00:00Z")) && (await held("2026-12-29T08:00:00Z")) /* 2 AM */ && (await held("2026-12-29T13:59:00Z")) && !(await held("2026-12-29T14:00:00Z")));
  await db.exec("CREATE TABLE IF NOT EXISTS public.zz_night (on_now boolean); INSERT INTO public.zz_night VALUES (false)");
  await db.exec("CREATE OR REPLACE FUNCTION public.sms_quiet_release(p_at timestamptz, p_start time, p_end time) RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT CASE WHEN (SELECT on_now FROM public.zz_night) THEN p_at + interval '1 hour' ELSE p_at END $$");
  const night = (v) => db.query("UPDATE public.zz_night SET on_now = $1", [v]);
  const texts = async () => (await db.query("SELECT body FROM public.zz_texts")).rows.map((r) => r.body.owner_alert ?? (r.body.owner_overnight ? "overnight" : "support"));
  const clear = () => db.exec("DELETE FROM public.zz_texts; DELETE FROM private.support_text_throttle");
  const file = (type, target, by) => as("service_role", null, "INSERT INTO public.reports (reporter_id, reported_id, reported_type, reason, description) VALUES ($1, $2, $3, 'spam', 'Private words') RETURNING id", [by, target, type]);
  /** Files a report with the per-member report limits out of the way (they are not what is tested here). */
  const quietReport = (type, target, by, reason = "Spam or scam") => as("service_role", null, "INSERT INTO public.reports (reporter_id, reported_id, reported_type, reason, description) VALUES ($1, $2, $3, $4, 'Private words') RETURNING id", [by, target, type, reason]);
  let r = await file("user", BEN, ANN);
  check("ADM-05 a member's report of a person texts the owner once", !r.err && (await texts()).join() === "report", { r, t: await texts() });
  check("ADM-05 nothing the member typed goes in the text", !JSON.stringify((await db.query("SELECT body FROM public.zz_texts")).rows).includes("Private"));
  await db.exec("DELETE FROM public.zz_texts");
  await quietly(() => db.query("DELETE FROM public.reports"));
  r = await file("user", BEN, ANN);
  check("ADM-05 the same person reported again within 15 minutes is not a second text", !r.err && (await texts()).length === 0, { r, t: await texts() });
  await clear();
  await file("user", BEN, ADA);
  check("ADM-05 an admin's own report texts nobody", (await texts()).length === 0, await texts());
  await quietly(() => db.query("UPDATE public.profiles SET is_seed = true WHERE user_id = $1", [ANN]));
  await quietly(() => db.query("DELETE FROM public.reports"));
  await file("user", BEN, ANN);
  check("ADM-05 a test account's report texts nobody", (await texts()).length === 0, await texts());
  await quietly(() => db.query("UPDATE public.profiles SET is_seed = false WHERE user_id = $1", [ANN]));
  const JOB = "aaaaaaaa-0000-4000-8000-000000000001", SEEDJOB = "aaaaaaaa-0000-4000-8000-000000000002";
  await quietly(async () => {
    for (const [id, seed] of [[JOB, false], [SEEDJOB, true]]) await db.query(`INSERT INTO public.jobs (id, title, description, category, budget, location, parish, customer_id, helper_id, status, date_needed, start_time, is_seed)
      VALUES ($1, 'Rake', 'x', 'yard_work', 50, 'Lafayette, LA', 'Lafayette', $2, $3, 'disputed', '2027-01-02', '09:00', $4)`, [id, ANN, BEN, seed]);
  });
  await clear();
  await db.query("SELECT public.notify_ops_dispute_filed($1, 'Rake', 'no show', $2, false)", [JOB, ANN]);
  check("ADM-05 a real dispute texts the owner", (await texts()).join() === "dispute", await texts());
  await clear();
  await db.query("SELECT public.notify_ops_dispute_filed($1, 'Rake', 'no show', $2, false)", [SEEDJOB, ANN]);
  check("ADM-05 a test job's dispute texts nobody", (await texts()).length === 0, await texts());
  if (!skip) {
    await clear();
    for (let i = 0; i < 14; i++) await db.query("SELECT public.owner_alert_text('report', $1)", [`k${i}`]);
    check("ADM-05 at most 12 texts an hour", (await texts()).length === 12, (await texts()).length);
    await db.query("SELECT public.notify_ops_dispute_filed($1, 'Rake', 'no show', $2, false)", [JOB, ANN]);
    check("ADM-05 a dispute still texts when the hour is full", (await texts()).filter((t) => t === "dispute").length === 1, await texts());
    // One member, ten listings.
    await clear();
    const item = (n) => `dddddddd-0000-4000-8000-${String(n).padStart(12, "0")}`;
    await quietly(async () => {
      for (let n = 1; n <= 12; n++) await db.query("INSERT INTO public.declutter_items (id, seller_id, title, category, condition_stars, delivery_size, price_cents, current_price_cents, area_label, area_lat, area_lng, is_seed) VALUES ($1, $2, 'Lamp', 'home', 4, 'small', 2000, 2000, 'Lafayette', 30.2, -92.0, $3)", [item(n), BEN, n === 12]);
      await db.query("DELETE FROM public.reports");
    });
    for (let n = 1; n <= 10; n++) await quietReport("declutter_item", item(n), ANN);
    check("ADM-05 one member reporting ten listings is one text", (await texts()).join() === "report", await texts());
    await db.exec("UPDATE private.support_text_throttle SET last_sent_at = now() - interval '59 minutes'");
    await quietReport("declutter_item", item(11), ANN);
    check("ADM-05 and none more within the hour", (await texts()).length === 1, await texts());
    const danger = await quietReport("user", BEN, ANN, "Threats or violence");
    check("ADM-05 a danger from the same member still texts, in its own words", !danger.err && (await texts()).join() === "report,safety", { danger, t: await texts() });
    await clear();
    const seeded = await quietReport("declutter_item", item(12), ANN);
    check("ADM-05 a report about a test listing texts nobody", !seeded.err && (await texts()).length === 0, { seeded, t: await texts() });
    const isTest = async (type, id) => (await one("SELECT public.owner_report_is_test($1, $2) AS t", [type, id])).t;
    for (const type of ["user", "job", "application", "message", "review", "declutter_item", "declutter_wanted", "declutter_question", "declutter_answer", "declutter_review",
      "shop", "shop_item", "shop_review", "shop_talk_message", "shop_custom_request", "home_listing", "home_talk_message"]) {
      const before = (await one("SELECT count(*)::int AS n FROM public.error_logs WHERE tags->>'source' = 'owner_report_is_test'")).n;
      const t = await isTest(type, "eeeeeeee-0000-4000-8000-000000000001");
      const after = (await one("SELECT count(*)::int AS n FROM public.error_logs WHERE tags->>'source' = 'owner_report_is_test'")).n;
      check(`ADM-05 a ${type} report can be looked up, and one we don't know is real`, t === false && before === after, { t, before, after });
    }
    check("ADM-05 a test job is a test", (await isTest("job", SEEDJOB)) === true && (await isTest("job", JOB)) === false);
    // 2 AM. Only an ordinary report waits.
    await night(true);
    const support = async (who, words, reason = "[Other] No subject") => { const x = await as("service_role", null, "INSERT INTO public.reports (reporter_id, reported_id, reported_type, reason, description) VALUES ($1, $1, 'support', $2, $3) RETURNING id", [who, reason, words]); if (x.err) throw new Error(x.err); };
    const reportSaying = async (words, reason = "Something else") => { const x = await as("service_role", null, "INSERT INTO public.reports (reporter_id, reported_id, reported_type, reason, description) VALUES ($1, $2, 'user', $3, $4) RETURNING id", [ANN, BEN, reason, words]); if (x.err) throw new Error(x.err); };
    const said = async (name, want, run) => { await clear(); await run(); const t = (await texts()).join(); check(`ADM-05 2 AM: ${name}`, t === want, t); };
    await said("an ordinary support message texts right away, as it always did", "support", () => support(BEN, "I can't sign in"));
    await said("a knife outside the house", "support", () => support(BEN, "He pulled a knife on me and is outside my house"));
    await said("'Hi, are you there?' first, then the danger: both", "support,support", async () => { await support(BEN, "Hi, are you there?"); await support(BEN, "A Helpr is threatening me right now"); });
    await said("the same person's third danger message in a minute is not a third text", "support,support", async () => { await support(BEN, "Hi, are you there?"); await support(BEN, "He has a gun"); await support(BEN, "Please, he has a gun"); });
    await said("a report marked 'Something else' that says he threatened to hurt them", "safety", () => reportSaying("He threatened to hurt me"));
    await said("a report reason about violence, whatever is typed", "safety", () => reportSaying("see above", "Threats or violence"));
    await said("the support topic Report Someone, whatever is typed", "support,support", async () => { await support(BEN, "Hi"); await support(BEN, "See my last job", "[Report Someone] No subject"); });
    await said("Spanish: a knife outside the house", "safety", () => reportSaying("Sacó un cuchillo y está afuera de mi casa"));
    await said("Spanish: she is scared, he follows her", "safety", () => reportSaying("Tengo miedo, me está siguiendo"));
    await said("Spanish: he touched her and says he will kill her", "support,support", async () => { await support(BEN, "Hola, ¿hay alguien?"); await support(BEN, "Me tocó y dice que me va a matar"); });
    const full = async () => { for (let i = 0; i < 12; i++) await db.query("SELECT public.owner_alert_text('dispute', $1)", [`x${i}`]); await db.exec("DELETE FROM public.zz_texts; UPDATE private.support_text_throttle SET conversation_key = 'member:' || conversation_key"); };
    await said("the 13th text of the hour: a danger still goes, an ordinary message doesn't", "support,safety", async () => { await full(); await support(BEN, "I can't sign in"); await support(BEN, "He attacked me"); await reportSaying("There is blood"); });
    await said("twelve dangers don't use up the hour for the next ordinary message", "support", async () => { for (let i = 0; i < 12; i++) await db.query("SELECT public.owner_alert_text('safety', $1)", [`y${i}`]); await db.exec("DELETE FROM public.zz_texts"); await support(BEN, "I can't sign in"); });
    await said("sexual comments to a daughter, the reason picked being an ordinary one", "safety", () => reportSaying("sexual comments to my daughter", "Spam or scam"));
    await said("the same in Spanish", "safety", () => reportSaying("Le hizo comentarios sexuales a mi hija", "Spam or scam"));
    // A phrase set aside as harmless hides only itself: never a person, and never another danger word in the same report.
    for (const words of ["a photo of a minor wearing only underwear", "He watched the minor change clothes", "He is grooming Catherine, she is 13", "He is grooming a petite girl online", "Se llevó a un menor que estaba solo",
      "the dog groomer touched my daughter", "It has a minor scratch and he followed my son home", "He was grooming my dog and showed a minor his phone",
      "He made the minor wear a swimsuit", "He let the minor fix his belt", "He had a minor fix his roof",
      "Lo vende a menor precio y le mandó fotos a un menor", "A menor precio, dijo, y tocó a mi hija", "Pidió un menor precio y me siguió hasta mi casa con una navaja"])
      await said(`"${words}"`, "safety", () => reportSaying(words));
    // The reviewer's sentences: a person under 18, or a girl, boy or teenager beside a worrying word, texts at once.
    for (const words of ["He posted a photo of a minor wearing only underwear", "Vi al vecino con un menor que lloraba", "Tocó a una menor que vive al lado", "The mobile groomer was alone with a child",
      "He keeps messaging her and she is 13", "He's asking her out, she's only 15.", "She was 14 and he knew it", "He met up with a 14 year old girl", "He is dating a 16-year-old", "He wrote to a 15 yo girl",
      "He was alone with a teenager", "He gave a boy beer", "He took a girl to his truck", "He keeps texting a teenage girl", "He took pictures of a girl at the pool",
      "Una chica de 14 años", "Invitó a una muchacha a su casa", "Estaba a solas con un adolescente", "a 15 yo girl", "He watched a minor scratch himself", "He made a minor tear her dress"])
      await said(`"${words}"`, "safety", () => reportSaying(words));
    // Everyday reports wait for 8 AM.
    for (const words of ["The boy next door mowed my lawn", "The girl who came did a bad job", "A teenager showed up instead of the Helpr", "He is 15 minutes late", "He was 10 minutes away and never came", "The dryer is 12 years old", "She sold me a 12 year old dryer",
      "It is a 5 year old couch, not new", "Boys bike, size 16, wrong photo", "Girls bedroom set is broken", "He is 2 hours late and rude", "La lavadora tiene 12 años", "El muchacho solo cortó la mitad", "The boy pulled the weeds but left the trash", "She has 15 listings with the same photo", "He charged 12 dollars more"])
      await said(`"${words}" waits`, "", async () => { await db.exec("DELETE FROM private.owner_texts_waiting"); await reportSaying(words); if ((await one("SELECT count(*)::int AS n FROM private.owner_texts_waiting")).n !== 1) await db.exec(`INSERT INTO public.zz_texts VALUES ('{"owner_alert":"not on the 8 AM list"}')`); });
    // Guests: any address can be typed, so a flood of them has its own 12 an hour. A member's danger message never waits.
    const guest = async (n, words) => { const x = await as("service_role", null, "INSERT INTO public.reports (reporter_id, reported_id, reported_type, reason, description) VALUES (NULL, '00000000-0000-0000-0000-000000000000', 'support', '[Other] Guest message', $1) RETURNING id", [`${words}\n\n(Submitted from /support)\nGuest: Someone <guest${n}@bayoumail.net>`]); if (x.err) throw new Error(x.err); };
    for (const [lang, words, mine] of [["English", "He has a gun", "He is outside my house with a knife"], ["Spanish", "Tiene una pistola", "Está afuera de mi casa con un cuchillo"]]) {
      await said(`40 guest danger messages in ${lang} are 12 texts, and a member's still goes`, [...Array(13).fill("support")].join(), async () => { for (let i = 0; i < 40; i++) await guest(i, words); await support(BEN, mine); });
      await said(`after that flood in ${lang} an ordinary message still texts`, "support", async () => { for (let i = 0; i < 40; i++) await guest(i, words); await db.exec("DELETE FROM public.zz_texts"); await support(BEN, "I can't sign in"); });
    }
    check("ADM-05 the guest cap is logged once", (await one("SELECT count(*)::int AS n FROM public.error_logs WHERE message = 'guest danger text cap reached'")).n === 1);
    const safe = async (words) => (await one("SELECT public.owner_text_is_safety('Something else', $1) AS s", [words])).s;
    for (const words of ["They touched me", "He keeps following me", "I am scared", "I called the police", "Me pegó y hay sangre", "Llamé a la policía", "Tiene una pistola", "Me amenazó", "Está frente a mi casa", "Me siento insegura",
      "He sent me naked pictures", "He asked for nudes", "He exposed himself", "He is grooming a girl online", "She is a minor", "They are underage", "He was alone with a child", "He talked to my son", "He followed my kid home",
      "Me mandó fotos desnudo", "Se expuso", "Es menor de edad", "Le habló a un menor", "Habló con mi hijo", "Estaba solo con una niña", "Le enseñó sus partes íntimas"])
      check(`ADM-05 a danger: ${words}`, (await safe(words)) === true);
    for (const words of ["The photo is of another couch", "Hit me up when it sells", "Pick up at my house at 5", "Lo dejé en mi casa ayer", "He asked me to pay on Venmo", "La lámpara no prende", "It has a minor scratch", "The dog grooming was late", "Grooming my dog took two hours", "A menor precio que el mío", "dog grooming", "a minor scratch", "a menor precio", "Minor scratches on the side", "Only minor wear and tear"])
      check(`ADM-05 not one: ${words}`, (await safe(words)) === false);
    // The ordinary report waits, and one text goes at 8 AM.
    const run = () => db.query("SELECT public.sms_dispatch_due()");
    const waiting = async () => (await one("SELECT count(*)::int AS n FROM private.owner_texts_waiting")).n;
    await db.exec("DELETE FROM private.owner_texts_waiting");
    await said("an ordinary report waits, a dispute doesn't", "dispute", async () => { await reportSaying("Wrong photo"); await quietReport("declutter_item", item(2), BEN); await db.query("SELECT public.notify_ops_dispute_filed($1, 'Rake', 'no show', $2, false)", [JOB, ANN]); await run(); });
    check("ADM-05 both reports are kept", (await waiting()) === 2, await waiting());
    await night(false);
    await clear();
    await run(); await run();
    const asked = (await db.query("SELECT body FROM public.zz_texts")).rows.map((x) => x.body);
    check("ADM-05 8 AM: one text is asked for, and not a second while it is on its way", asked.length === 1 && Number.isSafeInteger(asked[0].owner_overnight) && asked[0].owner_support_text === undefined, asked);
    check("ADM-05 what waited stays on the list until the text is taken", (await waiting()) === 2, await waiting());
    await db.exec("UPDATE private.owner_texts_waiting SET asked_at = now() - interval '2 minutes'");
    await run();
    check("ADM-05 not taken: the next run asks again", (await texts()).join() === "overnight,overnight", await texts());
    await db.exec("UPDATE private.owner_texts_waiting SET asked_at = now() - interval '2 minutes', tries = 5");
    await run();
    check("ADM-05 after five tries it asks once an hour", (await texts()).length === 2, await texts());
    await db.query("INSERT INTO private.owner_texts_waiting (kind) VALUES ('report')");
    const cleared = await as("service_role", null, "SELECT public.owner_texts_sent($1) AS n", [asked[0].owner_overnight]);
    check("ADM-05 taken: what it stood for is off the list, a newer one stays", cleared.rows?.[0]?.n === 2 && (await waiting()) === 1, { cleared, w: await waiting() });
    const mc = await member("SELECT public.owner_texts_sent(99)");
    check("ADM-05 a member can't clear it", /permission denied/.test(mc.err ?? ""), mc);
    const m = await member("SELECT public.owner_alert_text('report', 'x')");
    check("ADM-05 a member can't send one", /permission denied/.test(m.err ?? ""), m);
  }
}

// ── ADM-06: the daily email reads the admin home's own numbers ────────────────────────────────────────────────────────
{
  const home = (await admin("SELECT public.admin_queue_counts() AS c")).rows?.[0]?.c;
  const mail = await as("service_role", null, "SELECT public.owner_waiting_counts() AS c, auth.uid() AS after");
  check("ADM-06 the email's numbers are the home's", !!mail.rows && JSON.stringify(mail.rows[0].c) === JSON.stringify(home), { mail, home });
  check("ADM-06 the caller is nobody again afterwards", mail.rows?.[0]?.after === null, mail.rows?.[0]?.after ?? mail.err);
  for (const who of [ANN, ADA]) {
    const r = await as("authenticated", who, "SELECT public.owner_waiting_counts() AS c");
    check("ADM-06 no signed-in person can call it", /permission denied/.test(r.err ?? ""), r);
  }
}

// ── ADM-07: an admin can clear a problem; the next time it happens it is back ─────────────────────────────────────────
{
  const apply = () => db.query("SELECT public.ops_alert_apply('user-error-screen', 'user-error-screen', '/jobs · error screen shown', 'error') AS id");
  const id = (await apply()).rows[0].id;
  const status = async () => (await one("SELECT status FROM public.ops_alert_ledger WHERE id = $1", [id])).status;
  const m = await member("SELECT public.admin_alert_handled($1) AS ok", [id]);
  check("ADM-07 a member can't clear one", /admin_only/.test(m.err ?? "") && (await status()) === "open", m);
  const a = await admin("SELECT public.admin_alert_handled($1) AS ok", [id]);
  check("ADM-07 an admin clears it: off the list, not closed, and logged", a.rows?.[0]?.ok === true && (await status()) === "verifying"
    && (await one("SELECT count(*)::int AS n FROM public.admin_audit_log WHERE action = 'app_problem_handled' AND target_id = $1", [id])).n === 1, { a, s: await status() });
  await apply();
  check("ADM-07 it comes back the next time it happens", (await status()) === "open", await status());
}

// ── ADM-03 / ADM-04: the newest rows are all a test account's; the real ones are still the first page ─────────────────
{
  const TEST = uid(6);
  await quietly(async () => {
    await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, 'e2e@mailinator.com', now())", [TEST]);
    await db.query("INSERT INTO public.profiles(user_id, full_name, email, is_seed) VALUES ($1, 'Test Person', 'e2e@mailinator.com', true) ON CONFLICT (user_id) DO UPDATE SET is_seed = true", [TEST]);
    await db.exec("DELETE FROM public.notification_logs; DELETE FROM public.admin_audit_log");
    const log = (who, subject, ago) => db.query("INSERT INTO public.notification_logs (user_id, category, channel, status, subject, created_at) VALUES ($1, 'messages', 'in_app', 'sent', $2, now() - make_interval(mins => $3))", [who, subject, ago]);
    for (let i = 0; i < 60; i++) await log(TEST, "test notice", i);
    await log(ANN, "Your 100% job", 100);
    await log(ANN, "Second", 101);
    await log(BEN, "Third", 102);
    const act = (who, action, type, target, details, ago) => db.query("INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details, created_at) VALUES ($1, $2, $3, $4, $5, now() - make_interval(mins => $6))", [who, action, type, target, details, ago]);
    for (let i = 0; i < 60; i++) await act(null, "UPDATE", "user_bans", "x", { new: { user_id: TEST }, old: { user_id: TEST } }, i);
    await act(TEST, "ban_user", "user", ANN, {}, 70);
    await act(ADA, "set_ban_status", "user", TEST, {}, 71);
    await act(ADA, "job_admin_refund", "job", "aaaaaaaa-0000-4000-8000-000000000002", {}, 72);
    await act(null, "DELETE", "user_bans", "y", { old: { reason: "E2E ban journey abc" } }, 73);
    await act(ADA, "ban_user", "user", BEN, { reason: "spam" }, 100);
    await act(null, "UPDATE", "platform_settings", "z", { new: { a: 1 }, old: { a: 2 } }, 101);
  });
  const log = async (args) => (await admin(`SELECT public.admin_notification_log(${args}) AS l`)).rows?.[0]?.l;
  const first = await log("p_limit => 2");
  check("ADM-03 the first page is real rows, and the total counts only them", first?.total === 3 && first.rows.map((x) => x.subject).join() === "Your 100% job,Second", first);
  const second = await log("p_limit => 2, p_offset => 2");
  check("ADM-03 the next page follows on", second?.rows.map((x) => x.subject).join() === "Third", second);
  const mine = await log("p_search => 'u1@bayoumail.net'");
  check("ADM-03 a member is found by email though an in-app notice has none on it", mine?.total === 2, mine);
  check("ADM-03 a % in a search is only a %", (await log("p_search => '100%'"))?.total === 1 && (await log("p_search => '%'"))?.total === 1);
  check("ADM-03 a filter that fits nothing is none", (await log("p_status => 'failed'"))?.total === 0);
  const audit = async (args) => (await admin(`SELECT public.admin_audit_entries(${args}) AS l`)).rows?.[0]?.l;
  const all = await audit("p_limit => 1");
  check("ADM-04 only real rows, counted by who acted", all?.all === 2 && all.people === 1 && all.automatic === 1 && all.rows[0].action === "ban_user" && all.rows[0].admin_full_name === "Ada Admin", all);
  check("ADM-04 the older one is on the next page", (await audit("p_limit => 1, p_offset => 1"))?.rows[0]?.target_type === "platform_settings");
  check("ADM-04 test rows are there when asked for", (await audit("p_include_test => true"))?.all === 66, (await audit("p_include_test => true"))?.all);
  for (const fn of ["admin_notification_log", "admin_audit_entries"]) {
    const m = await member(`SELECT public.${fn}()`);
    check(`ADM-03/04 a member gets nothing from ${fn}`, /admin_only/.test(m.err ?? ""), m);
    const g = await as("anon", null, `SELECT public.${fn}()`);
    check(`ADM-03/04 a guest can't call ${fn}`, /permission denied/.test(g.err ?? ""), g);
  }
}

// ── ADM-09: one line for each real paid Declutter sale and bump, with what we kept ───────────────────────────────────
{
  const TEST = uid(6);
  const oid = (n) => `cccccccc-0000-4000-8000-${String(n).padStart(12, "0")}`;
  await quietly(async () => {
    const order = (n, buyer, seller, over = {}) => {
      const r = { id: oid(n), buyer_id: buyer, seller_id: seller, status: "handed_over", handover: "porch", items_cents: 2000, premium_cents: 170, tax_cents: 0, total_cents: 2170,
        stripe_payment_intent_id: `pi_o${n}`, paid_at: "2026-12-20T12:00:00Z", fee_rule: "f1", paid_with: "card", is_seed: false, ...over };
      const k = Object.keys(r);
      return db.query(`INSERT INTO public.declutter_orders (${k.join(",")}) VALUES (${k.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(r));
    };
    const refund = (n, reason, policy, over = {}) => {
      const r = { order_id: oid(n), stripe_payment_intent_id: `pi_o${n}`, reason, fee_policy: policy, paid_cents: 2170, card_fee_cents: 0, refund_cents: 2170, kept_cents: 0, status: "succeeded", is_seed: false, ...over };
      const k = Object.keys(r);
      return db.query(`INSERT INTO public.declutter_refunds (${k.join(",")}) VALUES (${k.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(r));
    };
    await order(1, ANN, BEN);
    await order(2, ANN, BEN, { status: "refunded" });
    await refund(2, "seller_out", "full_seller_pays_fee");
    await order(3, ANN, BEN, { status: "refunded" });
    await refund(3, "buyer_no_show", "keep_buyer_fee", { kept_cents: 170, refund_cents: 2000 });
    await order(4, ANN, BEN);
    await refund(4, "refund_request_part", "agreed_part", { refund_cents: 500 });
    await order(5, ANN, BEN, { status: "expired", paid_at: null });
    await order(6, TEST, BEN);
    await order(7, ANN, BEN, { is_seed: true });
    // Shipped: the card is held, then captured or let go.
    const ship = { handover: "ship", fee_rule: "f1_ship", shipping_cents: 1000, premium_cents: 220, total_cents: 3220 };
    await order(8, ANN, BEN, { ...ship, ship_capture: "held", status: "paid" });
    await order(9, ANN, BEN, { ...ship, ship_capture: "released", status: "expired" });
    await order(10, ANN, BEN, { ...ship, ship_capture: "captured" });
    // The $2 setup fee, kept and given back.
    await order(11, ANN, BEN, { setup_fee_cents: 200, setup_fee_state: "claimed" });
    await order(12, ANN, BEN, { setup_fee_cents: 200, setup_fee_state: "refunded", setup_fee_refund_id: "re_setup" });
    await order(13, ANN, BEN, { setup_fee_cents: 200, setup_fee_state: "not_charged" });
    // The delivery part given back alone.
    await order(14, ANN, BEN, { handover: "delivery", delivery_cents: 800, total_cents: 2970 });
    await db.query("INSERT INTO public.declutter_delivery_refunds (order_id, stripe_payment_intent_id, reason, refund_cents, status, is_seed) VALUES ($1, 'pi_o14', 'no_helpr', 800, 'succeeded', false)", [oid(14)]);
    // Refunds made in the Stripe Dashboard: part, all, one that failed, and two that together settled the row.
    const hand = (id, n, cents, over = {}) => db.query("INSERT INTO public.declutter_hand_refunds (stripe_refund_id, stripe_payment_intent_id, order_id, amount_cents, livemode, hand_outcome, failed_at) VALUES ($1, $2, $3, $4, true, $5, $6)",
      [id, `pi_o${n}`, oid(n), cents, over.outcome ?? "recorded", over.failed ?? null]);
    await order(15, ANN, BEN); await hand("re_h15", 15, 300);
    await order(16, ANN, BEN); await hand("re_h16", 16, 2170);
    await order(17, ANN, BEN); await hand("re_h17", 17, 2170, { failed: "2026-12-21T00:00:00Z" });
    await order(18, ANN, BEN, { status: "refunded" }); await hand("re_h18a", 18, 1000); await hand("re_h18b", 18, 1170, { outcome: "settled" });
    await refund(18, "seller_out", "full_seller_pays_fee", { stripe_refund_ref: "re_h18b" });
    // The same Dashboard refund, also in the ledger the webhook writes: a delivery refund's own, and a setup fee's own.
    await order(19, ANN, BEN, { handover: "delivery", delivery_cents: 800, total_cents: 2970 }); await hand("re_h19", 19, 800);
    await db.query("INSERT INTO public.declutter_delivery_refunds (order_id, stripe_payment_intent_id, reason, refund_cents, status, stripe_refund_ref, is_seed) VALUES ($1, 'pi_o19', 'no_helpr', 800, 'succeeded', 're_h19', false)", [oid(19)]);
    await order(20, ANN, BEN, { setup_fee_cents: 200, setup_fee_state: "refunded", setup_fee_refund_id: "re_h20" }); await hand("re_h20", 20, 200);
    // A first sale sent back whole from the Dashboard, setup fee and all; and one where only the price went back.
    await order(21, ANN, BEN, { setup_fee_cents: 200, setup_fee_state: "claimed" }); await hand("re_h21", 21, 2370);
    await order(22, ANN, BEN, { setup_fee_cents: 200, setup_fee_state: "claimed" }); await hand("re_h22", 22, 2170);
  });
  const r = await admin("SELECT public.admin_declutter_money() AS m");
  const by = Object.fromEntries((r.rows?.[0]?.m?.lines ?? []).map((l) => [Number(l.id.slice(-4)), l]));
  check("ADM-09 the real paid sales, no unpaid, seed or test one, none whose card was only held or let go", Object.keys(by).join() === "1,2,3,4,10,11,12,13,14,15,16,17,18,19,20,21,22", r.rows ? Object.keys(by) : r);
  const nums = (n) => [by[n]?.charged_cents, by[n]?.refunded_cents, by[n]?.fees_cents].join();
  check("ADM-09 a shipped sale counts once its card is charged", nums(10) === "3220,0,220", by[10]);
  check("ADM-09 the setup fee is paid in, and in our fees", nums(11) === "2370,0,370", by[11]);
  check("ADM-09 a setup fee given back is paid in and sent back", nums(12) === "2370,200,170", by[12]);
  check("ADM-09 one never charged is in neither", nums(13) === "2170,0,170", by[13]);
  check("ADM-09 a delivery part given back alone is sent back, the buyer fee stays", nums(14) === "2970,800,170", by[14]);
  check("ADM-09 a Stripe Dashboard refund is sent back", nums(15) === "2170,300,170", by[15]);
  check("ADM-09 one for all of it leaves no fee", nums(16) === "2170,2170,0", by[16]);
  check("ADM-09 one that failed counts for nothing", nums(17) === "2170,0,170", by[17]);
  check("ADM-09 two Dashboard refunds that settled the row are not counted twice", nums(18) === "2170,2170,0", by[18]);
  check("ADM-09 a delivery part sent back by hand in Stripe counts once", nums(19) === "2970,800,170", by[19]);
  check("ADM-09 so does a setup fee", nums(20) === "2370,200,170", by[20]);
  check("ADM-09 a first sale sent back whole, setup fee too, leaves us nothing", nums(21) === "2370,2370,0", by[21]);
  check("ADM-09 only the price sent back leaves the setup fee", nums(22) === "2370,2170,200", by[22]);
  check("ADM-09 a sale keeps the buyer fee", by[1]?.fees_cents === 170 && by[1]?.charged_cents === 2170, by[1]);
  check("ADM-09 a whole refund keeps nothing", by[2]?.fees_cents === 0 && by[2]?.refunded_cents === 2170, by[2]);
  check("ADM-09 a buyer who never came: only what the refund kept", by[3]?.fees_cents === 170 && by[3]?.refunded_cents === 2000, by[3]);
  check("ADM-09 a part refund leaves the buyer fee", by[4]?.fees_cents === 170 && by[4]?.refunded_cents === 500, by[4]);
  const m = await member("SELECT public.admin_declutter_money()");
  check("ADM-09 a member gets nothing", /admin_only/.test(m.err ?? ""), m);
}

console.log(`\n${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
