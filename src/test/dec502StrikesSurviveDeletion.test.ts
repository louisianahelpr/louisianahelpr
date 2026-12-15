/**
 * DEC-502 (deep audit 12-03, Declutter; owner 2026-12-15 Q18 "A"): strikes kept at deletion only under the Stripe
 * Identity hash protected no one (Declutter has no ID check; 0 of 268 members had one on 2026-12-03). They are now
 * also kept under one-way keys of the verified phone and the cards and payout accounts used, and come back when a new
 * account confirms that phone or uses that card or payout account. The Terms and Privacy say so. Behaviour proof:
 * src/test/pglite/dec502StrikesSurviveDeletion.pglite.mjs.
 *
 * @mutate supabase/migrations/20261215213036_dec502_strikes_survive_deletion_by_phone_card_bank.sql |       IF OLD.phone_confirmed_at IS NOT NULL THEN |       IF true THEN
 * @mutate supabase/migrations/20261215213036_dec502_strikes_survive_deletion_by_phone_card_bank.sql |   AFTER INSERT OR UPDATE OF phone, phone_confirmed_at ON auth.users | AFTER INSERT ON auth.users
 * @mutate supabase/migrations/20261215213036_dec502_strikes_survive_deletion_by_phone_card_bank.sql |   AFTER INSERT ON public.payment_fingerprints\n |   AFTER DELETE ON public.payment_fingerprints\n
 * @mutate src/pages/info/legal/TermsSection.tsx | one-way codes made from your verified phone number, the cards you paid with, your payout account | a one-way code made from your ID check
 * @mutate src/pages/info/legal/PrivacySection.tsx | one-way codes made from your verified phone number, the cards you paid with, your payout account | a one-way code made from your ID check
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { newestFunction } from "./helpers/parityReaders";

const ROOT = process.cwd();
const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");
const MIG = flat(readFileSync(join(ROOT, "supabase/migrations/20261215213036_dec502_strikes_survive_deletion_by_phone_card_bank.sql"), "utf8"));
const read = (p: string) => blankComments(readFileSync(join(ROOT, p), "utf8"));

describe("DEC-502: Declutter strikes survive deletion under the phone, card and payout keys", () => {
  it("deletion keeps active strikes under every key the member had, the phone only when verified", () => {
    const keep = newestFunction("declutter_retain_strikes_on_delete");
    expect(keep.file).toContain("20261215213036");
    const b = flat(keep.body);
    expect(b).toContain("IF OLD.phone_confirmed_at IS NOT NULL THEN v_phone_h := public.ban_fingerprint('phone', public.normalize_phone_for_ban(OLD.phone));");
    expect(b).toContain("FROM public.payment_fingerprints f WHERE f.user_id = OLD.id;");
    expect(b).toContain("WHERE s.user_id = OLD.id AND s.removed_at IS NULL AND s.expires_at > now();");
    expect(b).toContain("EXCEPTION WHEN OTHERS THEN");
  });

  it("a confirmed phone, or a card or payout account used, brings them back; members cannot call the restore", () => {
    expect(MIG).toContain("CREATE TRIGGER declutter_restore_strikes_on_phone AFTER INSERT OR UPDATE OF phone, phone_confirmed_at ON auth.users FOR EACH ROW EXECUTE FUNCTION public.declutter_restore_strikes_on_phone();");
    expect(MIG).toContain("CREATE TRIGGER declutter_restore_strikes_on_payment_key AFTER INSERT ON public.payment_fingerprints FOR EACH ROW EXECUTE FUNCTION public.declutter_restore_strikes_on_payment_key();");
    expect(MIG).toContain("REVOKE ALL ON FUNCTION public.declutter_restore_retained_strikes_by_keys(uuid, text, text, text) FROM PUBLIC, anon, authenticated;");
    const r = flat(newestFunction("declutter_restore_retained_strikes_by_keys").body);
    expect(r).toContain("DELETE FROM public.declutter_retained_strikes r WHERE (p_phone_sha256 IS NOT NULL AND r.phone_sha256 = p_phone_sha256)");
  });

  it("the Terms and the Privacy Policy say which one-way codes are kept and that strikes come back", () => {
    const terms = read("src/pages/info/legal/TermsSection.tsx");
    expect(terms).toContain("one-way codes made from your verified phone number, the cards you paid with, your payout account and your ID check if you did one");
    expect(terms).toContain("If any of those is used on a new account, the strikes come back until they would have ended");
    expect(read("src/pages/info/legal/PrivacySection.tsx")).toContain("one-way codes made from your verified phone number, the cards you paid with, your payout account and your ID check if you did one");
  });
});
