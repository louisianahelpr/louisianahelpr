#!/usr/bin/env node
/**
 * PGlite proof for 20261207183228_gift_cards_sender_list_masks_email (FTU-0663 / FTU-1341, fix queue Q3-25 round 2):
 * the sender of a gift can no longer read the recipient's email unless the sender typed it.
 *
 *   node src/test/pglite/giftCardSenderListMasksEmail.pglite.mjs                     # applied 3x: ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/giftCardSenderListMasksEmail.pglite.mjs  # RED: the donor reads the email
 *   MIGRATION_PATH=<planted copy> node ...                                           # RED on a planted defect
 *
 * World: a cut-down prod-shaped gift_cards with RLS on and the policy as 20261005061536 left it (donor branch
 * included), SELECT granted to authenticated, auth.uid()/auth.email() read from settings, auth.users with emails,
 * Supabase's DEFAULT PRIVILEGES (EXECUTE on new functions to anon, authenticated, service_role) emulated so the REVOKE
 * is proved. 20261207171512 (recipient_label) runs first, verbatim. Reads run AS the authenticated role (SET ROLE), so
 * RLS applies. pglite is not a dependency (CLAUDE.md): ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const LABEL_SQL = readFileSync(`${DIR}20261207171512_gift_cards_recipient_label.sql`, "utf8");
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261207183228_gift_cards_sender_list_masks_email.sql`, "utf8");
const skip = process.env.NEW_MIGRATION === "skip";

const U = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const DONOR = U(1), JANE = U(2), BOB = U(3), OTHER_DONOR = U(4);
const G_PICKED = U(10), G_CLAIMED = U(11), G_OLD_PICKED = U(12), G_OLD_TYPED_STRANGER = U(13), G_NEW_TYPED_MEMBER = U(14), G_OTHER = U(15), G_PICKED_MOVED = U(16);

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
  CREATE SCHEMA auth;
  GRANT USAGE ON SCHEMA auth TO anon, authenticated;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE FUNCTION auth.email() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.email', true), '') $$;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
  INSERT INTO auth.users VALUES ('${DONOR}', 'donor@example.com'), ('${JANE}', 'Jane.Private@gmail.com'), ('${BOB}', 'bob@example.com'),
    ('${OTHER_DONOR}', 'other@example.com');
  CREATE TABLE public.gift_cards (id uuid PRIMARY KEY, donor_id uuid, recipient_id uuid, recipient_email text, amount numeric,
    status text, payment_status text, claim_token text, stripe_session_id text, created_at timestamptz);
  ALTER TABLE public.gift_cards ENABLE ROW LEVEL SECURITY;
  GRANT SELECT ON public.gift_cards TO authenticated;
  CREATE POLICY "Gift cards are party-only" ON public.gift_cards
    AS PERMISSIVE FOR SELECT TO public
    USING (((( SELECT auth.uid() AS uid) = donor_id) OR (( SELECT auth.uid() AS uid) = recipient_id) OR ((recipient_email IS NOT NULL) AND (lower(recipient_email) = lower(( SELECT auth.email() AS email))))));
  -- Rows that exist before this migration: one picked by name before any label existed (Jane's account email), one
  -- typed to an address with no account.
  INSERT INTO public.gift_cards (id, donor_id, recipient_email, amount, status, payment_status, claim_token, created_at) VALUES
    ('${G_OLD_PICKED}', '${DONOR}', 'jane.private@gmail.com', 10, 'sent', 'paid', 'tok-old', '2026-11-01'),
    ('${G_OLD_TYPED_STRANGER}', '${DONOR}', 'aunt.may@example.com', 15, 'sent', 'paid', 'tok-may', '2026-11-02');
`);
await db.exec(LABEL_SQL);
if (!skip) {
  let applied = true;
  for (let i = 0; i < 3; i++) { try { await db.exec(SQL); } catch (e) { applied = false; check(false, `migration applies (run ${i + 1})`, e.message); } }
  check(applied, "migration applies 3x");
}
const hasTyped = (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'gift_cards' AND column_name = 'recipient_email_typed'`)).rows.length === 1;
// Rows written after it: picked by name (label), claimed (recipient_id), typed by the sender (a member's address).
await db.exec(`
  INSERT INTO public.gift_cards (id, donor_id, recipient_email, recipient_label, amount, status, payment_status, claim_token, created_at) VALUES
    ('${G_PICKED}', '${DONOR}', 'jane.private@gmail.com', 'Jane P.', 25, 'sent', 'paid', 'tok-1', '2026-12-07'),
    -- Picked by name, and the member has since changed the account email: the old address is no longer in auth.users.
    ('${G_PICKED_MOVED}', '${DONOR}', 'jane.former@gmail.com', 'Jane P.', 12, 'sent', 'paid', 'tok-2', '2026-12-03');
  INSERT INTO public.gift_cards (id, donor_id, recipient_id, recipient_email, amount, status, payment_status, created_at) VALUES
    ('${G_CLAIMED}', '${DONOR}', '${JANE}', 'jane.private@gmail.com', 20, 'sent', 'paid', '2026-12-06');
  INSERT INTO public.gift_cards (id, donor_id, recipient_email, amount, status, payment_status, created_at) VALUES
    ('${G_NEW_TYPED_MEMBER}', '${DONOR}', 'bob@example.com', 30, 'sent', 'paid', '2026-12-05'),
    ('${G_OTHER}', '${OTHER_DONOR}', 'aunt.may@example.com', 5, 'sent', 'paid', '2026-12-04');
  ${hasTyped ? `UPDATE public.gift_cards SET recipient_email_typed = true WHERE id = '${G_NEW_TYPED_MEMBER}';` : ""}
`);

const as = async (role, uid, email, sql, params = []) => {
  await db.exec(`SELECT set_config('test.uid', '${uid ?? ""}', false), set_config('test.email', '${email ?? ""}', false)`);
  try {
    await db.exec(`SET ROLE ${role}`);
    return { rows: (await db.query(sql, params)).rows, err: null };
  } catch (e) { return { rows: [], err: e.message }; }
  finally { await db.exec(`RESET ROLE; SELECT set_config('test.uid', '', false), set_config('test.email', '', false)`); }
};

// 1. The direct read the old fetchSentGiftCards made: select('*') where donor_id = me.
const direct = await as("authenticated", DONOR, "donor@example.com", `SELECT id, recipient_email FROM public.gift_cards WHERE donor_id = $1`, [DONOR]);
check(!direct.err && direct.rows.length === 0, "the donor's direct gift_cards read returns no rows (no donor SELECT branch)", JSON.stringify(direct));
check(!JSON.stringify(direct.rows).toLowerCase().includes("jane.private"), "the picked member's email never comes back on a direct read", JSON.stringify(direct.rows));

// 2. The sender's list through the RPC.
const rpc = await as("authenticated", DONOR, "donor@example.com", `SELECT public.get_my_sent_gift_cards() AS list`);
const list = rpc.rows[0]?.list ?? [];
const byId = Object.fromEntries(list.map((g) => [g.id, g]));
check(!rpc.err && list.length === 6, "get_my_sent_gift_cards returns the caller's 6 gifts and no one else's", rpc.err ?? JSON.stringify(list.map((g) => g.id)));
check(!(G_OTHER in byId), "another sender's gift is not in the list");
check(JSON.stringify(list.map((g) => g.id)) === JSON.stringify([G_PICKED, G_CLAIMED, G_NEW_TYPED_MEMBER, G_PICKED_MOVED, G_OLD_TYPED_STRANGER, G_OLD_PICKED]), "newest first", JSON.stringify(list.map((g) => g.id)));
check(byId[G_PICKED]?.recipient_email === null && byId[G_PICKED]?.recipient_label === "Jane P.", "picked by name: no email, the label stays", JSON.stringify(byId[G_PICKED]));
check(byId[G_PICKED_MOVED] && byId[G_PICKED_MOVED].recipient_email === null, "picked by name, member since changed their email: still no email (the label, not auth.users, decides)", JSON.stringify(byId[G_PICKED_MOVED]));
check(byId[G_CLAIMED] && byId[G_CLAIMED].recipient_email === null, "claimed (recipient_id set): no email", JSON.stringify(byId[G_CLAIMED]));
check(byId[G_OLD_PICKED] && byId[G_OLD_PICKED].recipient_email === null, "an old gift (no label, not claimed) to a member's account email: masked", JSON.stringify(byId[G_OLD_PICKED]));
check(byId[G_OLD_TYPED_STRANGER]?.recipient_email === "aunt.may@example.com", "an old gift to an address with no account keeps it (only the sender could have typed it)", JSON.stringify(byId[G_OLD_TYPED_STRANGER]));
check(byId[G_NEW_TYPED_MEMBER]?.recipient_email === "bob@example.com", "a new gift the sender typed shows the address even when it has an account (no membership oracle)", JSON.stringify(byId[G_NEW_TYPED_MEMBER]));
check(list.length > 0 && list.every((g) => !("claim_token" in g) && !("recipient_email_typed" in g)), "claim_token and the typed flag are never handed to the sender", JSON.stringify(list[0]));
check(list.length > 0 && !/jane\.(private|former)/.test(JSON.stringify(list).toLowerCase()), "the picked member's email appears nowhere in the sender's response");

const noUid = await as("authenticated", null, null, `SELECT public.get_my_sent_gift_cards() AS list`);
check(!noUid.err && JSON.stringify(noUid.rows[0]?.list) === "[]", "no caller: an empty list", JSON.stringify(noUid));
const anon = await as("anon", null, null, `SELECT public.get_my_sent_gift_cards() AS list`);
check(!!anon.err && /permission denied/i.test(anon.err), "anon has no EXECUTE", JSON.stringify(anon));

// 3. The recipient still reads their gifts (the received list and the spend paths).
const janeById = await as("authenticated", JANE, "jane.private@gmail.com", `SELECT id FROM public.gift_cards ORDER BY id`);
const janeIds = janeById.rows.map((r) => r.id);
check(!janeById.err && [G_PICKED, G_CLAIMED, G_OLD_PICKED].every((id) => janeIds.includes(id)) && janeIds.length === 3,
  "the recipient reads her gifts by id and by her own email, and no one else's", JSON.stringify(janeById));
const may = await as("authenticated", U(9), "Aunt.May@example.com", `SELECT id FROM public.gift_cards ORDER BY id`);
check(!may.err && may.rows.length === 2, "an unclaimed typed gift is read by its recipient's email", JSON.stringify(may));

// 4. Existing rows are not marked typed.
const old = hasTyped ? (await db.query(`SELECT recipient_email_typed AS t FROM public.gift_cards WHERE id = '${G_OLD_TYPED_STRANGER}'`)).rows[0] : null;
check(old?.t === false, "rows from before the migration read recipient_email_typed = false", JSON.stringify(old));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
