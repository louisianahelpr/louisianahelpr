/**
 * Finds every place a test / script / probe writes a NEW row into a table that
 * carries `is_seed` (docs/OPEN.md Q46), and says whether the writer sets the
 * flag. Shared by src/test/fixtureWritersSetIsSeed.test.ts; kept apart so the
 * scanner can be exercised on synthetic source as well as on the tree.
 *
 * A "site" is one of:
 *   rest       a POST to `/rest/v1/<table>` (request.post / api.post / fetch
 *              with method POST), or a wrapper called with a literal "POST"
 *              and a literal `<table>` path, or `upsert("<table>", …)` /
 *              `insert("<table>", …)` helpers;
 *   js         `.from("<table>").insert(` / `.upsert(`;
 *   sql        `INSERT INTO [public.]<table>` inside a string;
 *   account    anything that creates an auth user, because handle_new_user
 *              inserts the `profiles` row: POST `/auth/v1/admin/users`,
 *              `/auth/v1/signup`, `auth.admin.createUser(`, `auth.signUp(`,
 *              `INSERT INTO auth.users`.
 * A site is SET when `is_seed` appears (in code) in the call, or in an
 * initializer the call names (followed up to 4 levels: `upsert("jobs",
 * [...posterJobs])` → `posterJobs = … ({ ...jobBase })` → `jobBase = { …
 * is_seed: true }`). Otherwise it must carry a `seed-policy:` comment within
 * the 6 lines above it naming who marks the row (see the test for the words).
 */
import { blankComments } from "./blankNonCode";

export type SeedSite = {
  file: string;
  line: number;
  kind: "rest" | "js" | "sql" | "account";
  table: string;
  sets: boolean;
  policy: string | null;
};

/** The tables that carry is_seed. fixtureWritersSetIsSeed.test.ts derives the set from the migrations and fails when they differ. */
// deleted_jobs_log (Q1149) records a deleted job's seed flag; only its AFTER
// DELETE trigger writes it, so the scan finds no fixture writer to check.
// The Declutter trade tables (20261014210518) are seed at birth from either
// party's profile (trigger declutter_trade_rows_seed); only RPCs write them.
// Slice 4 (20261015042253): bookings, problems, payouts and reviews copy their
// order's flag at birth (trigger declutter_order_rows_seed).
// job_quote_requests (quotes, 20261015091114) carries is_seed. declutter_wanted
// (20261016053541) takes the poster's profile flag (trigger declutter_wanted_seed_from_poster).
// Slice 5 (20261017055505): helpr_tasks / helpr_task_payouts / the delivery rows
// copy their source's flag (written only by service RPCs and triggers); a
// Helpr's vehicle copies the Helpr's profile flag at birth.
// shops (Shops slice 1, 20261017061155): shops_save_my_shop copies the
// owner's profiles.is_seed at insert; no fixture writes it yet. shop_items and
// shop_cottage_sales (Shops slice 2, 20261017061157): trigger
// shop_rows_seed_from_owner copies the owner's flag at insert.
// shop_pickup_addresses (Shops M1b, 20261018210400) carries is_seed; only
// shops_save_my_pickup_address and service_role write it, no fixture yet.
// Shops M2 (20261018211820): shop_handovers and shop_payouts copy their order's
// flag at birth (trigger shop_money_rows_seed); only service RPCs write them.
// Shops M3 (20261019071055): shop_refunds and shop_hand_refunds copy their order's
// flag at birth (trigger shop_money_rows_seed); only service RPCs write them.
// job_helpr_fault_rulings (J4 Helpr at fault, 20261019015301) carries is_seed;
// only the admin ruling RPC writes it, no fixture yet.
// helpr_card_fee_debts (Q2245, 20261102072106) copies its series job's flag at birth inside
// bill_helpr_card_fee_debt (service role only), no fixture yet.
// shipments (Shipping S1, 20261020024605) copies its order's flag at birth (trigger
// shipments_from_order); only service-role edge functions write it, no fixture yet.
// shipping_quotes (Shipping S2, 20261030012052) carries is_seed from the buyer's cart lines; only the ship-rates
// edge function writes it (service role), no fixture yet.
// declutter_manager_payouts (manager mode, 20261101230509) copies its order's flag at birth (trigger
// trg_declutter_manager_payouts_seed -> declutter_order_rows_seed, 20261102162029); only declutter_complete_handover
// (service role) writes it, no fixture yet.
// helpr_task_reviews (delivery reviews, 20261211020000) copies its task's flag at birth (its own BEFORE INSERT trigger).
// helpr_task_tips (Declutter delivery tips, Q2453, 20261028014848) copies its task's flag at
// birth (trigger trg_helpr_task_tips_seed -> helpr_task_rows_seed); only the buyer's
// helpr_task_tip_start and service RPCs write it, no fixture yet.
// shop_reviews (Shops H9, 20261105230819) copies its order's flag at birth inside
// shops_leave_review (COALESCE(o.is_seed, false)); no fixture writes it yet.
// shop_custom_requests (Shops custom orders, 20261106202917) is seed from birth by trigger
// (trg_shop_custom_requests_seed: a test account on either side, or a test shop); no fixture writes it yet.
// shop_delivery_refunds (Shops Helpr delivery, 20261106194913) carries is_seed from its order; no fixture writes it yet.
// shop_item_files (20261108182917, digital downloads): its insert trigger copies is_seed from the file's item (NEW.is_seed := v_item.is_seed); no fixture writes it yet.
// shop_permits (20261110195956, shops paperwork queue): is_seed copied from the shop by shops_submit_permit; no fixture writes it yet.
// shop_refund_parts (SHO-301, 20261222200304) copies its order's flag at birth (trigger trg_shop_refund_parts_seed); only service RPCs write it.
export const SEED_TABLES = ["declutter_bookings", "declutter_bundle_requests", "declutter_cart_items", "declutter_delivery_dropoffs", "declutter_delivery_raises", "declutter_delivery_refunds", "declutter_items", "declutter_manager_payouts", "declutter_offers", "declutter_order_deliveries", "declutter_orders", "declutter_payouts", "declutter_problems", "declutter_refund_requests", "declutter_refunds", "declutter_reviews", "declutter_seller_deliveries", "declutter_seller_delivery", "declutter_seller_fee_debts", "declutter_swap_offers", "declutter_wanted", "deleted_jobs_log", "gift_price_alerts", "gift_wish_lists", "helpr_card_fee_debts", "helpr_task_payouts", "helpr_task_reviews", "helpr_task_tips", "helpr_tasks", "helpr_vehicles", "job_helpr_fault_rulings", "job_quote_requests", "jobs", "profiles", "sales_tax_adjustments", "secret_santa_groups", "shipments", "shipping_claim_payouts", "shipping_quotes", "shipping_return_labels", "shop_cottage_sales", "shop_custom_requests", "shop_delivery_refunds", "shop_hand_refunds", "shop_handovers", "shop_item_files", "shop_item_variants", "shop_items", "shop_order_delivery_addresses", "shop_order_lines", "shop_order_service_addresses", "shop_orders", "shop_payouts", "shop_permits", "shop_pickup_addresses", "shop_refund_parts", "shop_refunds", "shop_reviews", "shop_strikes", "shops", "wish_link_requests"];
const TABLES = SEED_TABLES.join("|");

/** Index of the `(` that encloses `pos` (innermost unclosed), or -1. */
function enclosingParen(code: string, pos: number): number {
  let depth = 0;
  for (let i = pos - 1; i >= 0; i--) {
    const c = code[i];
    if (c === ")" || c === "]" || c === "}") depth++;
    else if (c === "(" || c === "[" || c === "{") {
      if (depth === 0) {
        if (c === "(") return i;
        // a `{`/`[` we are inside of: keep walking outwards
        continue;
      }
      depth--;
    }
  }
  return -1;
}

/** Index just past the bracket that closes the one opened at `open`. */
function closeOf(code: string, open: number): number {
  const pairs: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
  const stack: string[] = [];
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (pairs[c]) stack.push(pairs[c]);
    else if (c === ")" || c === "]" || c === "}") {
      stack.pop();
      if (stack.length === 0) return i + 1;
    }
  }
  return code.length;
}

function calleeBefore(code: string, paren: number): string {
  const m = /([\w$.]+)\s*$/.exec(code.slice(Math.max(0, paren - 80), paren));
  return m ? m[1] : "";
}

const lineOf = (code: string, idx: number) => code.slice(0, idx).split("\n").length;

/** Initializer text of `const|let|var <id> =` in the file, to the end of the statement. */
function initializerOf(code: string, id: string): string | null {
  const name = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // `function <id>(…) { … }`: the whole declaration, to its closing brace.
  const fn = new RegExp(`\\bfunction\\s*\\*?\\s+${name}\\s*\\(`).exec(code);
  if (fn) {
    const body = code.indexOf("{", closeOf(code, fn.index + fn[0].length - 1));
    if (body >= 0) return code.slice(fn.index, closeOf(code, body));
  }
  // `const <id> =`, or a destructuring `const { a, <id> } = …` / `const [<id>] = …`
  const re = new RegExp(`\\b(?:const|let|var)\\s+(?:${name}\\b[^=]*|[{[][^=]*\\b${name}\\b[^=]*[}\\]]\\s*)=(?!=)`, "g");
  const m = re.exec(code);
  if (!m) return null;
  let i = m.index + m[0].length;
  const start = i;
  let depth = 0;
  for (; i < code.length; i++) {
    const c = code[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && (c === ";" || (c === "\n" && /[\w)\]}"'`]\s*$/.test(code.slice(start, i)) && !/^\s*[.?:+\-*/|&]/.test(code.slice(i + 1, i + 40))))) break;
  }
  return code.slice(start, i);
}

/**
 * `is_seed` as a payload KEY with a value that is not `false` — not a read
 * (`p.is_seed`), a filter (`is_seed=eq.true`) or a refusal check.
 */
const IS_SEED_KEY = /["']?\bis_seed["']?\s*:\s*(?!false\b)/;
const IDENT = /\b[A-Za-z_$][\w$]*\b/g;
/** Ids and lookups (posterId, job_id, …) are never the payload; following them reads unrelated functions. */
const NOT_PAYLOAD = /(?:Id|_id|ID|Ids|_ids)$|^(?:id|await|async|const|let|return|new|JSON|Object|Array|String|Number|Date|Math|Promise|process|console)$/;

/** True when `is_seed` is set in `text` or in an initializer `text` names (depth ≤ 4). */
function mentionsIsSeed(code: string, text: string, depth = 4, seen = new Set<string>()): boolean {
  if (IS_SEED_KEY.test(text)) return true;
  if (depth === 0) return false;
  for (const id of new Set(text.match(IDENT) ?? [])) {
    if (seen.has(id) || NOT_PAYLOAD.test(id)) continue;
    seen.add(id);
    const init = initializerOf(code, id);
    if (init && mentionsIsSeed(code, init, depth - 1, seen)) return true;
  }
  return false;
}

/** The `seed-policy:` text in a comment within 6 lines above `line` (1-based), if any. */
function policyNear(raw: string, line: number): string | null {
  const lines = raw.split("\n");
  for (let l = line - 1; l >= Math.max(0, line - 7); l--) {
    const m = /(?:\/\/|\*|#)\s*seed-policy:\s*(.+)$/.exec(lines[l] ?? "");
    if (m) return m[1].trim();
  }
  return null;
}

export function scanSeedWriters(file: string, raw: string): SeedSite[] {
  const isShell = file.endsWith(".sh");
  // Shell has `#` comments; the JS scanner would read them as code. Blank them
  // line by line (a `#` that opens a line, or follows whitespace).
  const code = isShell ? raw.replace(/(^|\s)#.*$/gm, (_m, p1: string) => p1) : blankComments(raw);
  // PGlite probes write to an in-process database, never prod.
  if (/@electric-sql\/pglite/.test(code)) return [];
  const out: SeedSite[] = [];
  const seenAt = new Set<number>();
  const push = (kind: SeedSite["kind"], table: string, at: number, span: string) => {
    const line = lineOf(code, at);
    if (seenAt.has(line)) return;
    seenAt.add(line);
    // An auth-user payload cannot carry profiles.is_seed (GoTrue does not
    // write that table), so an account site always needs a declared policy.
    // SQL names the column in its column list; JS payloads name it as a key.
    const sets = kind === "sql" ? /\bis_seed\b/.test(span) : kind !== "account" && mentionsIsSeed(code, span);
    out.push({ file, line, kind, table, sets, policy: policyNear(raw, line) });
  };

  // rest: a literal `/rest/v1/<table>` URL inside a POST call.
  for (const m of code.matchAll(new RegExp(`/(rest/v1/(${TABLES})|auth/v1/admin/users|auth/v1/signup)(?![\\w/-])`, "g"))) {
    const at = m.index!;
    const table = m[2] ?? "profiles";
    const kind = m[2] ? "rest" : "account";
    if (isShell) {
      const ln = code.split("\n")[lineOf(code, at) - 1] ?? "";
      if (/-X\s*POST|--data|-d\s/.test(ln)) push(kind, table, at, ln);
      continue;
    }
    const open = enclosingParen(code, at);
    if (open < 0) continue;
    const span = code.slice(open, closeOf(code, open));
    const callee = calleeBefore(code, open);
    const isPost =
      /\.post$/i.test(callee) ||
      (/(^|\.)fetch$/.test(callee) && /\bmethod\s*:\s*["'`]POST["'`]/.test(span)) ||
      // Q1421 (2026-10-06): e2e service-role calls go through node fetch, srFetch(key, "POST", url, …) / srReq("POST", url, …).
      (/(^|\.)(srFetch|srReq)$/.test(callee) && /["'`]POST["'`]/.test(span));
    if (isPost) push(kind, table, open - callee.length, span);
  }

  // rest: a REST wrapper handed the table as a literal argument — srWrite(req,
  // "POST", "jobs", …), restAs(api, s, "post", "jobs?select=id", …),
  // rest("jobs", { method: "POST" }), upsert("jobs", rows) / insert("jobs", …).
  for (const m of code.matchAll(new RegExp(`["'\`](${TABLES})(?:\\?[^"'\`\\n]*)?["'\`]`, "g"))) {
    const open = enclosingParen(code, m.index!);
    if (open < 0) continue;
    const callee = calleeBefore(code, open);
    if (/(^|\.)(from|select|get|patch|delete|rpc|includes|has|push|add|set|test|match|startsWith|endsWith|mockTable|check|log|error|warn|info)$/.test(callee)) continue;
    const span = code.slice(open, closeOf(code, open));
    // the literal must be a top-level argument of this call, not text nested deeper
    if (enclosingParen(code, m.index!) !== open) continue;
    const post = /(?:^|[(,]\s*)["'`]post["'`]\s*[,)]/i.test(span) || /\bmethod\s*:\s*["'`]POST["'`]/.test(span);
    const helper = /(upsert|insert)\w*$/i.test(callee);
    if (post || helper) push("rest", m[1], open - callee.length, span);
  }

  // js: .from("<table>").insert( / .upsert(
  for (const m of code.matchAll(new RegExp(`\\.from\\(\\s*["'\`](${TABLES})["'\`]\\s*\\)\\s*\\.\\s*(insert|upsert)\\s*\\(`, "g"))) {
    const open = m.index! + m[0].length - 1;
    push("js", m[1], m.index!, code.slice(open, closeOf(code, open)));
  }
  for (const m of code.matchAll(/\bauth\s*\.\s*(?:admin\s*\.\s*createUser|signUp)\s*\(/g)) {
    const open = m.index! + m[0].length - 1;
    push("account", "profiles", m.index!, code.slice(open, closeOf(code, open)));
  }

  // sql: INSERT INTO [public.]<table> / auth.users inside a string.
  for (const m of code.matchAll(new RegExp(`INSERT\\s+INTO\\s+(?:(public)\\.)?(${TABLES})\\b|INSERT\\s+INTO\\s+auth\\.users\\b`, "gi"))) {
    const at = m.index!;
    const table = m[2]?.toLowerCase() ?? "profiles";
    const kind = m[2] ? "sql" : "account";
    // the statement: to the end of the enclosing string/call, bounded
    const open = enclosingParen(code, at);
    const span = open >= 0 ? code.slice(open, closeOf(code, open)) : code.slice(at, at + 600);
    push(kind, table, at, span);
  }
  return out.sort((a, b) => a.line - b.line);
}
