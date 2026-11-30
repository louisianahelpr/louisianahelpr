/**
 * Sign-up leads (owner pop-up 2026-10-09, "Save it, follow up once"): the
 * shape of every layer, read from the NEWEST definitions.
 *
 * Behaviour is proven in src/test/pglite/signupLeads.pglite.mjs (migration
 * applied 3x): ALL PASS with it, every check FAILED with NEW_MIGRATION=skip.
 * The edge functions are run in src/test/edge/signup-lead-reminders.test.ts.
 * This file pins what those cannot see together: the grants, the
 * claim-before-send UPDATE, the completion trigger, the schedule, and the
 * client wiring (step 1 captures without awaiting, and says so on screen).
 *
 * @mutate supabase/migrations/20261009223714_signup_leads.sql | REVOKE ALL ON TABLE public.signup_leads FROM PUBLIC, anon, authenticated; | REVOKE ALL ON TABLE public.signup_leads FROM PUBLIC;
 * @mutate supabase/migrations/20261009223714_signup_leads.sql | REVOKE ALL ON FUNCTION public.record_signup_lead(text, text, text) FROM PUBLIC, anon, authenticated; | REVOKE ALL ON FUNCTION public.record_signup_lead(text, text, text) FROM PUBLIC;
 * @mutate supabase/migrations/20261009223714_signup_leads.sql | AND l.reminder_sent_at IS NULL\n        AND l.unsubscribed_at IS NULL\n        AND NOT public | AND l.unsubscribed_at IS NULL\n        AND NOT public
 * @mutate supabase/migrations/20261009223714_signup_leads.sql |       FOR UPDATE SKIP LOCKED\n | \n
 * @mutate supabase/migrations/20261009223714_signup_leads.sql |         AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.email = l.email)\n        AND NOT EXISTS (SELECT 1 FROM public.profiles | \n        AND NOT EXISTS (SELECT 1 FROM public.profiles
 * @mutate supabase/migrations/20261009223714_signup_leads.sql |         AND NOT public.is_fixture_email(l.email)\n | \n
 * @mutate supabase/migrations/20261009223714_signup_leads.sql |   AFTER INSERT ON auth.users | AFTER UPDATE OF phone ON auth.users
 * @mutate supabase/migrations/20261009223714_signup_leads.sql |   DELETE FROM public.signup_leads\n   WHERE created_at < now() - interval '30 days' |   DELETE FROM public.signup_leads\n   WHERE false
 * @mutate supabase/migrations/20261009223714_signup_leads.sql |     AND (completed_at IS NOT NULL OR (reminder_sent_at IS NULL AND unsubscribed_at IS NULL)); |     ;
 * @mutate supabase/migrations/20261009223714_signup_leads.sql |       AND l.created_at > now() - interval '2 hours'\n | \n
 * @mutate src/pages/auth/Signup.tsx | captureLead(email); // ONE | // ONE
 * @mutate src/lib/signupLead.ts |     capturedLeadRef.current = email;\n | \n
 * @mutate src/lib/signupLead.ts |     const replaces = capturedLeadRef.current;\n | \n
 * @mutate src/pages/info/legal/PrivacySection.tsx | <p data-privacy-unfinished-signup=""> | <p data-privacy-gone="">
 * @mutate supabase/functions/email-unsubscribe/index.ts |     .from('signup_leads') |     .from('signup_leads_x')
 * @mutate supabase/migrations/20261012030524_admin_list_signup_leads.sql | REVOKE ALL ON FUNCTION public.admin_list_signup_leads() FROM PUBLIC, anon; | REVOKE ALL ON FUNCTION public.admin_list_signup_leads() FROM PUBLIC;
 * @mutate supabase/migrations/20261030015205_test_data_never_counts.sql |   IF NOT COALESCE(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN | IF false THEN
 * @mutate supabase/migrations/20261012030524_admin_list_signup_leads.sql | GRANT EXECUTE ON FUNCTION public.admin_list_signup_leads() TO authenticated, service_role; | GRANT EXECUTE ON FUNCTION public.admin_list_signup_leads() TO anon, authenticated, service_role;
 * @mutate src/components/admin/AdminAnalytics.tsx |       <SignupLeadsCard />\n | \n
 * @mutate supabase/functions/record-signup-lead/index.ts |   if (isReservedRecipient(email)) { |   if (false) {
 *
 * Q1587 (owner 2026-10-11): the admin card reads the leads through
 * admin_list_signup_leads(), an admin-only read. Its grant shape is pinned
 * below; the card's render is src/components/admin/adminAnalytics/SignupLeadsCard.test.tsx.
 */
import { describe, it, expect } from "vitest";
import { en } from "@/lib/i18n/en";
import { existsSync, readFileSync } from "node:fs";
import { readdirSync, trackedFiles } from "./helpers/trackedFiles";
import { join, resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
const ROOT_DIR_Q1656 = resolve(__dirname, "..", "..");

const ROOT = resolve(__dirname, "../..");
const MIG = join(ROOT, "supabase", "migrations");
const files = readdirSync(MIG)
  .filter((f) => /^\d{14}_.+\.sql$/.test(f))
  .sort()
  .map((f) => ({ f, sql: blankSqlComments(readFileSync(join(MIG, f), "utf8")) }));
const all = files.map(({ sql }) => sql).join("\n");

/** Newest CREATE [OR REPLACE] FUNCTION public.<name> body, any dollar tag. */
function newestBody(name: string): string {
  const head = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  const hits = files.filter(({ sql }) => new RegExp(head.source, "i").test(sql));
  expect(hits.length, `no migration defines public.${name}`).toBeGreaterThan(0);
  const { sql } = hits[hits.length - 1];
  const at = [...sql.matchAll(head)].pop()!.index!;
  const tag = /AS\s+(\$\w*\$)/i.exec(sql.slice(at))![1];
  const open = sql.indexOf(tag, at);
  return sql.slice(at, sql.indexOf(tag, open + tag.length) + tag.length);
}

const FUNCTIONS = [
  "record_signup_lead(text, text, text)",
  "sweep_signup_leads()",
  "claim_signup_lead_reminders(integer)",
  "mark_signup_lead_completed()",
];

describe("signup leads: database layer", () => {
  it("reads a real migration corpus", () => {
    expect(files.length).toBeGreaterThan(500);
    expect(all).toMatch(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+public\.signup_leads/i);
  });

  it("the table is service_role only: RLS on, no policy, every client role revoked", () => {
    expect(all).toMatch(/ALTER\s+TABLE\s+public\.signup_leads\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
    expect(all).toMatch(/REVOKE\s+ALL\s+ON\s+TABLE\s+public\.signup_leads\s+FROM\s+PUBLIC,\s*anon,\s*authenticated\s*;/i);
    expect(all).not.toMatch(/CREATE\s+POLICY\s+[^;]*\s+ON\s+public\.signup_leads\b/i);
    expect(all).not.toMatch(/GRANT\s+[^;]*ON\s+(?:TABLE\s+)?public\.signup_leads\s+TO\s+[^;]*\b(?:anon|authenticated|PUBLIC)\b/i);
    // No password column, ever.
    const table = /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+public\.signup_leads\s*\(([\s\S]*?)\n\);/i.exec(all)![1];
    expect(table).not.toMatch(/password/i);
  });

  it("every lead function is closed to PUBLIC, anon and authenticated, and granted to nobody else", () => {
    for (const sig of FUNCTIONS) {
      const esc = sig.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      expect(all, sig).toMatch(new RegExp(`REVOKE\\s+ALL\\s+ON\\s+FUNCTION\\s+public\\.${esc}\\s+FROM\\s+PUBLIC,\\s*anon,\\s*authenticated\\s*;`, "i"));
      expect(all, sig).not.toMatch(new RegExp(`GRANT\\s+[^;]*ON\\s+FUNCTION\\s+public\\.${esc}\\s+TO\\s+[^;]*\\b(?:anon|authenticated|PUBLIC)\\b`, "i"));
      expect(newestBody(sig.split("(")[0]), sig).toMatch(/SECURITY\s+DEFINER[\s\S]*SET\s+search_path\s*=\s*''/i);
    }
  });

  it("record_signup_lead validates, is idempotent, and completes an address that already has an account", () => {
    const b = newestBody("record_signup_lead");
    expect(b).toMatch(/RAISE\s+EXCEPTION\s+'invalid_email'/i);
    expect(b).toMatch(/length\(v_email\)\s*>\s*254/i);
    expect(b).toMatch(/ON\s+CONFLICT\s*\(email\)\s+DO\s+NOTHING/i);
    expect(b).toMatch(/EXISTS\s*\(SELECT\s+1\s+FROM\s+auth\.users/i);
    // A corrected typo is dropped only while fresh and untouched.
    expect(b).toMatch(/DELETE\s+FROM\s+public\.signup_leads\s+l\s+WHERE\s+l\.email\s*=\s*v_replaces\s+AND\s+l\.created_at\s*>\s*now\(\)\s*-\s*interval\s+'2 hours'\s+AND\s+l\.reminder_sent_at\s+IS\s+NULL\s+AND\s+l\.completed_at\s+IS\s+NULL\s+AND\s+l\.unsubscribed_at\s+IS\s+NULL/i);
  });

  it("the claim stamps reminder_sent_at in the SAME UPDATE that returns the leads, skipping locked rows", () => {
    const b = newestBody("claim_signup_lead_reminders");
    expect(b).toMatch(/RETURN\s+QUERY\s+UPDATE\s+public\.signup_leads\s+t\s+SET\s+reminder_sent_at\s*=\s*now\(\)/i);
    expect(b).toMatch(/FOR\s+UPDATE\s+SKIP\s+LOCKED/i);
    expect(b).toMatch(/RETURNING\s+t\.id,\s*t\.email/i);
    for (const cond of [
      /l\.created_at\s*<=\s*now\(\)\s*-\s*interval\s+'24 hours'/i,
      /l\.completed_at\s+IS\s+NULL/i,
      /l\.reminder_sent_at\s+IS\s+NULL/i,
      /l\.unsubscribed_at\s+IS\s+NULL/i,
      /NOT\s+public\.is_fixture_email\(l\.email\)/i,
      /NOT\s+EXISTS\s*\(SELECT\s+1\s+FROM\s+auth\.users\s+u\s+WHERE\s+u\.email\s*=\s*l\.email\)/i,
      /NOT\s+EXISTS\s*\(SELECT\s+1\s+FROM\s+public\.profiles/i,
      /NOT\s+EXISTS\s*\(SELECT\s+1\s+FROM\s+public\.suppressed_emails/i,
      /least\(coalesce\(p_limit,\s*50\),\s*200\)/i,
    ]) {
      expect(b).toMatch(cond);
    }
  });

  it("an auth user insert completes the lead and can never block account creation", () => {
    expect(all).toMatch(/CREATE\s+TRIGGER\s+zz_mark_signup_lead_completed\s+AFTER\s+INSERT\s+ON\s+auth\.users\s+FOR\s+EACH\s+ROW\s+EXECUTE\s+FUNCTION\s+public\.mark_signup_lead_completed\(\)/i);
    const b = newestBody("mark_signup_lead_completed");
    expect(b).toMatch(/SET\s+completed_at\s*=\s*now\(\)/i);
    expect(b).toMatch(/EXCEPTION\s+WHEN\s+OTHERS\s+THEN\s+RAISE\s+WARNING/i);
  });

  it("the sweep backstops completion and deletes untouched leads older than 30 days, keeping the never-twice record", () => {
    const b = newestBody("sweep_signup_leads");
    expect(b).toMatch(/EXISTS\s*\(SELECT\s+1\s+FROM\s+auth\.users/i);
    expect(b).toMatch(
      /DELETE\s+FROM\s+public\.signup_leads\s+WHERE\s+created_at\s*<\s*now\(\)\s*-\s*interval\s+'30 days'\s+AND\s+\(completed_at\s+IS\s+NOT\s+NULL\s+OR\s+\(reminder_sent_at\s+IS\s+NULL\s+AND\s+unsubscribed_at\s+IS\s+NULL\)\)/i,
    );
  });

  it("the cron job calls the edge function that exists, with a liveness expectation", () => {
    expect(all).toMatch(/cron\.schedule\('signup-lead-reminders',\s*'23 14-23 \* \* \*'/i);
    expect(all).toMatch(/\/functions\/v1\/signup-lead-reminders/);
    expect(all).toMatch(/cron_work_expectations[\s\S]*'signup-lead-reminders'/i);
    expect(existsSync(join(ROOT, "supabase/functions/signup-lead-reminders/index.ts"))).toBe(true);
    expect(existsSync(join(ROOT, "supabase/functions/record-signup-lead/index.ts"))).toBe(true);
  });
});

describe("signup leads: client and unsubscribe layers", () => {
  const signup = blankComments(readFileSync(join(ROOT, "src/pages/auth/Signup.tsx"), "utf8"));
  const step1 = blankComments(readFileSync(join(ROOT, "src/pages/auth/signup/SignupStep1.tsx"), "utf8"));
  const lib = blankComments(readFileSync(join(ROOT, "src/lib/signupLead.ts"), "utf8"));
  const unsub = blankComments(readFileSync(join(ROOT, "supabase/functions/email-unsubscribe/index.ts"), "utf8"));

  it("Create account captures the email after validation, without awaiting it (never blocks sign-up)", () => {
    // One screen (owner 11-23): submit validates, then createAccountAndFinish runs.
    const submit = signup.slice(signup.indexOf("const submit = async () => {"));
    expect(submit.indexOf("await validateAccountStep()")).toBeGreaterThan(-1);
    expect(submit.indexOf("await validateAccountStep()")).toBeLessThan(submit.indexOf("await createAccountAndFinish();"));
    const create = signup.slice(signup.indexOf("const createAccountAndFinish = async () => {"), signup.indexOf("const submit = async () => {"));
    expect(create).not.toMatch(/await\s+captureLead/);
    // signUp takes the ready Turnstile token first (runWithCaptcha asks synchronously); the capture is sent right
    // after, before signUp's answer is awaited, so a sign-up that then fails still leaves its one reminder.
    const run = create.indexOf("const signingUp = captcha.run(");
    const lead = create.indexOf("captureLead(email);", run);
    expect(run).toBeGreaterThan(-1);
    expect(lead).toBeGreaterThan(run);
    expect(lead).toBeLessThan(create.indexOf("await signingUp;"));
    // A breached password stops before signUp: it is captured there too.
    const pwned = create.slice(create.indexOf("if (pwnedCount !== null && pwnedCount > 0) {"));
    expect(pwned.slice(0, pwned.indexOf("return;"))).toMatch(/captureLead\(email\);/);
    expect(signup).toMatch(/const captureLead = useSignupLeadCapture\(captcha\.ref\);/);
    // The hook never awaits, remembers the last address (a typo fix replaces
    // it), and queues each save behind the previous one so a corrected address
    // can never reach the server before the typo it replaces.
    const hook = lib.slice(lib.indexOf("export function useSignupLeadCapture"));
    expect(hook).not.toMatch(/\bawait\b/);
    expect(hook).toMatch(/const replaces = capturedLeadRef\.current;/);
    expect(hook).toMatch(/capturedLeadRef\.current = email;/);
    // Q1589: the Turnstile token is taken at call time, then the save waits
    // its turn in the queue.
    expect(hook).toMatch(/queueRef\.current = queueRef\.current\.then\(\(\) => token\)\.then\(\(t\) => captureSignupLead\(email, source, replaces, t\)\);/);
  });

  // Owner 11-30 took "We may email once if you don't finish." off Create account; the Privacy Policy says it instead.
  it("the Privacy Policy tells the visitor (the one-line notice left Create account, owner 11-30)", () => {
    expect(step1).not.toContain("signup.mayEmailOnce");
    expect("signup.mayEmailOnce" in en).toBe(false);
    const privacy = blankComments(readFileSync(join(ROOT, "src/pages/info/legal/PrivacySection.tsx"), "utf8"));
    const at = privacy.indexOf("data-privacy-unfinished-signup");
    expect(at).toBeGreaterThan(0);
    const para = privacy.slice(at, privacy.indexOf("</p>", at));
    expect(para).toContain("Unfinished sign-up:");
    expect(para).toContain("never your password");
    expect(para).toContain("one email");
    expect(para).toContain("unsubscribe");
    expect(para).toContain("deleted after 30 days");
  });

  it("the one-click unsubscribe also stamps the lead, and a failed write is not reported as success", () => {
    expect(unsub).toMatch(/\.from\('signup_leads'\)\s*\.update\(\{\s*unsubscribed_at:/);
    expect(unsub).toMatch(/if \(leadError && leadError\.code !== '42P01' && leadError\.code !== 'PGRST205'\) \{[\s\S]*?if \(!profile\) \{[\s\S]*?500/);
  });
});

describe("signup leads: fixture addresses are not leads (Q1656)", () => {
  // Measured 2026-10-12 02:55Z: all 6 rows in prod's signup_leads were
  // @example.com addresses typed by browser specs against prod.
  it("record-signup-lead stores nothing for an RFC 2606 reserved address, before it calls the RPC", () => {
    const src = blankComments(readFileSync(join(ROOT_DIR_Q1656, "supabase/functions/record-signup-lead/index.ts"), "utf8"));
    expect(src).toMatch(/import \{ isReservedRecipient \} from "\.\.\/_shared\/reservedRecipient\.ts"/);
    const skip = src.search(/if \(isReservedRecipient\(email\)\) \{\s*return new Response\(null, \{ status: 204/);
    const rpc = src.indexOf('rpc("record_signup_lead"');
    expect(skip).toBeGreaterThan(0);
    expect(rpc).toBeGreaterThan(skip);
  });
});

describe("signup leads: the admin card's read (Q1587)", () => {
  const sig = "admin_list_signup_leads\\(\\)";

  it("is an admin-only, read-only SECURITY DEFINER function returning exactly the card's columns", () => {
    const b = newestBody("admin_list_signup_leads");
    expect(b).toMatch(/SECURITY\s+DEFINER[\s\S]*SET\s+search_path\s*=\s*''/i);
    expect(b).toMatch(/\bSTABLE\b/i);
    // The admin check comes first and raises; has_role(NULL, ...) is false, so anon is refused too.
    expect(b).toMatch(
      /BEGIN\s+IF\s+NOT\s+COALESCE\(public\.has_role\(auth\.uid\(\),\s*'admin'::public\.app_role\),\s*false\)\s+THEN\s+RAISE\s+EXCEPTION\s+'admin_only'/i,
    );
    expect(b.search(/RAISE\s+EXCEPTION\s+'admin_only'/i)).toBeLessThan(b.search(/RETURN\s+QUERY/i));
    expect(b).not.toMatch(/\b(?:INSERT\s+INTO|UPDATE\s+public\.|DELETE\s+FROM)\b/i);
    const ret = /RETURNS\s+TABLE\s*\(([\s\S]*?)\)\s*LANGUAGE/i.exec(b)![1];
    expect(ret.split(",").map((c) => c.trim().split(/\s+/)[0]).sort()).toEqual(
      ["completed_at", "created_at", "email", "reminder_sent_at", "total_count"],
    );
    expect(b).toMatch(/FROM\s+public\.signup_leads\s+l/i);
  });

  it("EXECUTE: revoked from PUBLIC and anon, granted to authenticated (the role check is inside) and nobody else", () => {
    expect(all).toMatch(new RegExp(`REVOKE\\s+ALL\\s+ON\\s+FUNCTION\\s+public\\.${sig}\\s+FROM\\s+PUBLIC,\\s*anon\\s*;`, "i"));
    const grants = [...all.matchAll(new RegExp(`GRANT\\s+EXECUTE\\s+ON\\s+FUNCTION\\s+public\\.${sig}\\s+TO\\s+([^;]+);`, "gi"))].map((m) => m[1]);
    expect(grants.length).toBeGreaterThan(0);
    for (const g of grants) expect(g).not.toMatch(/\b(?:anon|PUBLIC)\b/i);
    expect(grants.join(",")).toMatch(/\bauthenticated\b/);
  });

  it("the card is mounted under Funnels & Retention, and only the admin surface calls the RPC", () => {
    const page = blankComments(readFileSync(join(ROOT, "src/components/admin/AdminAnalytics.tsx"), "utf8"));
    const label = page.indexOf("Funnels &amp; Retention");
    expect(label).toBeGreaterThan(-1);
    const at = page.indexOf("<SignupLeadsCard />");
    expect(at).toBeGreaterThan(label);
    expect(at).toBeLessThan(page.indexOf("<CohortRetentionCard", label));
    const callers = trackedFiles("src")
      .filter((p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p) && !p.startsWith("src/test/") && p !== "src/integrations/supabase/types.ts")
      .filter((p) => /["'`]admin_list_signup_leads["'`]/.test(blankComments(readFileSync(join(ROOT, p), "utf8"))));
    expect(callers).toEqual(["src/components/admin/adminAnalytics/SignupLeadsCard.tsx"]);
  });
});
