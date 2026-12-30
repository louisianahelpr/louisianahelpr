#!/usr/bin/env node
/**
 * REAL audit data on PROD for the seeded test accounts — the replacement for
 * the mocked seed (owner, 2026-09-12: "no mock mode, ever").
 *
 *   node scripts/audit/prod-seed.mjs --verify     read-only; prints a coverage table, exits 1 on a gap
 *   node scripts/audit/prod-seed.mjs --apply      idempotent; creates/repairs every state below
 *   node scripts/audit/prod-seed.mjs --teardown   removes everything --apply created, restores accounts
 *   node scripts/audit/prod-seed.mjs --avatar     only the Hallie Helper avatar file (upload if missing); --apply runs it too
 *   node scripts/audit/prod-seed.mjs --group-job   only the is_seed group job + its 2-of-3 roster; --apply runs this too
 *
 * Needs `.env` (VITE_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY), the same pattern
 * as scripts/test-signin-link.mjs. Never applies a migration, never touches a
 * credential, never reads or writes a non-seed account.
 *
 * WHAT IS REAL AND WHAT IS NOT CREATED
 * ------------------------------------
 * Money states are NOT inserted. Escrow, released, payout_pending, payouts,
 * tips and refunds exist on prod only because `e2e/prod-lifecycle.spec.ts`
 * drove the real flow on the Stripe TEST key; --verify COUNTS those rows on the
 * seed pair and reports them, --apply never writes a money column. Every job
 * this script creates is `payment_status = 'unpaid'`, which every guest browse
 * surface excludes, so nothing it creates can appear to a real user even while
 * `seed_jobs_hidden_publicly()` is false.
 *
 * Deliberately NOT produced (see HONEST_GAPS below for the reason each):
 * payout_transfers, tips, gift_cards, referral_credits, admin_audit_log,
 * admin_user_notes, login_history, helper_verifications, platform_settings,
 * and any job status past `open` that the real flow reaches only after funding.
 *
 * The admin queues that were never seen POPULATED on prod (Q238) each get
 * one row on an OWNED account: IDV review (denied: idv_status manual_review),
 * ban review (banned: a pending_ban_review violation) and exceptions (pending: an
 * open verification_exceptions row). The fourth, expired subscriptions (heavy),
 * left 2026-11-06: /admin?view=subscriptions was retired with memberships on
 * 2026-11-04, so nothing reads that seed.
 *
 * SAFETY MODEL
 * ------------
 *  - Every account touched is `profiles.is_seed = true`, checked before any
 *    write; the script aborts if one is not.
 *  - Accounts it CREATES use `helpr-seed-*-0912@mailinator.com` (the
 *    `@mailinator.com` domain is what `is_seed` backfill keys on) and are
 *    created through the GoTrue admin API, as
 *    scripts/create-app-review-demo-account.mjs does. No password is set.
 *    Exception: the admin account is `@louisianahelpr.com`, because
 *    trg_no_admin_for_disposable_email refuses the admin role on a public
 *    inbox; the script sets is_seed explicitly, so the domain does not matter.
 *  - Every row id is a deterministic UUID derived from a stable key, so
 *    --apply upserts the same rows and --teardown deletes exactly them.
 *  - Disputes go through `rpc_open_dispute` / `rpc_withdraw_dispute` signed in
 *    AS the poster (session minted by scripts/test-signin-link.mjs), not by
 *    writing the disputes table.
 */
import { needsIdvSeedReset, resetSeedIdv } from "./idvSeedReset.mjs";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { STUCK_SEED_SPLIT_QUERY, isStuckSeedSplit, retireStuckSplitPatch, stuckSplitCasFilter } from "./seedDisputeFixture.mjs";
import { removeJobMediaRest, removeUserStorageRest } from "../lib/jobMediaRest.mjs";
import { latestConsentVersions } from "../lib/acceptCurrentTerms.mjs";
import { seedPasswordFor } from "./seedPasswords.mjs";
import { classifyVerifyRow } from "../lib/moneyStateExpectations.mjs";
import { supabaseBase } from "../lib/apiBase.mjs";
import { SHARED_TEST_ACCOUNTS, ensureTestAccountsEnrolled, findUnenrolled } from "../lib/testAccountEnrolment.mjs";
import { stateFixtureJobIds, fixtureId } from "../e2e/seedStateFixtures.mjs";
import { pickSeedThreadJob } from "./seedThreadJob.mjs";
import { assertFreshCheckout } from "../lib/freshCheckout.mjs";
import { upsertJobsPastOpenJobCap } from "./openJobCapFallback.mjs";
import { seedBansToWrite } from "./seedBansToWrite.mjs";

// Refuse to write prod from a stale checkout (Q?stale-shared-checkout-writes).
assertFreshCheckout(import.meta.url);

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MODE = ["--apply", "--verify", "--teardown", "--avatar", "--group-job"].find((f) => process.argv.includes(f));
if (!MODE) {
  console.error("Usage: node scripts/audit/prod-seed.mjs --apply | --verify | --teardown | --avatar | --group-job");
  process.exit(2);
}

// ── env / REST ───────────────────────────────────────────────────────────────
function readEnv() {
  const p = path.join(REPO, ".env");
  if (!fs.existsSync(p)) {
    console.error(`No .env at ${p}. Copy it from the main checkout.`);
    process.exit(1);
  }
  const env = {};
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return env;
}
const env = readEnv();
const BASE = supabaseBase(env.VITE_SUPABASE_URL)?.replace(/\/$/, "");
const SR = env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!BASE || !SR) {
  console.error("Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env");
  process.exit(1);
}
const SRH = { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" };

async function rest(method, pathQ, body, { prefer, token } = {}) {
  const headers = token ? { apikey: ANON ?? SR, Authorization: `Bearer ${token}`, "Content-Type": "application/json" } : { ...SRH };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${BASE}/rest/v1/${pathQ}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error(`${method} ${pathQ.split("?")[0]} → ${res.status} ${typeof data === "string" ? data : JSON.stringify(data)}`);
  return data;
}
const select = (q) => rest("GET", q);
const inList = (ids) => `in.(${ids.join(",")})`;

/**
 * A seed id cannot claim a NATURAL key another writer already holds.
 *
 * `on_conflict=id` merges only into a row with the same id. A table with a
 * second UNIQUE key (user_roles (user_id, role), saved_jobs (user_id, job_id),
 * ...) refuses a seed row whose natural key is already held by a row someone
 * else wrote at a random id: 409 23505, and the whole --apply stops. On
 * 2026-10-09 the shared accounts were re-created by hand and the admin role
 * was granted at its own id; every --apply after that died on
 * `POST user_roles → 409 Key (user_id, role)=(d3128db4-…, admin) already exists`
 * (prod-audit run 38156083978). So, before the write, each row whose natural
 * key is held by a DIFFERENT id is dropped (that row already gives the state;
 * it is not ours to rewrite: crew_confirm_pending FKs group_job_helpers.id,
 * referrals FKs referral_codes.id), and the rest upsert on id as before, which
 * still repairs the seed's own rows. src/test/seedUpsertsHonourNaturalKeys.test.ts
 * fails on an upsert into such a table that declares neither.
 */
async function dropRowsHeldByAnotherWriter(table, rows, naturalKey) {
  const cols = naturalKey.split(",");
  const kept = [];
  for (const r of rows) {
    if (cols.some((c) => r[c] === undefined || r[c] === null)) throw new Error(`${table}: row ${r.id} has no ${naturalKey} to check`);
    const q = cols.map((c) => `${c}=eq.${encodeURIComponent(String(r[c]))}`).join("&");
    const held = await select(`${table}?${q}&select=id`);
    if (held.length && held[0].id !== r.id) {
      console.log(`${table}: (${naturalKey}) already held by ${held[0].id}; kept it, seed row ${r.id} not written`);
      continue;
    }
    kept.push(r);
  }
  return kept;
}

/** Upsert by primary key, returning the rows. Chunked: PostgREST bodies stay small. */
async function upsert(table, rows, onConflict = "id", { verifyByIdInstead = false, naturalKey = null } = {}) {
  if (naturalKey) rows = await dropRowsHeldByAnotherWriter(table, rows, naturalKey);
  if (!rows.length) return [];
  // PostgREST bulk bodies need identical keys on every row (PGRST102): fill the gaps with null.
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  rows = rows.map((r) => Object.fromEntries(keys.map((k) => [k, r[k] ?? null])));
  const out = [];
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    const post = (rows) => rest("POST", `${table}?on_conflict=${onConflict}`, rows, { prefer: "resolution=merge-duplicates,return=representation" });
    // jobs: an existing seed job is repaired past the 5-open-job cap by PATCH (./openJobCapFallback.mjs).
    out.push(...(table === "jobs" && onConflict === "id" ? await upsertJobsPastOpenJobCap(chunk, {
      post,
      existingIds: async (ids) => (await select(`jobs?id=${inList(ids)}&select=id`)).map((r) => r.id),
      patch: (id, values) => rest("PATCH", `jobs?id=eq.${id}&select=id`, values, { prefer: "return=representation" }),
    }) : await post(chunk)));
  }
  if (out.length !== rows.length) {
    // A BEFORE INSERT trigger may return NULL for a row that already exists
    // (notifications: suppress_exact_duplicate_notification); the row is still
    // there, so prove it by id rather than by the returned count.
    if (!verifyByIdInstead) throw new Error(`${table}: upserted ${out.length} of ${rows.length}`);
    const ids = rows.map((r) => r.id);
    let present = 0;
    for (let i = 0; i < ids.length; i += 100) present += (await select(`${table}?id=${inList(ids.slice(i, i + 100))}&select=id`)).length;
    if (present !== rows.length) throw new Error(`${table}: ${present} of ${rows.length} present after upsert`);
  }
  return out;
}

/**
 * JOBS ARE REPAIRED IN PLACE, NEVER RE-INSERTED.
 *
 * `enforce_open_job_limit` is a BEFORE INSERT trigger, and Postgres fires
 * BEFORE INSERT row triggers for an INSERT ... ON CONFLICT DO UPDATE even when
 * the row already exists. So `upsert("jobs", ...)` was judged as a brand-new
 * open job of the poster on every run: whenever poster-e2e held 5 cap-counted
 * open jobs from anything else, every --apply died with
 * `POST jobs → 400 P0001 "You can have a maximum of 5 open jobs at a time"`
 * although it inserted nothing (prod-audit run 38689259675, 2026-10-15 05:55Z:
 * the 05:00Z auto-expire-jobs run had re-opened three past-dated escrow
 * journey jobs for an hour, beside the browse and funded fixtures).
 *
 * A row that exists is PATCHed with only the columns that differ (one PATCH
 * per distinct change set, so 111 heavy rows whose date moved are one call);
 * only a missing row is INSERTed. Every write is read back by count.
 * src/test/prodSeedJobsRepairInPlace.test.ts holds this.
 */
async function writeSeedJobs(rows) {
  const existing = new Map();
  const ids = rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 100) {
    for (const row of await select(`jobs?id=${inList(ids.slice(i, i + 100))}&select=*`)) existing.set(row.id, row);
  }
  const same = (a, b) => (a ?? null) === (b ?? null) || (typeof a === "number" && Number(b) === a);
  const groups = new Map();
  for (const r of rows) {
    const cur = existing.get(r.id);
    if (!cur) continue;
    const diff = Object.fromEntries(Object.entries(r).filter(([k, v]) => k !== "id" && !same(v, cur[k])));
    if (!Object.keys(diff).length) continue;
    const key = JSON.stringify(diff);
    if (!groups.has(key)) groups.set(key, { diff, ids: [] });
    groups.get(key).ids.push(r.id);
  }
  let patched = 0;
  for (const { diff, ids: gids } of groups.values()) {
    for (let i = 0; i < gids.length; i += 100) {
      const chunk = gids.slice(i, i + 100);
      // `is_seed=eq.true`: a fixed seed id can only ever rewrite a seed row; a
      // non-seed row with that id matches nothing and the count check throws
      // (lh-money-escrow review of this seed, 2026-10-17, note 5).
      const out = await rest("PATCH", `jobs?id=${inList(chunk)}&is_seed=eq.true`, diff, { prefer: "return=representation" });
      if (!Array.isArray(out) || out.length !== chunk.length) throw new Error(`jobs: PATCH ${Object.keys(diff).join(",")} matched ${out?.length ?? 0} of ${chunk.length}`);
      patched += chunk.length;
    }
  }
  const missing = rows.filter((r) => !existing.has(r.id));
  if (missing.length) {
    try {
      await upsert("jobs", missing.map((r) => ({ ...r, is_seed: true })));
    } catch (e) {
      if (!/maximum of 5 open jobs/.test(String(e?.message))) throw e;
      // Name what holds the cap (the trigger's own WHERE), so the leak is found by its rows, not guessed at.
      const owners = [...new Set(missing.map((r) => r.customer_id))];
      const held = await select(`jobs?customer_id=${inList(owners)}&status=eq.open&or=(payment_status.is.null,payment_status.not.in.(unpaid,abandoned,failed))&select=id,customer_id,title,payment_status,updated_at&order=updated_at.desc`);
      throw new Error(`${e.message}\n  cap-counted open jobs of ${owners.join(",")}: ${held.map((h) => `${h.id} "${h.title}" ${h.payment_status} (updated ${h.updated_at})`).join("; ")}`);
    }
  }
  console.log(`jobs: ${rows.length} seed rows — ${existing.size} present (${patched} repaired), ${missing.length} inserted`);
}

/**
 * THE SEEDED LICENCE'S DOCUMENT IS A REAL user-documents OBJECT (Q130).
 *
 * helper_credentials.document_url must name the member's own uploaded object,
 * `<user_id>/credentials/<credential_type>-<13 digits>.<ext>`
 * (trg_helper_credential_document_is_own, migration 20260923113829); a
 * `data:` URL — what this seed wrote until 2026-09-23 — is refused for every
 * writer, service role included. So the 1x1 PNG is uploaded (service role,
 * upsert: this run owns the object) at a FIXED name and the row points at it.
 * --teardown deletes the row and then this object.
 */
const SEED_LICENSE_DOC_NAME = (helperId) => `${helperId}/credentials/trade_license-1757721600000.png`;
async function ensureSeedLicenseDocument(helperId) {
  const name = SEED_LICENSE_DOC_NAME(helperId);
  const up = await fetch(`${BASE}/storage/v1/object/user-documents/${name}`, {
    method: "POST",
    headers: { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "image/png", "x-upsert": "true", "cache-control": "max-age=3600" },
    body: Buffer.from(PIXEL.split(",")[1], "base64"),
    signal: AbortSignal.timeout(30_000),
  });
  if (!up.ok) throw new Error(`upload seed licence document ${name} → ${up.status} ${await up.text()}`);
  return name;
}

/** Deterministic UUID (v5 layout) from a stable key. */
function sid(key) {
  const h = crypto.createHash("sha1").update(`lh-prod-seed-0912:${key}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16)}${h.slice(18, 20)}-${h.slice(20, 32)}`;
}

// ── Accounts ─────────────────────────────────────────────────────────────────
/** Existing shared accounts. Used, never modified beyond seed rows they own. */
const POSTER = { email: "helpr-e2e-poster-0902@mailinator.com", key: "poster-e2e" };
const HELPER = { email: "helpr-e2e-helper-0902@mailinator.com", key: "helper-e2e" };

/** Accounts this script owns end to end. Created on --apply, deleted on --teardown. */
const OWNED = {
  // `pending` / `denied` are historical KEYS only (their ids are fixture anchors
  // below): both approval states were retired in Q193, so both are approved.
  pending: { email: "helpr-seed-pending-0912@mailinator.com", full_name: "Seed Pending Tester", ban_status: "active" },
  // idv_status manual_review: the one row /admin?view=idvreview shows (Q238).
  denied: { email: "helpr-seed-denied-0912@mailinator.com", full_name: "Seed Denied Tester", ban_status: "active", profile: { idv_status: "manual_review" } },
  banned: { email: "helpr-seed-banned-0912@mailinator.com", full_name: "Seed Banned Tester", ban_status: "permanently_banned" },
  restricted: { email: "helpr-seed-restricted-0912@mailinator.com", full_name: "Seed Restricted Tester", ban_status: "temp_banned" },
  // Profile deliberately INCOMPLETE (no name, not legacy) so the Complete Profile
  // form renders for the sweep instead of redirecting to the dashboard. The gate
  // (isProfileComplete, src/components/ProtectedRoute.tsx) is a full name plus a
  // consent record. The patch below writes the consent (terms_accepted_at and a
  // birthday), so the name is the one missing half: with a name this account was
  // complete, and e2e-journeys 51059397757 waited 60 s for the form on another
  // page. No city, ZIP or bio either: any of the three opens "Add more" itself.
  incomplete: { email: "helpr-seed-incomplete-0912@mailinator.com", full_name: "Seed Incomplete Tester", ban_status: "active", profile: { full_name: null, bio: null, avatar_url: null, location: null, is_legacy_user: false } },
  // Admin role (one user_roles row, upserted on --apply, deleted on --teardown)
  // so the admin screens can be swept on prod. Owner-approved 2026-09-12.
  admin: { email: "helpr-seed-admin-0912@louisianahelpr.com", full_name: "Seed Admin Tester", ban_status: "active", role: "admin" },
  // The heavy account. Until 2026-11-06 it also carried an EXPIRED membership for /admin?view=subscriptions (Q238);
  // that view left with memberships on 2026-11-04, so the seed no longer writes subscription_* fields.
  heavy: { email: "helpr-seed-heavy-0912@mailinator.com", full_name: "Marie-Thérèse Boudreaux-Fontenot de la Houssaye 🦞 (Seed Heavy)", ban_status: "active" },
};
/**
 * THE HELPER'S WEEKLY HOURS — the SEEDER owns them, and it owns all SEVEN days.
 *
 * Two writers used to disagree about this table. This seeder upserted SIX rows
 * (Mon-Sat, at deterministic ids), while e2e/journeys/03-account.spec.ts writes
 * the week through `save_weekly_availability` — which DELETEs the whole week and
 * re-inserts it with random ids — and then requires exactly the SEVEN rows it
 * documents. Whichever ran last won: on 2026-09-21 helper-e2e held 13 rows (the
 * journey's 7 plus this seeder's 6 coming back) and J7 failed its own
 * precondition with `Expected: 7 / Received: 13`.
 *
 * Owner ruling (2026-09-21): the seeder owns it and seeds all seven, at the
 * hours the journey's own DEFAULT_WEEK uses — every day 09:00-17:00, which is
 * also the grid e2e/journeys/time-travel.spec.ts reads for its 5 PM boundary.
 * Both writers now produce the SAME seven rows, so neither can leave a leftover.
 *
 * src/test/seedWeeklyAvailabilityAgreement.test.ts fails on the DISAGREEMENT
 * itself — it derives the day count from this array and the expected count from
 * the spec — rather than waiting for a 13th row to appear on prod.
 */
const SEED_AVAILABILITY_DAYS = [0, 1, 2, 3, 4, 5, 6];
const SEED_AVAILABILITY_START = "09:00:00";
const SEED_AVAILABILITY_END = "17:00:00";

const APPLICANT_COUNT = 45;
for (let i = 1; i <= APPLICANT_COUNT; i++) {
  const n = String(i).padStart(2, "0");
  OWNED[`applicant${n}`] = {
    email: `helpr-seed-applicant-${n}-0912@mailinator.com`,
    full_name: ["Nguyễn Thị Minh Khai", "Jean-Baptiste Émile Arceneaux-Thibodeaux III", "李小龍", "محمد عبد الرحمن", "Zoë 🌶️ Landry"][i % 5] + ` (Seed ${n})`,
    ban_status: "active",
  };
}

const LONG = (phrase, n) => {
  const cps = Array.from(phrase + " ");
  let out = "";
  for (let i = 0; Array.from(out).length < n; i++) out += cps[i % cps.length];
  return Array.from(out).slice(0, n).join("");
};
const BIO_1000 = LONG("SEED audit fixture. Born and raised in Acadiana 🦞 — twenty-two years fixing, hauling, painting and cleaning across Lafayette, St. Martin, Iberia and Vermilion parishes. Licensed, insured, bonded, bilingual (English / Cajun French).", 1000);
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

async function findAuthUser(email) {
  for (let page = 1; page < 50; page++) {
    const r = await fetch(`${BASE}/auth/v1/admin/users?page=${page}&per_page=200`, { headers: SRH });
    if (!r.ok) throw new Error(`admin/users → ${r.status}`);
    const { users } = await r.json();
    const hit = users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit;
    if (users.length < 200) return null;
  }
  return null;
}

async function profileByEmail(email) {
  const rows = await select(`profiles?email=eq.${encodeURIComponent(email)}&select=user_id,email,is_seed,ban_status,idv_status`);
  return rows[0] ?? null;
}

async function ensureOwnedAccount(key, spec) {
  let user = await findAuthUser(spec.email);
  // Resolve (and refuse on a missing CI password) BEFORE creating anything.
  const pw = seedPasswordFor(key, process.env, { creating: !user });
  if (user) {
    // Pre-existing account: refuse BEFORE the profile patch below, which would
    // otherwise set is_seed itself and make the later check pass.
    const existing = await profileByEmail(spec.email);
    if (existing && !existing.is_seed) throw new Error(`REFUSED: ${spec.email} exists and is not is_seed`);
  } else {
    // seed-policy: patched — the profile PATCH below sets is_seed: true (no trigger derives is_seed from an email since the seed_flag_not_self_grantable migration, 2026-10-25)
    const r = await fetch(`${BASE}/auth/v1/admin/users`, {
      method: "POST",
      headers: SRH,
      body: JSON.stringify({ email: spec.email, email_confirm: true, user_metadata: { full_name: spec.full_name } }),
    });
    if (!r.ok) throw new Error(`create ${spec.email} → ${r.status} ${await r.text()}`);
    user = await r.json();
  }
  // The profile row is created by the signup trigger; give it a moment.
  let prof = null;
  for (let i = 0; i < 10 && !prof; i++) {
    prof = await profileByEmail(spec.email);
    if (!prof) await new Promise((r) => setTimeout(r, 500));
  }
  if (!prof) throw new Error(`${spec.email}: no profile row after signup`);
  const patch = {
    is_seed: true,
    full_name: spec.full_name,
    bio: key === "heavy" || key.startsWith("applicant") ? BIO_1000 : "SEED audit fixture account.",
    phone: "5045550199",
    date_of_birth: "1990-01-01",
    // Pre-accept the current Terms (src/lib/consent.ts LATEST_TERMS_VERSION) so
    // TermsReconsentDialog does not cover every screen the sweep opens.
    terms_version_accepted: latestConsentVersions().terms,
    terms_accepted_at: new Date().toISOString(),
    location: "Lafayette, LA",
    avatar_url: PIXEL,
    ban_status: spec.ban_status,
    denial_reason: spec.denial_reason ?? null,
    auto_suspended_until: key === "restricted" ? new Date(Date.now() + 30 * 86_400_000).toISOString() : null,
    email_verified: true,
    ...(spec.profile ?? {}),
  };
  // A verified ID is final except through the admin reset (20261022010525);
  // an is_seed fixture that wants another IDV state takes that path first.
  if (needsIdvSeedReset(prof, spec.profile)) {
    await resetSeedIdv(user.id, (fn, args) => rest("POST", `rpc/${fn}`, args));
  }
  await rest("PATCH", `profiles?user_id=eq.${user.id}`, patch, { prefer: "return=minimal" });
  // CI has no service role, so the prod a11y sweep signs these accounts in by
  // password (PLAYWRIGHT_INCOMPLETE_* / PLAYWRIGHT_ADMIN_* secrets). The
  // password is re-applied on every --apply so a teardown/apply cycle cannot
  // silently turn that CI leg into a skip. Local only: SEED_PASSWORD_<KEY>;
  // seedPasswordFor() above refused to create a CI-password account without it.
  if (pw) {
    const r = await fetch(`${BASE}/auth/v1/admin/users/${user.id}`, { method: "PUT", headers: SRH, body: JSON.stringify({ password: pw }) });
    if (!r.ok) throw new Error(`set password for ${spec.email} → ${r.status} ${await r.text()}`);
  }
  return user.id;
}

async function requireSeed(email) {
  const p = await profileByEmail(email);
  if (!p) throw new Error(`${email}: no profile`);
  if (!p.is_seed) throw new Error(`REFUSED: ${email} is not is_seed — this script only writes seed accounts`);
  return p.user_id;
}

/** A user JWT via the existing tooling — used only for the dispute RPCs. */
function sessionFor(key) {
  const out = execFileSync("node", [path.join(REPO, "scripts/test-signin-link.mjs"), key, "--session", "--json"], { encoding: "utf8" });
  return JSON.parse(out).session.access_token;
}

// ── The data ─────────────────────────────────────────────────────────────────
const THREAD = [
  ["p", "SEED thread — Hi! Thanks for taking this. Is Saturday still good?"],
  ["h", "Saturday works. I can be there at 8:30."],
  ["p", "Perfect. Lumber is in the garage."],
  ["h", "How many boards are rotted, roughly?"],
  ["p", "Twelve that I counted along the back. Maybe two more by the gate."],
  ["h", "I will bring a few extra pickets in case the lumber is short."],
  ["p", "The gate latch also sticks — can you look at that?"],
  ["h", "Yes, usually it is the hinge sagging, not the latch. I will shim it."],
  ["p", "👍"],
  ["h", "Old boards hauled away or stacked by the curb?"],
  ["p", "Curb is fine, bulk pickup is Tuesday."],
  ["h", "Sounds good."],
  ["p", "The dog will be inside, but please keep the side gate closed."],
  ["h", "Will do. What is the dog's name, in case he gets out?"],
  ["p", "Boudreaux. Friendly, just loud."],
  ["h", "😂 noted"],
  ["h", "On my way, about 20 minutes out."],
  ["p", "Great, I am home."],
  ["h", "Here. Starting on the back run."],
  ["h", "Found some termite damage on the bottom rail by the corner post. That rail should be replaced too; I have a 2x4 in the truck."],
  ["p", "Please go ahead."],
  ["h", "No extra charge."],
  ["p", "That is really kind, thank you."],
  ["h", "Back run is done. Moving to the gate."],
  ["p", "Looks great from the window!"],
  ["h", "The top hinge screws were stripped. I moved the hinge up an inch into fresh wood."],
  ["p", "Does it close on its own now?"],
  ["h", "Yes. The latch catches every time."],
  ["p", "First time in two years it has not stuck."],
  ["h", "Cleaning up now."],
  ["p", "Can you send a photo of the corner post before you go?"],
  ["h", "Sending now."],
  ["h", "Gate is back on its hinges."],
  ["p", "‼️ that looks brand new"],
];

const HONEST_GAPS = [
  ["escrow / released / payout_pending jobs, payout_transfers, tips", "Only the real Stripe TEST checkout + webhook + release-payout produce these. Counted from existing prod-lifecycle rows by --verify; never inserted."],
  ["refunded / chargeback / failed / cancelling payment states", "Need a real Stripe refund, dispute or failed transfer; faking the column would be read by money-reconciliation. Not created."],
  ["accepted / in_progress / completed / revision_requested jobs created by this script", "The real flow reaches these only after funding. Existing funded seed jobs are counted instead; new ones stay open + unpaid."],
  ["gift_cards, referral_credits", "Spendable balances read by claim/cash-out functions — a fake row is fake money."],
  ["admin_audit_log, admin_user_notes", "Every row names an admin_id; the only admins are real people, so a row would be a fabricated admin action."],
  ["login_history, helper_verifications", "Written by real sign-ins / credential decisions; a fabricated row is false security telemetry."],
  ["platform_settings", "A single global settings row; no seed-scoped honest value."],
];

// ── Hallie Helper's avatar ───────────────────────────────────────────────────
// The helper's avatar object went missing on prod once (the main E2E helper's
// avatar rendered broken). This script REPAIRS a broken avatar; it does not own
// one. The app owns the object — `src/lib/avatarStorage.ts` writes
// `avatar.<ext>` by content type and then deletes every other `avatar.*` — so
// the seed never deletes anything, never overwrites an object (x-upsert:
// false), and writes profiles.avatar_url only to a URL it has just proven
// answers 200. Nothing binary is committed; the fallback PNG is generated below.
function crc32(buf) {
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    let c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** 256x256 RGB PNG: olive ground, lighter centred disc. Same bytes every run. */
function helperAvatarPng(size = 256) {
  const stride = size * 3 + 1;
  const raw = Buffer.alloc(stride * size);
  const r2 = (size * 0.34) ** 2;
  for (let y = 0; y < size; y++) {
    const row = y * stride; // raw[row] = 0: PNG filter "none"
    for (let x = 0; x < size; x++) {
      const inDisc = (x - size / 2) ** 2 + (y - size / 2) ** 2 <= r2;
      const rgb = inDisc ? [0xe9, 0xe4, 0xd0] : [0x5b, 0x63, 0x40];
      raw.set(rgb, row + 1 + x * 3);
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const avatarObjectUrl = (helperId, name) => `${BASE}/storage/v1/object/public/avatars/${helperId}/${name}`;

/**
 * `url` when a HEAD answers 2xx right now, `null` when the object is genuinely
 * NOT THERE (404/410), and a THROW for anything else.
 *
 * The third case is the one that matters. This used to be
 * `.catch(() => null)` + `r?.ok`, which collapsed a 20-second timeout, a DNS
 * blip and a storage 5xx into the same answer as a 404 — and that answer is
 * what decides whether `ensureHelperAvatar` REPOINTS the row. A flaky run
 * would have concluded the app's current photo was missing and moved
 * `avatar_url` onto a stale sibling (or a freshly generated placeholder), the
 * app's next upload would have swept that sibling, and we would be back at the
 * 2026-09-15 state — this script making the same class of mistake it was
 * rewritten to stop making. "I could not check" is never "it is not there".
 */
async function resolvingAvatarUrl(url) {
  if (!url) return null;
  // Only a stored object counts. fetch() answers a `data:` URI itself with 200,
  // so the 1x1 PNG the 2026-10-09 hand re-creation wrote to helper-e2e
  // "resolved" and --apply left it in place (Q1649).
  if (!/^https:\/\//.test(url)) return null;
  let r;
  try {
    r = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    throw new Error(`HEAD ${url} could not be checked (${e?.message ?? e}) — refusing to treat that as missing`);
  }
  if (r.ok) return url;
  if (r.status === 404 || r.status === 410) return null;
  throw new Error(`HEAD ${url} → ${r.status} — refusing to treat that as missing`);
}

/** The helper's `avatar.*` objects, newest first (what the app most recently uploaded leads). */
async function listHelperAvatarObjects(helperId) {
  const r = await fetch(`${BASE}/storage/v1/object/list/avatars`, {
    method: "POST",
    headers: SRH,
    body: JSON.stringify({ prefix: helperId, limit: 100, offset: 0, sortBy: { column: "updated_at", order: "desc" } }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`list avatars/${helperId} → ${r.status} ${await r.text()}`);
  const rows = await r.json();
  return (Array.isArray(rows) ? rows : []).filter((o) => o.id && /^avatar\.[A-Za-z0-9]{1,16}$/.test(o.name)).map((o) => o.name);
}

async function ensureHelperAvatar(helperId) {
  // THE ROW NEVER NAMES AN OBJECT THIS FUNCTION HAS NOT JUST SEEN ANSWER 200.
  //
  // Found 2026-09-15: profiles.avatar_url ended in `avatar.png` while storage
  // held only `avatar.jpg`, so every screen rendering the helper fired
  // `400 GET …/avatar.png` — 22 of press-every-control's failed presses. The
  // writer was journey J7's cleanup restoring a remembered `.png` URL after the
  // app (by design) had deleted that object. This function made the same class
  // of mistake: it wrote a HARD-CODED `…/avatar.png` into the row, so any app
  // upload in between left the row on a deleted object, and --verify then
  // demanded `.png` back. Now:
  //   1. whatever the row names wins, if it resolves;
  //   2. else an avatar object that already exists (the app's own upload) wins;
  //   3. else the generated PNG is uploaded, never over an existing object;
  //   4. the row is written only to the URL proven in 1-3, row count checked;
  //   5. the row is re-read and must resolve — loud if the app replaced the
  //      photo mid-run. Nothing is ever deleted: the app owns the sweep.
  const [current] = await select(`profiles?user_id=eq.${helperId}&select=avatar_url`);
  if (await resolvingAvatarUrl(current?.avatar_url)) {
    console.log(`helper avatar: already resolves, left alone ${current.avatar_url}`);
    return;
  }

  let confirmed = null;
  let action = "";
  for (const name of await listHelperAvatarObjects(helperId)) {
    confirmed = await resolvingAvatarUrl(avatarObjectUrl(helperId, name));
    if (confirmed) {
      action = `row named a missing object (${current?.avatar_url ?? "null"}); repointed at the existing ${name}`;
      break;
    }
  }

  if (!confirmed) {
    const up = await fetch(`${BASE}/storage/v1/object/avatars/${helperId}/avatar.png`, {
      method: "POST",
      headers: { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "image/png", "x-upsert": "false", "cache-control": "max-age=3600" },
      body: helperAvatarPng(),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await up.text();
    // "already exists" means a list blip or a race: the file is there.
    if (!up.ok && !/exists|duplicate/i.test(text)) throw new Error(`upload helper avatar → ${up.status} ${text}`);
    confirmed = await resolvingAvatarUrl(avatarObjectUrl(helperId, "avatar.png"));
    if (!confirmed) throw new Error(`helper avatar: avatar.png does not resolve after upload (${up.status} ${text})`);
    action = up.ok ? "no avatar object existed; uploaded avatar.png" : "avatar.png present (upload reported it exists)";
  }

  const written = await rest("PATCH", `profiles?user_id=eq.${helperId}&is_seed=eq.true`, { avatar_url: confirmed }, { prefer: "return=representation" });
  if (!Array.isArray(written) || written.length !== 1) {
    throw new Error(`helper avatar: avatar_url write matched ${Array.isArray(written) ? written.length : 0} rows (is the helper still is_seed?)`);
  }

  const [after] = await select(`profiles?user_id=eq.${helperId}&select=avatar_url`);
  if (!(await resolvingAvatarUrl(after?.avatar_url))) {
    throw new Error(`helper avatar: after the write the row names ${after?.avatar_url}, which does not resolve — the photo changed mid-run; re-run --avatar`);
  }
  console.log(`helper avatar: ${action} → ${after.avatar_url}`);
}

// ── Group job (seeded coverage for GroupJobHelpers on the poster card) ──────
//
// `src/lib/groupJobs.ts` WITHDREW the create control (owner, 2026-09-01): two
// of five roster breakages ((b) confirm/arrive/complete, (d) reviews) are
// still open, so no REAL group job can be created through the app any more.
// Prod has never had one from a real user (docs/OPEN.md, 2026-09-14) — this
// is the seeded stand-in so GroupJobHelpers, the roster and group messaging
// get nightly coverage anyway.
//
// HOW THIS GETS PAST `reject_new_group_jobs` (20260902035641): that trigger
// only fires "IF auth.uid() IS NOT NULL" — a real user's JWT. This script
// writes with the service-role key (auth.uid() IS NULL), which the trigger's
// own migration names as an intentional pass-through: "the two `is_seed`
// fixtures and the seed/replay harnesses that maintain them" keep working.
//
// STATUS = 'open', not 'accepted'. accept_group_application
// (20260804122000) "stays 'open' while partially staffed; only the accept
// that fills the LAST slot flips it to 'accepted'" — a real 2-of-3-filled
// group job IS an open job. The "accepted" state the task asked for lives on
// the ROSTER rows instead: `group_job_helpers.status` defaults to
// 'accepted', which is exactly what a filled slot is.
//
// PAYMENT_STATUS = 'unpaid', not 'escrow', even though a real job with two
// accepted applicants could only exist after a real Stripe checkout. This
// script's own header above says --apply "never writes a money column" —
// payment_status is that column, and `seed_jobs_hidden_publicly()` currently
// reads FALSE (docs/OPEN.md: "seed flag OFF"), so an is_seed job with
// payment_status='escrow' would be a live, applicable-to listing on public
// Browse and the map. 'unpaid' keeps it invisible everywhere the app filters
// on payment_status (matching every other job below), and the ONE surface
// this fixture is FOR — the poster's own /posts — reads
// `jobs?customer_id=eq.<id>` with no payment_status filter at all
// (useActivityData.ts:140), so the poster card renders identically either
// way. GroupJobHelpers itself never reads payment_status either
// (`{job.is_group_job && <GroupJobHelpers …/>}`, PostedJobCard.tsx:711).
//
// Kept as its own literal (not folded into a function) so
// src/test/prodSeedGroupJobFixture.test.ts can read it as plain text and
// grade it against the live schema the same way fixtureSchemaContract.test.ts
// grades e2e/happy-path/seedData.ts — this table is outside that guard's walk
// (e2e/, src/test/) since prod-seed.mjs is a script, not a fixture file.
const GROUP_JOB_ROW = {
  title: "SEED Haul storm debris — crew",
  category: "storm_prep",
  budget: 300,
  status: "open",
  is_group_job: true,
  helpers_needed: 3,
};

/** The two roster rows: the shared HELPER account plus applicant01, both
 * already-existing owned seed accounts — no new account is created for this. */
function groupJobHelperRows(jobId, helperId, applicantId) {
  return [
    { id: sid("groupjobhelper:helper-e2e"), job_id: jobId, helper_id: helperId, status: "accepted" },
    { id: sid("groupjobhelper:applicant01"), job_id: jobId, helper_id: applicantId, status: "accepted" },
  ];
}

/**
 * Insert (idempotently) the seeded group job + its 2-of-3 roster. Called from
 * `apply()` so a full run stays complete, and from `--group-job` so the
 * coordinator can add just this piece to a prod that already has everything
 * else `--apply` creates, without re-running the whole (slow) fixture set.
 */
async function applyGroupJob(posterId, helperId, applicantId) {
  const jobId = sid("job:group");
  // `helper_id` stays NULL: a group job's crew is its roster, and
  // trg_group_job_has_no_lead (20260925154606, Q396) rejects any group job
  // with a lead. Setting it to the first helper made every --apply 400 from
  // 2026-09-25 (prod-audit run 36272080924).
  await writeSeedJobs([{ ...jobBase, ...GROUP_JOB_ROW, id: jobId, customer_id: posterId, helper_id: null }]);
  await upsert("group_job_helpers", groupJobHelperRows(jobId, helperId, applicantId), "id", { naturalKey: "job_id,helper_id" });
  return jobId;
}

// ── apply ────────────────────────────────────────────────────────────────────
// Jobs: open + unpaid (invisible to guest browse) and pending_approval.
/**
 * A REAL STREET ADDRESS, not a town (owner, 2026-09-19: "when i click
 * directions, it gives directions to the town but not the actual address").
 *
 * The owner tapped Directions on a seeded job and Apple Maps dropped them in
 * the middle of Lafayette. Nothing in the app was broken: `DirectionsButton`
 * hands `job.location` to `mapsSearchUrl()`, the poster form writes
 * "<street>, <city>, <state> <zip>", and `user_may_see_job_address` had already
 * released the full column to them. The row simply had no street in it, because
 * THIS value used to read "Lafayette, LA" — every fixture job on prod inherited
 * a town.
 *
 * So the bug report was manufactured by the fixture, the third of that shape in
 * one day. The fix belongs here rather than in a backfill: a seed that cannot
 * produce a town is a seed that cannot produce this report again.
 * `src/test/seedFixtureAddressRealism.test.ts` holds that line across every
 * seed generator, not just this one.
 *
 * A real Lafayette arterial with its real ZIP, so a maps search resolves it.
 */
const SEED_JOB_ADDRESS = "2000 Johnston St, Lafayette, LA 70503";

const jobBase = { description: "SEED audit fixture — not a real job.", location: SEED_JOB_ADDRESS, parish: null, date_needed: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10), pricing_mode: "set_price", payment_status: "unpaid", is_seed: true }; // explicit: enforce_jobs_insert_column_lock derives is_seed only for auth.uid() inserts, a service-role insert keeps the default false

/**
 * Q552: every account this script owns, plus the shared accounts every prod
 * harness signs in as, is a row in public.test_accounts. With the launch
 * switch on, an account missing there sees no is_seed job or profile. The rows
 * cascade away when an account is deleted, and the 2026-10-09 re-creation of
 * the shared accounts left ALL of them unenrolled (measured 2026-10-12: one
 * row, f2098932): e2e-journeys 38181872855 then found no Cleaning fixture and
 * "Profile not found" on helper-e2e. Shared accounts are resolved by email;
 * one missing from this project is skipped (check-test-account-strikes.mjs
 * fails on that separately). Non-is_seed accounts are refused by the helper.
 */
async function enrolTestAccounts(ownedIds) {
  const shared = await select(`profiles?email=in.(${SHARED_TEST_ACCOUNTS.map((e) => `"${encodeURIComponent(e)}"`).join(",")})&select=user_id,is_seed`);
  const sharedSeed = shared.filter((p) => p.is_seed === true).map((p) => p.user_id);
  for (const p of shared.filter((r) => r.is_seed !== true)) console.warn(`enrol: skipped ${p.user_id} — a shared address whose profile is not is_seed`);
  const { checked, added } = await ensureTestAccountsEnrolled({
    supabaseUrl: BASE,
    serviceKey: SR,
    userIds: [...ownedIds, ...sharedSeed],
    note: "prod-seed --apply (Q552 enrolment)",
  });
  console.log(`test_accounts: ${checked} enrolled${added.length ? ` (${added.length} added)` : ""}`);
}

/**
 * THE ADMIN SEED ACCOUNT IS THE "EMPTY INBOX" FIXTURE (activity-tabs-visible
 * .spec.ts: "The empty inbox is the `admin` seed account"). Anything that
 * messages it leaves a thread there and every EMPTY-inbox test then fails:
 * prod-audit 38689259675 (2026-10-15), 8 tests at 4 widths, "carrying 1 thread
 * rows". Measured 2026-10-17: two rows from a hand-run Q1590 live check
 * (2026-10-12 14:37Z, "seed, will be deleted") between it and
 * eli.test.helper, never deleted. So each --apply puts the fixture back:
 * every message the admin seed sent, received or holds a team thread for is
 * removed, but only when the other party is a test (is_seed) account; a real
 * person's message is reported and the run fails rather than delete it.
 * src/test/prodSeedRestoresEmptyInbox.test.ts holds this.
 */
async function restoreEmptyInbox(adminId) {
  const rows = await select(
    `messages?or=(sender_id.eq.${adminId},receiver_id.eq.${adminId},team_thread_user_id.eq.${adminId})&select=id,sender_id,receiver_id,team_thread_user_id,created_at`,
  );
  if (!rows.length) {
    console.log("admin seed inbox: empty");
    return;
  }
  const others = [...new Set(rows.flatMap((r) => [r.sender_id, r.receiver_id, r.team_thread_user_id]).filter((u) => u && u !== adminId))];
  const seed = new Set(others.length ? (await select(`profiles?user_id=${inList(others)}&is_seed=is.true&select=user_id`)).map((p) => p.user_id) : []);
  const foreign = rows.filter((r) => [r.sender_id, r.receiver_id, r.team_thread_user_id].some((u) => u && u !== adminId && !seed.has(u)));
  if (foreign.length) {
    throw new Error(`admin seed inbox: ${foreign.length} message(s) with a non-test account (${foreign.map((r) => r.id).join(",")}); not deleted — find who messaged the seed admin`);
  }
  const ids = rows.map((r) => r.id);
  const gone = await rest("DELETE", `messages?id=${inList(ids)}&select=id`, undefined, { prefer: "return=representation" });
  if (!Array.isArray(gone) || gone.length !== ids.length) throw new Error(`admin seed inbox: deleted ${gone?.length ?? 0} of ${ids.length} messages`);
  console.log(`admin seed inbox: removed ${ids.length} test message(s) (oldest ${rows.map((r) => r.created_at).sort()[0]})`);
}

/**
 * POSTER-E2E'S INBOX HAS NO HIDDEN UNREAD THREAD (docs/OPEN.md
 * Q?inbox-hidden-unread-residue). The prod-audit measures /messages as
 * poster-e2e: page-settle, the web-vitals first screens and shell-spacing.
 * Their numbers assume the inbox's hidden-unread bar ("1 unread conversation
 * isn't in Active") is absent: page-settle models a returning device, and the
 * bar's only remaining shift is a device's first visit (HiddenUnreadBar.tsx).
 * prod-audit 39008504928 (2026-10-17) went red three ways on one unread
 * message helper-e2e sent at 06:34:51Z on completed journey job c92f73d5
 * ("[E2E DO NOT ACCEPT] J c0biv6"): /messages cls 0.0394 at 375, mobile LCP
 * 6152 ms (the bar's text), section gaps [18]. So each --apply marks read
 * the unread messages TO poster-e2e that the inbox would hide: on a seed job
 * whose status is not one of liveThread.ts's LIVE_JOB_STATUSES, not a team
 * thread, from a seed (is_seed) sender. A real person's message is never
 * touched; a live thread's unread stays as it is.
 * src/test/prodSeedNoHiddenUnread.test.ts holds this.
 */
const LIVE_JOB_STATUSES = ["accepted", "in_progress", "revision_requested", "disputed", "pending_approval"];
async function restoreNoHiddenUnread(posterId) {
  const unread = await select(
    `messages?receiver_id=eq.${posterId}&read=eq.false&team_thread_user_id=is.null&job_id=not.is.null&select=id,sender_id,job_id,created_at`,
  );
  if (!unread.length) {
    console.log("poster inbox: no unread message");
    return;
  }
  const jobs = await select(`jobs?id=${inList([...new Set(unread.map((m) => m.job_id))])}&select=id,status,is_seed`);
  const hiddenJob = new Set(jobs.filter((j) => j.is_seed === true && !LIVE_JOB_STATUSES.includes(j.status)).map((j) => j.id));
  const senders = [...new Set(unread.map((m) => m.sender_id))];
  const seedSender = new Set((await select(`profiles?user_id=${inList(senders)}&is_seed=is.true&select=user_id`)).map((p) => p.user_id));
  const ids = unread.filter((m) => hiddenJob.has(m.job_id) && seedSender.has(m.sender_id)).map((m) => m.id);
  if (!ids.length) {
    console.log(`poster inbox: ${unread.length} unread, none hidden from Active on a seed job`);
    return;
  }
  const done = await rest("PATCH", `messages?id=${inList(ids)}&read=eq.false&select=id`, { read: true, read_at: new Date().toISOString() }, { prefer: "return=representation" });
  if (!Array.isArray(done) || done.length !== ids.length) throw new Error(`poster inbox: marked ${done?.length ?? 0} of ${ids.length} hidden unread messages read`);
  console.log(`poster inbox: marked ${ids.length} hidden unread seed message(s) read (oldest ${unread.map((m) => m.created_at).sort()[0]})`);
}

async function apply() {
  const posterId = await requireSeed(POSTER.email);
  const helperId = await requireSeed(HELPER.email);
  await ensureHelperAvatar(helperId);
  const ids = {};
  for (const [key, spec] of Object.entries(OWNED)) ids[key] = await ensureOwnedAccount(key, spec);
  for (const [key, id] of Object.entries(ids)) {
    const p = await select(`profiles?user_id=eq.${id}&select=is_seed`);
    if (!p[0]?.is_seed) throw new Error(`REFUSED: created account ${key} is not is_seed`);
  }
  console.log(`accounts: poster, helper + ${Object.keys(ids).length} owned seed accounts`);
  await enrolTestAccounts([posterId, helperId, ...Object.values(ids)]);
  await restoreEmptyInbox(ids.admin);
  await restoreNoHiddenUnread(posterId);
  await upsert("user_roles", Object.entries(OWNED).filter(([, s]) => s.role).map(([k, s]) => ({ id: sid(`role:${k}`), user_id: ids[k], role: s.role })), "id", { naturalKey: "user_id,role" });

  const posterJobs = [
    { id: sid("job:poster-open"), customer_id: posterId, title: "SEED Mow and edge a corner lot", category: "yard_work", budget: 95, status: "open" },
    { id: sid("job:poster-pending-approval"), customer_id: posterId, title: "SEED Hang shelves and a TV mount", category: "handyman", budget: 150, status: "pending_approval" },
    { id: sid("job:helper-posts"), customer_id: helperId, title: "SEED Anchor bookcases + outlets", category: "handyman", budget: 125, status: "open" },
    { id: sid("job:pets"), customer_id: posterId, title: "SEED Feed and walk two dogs", category: "pet_care", budget: 160, status: "open" },
  ].map((j) => ({ ...jobBase, ...j }));
  const heavyJobs = [
    {
      id: sid("job:heavy-big"),
      customer_id: ids.heavy,
      // Max content = the DB's own bounds (Q782: jobs_title_length 32, jobs_description_length 1000).
      title: LONG("SEED Complete post-hurricane cleanup of a raised Acadian cottage: tear out soaked drywall, haul debris, mold-treat the crawlspace and re-hang every shutter 🌀", 32),
      description: LONG("SEED audit fixture. The water reached thirty-one inches inside; everything below that line comes out. Référence DOSSIER-FEMA-caseAX-QLR. ", 1000),
      category: "storm_prep",
      budget: 1000, // MAX_JOB_BUDGET_DOLLARS (_shared/jobBudgetLimits.ts, Q202)
      status: "open",
    },
    ...Array.from({ length: 110 }, (_, i) => ({
      id: sid(`job:heavy-${i}`),
      customer_id: ids.heavy,
      title: ["SEED Mow, edge, blow a lot 🌿", "SEED Déménagement: 3 chambres", "SEED IKEA PAX ×4 — 有说明书", "SEED Supercalifragilisticexpiali", "SEED Clean gutters"][i % 5],
      category: ["cleaning", "yard_work", "moving", "errands", "handyman", "painting", "delivery", "assembly", "other", "events"][i % 10],
      budget: [10, 45, 180, 450, 750, 999, 1000][i % 7],
      status: "open",
    })),
  ].map((j) => ({ ...jobBase, ...j }));
  await writeSeedJobs([...posterJobs, ...heavyJobs]);
  await applyGroupJob(posterId, helperId, ids.applicant01);

  // The real funded pair job to hang the thread, reviews and dispute on.
  const pairJobs = await select(`jobs?customer_id=eq.${posterId}&helper_id=eq.${helperId}&select=id,status,payment_status,has_active_dispute&order=created_at.desc`);
  // The durable state fixtures (scripts/e2e/seedStateFixtures.mjs) hold ONE
  // state each for the screens that need it: a review would turn the completed
  // one's "Leave a Review" into a reviewed card, and a dispute would take a
  // scheduled or arrived one out of its state. They may carry the thread; they
  // are never reviewed or disputed here.
  const stateFixtures = new Set(stateFixtureJobIds());
  // F28 (audit 2026-10-28): the thread goes ONLY on a job this seed owns, the completed state
  // fixture first. It took the newest pair job, which was a live audit's own job, and moved 34
  // seed messages into the chat the audit was driving (seedThreadJob.mjs).
  const threadJob = pickSeedThreadJob(pairJobs, [fixtureId("job:helper-completed"), ...stateFixtures]);
  const releasedJob = pairJobs.find((j) => j.payment_status === "released" && !stateFixtures.has(j.id));
  // No pair job → skip the pair fixtures (thread, reactions, pins) rather than fail
  // the whole seed. Owner, 2026-10-01: Stripe is live, so a funded pair job cannot
  // be made, and the seeder must not invent one; the rest of the seed still runs.
  if (!threadJob) console.log("SKIPPED thread fixtures: no seed-owned poster↔helper state fixture on prod (thread, reactions, pins); run scripts/e2e/seedStateFixtures.mjs --apply");

  // Applications: 45 on the heavy job, and the helper on the poster's open job.
  // Keyed on (job_id, helper_id), the table's unique key, not on a seed id: a journey
  // that applies the shared helper to a seed job leaves a row with its own id, and an
  // id-keyed upsert then 409s on the pair (prod-audit run 37021988200, 2026-10-02).
  await upsert("applications", [
    ...Array.from({ length: APPLICANT_COUNT }, (_, i) => ({
      job_id: sid("job:heavy-big"),
      helper_id: ids[`applicant${String(i + 1).padStart(2, "0")}`],
      status: "pending",
      message: i % 3 === 0 ? LONG("SEED I have done eleven post-storm tear-outs since Ida and can start tomorrow at 6am. ", 1000) : i % 3 === 1 ? "🙏🏽🙏🏽🙏🏽" : "SEED Available. 有空。متاح.",
    })),
    { job_id: sid("job:poster-open"), helper_id: helperId, status: "pending", message: "SEED I can do this Saturday." },
    { job_id: sid("job:pets"), helper_id: helperId, status: "pending", message: "SEED Two labs of my own." },
    { job_id: sid("job:helper-posts"), helper_id: ids.applicant01, status: "pending", message: "SEED Licensed handyman." },
  ], "job_id,helper_id");

  // The long thread (34) on the real pair job, reactions, pins.
  const now = Date.now();
  const thread = !threadJob ? [] : THREAD.map(([who, content], i) => ({
    id: sid(`msg:thread-${i}`),
    job_id: threadJob.id,
    sender_id: who === "p" ? posterId : helperId,
    receiver_id: who === "p" ? helperId : posterId,
    content,
    created_at: new Date(now - (THREAD.length - i) * 30 * 60_000).toISOString(),
    read: i < THREAD.length - 2,
    is_system: false,
    reply_to_id: i === 20 ? sid("msg:thread-19") : null,
  }));
  const heavyThread = Array.from({ length: 220 }, (_, i) => ({
    id: sid(`msg:heavy-${i}`),
    job_id: sid("job:heavy-big"),
    sender_id: i % 2 === 0 ? ids.heavy : ids.applicant01,
    receiver_id: i % 2 === 0 ? ids.applicant01 : ids.heavy,
    content: i % 10 === 0 ? LONG("SEED punch list, room by room, so nothing gets lost between visits: ", 4000) : i % 10 === 3 ? "👍👍👍🔥🔥🔥🦞" : `SEED update ${i + 1}`,
    created_at: new Date(now - (220 - i) * 20 * 60_000).toISOString(),
    read: i < 212,
    is_system: false,
  }));
  // reply_to_id must point at a row that already exists: insert in order.
  await upsert("messages", thread.slice(0, 20));
  await upsert("messages", thread.slice(20));
  await upsert("messages", heavyThread);
  if (threadJob) await upsert(
    "message_reactions",
    [[1, posterId, "👍"], [14, helperId, "❤️"], [19, posterId, "❓"], [21, posterId, "❤️"], [21, helperId, "😂"], [28, helperId, "‼️"], [32, posterId, "👍"]].map(([i, uid, emoji]) => ({
      message_id: sid(`msg:thread-${i}`), job_id: threadJob.id, user_id: uid, emoji,
    })),
    "message_id,user_id", // live PK: one reaction per user per message
  );
  if (threadJob) await upsert("thread_pins", [
    { user_id: posterId, job_id: threadJob.id, other_user_id: helperId },
    { user_id: helperId, job_id: threadJob.id, other_user_id: posterId },
  ], "user_id,job_id,other_user_id");

  // Reviews both ways — only on a job that really released (the review policy's own gate).
  if (releasedJob) {
    const existing = await select(`reviews?job_id=eq.${releasedJob.id}&select=id,reviewer_id`);
    const want = [
      { id: sid("review:p2h"), reviewer_id: posterId, reviewee_id: helperId, rating: 5, feedback: "SEED Cleared every gutter and sent before-and-after photos." },
      { id: sid("review:h2p"), reviewer_id: helperId, reviewee_id: posterId, rating: 4, feedback: "SEED Clear instructions, paid right away." },
    ].filter((r) => !existing.some((e) => e.reviewer_id === r.reviewer_id && e.id !== r.id));
    if (want.length) await upsert("reviews", want.map((r) => ({ ...r, job_id: releasedJob.id, feedback_visible_at: new Date().toISOString() })));
  }

  // Dispute through the real RPC, as the poster, on a funded pair job without one.
  // Same statuses open_dispute_as accepts; rpc_withdraw_dispute returns a job to in_progress, so a re-apply must match that too.
  const disputeTarget = pairJobs.find((j) => ["completed", "in_progress", "revision_requested", "accepted"].includes(j.status) && j.payment_status === "escrow" && !j.has_active_dispute && !stateFixtures.has(j.id));
  const openDispute = pairJobs.find((j) => j.status === "disputed" && !stateFixtures.has(j.id));
  if (!openDispute && disputeTarget) {
    await rest("POST", "rpc/rpc_open_dispute", { _job_id: disputeTarget.id, _reason: "SEED audit fixture: two items missing from the receipt.", _evidence_urls: [] }, { token: sessionFor(POSTER.key) });
  }

  // No seed dispute is left decided-but-never-executed: that shape is a
  // permanent fake emergency for auto-resolve-disputes and for every admin it
  // reminds. See scripts/audit/seedDisputeFixture.mjs for why this un-decides
  // rather than faking a settlement.
  await retireStuckSeedSplits();

  // Helper profile surfaces.
  // The week has a second writer: the account journey saves it through
  // save_weekly_availability, which re-inserts it at RANDOM ids. Upserting
  // the seed ids on top of that ADDS a second week instead of replacing it
  // (2026-09-27: 7 journey rows at 10:41 + 7 seed rows at 10:52 = 14, and
  // journeys-webkit failed "Expected: 7, Received: 14"). So the seed week
  // REPLACES: any weekly row not at a seed id goes first. Weekly only;
  // date-specific overrides are left alone.
  await rest("DELETE", `helper_availability?helper_id=eq.${helperId}&specific_date=is.null&id=not.${inList(SEED_AVAILABILITY_DAYS.map((d) => sid(`avail:${d}`)))}`, undefined, { prefer: "return=minimal" });
  await upsert("helper_availability", SEED_AVAILABILITY_DAYS.map((d) => ({
    id: sid(`avail:${d}`), helper_id: helperId, day_of_week: d, start_time: SEED_AVAILABILITY_START, end_time: SEED_AVAILABILITY_END, is_available: true, specific_date: null,
  })));
  await upsert("helper_credentials", [
    // WITH a document: the admin queue renders Approve/Reject only for a
    // pending credential that has one (AdminCredentialQueue.tsx), so a
    // document-less seed row sat in the queue with no action on it (prod,
    // 2026-09-23; docs/OPEN.md Q49).
    { id: sid("cred:license"), user_id: helperId, credential_type: "trade_license", trade_category: "handyman", license_number: "SEED-LA-HIC-0000", license_state: "LA", status: "submitted", document_url: await ensureSeedLicenseDocument(helperId) },
    { id: sid("cred:insurance"), user_id: helperId, credential_type: "insurance", issuing_authority: "SEED Gulf South Mutual", expiration_date: "2026-07-31", status: "expired" },
  ]);
  await upsert("pet_profiles", [
    { id: sid("pet:dog"), owner_id: posterId, name: "Boudreaux (seed)", species: "dog", breed: "Catahoula", age_years: 4, weight_lbs: 62, feeding_schedule: "2 cups at 7am and 6pm", behavioral_notes: "Pulls near squirrels." },
    { id: sid("pet:cat"), owner_id: posterId, name: "Praline (seed)", species: "cat", age_years: 11, weight_lbs: 9, medical_notes: "Senior kidney diet." },
  ]);
  // Conflict on the NATURAL key, not on id. favorite_helpers has a UNIQUE
  // (customer_id, helper_id), so a row the real UI created for the same pair
  // (random id) makes an on_conflict=id upsert violate that other constraint
  // instead of merging (seen 2026-09-19: 23505 on a 2026-09-17 real-flow row).
  // Merging on the pair rewrites the id back to the deterministic sid, which is
  // what --teardown deletes by; nothing FKs favorite_helpers.id (checked live).
  await upsert("favorite_helpers", [
    { id: sid("fav:helper"), customer_id: posterId, helper_id: helperId, private_note: "SEED Great with fences." },
    { id: sid("fav:applicant01"), customer_id: posterId, helper_id: ids.applicant01, private_note: null },
  ], "customer_id,helper_id");
  await upsert("saved_searches", [
    { id: sid("search:helper"), user_id: helperId, name: "SEED Handyman near Lafayette", category: "handyman", radius_miles: 25, min_budget: 100, notify_enabled: false },
    { id: sid("search:poster"), user_id: posterId, name: "SEED Storm prep", category: "storm_prep", max_budget: 400, notify_enabled: false },
  ]);
  await upsert("saved_jobs", [{ id: sid("saved:helper-pets"), user_id: helperId, job_id: sid("job:pets") }], "id", { naturalKey: "user_id,job_id" });
  await upsert("thread_archives", [{ user_id: posterId, job_id: sid("job:poster-open"), other_user_id: helperId }], "user_id,job_id,other_user_id");
  await upsert("str_calendar_connections", [
    { id: sid("str:inactive"), user_id: posterId, platform: "airbnb", ical_url: "https://example.invalid/seed.ics", property_name: "SEED Bywater double", auto_create_cleaning: false, is_active: false, last_sync_error: "SEED: inactive fixture" },
  ]);

  // Referrals: the poster's own code (reused if it exists) referring owned accounts.
  let code = (await select(`referral_codes?user_id=eq.${posterId}&select=id`))[0];
  if (!code) code = (await upsert("referral_codes", [{ id: sid("refcode:poster"), user_id: posterId, code: "SEEDPERRY0912" }]))[0];
  await upsert("referrals", ["pending", "denied"].map((k) => ({ id: sid(`referral:${k}`), referral_code_id: code.id, referrer_id: posterId, referred_id: ids[k] })), "id", { naturalKey: "referred_id" });

  // Notifications (inbox content) for the pair and the heavy account.
  const notifTypes = ["application", "job_update", "payment", "review", "message", "warning", "system_alert"];
  await upsert("notifications", [
    ...notifTypes.map((t, i) => ({ id: sid(`notif:poster-${t}`), user_id: posterId, type: t, title: `SEED ${t.replace("_", " ")}`, message: "SEED audit fixture notification.", read: i > 2 })),
    ...notifTypes.map((t, i) => ({ id: sid(`notif:helper-${t}`), user_id: helperId, type: t, title: `SEED ${t.replace("_", " ")}`, message: "SEED audit fixture notification.", read: i > 2 })),
    ...Array.from({ length: 60 }, (_, i) => ({ id: sid(`notif:heavy-${i}`), user_id: ids.heavy, type: notifTypes[i % notifTypes.length], title: LONG("SEED 🎉 a very long notification title that will not fit on one line ", i % 4 === 0 ? 120 : 20), message: `SEED #${i + 1}: ` + LONG("Marie-Thérèse applied to your job and wrote a long note. ", i % 3 === 0 ? 500 : 60), read: i > 8 })), // distinct bodies: suppress_exact_duplicate_notification drops repeats within 10 min
  ], "id", { verifyByIdInstead: true });

  // Admin-visible moderation — every party a seed account.
  await upsert("reports", [
    { id: sid("report:user"), reporter_id: posterId, reported_id: ids.banned, reported_type: "user", reason: "harassment", description: "SEED audit fixture report.", status: "pending" },
    { id: sid("report:job"), reporter_id: helperId, reported_id: sid("job:poster-open"), reported_type: "job", reason: "misleading", description: "SEED audit fixture report.", status: "investigating" },
    { id: sid("report:message"), reporter_id: helperId, reported_id: sid("msg:thread-3"), reported_type: "message", reason: "off_platform_payment", description: "SEED audit fixture report.", status: "dismissed" },
    { id: sid("report:support"), reporter_id: ids.pending, reported_id: ids.pending, reported_type: "support", reason: "account", description: "SEED: how long does approval take?", status: "pending" },
  ]);
  await upsert("user_violations", [
    { id: sid("viol:banned-1"), user_id: ids.banned, violation_type: "harassment", action_taken: "warning", description: "SEED audit fixture." },
    { id: sid("viol:banned-2"), user_id: ids.banned, violation_type: "harassment", action_taken: "permanent_ban", description: "SEED audit fixture." },
    { id: sid("viol:restricted"), user_id: ids.restricted, violation_type: "no_show", action_taken: "temp_ban", description: "SEED audit fixture." },
    // The /admin?view=banreview case (Q238). On the already permanently banned
    // account, and an admin_action type, so auto_restrict_repeat_violators
    // returns before it counts, suspends or notifies anyone.
    { id: sid("viol:ban-review"), user_id: ids.banned, violation_type: "admin_action", action_taken: "pending_ban_review", description: "SEED audit fixture: ban review case." },
  ]);
  // The /admin?view=exceptions row (Q238): one open exception on an owned
  // account, no credential or check attached (both columns are nullable FKs).
  await upsert("verification_exceptions", [
    { id: sid("exception:pending"), user_id: ids.pending, exception_type: "other", status: "open", notes: "SEED audit fixture: exception queue row." },
  ]);
  await upsert("fraud_flags", [
    { id: sid("fraud:banned"), user_id: ids.banned, flag_type: "multi_reporter_flag", details: "SEED audit fixture.", resolved: false },
    { id: sid("fraud:denied"), user_id: ids.denied, flag_type: "duplicate_content_posting", details: "SEED audit fixture.", resolved: true },
  ]);
  // ADM-04: each save is a row in the admin audit log, so only a ban that needs it is saved.
  const bans = [
    { id: sid("ban:banned"), user_id: ids.banned, ban_type: "permanent", reason: "SEED audit fixture.", banned_by: posterId, is_active: true },
    { id: sid("ban:restricted"), user_id: ids.restricted, ban_type: "temporary", reason: "SEED audit fixture.", banned_by: posterId, is_active: true, expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString() },
  ];
  const storedBans = await select(`user_bans?id=${inList(bans.map((r) => r.id))}&select=id,user_id,ban_type,reason,banned_by,is_active,expires_at`);
  await upsert("user_bans", seedBansToWrite(bans, storedBans));
  console.log("apply: done");
}

// ── teardown ─────────────────────────────────────────────────────────────────
async function teardown() {
  const posterId = await requireSeed(POSTER.email);
  const helperId = await requireSeed(HELPER.email);
  // Disputes this script opened carry its reason text; withdraw them through the real RPC.
  const ours = await select(`disputes?status=eq.open&reason=like.${encodeURIComponent("SEED audit fixture*")}&select=job_id`);
  for (const d of ours) {
    try {
      await rest("POST", "rpc/rpc_withdraw_dispute", { _job_id: d.job_id }, { token: sessionFor(POSTER.key) });
    } catch (e) {
      console.warn(`withdraw dispute on ${d.job_id}: ${e.message}`);
    }
  }
  const owned = {};
  for (const [key, spec] of Object.entries(OWNED)) {
    const p = await profileByEmail(spec.email);
    if (p) {
      if (!p.is_seed) throw new Error(`REFUSED: ${spec.email} exists but is not is_seed`);
      owned[key] = p.user_id;
    }
  }
  const del = async (table, q) => rest("DELETE", `${table}?${q}`, undefined, { prefer: "return=minimal" });
  const threadIds = THREAD.map((_, i) => sid(`msg:thread-${i}`));
  // `group_job_helpers` cascades off `jobs.id` (ON DELETE CASCADE, see the
  // table's own CREATE TABLE) so deleting job:group below is enough — no
  // separate group_job_helpers delete needed.
  const jobIds = [sid("job:poster-open"), sid("job:poster-pending-approval"), sid("job:helper-posts"), sid("job:pets"), sid("job:heavy-big"), sid("job:group"), ...Array.from({ length: 110 }, (_, i) => sid(`job:heavy-${i}`))];
  await del("message_reactions", `message_id=${inList(threadIds)}`);
  await del("thread_pins", `user_id=${inList([posterId, helperId])}&other_user_id=${inList([posterId, helperId])}`);
  await del("thread_archives", `user_id=eq.${posterId}&job_id=eq.${sid("job:poster-open")}`);
  await del("messages", `id=${inList([...threadIds.slice(20)])}`);
  await del("messages", `id=${inList(threadIds.slice(0, 20))}`);
  await del("reviews", `id=${inList([sid("review:p2h"), sid("review:h2p")])}`);
  await del("saved_jobs", `id=eq.${sid("saved:helper-pets")}`);
  await del("reports", `id=${inList(["user", "job", "message", "support"].map((k) => sid(`report:${k}`)))}`);
  await del("helper_availability", `id=${inList(SEED_AVAILABILITY_DAYS.map((d) => sid(`avail:${d}`)))}`);
  await del("helper_credentials", `id=${inList(["license", "insurance"].map((k) => sid(`cred:${k}`)))}`);
  {
    // The licence row's document (Q130), after the row that names it is gone.
    const r = await fetch(`${BASE}/storage/v1/object/user-documents`, {
      method: "DELETE",
      headers: SRH,
      body: JSON.stringify({ prefixes: [SEED_LICENSE_DOC_NAME(helperId)] }),
    });
    if (!r.ok) console.warn(`teardown: seed licence document not removed (${r.status} ${await r.text()})`);
  }
  await del("pet_profiles", `id=${inList([sid("pet:dog"), sid("pet:cat")])}`);
  await del("favorite_helpers", `id=${inList([sid("fav:helper"), sid("fav:applicant01")])}`);
  await del("saved_searches", `id=${inList([sid("search:helper"), sid("search:poster")])}`);
  await del("str_calendar_connections", `id=eq.${sid("str:inactive")}`);
  await del("referrals", `id=${inList([sid("referral:pending"), sid("referral:denied")])}`);
  await del("referral_codes", `id=eq.${sid("refcode:poster")}`);
  await del("notifications", `id=${inList(["application", "job_update", "payment", "review", "message", "warning", "system_alert"].flatMap((t) => [sid(`notif:poster-${t}`), sid(`notif:helper-${t}`)]))}`);
  // Notifications the triggers fanned out to the pair from rows above (message
  // bodies are copied verbatim; application/dispute ones carry the job_id).
  const pairIn = inList([posterId, helperId]);
  const bodies = THREAD.map(([, c]) => JSON.stringify(c));
  await del("notifications", `user_id=${pairIn}&type=eq.message&message=in.(${bodies.map(encodeURIComponent).join(",")})`);
  await del("notifications", `user_id=${pairIn}&job_id=${inList(jobIds)}`);
  const disputed = await select(`disputes?reason=like.${encodeURIComponent("SEED audit fixture*")}&select=job_id`);
  if (disputed.length) await del("notifications", `user_id=${pairIn}&job_id=${inList(disputed.map((d) => d.job_id))}&title=eq.${encodeURIComponent("A dispute was opened")}`);
  const ownedIds = Object.values(owned);
  if (ownedIds.length) {
    await del("user_roles", `user_id=${inList(ownedIds)}`);
    for (const t of ["user_bans", "user_violations", "fraud_flags", "verification_exceptions", "notifications", "messages"]) {
      await del(t, `${t === "messages" ? "sender_id" : "user_id"}=${inList(ownedIds)}`);
    }
  }
  // Files first: once the job rows and auth users are gone nothing names them.
  // This teardown deleting rows and users without their storage is how the
  // 2026-09-14 audit found 14 avatars and 3 credential scans of users that no
  // longer existed. Never blocks the teardown; the weekly sweep is the net.
  const parties = [posterId, helperId, ...Object.values(owned)];
  const media = await removeJobMediaRest({ base: BASE, headers: SRH, jobs: jobIds.map((id) => ({ id, party_ids: parties })), source: "prod-seed teardown" });
  const userFiles = await removeUserStorageRest({ base: BASE, headers: SRH, userIds: Object.values(owned), source: "prod-seed teardown" });
  console.log(`teardown: storage removed ${media.removed + userFiles.removed} object(s)${media.failures.length + userFiles.failures.length ? `, ${media.failures.length + userFiles.failures.length} failure(s) logged above` : ""}`);
  await del("applications", `job_id=${inList(jobIds)}`);
  await del("messages", `job_id=${inList(jobIds)}`);
  for (let i = 0; i < jobIds.length; i += 50) await del("jobs", `id=${inList(jobIds.slice(i, i + 50))}`);
  for (const [key, id] of Object.entries(owned)) {
    const r = await fetch(`${BASE}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: SRH });
    if (!r.ok) console.warn(`delete auth user ${key}: ${r.status} ${await r.text()}`);
  }
  console.log(`teardown: done (${Object.keys(owned).length} owned accounts removed)`);
}

/**
 * Read the stuck seed splits and un-decide them. Returns the ids it changed.
 * Only ever touches a dispute whose job is `is_seed` and whose execution
 * never started moving money — `isStuckSeedSplit` is checked again per row,
 * client-side, so a query change alone can never widen the blast radius.
 */
async function retireStuckSeedSplits() {
  const stuck = (await select(STUCK_SEED_SPLIT_QUERY)).filter(isStuckSeedSplit);
  const retired = [];
  for (const d of stuck) {
    // The filter carries the whole predicate, not just the id, so this is a
    // compare-and-swap: if execute-dispute-split claimed the row between the
    // read above and this write, zero rows match and nothing is overwritten
    // mid-Stripe-call. PostgREST answers 200 [] for that, not an error, so the
    // row count is CHECKED — a null error is not a write.
    const out = await rest("PATCH", stuckSplitCasFilter(d.id), retireStuckSplitPatch(d), { prefer: "return=representation" });
    if (!Array.isArray(out) || out.length !== 1) {
      console.warn(`  SKIPPED dispute ${d.id}: it changed under us (${out?.length ?? 0} rows matched) — re-run --verify`);
      continue;
    }
    retired.push(d.id);
    console.log(`  retired stuck seed dispute split ${d.id} (job ${d.job_id}, was "${d.execution_status}")`);
  }
  return retired;
}

// ── group-job only ───────────────────────────────────────────────────────────
/**
 * Add just the seeded group job to a prod that already has everything else
 * `--apply` creates (accounts, other jobs) — so the coordinator does not have
 * to re-run the whole slow fixture set for one new piece.
 */
async function groupJobOnly() {
  const posterId = await requireSeed(POSTER.email);
  const helperId = await requireSeed(HELPER.email);
  const applicant = await profileByEmail(OWNED.applicant01.email);
  if (!applicant?.is_seed) {
    throw new Error(`${OWNED.applicant01.email}: not found or not is_seed — run --apply first so the owned seed accounts (including applicant01) exist.`);
  }
  const jobId = await applyGroupJob(posterId, helperId, applicant.user_id);
  console.log(`group-job: done (job ${jobId}, roster: ${helperId} + ${applicant.user_id})`);
}

// ── verify ───────────────────────────────────────────────────────────────────
async function verify() {
  const posterId = await requireSeed(POSTER.email);
  const helperId = await requireSeed(HELPER.email);
  const heavy = await profileByEmail(OWNED.heavy.email);
  const rows = [];
  const check = async (state, q, min, source = "prod-seed") => {
    let n = 0;
    let err = "";
    try {
      const data = await select(q);
      n = Array.isArray(data) ? data.length : 0;
    } catch (e) {
      err = e.message.slice(0, 80);
    }
    const { ok, expectedUnseeded } = classifyVerifyRow({ n, min, err, source });
    rows.push({ state, n, min, ok, expectedUnseeded, source, err });
  };
  const pair = `or=(customer_id.eq.${posterId},helper_id.eq.${posterId},customer_id.eq.${helperId},helper_id.eq.${helperId})`;
  for (const s of ["open", "accepted", "in_progress", "completed", "cancelled", "revision_requested", "disputed", "pending_approval"]) {
    await check(`job status ${s}`, `jobs?status=eq.${s}&is_seed=eq.true&${pair}&select=id`, 1, s === "open" || s === "pending_approval" ? "prod-seed" : "real flow");
  }
  for (const s of ["unpaid", "escrow", "payout_pending", "released", "refunded", "cancelled", "abandoned", "failed", "chargeback", "cancelling"]) {
    await check(`payment ${s}`, `jobs?payment_status=eq.${s}&is_seed=eq.true&${pair}&select=id`, 1, s === "unpaid" ? "prod-seed" : "real flow");
  }
  // Must be ZERO, so it cannot use check() (which asserts a minimum).
  let stuckSplits = 0;
  let stuckErr = "";
  try {
    stuckSplits = (await select(STUCK_SEED_SPLIT_QUERY)).filter(isStuckSeedSplit).length;
  } catch (e) {
    stuckErr = e.message.slice(0, 80);
  }
  rows.push({
    state: "seed disputes stuck mid-execution (pending/executing/failed)", n: stuckSplits, min: 0,
    ok: !stuckErr && stuckSplits === 0, source: "prod-seed --apply retires these", err: stuckErr,
  });

  {
    // Q552: the pair must be test accounts, or the launch switch hides every
    // seed row below from the accounts that are meant to see it.
    let n = 0;
    let err = "";
    try {
      const enrolled = await select(`test_accounts?user_id=${inList([posterId, helperId])}&select=user_id`);
      const missing = findUnenrolled([{ user_id: posterId }, { user_id: helperId }], enrolled);
      n = 2 - missing.length;
      if (missing.length) err = `not in test_accounts: ${missing.map((m) => m.user_id).join(", ")} — run --apply`;
    } catch (e) {
      err = `COULD NOT BE CHECKED: ${e.message.slice(0, 80)}`;
    }
    rows.push({ state: "poster + helper enrolled in test_accounts", n, min: 2, ok: n === 2 && !err, source: "prod-seed", err });
  }
  await check("disputes row (open) on a seed job", `disputes?status=eq.open&select=id,jobs!inner(is_seed)&jobs.is_seed=eq.true`, 1, "rpc_open_dispute");
  await check("long thread (34 msgs)", `messages?id=${inList(THREAD.map((_, i) => sid(`msg:thread-${i}`)))}&select=id`, 34);
  await check("message reactions", `message_reactions?message_id=${inList(THREAD.map((_, i) => sid(`msg:thread-${i}`)))}&select=emoji`, 7);
  await check("thread pins (both accounts)", `thread_pins?user_id=${inList([posterId, helperId])}&select=job_id`, 2);
  await check("review poster→helper", `reviews?reviewer_id=eq.${posterId}&reviewee_id=eq.${helperId}&select=id`, 1);
  await check("review helper→poster", `reviews?reviewer_id=eq.${helperId}&reviewee_id=eq.${posterId}&select=id`, 1);
  await check("payout_transfers (helper)", `payout_transfers?helper_id=eq.${helperId}&select=id`, 1, "real flow");
  await check("tips (helper)", `tips?helper_id=eq.${helperId}&select=id`, 1, "real flow");
  {
    // The row and the object agree: whatever avatar_url names answers 200. Not
    // "names avatar.png" — the app legitimately moves it to avatar.jpg, and
    // demanding .png back was half of how the row and object came apart.
    const [p] = await select(`profiles?user_id=eq.${helperId}&select=avatar_url`);
    let ok = false;
    let err = "";
    try {
      ok = Boolean(await resolvingAvatarUrl(p?.avatar_url));
      if (!ok) err = `avatar_url ${p?.avatar_url ?? "null"} does not resolve — run --avatar`;
    } catch (e) {
      // A verifier reports "could not check" as a FAILED row, never as a pass
      // — but it says WHICH it is, because "the photo is gone, re-run --avatar"
      // and "storage did not answer, re-run --verify" are different actions,
      // and one report that conflates them is how you fix the wrong thing.
      err = `avatar_url ${p?.avatar_url ?? "null"} COULD NOT BE CHECKED: ${e.message}`;
    }
    rows.push({ state: "helper avatar_url resolves", n: ok ? 1 : 0, min: 1, ok, source: "prod-seed", err });
  }
  await check("helper credentials", `helper_credentials?user_id=eq.${helperId}&select=id`, 2); // license + insurance (bond type removed, Q141)
  await check("helper availability", `helper_availability?helper_id=eq.${helperId}&select=id`, SEED_AVAILABILITY_DAYS.length);
  await check("pets", `pet_profiles?owner_id=eq.${posterId}&select=id`, 2);
  await check("saved Helprs", `favorite_helpers?customer_id=eq.${posterId}&select=id`, 2);
  await check("saved searches", `saved_searches?user_id=${inList([posterId, helperId])}&select=id`, 2);
  await check("saved jobs", `saved_jobs?user_id=eq.${helperId}&select=id`, 1);
  await check("referrals by poster", `referrals?referrer_id=eq.${posterId}&select=id`, 2);
  await check("notifications (pair)", `notifications?user_id=${inList([posterId, helperId])}&select=id`, 14);
  await check("reports (seed parties)", `reports?id=${inList(["user", "job", "message", "support"].map((k) => sid(`report:${k}`)))}&select=id`, 4);
  await check("user_violations (seed)", `user_violations?id=${inList(["banned-1", "banned-2", "restricted", "ban-review"].map((k) => sid(`viol:${k}`)))}&select=id`, 4);
  // Q238: one row in each admin queue that had never been seen populated.
  await check("admin queue: IDV review (seed)", `profiles?email=eq.${encodeURIComponent(OWNED.denied.email)}&is_seed=eq.true&idv_status=eq.manual_review&select=user_id`, 1);
  await check("admin queue: ban review (seed)", `user_violations?id=eq.${sid("viol:ban-review")}&action_taken=eq.pending_ban_review&select=id`, 1);
  await check("admin queue: open exception (seed)", `verification_exceptions?id=eq.${sid("exception:pending")}&status=eq.open&select=id`, 1);
  await check("fraud_flags (seed)", `fraud_flags?id=${inList([sid("fraud:banned"), sid("fraud:denied")])}&select=id`, 2);
  await check("user_bans (seed)", `user_bans?id=${inList([sid("ban:banned"), sid("ban:restricted")])}&select=id`, 2);
  for (const [k, spec] of Object.entries({ pending: OWNED.pending, denied: OWNED.denied, banned: OWNED.banned, restricted: OWNED.restricted })) {
    await check(`account ${k} (is_seed)`, `profiles?email=eq.${encodeURIComponent(spec.email)}&is_seed=eq.true&ban_status=eq.${spec.ban_status}&select=user_id`, 1);
  }
  await check("account incomplete profile (seed, not legacy, no name, consent on record, no city or bio)", `profiles?email=eq.${encodeURIComponent(OWNED.incomplete.email)}&is_seed=eq.true&avatar_url=is.null&full_name=is.null&terms_accepted_at=not.is.null&date_of_birth=not.is.null&location=is.null&bio=is.null&is_legacy_user=eq.false&select=user_id`, 1);
  // By (user_id, role), not by the seed id: a role granted at another id is
  // kept by --apply (dropRowsHeldByAnotherWriter) and is still the admin role.
  const adminAccount = await profileByEmail(OWNED.admin.email);
  await check("account admin role (seed)", `user_roles?user_id=eq.${adminAccount?.user_id ?? "00000000-0000-0000-0000-000000000000"}&role=eq.admin&select=id`, 1);
  await check("account without Stripe (seed)", `profiles?is_seed=eq.true&stripe_account_id=is.null&select=user_id`, 1);
  // No "account with Stripe (seed)" row: Stripe is LIVE, a sandbox Connect id is
  // unusable under the live key (#1582), and the owner decided 2026-09-30 that
  // test accounts carry no live payout account before launch.
  await check("IDV not verified (seed)", `profiles?is_seed=eq.true&idv_status=neq.verified&select=user_id`, 1);
  if (heavy) {
    await check("heavy: jobs posted", `jobs?customer_id=eq.${heavy.user_id}&select=id`, 100);
    await check("heavy: applicants on one job", `applications?job_id=eq.${sid("job:heavy-big")}&select=id`, 40);
    await check("heavy: thread messages", `messages?job_id=eq.${sid("job:heavy-big")}&select=id`, 200);
    await check("heavy: 1000-char bio", `profiles?user_id=eq.${heavy.user_id}&bio=like.*${encodeURIComponent("Acadiana")}*&select=user_id`, 1);
  } else {
    rows.push({ state: "heavy account", n: 0, min: 1, ok: false, source: "prod-seed", err: "not created" });
  }
  await check("group job (is_seed, is_group_job, 3 slots)", `jobs?id=eq.${sid("job:group")}&is_seed=eq.true&is_group_job=eq.true&helpers_needed=eq.3&select=id`, 1);
  await check("group job roster (2 of 3 slots, accepted)", `group_job_helpers?job_id=eq.${sid("job:group")}&status=eq.accepted&select=id`, 2);

  // Nothing this script created is visible to an anonymous visitor.
  const anonHeaders = { apikey: ANON, Authorization: `Bearer ${ANON}` };
  const created = [sid("job:poster-open"), sid("job:helper-posts"), sid("job:pets"), sid("job:heavy-big"), sid("job:group"), ...Array.from({ length: 110 }, (_, i) => sid(`job:heavy-${i}`))];
  let leaked = 0;
  let leakErr = "";
  for (let i = 0; i < created.length; i += 50) {
    const r = await fetch(`${BASE}/rest/v1/open_jobs_browse?id=${inList(created.slice(i, i + 50))}&select=id`, { headers: anonHeaders });
    // A failed read used to count as `[]` — zero leaked, row "ok" (Q52).
    if (!r.ok) { leakErr = `anon read HTTP ${r.status} — NOT checked`; continue; }
    leaked += (await r.json()).length;
  }
  rows.push({ state: "seed-script jobs visible to anon browse", n: leaked, min: 0, ok: !leakErr && leaked === 0, source: "anon open_jobs_browse", err: leakErr });

  const w = Math.max(...rows.map((r) => r.state.length));
  console.log(`\n${"state".padEnd(w)}  count  min  ok   source`);
  for (const r of rows) {
    const status = r.ok ? (r.expectedUnseeded ? "UNS" : "yes") : "NO ";
    console.log(`${r.state.padEnd(w)}  ${String(r.n).padStart(5)}  ${String(r.min).padStart(3)}  ${status}  ${r.source}${r.err ? `  (${r.err})` : ""}`);
  }
  console.log("\nNot produced, by design:");
  for (const [what, why] of HONEST_GAPS) console.log(`  - ${what}: ${why}`);
  const unseeded = rows.filter((r) => r.expectedUnseeded);
  const gaps = rows.filter((r) => !r.ok);
  console.log(
    `\n${rows.length - gaps.length}/${rows.length} states present` +
      `${unseeded.length ? ` (${unseeded.length} expected-unseeded: live-Stripe money states, owner decision 2026-10-02: never complete a live payment to seed)` : ""}.`,
  );
  return gaps.length === 0;
}

try {
  if (MODE === "--apply") await apply();
  if (MODE === "--avatar") await ensureHelperAvatar(await requireSeed(HELPER.email));
  if (MODE === "--teardown") await teardown();
  if (MODE === "--group-job") await groupJobOnly();
  if (MODE === "--verify") process.exit((await verify()) ? 0 : 1);
} catch (e) {
  console.error(`prod-seed ${MODE} failed: ${e.message}${e.cause ? ` (${e.cause.code ?? e.cause.message})` : ""}`);
  process.exit(1);
}
