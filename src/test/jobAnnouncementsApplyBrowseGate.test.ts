/**
 * Q392 — THE CLASS: a notification that announces a job to someone who is not
 * a party to it (type 'job_match') reaches only a user the job is visible to
 * on the browse feed, at the moment they could see it there.
 *
 * The browse feed is open_jobs_browse. For a stranger its WHERE is: open, a
 * living poster (customer_id IS NOT NULL), funded, no live direct offer, the
 * early-access clock (created_at <= early_access_cutoff()), not a hidden
 * fixture, and not above the viewer's credential tier. instant-job-match sent
 * "Match for you" with title and budget at funding, ignoring the clock and the
 * credential gate, and could be re-triggered to the same users; the daily
 * parish digest counted unfunded, ownerless, offered and not-yet-visible jobs.
 * (The parish fan-out's clock was fixed by 20260926041132, Q225/V-008: it only
 * queues. 20260926195608 (MQ29, "A + never twice") gives it the same gate
 * call, a block check both ways, and the permanent per-(user, job) ledger:
 * each parish send writes a source='parish' row into job_match_queue and is
 * refused when a row from either source already exists.)
 *
 * This file derives every producer from the source tree and asserts each one
 * applies every piece of the gate and the clock:
 *   - SQL: every live function body that INSERTs a 'job_match' notification.
 *     A piece is met by calling public.job_announceable_to() (the gate, once;
 *     asserted below to hold every piece of the view's WHERE) or by spelling it
 *     out. The clock is early_access_visible_at() compared with now().
 *   - Edge functions: every file that names the type or the queue RPC is
 *     classified, exactly (two-way). A producer must reach the database's gate.
 *   - The view itself: its WHERE has exactly the eight conjuncts mirrored here,
 *     so a gate added to the feed later fails this file until every
 *     announcement applies it too.
 *
 * Behaviour is proven in PGlite: src/test/pglite/jobMatchesWaitForEarlyAccess.pglite.mjs
 * (RED on the previous definitions with NEW_MIGRATION=skip).
 *
 * @mutate supabase/migrations/20261115064940_teaser_profile_instant_match_hide_blocked.sql |     CONTINUE WHEN v_uid IS NULL OR NOT public.job_announceable_to(v_job, v_uid); |     CONTINUE WHEN v_uid IS NULL;
 * @mutate supabase/migrations/20261012042612_job_match_emails_followups.sql |   IF v_reason IS NULL AND public.early_access_visible_at(r.user_id, v_job.created_at) > now() THEN | IF false THEN
 * @mutate supabase/migrations/20261204004751_job_alerts_take_home_and_map_description.sql |         AND public.early_access_visible_at(p.user_id, nj.created_at) <= now()\n |
 * @mutate supabase/migrations/20261104084501_apply_and_notices_read_date_window.sql |     AND p_job.customer_id IS NOT NULL\n |
 * @mutate supabase/migrations/20261104084501_apply_and_notices_read_date_window.sql | COALESCE(p_job.payment_status, '') = ANY (ARRAY['escrow'::text, 'payout_pending'::text, 'released'::text, 'held'::text]) | COALESCE(p_job.payment_status, '') = ANY (ARRAY['escrow'::text, 'payout_pending'::text, 'released'::text])
 * @mutate supabase/migrations/20261104084501_apply_and_notices_read_date_window.sql |     AND p_job.parent_job_id IS NULL\n |
 * @mutate supabase/migrations/20261104084501_apply_and_notices_read_date_window.sql |         OR COALESCE(public.get_user_credential_tier(p_user_id), 0) >= p_job.credential_tier)\n    -- Q1401 | OR true)\n    -- Q1401
 * @mutate supabase/migrations/20261012042612_job_match_emails_followups.sql |         OR (b.blocker_id = r.user_id AND b.blocked_id = v_job.customer_id) | OR false
 * @mutate supabase/migrations/20261228140800_alerts_say_the_town_never_the_street.sql |   IF public.early_access_visible_at(p_user_id, v_job.created_at) > now() THEN | IF false THEN
 * @mutate supabase/migrations/20261228140800_alerts_say_the_town_never_the_street.sql |   IF NOT public.job_announceable_to(v_job, p_user_id) THEN |   IF false THEN
 * @mutate supabase/migrations/20261228140800_alerts_say_the_town_never_the_street.sql |         OR (b.blocker_id = p_user_id AND b.blocked_id = v_job.customer_id) | OR false
 * @mutate supabase/migrations/20261228140800_alerts_say_the_town_never_the_street.sql |      WHERE l.user_id = p_user_id AND l.job_id = p_job_id | WHERE false
 * @mutate supabase/migrations/20261228140800_alerts_say_the_town_never_the_street.sql |     (p_user_id, v_job.id, 'parish', | (p_user_id, v_job.id, 'instant',
 * @mutate supabase/migrations/20261027185146_card_hold_at_post.sql |       AND public.job_announceable_to(NEW, c.user_id)\n |
 * @mutate supabase/migrations/20261027185146_card_hold_at_post.sql |             OR (b.blocker_id = c.user_id AND b.blocked_id = NEW.customer_id) | OR false
 * @mutate supabase/migrations/20261027185146_card_hold_at_post.sql |          WHERE l.user_id = c.user_id AND l.job_id = NEW.id | WHERE false
 * @mutate supabase/functions/instant-job-match/index.ts | supabase.rpc("enqueue_instant_job_match", { | supabase.rpc("enqueue_instant_job_match_v0", {
 * @mutate supabase/migrations/20261018035944_retire_job_match_digest.sql | DROP FUNCTION IF EXISTS public.job_match_digest_rows(uuid[]); | SELECT 1;
 * @mutate supabase/migrations/20261228140800_alerts_say_the_town_never_the_street.sql |   IF NOT FOUND OR NOT public.quote_request_announceable_to(v_req, p_user_id) THEN |   IF NOT FOUND THEN
 * @mutate supabase/migrations/20261228140800_alerts_say_the_town_never_the_street.sql |   IF v_recent >= 10 THEN\n    INSERT |   IF v_recent >= 1000 THEN\n    INSERT
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const ROOT = resolve(__dirname, "../..");
const MIG = join(ROOT, "supabase/migrations");
const FN = join(ROOT, "supabase/functions");
const ws = (s: string) => s.replace(/\s+/g, " ");

const migrations = readdirSync(MIG)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => ({ file: f, sql: blankSqlComments(readFileSync(join(MIG, f), "utf8")) }));

/** name -> newest body over every migration, any dollar-quote tag. A later DROP with no redefinition removes it. */
function newestBodies(): Map<string, { file: string; body: string }> {
  const out = new Map<string, { file: string; body: string }>();
  const def = /CREATE (?:OR REPLACE )?FUNCTION public\.([a-z0-9_]+)\s*\([\s\S]*?\bAS\s+\$([A-Za-z_]*)\$([\s\S]*?)\$\2\$/gi;
  const drop = /DROP FUNCTION (?:IF EXISTS )?public\.([a-z0-9_]+)\s*(?:\(|;|\s)/gi;
  for (const { file, sql } of migrations) {
    const defined = new Set<string>();
    for (const m of sql.matchAll(def)) {
      out.set(m[1].toLowerCase(), { file, body: m[3] });
      defined.add(m[1].toLowerCase());
    }
    for (const m of sql.matchAll(drop)) if (!defined.has(m[1].toLowerCase())) out.delete(m[1].toLowerCase());
  }
  return out;
}
const bodies = newestBodies();
const body = (name: string) => {
  const b = bodies.get(name);
  expect(b, `no migration defines public.${name}`).toBeTruthy();
  return ws(b!.body);
};

/** A notifications INSERT whose row is type 'job_match' (VALUES or SELECT form). */
const writesJobMatch = (b: string) =>
  /INSERT\s+INTO\s+public\.notifications\s*\([^)]*\)\s*(?:VALUES|SELECT)[\s\S]{0,600}?'job_match'/i.test(b);

// ── The gate's pieces, each as it is spelled when a producer writes it out ──
const PIECES: Record<string, RegExp> = {
  open: /status\s*<>\s*'open'|status\s*=\s*'open'/,
  ownerless: /customer_id IS (?:NOT )?NULL/,
  // A series visit is re-offered only inside its series (Q407, 20260927015010).
  series: /parent_job_id IS (?:NOT )?NULL/,
  // Q2399 (20261027185146): LISTED = funded or the card is held; browse lists a held job, so every announcement does.
  funded: /payment_status[^;]{0,80}ARRAY\['escrow'::text, 'payout_pending'::text, 'released'::text, 'held'::text\]/,
  offer: /offered_to_helper_id IS (?:NOT )?NULL[^;]{0,160}'declined', 'expired'/,
  fixture: /is_seed[^;]{0,60}seed_jobs_hidden_publicly\(\)/,
  credential: /credential_tier[^;]{0,200}get_user_credential_tier\(/,
  // Q1411 (owner 2026-10-05): not while the poster is under an open ban
  // settlement review.
  review: /ban_settlement_queue q WHERE q\.user_id = [a-z_.]*customer_id AND q\.review_state = 'open'/,
};
const GATE_CALL = /public\.job_announceable_to\(/;
/** The clock: early_access_visible_at() compared with now(), either way round. */
const CLOCK = /early_access_visible_at\([^;]*?(?:>|<=)\s*now\(\)|v_visible_at\s*>\s*now\(\)/;

/**
 * JOBS-17 (20261226064903): a quote request is not a jobs row, so its 'job_match' notice asks its own gate, the rule
 * list_open_quote_requests shows it by (no early-access clock there). Checked below, piece by piece.
 */
const QUOTE_REQUEST_PRODUCERS = ["deliver_quote_request_alert"];

/**
 * Every live SQL producer of a 'job_match' notification, and why it is gated.
 * Derived from the migrations; this list is compared against that, both ways.
 */
const SQL_PRODUCERS: Record<string, string> = {
  deliver_job_match: "job_match_queue's one send path (instant-job-match's matches)",
  deliver_parish_match_alert: "parish fan-out (Q225, V-008; Q392): notify_helpers_on_job_post only queues; this calls the gate and claims the ledger",
  deliver_saved_search_alert: "saved-search alerts (Q225, V-008): spells the gate out",
  sweep_daily_job_digest: "daily parish digest: counts only jobs the recipient can already see",
};

/**
 * Every edge-function file that names the job_match type or the queue RPC.
 * EXACT (two-way): derived from supabase/functions, compared both ways.
 */
const EDGE_MENTIONS: Record<string, "producer" | "not-a-producer"> = {
  "supabase/functions/instant-job-match/index.ts": "producer",
  // daily-match-digest was retired with the digest (Q1657, 20261018035944).
  // Preference / type maps and the mailer for a row that already exists.
  // One table both senders read since audit E2-12 (send-notification-email's
  // TYPE_MAP and the push log's category both come from it).
  "supabase/functions/_shared/notificationTypes.ts": "not-a-producer",
  // ALLOWED_TYPES for an admin's free text; no template emits job_match (asserted).
  "supabase/functions/create-notification/index.ts": "not-a-producer",
  // SMS alerts: names job_match only to REFUSE it. No nearby-job text is ever sent (owner 2026-10-23,
  // 20261023181442; src/test/edge/sms-alerts.test.ts).
  "supabase/functions/send-sms-notification/index.ts": "not-a-producer",
  // FTU-0486 (fix queue 2026-12-03, Q3-16): the nightly cleanup cron names job_match only to DELETE broadcast rows
  // older than 14 days (BROADCAST_TYPES); it never writes a notification.
  "supabase/functions/cleanup-notifications/index.ts": "not-a-producer",
  // Audit 12-16 (jobs train): the push log's category map names job_match only to file a row that already
  // exists under JOB_APPLY; it never writes a notification.
  "supabase/functions/send-push-notification/category.ts": "not-a-producer",
};

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|mts|js|mjs)$/.test(e) && !/\.test\./.test(e)) out.push(p);
  }
  return out;
}
const edgeFiles = walk(FN).map((f) => ({ rel: relative(ROOT, f), code: blankComments(readFileSync(f, "utf8")) }));
const edgeCode = (rel: string) => ws(edgeFiles.find((f) => f.rel === rel)!.code);

/** Top-level AND conjuncts of a WHERE clause (parentheses respected). */
function conjuncts(where: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < where.length; i++) {
    const c = where[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (depth === 0 && /^ AND /i.test(where.slice(i, i + 5))) {
      out.push(where.slice(start, i).trim());
      start = i + 5;
    }
  }
  out.push(where.slice(start).trim());
  return out;
}

describe("Q392: every job announcement applies the browse gate and the early-access clock", () => {
  it("reads the whole history (the scan itself can fail)", () => {
    expect(migrations.length).toBeGreaterThan(500);
    expect(bodies.size).toBeGreaterThan(300);
    expect(edgeFiles.length).toBeGreaterThan(100);
  });

  it("the SQL producers of 'job_match' are exactly the classified set", () => {
    const live = [...bodies].filter(([, b]) => writesJobMatch(b.body)).map(([n]) => n).sort();
    expect(live).toEqual([...Object.keys(SQL_PRODUCERS), ...QUOTE_REQUEST_PRODUCERS].sort());
  });

  it("a quote request's alert asks its own gate, holds the shared hourly cap, and is not client-callable", () => {
    const send = body("deliver_quote_request_alert");
    expect(send).toContain("NOT public.quote_request_announceable_to(v_req, p_user_id)");
    expect(send).toMatch(/n\.type = 'job_match' AND n\.created_at > now\(\) - interval '1 hour'; IF v_recent >= 10 THEN INSERT INTO public\.parish_match_alert_queue/);
    const gate = body("quote_request_announceable_to");
    for (const piece of ["p_request.status = 'open'", "p_request.quotes_close_at > now()", "p_request.poster_id <> p_user_id", "NOT p_request.is_seed",
      "public.feature_enabled_for_user('quotes', p_user_id)", "p_request.credential_tier", "public.ban_settlement_queue", "public.user_blocks", "p.email_verified", "COALESCE(np.job_matches, true) IS TRUE"]) {
      expect(gate, piece).toContain(piece);
    }
    const all = migrations.map((m) => m.sql).join("\n");
    expect(all).toContain("REVOKE ALL ON FUNCTION public.deliver_quote_request_alert(uuid, uuid) FROM PUBLIC, anon, authenticated;");
    expect(body("create_quote_request")).toMatch(/INSERT INTO public\.parish_match_alert_queue \(user_id, quote_request_id, notify_at\)[^;]*public\.quote_request_announceable_to\(r, p\.user_id\)/);
  });

  for (const fn of Object.keys(SQL_PRODUCERS)) {
    it(`${fn} applies every piece of the gate, and the clock`, () => {
      const b = body(fn);
      if (!GATE_CALL.test(b)) {
        const missing = Object.entries(PIECES).filter(([, re]) => !re.test(b)).map(([k]) => k);
        expect(missing, `${fn} neither calls job_announceable_to() nor spells out these pieces`).toEqual([]);
      }
      expect(b, `${fn} announces a job without asking early_access_visible_at() against now()`).toMatch(CLOCK);
    });
  }

  it("job_announceable_to holds every piece, fails closed, and is not client-callable", () => {
    const b = body("job_announceable_to");
    const missing = Object.entries(PIECES).filter(([, re]) => !re.test(b)).map(([k]) => k);
    expect(missing).toEqual([]);
    expect(b).toContain("p_job.customer_id <> p_user_id");
    expect(b).toMatch(/^ ?SELECT COALESCE\(/);
    expect(b).toMatch(/, false\); ?$/);
    const all = migrations.map((m) => m.sql).join("\n");
    expect(all).toContain("REVOKE ALL ON FUNCTION public.job_announceable_to(public.jobs, uuid) FROM PUBLIC, anon, authenticated;");
    expect(all).not.toMatch(/GRANT [^;]*public\.job_announceable_to\b[^;]*\b(?:anon|authenticated)\b/i);
  });

  it("open_jobs_browse's WHERE is exactly the ten conjuncts the gate mirrors", () => {
    const view = migrations.filter((m) => /CREATE (?:OR REPLACE )?VIEW public\.open_jobs_browse\b/.test(m.sql)).pop();
    expect(view, "no migration creates open_jobs_browse").toBeTruthy();
    const def = ws(view!.sql.slice(view!.sql.search(/CREATE (?:OR REPLACE )?VIEW public\.open_jobs_browse\b/)));
    const stmt = def.slice(0, def.indexOf(";"));
    // The view's own WHERE: the one at parenthesis depth 0 (the select list
    // has correlated subqueries with WHEREs of their own).
    let depth = 0;
    let at = -1;
    for (let i = 0; i < stmt.length; i++) {
      if (stmt[i] === "(") depth++;
      else if (stmt[i] === ")") depth--;
      else if (depth === 0 && stmt.startsWith(" WHERE ", i)) at = i;
    }
    expect(at, "no top-level WHERE in open_jobs_browse").toBeGreaterThan(0);
    const where = stmt.slice(at + 7);
    const parts = conjuncts(where);
    const MIRRORED: Array<[string, RegExp]> = [
      // Q1409 (20261006023437): the feed also lists a booked crew's re-listed
      // spot. job_announceable_to keeps 'open' only, on purpose: re-listing is
      // never announced, and a queued match for a crew that has since booked
      // is dropped (an announcement may be stricter than the feed, never looser).
      // (20261006031016 counts the spots inline, the same rule as public.crew_spots_open.)
      ["open", /^\(status = 'open'::job_status OR \(status = 'accepted'::job_status AND is_group_job IS TRUE AND \(CASE WHEN is_group_job IS NOT TRUE OR parent_job_id IS NOT NULL THEN 0 .* ELSE 0 END\) > 0\)\)$/],
      ["series", /^parent_job_id IS NULL$/],
      // Q1401 (20261012185633): a listing closes at its start. job_announceable_to
      // carries it (src/test/listingClosesAtStart.test.ts). Not a PIECE: the
      // saved-search and instant-match queues that spell the pieces out drain
      // every minute, and a job needs at least 2 h notice (lh-authz-rls review).
      ["started", /^\(date_needed IS NULL OR \(CASE WHEN start_time IS NULL THEN .* END\) > now\(\)\)$/],
      ["ownerless", /^customer_id IS NOT NULL$/],
      ["funded", /payment_status = ANY \(ARRAY\['escrow'::text, 'payout_pending'::text, 'released'::text, 'held'::text\]\)/],
      ["offer", /offered_to_helper_id IS NULL OR \(direct_offer_status = ANY \(ARRAY\['declined'::text, 'expired'::text\]\)\)/],
      ["clock", /created_at <= early_access_cutoff\(\)/],
      // Q552: the feed spares a test account (seed_hidden_in_discovery); the announcement keeps the plain switch, stricter, which is allowed.
      ["fixture", /NOT is_seed OR NOT (?:public\.)?(?:seed_jobs_hidden_publicly|seed_hidden_in_discovery)\(\)/],
      ["credential", /COALESCE\(credential_tier, 0\) = 0 OR .*my_credential_tier\(\)/],
      ["review", /^\(NOT \(EXISTS \( SELECT 1 FROM ban_settlement_queue q WHERE q\.user_id = jobs\.customer_id AND q\.review_state = 'open'::text\)\)\)/],
      // JOB-026 (20261217110150): the feed hides a poster on either side of a block. Not a PIECE of
      // job_announceable_to: the gate takes no viewer session, and each announcement checks the block for its own
      // recipient (deliver_saved_search_alert and deliver_parish_match_alert, Q2275; the digest; instant-job-match,
      // 20261115064940).
      ["blocked", /^NOT \(EXISTS \( SELECT 1 FROM user_blocks b WHERE \(b\.blocker_id = auth\.uid\(\) AND b\.blocked_id = jobs\.customer_id\) OR \(b\.blocker_id = jobs\.customer_id AND b\.blocked_id = auth\.uid\(\)\)\)\)$/],
    ];
    const unmatched = parts.filter((p) => !MIRRORED.some(([, re]) => re.test(p)));
    expect(unmatched, "open_jobs_browse gained a gate: add it to job_announceable_to and PIECES").toEqual([]);
    expect(parts).toHaveLength(MIRRORED.length);
  });

  it("every edge file naming job_match or the queue RPC is classified, exactly (two-way)", () => {
    const mention = /["']job_match["']|\bjob_match\s*:|["']enqueue_instant_job_match["']|["']job_match_digest_rows["']/;
    const found = edgeFiles.filter((f) => mention.test(f.code)).map((f) => f.rel).sort();
    expect(found).toEqual(Object.keys(EDGE_MENTIONS).sort());
  });

  it("instant-job-match writes no notification itself: it hands its matches to the database's gate", () => {
    const src = edgeCode("supabase/functions/instant-job-match/index.ts");
    expect(src).not.toMatch(/\.from\("notifications"\)|\.from\("match_digest_queue"\)/);
    expect(src).toContain('supabase.rpc("enqueue_instant_job_match", { p_job_id: job.id, p_matches: matches, });');
    // Deploy lag fails CLOSED: no fallback that inserts the rows itself.
    expect(src).toMatch(/if \(\(enqueueError as \{ code\?: string \}\)\.code === "PGRST202"\) \{ console\.error\("[^"]*"\); return new Response\(/);
    // The ownerless skip happens before any work, and re-triggers are limited per job.
    expect(src).toContain('.not("customer_id", "is", null)');
    expect(src).toMatch(/windowMs: 10 \* 60_000, maxRequests: 1, keyPrefix: `instant-job-match:job:\$\{jobId\}`/);
    const enq = body("enqueue_instant_job_match");
    expect(enq).toContain("CONTINUE WHEN v_uid IS NULL OR NOT public.job_announceable_to(v_job, v_uid);");
    // Q723: only a row an error dropped is re-queued; any other row still wins.
    expect(enq).toContain(
      "ON CONFLICT (user_id, job_id) DO UPDATE SET source = 'instant', notify_at = EXCLUDED.notify_at, title = EXCLUDED.title, message = EXCLUDED.message, link = EXCLUDED.link, send_email = true, status = 'queued', drop_reason = NULL, settled_at = NULL, attempts = 0, retry_after = NULL WHERE public.job_match_queue.status = 'dropped' AND public.job_match_queue.drop_reason LIKE 'error:%' RETURNING id INTO v_id;",
    );
    expect(enq).toContain("IF public.early_access_visible_at(v_uid, v_job.created_at) <= now() THEN");
  });

  it("the queue dedupes per (job, recipient) and keeps settled rows as the ledger", () => {
    const all = ws(migrations.map((m) => m.sql).join("\n"));
    expect(all).toContain("CONSTRAINT job_match_queue_user_job_unique UNIQUE (user_id, job_id)");
    const later = migrations.filter((m) => m.sql.includes("CREATE TABLE IF NOT EXISTS public.job_match_queue")).map((m) => m.file);
    expect(later).toHaveLength(1);
    expect(all).not.toMatch(/DELETE FROM public\.job_match_queue/i);
    expect(all).toContain("REVOKE ALL ON TABLE public.job_match_queue FROM PUBLIC, anon, authenticated;");
    expect(all).not.toMatch(/GRANT [^;]* ON (?:TABLE )?public\.job_match_queue TO [^;]*\b(?:anon|authenticated)\b/i);
    const d = body("deliver_job_match");
    expect(d).toContain("WHERE n.user_id = r.user_id AND n.job_id = r.job_id AND n.type = 'job_match'");
    expect(d).toContain("INSERT INTO public.notifications (user_id, title, message, type, link, job_id) VALUES (r.user_id, r.title, r.message, 'job_match', r.link, r.job_id) RETURNING id INTO v_notified;");
    // A block either way stops the send (the browse feed hides blocked posters too).
    expect(d).toContain(
      "WHERE (b.blocker_id = v_job.customer_id AND b.blocked_id = r.user_id) OR (b.blocker_id = r.user_id AND b.blocked_id = v_job.customer_id)",
    );
    // A row the seed boundary suppressed is not recorded as sent.
    expect(d).toContain("IF v_notified IS NULL THEN UPDATE public.job_match_queue SET status = 'dropped'");
    expect(all).toMatch(/cron\.schedule\('job-match-queue', '\* \* \* \* \*',\s*\$c\$SELECT public\.cron_record_work\('job-match-queue', to_jsonb\(public\.sweep_job_match_queue\(\)\)\);\$c\$\)/);
  });

  it("the parish fan-out only queues: notify_helpers_on_job_post sends nothing inline", () => {
    const b = body("notify_helpers_on_job_post");
    expect(b).toContain("INSERT INTO public.parish_match_alert_queue (user_id, job_id, notify_at)");
    expect(b).not.toMatch(/INSERT\s+INTO\s+public\.notifications/i);
    // Its sender is deliver_parish_match_alert, a classified producer above.
    expect(Object.keys(SQL_PRODUCERS)).toContain("deliver_parish_match_alert");
    // Q392 (MQ29): the fan-out pre-filters on the gate, blocks both ways and the ledger.
    expect(b).toContain("AND public.job_announceable_to(NEW, c.user_id)");
    expect(b).toContain(
      "WHERE (b.blocker_id = NEW.customer_id AND b.blocked_id = c.user_id) OR (b.blocker_id = c.user_id AND b.blocked_id = NEW.customer_id)",
    );
    // Q723: an error-dropped ledger row does not count; it retries.
    expect(b).toContain(
      "AND NOT EXISTS ( SELECT 1 FROM public.job_match_queue l WHERE l.user_id = c.user_id AND l.job_id = NEW.id AND NOT (l.status = 'dropped' AND COALESCE(l.drop_reason, '') LIKE 'error:%') )",
    );
  });

  it("the parish send calls the gate, refuses a block either way, and claims the shared ledger (never twice)", () => {
    const d = body("deliver_parish_match_alert");
    // Any parish since 2026-10-09 (owner): the browse gate alone decides.
    expect(d).toContain("IF NOT public.job_announceable_to(v_job, p_user_id) THEN RETURN false;");
    expect(d).toContain(
      "WHERE (b.blocker_id = v_job.customer_id AND b.blocked_id = p_user_id) OR (b.blocker_id = p_user_id AND b.blocked_id = v_job.customer_id) ) THEN RETURN false;",
    );
    // Any ledger row, from either source and in any status, refuses the send,
    // except one an error dropped (Q723: nothing was delivered, so it retries).
    expect(d).toContain(
      "SELECT 1 FROM public.job_match_queue l WHERE l.user_id = p_user_id AND l.job_id = p_job_id AND NOT (l.status = 'dropped' AND COALESCE(l.drop_reason, '') LIKE 'error:%') ) THEN RETURN false;",
    );
    // The claim comes before the notification, under the (user, job) unique key.
    const claim = d.indexOf("INSERT INTO public.job_match_queue (user_id, job_id, source, notify_at, title, message, link, send_email, status, settled_at) VALUES (p_user_id, v_job.id, 'parish',");
    expect(claim).toBeGreaterThan(0);
    const conflict = d.indexOf(
      "WHERE public.job_match_queue.status = 'dropped' AND public.job_match_queue.drop_reason LIKE 'error:%' RETURNING id INTO v_ledger; IF v_ledger IS NULL THEN RETURN false;",
    );
    expect(conflict).toBeGreaterThan(claim);
    expect(d.indexOf("INSERT INTO public.notifications")).toBeGreaterThan(conflict);
    expect(d).toContain("IF v_notified IS NULL THEN UPDATE public.job_match_queue SET status = 'dropped'");
    const all = migrations.map((m) => m.sql).join("\n");
    expect(all).toContain("REVOKE ALL ON FUNCTION public.deliver_parish_match_alert(uuid, uuid) FROM PUBLIC, anon, authenticated;");
  });

  it("the job-match digest is retired: no edge function, no digest-rows RPC (Q1657)", () => {
    // Q1585 removed the daily list; 20261018035944 retired its plumbing. A
    // second producer of job_match rows must not come back without its gate.
    expect(edgeFiles.some((f) => f.rel.startsWith("supabase/functions/daily-match-digest/"))).toBe(false);
    expect(bodies.has("job_match_digest_rows"), "job_match_digest_rows is still defined by the newest migrations").toBe(false);
  });

  it("create-notification's job_match is admin free text only: no template emits it", () => {
    const templates = blankComments(readFileSync(join(FN, "_shared/notification-templates.ts"), "utf8"));
    expect(templates.length).toBeGreaterThan(1000);
    expect(templates).not.toMatch(/["']job_match["']/);
  });
});
