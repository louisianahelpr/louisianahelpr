/**
 * FTU-1649 PGlite proof: the expiry sweep (newest CREATE of
 * public.sweep_expired_auto_bans across supabase/migrations) writes the one
 * shared "account open again" notice from
 * supabase/functions/_shared/accountReopenedNotice.ts: same title, same body
 * tail, same link as the three app paths.
 *
 *   node src/test/pglite/accountReopenedNotice.pglite.mjs
 *
 * pglite is not a dependency (CLAUDE.md): it is loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { newestFunction } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

const shared = readFileSync(new URL("../../../supabase/functions/_shared/accountReopenedNotice.ts", import.meta.url), "utf8");
const constant = (name) => new RegExp(`export const ${name} = '([^']+)'`).exec(shared)?.[1];
const TITLE = constant("ACCOUNT_REOPENED_TITLE");
const TAIL = constant("ACCOUNT_REOPENED_TAIL");
const LINK = constant("ACCOUNT_REOPENED_LINK");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const db = new PGlite();
await db.exec(`
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), read boolean,
  user_id uuid, type text, title text, message text, link text, created_at timestamptz DEFAULT now());
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, email text, ban_status text,
  auto_suspended_until timestamptz);
-- Read by the sweep since Q3-36 FTU-1633 (an open ban-review case holds the pause); empty here.
CREATE TABLE public.user_violations (user_id uuid, action_taken text, created_at timestamptz DEFAULT now());
-- Read by the sweep since FTU-1652 (a final warning ends after 90 days, finalWarningEnds.pglite.mjs); nobody is on one here.
CREATE FUNCTION public.final_warning_ends_at(uuid) RETURNS timestamptz LANGUAGE sql AS $f$ SELECT NULL::timestamptz $f$;
CREATE FUNCTION public.log_cron_defect(text, text, text, jsonb) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
CREATE ROLE anon; CREATE ROLE authenticated;
`);
const { file, stmt } = newestFunction("sweep_expired_auto_bans");
await db.exec(stmt);
console.log(`sweep_expired_auto_bans from ${file}`);

const ENDED = "00000000-0000-0000-0000-0000000000e1";
const STILL = "00000000-0000-0000-0000-0000000000e2";
await db.exec(`
INSERT INTO public.profiles VALUES ('${ENDED}', 'Ana P.', 'ana@ban.test', 'temp_banned', now() - interval '1 minute');
INSERT INTO public.profiles VALUES ('${STILL}', 'Luc B.', 'luc@ban.test', 'temp_banned', now() + interval '1 day');
`);
const n = (await db.query(`SELECT public.sweep_expired_auto_bans() AS n`)).rows[0].n;
const rows = (await db.query(`SELECT user_id, title, message, link FROM public.notifications`)).rows;
const mine = rows.find((r) => r.user_id === ENDED);

check("constants read from accountReopenedNotice.ts", !!TITLE && !!TAIL && !!LINK, `${TITLE} / ${TAIL} / ${LINK}`);
check("the sweep lifts only the ended pause", n === 1 && rows.length === 1, `returned ${n}, notices ${rows.length}`);
check("the sweep's title is the shared title", mine?.title === TITLE, mine?.title);
check("the sweep's message ends with the shared tail", typeof mine?.message === "string" && mine.message.endsWith(` ${TAIL}`), mine?.message);
check("the sweep's link is the shared link", mine?.link === LINK, mine?.link);
check("no em dash and no 'admin' in the notice", !/—|\badmin/i.test(`${mine?.title} ${mine?.message}`), mine?.message);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
