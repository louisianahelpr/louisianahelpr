import type { APIRequestContext, Browser, BrowserContext, Page, Request } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, ANON, SUPABASE_URL, getSession, isUserWrite, newUserContext, sessionsAvailable, type Session } from "./fixtures";
import { filteredOut, rotationFor, scenarioTitle, type Rotation } from "./scenarios";
import { abortProdWrites } from "../a11y-prod/abortProdWrites";
import { isStorageSignPath } from "../readRpc";
import { AXE_TAGS } from "../happy-path/axeTags";

// Q2369: the tracker's step tip reaches into half the grid gap on each side (44px at 375, no overlap).
// @mutate src/components/tracker/JobProgress.tsx | flex flex-col justify-start w-[calc(100%+4px)] -mx-[2px] px-[2px] min-h-[44px] | flex flex-col justify-start w-full min-h-[44px]
// Reaction chip's 44px finger target (::before reaches 16px above and below a 16-17px chip; lead 2026-11-05).
// @mutate src/components/messages/MessageBubble.tsx | before:-inset-x-3 before:-inset-y-4 | before:-inset-3
// A narrow tracker's 2px gap: the tip reaches 1px, never its neighbour's (Q955 x Q2369, 2026-11-05).
// @mutate src/index.css | .job-steps-grid [data-step-tip] { width: calc(100% + 2px); margin-left: -1px; margin-right: -1px; padding-left: 1px; padding-right: 1px; } | .job-steps-grid [data-step-tip] { }

/**
 * Messages: the bottom nav must never disappear over the INBOX, and the
 * composer must fit the screen.
 *
 * THE BUG THIS EXISTS FOR (owner, on device): "Where is the bottom nav? I'm
 * stuck here" — on the Messages LIST, with no thread open. `MobileNav` hides
 * the entire bottom dock while `/messages` carries `?chat=1`, and that flag
 * was set from component state by `openConvo` and removed by nothing. The two
 * desynced on every remount that kept the URL:
 *
 *   - open a thread → ⋮ → View profile → back;
 *   - and worst of all a native resume: RouteMemory records `pathname +
 *     search`, so a WKWebView jetsam-reload restores `/messages?chat=1` into a
 *     fresh app process with no thread open at all.
 *
 * Either way the user lands on the inbox with no bottom nav, no back button,
 * and no way out of Messages. `replace: true` on the open made it worse — it
 * overwrote the `/messages` history entry, so the back gesture left Messages
 * entirely rather than closing the thread.
 *
 * The contract is now: `?chat=` is present ⟺ a thread is really open, both
 * directions, enforced in src/pages/messages/Messages.tsx. Each case below is one of
 * the paths that broke it.
 *
 * ON THE REAL BACKEND (Q1035; moved from the mocked e2e/happy-path/messages-thread.spec.ts).
 * The checks are the same. The inbox is the real test poster's, signed in for
 * real, and the thread is the poster's newest one that carries stored system
 * rows (read as the member before the page opens), so the system-pill check
 * reads the glyph rows the job-status trigger really wrote instead of planted ones.
 *
 * READ-ONLY BY CONSTRUCTION: every context goes through abortProdWrites (the
 * a11y-prod allow-list: reads, the token refresh and STABLE RPCs only) plus an
 * abort of the telemetry hosts. Opening a thread marks its unread rows read
 * (PATCH /rest/v1/messages, useMessagesData markRead) and clears that thread's
 * message notifications (PATCH /rest/v1/notifications, type=message): those are
 * the app's own receipts, not the user's action, so they are aborted and
 * allowed; any other user write fails the test. Storage SIGN POSTs
 * (/storage/v1/object/sign/, isStorageSignPath) go through: they only mint a
 * short-lived read link to an attachment the poster can already see. Aborting
 * them raised a "Couldn't load image previews" toast whose 28px close button
 * failed the tap-target sweep (pin 41978318926, 2026-11-05).
 */

/** Telemetry the app sends off-Supabase: an aborted receipt's warning never reaches Sentry or PostHog. */
const TELEMETRY_HOSTS = /(^|\.)(sentry\.io|sentry-cdn\.com|posthog\.com|vercel-insights\.com)$/;
/** The read receipt an opened thread sends on its own (aborted by abortProdWrites, never reaches prod). */
const READ_RECEIPT = /^PATCH \S*\/rest\/v1\/messages\?/;
/**
 * The opened thread's own notifications cleared with it (useMessagesData clearThreadNotifs: the member's unread
 * type=message rows). The same kind of app-sent receipt, aborted the same way. Pin 41972344165 (2026-11-05) failed
 * 11 tests on exactly this one PATCH once the poster had unread message notifications on prod.
 */
const NOTIF_RECEIPT = /^PATCH \S*\/rest\/v1\/notifications\?user_id=eq\.[0-9a-f-]{36}&type=eq\.message&read=eq\.false/;

// newUserContext already blocks them; this covers any context the project builds (Q1164).
test.use({ serviceWorkers: "block" });

/** One SCENARIO pin runs this file and nav-hide-on-scroll together ("thread-dock"). */
const rotation: Rotation = { ...rotationFor(22), network: "fast" };
const titleFor = (slug: string) =>
  scenarioTitle({ journey: `thread-dock-messages-${slug}`, persona: "poster-only", state: "approved", rotation, outcome: "smooth" });

/** The thread every check opens: the poster's newest conversation with stored system rows. */
type Thread = { jobId: string; withId: string; title: string; systemLabels: string[] };
let thread: Thread | null = null;

async function memberGet<T>(request: APIRequestContext, s: Session, path: string): Promise<T> {
  const r = await request.get(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}` },
  });
  expect(r.ok(), `GET ${path.slice(0, 60)} as the poster: ${r.status()}`).toBe(true);
  return (await r.json()) as T;
}

/**
 * The thread is chosen the way the Inbox orders and keeps its rows, or the row may not be on the list at all: the
 * Inbox reads the newest 200 messages and hides system rows from the list (loadConversations.ts, inboxShowsRow), so a
 * thread whose only recent row is a system row ("No longer open", written when a fixture is retired) is not listed.
 * e2e-journeys 44101977703 (2026-11-17) picked exactly that: the newest SYSTEM row was on a retired "Prod audit funded
 * fixture" whose last real message was 11-06, past the 200-row window, and 13 tests waited 20 s for a row that was
 * never drawn. Now: the threads with the newest NON-system rows first (what the Inbox lists at the top), and the
 * first of them that also carries stored system rows.
 */
async function findThread(request: APIRequestContext, s: Session): Promise<Thread> {
  if (thread) return thread;
  const me = s.user.id;
  const recent = await memberGet<{ job_id: string | null; sender_id: string; receiver_id: string }[]>(
    request,
    s,
    `messages?select=job_id,sender_id,receiver_id&is_system=is.false&job_id=not.is.null&or=(sender_id.eq.${me},receiver_id.eq.${me})&order=created_at.desc&limit=60`,
  );
  const candidates = [...new Map(recent.filter((m) => m.job_id).map((m) => [m.job_id as string, m])).values()];
  // Inventory floor: the poster has recent conversations to choose from.
  expect(candidates.length, "the test poster has recent conversations (non-system rows)").toBeGreaterThan(0);
  let r: { job_id: string; sender_id: string; receiver_id: string } | null = null;
  for (const c of candidates.slice(0, 12)) {
    const sysRows = await memberGet<{ id: string }[]>(
      request,
      s,
      `messages?select=id&job_id=eq.${c.job_id}&is_system=is.true&or=(sender_id.eq.${me},receiver_id.eq.${me})&limit=1`,
    );
    if (sysRows.length > 0) {
      r = { job_id: c.job_id as string, sender_id: c.sender_id, receiver_id: c.receiver_id };
      break;
    }
  }
  expect(r, "one of the poster's newest conversations has stored system rows (the job-status trigger writes them)").not.toBeNull();
  if (!r) throw new Error("unreachable: no thread with system rows");
  const jobs = await memberGet<{ title: string }[]>(request, s, `jobs?select=title&id=eq.${r.job_id}`);
  expect(jobs.length, "the poster can read the thread's job").toBe(1);
  const sys = await memberGet<{ content: string }[]>(
    request,
    s,
    `messages?select=content&job_id=eq.${r.job_id}&is_system=is.true&or=(sender_id.eq.${me},receiver_id.eq.${me})`,
  );
  // The stored text minus its leading glyph: what the pill must read.
  const systemLabels = [...new Set(sys.map((m) => m.content.replace(/^[^\p{L}\p{N}]+/u, "").trim()).filter(Boolean))];
  expect(systemLabels.length, "the thread's stored system rows carry text").toBeGreaterThan(0);
  thread = {
    jobId: r.job_id,
    withId: r.sender_id === me ? r.receiver_id : r.sender_id,
    title: jobs[0].title,
    systemLabels,
  };
  return thread;
}

type Opened = { page: Page; context: BrowserContext; writes: string[]; t: Thread };

/** The real test poster, signed in, prod writes and telemetry aborted, user writes recorded. */
async function open(browser: Browser, request: APIRequestContext, title: string): Promise<Opened> {
  test.skip(filteredOut(title), "SCENARIO pins another scenario");
  const avail = sessionsAvailable();
  test.skip(!avail.ok, avail.why);
  const session = await getSession(request, "poster");
  const t = await findThread(request, session);
  const context = await newUserContext(browser, session);
  const writes: string[] = [];
  context.on("request", (req: Request) => {
    if (!isUserWrite(req.method(), req.url())) return;
    const line = `${req.method()} ${req.url().slice(0, 140)}`;
    if (!READ_RECEIPT.test(line) && !NOTIF_RECEIPT.test(line)) writes.push(line);
  });
  await abortProdWrites(context, SUPABASE_URL, test.info().outputPath());
  // Registered after abortProdWrites, so it is asked first: a sign POST continues, anything else falls back to it.
  await context.route(`${SUPABASE_URL}/storage/v1/object/sign/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.request().method() === "POST" && isStorageSignPath(path) ? route.continue() : route.fallback();
  });
  await context.route(
    (u) => TELEMETRY_HOSTS.test(u.hostname),
    (route) => route.abort("blockedbyclient"),
  );
  const page = await context.newPage();
  await page.setViewportSize({ width: 375, height: 812 });
  return { page, context, writes, t };
}

async function done(o: Opened) {
  await o.context.close().catch(() => {});
  expect(o.writes, "the messages-thread check is read-only: no user writes").toEqual([]);
}

/** A test body run as the real poster; the context closes and the write check runs whatever happens. */
function poster(slug: string, body: (o: Opened) => Promise<void>) {
  return async ({ browser, request }: { browser: Browser; request: APIRequestContext }) => {
    const o = await open(browser, request, titleFor(slug));
    try {
      await body(o);
    } finally {
      await done(o);
    }
  };
}

async function checkA11y(page: Page, context: string) {
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).include(context).analyze();
  const blocking = results.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
  expect(blocking.map((v) => `[${v.impact}] ${v.id} — ${v.help} (${v.nodes.length} nodes)`)).toEqual([]);
}

const NAV = 'nav[aria-label="Bottom navigation"]';
async function gotoMessages(page: Page, url = "/messages") {
  await page.goto(url);
  // Real realtime keeps a socket open, so "networkidle" can wait out its timeout; the page's own landmark is the wait.
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
}

/**
 * Opens the seeded conversation and waits for the thread to be on screen.
 *
 * The thread's own back button only exists on the phone layout — the desktop
 * website (>=1024px) renders the list and the thread side by side, so there is
 * nothing to go "back" from. The composer dock is the surface both layouts
 * share, so that is what we wait on.
 */
async function openFirstThread(page: Page, t: Thread) {
  // The row wrapper contains buttons, so it can't be one itself — the inner
  // name/preview button is what opens the thread (see ConversationRow).
  const row = page
    .locator("button")
    .filter({ hasText: t.title.slice(0, 40) })
    .first();
  await row.waitFor();
  await row.click();
  await expect(page.locator(".glass-dock")).toBeVisible({ timeout: 15_000 });
}

test.describe("Messages — the bottom nav can never strand the user", () => {
  test(`${titleFor("nav-list")} · (e) reached from the bottom nav: the list shows its nav immediately`, poster("nav-list", async ({ page }) => {
    await gotoMessages(page);
    await expect(page.locator(NAV)).toBeVisible();
    expect(new URL(page.url()).searchParams.has("chat")).toBe(false);
  }));

  test(`${titleFor("open-back")} · (a)+(b) open a thread → nav hidden; back out → nav visible and the flag is gone`, poster("open-back", async ({ page, t }) => {
    await gotoMessages(page);
    await expect(page.locator(NAV)).toBeVisible();

    await openFirstThread(page, t);
    // (a) An open conversation owns the whole screen — no bottom dock.
    await expect(page.locator(NAV)).toBeHidden();
    // F27: the flag names the open thread (the job and the other party), not a bare "1".
    expect(new URL(page.url()).searchParams.get("chat")).toBe(t.jobId);
    expect(new URL(page.url()).searchParams.get("with")).toBe(t.withId);

    // (b) The header back button.
    await page.getByRole("button", { name: "Back to conversations" }).click();
    await expect(page.locator(NAV)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/messages");
    expect(new URL(page.url()).searchParams.has("chat")).toBe(false);
  }));

  test(`${titleFor("gesture-back")} · (c) hardware/gesture back from a thread lands on the LIST with its nav — not out of Messages`, poster("gesture-back", async ({ page, t }) => {
    await gotoMessages(page, "/home");
    await gotoMessages(page);
    await openFirstThread(page, t);
    expect(new URL(page.url()).searchParams.get("chat")).toBe(t.jobId);
    expect(new URL(page.url()).searchParams.get("with")).toBe(t.withId);

    // WAIT FOR THE RISING EDGE BEFORE POPPING IT. `openFirstThread` only waits
    // on the composer dock, which renders off `activeConvo` (component state).
    // The `?chat=1` push is in `window.location` synchronously — which is what
    // the assertion above reads — but React Router commits that location in a
    // transition, a render or more later. Pop the history entry inside that
    // window and the app never observes the flag going true, so the falling-edge
    // effect in src/pages/messages/Messages.tsx (`wasFlagged && !threadFlagInUrl`) never
    // fires, `activeConvo` is never cleared, and the thread stays on screen for
    // good. That is the flake: not slow, STUCK — hence 14 polls across the full
    // 5s and no recovery. The nav going hidden is the app's own acknowledgement
    // that the flagged location is committed, so it is the honest precondition
    // for a back gesture. Raising the timeout could never have fixed this.
    await expect(page.locator(NAV)).toBeHidden();

    await page.goBack();
    await page.waitForLoadState("networkidle");

    // Still in Messages, on the list, with a way out.
    //
    // Assert the LIST'S OWN landmark, not the absence of the thread's. Messages
    // mounts exactly one pane (`!activeConvo ? listEl : chatEl`), so the inbox
    // search trigger is present if and only if the thread is really closed —
    // whereas "the back button is hidden" is equally satisfied by a pane that
    // has not rendered yet, which is how an absence check passes for the wrong
    // reason in the other direction.
    // Phone: the slim search row's field (Q2231); desktop: the row's magnifier.
    await expect(
      page.getByRole("searchbox", { name: "Search conversations" }).or(page.getByRole("button", { name: "Search conversations" })).first(),
    ).toBeVisible();
    await expect(page.locator(NAV)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Back to conversations" }),
    ).toBeHidden();
    expect(new URL(page.url()).pathname).toBe("/messages");
    expect(new URL(page.url()).searchParams.has("chat")).toBe(false);
  }));

  test(`${titleFor("deep-link")} · (d) deep-linked straight into a thread, then back → list with nav`, poster("deep-link", async ({ page, t }) => {
    await gotoMessages(
      page,
      `/messages?jobId=${t.jobId}&userId=${t.withId}`,
    );
    await expect(
      page.getByRole("button", { name: "Back to conversations" }),
    ).toBeVisible();
    await expect(page.locator(NAV)).toBeHidden();

    await page.getByRole("button", { name: "Back to conversations" }).click();
    await expect(page.locator(NAV)).toBeVisible();
    expect(new URL(page.url()).searchParams.has("chat")).toBe(false);
  }));

  test(`${titleFor("resume")} · F27: a resumed ?chat=<job>&with=<user> reopens THAT thread, and back still reaches the list`, poster("resume", async ({ page, t }) => {
    // What route memory now restores after a native resume or a reload: the URL names the thread.
    await gotoMessages(page, `/messages?chat=${t.jobId}&with=${t.withId}`);

    // The conversation is open again, not the inbox.
    await expect(
      page.getByRole("button", { name: "Back to conversations" }),
    ).toBeVisible();
    await expect(page.locator(NAV)).toBeHidden();
    expect(new URL(page.url()).searchParams.get("chat")).toBe(t.jobId);
    expect(new URL(page.url()).searchParams.get("with")).toBe(t.withId);

    // And it can still be left: the header back lands on the list with its nav.
    await page.getByRole("button", { name: "Back to conversations" }).click();
    await expect(page.locator(NAV)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/messages");
    expect(new URL(page.url()).searchParams.has("chat")).toBe(false);
  }));

  test(`${titleFor("stale-flag")} · a stale ?chat=1 with no thread behind it heals itself — the native-resume repro`, poster("stale-flag", async ({ page }) => {
    // Exactly what NativeLaunchRouter restores from RouteMemory after iOS
    // jetsams the WebView: the flagged URL, a brand-new app process, no
    // thread open. This is the state the owner was stranded in.
    await gotoMessages(page, "/messages?chat=1");

    await expect(page.locator(NAV)).toBeVisible();
    expect(new URL(page.url()).searchParams.has("chat")).toBe(false);
    // And it's the LIST, not a half-open thread.
    await expect(
      page.getByRole("button", { name: "Back to conversations" }),
    ).toBeHidden();
  }));
});

test.describe("Messages thread — fit, a11y and tap targets", () => {
  for (const scheme of ["light", "dark"] as const) {
    for (const [label, size] of [
      ["375", { width: 375, height: 812 }],
      ["1440", { width: 1440, height: 900 }],
    ] as const) {
      test(`${titleFor("fit")} · fits with zero overflow at ${label} (${scheme})`, poster("fit", async ({ page, t }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(size);
        await gotoMessages(page);
        await openFirstThread(page, t);

        const fit = await page.evaluate(() => {
          const de = document.documentElement;
          const vw = de.clientWidth;
          const wide: string[] = [];
          document.querySelectorAll<HTMLElement>("body *").forEach((el) => {
            const r = el.getBoundingClientRect();
            if (r.width > vw + 1 && r.height > 0) {
              wide.push(`${el.tagName}.${el.className}`.slice(0, 120));
            }
          });
          return {
            scrollWidth: de.scrollWidth,
            clientWidth: vw,
            h1: document.querySelectorAll("h1").length,
            wide: wide.slice(0, 5),
          };
        });

        expect(fit.wide).toEqual([]);
        expect(fit.scrollWidth).toBeLessThanOrEqual(fit.clientWidth);
        expect(fit.h1).toBe(1);
      }));
    }
  }

  test(`${titleFor("tap-targets")} · every tap target in an open thread clears 44px`, poster("tap-targets", async ({ page, t }) => {
    await gotoMessages(page);
    await openFirstThread(page, t);
    // The card's tracker draws once the job read lands. F308: a thread with messages folds the deal card to its title
    // row, where no step tip is drawn, so wait for either, open the folded card, then require the tips the sweep measures.
    const tip = page.locator("[data-step-tip]").filter({ visible: true }).first();
    const showProgress = page.locator('[data-testid="deal-card"] [data-deal-expand]').filter({ visible: true }).first();
    await expect(tip.or(showProgress).first()).toBeVisible();
    if (await showProgress.isVisible()) await showProgress.click();
    await expect(tip, "the deal card's tracker drew no step tip").toBeVisible();
    const sweep = await page.evaluate(() => {
      const out: string[] = [];
      const stepTipsExcepted: string[] = [];
      document
        .querySelectorAll<HTMLElement>(
          'button:not([role="checkbox"]):not([role="radio"]):not([role="switch"]), a[role="button"]',
        )
        .forEach((el) => {
          const r = el.getBoundingClientRect();
          // Invisible / unrendered controls have no tap target to measure.
          if (r.width === 0 || r.height === 0) return;
          // The finger target is the box OR its absolute ::before overlay (the app's 44px trick for small chips:
          // MessageBubble's reaction chip and delete button). Negative insets grow it; read them, not the pseudo's
          // width, which is "auto" for an inset-sized box.
          let w = r.width;
          let h = r.height;
          const pre = getComputedStyle(el, "::before");
          if (pre.content !== "none" && pre.position === "absolute") {
            const px = (v: string) => (v.endsWith("px") ? parseFloat(v) : 0);
            w = Math.max(w, r.width - px(pre.left) - px(pre.right));
            h = Math.max(h, r.height - px(pre.top) - px(pre.bottom));
          }
          const name = `${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 24)} ${Math.round(w)}x${Math.round(h)}`;
          // NAMED EXCEPTION (lead 2026-11-05, owner may override): a step tip of the 8-step tracker inside the
          // thread's deal card. 8 steps x 44px > the card's ~277px row at 375, so a tip is ~37px wide (measured on
          // prod, pin 41978318926); it meets WCAG 2.2 AA 2.5.8 (>= 24px) and keeps the full 44px height, and the
          // grow / shift / no-overlap checks below still hold it to Q2369. Only that element, only these bounds.
          if (el.matches('[data-testid="deal-card"] [data-step-tip]') && w >= 24 && h >= 44) {
            if (w < 44) stepTipsExcepted.push(name);
            return;
          }
          if (w < 44 || h < 44) out.push(name);
        });
      return { out, stepTipsExcepted };
    });

    expect(sweep.out).toEqual([]);
    if (sweep.stepTipsExcepted.length) console.log(`[tap-targets] step tips under 44px wide (named exception): ${sweep.stepTipsExcepted.join("; ")}`);

    // The tracker's step tips: at least one is on this thread's card (so the 44px check above measured them), and
    // their widened hit areas meet but never overlap a neighbour's (Q2369; touching edges are allowed).
    const tips = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[data-step-tip]")]
        .map((el) => ({
          r: el.getBoundingClientRect(),
          col: el.parentElement!.getBoundingClientRect(),
          gap: parseFloat(getComputedStyle(el.closest(".job-steps-grid")!).columnGap) || 0,
        }))
        .filter(({ r }) => r.width > 0)
        .map(({ r, col, gap }) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, grow: r.width - col.width, shift: col.left - r.left, gap })),
    );
    expect(tips.length, "the open thread shows the tracker's step tips").toBeGreaterThan(0);
    // Font-independent: the hit area is its column plus HALF the grid's real column gap on each side: 2px of the 4px
    // gap, or 1px of the 2px gap a tracker under 320px uses (index.css, Q955). Pin 41983991424 (2026-11-05) measured
    // 2px overlaps in the thread's ~277px deal card when the tip still took 2px of a 2px gap.
    for (const t of tips) {
      expect(t.gap, "the tracker grid has a column gap").toBeGreaterThan(0);
      expect(Math.abs(t.grow - t.gap), `a step tip is one gap (${t.gap}px) wider than its column (was ${t.grow.toFixed(1)})`).toBeLessThan(0.5);
      expect(Math.abs(t.shift - t.gap / 2), `a step tip starts half a gap left of its column (was ${t.shift.toFixed(1)})`).toBeLessThan(0.5);
    }
    const overlaps: string[] = [];
    tips.forEach((a, i) => tips.forEach((b, j) => {
      if (j <= i || a.bottom <= b.top || b.bottom <= a.top) return;
      const shared = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      if (shared > 0.5) overlaps.push(`step tips ${i} and ${j} overlap by ${shared.toFixed(1)}px`);
    }));
    expect(overlaps).toEqual([]);
  }));

  test(`${titleFor("axe")} · no axe violations on the list or in an open thread`, poster("axe", async ({ page, t }) => {
    await gotoMessages(page);
    await checkA11y(page, "#main-content");
    await openFirstThread(page, t);
    await checkA11y(page, "#main-content");
  }));
});

test.describe("Messages composer — sits ON the safe area, not past it", () => {
  /**
   * The dock's bottom inset came from `env(safe-area-inset-bottom, 12px)`,
   * which resolves to 0px — not 12px — whenever the inset is zero, and which
   * WebKit additionally reports as 0 inside a fixed descendant of a
   * transformed ancestor (exactly what this dock is). Either way the input
   * row ended up flush on the physical bottom edge with the dock's white
   * material running underneath it: "the bottom doesn't fit the screen".
   *
   * `--safe-area-bottom` is resolved once at `:root` (index.css) so it can be
   * both correct on device and SET here — a browser reports no inset at all,
   * so without the variable a home-indicator layout is simply untestable.
   */
  /**
   * measureDock is a STRING of page-side JS, so page.evaluate cannot infer what
   * comes back and every field read off it was `unknown` — which is why this
   * file was invisible to tsc until e2e joined the build. Naming the shape once
   * restores the checking without changing what runs in the browser.
   */
  type DockMetrics = {
    error?: string;
    paddingBottom: number;
    dockBottom: number;
    dockTop: number;
    viewportBottom: number;
    // null when the composer input is absent — the assertions guard for it.
    inputBottom: number | null;
    gap: number | null;
  };

  const measureDock = `(() => {
    const dock = document.querySelector(".glass-dock");
    if (!dock) return { error: "composer dock not found" };
    const r = dock.getBoundingClientRect();
    const cs = getComputedStyle(dock);
    const input = document.querySelector(".glass-dock input, .glass-dock textarea");
    return {
      paddingBottom: parseFloat(cs.paddingBottom),
      dockBottom: Math.round(r.bottom),
      dockTop: Math.round(r.top),
      viewportBottom: document.documentElement.clientHeight,
      inputBottom: input ? Math.round(input.getBoundingClientRect().bottom) : null,
    };
  })()`;

  test(`${titleFor("dock-floor")} · with no home indicator the dock still keeps a 12px floor and ends at the viewport edge`, poster("dock-floor", async ({ page, t }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoMessages(page);
    await openFirstThread(page, t);

    const m = await page.evaluate<DockMetrics>(measureDock);
    expect(m.error).toBeUndefined();
    // The old `env(..., 12px)` gave 0 here — the input sat on the edge.
    expect(m.paddingBottom).toBeGreaterThanOrEqual(12);
    // Dock ends exactly at the bottom of the locked viewport: nothing is
    // clipped below it, and nothing is left over above it.
    expect(Math.abs(m.dockBottom - m.viewportBottom)).toBeLessThanOrEqual(1);
    expect(m.dockTop).toBeGreaterThan(0);
  }));

  test(`${titleFor("dock-inset")} · with a 34px home indicator the input clears it and nothing is clipped`, poster("dock-inset", async ({ page, t }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoMessages(page);
    await openFirstThread(page, t);
    await page.evaluate(() =>
      document.documentElement.style.setProperty("--safe-area-bottom", "34px"),
    );

    const m = await page.evaluate<DockMetrics>(measureDock);
    expect(m.paddingBottom).toBe(34);
    expect(Math.abs(m.dockBottom - m.viewportBottom)).toBeLessThanOrEqual(1);
    // The input row itself stops above the home-indicator strip.
    expect(m.inputBottom).not.toBeNull();
    expect(m.viewportBottom - (m.inputBottom as number)).toBeGreaterThanOrEqual(30);
    // And the dock still fits — its top edge is on screen.
    expect(m.dockTop).toBeGreaterThan(0);
  }));
});

test.describe("Messages thread — system events read as ONE kind of thing", () => {
  /**
   * A thread learns about job transitions two ways, and both used to draw
   * themselves differently on the same screen: derived `jobSystemEvents` as a
   * bordered pill, and stored `is_system` rows as loose centred text carrying
   * a literal glyph baked into the DB content by the job-status trigger
   * (`✓ Job awarded`, `▶ Work started`). Emoji-as-iconography is also off-brand
   * beside this app's Lucide strokes.
   *
   * The glyphs live in rows already written to `public.messages`, so they are
   * normalised at RENDER — a trigger-only change would fix new threads and
   * leave every existing one mixed.
   */
  test(`${titleFor("system-pills")} · stored system rows render as the same pill as derived ones, with icons instead of glyphs`, poster("system-pills", async ({ page, t }) => {
    await gotoMessages(page);
    await openFirstThread(page, t);

    // The rows the job-status trigger really stored on this thread, glyph and all ("▶ Work started"), each drawn
    // exactly once as a pill with the glyph gone.
    const notes = page.locator('[role="note"]');
    // A stored row whose transition a derived pill already covers is DROPPED on purpose (chatViewHelpers.ts
    // buildTimeline DUPLICATE_PATTERNS: the derived pill names who acted and when). Pin 41978318926 (2026-11-05)
    // opened a finished job: "✓ Job completed" was stored and the derived "<Helpr> marked it done." stood for it.
    // So a covered label is drawn at most once, and then its derived pill must be there; any other label exactly once.
    const COVERED: { stored: RegExp; derived: RegExp }[] = [
      { stored: /\bcomplete/i, derived: /marked it done\.|approved it\./ },
      { stored: /\bcancell?ed\b|\bno longer open\b/i, derived: /cancel|no longer open|listing expired/i },
      { stored: /\bdisput/i, derived: /disput/i },
    ];
    // Auto-waiting assertions only: pin 41983991424 counted with .count() before the thread had drawn (0 notes),
    // while its screenshot shows both derived pills.
    const covered = t.systemLabels.map((label) => ({ label, cover: COVERED.find((c) => c.stored.test(label)) }));
    for (const { label } of covered.filter((c) => !c.cover)) {
      await expect(notes.filter({ hasText: label })).toHaveCount(1);
    }
    for (const { label, cover } of covered.filter((c) => c.cover)) {
      await expect(notes.filter({ hasText: cover!.derived }).first(), `"${label}" may be dropped only when a derived pill covers it`).toBeVisible();
      expect(await notes.filter({ hasText: label }).count(), `"${label}" is drawn at most once`).toBeLessThanOrEqual(1);
    }

    // One treatment: every system row is the same pill, and each carries a
    // real (Lucide) icon rather than a text glyph.
    const shape = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('[role="note"]'));
      return rows.map((r) => ({
        text: (r.textContent ?? "").trim(),
        svgs: r.querySelectorAll("svg").length,
        radius: getComputedStyle(r).borderTopLeftRadius,
      }));
    });
    expect(shape.length, "at least one pill per stored label (a covered one by its derived pill)").toBeGreaterThanOrEqual(t.systemLabels.length);
    for (const row of shape) {
      expect(row.svgs).toBeGreaterThanOrEqual(1);
      // No emoji / dingbat survives into the rendered label.
      expect(row.text).not.toMatch(/[✓▶✕⚠]/);
    }
    // All system rows share one radius — i.e. one visual idiom, not two.
    expect(new Set(shape.map((r) => r.radius)).size).toBe(1);
  }));
});

// PROOF THIS SPEC CAN FAIL — delete the stale-flag heal and strand the user.
//
// `?chat=1` is what hides the bottom dock while a thread is open. A mount that
// inherits the flag WITHOUT a thread (RouteMemory restoring `/messages?chat=1`
// into a fresh WKWebView process after jetsam, or a refresh) therefore renders
// the conversation LIST with no nav and no thread — tabs and the Post FAB gone,
// with no gesture that brings them back. The `!activeConvo && flagged` branch
// is the only thing that strips it.
//
// Note what stays working under the mutation: opening a thread, backing out of
// one, the falling-edge close, every fit/a11y/tap-target assertion. Only the
// "stale ?chat=1 heals itself" case goes red — which is the point. A spec that
// merely opened and closed a thread would never see this.
// @mutate src/pages/messages/Messages.tsx | if (!activeConvo && flagged && !resumePending) { | if (false) {
