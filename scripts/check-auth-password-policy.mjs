#!/usr/bin/env node
/**
 * LIVE (HSU-01, docs/OPEN.md Q2917): Supabase Auth judges a new password by the same rule the sign-up page states.
 *
 * The page asks for length only (owner, FTU-1695: PASSWORD_MIN_LENGTH in src/pages/auth/signup/signupHelpers.ts). The
 * server's rule is a dashboard setting, so a password the page calls "Strong" can still be refused: on 2026-12-27 and
 * 2026-12-28 the auth logs held that refusal for a sign-up and for a password reset.
 *
 * READ ONLY: one GET of /v1/projects/{ref}/config/auth (password_min_length, password_required_characters).
 *
 * Usage: node scripts/check-auth-password-policy.mjs
 *   env SUPABASE_ACCESS_TOKEN + SUPABASE_PROJECT_REF (LH_SUPABASE_API_BASE: a loopback stub, tests only)
 * Exit status: zero when they agree, one when they disagree, two when it could not check.
 * Runs hourly in .github/workflows/prod-errors.yml (ledger job). Guard: src/test/passwordPolicyAgrees.test.ts.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { apiBase } from "./lib/apiBase.mjs";

const HELPERS = join(dirname(fileURLToPath(import.meta.url)), "../src/pages/auth/signup/signupHelpers.ts");

function couldNot(msg) {
  console.error(`::error::could not check the password rule: ${msg} — refusing to report clean`);
  process.exit(2);
}

const pageMin = Number(/export const PASSWORD_MIN_LENGTH = (\d+);/.exec(readFileSync(HELPERS, "utf8"))?.[1]);
if (!pageMin) couldNot("signupHelpers.ts states no PASSWORD_MIN_LENGTH");
if (!process.env.SUPABASE_ACCESS_TOKEN || !process.env.SUPABASE_PROJECT_REF) {
  couldNot("SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF are required");
}

let config;
try {
  const base = apiBase(process.env.LH_SUPABASE_API_BASE, "https://api.supabase.com");
  const res = await fetch(`${base}/v1/projects/${process.env.SUPABASE_PROJECT_REF}/config/auth`, {
    headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}` },
  });
  const text = await res.text();
  if (!res.ok) couldNot(`auth config: Management API ${res.status} ${text.slice(0, 200)}`);
  config = JSON.parse(text);
} catch (e) {
  couldNot(`auth config: ${e instanceof Error ? e.message : "request failed"}`);
}
if (typeof config?.password_min_length !== "number") couldNot("auth config has no password_min_length");
// Absent is not "none": an API that renamed the field must not read as agreement. "None" is null or "".
if (!("password_required_characters" in config)) couldNot("auth config has no password_required_characters");

const problems = [];
if (config.password_min_length !== pageMin) {
  problems.push(`the server asks for ${config.password_min_length} characters and the page for ${pageMin}`);
}
if (config.password_required_characters) {
  problems.push("the server also asks for certain kinds of characters, which the page does not (owner decision FTU-1695: length only)");
}
if (problems.length > 0) {
  console.log(`FAIL ${problems.join("; ")}`);
  console.error(
    `::error::sign-up and password reset refuse passwords the page calls Strong: ${problems.join("; ")}. ` +
      `Fix: Supabase dashboard, Authentication, Sign In / Providers, Email: minimum password length ${pageMin}, password requirements none (docs/OPEN.md Q2917).`,
  );
  process.exit(1);
}
console.log(`OK: the page and the server both ask for ${pageMin} characters and nothing else.`);
