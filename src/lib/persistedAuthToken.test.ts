// The marketing routes decide whether to download the Supabase chunk (and
// whether to hold the first paint) off this one predicate, so its exact
// contract is pinned here rather than left to inspection. Getting `false`
// wrong costs a signed-in user their redirect; getting `true` wrong costs
// every guest ~53 KiB gzipped on the landing page's LCP path.

import { readFileSync } from "node:fs";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { hasPersistedAuthToken } from "./persistedAuthToken";

/** What supabase-js keeps: the session as JSON. */
const SESSION = '{"access_token":"x","refresh_token":"r1","expires_at":1}';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

describe("hasPersistedAuthToken", () => {
  it("is false on an empty store (a first-time guest)", () => {
    expect(hasPersistedAuthToken()).toBe(false);
  });

  it("is true when a supabase v2 auth token is persisted", () => {
    localStorage.setItem("sb-fncmgoasalhdgfwzhsqa-auth-token", SESSION);
    expect(hasPersistedAuthToken()).toBe(true);
  });

  it("matches the key SHAPE, not a hardcoded project ref", () => {
    localStorage.setItem("sb-someotherproject-auth-token", SESSION);
    expect(hasPersistedAuthToken()).toBe(true);
  });

  it("ignores unrelated app keys (guests carry plenty of these)", () => {
    localStorage.setItem("helpr_cpp_variant", "poster");
    localStorage.setItem("theme", "dark");
    localStorage.setItem("activity:dismissed:posted", "[]");
    expect(hasPersistedAuthToken()).toBe(false);
  });

  it("ignores near-miss keys — sb- prefix without the -auth-token suffix", () => {
    localStorage.setItem("sb-fncmgoasalhdgfwzhsqa-something-else", SESSION);
    expect(hasPersistedAuthToken()).toBe(false);
  });

  it("ignores near-miss keys — -auth-token suffix without the sb- prefix", () => {
    localStorage.setItem("legacy-auth-token", SESSION);
    expect(hasPersistedAuthToken()).toBe(false);
  });

  it("finds the token even when other keys are stored around it", () => {
    localStorage.setItem("theme", "dark");
    localStorage.setItem("sb-fncmgoasalhdgfwzhsqa-auth-token", SESSION);
    localStorage.setItem("helpr_cpp_variant", "helper");
    expect(hasPersistedAuthToken()).toBe(true);
  });

  // FTU-0061 (audit 12-25): the owner of a dead entry saw the outline of Home before the landing page.
  const DEAD = ["", "null", "{}", '{"access_token":"x"}', '{"access_token":"x","refresh_token":""}', '{"access_token":"x","refresh_token":"r', "[object Object]"];
  it.each(DEAD)("a stored entry that can never sign anyone in is a guest: %s", (value) => {
    localStorage.setItem("sb-fncmgoasalhdgfwzhsqa-auth-token", value);
    expect(hasPersistedAuthToken()).toBe(false);
  });

  it("an EXPIRED session is still a maybe: it can often be renewed", () => {
    localStorage.setItem("sb-fncmgoasalhdgfwzhsqa-auth-token", SESSION); // expires_at: 1970
    expect(hasPersistedAuthToken()).toBe(true);
  });

  it("index.html's shell scripts ask for the same refresh token before they draw a guest's or a member's first screen", () => {
    const html = readFileSync("index.html", "utf8");
    const probes = html.split("\n").filter((l) => /^if \((?:k &&|key\.|name\.)/.test(l.trim()) && /-auth-token(?:"|\$)/.test(l) && /(?:return;|stored = true;)$/.test(l.trim()));
    expect(probes).toHaveLength(4);
    for (const line of probes) expect(line).toContain('/"refresh_token"\\s*:\\s*"[^"]/.test(localStorage.getItem(');
  });

  it("returns false (never throws) when storage access is blocked", () => {
    const original = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new Error("SecurityError: storage is disabled");
      },
    });
    try {
      expect(hasPersistedAuthToken()).toBe(false);
    } finally {
      if (original) Object.defineProperty(window, "localStorage", original);
    }
  });
});

// The key SHAPE is the whole contract. Matching any key at all would make
// every guest carrying a theme or dismissal key look signed-in, putting the
// ~53 KiB Supabase chunk back on the landing page's LCP path — the exact
// regression this file exists to prevent.
// @mutate src/lib/persistedAuthToken.ts | if (key && key.startsWith("sb-") && key.endsWith("-auth-token") && | if (key &&
// @mutate src/lib/persistedAuthToken.ts |  && COULD_BE_A_SESSION.test(localStorage.getItem(key) ?? "")) return true; | ) return true;
// @mutate index.html | k.slice(-11) === "-auth-token" && /"refresh_token"\s*:\s*"[^"]/.test(localStorage.getItem(k) \|\| "")) return; | k.slice(-11) === "-auth-token") return;
