#!/usr/bin/env node
/**
 * SEQ-01 (security audit 12-27): open every kind of link that carries a one-time token, as a person's browser, and
 * record every request the page makes. Fails if any of them holds the token.
 *
 *   npx vite build && node scripts/probes/link-tokens-stay-home.probe.mjs      this checkout's dist, served as www
 *   node scripts/probes/link-tokens-stay-home.probe.mjs --live                 the live site as it is now
 *
 * Nothing is delivered: only GETs for our own pages and for the ad and analytics scripts go out; every other request
 * (tracking calls, Supabase, Sentry, PostHog) is recorded and then stopped. The tokens are made up. Not a vitest: it
 * needs a browser and Meta's and Vercel's real scripts. The fast half is src/test/linkTokensNeverLeave.test.ts.
 *
 * For each link it also checks: the address bar is clean, the page still offers its step, and it still does after a
 * refresh and in a second tab.
 */
import { chromium } from "@playwright/test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";

const LIVE = process.argv.includes("--live");
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const ORIGIN = "https://www.louisianahelpr.com";
const DIST = join(process.cwd(), "dist");
if (!LIVE && !existsSync(join(DIST, "index.html"))) {
  console.error("No dist/. Run `npx vite build` first, or pass --live.");
  process.exit(2);
}
const TOKEN = "LHPROBE0000fake0000token0000not0real0000000000000000000000000000";
// Hex, as the real Secret Santa tokens are, so the page goes as far as its own lookup.
const HEX = "0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9";
const E = Buffer.from("lhprobe-nobody@example.com").toString("base64url");
const enc = encodeURIComponent;

/** clean: the token must leave the address bar (false: it is the page's own path, or Supabase's client clears it). */
export const LINKS = [
  { name: "password reset", path: `/reset-password?token_hash=${TOKEN}&type=recovery`, needles: [TOKEN], clean: true, sees: /Continue to set a new password/i },
  { name: "sign-up confirm", path: `/signup-pending?token_hash=${TOKEN}&type=signup`, needles: [TOKEN], clean: true, sees: /Confirm my email/i },
  { name: "magic link", path: `/signup-pending?token_hash=${TOKEN}&type=magiclink`, needles: [TOKEN], clean: true, sees: /Confirm my email/i },
  { name: "gift card claim, signed out", path: `/profile?tab=gift_card&claim=${TOKEN}`, needles: [TOKEN], clean: true, sees: /Log in to claim your gift card/i },
  { name: "gift card claim inside a sign-in address", path: `/login?redirect=${enc(`/profile?tab=gift_card&claim=${TOKEN}`)}`, needles: [TOKEN], clean: true, sees: /Log in to claim your gift card/i },
  { name: "unsubscribe", path: `/unsubscribe?e=${E}&sig=${TOKEN}&list=job_matches`, needles: [TOKEN, E], clean: true, sees: /lhprobe-nobody@example\.com/i },
  { name: "price alert confirm", path: `/unsubscribe?e=${E}&sig=${TOKEN}&list=gift_price_alerts&confirm=1`, needles: [TOKEN, E], clean: true, sees: /lhprobe-nobody@example\.com/i },
  { name: "Secret Santa reveal", path: `/gift-guides/secret-santa/abcdef0123/${HEX}`, needles: [HEX], clean: false },
  { name: "Homes invite, signed out", path: `/rentals/invite/${TOKEN}`, needles: [TOKEN], clean: false },
  { name: "Supabase sign-in return", path: `/home#access_token=${TOKEN}&refresh_token=${TOKEN}&expires_in=3600&token_type=bearer&type=magiclink`, needles: [TOKEN], clean: false },
  { name: "Supabase code return", path: `/home?code=${TOKEN}`, needles: [TOKEN], clean: false },
].filter((l) => !only || l.name.includes(only));

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const pageHeaders = Object.fromEntries(
  JSON.parse(readFileSync("vercel.json", "utf8")).headers.find((h) => h.source === "/(.*)").headers.map((h) => [h.key, h.value]),
);

/** Every way a body can hold the token: plain, compressed, base64 inside a form field, percent-encoded. */
function readable(buf) {
  if (!buf) return "";
  const out = [buf.toString("latin1")];
  for (const open of [gunzipSync, inflateSync, brotliDecompressSync]) {
    try { out.push(open(buf).toString("utf8")); } catch { /* not that encoding */ }
  }
  for (const text of [...out]) {
    for (const m of text.matchAll(/[A-Za-z0-9+/_-]{24,}={0,2}/g)) out.push(Buffer.from(m[0], "base64").toString("utf8"));
    let t = text;
    for (let i = 0; i < 3; i++) { try { t = decodeURIComponent(t); out.push(t); } catch { break; } }
  }
  return out.join("\n");
}

/** Our own server may be handed the token to do its job: Supabase sign-in, and the reveal's own lookup. Not our logs. */
const itsOwnJob = (u) => u.host.endsWith(".supabase.co") && /^\/(auth\/v1\/|rest\/v1\/rpc\/secret_santa_|functions\/v1\/email-unsubscribe)/.test(u.pathname);

const browser = await chromium.launch({ args: ["--disable-blink-features=AutomationControlled"] });
let failures = 0;
const seenHosts = new Set();
for (const link of LINKS) {
  const ctx = await browser.newContext({
    viewport: { width: 375, height: 812 }, serviceWorkers: "block",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  });
  // A person's iPhone: PostHog drops every event from a browser whose client hints say HeadlessChrome.
  await ctx.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false });
    Object.defineProperty(Navigator.prototype, "userAgentData", { get: () => undefined });
  });
  const leaks = new Set();
  let calls = 0;
  await ctx.route("**/*", async (route) => {
    const q = route.request();
    const u = new URL(q.url());
    const own = u.origin === ORIGIN;
    const document = own && q.resourceType() === "document";
    const headers = await q.allHeaders().catch(() => q.headers());
    const text = `${q.url()}\n${readable(Buffer.from(q.url()))}\n${JSON.stringify(headers)}\n${readable(q.postDataBuffer())}`;
    if (!document) {
      calls++;
      if (!own) seenHosts.add(u.host);
      if (link.needles.some((n) => text.includes(n)) && !itsOwnJob(u)) {
        const where = link.needles.some((n) => (headers.referer ?? "").includes(n)) ? "Referer" : "address or body";
        leaks.add(`${u.host}${u.pathname.replace(/^(\/(?:assets|fonts|icons|images))\/.*/, "$1/*").slice(0, 48)} (${where})`);
      }
    }
    const vendorScript = q.method() === "GET" && (/^connect\.facebook\.net$/.test(u.host) || (own && /^\/_vercel\/.*script\.js$/.test(u.pathname)));
    if (vendorScript) return route.continue({ headers: { ...headers, referer: `${ORIGIN}/` } });
    if (own && q.method() === "GET" && !u.pathname.startsWith("/_vercel/") && !u.pathname.startsWith("/api/")) {
      if (LIVE) return route.continue();
      const file = join(DIST, decodeURIComponent(u.pathname));
      const hit = existsSync(file) && statSync(file).isFile() ? file : document ? join(DIST, "index.html") : null;
      if (!hit) return route.fulfill({ status: 404, body: "" });
      return route.fulfill({ status: 200, headers: { ...pageHeaders, "content-type": TYPES[extname(hit)] ?? "application/octet-stream" }, body: readFileSync(hit) });
    }
    return route.abort();
  });

  const problems = [];
  const visit = async (page, how, go) => {
    await go();
    await page.mouse.click(5, 420).catch(() => {});
    await page.mouse.wheel(0, 60).catch(() => {});
    if (link.sees) {
      const ok = await page.getByText(link.sees).first().waitFor({ timeout: 15000 }).then(() => true, () => false);
      if (!ok) problems.push(`${how}: the page does not show ${link.sees}`);
    }
    if (link.clean && link.needles.some((n) => page.url().includes(n))) problems.push(`${how}: the token is in the address bar`);
  };
  const page = await ctx.newPage();
  await visit(page, "first open", () => page.goto(ORIGIN + link.path, { waitUntil: "load", timeout: 60000 }));
  // An error on the page, so Sentry and error_logs have something to say; then a move to another tab (page hide).
  await page.evaluate(() => { setTimeout(() => { throw new Error(`LH probe: ${location.href}`); }, 0); });
  await page.waitForTimeout(LIVE ? 12000 : 9000);
  await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("pagehide")); });
  await page.waitForTimeout(500);
  if (link.sees && !LIVE) {
    await visit(page, "after a refresh", () => page.reload({ waitUntil: "load" }));
    const again = await ctx.newPage();
    await visit(again, "opened a second time", () => again.goto(ORIGIN + link.path, { waitUntil: "load" }));
  }
  const bad = leaks.size + problems.length;
  failures += bad ? 1 : 0;
  console.log(`${bad ? "FAIL" : "ok  "} ${link.name}: ${calls} calls recorded, ${leaks.size} kinds of call held the token`);
  for (const l of leaks) console.log(`       token sent to ${l}`);
  for (const p of problems) console.log(`       ${p}`);
  await ctx.close();
}
await browser.close();
// A run that recorded no tracker proves nothing.
const need = ["www.facebook.com", "us.i.posthog.com"].filter((h) => !seenHosts.has(h));
if (!only && need.length) { console.log(`FAIL the run never saw a call to ${need.join(", ")}: it cannot show that nothing leaks`); failures++; }
console.log(`outside hosts called: ${[...seenHosts].sort().join(", ")}`);
process.exit(failures ? 1 : 0);
