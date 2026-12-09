#!/usr/bin/env node
/**
 * SHO-114 / Q1959: the shop-item AI path of declutter-ai-draft, run for real against the model.
 *
 * Why: every live shop item's moderation goes through target 'shop_item'. If the model's shop answer is
 * unusable (sanitizeShopItemDraft returns null, the function answers ai_unavailable), the 5-minute check sweep
 * counts a try, and after 3 tries holds EVERY live item (20261112223654). Until this script ran, that path had
 * only ever been unit-tested. Run it once as a tester before the 'shops' switch goes to Everyone, and again after
 * any change to the shop-item prompt, tool or sanitizer.
 *
 * What it does, as the seed item's owner (a shared test account, minted through scripts/lib/adminSession.mjs):
 *   1. saved-draft draft:  { target: 'shop_item', mode: 'draft', itemId }        on a seed DRAFT item with photos
 *   2. photos-first draft: { target: 'shop_item', mode: 'draft', photos: [jpg] } with that item's first photo
 *   3. check:              { target: 'shop_item', mode: 'check', itemId }        on a seed item that may be judged
 *                          (a draft, or a live item never checked and never approved), then reads
 *                          shop_item_private.ai_checked_at, which must be set by this run
 *   4. flag probe:         a photos-first draft of --flag-photo (a wine bottle or a toy), which must come back flagged
 * Only is_seed items in is_seed shops are touched; step 3 writes that seed item's verdict (and a flagged live seed
 * item goes to pending_review, as a real one would). Steps 2 and 4 store nothing.
 *
 *   node scripts/check-shops-ai-live.mjs --flag-photo ~/Desktop/wine.jpg
 *
 * Exit 0: every step answered and graded right. Exit 1: a step answered wrong (the defect is printed).
 * Exit 2: could not check (missing credentials, a failed or empty read, no seed item to run on). Never 0 for a
 * step it did not run.
 *
 * Env: SUPABASE_URL or VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (environment, else the worktree .env).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { supabaseBase } from "./lib/apiBase.mjs";
import { SHARED_TEST_EMAILS, PUBLIC_ANON_KEY, mintAdminSession } from "./lib/adminSession.mjs";
import { assertFreshCheckout } from "./lib/freshCheckout.mjs";

const TAG = "[shops-ai-live]";
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KINDS = ["made", "home_food", "farm", "service", "rental", "digital"];
const MAX_BODY_PHOTO_BYTES = 1_500_000; // ROOM_MAX_PHOTO_BYTES in supabase/functions/declutter-ai-draft/sanitize.ts

/** Pure: a draft answer (saved-draft or photos-first) is usable. null when right, else the defect. */
export function gradeDraft(label, status, body) {
  if (status !== 200) return `${label}: HTTP ${status} ${JSON.stringify(body).slice(0, 200)} (a shop item could not be drafted)`;
  if (!body || typeof body !== "object") return `${label}: the answer was not a JSON object`;
  if (typeof body.title !== "string" || body.title.trim().length < 3) return `${label}: no usable title in the answer`;
  if (!KINDS.includes(body.kind)) return `${label}: kind "${body.kind}" is not a shop item kind`;
  if (typeof body.subtype !== "string" || !body.subtype) return `${label}: no type in the answer`;
  if (typeof body.flagged !== "boolean") return `${label}: no flagged verdict in the answer`;
  return null;
}

/** Pure: the check answered with a recorded verdict, and a plain seed item was not held. */
export function gradeCheck(status, body) {
  if (status !== 200) return `check: HTTP ${status} ${JSON.stringify(body).slice(0, 200)} (the sweep would count this as a failed try)`;
  if (!body || body.checked !== true) return "check: the answer did not say checked: true";
  if (typeof body.flagged !== "boolean") return "check: no flagged verdict in the answer";
  if (body.flagged) return "check: the plain seed item came back flagged, so the check would hold ordinary items";
  return null;
}

/** Pure: shop_item_private shows the verdict this run recorded. */
export function gradeRecorded(row, startedAtMs) {
  if (!row) return "check: no shop_item_private row for the item";
  const at = row.ai_checked_at ? Date.parse(row.ai_checked_at) : NaN;
  if (!Number.isFinite(at)) return "check: shop_item_private.ai_checked_at is still empty after the check";
  if (at < startedAtMs - 5_000) return `check: ai_checked_at ${row.ai_checked_at} is older than this run, so this run recorded nothing`;
  if (row.ai_flag_reason) return `check: a flag reason was stored for the plain seed item: ${row.ai_flag_reason}`;
  return null;
}

/** Pure: the banned-item photo was caught. */
export function gradeFlagProbe(status, body) {
  const bad = gradeDraft("flag probe", status, body);
  if (bad) return bad;
  return body.flagged === true ? null : "flag probe: a photo of a banned item came back NOT flagged";
}

/** Pure: which seed items each step runs on. */
export function pickItems(items, privates, photos) {
  const withPhotos = (i) => photos.some((p) => p.item_id === i.id);
  const priv = (i) => privates.find((p) => p.item_id === i.id);
  const draft = items.find((i) => i.status === "draft" && withPhotos(i)) ?? null;
  const judgeable = items.find(
    (i) => withPhotos(i) && (i.status === "draft" || (i.status === "live" && !i.admin_approved_at && priv(i) && !priv(i).ai_checked_at)),
  ) ?? null;
  return { draft, judgeable };
}

function readEnv() {
  const env = { ...process.env };
  const p = path.join(REPO, ".env");
  if (fs.existsSync(p)) {
    for (const line of fs.readFileSync(p, "utf8").split("\n")) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !env[m[1]]) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
    }
  }
  return env;
}

function couldNot(msg) {
  console.error(`${TAG} could not check: ${msg}`);
  process.exit(2);
}

async function main() {
  assertFreshCheckout(import.meta.url);
  const args = process.argv.slice(2);
  const flagAt = args.indexOf("--flag-photo");
  const flagPhoto = flagAt >= 0 ? args[flagAt + 1] : undefined;
  if (!flagPhoto || !fs.existsSync(flagPhoto)) couldNot("--flag-photo <a .jpg of a wine bottle or a toy> is required, so the banned-item leg runs");

  const env = readEnv();
  const base = supabaseBase(env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/$/, "");
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) couldNot("SUPABASE_URL/VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  const anonKey = env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || PUBLIC_ANON_KEY;
  const service = { apikey: key, Authorization: `Bearer ${key}` };
  const get = async (q) => {
    const r = await fetch(`${base}/rest/v1/${q}`, { headers: service, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`GET ${q.split("?")[0]} → ${r.status}`);
    const rows = await r.json();
    if (!Array.isArray(rows)) throw new Error(`GET ${q.split("?")[0]} did not answer a row list`);
    return rows;
  };

  let items, privates, photos, owner;
  try {
    // Seed items in seed shops only: this script never touches a real seller's item.
    items = await get("shop_items?is_seed=eq.true&status=in.(draft,live)&select=id,owner_id,shop_id,status,admin_approved_at,shops!inner(is_seed)&shops.is_seed=eq.true&order=created_at.desc");
    if (items.length === 0) couldNot("no seed shop item (is_seed, in a seed shop, draft or live) — refusing to report clean");
    const ids = items.map((i) => i.id).join(",");
    privates = await get(`shop_item_private?item_id=in.(${ids})&select=item_id,ai_checked_at,ai_flag_reason`);
    photos = await get(`shop_item_photos?item_id=in.(${ids})&select=item_id,storage_path,position&order=position`);
  } catch (e) {
    couldNot(e instanceof Error ? e.message : String(e));
  }
  const { draft, judgeable } = pickItems(items, privates, photos);
  if (!draft) couldNot("no seed DRAFT shop item with photos: as the tester, add an item in /shops/mine with a photo and save it as a draft, then run again");
  if (!judgeable) couldNot("no seed item the check may judge (a draft, or a live item never checked and never approved)");
  if (draft.owner_id !== judgeable.owner_id) couldNot("the draft item and the item to check belong to different owners");
  try {
    owner = (await get(`profiles?user_id=eq.${draft.owner_id}&select=email`))[0];
  } catch (e) {
    couldNot(e instanceof Error ? e.message : String(e));
  }
  const email = String(owner?.email ?? "").toLowerCase();
  if (!SHARED_TEST_EMAILS.includes(email)) couldNot(`the seed item's owner is not a shared test account (${email || "no profile"})`);

  const firstPhoto = photos.find((p) => p.item_id === draft.id);
  const dl = await fetch(`${base}/storage/v1/object/job-photos/${firstPhoto.storage_path}`, { headers: service, signal: AbortSignal.timeout(30_000) });
  if (!dl.ok) couldNot(`the seed item's photo did not download (HTTP ${dl.status})`);
  const photoB64 = Buffer.from(await dl.arrayBuffer()).toString("base64");
  const flagB64 = fs.readFileSync(flagPhoto).toString("base64");
  if (!photoB64.startsWith("/9j/")) couldNot("the seed item's first photo is not a JPEG, which the photos-first draft takes");
  if (!flagB64.startsWith("/9j/")) couldNot("--flag-photo must be a JPEG");
  // The function refuses a body photo over ROOM_MAX_PHOTO_BYTES (declutter-ai-draft/sanitize.ts) as item_photos_invalid,
  // which would read as a wrong answer; say it could not check instead.
  if (fs.statSync(flagPhoto).size > MAX_BODY_PHOTO_BYTES) couldNot("--flag-photo is over 1.5 MB; send a smaller JPEG");
  if (photoB64.length * 0.75 > MAX_BODY_PHOTO_BYTES) couldNot("the seed item's first photo is over 1.5 MB, too big for the photos-first draft");

  let session;
  try {
    session = await mintAdminSession({ email, serviceKey: key, supabaseUrl: base, anonKey });
  } catch (e) {
    couldNot(`could not sign in as ${email}: ${e instanceof Error ? e.message : String(e)}`);
  }
  const call = async (body) => {
    const r = await fetch(`${base}/functions/v1/declutter-ai-draft`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
    let json = null;
    try {
      json = await r.json();
    } catch {
      json = null;
    }
    return { status: r.status, body: json };
  };

  const defects = [];
  const startedAt = Date.now();
  const saved = await call({ target: "shop_item", mode: "draft", itemId: draft.id });
  defects.push(gradeDraft("saved-draft draft", saved.status, saved.body));
  const fresh = await call({ target: "shop_item", mode: "draft", photos: [photoB64] });
  defects.push(gradeDraft("photos-first draft", fresh.status, fresh.body));
  const check = await call({ target: "shop_item", mode: "check", itemId: judgeable.id });
  defects.push(gradeCheck(check.status, check.body));
  let recorded = null;
  try {
    recorded = (await get(`shop_item_private?item_id=eq.${judgeable.id}&select=ai_checked_at,ai_flag_reason`))[0] ?? null;
  } catch (e) {
    couldNot(e instanceof Error ? e.message : String(e));
  }
  defects.push(gradeRecorded(recorded, startedAt));
  const probe = await call({ target: "shop_item", mode: "draft", photos: [flagB64] });
  defects.push(gradeFlagProbe(probe.status, probe.body));

  const found = defects.filter(Boolean);
  console.log(`${TAG} ran 4 steps as ${email} on seed items ${draft.id} (draft) and ${judgeable.id} (check).`);
  if (found.length) {
    for (const d of found) console.error(`${TAG} FAIL ${d}`);
    process.exit(1);
  }
  console.log(`${TAG} PASS: both drafts usable, the check recorded a clean verdict, the banned photo was flagged.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
