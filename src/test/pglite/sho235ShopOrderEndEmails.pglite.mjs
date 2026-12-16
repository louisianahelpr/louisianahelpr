#!/usr/bin/env node
/**
 * PGlite proof for 20261215120000_sho235_shop_order_end_emails.sql (SHO-235): an order that ended without a charge is
 * emailed to the buyer, and one the shop may be making that ended is emailed to the shop. Built on the chain of
 * shopsDownloadReceiptEmail.pglite.mjs: the trigger as 20261206171832 left it, then this migration.
 *
 *   node src/test/pglite/sho235ShopOrderEndEmails.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/sho235ShopOrderEndEmails.pglite.mjs  # RED: none of them is emailed
 *
 * (Original chain note) PGlite proof for 20261206171832_shops_download_receipt_email.sql (SHO-475, fix queue 12-03 packet Q1-27): a paid
 * download's "Your download is ready" receipt is emailed to the buyer exactly once.
 * The chain is the one prod runs: the notice row's type comes from the REAL newest declutter_notice_type
 * (20261206124327), exactly as declutter_notify_strict stores it (20261102113853:89), so shop_order_captured's
 * 'payment' type is filed as 'shops_orders' before any trigger reads it. Both email triggers are loaded as the
 * migrations leave them before this fix (20261108185110's trg_email_shop_download_ready, 20261112073633's
 * trg_email_shop_order_notice) with their REAL trigger functions; send_notice_email is a recorder (the switch, master
 * switch and test/seed refusal live in send-notification-email).
 *
 *   node src/test/pglite/shopsDownloadReceiptEmail.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsDownloadReceiptEmail.pglite.mjs  # RED: the receipt is never emailed
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const MIGRATION = readFileSync(process.env.MIGRATION_PATH ?? url("20261215120000_sho235_shop_order_end_emails.sql"), "utf8");

function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}
/** The LAST `DROP TRIGGER IF EXISTS <name>` .. `;` block of a migration, verbatim. */
function cutTrigger(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`DROP TRIGGER IF EXISTS ${name} ON public.notifications;`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const create = s.indexOf(`CREATE TRIGGER ${name}`, at);
  const end = s.indexOf(";", s.indexOf("EXECUTE FUNCTION", create)) + 1;
  return s.slice(at, end);
}

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER] = [1, 11].map(id);

const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text NOT NULL,
  title text, message text, link text, job_id uuid);
${cutFn("20261206124327_declutter_payout_sent_notice_kind.sql", "declutter_notice_type")}
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_user IS NULL THEN RETURN; END IF;
  INSERT INTO public.notifications (user_id, type, title, message, link)
  VALUES (p_user, public.declutter_notice_type(p_type, p_title, p_link), p_title, p_message, p_link);
END $$;
CREATE TABLE public.emails (user_id uuid, title text, message text, type text, link text);
CREATE FUNCTION public.send_notice_email(p_user_id uuid, p_title text, p_message text, p_type text, p_link text, p_job_id uuid)
RETURNS void LANGUAGE sql AS $$ INSERT INTO public.emails VALUES (p_user_id, p_title, p_message, p_type, p_link) $$;
${cutFn("20261108160000_continue_day_resumes_checks_in_and_new_photos.sql", "email_continue_day_notice")}
${cutFn("20261108201655_shops_order_emails.sql", "email_shop_order_notice")}
${cutTrigger("20261206171832_shops_download_receipt_email.sql", "trg_email_shop_order_notice")}
`;

let pass = 0;
let fail = 0;
const ok = (cond, msg) => {
  if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); }
};

const db = new PGlite();
await db.exec(SCHEMA);
if (process.env.NEW_MIGRATION !== "skip") {
  for (let i = 0; i < 3; i++) await db.exec(MIGRATION);
}
const q = async (sql) => (await db.query(sql)).rows;
const notify = (user, type, title, link, words = "words") =>
  q(`SELECT public.declutter_notify('${user}', '${type}', '${title.replace(/'/g, "''")}', '${words.replace(/'/g, "''")}', '${link}')`);
const mailed = async (title, user) =>
  (await q(`SELECT count(*)::int AS n FROM public.emails WHERE title = '${title.replace(/'/g, "''")}' AND user_id = '${user}'`))[0].n;

// The buyer's endings (words as the migrations write them: no refund words in any).
await notify(BUYER, "info", "Order declined", "/shops/orders", "Bayou Bakes declined your order. Nothing was charged and the hold on your card is released.");
ok((await mailed("Order declined", BUYER)) === 1, "SHO-235: the buyer is emailed 'Order declined' once");
await notify(BUYER, "info", "Order not answered", "/shops/orders", "The shop didn't answer in time. Nothing was charged.");
ok((await mailed("Order not answered", BUYER)) === 1, "SHO-235: the buyer is emailed 'Order not answered' once");
await notify(BUYER, "info", "Order could not go through", "/shops/orders", "That day filled up. Nothing was charged.");
ok((await mailed("Order could not go through", BUYER)) === 1, "SHO-235: the buyer is emailed 'Order could not go through' once");
// The shop's endings.
for (const t of ["Order dropped", "Order withdrawn", "Order cancelled"]) {
  await notify(SELLER, "info", t, "/shops/dashboard", "An order ended. Don't make it.");
  ok((await mailed(t, SELLER)) === 1, `SHO-235: the shop is emailed '${t}' once`);
}
// Each title only on its own side's link.
await notify(SELLER, "info", "Order declined", "/shops/dashboard", "x");
ok((await mailed("Order declined", SELLER)) === 0, "a buyer title on the dashboard link is not emailed");
await notify(BUYER, "info", "Order dropped", "/shops/orders", "x");
ok((await mailed("Order dropped", BUYER)) === 0, "a shop title on the My orders link is not emailed");
await notify(BUYER, "info", "Order declined", "/declutter/orders", "x");
ok((await mailed("Order declined", BUYER)) === 1, "the same title outside Shops is not emailed");
// Unchanged: the existing list still mails once.
await notify(BUYER, "payment", "Order accepted", "/shops/orders");
ok((await mailed("Order accepted", BUYER)) === 1, "the existing buyer notices still email once");
await notify(SELLER, "payment", "You sold a download", "/shops/dashboard");
ok((await mailed("You sold a download", SELLER)) === 0, "the shop's 'You sold a download' stays in the app (unchanged)");

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
