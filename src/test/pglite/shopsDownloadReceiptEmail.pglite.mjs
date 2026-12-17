#!/usr/bin/env node
/**
 * PGlite proof for 20261206171832_shops_download_receipt_email.sql (SHO-475, fix queue 12-03 packet Q1-27): a paid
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
 *
 * SHO-493 (12-16): 20261217024500_shops_order_emails_receipts_by_title.sql restates the trigger after this one: it adds
 * 'Order paid in full' (buyer) and 'New preorder' (shop), and leaves the no-show strike notices out of the refund-words
 * branch. SHO493=skip leaves that file out (RED on the SHO-493 checks).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const MIGRATION = readFileSync(process.env.MIGRATION_PATH ?? url("20261206171832_shops_download_receipt_email.sql"), "utf8");
const SHO493 = readFileSync(url("20261217024500_shops_order_emails_receipts_by_title.sql"), "utf8");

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
${cutTrigger("20261108185110_shops_digital_checkout.sql", "trg_email_shop_download_ready")}
${cutTrigger("20261112073633_shops_audit_highs.sql", "trg_email_shop_order_notice")}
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
  if (process.env.SHO493 !== "skip") for (let i = 0; i < 3; i++) await db.exec(SHO493);
}
const q = async (sql) => (await db.query(sql)).rows;
const notify = (user, type, title, link, words = "words") =>
  q(`SELECT public.declutter_notify('${user}', '${type}', '${title.replace(/'/g, "''")}', '${words}', '${link}')`);
const mailed = async (title, user) =>
  (await q(`SELECT count(*)::int AS n FROM public.emails WHERE title = '${title.replace(/'/g, "''")}' AND user_id = '${user}'`))[0].n;

// shop_order_captured's real call (newest 20261204084657): type 'payment', link /shops/orders.
await notify(BUYER, "payment", "Your download is ready", "/shops/orders",
  "You paid $12.00. Open Shops > Orders and tap Download. It stays there for as long as you have an account.");
const [row] = await q(`SELECT type FROM public.notifications WHERE title = 'Your download is ready'`);
ok(row?.type === "shops_orders", "the notice is stored as shops_orders (the real declutter_notice_type), never 'payment'");
ok((await mailed("Your download is ready", BUYER)) === 1, "SHO-475: the buyer gets exactly one receipt email");
const [mail] = await q(`SELECT type, link FROM public.emails WHERE title = 'Your download is ready'`);
ok(mail?.type === "shops_orders" && mail?.link === "/shops/orders", "it goes out on the Orders email switch with the My orders link");
const trig = await q(`SELECT tgname FROM pg_trigger WHERE tgname = 'trg_email_shop_download_ready'`);
ok(trig.length === 0, "the dead 'payment'-type trigger is gone, so a later type change can never send it twice");

// Nothing else changed: the existing list still mails, and the seller's own sale notice stays in the app.
await notify(BUYER, "payment", "Order accepted", "/shops/orders");
ok((await mailed("Order accepted", BUYER)) === 1, "the other buyer notices still email once");
await notify(SELLER, "payment", "You sold a download", "/shops/dashboard");
ok((await mailed("You sold a download", SELLER)) === 0, "the shop's 'You sold a download' notice is not emailed (unchanged)");
await notify(BUYER, "payment", "Your download is ready", "/jobs/1");
ok((await mailed("Your download is ready", BUYER)) === 1, "the same title on a non-Shops link is not emailed");

// SHO-493: receipts by intent.
await notify(BUYER, "payment", "Order paid in full", "/shops/orders", "Your card was charged the rest of your custom order.");
ok((await mailed("Order paid in full", BUYER)) === 1, "SHO-493: the buyer's 'Order paid in full' card-charge receipt is emailed");
await notify(SELLER, "new_offers", "New preorder", "/shops/dashboard", "A new preorder for \"Pralines\" came in, ready by December 12.");
ok((await mailed("New preorder", SELLER)) === 1, "SHO-493: the shop's 'New preorder' (an accepted sale) is emailed like 'New order'");
for (const t of ["Missed pickup", "Missed delivery", "Missed appointment"]) {
  await notify(BUYER, "warning", t, "/shops/orders", "A missed pickup counts as a late cancel: nothing is refunded and the shop is paid.");
  ok((await mailed(t, BUYER)) === 0, `SHO-493: the buyer's '${t}' strike notice ("nothing is refunded") is not mailed as a receipt`);
}
await notify(BUYER, "payment", "Preorder refunded", "/shops/orders", "Your preorder was refunded to your card.");
ok((await mailed("Preorder refunded", BUYER)) === 1, "SHO-493: a real refund notice is still emailed by its words");

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
