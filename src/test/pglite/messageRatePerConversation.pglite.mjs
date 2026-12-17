#!/usr/bin/env node
/**
 * PGlite proof for 20261217014500_message_rate_per_conversation.sql (JOB-561, audit 1216): the send cap is 30 an hour
 * per conversation (sender, receiver, job) and 120 an hour overall, in the trigger AND in the INSERT policy's receiver
 * gate, and 'message_flooding' is raised only at the overall cap.
 *
 *   node src/test/pglite/messageRatePerConversation.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/messageRatePerConversation.pglite.mjs  # RED (the 30-overall cap)
 *
 * World: messagesWorld.mjs (prod's message tables, policies and triggers) after 20261004001242, plus the job-visits
 * receiver gate's table, then this migration three times (replay safety).
 */
import { messagesWorld, as, seed, checker, U, readMigration } from "./messagesWorld.mjs";

const SKIP = process.env.NEW_MIGRATION === "skip";
if (SKIP) console.log("NEW_MIGRATION=skip: the cap as it is on main (expect FAILs on R)");
const { db } = await messagesWorld({ skip: false });
await db.exec(`CREATE TABLE IF NOT EXISTS public.job_visits (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, status text);
GRANT SELECT ON public.job_visits TO authenticated;`);
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(readMigration("20261217014500_message_rate_per_conversation.sql"));
const { check, done } = checker();

const ago = (min) => `now() - interval '${min} minutes'`;
const flagsOn = async (u) => Number((await db.query(`SELECT count(*)::int AS n FROM public.fraud_flags WHERE user_id = '${u}' AND flag_type = 'message_flooding'`)).rows[0].n);
const send = (who, job, to) =>
  as(db, who, `INSERT INTO public.messages (job_id, sender_id, receiver_id, content) VALUES ('${job}', '${who}', '${to}', 'hello') RETURNING id`);
const gate = async (who, job, to) => {
  const r = await as(db, who, `SELECT public.can_send_message_to_in_job('${job}', '${to}') AS ok`);
  return r.ok ? r.rows[0].ok : r.err;
};

// A poster with 11 applicants who each wrote first.
const P = U(1), J = U(100);
const APPS = Array.from({ length: 11 }, (_, i) => U(200 + i));
await seed(db, `
INSERT INTO public.jobs (id, customer_id, status) VALUES ('${J}', '${P}', 'open');
INSERT INTO public.applications (job_id, helper_id, status) SELECT '${J}', a, 'pending' FROM unnest(ARRAY[${APPS.map((a) => `'${a}'`).join(",")}]::uuid[]) a;
INSERT INTO public.messages (job_id, sender_id, receiver_id, content, created_at) SELECT '${J}', a, '${P}', 'interested', ${ago(55)} FROM unnest(ARRAY[${APPS.map((a) => `'${a}'`).join(",")}]::uuid[]) a;
`);

// R: 10 applicants x 3 messages, then an 11th applicant.
{
  let firstErr = null;
  for (const a of APPS.slice(0, 10)) for (let k = 0; k < 3 && !firstErr; k++) {
    const r = await send(P, J, a);
    if (!r.ok) firstErr = `${a}#${k}: ${r.err}`;
  }
  check("R1 10 applicants x 3 messages each all land", !firstErr, firstErr ?? "30 sent");
  check("R2 ...and the busy poster is not fraud-flagged", (await flagsOn(P)) === 0, `flags=${await flagsOn(P)}`);
  check("R3 the policy gate still lets the poster write to an 11th applicant", (await gate(P, J, APPS[10])) === true, String(await gate(P, J, APPS[10])));
  const r = await send(P, J, APPS[10]);
  check("R4 the 31st message this hour, to a new applicant, lands", r.ok, r.ok ? "landed" : r.err);
}

// L: one conversation still caps at 30.
{
  const P2 = U(2), H2 = U(3), J2 = U(101);
  await seed(db, `
  INSERT INTO public.jobs (id, customer_id, helper_id, status) VALUES ('${J2}', '${P2}', '${H2}', 'accepted');
  INSERT INTO public.messages (job_id, sender_id, receiver_id, content, created_at) VALUES ('${J2}', '${H2}', '${P2}', 'hi', ${ago(50)});
  INSERT INTO public.messages (job_id, sender_id, receiver_id, content, created_at)
  SELECT '${J2}', '${P2}', '${H2}', 'm' || g, ${ago(40)} FROM generate_series(1, 30) g;`);
  const r = await send(P2, J2, H2);
  check("L1 a 31st message in ONE conversation this hour is refused", !r.ok && /too quickly|row-level security/i.test(r.err), r.ok ? "landed" : r.err);
  check("L2 ...and the policy gate says false", (await gate(P2, J2, H2)) === false, String(await gate(P2, J2, H2)));
}

// O: the overall cap, 120, and its flag.
{
  const P3 = U(4), J3 = U(102);
  const PEOPLE = Array.from({ length: 6 }, (_, i) => U(300 + i));
  await seed(db, `
  INSERT INTO public.jobs (id, customer_id, status) VALUES ('${J3}', '${P3}', 'open');
  INSERT INTO public.applications (job_id, helper_id, status) SELECT '${J3}', a, 'pending' FROM unnest(ARRAY[${PEOPLE.map((a) => `'${a}'`).join(",")}]::uuid[]) a;
  INSERT INTO public.messages (job_id, sender_id, receiver_id, content, created_at) SELECT '${J3}', a, '${P3}', 'hi', ${ago(55)} FROM unnest(ARRAY[${PEOPLE.map((a) => `'${a}'`).join(",")}]::uuid[]) a;
  `);
  // 119 own messages: 24 to each of the first 4 people, 23 to the 5th.
  const parts = PEOPLE.slice(0, 5).map((a, i) => `SELECT '${J3}'::uuid, '${P3}'::uuid, '${a}'::uuid, 'm', ${ago(30)} FROM generate_series(1, ${i < 4 ? 24 : 23})`);
  await seed(db, `INSERT INTO public.messages (job_id, sender_id, receiver_id, content, created_at) ${parts.join(" UNION ALL ")}`);
  const r120 = await send(P3, J3, PEOPLE[5]);
  check("O1 the 120th message this hour lands and writes the message_flooding flag", r120.ok && (await flagsOn(P3)) === 1, r120.ok ? `flags=${await flagsOn(P3)}` : r120.err);
  const r121 = await send(P3, J3, PEOPLE[5]);
  check("O2 the 121st overall is refused", !r121.ok && /too quickly|row-level security/i.test(r121.err), r121.ok ? "landed" : r121.err);
  check("O3 ...and the policy gate says false at 120", (await gate(P3, J3, PEOPLE[5])) === false, String(await gate(P3, J3, PEOPLE[5])));
}
done();
