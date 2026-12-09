#!/usr/bin/env node
/**
 * PGlite proof for 20261207171512_gift_cards_recipient_label (FTU-0663, fix queue Q3-25): gift_cards gains a nullable
 * recipient_label ("First L." of a member picked by name), at most 80 characters.
 *
 *   node src/test/pglite/giftCardRecipientLabel.pglite.mjs                     # applied 3x: all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/giftCardRecipientLabel.pglite.mjs  # RED: no such column
 *
 * Real: the migration verbatim (3x) over a prod-shaped gift_cards with existing rows. pglite is not a dependency
 * (CLAUDE.md): ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/20261207171512_gift_cards_recipient_label.sql", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };

const db = new PGlite();
await db.exec(`
CREATE TABLE public.gift_cards (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), donor_id uuid, recipient_id uuid, recipient_email text,
  amount numeric, status text, payment_status text, stripe_session_id text, created_at timestamptz DEFAULT now());
INSERT INTO public.gift_cards (recipient_email, amount, status, payment_status) VALUES ('typed@example.com', 25, 'sent', 'paid');
`);
const q = async (s, p = []) => (await db.query(s, p)).rows;

if (!skip) {
  const sql = readFileSync(MIG, "utf8");
  let applied = true;
  for (let i = 0; i < 3; i++) { try { await db.exec(sql); } catch (e) { applied = false; check(false, `migration applies (run ${i + 1})`, e.message); } }
  check(applied, "migration applies 3x");
}

const col = await q(`SELECT is_nullable, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'gift_cards' AND column_name = 'recipient_label'`);
check(col.length === 1 && col[0].data_type === "text" && col[0].is_nullable === "YES", "gift_cards.recipient_label is a nullable text column", JSON.stringify(col));

let existing = null;
try { existing = (await q(`SELECT recipient_label FROM public.gift_cards WHERE recipient_email = 'typed@example.com'`))[0]; } catch (e) { existing = { error: e.message }; }
check(existing && existing.recipient_label === null, "an existing (typed-email) gift keeps a NULL label, so its list still shows the typed address", JSON.stringify(existing));

let wrote = false;
try { await q(`INSERT INTO public.gift_cards (recipient_email, amount, status, payment_status, recipient_label) VALUES ('m@example.com', 10, 'available', 'pending', 'Jane D.')`); wrote = true; } catch (e) { check(false, "insert with a label", e.message); }
check(wrote, "the pre-registration insert with a First L. label is accepted");

let refused = false;
try { await q(`INSERT INTO public.gift_cards (amount, recipient_label) VALUES (10, $1)`, ["x".repeat(81)]); } catch { refused = true; }
check(refused, "a label over 80 characters is refused by gift_cards_recipient_label_len");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
