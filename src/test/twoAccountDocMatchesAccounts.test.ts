/**
 * JOB-601: the two-account test doc listed accounts deleted months earlier and seven jobs that no longer existed.
 * Its ids must be the ones scripts/test-signin-link.mjs signs in with.
 *
 * @mutate docs/TWO_ACCOUNT_E2E_TEST_PROMPT.md | `83e390e0-da42-4324-bae3-fb947ba2b439` | `e977a30f-7065-4e75-8498-dba435ac2044`
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const doc = read("docs/TWO_ACCOUNT_E2E_TEST_PROMPT.md");
const script = read("scripts/test-signin-link.mjs");
const block = script.slice(script.indexOf("export const ACCOUNTS = {"), script.indexOf("const ALLOWED_EMAILS"));

describe("docs/TWO_ACCOUNT_E2E_TEST_PROMPT.md names the live test accounts", () => {
  const pinned = [...block.matchAll(/email: "([^"]+)",[^}]*?userId: "([0-9a-f-]{36})"/g)].map((m) => [m[1], m[2]]);

  it("reads the four pinned accounts", () => expect(pinned).toHaveLength(4));

  it.each(pinned)("%s sits in a row with its pinned id", (email, id) => {
    const row = doc.split("\n").find((l) => l.startsWith("|") && l.includes(`\`${email}\``));
    expect(row).toContain(`\`${id}\``);
  });

  it("names no other full account id", () => {
    const ids = new Set(pinned.map(([, id]) => id));
    expect((doc.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g) ?? []).filter((i) => !ids.has(i))).toEqual([]);
  });
});
