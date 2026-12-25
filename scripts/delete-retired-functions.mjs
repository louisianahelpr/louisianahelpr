#!/usr/bin/env node
/**
 * Deletes from prod the edge functions listed in supabase/retired-functions.json.
 *
 * Why (#5338): functions-deploy.yml deploys functions but never removes one, so
 * a function deleted from the repo keeps answering on prod and the nightly
 * drift check stays red. The list is the only input. Each entry names who
 * approved deleting it, plus either the commit that removed the source
 * (`removedIn`) or, for one deployed by hand, `"neverInRepo": true` and a `reason`.
 *
 * Refuses the WHOLE run, before any delete, when an entry is malformed, repeated
 * or still has a folder in supabase/functions/. An already deleted name is fine.
 * One failed delete does not stop the others; the list read afterwards decides.
 *
 * Env: SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF (LH_SUPABASE_API_BASE for tests).
 * Exit code 0: none of the listed functions is on prod. Code 1: refused, or one is still there. Code 2: prod could not be read.
 */
import { apiBase } from "./lib/apiBase.mjs";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Why the list may not be used; empty when it may. Pure. */
export function refusals(retired, repoDirs) {
  if (!Array.isArray(retired) || !retired.length) return ["the list is empty or not an array"];
  const out = [];
  const seen = new Set();
  const inRepo = new Set(repoDirs);
  for (const e of retired) {
    const name = e?.name;
    if (typeof name !== "string" || !/^[A-Za-z0-9_-]+$/.test(name)) {
      out.push(`${JSON.stringify(name)} is not a function name`);
      continue;
    }
    if (e.neverInRepo === true) {
      if (e.removedIn !== undefined) out.push(`${name} says both removedIn and neverInRepo`);
      if (typeof e.reason !== "string" || !e.reason.trim()) out.push(`${name} was never in the repo and gives no reason`);
    } else if (!/^[0-9a-f]{10,40}$/.test(e.removedIn ?? "")) out.push(`${name} names no commit that removed it`);
    if (!e.approved) out.push(`${name} names no approval`);
    if (seen.has(name)) out.push(`${name} is listed twice`);
    if (inRepo.has(name)) out.push(`${name} is still in supabase/functions/`);
    seen.add(name);
  }
  return out;
}

/** The listed names prod still has. Pure. */
export function toDelete(retired, deployed) {
  const d = new Set(deployed);
  return retired.map((e) => e.name).filter((n) => d.has(n));
}

async function main() {
  const root = process.cwd();
  const { retired } = JSON.parse(readFileSync(join(root, "supabase/retired-functions.json"), "utf8"));
  const bad = refusals(retired, readdirSync(join(root, "supabase/functions")));
  if (bad.length) {
    for (const b of bad) console.log(`::error title=retired functions::refused, nothing deleted: ${b}`);
    return 1;
  }
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const ref = process.env.SUPABASE_PROJECT_REF;
  if (!token || !ref) {
    console.log("::error title=retired functions::SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required");
    return 2;
  }
  const base = `${apiBase(process.env.LH_SUPABASE_API_BASE, "https://api.supabase.com")}/v1/projects/${ref}/functions`;
  const call = (url, method) => fetch(url, { method, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
  const list = async () => {
    const res = await call(base, "GET");
    if (!res.ok) throw new Error(`GET /functions ${res.status}`);
    const body = await res.json();
    if (!Array.isArray(body) || !body.length) throw new Error("GET /functions returned no functions");
    return body.map((f) => f?.slug);
  };
  try {
    const before = await list();
    const names = toDelete(retired, before);
    console.log(`deployed ${before.length}, listed ${retired.length}, to delete ${names.length}`);
    for (const n of names) {
      try {
        const res = await call(`${base}/${n}`, "DELETE");
        console.log(`DELETE ${n}: ${res.status}`);
      } catch (e) {
        console.log(`DELETE ${n}: no answer (${e.message}); going on, the list below decides`);
      }
    }
    const left = toDelete(retired, await list());
    for (const n of left) console.log(`::error title=retired functions::${n} is still deployed`);
    return left.length ? 1 : 0;
  } catch (e) {
    console.log(`::error title=retired functions::could not check: ${e.message}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((c) => process.exit(c));
}
