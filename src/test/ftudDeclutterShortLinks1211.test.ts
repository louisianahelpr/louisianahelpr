/**
 * FTUD-200 (Declutter first-time-user audit 12-11): /sell, /garage-sale, /yard-sale, /marketplace and /buy all
 * answered 404. They now land on Declutter (Sell for /sell), on a cold load (vercel.json redirect, before any rewrite)
 * The app links nowhere to them (owner Q194: no redirect-only routes in App.tsx), so only the server answers them.
 * @mutate vercel.json |       "source": "/garage-sale", |       "source": "/garage-sales",
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..");
const ALIASES: [string, string][] = [
  ["/sell", "/declutter/sell"], ["/garage-sale", "/declutter"], ["/yard-sale", "/declutter"],
  ["/marketplace", "/declutter"], ["/buy", "/declutter"],
];
type Redirect = { source: string; destination: string; permanent?: boolean; has?: unknown };
const vercel = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")) as {
  redirects: Redirect[];
  rewrites: { source: string; destination: string }[];
};

describe("FTUD-200: Declutter short links", () => {
  it("reads the real redirect table", () => {
    expect(vercel.redirects.length).toBeGreaterThan(10);
  });
  it.each(ALIASES)("%s redirects to %s on the server", (path, to) => {
    const hit = vercel.redirects.filter((r) => r.source === path);
    expect(hit).toHaveLength(1);
    expect(hit[0].destination).toBe(to);
    expect(hit[0].permanent).toBe(false);
    // Redirects run before rewrites; no earlier catch-all redirect swallows the path.
    const at = vercel.redirects.findIndex((r) => r.source === path);
    expect(vercel.redirects.slice(0, at).filter((r) => !r.has && /[:(*]/.test(r.source) && path.startsWith(r.source.split(/[:(]/)[0]))).toEqual([]);
  });
});
