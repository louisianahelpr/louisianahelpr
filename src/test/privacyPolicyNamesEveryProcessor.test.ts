/**
 * CS-002: the privacy policy's vendor list omitted processors the app really
 * sends personal data to (Apple MapKit JS, Resend, and on re-inventory
 * OpenStreetMap Nominatim and Google Gemini). Every third-party host a
 * non-test source file calls must map to a name the policy states; a new host
 * fails here until it is either disclosed or listed as carrying no personal
 * data. Inventory: every https host in src and supabase/functions.
 *
 * Q1190 (owner, 2026-10-03): push is iOS-only (Q1126), nothing calls FCM, so
 * the three FCM hosts left DISCLOSED and the policy names APNs only; the legal
 * version was NOT bumped (owner: removing an unused processor needs none).
 *
 * @mutate src/pages/info/legal/PrivacySection.tsx | (push-notification delivery, APNs). | (push-notification delivery, APNs / FCM).
 * @mutate src/pages/info/legal/PrivacySection.tsx | <strong className="text-foreground">Resend</strong> | <strong className="text-foreground">Mailer</strong>
 * @mutate src/pages/info/legal/PrivacySection.tsx | <strong className="text-foreground">Anthropic</strong> | <strong className="text-foreground">An AI model</strong>
 * @mutate src/pages/info/legal/PrivacySection.tsx | <strong className="text-foreground">Cloudflare (Turnstile)</strong> | <strong className="text-foreground">A bot check</strong>
 * @mutate src/pages/info/legal/PrivacySection.tsx | <strong className="text-foreground">Twilio</strong> | <strong className="text-foreground">Our texting provider</strong>
 * @mutate src/pages/info/legal/PrivacySection.tsx | <li><strong className="text-foreground">Meta</strong>: the Meta Pixel on our website (not in our app), to measure visits from Facebook and Instagram and show relevant ads. See &ldquo;Meta Pixel&rdquo; under Cookies &amp; tracking.</li> | <li><strong className="text-foreground">An ad network</strong>: an ad pixel on our website.</li>
 *
 * @mutate supabase/functions/_shared/payments/paypalClient.ts | live: "https://api-m.paypal.com", | live: "https://api.paypal-processor.example.net",
 * @mutate src/pages/info/legal/PrivacySection.tsx | <li><strong className="text-foreground">Stripe</strong>: payments, payouts, and identity verification.</li> | <li><strong className="text-foreground">Stripe</strong>: payments, payouts, and identity verification.</li><li><strong className="text-foreground">PayPal</strong>: payments.</li>
 *
 * Q2336 (owner, 2026-10-20): Twilio (SMS alerts) is named in the vendor list.
 * The name must appear IN the "Service providers we rely on" list, not merely
 * somewhere on the page: the "Text messages" paragraph also says "Twilio", and
 * a whole-page match let the list omit it.
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readdirSync } from "./helpers/trackedFiles";
import { FEATURE_SWITCH_KEYS } from "@/config/featureSwitches";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return walk(p);
    return /\.(ts|tsx|mjs)$/.test(n) && !/\.test\.tsx?$|\/test\//.test(p) ? [p] : [];
  });
}

// host → the name the policy must contain.
const DISCLOSED: Record<string, string> = {
  "api.stripe.com": "Stripe",
  "checkout.stripe.com": "Stripe",
  "verify.stripe.com": "Stripe",
  "us.i.posthog.com": "PostHog",
  // SEQ (20261228064000): the same PostHog, asked to erase a deleted member (_shared/analyticsErasure.ts).
  "us.posthog.com": "PostHog",
  "sentry.io": "Sentry",
  "cdn.apple-mapkit.com": "MapKit",
  // Q2413 (2026-10-27): the Helpr-delivery drop-off lookup sends the typed address to the Apple Maps
  // Server API with the same MapKit key; the policy's "Apple Maps (MapKit JS) — address search" covers it.
  "maps-api.apple.com": "MapKit",
  "nominatim.openstreetmap.org": "OpenStreetMap",
  // Owner 2026-10-22: AI drafting is Claude only (Gemini removed).
  "api.anthropic.com": "Anthropic",
  "api.resend.com": "Resend",
  // Q1314 (owner, 2026-10-05): Turnstile disclosed, NO legal version bump.
  "challenges.cloudflare.com": "Cloudflare (Turnstile)",
  "messaging.twilio.com": "Twilio",
  // Q2336 (owner, 2026-10-20): SMS alerts send through Twilio.
  "api.twilio.com": "Twilio",
  // The Meta Pixel (owner, 2026-11-22; the website only, src/lib/metaPixel.ts): fbevents.js from connect.facebook.net,
  // events to www.facebook.com/tr, and the owner's Conversions API Gateway hosts her pixel config names (fbevents.js
  // "openbridge"; allowed exactly in vercel.json, named in supabase/functions/csp-report/report.ts). Disclosed with a
  // privacy version bump to "Nov 2026" (privacy only: no member is asked to re-accept).
  "connect.facebook.net": "Meta",
  "www.facebook.com": "Meta",
  "7r-3c0d146726ae4cb698a4c85f7b2ff5f9.ecs.us-west-2.on.aws": "Meta",
  "snofje0za8n8.cloud.run": "Meta",
};
// Processors the code can reach ONLY behind a hidden switch that is not yet on for members, so no
// member's data reaches them yet. Each names its switch; the policy names the processor in the
// SAME change that lets members reach it (owner 2026-10-23 on PayPal: "wait" — no member-facing
// legal copy in phase 1; Q2375: the go-live phase adds the vendor line and moves the hosts to DISCLOSED).
// Two-way: an entry whose name is already in the vendor list must move to DISCLOSED, and an entry's
// hosts may appear only under its server-only directory.
const PENDING_BEHIND_SWITCH: Record<string, { name: string; switchKey: string; onlyUnder: string | string[] }> = {
  "api-m.sandbox.paypal.com": { name: "PayPal", switchKey: "paypal_payments", onlyUnder: "supabase/functions/_shared/payments/" },
  "api-m.paypal.com": { name: "PayPal", switchKey: "paypal_payments", onlyUnder: "supabase/functions/_shared/payments/" },
  // Shipping S2 (Q2259): ship-rates sends the buyer's Louisiana street address and the seller's ZIP to EasyPost for
  // postage quotes, testers only (declutter_shipping). The policy names EasyPost when members can reach it.
  // Shipping S6: the label worker (_shared/shipLabelRun.ts, run by declutter-money) buys the label with the same two
  // addresses, the same switch, test-mode only until the owner turns shipping on. Each listed path is server-only.
  "api.easypost.com": { name: "EasyPost", switchKey: "declutter_shipping", onlyUnder: ["supabase/functions/ship-rates/", "supabase/functions/_shared/shipLabelRun.ts"] },
};
// Hosts that are links, our own domains, test fixtures, or calls that carry no
// personal data (HIBP gets a 5-char hash prefix only).
// @two-way src/test/privacyPolicyNamesEveryProcessor.test.ts:expect(undisclosed).toEqual([]);
const NOT_PROCESSORS = [
  "louisianahelpr.com", "example.com", "evil.com", "dashboard.stripe.com", "amazon.com",
  "cpsc.gov", // VD-8 (12-11): a plain link to the US recall list on the kids safety line, never called
  "apple.com", "facebook.com", "google.com", "gravatar.com", "httpbin.org", "dicebear.com",
  "ui-avatars.com", "pwnedpasswords.com", "schema.org", "vercel.com", "vercel.app", "supabase.com",
  "supabase.co", "instagram.com", "slack.com", "googleusercontent.com", "airbnb.com", "booking.com",
  "deno.land", "esm.sh", "x.dev", "vrbo.com", "github.com", "w3.org", "googleapis.com/auth",
  "hooks.slack.com", "ipify.org", "irs.gov", "haveibeenpwned.com", "invalid",
  "vercel-insights.com", "jsdelivr.net", "unpkg.com", "npmjs.com",
  // Never called: csp-report/report.ts names the Vercel Toolbar's script URL
  // only to drop the browser's report that our CSP BLOCKED it (no data sent).
  "vercel.live",
  // A link only: the Homes lease shows the EPA lead pamphlet (40 CFR 745.107) to a tenant of a pre-1978 home.
  "epa.gov",
  // A link only: the admin Shops paperwork card opens the Louisiana Secretary of State business search (ShopsPaperworkCard.tsx); no data is sent.
  "coraweb.sos.la.gov",
  // A docs link in a comment (supabase/functions/_shared/smsPolicy.ts, Twilio's
  // request-signing docs); the host that receives data is DISCLOSED above.
  "www.twilio.com",
  // Links only: a shipped Declutter order's tracking number opens the carrier's own tracking page (src/lib/declutter/shipOrder.ts).
  "www.ups.com", "tools.usps.com",
  // /gift-guides (owner 2026-11-16): links only to the owner's ShopMy collections, her Pinterest boards and two brand
  // sites (src/content/giftGuides.ts); no data is sent to them. The product photos load from ShopMy's and the brands'
  // image hosts the way any linked image does; nothing of the member's is passed.
  "shopmy.us", "walmrt.us", "mavely.app.link", "www.pinterest.com", "www.zchocolat.com", "www.diecastmodelswholesale.com", "cdn11.bigcommerce.com",
  // A link only: the free Thanksgiving banner's "Print at Walgreens" opens Walgreens' poster page in a new tab
  // (src/content/printables.ts, owner 2026-11-21); no data is sent.
  "photo.walgreens.com",
  // A law citation in comments only: posterFees.ts (both runtimes) and its guard cite La. R.S. 51:1423 on the
  // Legislature's site (gift card $1 handling-fee cap, 2026-11-23); never called, no data is sent.
  "legis.la.gov",
  // Links only: a shop's TikTok page (Shops social pages, 20261203192627; src/lib/shops/links.ts builds and checks the
  // https://www.tiktok.com/@<handle> link the owner saves, and the shop page shows it as a plain link). Never called.
  "www.tiktok.com",
  // Links only: "Check your email"'s Open Outlook / Yahoo Mail / iCloud Mail button (FTU-0010, fix queue 1203 Q3-40;
  // src/pages/auth/signupPending/OpenMailButton.tsx) opens the provider's own inbox page; the address is never passed.
  "outlook.live.com", "mail.yahoo.com", "www.icloud.com",
  // A docs citation in a comment only: src/lib/declutter/funnelDetailWords.ts cites Stripe's decline-code list (FTUD admin
  // funnel words); never called. Stripe itself, the host that receives data, is DISCLOSED above.
  "docs.stripe.com",
];

// The gift guides' catalog (owner 2026-11-16..18, 25 Days sponsors and picks): every store, sponsor and image host in
// these files is a link or a linked product photo, the same as the ShopMy/brand hosts above; no member data is sent.
// A host that also appears in any other source file is still checked.
// Louisiana Holiday Hub (2026-11-20): the lights and events lists (src/content/holidayHub/*.mjs) name each venue's
// public website as a plain link; the pages only link to them and send them nothing.
// The 25 Days lineup (src/content/sponsorPage.ts lineup.links, holiday audit C 2026-11-20) links each sponsor's own site.
const LINK_ONLY_FILES = /^src\/content\/(giftGuide[A-Za-z]*\.ts|holidayHub\/[A-Za-z]+\.mjs|sponsorPage\.ts)$/;
const linkOnly = (h: string) => [...(hostFiles.get(h) ?? [])].every((f) => LINK_ONLY_FILES.test(f));
const files = [...walk("src"), ...walk("supabase/functions")];
const hosts = new Set<string>();
const hostFiles = new Map<string, Set<string>>();
for (const f of files) {
  for (const m of readFileSync(f, "utf8").matchAll(/https:\/\/([a-z0-9.-]+\.[a-z]{2,})/g)) {
    hosts.add(m[1]);
    if (!hostFiles.has(m[1])) hostFiles.set(m[1], new Set());
    hostFiles.get(m[1])!.add(f);
  }
}
const policy = readFileSync("src/pages/info/legal/PrivacySection.tsx", "utf8");
// The vendor list itself: the row "Service providers we rely on" up to its closing tag (the AI entry holds a list of its own).
const vendorList = policy.slice(policy.indexOf('title="Service providers we rely on"')).match(/<ul[\s\S]*?<\/ul>(?=\s*(?!<\/li>)\S)/)?.[0] ?? "";

describe("the privacy policy names every data processor (CS-002)", () => {
  it("the inventory is real", () => {
    expect(hosts.size).toBeGreaterThan(30);
  });
  it("every called host is disclosed or known not to be a processor", () => {
    const undisclosed = [...hosts].filter((h) => !DISCLOSED[h] && !PENDING_BEHIND_SWITCH[h] && !NOT_PROCESSORS.some((n) => h === n || h.endsWith(`.${n}`) || h.endsWith(n))
      && !linkOnly(h));
    expect(undisclosed).toEqual([]);
  });
  it("a processor pending behind a switch is reached only from its server-only layer, behind a real switch, and is not yet named", () => {
    const switches: readonly string[] = FEATURE_SWITCH_KEYS;
    for (const [host, p] of Object.entries(PENDING_BEHIND_SWITCH)) {
      expect(switches, `${host}: ${p.switchKey} is a registered switch`).toContain(p.switchKey);
      expect(DISCLOSED[host], `${host} is pending AND disclosed`).toBeUndefined();
      const under = Array.isArray(p.onlyUnder) ? p.onlyUnder : [p.onlyUnder];
      const outside = [...(hostFiles.get(host) ?? [])].filter((f) => !under.some((u) => f.startsWith(u)));
      expect(outside, `${host} reached outside ${under.join(", ")}`).toEqual([]);
      expect(vendorList.includes(p.name), `${p.name} is in the vendor list: move ${host} to DISCLOSED`).toBe(false);
    }
  });
  it("the policy no longer names FCM: push is iOS-only and nothing calls it (Q1190)", () => {
    expect(policy).not.toMatch(/\bFCM\b/);
    expect([...hosts].filter((h) => h === "fcm.googleapis.com")).toEqual([]);
  });
  it("each processor's name appears in the policy's vendor list", () => {
    expect(vendorList.match(/<li>/g)?.length ?? 0).toBeGreaterThan(8);
    const missing = [...new Set(Object.values(DISCLOSED))].filter((n) => !vendorList.includes(n));
    expect(missing).toEqual([]);
  });
});
