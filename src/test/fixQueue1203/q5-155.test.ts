// Fix queue 1203, packet Q5-155: App Store, iOS and site config (vercel.json, App Store metadata, Info.plist,
// offline.html, the AASA file). Static file checks: each one reads the shipped file, not a fixture.
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(__dirname, "../../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

describe("Q5-155 App Store, iOS and site config", () => {
  // @mutate vercel.json |       "source": "/contact-us", |       "source": "/contact-usx",
  it("FTU-0967: /contact-us, /community-guidelines and /guidelines redirect instead of 404", () => {
    const vercel = JSON.parse(read("vercel.json")) as { redirects: { source: string; destination: string; permanent?: boolean }[] };
    expect(vercel.redirects.length).toBeGreaterThan(20);
    const to = (source: string) => vercel.redirects.find((r) => r.source === source);
    expect(to("/contact-us")).toMatchObject({ destination: "/support", permanent: true });
    expect(to("/community-guidelines")).toMatchObject({ destination: "/rules", permanent: true });
    expect(to("/guidelines")).toMatchObject({ destination: "/rules", permanent: true });
    // Q194: /help-center is a retired address that should 404; this fix leaves it alone.
    expect(to("/help-center")).toBeUndefined();
  });

  // @mutate fastlane/ios_app_metadata.yml | or dictate a message in chat. | in chat.
  it("FTU-1584: the microphone prompt names the app and covers dictation, in both the yml and Info.plist", () => {
    const want = "Louisiana Helpr uses the microphone when you record a voice note or dictate a message in chat.";
    expect(read("fastlane/ios_app_metadata.yml")).toContain(`NSMicrophoneUsageDescription: "${want}"`);
    expect(read("ios/App/App/Info.plist")).toContain(`<key>NSMicrophoneUsageDescription</key>\n\t<string>${want}</string>`);
  });

  // @mutate fastlane/metadata/en-US/keywords.txt | garage sale | yard sale
  it("FTU-1586: keywords drop the generic words, add local searches, and a secondary category is set", () => {
    const keywords = read("fastlane/metadata/en-US/keywords.txt").trim();
    expect(keywords.length).toBeLessThanOrEqual(100);
    const words = keywords.split(",");
    for (const w of ["helper", "odd jobs", "garage sale", "jobs", "handyman", "secondhand"]) expect(words).toContain(w);
    for (const w of ["used", "buy", "free"]) expect(words).not.toContain(w);
    expect(read("fastlane/metadata/secondary_category.txt").trim()).toBe("SHOPPING");
  });

  it("FTU-1592: release notes do not open with a redundant What's new line", () => {
    const notes = read("fastlane/metadata/en-US/release_notes.txt");
    expect(notes.trim().length).toBeGreaterThan(20);
    expect(notes.split("\n")[0]).not.toMatch(/what.s new/i);
  });

  // @mutate public/offline.html | <title>Offline \| Louisiana Helpr</title> | <title>Helpr — Offline</title>
  it("FTU-1136 FTU-1588 FTU-1589: offline page copy is honest, the heading is sans, the canvas is white and it has dark mode", () => {
    const html = read("public/offline.html");
    const css = html.slice(html.indexOf("<style>"), html.indexOf("</style>"));
    const body = html.slice(html.indexOf("<body>"));
    expect(html).toContain("<title>Offline | Louisiana Helpr</title>");
    expect(body).toContain("<h1>No connection</h1>");
    expect(body).toContain("You’re offline. Check your Wi-Fi or signal, then tap Try again. This page reloads by itself when you’re back online.");
    expect(body).not.toMatch(/hiccup|our end/);
    // The user-facing strings carry no em dash (comments may).
    const visible = [...body.matchAll(/<(?:h1|p|button)[^>]*>([^<]*)</g)].map((m) => m[1]).join(" ")
      + [...body.matchAll(/textContent = "([^"]*)"/g)].map((m) => m[1]).join(" ");
    expect(visible.length).toBeGreaterThan(50);
    expect(visible).not.toContain("—");
    const h1 = css.slice(css.indexOf("h1 {"), css.indexOf("}", css.indexOf("h1 {")));
    expect(h1).toContain("system-ui, sans-serif");
    expect(h1).not.toContain("Georgia");
    expect(css).toMatch(/body \{[^}]*background: #FFFFFF;/);
    expect(css).not.toMatch(/body \{[^}]*#F1F2F4/);
    expect(html).not.toContain('<meta name="theme-color" content="#F1F2F4"');
    expect(html).toContain('<meta name="theme-color" content="#FFFFFF" media="(prefers-color-scheme: light)" />');
    const dark = css.slice(css.indexOf("@media (prefers-color-scheme: dark)"));
    expect(dark).toContain("body { background: #1C1A17; color: #F1EEE7; }");
    expect(dark).toContain("button { background: #A9AD86; color: #1C1A17; border-color: #A9AD86; }");
    expect(dark).toContain(".emblem.emblem-dark { display: block; }");
    expect(body).toMatch(/<img class="emblem emblem-dark" alt="Louisiana Helpr" src="data:image\/webp;base64,/);
  });

  it("FTU-1591: the dead second push worker is no longer shipped", () => {
    expect(existsSync(resolve(ROOT, "public/sw-push-handlers.js"))).toBe(true);
    expect(existsSync(resolve(ROOT, "public/sw-push.js"))).toBe(false);
  });

  // @mutate public/.well-known/apple-app-site-association |           "/gift-guides/*",\n | \n
  it("FTU-1580: universal links claim gift guides, settings and the Declutter sub-pages", () => {
    const aasa = JSON.parse(read("public/.well-known/apple-app-site-association"));
    const paths: string[] = aasa.applinks.details[0].paths;
    const claims = paths.filter((p) => !p.startsWith("NOT "));
    expect(claims.length).toBeGreaterThan(30);
    const want = ["/gift-guides", "/gift-guides/*", "/declutter/move", "/declutter/wanted/new", "/declutter/settings", "/jobs/*",
      "/profile/security", "/settings", "/fees", "/safety", "/terms", "/privacy"];
    expect(want.filter((p) => !claims.includes(p))).toEqual([]);
    // Kept in the browser on purpose. (Quotes opened to everyone, and their emails open the app: IPH-10, 2026-12-28.)
    for (const p of claims) expect(p).not.toMatch(/^\/(25days|unsubscribe|sms-opt-in|shops|rentals)/);
  });
});
