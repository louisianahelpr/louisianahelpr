/**
 * Q182 (F-SEC-04) — open_jobs_browse stays a SECURITY DEFINER view, on purpose,
 * and the reasons it is safe stay true.
 *
 * WHY DEFINER (full argument: migration 20260923205337, which also puts it on
 * the view as a COMMENT). As `security_invoker = true` the view reads jobs with
 * the caller's own rights: anon has no SELECT on jobs, authenticated cannot
 * SELECT offered_to_helper_id, and no jobs RLS policy admits a stranger's open
 * job — so guest AND signed-in browse would fail (measured in PGlite on a
 * ledger-shaped schema: "permission denied for table jobs" for both roles).
 * Opening the table instead would hand out the raw columns this view masks.
 *
 * A definer view bypasses jobs' RLS, so it is only safe while:
 *   1. its projection is PINNED — no new column rides out unreviewed;
 *   2. the private columns stay wrapped: location through mask_job_location,
 *      coordinates through round(…, 2), the offeree through its CASE;
 *   3. its row filter keeps the browse rules (open, has an owner, funded);
 *   4. the reason still holds: no jobs SELECT policy admits arbitrary callers.
 *      If that ever changes, invoker becomes possible — re-evaluate Q182.
 * (SELECT-only grants and CREATE-OR-REPLACE-only redefinition are pinned in
 * src/test/offeredHelperPrivacy.test.ts.)
 *
 * Reads the NEWEST definition in the ledger (the view lives inside an
 * `EXECUTE $view$ … $view$` block, so any dollar tag is accepted); comments are
 * blanked with the shared helper.
 */
// Registered mutations - each turns this guard RED on its own:
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql | CREATE OR REPLACE VIEW public.open_jobs_browse\nWITH (security_invoker = false) | CREATE OR REPLACE VIEW public.open_jobs_browse\nWITH (security_invoker = true)
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql | CREATE OR REPLACE VIEW public.open_jobs_browse\nWITH (security_invoker = false) | CREATE OR REPLACE VIEW public.open_jobs_browse\nWITH (security_invoker = true)
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql |     round(latitude, 2) AS latitude, |     latitude,
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql |     round(latitude, 2) AS latitude, |     latitude,
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql | AND (created_at <= early_access_cutoff() OR | AND (early_access_cutoff() IS NOT NULL OR created_at <= now() OR
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql | AND (created_at <= early_access_cutoff() OR | AND (early_access_cutoff() IS NOT NULL OR created_at <= now() OR
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql |     date_window_end\n   FROM jobs |     date_window_end,\n    is_seed\n   FROM jobs
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql |     date_window_end\n   FROM jobs |     date_window_end,\n    is_seed\n   FROM jobs
// @mutate supabase/migrations/20260312230239_44ebecc0-fa86-48da-af48-936d4c12e1a1.sql | USING (\n  auth.uid() = customer_id\n  OR auth.uid() = helper_id\n); | USING (\n  status = 'open'::job_status\n  OR auth.uid() = customer_id\n  OR auth.uid() = helper_id\n);
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql |     CASE WHEN CURRENT_USER = 'anon'::name THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE customer_id END AS customer_id, |     customer_id,
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql |     CASE WHEN CURRENT_USER = 'anon'::name THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE customer_id END AS customer_id, |     customer_id,
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql |     CASE WHEN CURRENT_USER = 'anon'::name THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE customer_id END AS customer_id, |     CASE WHEN CURRENT_USER = 'anon'::name THEN NULL::uuid ELSE customer_id END AS customer_id,
// @mutate supabase/migrations/20261221211101_guests_read_no_job_photos.sql |     CASE WHEN CURRENT_USER = 'anon'::name THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE customer_id END AS customer_id, |     CASE WHEN CURRENT_USER = 'anon'::name THEN NULL::uuid ELSE customer_id END AS customer_id,
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";

const MIGRATIONS = resolve(__dirname, "..", "..", "supabase", "migrations");

function files(): string[] {
  return readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
}

/** The newest `CREATE [OR REPLACE] VIEW public.open_jobs_browse …` text. */
function newestView(): { file: string; sql: string } {
  let out: { file: string; sql: string } | null = null;
  for (const f of files()) {
    const sql = blankSqlComments(readFileSync(join(MIGRATIONS, f), "utf8"));
    for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?view\s+(?:public\.)?open_jobs_browse\b/gi)) {
      const rest = sql.slice(m.index!);
      // Ends at the dollar tag closing an EXECUTE block, or the statement's `;`.
      const end = rest.search(/\$\w*\$|;/);
      out = { file: f, sql: end === -1 ? rest : rest.slice(0, end) };
    }
  }
  if (!out) throw new Error("open_jobs_browse is defined in no migration");
  return out;
}

/** Top-level comma split (ignores commas inside parens / CASE … END). */
function splitProjection(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let caseDepth = 0;
  let cur = "";
  const tokens = list.split(/(\bcase\b|\bend\b|[(),])/i);
  for (const t of tokens) {
    const lt = t.toLowerCase();
    if (t === "(") depth++;
    else if (t === ")") depth--;
    else if (lt === "case") caseDepth++;
    else if (lt === "end") caseDepth--;
    if (t === "," && depth === 0 && caseDepth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += t;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function projection(viewSql: string): Array<{ name: string; expr: string }> {
  const m = /\bas\s+select\s+([\s\S]*?)\bfrom\s+(?:public\.)?jobs\b/i.exec(viewSql);
  if (!m) throw new Error("could not read the view's SELECT list");
  return splitProjection(m[1]).map((expr) => {
    const alias = /\bas\s+(\w+)\s*$/i.exec(expr);
    const name = alias ? alias[1] : expr.trim().split(/\s+/).pop()!;
    return { name, expr: expr.replace(/\s+/g, " ").trim() };
  });
}

/** The reviewed projection. Changing it is a privacy review, not a refactor. */
const PINNED_COLUMNS = [
  "id", "title", "description", "category", "budget", "date_needed", "location",
  "is_urgent", "urgent_fee", "is_flexible_schedule", "is_recurring", "is_group_job",
  "helpers_needed", "estimated_hours", "start_time", "photos", "special_requirements",
  "status", "created_at", "updated_at", "boosted_at", "boost_expires_at", "expires_at",
  "recurrence_interval", "recurrence_end_date", "parent_job_id", "payment_status",
  "customer_id", "offered_to_helper_id", "direct_offer_status", "direct_offer_expires_at",
  "applicant_count", "pricing_mode", "latitude", "longitude", "parish", "credential_tier",
  "require_photo_proof",
  // 20260927012806 (Q407 4): the series terms a Helpr reads before applying.
  // Published by the poster with the listing; nothing personal.
  "recurrence_days", "recurrence_weeks", "series_split_ok",
  // Q1409 (20261006023437): how many spots on a crew a Helpr can apply for
  // (public.crew_spots_open, a count; the roster itself stays private).
  "crew_spots_open",
  // Q1461 (20261006204113): the poster's "Materials I'll provide" note, shown
  // to everyone viewing the job by owner decision (2026-10-06). The Access &
  // Parking notes are NOT here: they live in job_access_notes, which no
  // browse surface reads (src/test/jobAccessNotesNeverBrowse.test.ts).
  "materials_note",
  // 20261015034054: the flat-fee stamp a new job carries, so the card shows the
  // Helpr's take-home. A cents amount fixed at posting; nothing personal.
  "helper_fee_flat_cents",
  // 20261025235701 (Q2400): the percent half of the same stamp (older jobs keep
  // the 5% promise, new ones carry 10%), so the card's take-home matches checkout.
  // A number fixed at posting; nothing personal.
  "helper_fee_percent",
  // 20261029194021 (A2-B6): the poster's scope video, a public URL in the same
  // public job-photos bucket as `photos`, shown for the same reason. The
  // poster's own picture of the work; no address, no coordinates.
  "scope_video_url",
  // 20261104074500 (Q2408): the last day of an "Any time this week" window, a date the poster chose; nothing
  // personal, shown on the card as "Any day Nov 4-10".
  "date_window_end",
];

/** Live jobs SELECT policies, replayed from the ledger. */
function liveJobsSelectPolicies(): Map<string, string> {
  const live = new Map<string, string>();
  for (const f of files()) {
    const sql = blankSqlComments(readFileSync(join(MIGRATIONS, f), "utf8"));
    const events: Array<{ at: number; apply: () => void }> = [];
    for (const m of sql.matchAll(/drop\s+policy\s+(?:if\s+exists\s+)?"([^"]+)"\s+on\s+(?:public\.)?jobs\b/gi)) {
      events.push({ at: m.index!, apply: () => live.delete(m[1]) });
    }
    for (const m of sql.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(?:public\.)?jobs\b([^;]*);/gi)) {
      events.push({ at: m.index!, apply: () => live.set(m[1], m[2]) });
    }
    events.sort((a, b) => a.at - b.at).forEach((e) => e.apply());
  }
  return new Map([...live].filter(([, body]) => /\bfor\s+(select|all)\b/i.test(body)));
}

describe("open_jobs_browse stays a pinned SECURITY DEFINER view (Q182)", () => {
  const view = newestView();
  const cols = projection(view.sql);

  it("repairs anon browse access without granting SELECT on jobs", () => {
    const repair = files().find((f) => f.endsWith("_restore_open_jobs_browse_anon_access.sql"));
    expect(repair, "the anon browse access repair migration is missing").toBeDefined();
    const sql = blankSqlComments(readFileSync(join(MIGRATIONS, repair!), "utf8"));
    expect(sql).toMatch(/ALTER\s+VIEW\s+public\.open_jobs_browse\s+SET\s*\(\s*security_invoker\s*=\s*false\s*\)/i);
    expect(sql).toMatch(/REVOKE\s+ALL\s+ON\s+public\.open_jobs_browse\s+FROM\s+PUBLIC,\s*anon,\s*authenticated/i);
    expect(sql).toMatch(/GRANT\s+SELECT\s+ON\s+public\.open_jobs_browse\s+TO\s+anon,\s*authenticated/i);
    expect(sql).not.toMatch(/GRANT\s+SELECT\s+ON\s+public\.jobs\s+TO\s+anon/i);
  });

  it("is still security_invoker = false, and the ledger documents why", () => {
    expect(view.sql).toMatch(/security_invoker\s*=\s*(false|off)/i);
    const documented = files().some((f) =>
      /comment\s+on\s+view\s+public\.open_jobs_browse\s+is\s+'SECURITY DEFINER on purpose \(Q182\)/i.test(
        readFileSync(join(MIGRATIONS, f), "utf8"),
      ),
    );
    expect(documented, "the COMMENT ON VIEW explaining Q182 is missing").toBe(true);
  });

  it("projects exactly the reviewed columns — nothing new rides out past jobs' RLS", () => {
    expect(cols.length).toBeGreaterThan(30);
    expect(cols.map((c) => c.name)).toEqual(PINNED_COLUMNS);
  });

  it("keeps the private columns wrapped", () => {
    const expr = (n: string) => cols.find((c) => c.name === n)?.expr ?? "";
    expect(expr("location")).toMatch(/\bmask_job_location\s*\(\s*location\s*\)/i);
    expect(expr("latitude")).toMatch(/^round\s*\(\s*latitude\s*,\s*2\s*\)/i);
    expect(expr("longitude")).toMatch(/^round\s*\(\s*longitude\s*,\s*2\s*\)/i);
    expect(expr("offered_to_helper_id")).toMatch(/^case\b[\s\S]*\belse\s+null(::uuid)?\s+end\b/i);
    // Jobs audit 10-30: a guest reads no poster id. By role, not auth.uid(): service_role
    // and definer functions read this view with no uid and still need the id. All zeros,
    // never NULL: every client's browse cull drops an empty id, and installed apps keep theirs.
    expect(expr("customer_id")).toMatch(/^case when current_user = 'anon'(::name)? then '00000000-0000-0000-0000-000000000000'(::uuid)? else customer_id end/i);
  });

  it("keeps the browse row rules (open, owned, funded, early-access, seed, credential tier)", () => {
    const where = /\bfrom\s+(?:public\.)?jobs\b\s+where\s+([\s\S]*)$/i.exec(view.sql)?.[1] ?? "";
    expect(where).toMatch(/status\s*=\s*'open'/i);
    expect(where).toMatch(/customer_id\s+is\s+not\s+null/i);
    expect(where).toMatch(/payment_status\s*=\s*any/i);
    // The row's own clock against the cutoff, not just a mention of it (Q1158, B41): the signed-in feed dropped its
    // client `.lte("created_at", ...)` pre-filter, so this conjunct is the only early-access gate on browse.
    expect(where).toMatch(/\(?\s*created_at\s*<=\s*(?:public\.)?early_access_cutoff\s*\(\)/i);
    // Q552: the seed conjunct asks seed_hidden_in_discovery() (a test account keeps test jobs).
    expect(where).toMatch(/(?:seed_jobs_hidden_publicly|seed_hidden_in_discovery)\s*\(\)/i);
    expect(where).toMatch(/my_credential_tier\s*\(\)/i);
  });

  it("the reason still holds: no jobs SELECT policy admits an arbitrary caller", () => {
    // Every live SELECT policy must be scoped to the caller (auth.uid()) or to
    // admins. A policy that admits anyone to open jobs would make an invoker
    // view possible — and would itself need the masking review Q182 did.
    const policies = liveJobsSelectPolicies();
    expect(policies.size).toBeGreaterThan(2);
    const broad = [...policies].filter(([, body]) => {
      // A RESTRICTIVE policy admits nobody; it only takes rows away (SEC-05's two-step rule, 20261226052632).
      if (/^\s*as\s+restrictive\b/i.test(body)) return false;
      const using = /using\s*\(([\s\S]*)\)/i.exec(body)?.[1] ?? "";
      if (/has_role\s*\([\s\S]{0,80}?'admin'/i.test(using)) return false;
      // Each OR-branch must mention the caller; a branch without auth.uid()
      // (e.g. `status = 'open'`) admits strangers.
      return using.split(/\bor\b/i).some((branch) => !/auth\.uid\s*\(\s*\)|user_may_see_job_address/i.test(branch));
    });
    expect(broad.map(([n]) => n), "re-evaluate Q182: a jobs SELECT policy now admits arbitrary callers").toEqual([]);
  });
});
