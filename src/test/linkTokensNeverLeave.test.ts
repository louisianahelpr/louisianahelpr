/**
 * SEQ-01 (security audit 12-27): a one-time token in an emailed link (password reset, sign-up confirm, gift card
 * claim, unsubscribe) reached Meta, Vercel, PostHog and Sentry, still unused, as soon as the page opened. The token is
 * now taken out of the address before anything else runs (src/lib/linkSecrets.ts), and no outside service is given a
 * query at all (bareAddress, src/lib/redactInviteToken.ts).
 *
 * This is the fast half. The whole one opens every link in a real browser with Meta's and Vercel's own scripts and
 * records each request: scripts/probes/link-tokens-stay-home.probe.mjs (on the live site before the fix it recorded the
 * token going to 9 services and in the Referer of every request; after it, to none).
 *
 * @mutate src/main.tsx | cleanLandingAddress(); | void cleanLandingAddress;
 * @mutate src/lib/restInsert.ts | redactInviteToken(JSON.stringify(rowsFor(asUser))); | JSON.stringify(rowsFor(asUser));
 * @mutate src/lib/authSignOut.ts |   forgetHeldLinks(); | 
 * @mutate src/lib/linkSecrets.ts |     if (clean !== address) window.history.replaceState(window.history.state, "", clean); |     void clean;
 * @mutate src/lib/linkSecrets.ts |   gift: ["claim"], |   gift: ["claimx"],
 * @mutate src/lib/linkSecrets.ts |     params.set("redirect", clean!); |     void 0;
 * @mutate src/lib/deepLinkRouter.ts | navigate(holdLinkSecrets(internal)); | navigate(internal);
 * @mutate src/lib/redactInviteToken.ts |   return redactInviteToken(url.replace(/[?#].*$/s, "")); |   return redactInviteToken(url);
 * @mutate src/lib/posthog.ts |   if (carriesSecretToken(window.location.href) \|\| carriesSecretToken(document.referrer)) { |   if (carriesSecretToken(document.referrer)) {
 * @mutate src/pages/auth/Login.tsx | rememberSignupRedirect(withHeldGift(pendingRedirect)); | rememberSignupRedirect(pendingRedirect);
 * @mutate src/pages/auth/useHeldLink.ts |   return claim ? `${path}&claim=${encodeURIComponent(claim)}` : path; |   return path;
 * @mutate src/components/auth/LoginAlreadySignedInCard.tsx | navigate(holdLinkSecrets(postAuthDestination("/home")), | navigate(postAuthDestination("/home"),
 * @mutate vercel.json | "value": "strict-origin" | "value": "strict-origin-when-cross-origin"
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { walkSource } from "./helpers/walkSource";
import { postRows } from "@/lib/restInsert";
import { cleanLandingAddress, forgetHeldLinks, heldLinkSecret, holdLinkSecrets, reloadLinkSecretsForTests, spendLinkSecret } from "@/lib/linkSecrets";
import { bareAddress, carriesSecretToken } from "@/lib/redactInviteToken";
import { redactInviteProps } from "@/lib/posthog";
import { redactInviteProps as redactForSentry } from "@/lib/sentry";
import { redactVercelEvent } from "@/components/VercelInsights";
import { recoveryTokenHash } from "@/lib/recoveryLink";
import { parseUnsubscribeLink } from "@/lib/emailUnsubscribe";
import { withHeldGift } from "@/pages/auth/useHeldLink";
import { postAuthDestination, rememberSignupRedirect } from "@/lib/jobIntent";
import { confirmLinkUrl, readConfirmLink, resetLinkUrl, withConfirmLinkFromApp, withConfirmLinkResume } from "../../supabase/functions/_shared/confirmLink";

const SITE = "https://www.louisianahelpr.com";
const TOKEN = "LHTOKEN0fake0fake0fake0";
const pathOf = (url: string) => url.slice(SITE.length);

/** Every link we email that carries a secret, made by the code that makes it where that code can run here. */
const LINKS: [name: string, address: string, kind: "auth" | "gift" | "unsub", left: string][] = [
  ["password reset", pathOf(resetLinkUrl(SITE, TOKEN)), "auth", "/reset-password"],
  ["sign-up confirm", pathOf(confirmLinkUrl(SITE, TOKEN, "signup")), "auth", "/signup-pending"],
  ["sign-up confirm from the app, with a kept post", pathOf(withConfirmLinkResume(withConfirmLinkFromApp(confirmLinkUrl(SITE, TOKEN, "signup"), true), "post")), "auth", "/signup-pending?from=app&resume=post"],
  ["magic link", pathOf(confirmLinkUrl(SITE, TOKEN, "magiclink")), "auth", "/signup-pending"],
  ["gift card claim", `/profile?tab=gift_card&claim=${TOKEN}`, "gift", "/profile?tab=gift_card"],
  ["gift card claim inside a sign-in address", `/login?redirect=${encodeURIComponent(`/profile?tab=gift_card&claim=${TOKEN}`)}&signed_out=session-lost`, "gift", "/login?redirect=%2Fprofile%3Ftab%3Dgift_card&signed_out=session-lost"],
  ["unsubscribe", `/unsubscribe?e=${TOKEN}&sig=${TOKEN}&list=job_matches`, "unsub", "/unsubscribe"],
  ["price alert confirm", `/unsubscribe?e=${TOKEN}&sig=${TOKEN}&list=gift_price_alerts&confirm=1`, "unsub", "/unsubscribe"],
];

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  reloadLinkSecretsForTests();
  window.history.replaceState(null, "", "/");
});

describe("a link's token leaves the address bar before anything can read it", () => {
  it.each(LINKS)("%s", (_name, address, kind, left) => {
    window.history.replaceState({ key: "kept" }, "", address);
    cleanLandingAddress();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(left);
    expect(window.history.state).toEqual({ key: "kept" });
    expect(heldLinkSecret(kind)).toContain(TOKEN);
    // A refresh: memory is gone, this tab's copy is not.
    reloadLinkSecretsForTests();
    cleanLandingAddress();
    expect(heldLinkSecret(kind)).toContain(TOKEN);
    // Used: neither memory nor a refresh brings it back.
    spendLinkSecret(kind);
    reloadLinkSecretsForTests();
    expect(heldLinkSecret(kind)).toBeFalsy();
    // Opened a second time, it is held again.
    window.history.replaceState(null, "", address);
    cleanLandingAddress();
    expect(heldLinkSecret(kind)).toContain(TOKEN);
  });

  it("what is held is what each page reads", () => {
    holdLinkSecrets(LINKS[0][1]);
    expect(recoveryTokenHash(heldLinkSecret("auth")!)).toBe(TOKEN);
    holdLinkSecrets(LINKS[1][1]);
    expect(readConfirmLink(heldLinkSecret("auth")!, "")).toEqual({ kind: "token", tokenHash: TOKEN, type: "signup" });
    expect(recoveryTokenHash(heldLinkSecret("auth")!)).toBeNull();
    holdLinkSecrets("/unsubscribe?e=abc&sig=def&list=gift_price_alerts&confirm=1");
    expect(parseUnsubscribeLink(heldLinkSecret("unsub")!)).toEqual({ e: "abc", sig: "def", list: "gift_price_confirm" });
  });

  it("an address without a secret is left exactly as it was", () => {
    for (const a of ["/", "/jobs/1?ref=share", "/login?redirect=%2Fjobs%2F1%3Fa%3Db%20c", "/legal#refunds", "/holidays?e=1", "/home#access_token=x&type=magiclink", "/browse?q=a+b%20c"]) {
      expect(holdLinkSecrets(a)).toBe(a);
    }
    expect(["auth", "gift", "unsub"].map((k) => heldLinkSecret(k as "auth"))).toEqual([null, null, null]);
  });

  it("works with session storage blocked, for as long as the page is open", () => {
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    try {
      window.history.replaceState(null, "", LINKS[0][1]);
      cleanLandingAddress();
      expect(window.location.search).toBe("");
      expect(recoveryTokenHash(heldLinkSecret("auth")!)).toBe(TOKEN);
    } finally {
      set.mockRestore();
    }
  });

  it("never throws, so no address can leave a blank page", () => {
    window.history.replaceState(null, "", "/reset-password?token_hash=fake0token&type=recovery");
    const spy = vi.spyOn(window.history, "replaceState").mockImplementation(() => {
      throw new Error("too many calls");
    });
    expect(() => cleanLandingAddress()).not.toThrow();
    spy.mockRestore();
  });

  it("signing out forgets a reset or unsubscribe link, and keeps a gift, which only its own email can claim", () => {
    holdLinkSecrets("/reset-password?token_hash=fake0token&type=recovery");
    holdLinkSecrets("/unsubscribe?e=fake&sig=fake0sig");
    holdLinkSecrets("/profile?tab=gift_card&claim=fake0claim");
    forgetHeldLinks();
    reloadLinkSecretsForTests(); // a refresh does not bring them back either
    expect(heldLinkSecret("auth")).toBeFalsy();
    expect(heldLinkSecret("unsub")).toBeFalsy();
    expect(heldLinkSecret("gift")).toContain("claim=fake0claim");
  });

  it("is the first thing main.tsx does after its imports", () => {
    const body = blankComments(readFileSync("src/main.tsx", "utf8")).split("\n")
      .filter((l) => l.trim() && !/^\s*import\s/.test(l)).join("\n");
    const at = body.indexOf("cleanLandingAddress();");
    expect(at).toBeGreaterThan(-1);
    // Only the Window type declaration may come before it.
    expect(body.slice(0, at).replace(/declare global \{[\s\S]*?\n\}\n?/, "").trim()).toBe("");
  });

  it("in the app, a link that arrives as an event is cleaned before the page opens", () => {
    const router = blankComments(readFileSync("src/lib/deepLinkRouter.ts", "utf8"));
    expect(router.match(/navigate\(/g)?.length).toBe(1);
    expect(router).toContain("navigate(holdLinkSecrets(internal))");
  });
});

describe("our own tables and this device keep no token either", () => {
  it("every row sent to error_logs or analytics_events is redacted, whichever column holds it", async () => {
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => { sent.push(String(init.body)); return new Response(null, { status: 201 }); });
    try {
      const rows = [{ message: `at "/rentals/invite/${TOKEN}"`, tags: { route: `/rentals/invite/${TOKEN}`, screen: `/gift-guides/secret-santa/abcdef0123/${TOKEN}` }, properties: { path: `/reset-password?token_hash=${TOKEN}`, note: 'he said "hi" \\ bye' } }];
      expect(await postRows("error_logs", ["message", "tags", "properties"], () => rows, { waitForSession: false })).toBe(201);
      expect(sent).toHaveLength(1);
      expect(sent[0]).not.toContain(TOKEN);
      expect(JSON.parse(sent[0])[0]).toMatchObject({ tags: { route: "/rentals/invite/[redacted]", screen: "/gift-guides/secret-santa/abcdef0123/[redacted]" }, properties: { note: 'he said "hi" \\ bye' } });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("sign-out is what forgets them", () => {
    expect(blankComments(readFileSync("src/lib/authSignOut.ts", "utf8"))).toMatch(/clearPlannerDevice\(\);\s*forgetHeldLinks\(\);/);
  });
  it("the server's patterns are the app's", () => {
    const sql = readFileSync("supabase/migrations/20261228065000_no_link_tokens_in_our_logs.sql", "utf8");
    const src = readFileSync("src/lib/redactInviteToken.ts", "utf8");
    const param = /const SECRET_PARAM = \/(.*)\/gi;/.exec(src)![1].replace(/'/g, "''");
    expect(sql).toContain(`'${param}'`);
    expect(sql.match(/CREATE TRIGGER zz_redact_links BEFORE INSERT ON public\.(?:error_logs|analytics_events)/g)).toHaveLength(2);
  });
});

describe("a gift claim still reaches a guest who signs up from another tab", () => {
  it("the kept path carries the claim, and it goes back to memory, never to the address", () => {
    window.history.replaceState(null, "", `/login?redirect=${encodeURIComponent(`/profile?tab=gift_card&claim=${TOKEN}`)}`);
    cleanLandingAddress();
    rememberSignupRedirect(withHeldGift(new URLSearchParams(window.location.search).get("redirect")));
    // The confirm email opens a new tab: this tab's copy is not there.
    sessionStorage.clear();
    reloadLinkSecretsForTests();
    expect(heldLinkSecret("gift")).toBeNull();
    expect(holdLinkSecrets(postAuthDestination())).toBe("/profile?tab=gift_card");
    expect(heldLinkSecret("gift")).toContain(`claim=${TOKEN}`);
  });
  it("no other kept path gets it", () => {
    holdLinkSecrets(`/profile?tab=gift_card&claim=${TOKEN}`);
    expect(withHeldGift("/jobs/1")).toBe("/jobs/1");
    expect(withHeldGift(null)).toBeNull();
  });
  it("every page that keeps a path or goes to a kept one does both", () => {
    const code = walkSource([join(process.cwd(), "src")]).filter((f) => !/\.test\.tsx?$|src\/lib\/jobIntent\.ts$/.test(f)).map((f) => readFileSync(f, "utf8"))
      .filter((t) => /rememberSignupRedirect|postAuthDestination/.test(t)).map((t) => blankComments(t)).join("\n");
    const kept = code.match(/rememberSignupRedirect\(.*/g) ?? [];
    const used = code.match(/.*\bpostAuthDestination\(.*/g) ?? [];
    expect([kept.length, used.length]).toEqual([2, 5]);
    expect(kept.filter((l) => !l.startsWith("rememberSignupRedirect(withHeldGift("))).toEqual([]);
    expect(used.filter((l) => !l.includes("holdLinkSecrets(postAuthDestination("))).toEqual([]);
  });
});

describe("no outside service is given a query, a fragment or a token", () => {
  const RAW = [
    ...LINKS.map(([, a]) => a),
    `/home#access_token=${TOKEN}&refresh_token=${TOKEN}`,
    `/home?code=${TOKEN}`,
    `/complete-profile?next=${encodeURIComponent(`/profile?tab=gift_card&claim=${TOKEN}`)}`,
    `/rentals/invite/${TOKEN}`,
    `/gift-guides/secret-santa/abcdef0123/${TOKEN}`,
    `/login?redirect=%2Frentals%2Finvite%2F${TOKEN}`,
    // Encoded twice: a sign-in address inside a sign-in address.
    `/login?redirect=${encodeURIComponent(`/login?redirect=${encodeURIComponent(LINKS[0][1])}`)}`,
  ];
  it.each(RAW)("%s", (address) => {
    const url = SITE + address;
    expect(carriesSecretToken(url)).toBe(true);
    expect(bareAddress(url)).not.toContain(TOKEN);
    expect(bareAddress(url)).not.toMatch(/[?#]/);
    expect(redactVercelEvent({ type: "pageview", url })?.url).toBe(bareAddress(url));
    const props = { $current_url: url, $set_once: { $initial_current_url: url }, $initial_person_info: { u: url, r: "$direct" }, note: `failed at ${url} (x)`, n: 1 };
    expect(JSON.stringify(redactInviteProps(props))).not.toContain(TOKEN);
    expect(redactInviteProps(props).n).toBe(1);
    expect(redactForSentry(props)).toEqual(redactInviteProps(props));
  });

  it("PostHog does not start on an address that is itself a secret, and starts with the first event after it", async () => {
    vi.resetModules();
    const init = vi.fn();
    const identify = vi.fn();
    const capture = vi.fn();
    vi.doMock("posthog-js", () => ({ default: { init, identify, capture } }));
    vi.doMock("@/lib/automatedBrowser", () => ({ automationReason: () => null, isLocalDevOrigin: () => false, markTestProfileSession: () => {} }));
    try {
      const ph = await import("@/lib/posthog");
      window.history.replaceState(null, "", `/gift-guides/secret-santa/abcdef0123/${TOKEN}`);
      ph.initPostHog();
      ph.identifyUser("user-1");
      ph.captureEvent("x");
      expect(init).not.toHaveBeenCalled();
      expect(capture).not.toHaveBeenCalled();
      window.history.replaceState(null, "", "/gift-guides");
      ph.captureEvent("y");
      expect(init).toHaveBeenCalledTimes(1);
      // The flags request sends the visit's first address past sanitize_properties.
      expect(init.mock.calls[0][1]).toMatchObject({ advanced_disable_flags: true, disable_capture_url_hashes: true });
      expect(identify).toHaveBeenCalledWith("user-1", {});
      expect(capture).toHaveBeenCalledWith("y", {});
    } finally {
      vi.doUnmock("posthog-js");
      vi.doUnmock("@/lib/automatedBrowser");
    }
  });

  it("the Referer header never names more than the site, and no page or image asks for more", () => {
    const headers = (JSON.parse(readFileSync("vercel.json", "utf8")) as { headers: { source: string; headers: { key: string; value: string }[] }[] }).headers;
    const policies = headers.flatMap((h) => h.headers.filter((x) => x.key.toLowerCase() === "referrer-policy").map((x) => [h.source, x.value]));
    expect(policies).toEqual([["/(.*)", "strict-origin"]]);
    const files = walkSource([join(process.cwd(), "src")]).filter((f) => !/\.test\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(1000);
    const LOOSE = /["'](?:unsafe-url|no-referrer-when-downgrade|(?:strict-)?origin-when-cross-origin)["']/;
    const loose = files.filter((f) => { const t = readFileSync(f, "utf8"); return LOOSE.test(t) && LOOSE.test(blankComments(t)); });
    expect(loose).toEqual([]);
  });
});

/**
 * Every parameter a server function puts in a link, read from the source, is either held (above) or listed here as not
 * a secret. A new kind of token link fails until someone decides.
 */
describe("every parameter our servers put in a link is decided", () => {
  const NOT_SECRET = new Set([
    // ids and labels of the page to open
    "job", "job_id", "item", "order", "user", "userId", "uid", "id", "teamThread", "parentJobId", "quickApply", "rebook", "offerTo", "finish", "turnover",
    "gift_card", "buy", "select", "left_job", "refund", "visit_refund", "subject", "from", "resume", "connect", "type",
    // which admin screen to open, in the owner's own list of what waits (_shared/ownerWaiting.ts)
    "view",
    // return notes
    "boosted", "boost_cancelled", "tipped", "tip_to",
    // our own servers' addresses (email-tracking, image sizes, map and place lookups), never a page of the app
    "redirect", "redirect_to", "token", "v", "width", "height", "w", "limit", "quality", "q", "addressdetails", "countrycodes", "format", "lang", "limitToCountries", "destinations", "origin", "transportType",
  ]);
  const HELD = new Set(["token_hash", "claim", "e", "sig", "list", "confirm"]);
  it("supabase/functions and api", () => {
    const found = new Map<string, string>();
    for (const f of walkSource([join(process.cwd(), "supabase/functions"), join(process.cwd(), "api")])) {
      if (/\.test\.tsx?$/.test(f)) continue;
      const code = blankComments(readFileSync(f, "utf8"));
      for (const m of code.matchAll(/[?&]([a-zA-Z_]+)=(?:\$\{|\{CHECKOUT)/g)) found.set(m[1], f);
      for (const m of code.matchAll(/searchParams\.(?:set|append)\(\s*["']([a-zA-Z_]+)["']/g)) found.set(m[1], f);
    }
    expect(found.size).toBeGreaterThan(40);
    expect(["token_hash", "claim", "e", "sig"].filter((k) => !found.has(k))).toEqual([]);
    expect([...found].filter(([k]) => !NOT_SECRET.has(k) && !HELD.has(k)).map(([k, f]) => `${k} (${f})`)).toEqual([]);
  });
});
