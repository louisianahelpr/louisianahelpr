/**
 * SEQ-02 and SEQ-06 (security audit 12-27): an email change is confirmed from both addresses or not made at all, the old
 * address always hears about it from the server, and the confirmed address reaches profiles.email, which every other
 * email reads.
 *
 * Supabase names the two tokens the wrong way round: token_hash is the NEW address's, token_hash_new the current one's.
 * PGlite proof of the trigger: src/test/pglite/profileEmailFollowsLogin.pglite.mjs.
 *
 * @mutate supabase/functions/_shared/emailChange.ts | sends: [{ to: next, tokenHash: forNew }, { to: current, tokenHash: forCurrent }] | sends: [{ to: current, tokenHash: forNew }, { to: next, tokenHash: forCurrent }]
 * @mutate supabase/functions/_shared/emailChange.ts |   if (!forCurrent) return { kind: "refuse" }; |   if (!forCurrent) return { kind: "send", sends: [{ to: next, tokenHash: forNew }] };
 * @mutate supabase/functions/_shared/emailChange.ts |   if (!current) return { kind: "send", |   if (current === "never") return { kind: "send",
 * @mutate supabase/functions/_shared/emailChange.ts |   if (!next \|\| !forNew \|\| next.toLowerCase() === current.toLowerCase()) return { kind: "invalid" }; |
 * @mutate supabase/functions/auth-email-hook/index.ts |   if (!isEmailChange(emailType)) return deliverTo( |   if (emailType) return deliverTo(
 * @mutate supabase/functions/auth-email-hook/index.ts |     return emailChangeRefused('Email change refused') |
 * @mutate supabase/functions/auth-email-hook/index.ts | (user && isEmailChange(String(emailData?.email_action_type))) | false
 * @mutate supabase/functions/auth-email-hook/index.ts |       to,\n      from: FROM_DEFAULT, |       to: user.email,\n      from: FROM_DEFAULT,
 * @mutate supabase/migrations/20261228060000_profile_email_follows_login_email.sql |   AFTER UPDATE OF email ON auth.users |   AFTER UPDATE OF email_confirmed_at ON auth.users
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { isEmailChange, planEmailChange } from "../../supabase/functions/_shared/emailChange";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const user = { email: "old@example.com", new_email: "new@example.com" };

describe("which address gets which link", () => {
  const forNew = { to: "new@example.com", tokenHash: "for-new" };
  it("Secure Email Change on: each address gets its own token", () => {
    expect(planEmailChange(user, { token_hash: "for-new", token_hash_new: "for-old" })).toEqual({ kind: "send", sends: [forNew, { to: "old@example.com", tokenHash: "for-old" }] });
  });
  it("off: refused, because one tap from a mistyped address would finish the change", () => {
    for (const data of [{ token_hash: "for-new" }, { token_hash: "for-new", token_hash_new: "" }, { token_hash: "for-new", token_hash_new: " " }]) {
      expect(planEmailChange(user, data)).toEqual({ kind: "refuse" });
    }
  });
  it("a login with no address yet gets its one link, whichever way the setting stands", () => {
    for (const email of [undefined, null, ""]) for (const data of [{ token_hash: "for-new" }, { token_hash: "for-new", token_hash_new: "unused" }]) {
      expect(planEmailChange({ email, new_email: "new@example.com" }, data)).toEqual({ kind: "send", sends: [forNew] });
    }
  });
  it("no new address, or no link for it: nothing is sent to anyone", () => {
    expect(planEmailChange({ email: "old@example.com" }, { token_hash: "x", token_hash_new: "y" }).kind).toBe("invalid");
    expect(planEmailChange({ email: "old@example.com", new_email: "OLD@example.com" }, { token_hash: "x" }).kind).toBe("invalid");
    expect(planEmailChange(user, { token_hash_new: "y" }).kind).toBe("invalid");
  });
  it("knows every email-change type, and no other", () => {
    expect(["email_change", "email_change_new", "email_change_current"].every(isEmailChange)).toBe(true);
    expect(["signup", "recovery", "magiclink", "email_changed_notification"].some(isEmailChange)).toBe(false);
  });
});

describe("the hook uses it", () => {
  const hook = blankComments(readFileSync("supabase/functions/auth-email-hook/index.ts", "utf8"));
  const deliver = hook.slice(hook.indexOf("async function deliver("), hook.indexOf("async function noticeToCurrentAddress("));
  const one = hook.slice(hook.indexOf("async function deliverTo("), hook.indexOf("serve(async (req)"));
  it("every email change is planned first, and a refusal tells the member and the team and never reaches the sends", () => {
    expect(deliver).toContain("if (!isEmailChange(emailType)) return deliverTo(user, emailData, emailType, EmailTemplate, user.email)");
    const refuse = deliver.slice(deliver.indexOf("if (plan.kind === 'refuse') {"), deliver.indexOf("if (plan.kind === 'invalid') {"));
    expect(refuse).toMatch(/await alertAuthEmail\([^)]*Turn on the Secure email change setting[\s\S]*await noticeToCurrentAddress\(user, emailData\)[\s\S]*return emailChangeRefused\(/);
    expect(refuse).not.toContain("token_hash");
    expect(deliver.indexOf("for (const { to, tokenHash } of plan.sends)")).toBeGreaterThan(deliver.indexOf("if (plan.kind === 'invalid') {"));
  });
  it("a login with no address of its own is not turned away before that", () => {
    expect(hook).toContain("if (!(user?.email || (user && isEmailChange(String(emailData?.email_action_type)))) || !emailData?.email_action_type) {");
  });
  it("one email goes to the address it was given", () => {
    expect(one).toMatch(/\bto,\n\s*from: FROM_DEFAULT/);
    expect(one.match(/recipient_email: to,/g)).toHaveLength(2);
    expect(one).not.toMatch(/(?:to|recipient_email|recipient): user\.email/);
  });
  it("a refused payload is logged by field name, never whole (it holds one-time tokens)", () => {
    expect(hook).not.toMatch(/console\.\w+\([^)]*\{\s*payload\s*\}/);
  });
});

describe("the confirmed address reaches profiles.email", () => {
  it("the newest trigger on auth.users watches the email column", () => {
    const dir = "supabase/migrations/";
    const all = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    expect(all.length).toBeGreaterThan(1000);
    const hits = all.map((f) => readFileSync(dir + f, "utf8")).filter((s) => s.includes("sync_profile_email_trigger")).map(blankSqlComments);
    const last = hits[hits.length - 1] ?? "";
    expect(last).toMatch(/CREATE TRIGGER sync_profile_email_trigger\s+AFTER UPDATE OF email ON auth\.users/);
    expect(last).toMatch(/REVOKE ALL ON FUNCTION public\.sync_profile_email\(\) FROM PUBLIC, anon, authenticated;/);
  });
});
