/**
 * The REAL edge functions (supabase/functions/<name>/index.ts, unedited) running against a PGlite database, for proofs
 * that follow money across both halves: the function decides and calls Stripe, the database refuses or accepts.
 *
 *   const edge = await edgeOnPglite(db);
 *   await edge.call("process-scheduled-payouts");                          // as a cron
 *   await edge.call("create-payment", { as: USER_ID, body: { action: "release", jobId } });
 *   edge.stripe.transfers                                                  // what would have moved
 *
 * How: Node strips the types; two bare imports are redirected (the Stripe SDK to `FakeStripe` below, supabase-js to the
 * installed package); `Deno` is a small stub; and `fetch` answers PostgREST's own URLs from PGlite, under the caller's
 * role and JWT, so grants, RLS and every trigger decide exactly as they do for the app. NOTHING LEAVES THIS PROCESS: any
 * other address is recorded in `edge.outside` and answered 200 with an empty body (Slack, push, email).
 *
 * A PostgREST feature this file does not speak throws, so a proof never passes on a read it quietly got wrong.
 * Imported only by the hand-run proofs in this folder's parent, never by vitest.
 */
import { registerHooks } from "node:module";
import { Buffer } from "node:buffer";

const FUNCTIONS = new URL("../../../../supabase/functions/", import.meta.url);
const URL_BASE = "http://pglite.invalid";
const SERVICE = "service-key";
const ANON = "anon-key";
const CRON = "cron-secret";
const lit = (v) => `'${String(v).replace(/'/g, "''")}'`;
const ident = (v) => { if (!/^[a-z_][a-z0-9_]*$/i.test(v)) throw new Error(`edgeOnPglite: not a column name: ${v}`); return `"${v}"`; };

/** `a.eq.1,and(b.is.true,c.in.(x,y))` into its top-level parts. */
function splitTop(s) {
  const out = []; let depth = 0, quoted = false, cur = "";
  for (const c of s) {
    if (c === '"') quoted = !quoted;
    if (!quoted && c === "(") depth++;
    if (!quoted && c === ")") depth--;
    if (!quoted && c === "," && depth === 0) { out.push(cur); cur = ""; } else cur += c;
  }
  if (cur) out.push(cur);
  return out;
}
const unquote = (v) => (/^".*"$/s.test(v) ? v.slice(1, -1).replace(/\\(.)/g, "$1") : v);
const OPS = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=", like: "LIKE", ilike: "ILIKE" };
function condition(col, expr) {
  if (expr.startsWith("not.")) return `NOT (${condition(col, expr.slice(4))})`;
  const dot = expr.indexOf("."); const op = expr.slice(0, dot); const val = expr.slice(dot + 1);
  if (op === "is") {
    if (!["null", "true", "false"].includes(val)) throw new Error(`edgeOnPglite: is.${val}`);
    return `${ident(col)} IS ${val.toUpperCase()}`;
  }
  if (op === "in") {
    const items = splitTop(val.slice(1, -1)).map(unquote);
    return items.length ? `${ident(col)} IN (${items.map(lit).join(",")})` : "false";
  }
  if (!OPS[op]) throw new Error(`edgeOnPglite: filter "${op}" is not spoken here`);
  const v = op.endsWith("like") ? unquote(val).replace(/\*/g, "%") : unquote(val);
  return `${ident(col)} ${OPS[op]} ${lit(v)}`;
}
function tree(part) {
  const group = /^(not\.)?(and|or)\((.*)\)$/s.exec(part);
  if (group) return `${group[1] ? "NOT " : ""}(${splitTop(group[3]).map(tree).join(group[2] === "and" ? " AND " : " OR ")})`;
  const dot = part.indexOf(".");
  return condition(part.slice(0, dot), part.slice(dot + 1));
}
const NOT_FILTERS = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
function where(params) {
  const parts = [];
  for (const [k, v] of params) {
    if (NOT_FILTERS.has(k)) continue;
    parts.push(k === "or" || k === "and" ? tree(`${k}${v}`) : condition(k, v));
  }
  return parts.length ? ` WHERE ${parts.join(" AND ")}` : "";
}
function columns(select) {
  if (!select || select === "*") return "*";
  return splitTop(select).map((c) => {
    if (c === "*") return "*";
    if (/[(!]/.test(c)) throw new Error(`edgeOnPglite: embedded select "${c}" is not spoken here`);
    const [alias, name] = c.includes(":") ? c.split(":") : [null, c];
    return alias ? `${ident(name)} AS ${ident(alias)}` : ident(name);
  }).join(", ");
}
const orderBy = (o) => (o ? ` ORDER BY ${o.split(",").map((p) => { const [c, dir, nulls] = p.split("."); return `${ident(c)}${dir === "desc" ? " DESC" : ""}${nulls ? ` NULLS ${nulls === "nullsfirst" ? "FIRST" : "LAST"}` : ""}`; }).join(", ")}` : "");

/** Money that only pretends: every charge, transfer and refund a function asks for is kept here, by id. */
export class FakeStripe {
  intents = new Map(); transfers = []; refunds = []; declineNext = null; unpayable = new Set(); keys = new Map(); n = 0;
  id(p) { return `${p}_proof${++this.n}`; }
  /** Stripe's own promise: one idempotency key, one object. */
  once(opts, make) {
    const key = opts?.idempotencyKey;
    if (key && this.keys.has(key)) return this.keys.get(key);
    const made = make(); if (key) this.keys.set(key, made); return made;
  }
  charge(amount, extra = {}) {
    const id = extra.id ?? this.id("pi");
    const pi = { id, object: "payment_intent", status: "succeeded", livemode: true, amount, amount_received: amount, created: Math.floor(Date.now() / 1000), currency: "usd", metadata: {}, latest_charge: { id: `ch_${id}`, payment_method_details: { type: "card" }, balance_transaction: { fee: Math.round(amount * 0.029) + 30 } }, ...extra };
    this.intents.set(id, pi); return pi;
  }
  client() {
    const s = this;
    const list = (data) => Promise.resolve({ object: "list", data, has_more: false });
    const api = {
      paymentIntents: {
        retrieve: async (id) => { const pi = s.intents.get(id); if (!pi) throw Object.assign(new Error(`No such payment_intent: '${id}'`), { type: "StripeInvalidRequestError", code: "resource_missing" }); return pi; },
        create: async (params, opts) => {
          if (s.declineNext) { const e = s.declineNext; s.declineNext = null; throw e; }
          return s.once(opts, () => s.charge(params.amount, { customer: params.customer, payment_method: params.payment_method, metadata: params.metadata ?? {} }));
        },
        list: ({ customer } = {}) => list([...s.intents.values()].filter((p) => !customer || p.customer === customer)),
        update: async (id, patch) => { const pi = s.intents.get(id); Object.assign(pi.metadata, patch.metadata ?? {}); return pi; },
      },
      transfers: {
        create: async (params, opts) => s.once(opts, () => { const t = { id: s.id("tr"), object: "transfer", amount_reversed: 0, ...params, idempotencyKey: opts?.idempotencyKey }; s.transfers.push(t); return t; }),
        list: ({ destination, transfer_group } = {}) => list(s.transfers.filter((t) => (!destination || t.destination === destination) && (!transfer_group || t.transfer_group === transfer_group))),
      },
      refunds: {
        create: async (params, opts) => s.once(opts, () => { const pi = s.intents.get(params.payment_intent); const r = { id: s.id("re"), object: "refund", status: "succeeded", currency: "usd", metadata: {}, ...params, amount: params.amount ?? pi.amount }; s.refunds.push(r); return r; }),
        list: ({ payment_intent } = {}) => list(s.refunds.filter((r) => !payment_intent || r.payment_intent === payment_intent)),
      },
      accounts: { retrieve: async (id) => { const ok = !s.unpayable.has(id); return { id, payouts_enabled: ok, charges_enabled: ok, capabilities: { transfers: ok ? "active" : "inactive" }, requirements: { disabled_reason: null } }; } },
      customers: { retrieve: async (id) => ({ id, metadata: {}, invoice_settings: { default_payment_method: null } }) },
      disputes: { list: () => list([]) },
      checkout: { sessions: { list: () => list([]) } },
    };
    const strict = (o, path) => new Proxy(o, { get: (t, k) => { if (typeof k === "symbol" || k === "then") return undefined; if (!(k in t)) throw new Error(`FakeStripe: ${path}${k} is not faked; add it before trusting this proof`); return typeof t[k] === "object" ? strict(t[k], `${path}${k}.`) : t[k]; } });
    return strict(api, "");
  }
}

export async function edgeOnPglite(db, { env = {} } = {}) {
  const stripe = new FakeStripe();
  const outside = [];
  const handlers = {};
  let loading = null;
  const vars = { SUPABASE_URL: URL_BASE, SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE, CRON_SECRET: CRON, STRIPE_SECRET_KEY: "sk_live_not_a_key", ...env };
  globalThis.Deno = { env: { get: (k) => vars[k] }, serve: (h) => { handlers[loading] = h; } };
  globalThis.__lhProofStripe = class { constructor() { return stripe.client(); } static createFetchHttpClient() { return {}; } };

  const supabaseJs = import.meta.resolve("@supabase/supabase-js");
  registerHooks({
    resolve(specifier, context, next) {
      if (/^https:\/\/esm\.sh\/stripe@/.test(specifier)) return { url: "data:text/javascript,export default globalThis.__lhProofStripe", shortCircuit: true, format: "module" };
      if (/^(npm:|https:\/\/esm\.sh\/)@supabase\/supabase-js@/.test(specifier)) return { url: supabaseJs, shortCircuit: true };
      return next(specifier, context);
    },
  });

  /** One PostgREST request, in its own transaction, as the role its key or token names. */
  async function rest(req, url) {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    const sub = token.startsWith("h.") ? JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).sub : null;
    const role = token === SERVICE ? "service_role" : sub ? "authenticated" : "anon";
    const prefer = req.headers.get("prefer") ?? "";
    const target = decodeURIComponent(url.pathname.replace("/rest/v1/", ""));
    const params = [...url.searchParams];
    const get = (k) => url.searchParams.get(k);
    const body = req.method === "GET" || req.method === "HEAD" ? null : await req.text();
    const answer = async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${role}`);
      await tx.query("SELECT set_config('request.jwt.claim.role', $1, true), set_config('request.jwt.claim.sub', $2, true), set_config('request.jwt.claims', $3, true)", [role, sub ?? "", JSON.stringify({ role, ...(sub ? { sub, aal: "aal1" } : {}) })]);
      const json = async (sql, p) => JSON.parse((await tx.query(sql, p)).rows[0].j);
      if (target.startsWith("rpc/")) {
        const name = target.slice(4); const args = JSON.parse(body || "{}"); const keys = Object.keys(args);
        const fns = (await tx.query(`SELECT p.proretset, t.typtype, p.prorettype = 'record'::regtype AS rec, p.proargnames, p.proargmodes,
            ARRAY(SELECT format_type(x, NULL) FROM unnest(p.proargtypes) WITH ORDINALITY u(x, o) ORDER BY o) AS types, p.pronargdefaults
          FROM pg_proc p JOIN pg_type t ON t.oid = p.prorettype WHERE p.pronamespace = 'public'::regnamespace AND p.proname = $1`, [name])).rows;
        const fn = fns.find((f) => { const names = (f.proargnames ?? []).slice(0, f.types.length); return keys.every((k) => names.includes(k)) && names.filter((a) => !keys.includes(a)).length <= f.pronargdefaults; });
        if (!fn) return { status: 404, data: { code: "PGRST202", message: `no function public.${name}(${keys.join(", ")})` } };
        const values = keys.map((k) => { const v = args[k]; return v !== null && typeof v === "object" && !Array.isArray(v) ? JSON.stringify(v) : v; });
        const call = `public.${ident(name)}(${keys.map((k, i) => `${ident(k)} => $${i + 1}::${fn.types[fn.proargnames.indexOf(k)]}`).join(", ")})`;
        const table = fn.rec || fn.typtype === "c";
        const sql = fn.proretset ? `SELECT coalesce(json_agg(${table ? "row_to_json(t)" : "t.r"}), '[]')::text AS j FROM ${table ? `${call} t` : `(SELECT ${call} AS r) t`}` : `SELECT coalesce(to_json(${call})::text, 'null') AS j`;
        return { status: 200, data: await json(sql, values) };
      }
      const t = `public.${ident(target)}`;
      if (req.method === "GET" || req.method === "HEAD") {
        const page = `${orderBy(get("order"))}${get("limit") ? ` LIMIT ${Number(get("limit"))}` : ""}${get("offset") ? ` OFFSET ${Number(get("offset"))}` : ""}`;
        const count = /count=/.test(prefer) ? Number((await tx.query(`SELECT count(*)::int AS n FROM ${t}${where(params)}`)).rows[0].n) : null;
        const data = await json(`SELECT coalesce(json_agg(q), '[]')::text AS j FROM (SELECT ${columns(get("select"))} FROM ${t}${where(params)}${page}) q`);
        return { status: 200, data, count };
      }
      const back = /return=representation/.test(prefer);
      const returning = ` RETURNING ${back ? columns(get("select")) : "1 AS done"}`;
      let sql, p = [];
      if (req.method === "DELETE") sql = `DELETE FROM ${t}${where(params)}${returning}`;
      else if (req.method === "PATCH") {
        const cols = Object.keys(JSON.parse(body)).map(ident).join(", ");
        sql = `UPDATE ${t} SET (${cols}) = ROW(${cols.split(", ").map((c) => `(SELECT r.${c} FROM json_populate_record(NULL::${t}, $1) r)`).join(", ")})${where(params)}${returning}`; p = [body];
      } else if (req.method === "POST") {
        const parsed = JSON.parse(body); const rows = Array.isArray(parsed) ? parsed : [parsed];
        const names = [...new Set(rows.flatMap((r) => Object.keys(r)))]; const cols = names.map(ident).join(", ");
        const conflict = get("on_conflict") ? `(${get("on_conflict").split(",").map(ident).join(", ")})` : "";
        const upsert = /resolution=merge-duplicates/.test(prefer) ? ` ON CONFLICT ${conflict} DO UPDATE SET ${names.map((c) => `${ident(c)} = EXCLUDED.${ident(c)}`).join(", ")}`
          : /resolution=ignore-duplicates/.test(prefer) ? ` ON CONFLICT ${conflict} DO NOTHING` : "";
        sql = `INSERT INTO ${t} (${cols}) SELECT ${cols} FROM json_populate_recordset(NULL::${t}, $1)${upsert}${returning}`; p = [JSON.stringify(rows)];
      } else throw new Error(`edgeOnPglite: ${req.method} ${target}`);
      const data = await json(`WITH done AS (${sql}) SELECT coalesce(json_agg(done), '[]')::text AS j FROM done`, p);
      return { status: req.method === "POST" ? 201 : 200, data: back ? data : null };
    };
    try {
      const { status, data, count = null } = await db.transaction(answer);
      if (/vnd\.pgrst\.object/.test(req.headers.get("accept") ?? "") && Array.isArray(data)) {
        if (data.length !== 1) return Response.json({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${data.length} rows`, hint: null }, { status: 406 });
        return Response.json(data[0], { status });
      }
      const headers = count === null ? {} : { "content-range": `${count ? `0-${count - 1}` : "*"}/${count}` };
      if (req.method === "HEAD") return new Response(null, { status, headers });
      return data === null && !target.startsWith("rpc/") ? new Response(null, { status: 204 }) : Response.json(data, { status, headers });
    } catch (e) {
      if (!e.code) throw e;
      return Response.json({ code: e.code, message: e.message, details: e.detail ?? null, hint: e.hint ?? null }, { status: e.code === "42501" ? 403 : e.code === "23505" ? 409 : 400 });
    }
  }

  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init); const url = new URL(req.url);
    if (url.origin === URL_BASE && url.pathname.startsWith("/rest/v1/")) return rest(req, url);
    if (url.origin === URL_BASE && url.pathname === "/auth/v1/user") {
      const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
      const { sub } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
      const u = (await db.query("SELECT id, email, email_confirmed_at::text FROM auth.users WHERE id = $1", [sub])).rows[0];
      return u ? Response.json({ ...u, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, factors: [] }) : Response.json({ message: "no user" }, { status: 401 });
    }
    outside.push({ url: req.url, body: await req.text() });
    return Response.json({});
  };

  /** Calls one function: as a member (`as`), or as the cron that holds the secret. */
  async function call(name, { as, body = {}, query = "" } = {}) {
    if (!handlers[name]) { loading = name; await load(`${name}/index.ts`); }
    const token = as ? `h.${Buffer.from(JSON.stringify({ sub: as, role: "authenticated", aal: "aal1" })).toString("base64url")}.s` : CRON;
    const res = await handlers[name](new Request(`${URL_BASE}/functions/v1/${name}${query}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) }), {});
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* a plain-text answer stays in `text` */ }
    return { status: res.status, body: json, text };
  }
  /** A module under supabase/functions (a webhook handler, say), and the service client to hand it. */
  const load = (path) => import(new URL(path, FUNCTIONS).href);
  const { createClient } = await import(supabaseJs);
  return { call, stripe, outside, load, admin: createClient(URL_BASE, SERVICE), stripeClient: stripe.client() };
}
