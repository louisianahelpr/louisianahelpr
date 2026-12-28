#!/usr/bin/env node
/**
 * PGlite proof for PRO-01 (audit 12-27): a job's photos show to nobody outside that job until its customer says yes.
 * Every migration replayed in order, then the two PRO-01 ones three times. Each rule is asked as a guest, as the
 * customer, as the Helpr and as somebody else, through the API roles.
 *
 *   node src/test/pglite/jobPhotosWaitForCustomer.pglite.mjs                      # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/jobPhotosWaitForCustomer.pglite.mjs   # RED: the photo of a house shows
 *   NEW_MIGRATION=first node src/test/pglite/jobPhotosWaitForCustomer.pglite.mjs  # RED: a yes covers a photo added later
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const FIRST = "20261228061016_job_photos_wait_for_the_customer.sql";
const MIGS = process.env.NEW_MIGRATION === "skip" ? [] : process.env.NEW_MIGRATION === "first" ? [FIRST] : [FIRST, "20261228095857_a_new_job_photo_asks_again.sql"];
const db = await allMigrationsDb({ before: FIRST.slice(0, 14) });
const apply = async () => { for (const m of MIGS) await db.exec(readFileSync(MIGRATIONS_DIR + m, "utf8")); };
if (MIGS.length < 2) console.log(`NEW_MIGRATION=${process.env.NEW_MIGRATION}: running with ${MIGS.length} of the 2 new migrations (expect FAILs)`);
for (let i = 1; i <= 3; i++) { await apply(); console.log("apply", i, "ok"); }

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 300)}`}`); };
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [CAM, HAL, OZ, ADA, REE] = [1, 2, 3, 4, 5].map(uid);

async function as(role, sub, sql, params = []) {
  await db.exec("BEGIN");
  try {
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true), set_config('request.jwt.claims', $3, true)",
      [sub ?? "", role, JSON.stringify(sub ? { sub, role, aal: "aal1" } : { role })]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    const { rows } = await db.query(sql, params);
    await db.exec("COMMIT");
    return { rows, v: rows[0] ? Object.values(rows[0])[0] : undefined };
  } catch (e) {
    await db.exec("ROLLBACK");
    return { err: e.message, code: e.code };
  }
}
const member = (sub, sql, p) => as("authenticated", sub, sql, p);
const guest = (sql, p) => as("anon", null, sql, p);

await db.exec("SET session_replication_role = replica");
for (const [id, name, i] of [[CAM, "Cam Customer", 1], [HAL, "Hal Helpr", 2], [OZ, "Oz Other", 3], [ADA, "Ada Admin", 4], [REE, "Ree Roster", 5]]) {
  await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `u${i}@example.test`]);
  await db.query(`INSERT INTO public.profiles(user_id, full_name, email, email_verified, handle, is_seed, age_attested_at) VALUES ($1, $2, $3, true, $4, false, now())
    ON CONFLICT (user_id) DO UPDATE SET full_name = excluded.full_name, email_verified = true, handle = excluded.handle, is_seed = false, age_attested_at = now()`, [id, name, `u${i}@example.test`, `m-${i}x`]);
}
await db.query("INSERT INTO public.user_roles(user_id, role) VALUES ($1, 'admin')", [ADA]);
const J = "aaaaaaaa-0000-4000-8000-000000000001", JC = "aaaaaaaa-0000-4000-8000-000000000002";
const PHOTO = `${J}/after-1.jpg`, CREW = `${JC}/after-1.jpg`;
for (const [id, helper, group, photos] of [[J, HAL, false, [PHOTO]], [JC, null, true, []]]) {
  await db.query(`INSERT INTO public.jobs(id, title, description, category, budget, location, customer_id, helper_id, is_group_job, status, payment_status, proof_after_urls, completed_at, date_needed, start_time, is_seed, helpers_needed, helper_confirmed_at, updated_at)
    VALUES ($1, 'Mow', 'x', 'yard_work', 50, '1 Oak St, Lafayette, LA', $2, $3, $4, 'completed', 'released', $5, now(), current_date, '09:00', false, CASE WHEN $4 THEN 2 ELSE 1 END, CASE WHEN $4 THEN NULL ELSE now() END, now() - interval '40 days')`, [id, CAM, helper, group, photos]);
}
await db.query("INSERT INTO public.group_job_helpers(job_id, helper_id, proof_after_urls) VALUES ($1, $2, $3), ($1, $4, '{}')", [JC, HAL, [CREW], REE]);
await db.query("INSERT INTO public.reviews(job_id, reviewer_id, reviewee_id, rating, feedback, feedback_visible_at, status, photo_urls) VALUES ($1, $2, $3, 5, 'Nice', now() - interval '1 day', 'published', ARRAY['https://x/public/job-photos/a.jpg'])", [J, HAL, CAM]);
await db.exec("SET session_replication_role = origin");
// Once more over the stored rows: the photo address already on a review goes too.
await apply();

const page = async () => (await guest("SELECT public.public_profile_work_photos('m-2x')")).v ?? [];
const object = async (id) => (await as("service_role", null, "SELECT public.profile_work_photo_object($1)", [id])).v;
const tick = await member(HAL, "SELECT public.set_job_photo_shown($1, $2, true)", [J, PHOTO]);
check("the Helpr can still pick a photo", tick.v === true, tick);
const pickId = (await db.query("SELECT id FROM public.profile_job_photos WHERE photo_path = $1", [PHOTO])).rows[0]?.id;
check("CONTROL the pick is stored", !!pickId, pickId);

let list = await page();
check("nobody asked the customer: the public page shows no photo", list.length === 0, list);
check("nobody asked the customer: the image itself is refused", (await object(pickId)) === null, await object(pickId));

let r = await member(CAM, "SELECT public.my_job_photo_choice($1)", [J]);
check("the customer's answer starts as no", r.v === false, r);
r = await member(HAL, "SELECT public.my_job_photo_choice($1)", [J]);
check("the Helpr is not asked for the customer", !r.err && r.v === null, r);
r = await member(HAL, "SELECT public.set_my_job_photo_choice($1, true)", [J]);
check("the Helpr cannot say yes for the customer", /not_your_job/.test(r.err ?? ""), r);
r = await member(HAL, "SELECT id FROM public.jobs WHERE id = $1", [J]);
check("CONTROL the Helpr can see this job row, so the next refusal is about the column", r.rows?.length === 1, r);
r = await member(HAL, "UPDATE public.jobs SET job_photos_ok_at = now() WHERE id = $1 RETURNING id", [J]);
check("the Helpr cannot write the yes straight onto the job", /job_photos_ok_at/.test(r.err ?? ""), r);
r = await member(OZ, "SELECT public.set_my_job_photo_choice($1, true)", [J]);
check("a stranger cannot say yes", /not_your_job/.test(r.err ?? ""), r);
r = await guest("SELECT public.set_my_job_photo_choice($1, true)", [J]);
check("a guest cannot call it", /permission denied/.test(r.err ?? ""), r);
check("still hidden after every refused try", (await page()).length === 0, await page());

r = await member(CAM, "SELECT public.set_my_job_photo_choice($1, true)", [J]);
check("the customer says yes", r.v === true, r);
list = await page();
check("then the photo shows", list.length === 1 && (await object(pickId)) === PHOTO, list);
await db.query("UPDATE public.profiles SET share_job_photos = false WHERE user_id = $1", [CAM]);
check("the Settings switch still hides it on top of a yes", (await page()).length === 0, await page());
await db.query("UPDATE public.profiles SET share_job_photos = true WHERE user_id = $1", [CAM]);
r = await member(CAM, "SELECT public.set_my_job_photo_choice($1, false)", [J]);
check("the customer takes it back and the photo is gone, list and image", r.v === false && (await page()).length === 0 && (await object(pickId)) === null, r);

await member(HAL, "SELECT public.set_job_photo_shown($1, $2, true)", [JC, CREW]);
r = await member(CAM, "SELECT public.my_job_photo_choice($1)", [JC]);
check("a crew job asks too (its photos are on the crew's rows)", r.v === false, r);
await member(CAM, "SELECT public.set_my_job_photo_choice($1, true)", [JC]);
check("one job's yes shows that job only", (await page()).length === 1, await page());

// A yes covers the photos the customer had seen, nothing added later.
const ok = async (id) => (await db.query("SELECT job_photos_ok_at IS NOT NULL AS ok FROM public.jobs WHERE id = $1", [id])).rows[0].ok;
const asked = async () => (await db.query("SELECT count(*)::int AS n FROM public.notifications WHERE user_id = $1 AND title = 'There''s a new photo from your job'", [CAM])).rows[0].n;
await member(CAM, "SELECT public.set_my_job_photo_choice($1, true)", [J]);
r = (await db.query("SELECT updated_at < now() - interval '39 days' AS untouched FROM public.jobs WHERE id = $1", [J])).rows[0];
check("answering is not a change to the job: updated_at stays", r.untouched === true, r);
r = await member(HAL, "UPDATE public.jobs SET proof_after_urls = proof_after_urls WHERE id = $1 RETURNING id", [J]);
check("saving the same photos keeps the yes", r.rows?.length === 1 && (await ok(J)), r);
const LATER = `${J}/after-later.jpg`;
await db.query("INSERT INTO storage.objects(bucket_id, name, owner) VALUES ('proof-photos', $1, $2), ('proof-photos', $3, $2)", [LATER, HAL, `${JC}/after-later.jpg`]);
r = await member(HAL, "UPDATE public.jobs SET proof_after_urls = proof_after_urls || $2::text WHERE id = $1 RETURNING id", [J, LATER]);
check("CONTROL the Helpr's save itself goes through", r.rows?.length === 1, r);
await member(HAL, "SELECT public.set_job_photo_shown($1, $2, true)", [J, LATER]);
check("a photo added after the yes takes the yes back: neither it nor the first one shows", !(await ok(J)) && (await object(pickId)) === null && (await page()).length === 1, [await ok(J), await page()]);
check("and the customer is told, once", (await asked()) === 1, await asked());
r = await member(CAM, "SELECT public.my_job_photo_choice($1)", [J]);
check("the question is open again", r.v === false, r);
await member(CAM, "SELECT public.set_my_job_photo_choice($1, true)", [J]);
check("a new yes covers both", (await page()).length === 3, await page());

check("CONTROL the crew job still has its yes", await ok(JC), await ok(JC));
r = await member(REE, "SELECT public.rpc_group_member_set_proof($1, NULL, ARRAY[$2]::text[])", [JC, `${JC}/after-later.jpg`]);
check("CONTROL a crew member's save goes through", r.v?.ok === true, r);
check("a photo added by anyone on the crew takes that job's yes back too", !(await ok(JC)) && (await asked()) === 2, [await ok(JC), await asked()]);
await member(CAM, "SELECT public.set_my_job_photo_choice($1, true)", [JC]);
check("CONTROL and a new yes brings the crew's photo back", (await page()).length === 3, await page());

// Joining a crew is an INSERT: the same trigger runs, with no old row to compare with (only it is on for these).
await db.exec("ALTER TABLE public.group_job_helpers ENABLE ALWAYS TRIGGER zzz_group_job_helpers_new_photo_asks_again");
await db.exec("SET session_replication_role = replica");
r = await db.query("INSERT INTO public.group_job_helpers(job_id, helper_id) VALUES ($1, $2) RETURNING id", [JC, OZ]).catch((e) => ({ err: e.message }));
check("someone can still join the crew, and joining alone keeps the yes", r.rows?.length === 1 && (await ok(JC)), r);
await db.query("DELETE FROM public.group_job_helpers WHERE job_id = $1 AND helper_id = $2", [JC, OZ]);
await db.exec("SET session_replication_role = origin");
await db.exec("ALTER TABLE public.group_job_helpers ENABLE TRIGGER zzz_group_job_helpers_new_photo_asks_again");

// A repair in a tenant's home: the landlord who posted it cannot say yes for the tenant.
await db.exec("SET session_replication_role = replica");
await db.exec(`ALTER TABLE public.maintenance_requests DISABLE TRIGGER ALL`);
await db.query(`INSERT INTO public.maintenance_requests(id, tenancy_id, unit_id, property_id, tenant_id, landlord_id, property_label, unit_label, property_address, category, description, urgency, status, job_id)
  VALUES (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), $1, $2, 'House', 'A', '1 Oak St', 'plumbing', 'The kitchen sink has a leak under it', 'soon', 'approved', $3)`, [OZ, CAM, JC]).catch((e) => check("seed the tenant's request", false, e.message));
await db.exec("SET session_replication_role = origin");
r = await member(CAM, "SELECT public.my_job_photo_choice($1)", [JC]);
check("a tenant's repair asks nobody and shows nothing, even with a yes on the row", r.v === null && (await ok(JC)) && (await page()).length === 2, [r, await page()]);

r = await member(CAM, "INSERT INTO public.reviews(job_id, reviewer_id, reviewee_id, rating, photo_urls) VALUES ($1, $2, $3, 5, ARRAY['https://x/public/job-photos/b.jpg']) RETURNING id", [J, CAM, HAL]);
check("CONTROL a review can still be written", r.rows?.length === 1, r);
await member(CAM, "SELECT public.set_my_job_photo_choice($1, true)", [J]);
await db.exec("SET session_replication_role = replica");
await db.query("UPDATE public.profiles SET ban_status = 'temp_banned' WHERE user_id = $1", [CAM]);
await db.exec("SET session_replication_role = origin");
r = await member(CAM, "SELECT public.set_my_job_photo_choice($1, false)", [J]);
check("a suspended customer can still take a yes back", r.v === false, r);
r = await member(CAM, "SELECT public.set_my_job_photo_choice($1, true)", [J]);
check("a suspended customer cannot add one", /account_restricted/.test(r.err ?? ""), r);
r = await member(CAM, "UPDATE public.jobs SET title = 'x' WHERE id = $1", [JC]);
check("CONTROL the ban gate still refuses their other changes", /account_restricted/.test(r.err ?? ""), r);

r = await member(ADA, "SELECT public.job_photos_shareable($1)", [JC]);
check("our own posts and ads: no job says yes, even one with a yes for the Helpr's page", r.v === false, r);

r = await member(OZ, "SELECT photo_urls FROM public.reviews WHERE photo_urls IS NOT NULL");
check("no photo address on any review, for a member reading them all", r.rows?.length === 0, r);
r = await member(OZ, "SELECT count(*)::int AS n FROM public.reviews");
check("CONTROL the reviews themselves still read", r.v === 2, r);
r = await member(CAM, "SELECT photo_urls FROM public.reviews WHERE reviewer_id = $1", [CAM]);
check("an older app sending photos with a review saves the review without them", r.rows?.length === 1 && r.v === null, r);
const g = await db.query("SELECT has_function_privilege('anon','public.job_photos_withheld(uuid)','EXECUTE') a, has_function_privilege('authenticated','public.job_photos_withheld(uuid)','EXECUTE') b").catch((e) => ({ rows: [{ e: e.message }] }));
check("the rule itself is not callable by members or guests", g.rows[0].a === false && g.rows[0].b === false, g.rows[0]);

console.log(`\n${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
