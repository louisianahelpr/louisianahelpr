import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import {
  test,
  expect,
  assertHealthy,
  getSession,
  newUserContext,
  openNotificationGroups,
  rest,
  sessionsAvailable,
  forgetSession,
  SUPABASE_URL,
  AUTH_STORAGE_KEY,
} from "./fixtures";
import { filteredOut, rotationFor, scenarioTitle } from "./scenarios";
import { PROFILE_NAME_HEADING_LEVEL, PROFILE_PAGE_TITLE } from "../../src/components/profile/profileLanding/headingContract";
import { journeyMarker, withoutJourneyMarkers } from "./journeyMarkers";
import { unstubStorageImages } from "../storageImageStub";

/**
 * Journeys 7 and 8 — the account itself.
 *
 * J7 profile: edit a field, change the photo through the crop dialog,
 *    availability, a notification toggle, save a Helpr, save a search.
 * J8 settings and security views open; sign out; sign back in.
 *
 * Everything changed is put back, by the same UI where the UI can, and by the
 * account's own REST session where it cannot (the previous avatar URL). What is
 * NEVER pressed on these shared accounts, deliberately: "Sign out Everywhere"
 * (would sign every other lane out), "Change email", "Reset" password (sends
 * mail and is a credential change), "Turn On" two-step, "Delete account".
 *
 * ── Shown able to fail ────────────────────────────────────────────────────
 * The mutation below is the silent-failure shape this journey's own notes call
 * out: NotificationPreferences flips local state optimistically BEFORE the
 * upsert, so a check that only watches the switch proves nothing about the
 * server. Sending `before` (the values from before the tap) instead of
 * `payload` keeps every visible thing identical — the switch flips, a POST to
 * notification_preferences goes out and returns 2xx — and the setting simply
 * does not change. Only the reload-and-re-read in "a notification toggle
 * persists" can see it.
 */
// @mutate src/components/NotificationPreferences.tsx | .upsert({ user_id: userId, ...payload }, { onConflict: "user_id" }); | .upsert({ user_id: userId, ...before }, { onConflict: "user_id" });

const rotation = rotationFor(2);
const RUN = Date.now().toString(36).slice(-6);

type ProfileRow = { id: string; bio: string | null; avatar_url: string | null };

async function readProfile(request: Parameters<typeof getSession>[0], s: Awaited<ReturnType<typeof getSession>>) {
  const r = await request.get(`${SUPABASE_URL}/rest/v1/profiles?user_id=eq.${s.user.id}&select=id,bio,avatar_url`, { headers: rest(s) });
  expect(r.ok(), `reading profile: ${r.status()}`).toBe(true);
  const [row] = (await r.json()) as ProfileRow[];
  expect(row, "no profile row").toBeTruthy();
  return row;
}

/** `url` when a HEAD answers 200 right now, else null. */
async function resolvingUrl(request: Parameters<typeof getSession>[0], url: string | null): Promise<string | null> {
  if (!url) return null;
  const r = await request.head(url).catch(() => null);
  return r?.ok() ? url : null;
}

/**
 * Where each account screen is reached after the You redesign (board 18 / 52,
 * nightly-red #2436): the You landing lists sections, Money, Notification settings, Settings
 * and Help; "Edit profile" and the notification settings are rows in Settings,
 * and the Jobs screens (Availability, Saved Helprs) are rows in Jobs settings
 * (/jobs/settings, JOBS_SETTINGS_GROUPS). The journey taps through each, as a
 * member would.
 */
const SCREEN_ROUTE: Record<string, { from: "settings" | "jobs-settings" }> = {
  "Edit Profile": { from: "settings" },
  "Notification settings": { from: "settings" },
  Availability: { from: "jobs-settings" },
  "Saved Helprs": { from: "jobs-settings" },
};

async function openFromProfile(page: Page, name: RegExp, heading: string) {
  const route = SCREEN_ROUTE[heading];
  if (!route) throw new Error(`openFromProfile: no route recorded for "${heading}"`);
  if (route.from === "settings") {
    await page.goto("/profile");
    await expect(page.getByRole("button", { name: "Log Out" }), "the profile page never finished loading").toBeVisible({ timeout: 45_000 });
    await page.getByRole("button", { name: /^Settings/ }).filter({ visible: true }).first().click();
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible({ timeout: 30_000 });
  } else {
    await page.goto("/jobs/settings");
  }
  await page.getByRole("button", { name }).filter({ visible: true }).first().click();
  await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible({ timeout: 30_000 });
  await assertHealthy(page, heading);
}

const j7 = scenarioTitle({ journey: "profile", persona: "both", state: "approved", rotation, outcome: "smooth" });
test(j7, async ({ browser, request, journey }) => {
  test.setTimeout(10 * 60_000);
  test.skip(filteredOut(j7), "SCENARIO pins another scenario");
  const avail = sessionsAvailable();
  test.skip(!avail.ok, avail.why);
  const helper = await getSession(request, "helper");
  const poster = await getSession(request, "poster");
  const before = await readProfile(request, helper);
  // Q1505: restore the seed bio, never a leftover marker from a run that died.
  const seedBio = withoutJourneyMarkers(before.bio);
  const hctx = await newUserContext(browser, helper, { rotation });
  const pctx = await newUserContext(browser, poster, { rotation });
  const hp = journey.track("helper", await hctx.newPage());
  const pp = journey.track("poster", await pctx.newPage());

  // Put the profile back even if a step fails half-way.
  //
  // The AVATAR is put back only if its object still exists. Changing the photo
  // through the app deletes the object it replaced (src/lib/avatarStorage.ts
  // sweeps every other `avatar.*`), and the crop dialog always produces a JPEG,
  // so a `.png` before this run is GONE after it. This cleanup used to PATCH
  // `before.avatar_url` back regardless — which is exactly how this account's
  // row came to name a deleted `avatar.png` while storage held `avatar.jpg`
  // (22 x `400 GET …/avatar.png` in press-every-control, 2026-09-15). When the
  // old object is gone, the photo this run uploaded stays: it is real and it
  // resolves. src/test/avatarRowObjectAgreement.test.ts fails a blind restore.
  journey.cleanup("restore bio, and the avatar while its object still exists", async () => {
    const restorable = await resolvingUrl(request, before.avatar_url);
    const r = await request.patch(`${SUPABASE_URL}/rest/v1/profiles?user_id=eq.${helper.user.id}`, {
      headers: rest(helper, { Prefer: "return=representation" }),
      data: restorable ? { bio: seedBio, avatar_url: restorable } : { bio: seedBio },
    });
    expect(r.ok(), `restoring profile: ${r.status()} ${await r.text()}`).toBe(true);
    expect(((await r.json()) as unknown[]).length, "restoring profile matched no row").toBe(1);
    const after = await readProfile(request, helper);
    expect(after.bio).toBe(seedBio);
    expect(
      await resolvingUrl(request, after.avatar_url),
      `after cleanup the helper's avatar_url names an object that does not exist: ${after.avatar_url}`,
    ).toBe(after.avatar_url);
  });

  await test.step("edit a profile field and see it on the profile", async () => {
    await openFromProfile(hp, /^Edit profile/i, "Edit Profile");
    const about = hp.getByRole("textbox", { name: "About you" });
    await about.fill(`${seedBio ?? ""} ${journeyMarker(RUN)}`.trim());
    const save = hp.getByRole("button", { name: "Save changes" });
    await expect(save, "the save bar never offered Save changes after an edit").toBeEnabled({ timeout: 15_000 });
    // Q1646 (WebKit): the dock was hidden for the pointer but its tab glyphs
    // were still PAINTED over Save changes, because their `transition-all`
    // turned the inherited visibility change into a transition that stays
    // `visible` while it runs. Read every dock element's computed visibility
    // two frames after the bar showed (inside any 200ms transition, outside
    // React's commit): each must already be hidden. Deliberately not polled:
    // a poll would wait the transition out and hide the defect.
    const paintedDock = await hp.evaluate(async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const nav = document.querySelector('nav[aria-label="Bottom navigation"]');
      if (!nav) return { yielding: document.documentElement.classList.contains("dock-yield"), visible: [] as string[] };
      const visible = [nav, ...Array.from(nav.querySelectorAll("*"))]
        .filter((el) => getComputedStyle(el).visibility !== "hidden")
        .map((el) => `${el.tagName.toLowerCase()}${el.getAttribute("aria-label") ? `[${el.getAttribute("aria-label")}]` : ""}`);
      return { yielding: document.documentElement.classList.contains("dock-yield"), visible };
    });
    expect(paintedDock.yielding, "the save bar showed but <html> has no dock-yield class (Q1646)").toBe(true);
    expect(paintedDock.visible, "dock elements still painted over the save bar (Q1646)").toEqual([]);
    await journey.milestone(hp, "edit-profile-dirty");
    // Q1646: the save bar was `fixed bottom-0` under the dock (z-50), so the
    // dock's Profile tab took this click for 20s at tablet-768 on both engines
    // (run 38157785191). Ask the browser what a tap at the button's centre
    // actually lands on, at this rotation's viewport, before pressing it.
    // Static class check: src/test/fixedBottomBarsClearTheDock.test.ts.
    const hit = await save.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const nav = top?.closest("nav");
      return {
        onButton: !!top && el.contains(top),
        what: top ? `${top.tagName.toLowerCase()}${nav ? ` inside nav[aria-label="${nav.getAttribute("aria-label")}"]` : ""}` : "nothing",
      };
    });
    expect(hit.onButton, `a tap on Save changes lands on ${hit.what}, not the button (Q1646)`).toBe(true);
    await save.click();
    await expect
      .poll(async () => (await readProfile(request, helper)).bio ?? "", { timeout: 30_000, message: "Save changes did not write the bio" })
      .toContain(`Journey ${RUN}.`);
    // The bio is on the member's public profile (the You landing is a menu
    // since board 18): open it the way a member does, from the You card.
    await hp.goto("/profile");
    await hp.getByRole("button", { name: /^(Public|Your) profile$/ }).filter({ visible: true }).first().click();
    await expect(hp, "Public profile did not open the public profile").toHaveURL(new RegExp(`/user/${helper.user.id}`), { timeout: 30_000 });
    await expect(hp.getByText(`Journey ${RUN}.`), "the edited bio is not on the profile").toBeVisible({ timeout: 30_000 });
    await assertHealthy(hp, "profile after edit");
    await journey.milestone(hp, "profile-edited");
  });

  await test.step("change the photo through the crop dialog", async () => {
    // This step judges the photo itself, so its page loads real ones: the suite's stand-in is a see-through 1x1 image,
    // which the app rightly calls blank (e2e-journeys 52498542610; the saved file measured fine).
    await unstubStorageImages(hp.context());
    const dir = mkdtempSync(join(tmpdir(), "lh-avatar-"));
    const file = join(dir, "avatar.png");
    // A real-looking picture, not a flat fill: the editor rejects a single-colour
    // image as "came through blank", correctly.
    const px = Buffer.alloc(600 * 600 * 3);
    for (let y = 0; y < 600; y++) for (let x = 0; x < 600; x++) {
      const i = (y * 600 + x) * 3;
      px[i] = (x * 255) / 600; px[i + 1] = (y * 255) / 600; px[i + 2] = ((x ^ y) & 0xff);
    }
    await sharp(px, { raw: { width: 600, height: 600, channels: 3 } }).png().toFile(file);
    await openFromProfile(hp, /^Edit profile/i, "Edit Profile");
    await hp.locator("input[type=file][accept*='image']").first().setInputFiles(file);
    const crop = hp.getByRole("dialog").filter({ hasText: "Position Your Photo" });
    await expect(crop, "choosing a photo did not open the crop dialog").toBeVisible({ timeout: 20_000 });
    await crop.getByRole("slider", { name: "Zoom" }).fill("1.5").catch(() => {});
    await journey.milestone(hp, "crop-dialog");
    await crop.getByRole("button", { name: "Use photo" }).click();
    await expect(crop).toBeHidden({ timeout: 30_000 });
    await expect
      .poll(async () => (await readProfile(request, helper)).avatar_url, { timeout: 45_000, message: "the new photo never saved to the profile" })
      .not.toBe(before.avatar_url);
    // The row and the bucket agree: the URL the app just wrote is a real object.
    const saved = (await readProfile(request, helper)).avatar_url;
    expect(await resolvingUrl(request, saved), `the new avatar_url does not resolve: ${saved}`).toBe(saved);
    await expect(hp.getByText("That photo came through blank"), "the new photo is reported blank").toHaveCount(0, { timeout: 20_000 });
    await assertHealthy(hp, "after photo change");
    await journey.milestone(hp, "photo-changed");
  });

  await test.step("availability: turn a day off, save, see it stick, restore", async () => {
    // Save is a DELETE of the week followed by an INSERT (HelperAvailability.tsx),
    // so the journey waits for the INSERT: leaving between the two wipes the
    // week (filed in docs/OPEN.md). The real hours are snapshotted and put back.
    const readWeek = async () => {
      const res = await request.get(
        `${SUPABASE_URL}/rest/v1/helper_availability?helper_id=eq.${helper.user.id}&specific_date=is.null&select=day_of_week,is_available,start_time,end_time&order=day_of_week`,
        { headers: rest(helper) },
      );
      return (await res.json()) as Array<Record<string, unknown>>;
    };
    /**
     * Write the week ATOMICALLY, through the app's own RPC.
     *
     * The restore used to be a DELETE followed by a POST of the snapshot. When
     * the POST failed (or the run was killed between the two) the shared test
     * account was left with NO weekly hours at all — which is exactly how the
     * 2026-09-15 run (34927100318) found it: prod held 0 rows for helper-e2e
     * on both engines, so this step failed on its own precondition before it
     * measured anything. `save_weekly_availability` does the delete and the
     * insert in one statement pair inside one transaction, so a failure leaves
     * the previous week standing instead of nothing.
     */
    const writeWeek = async (slots: Array<Record<string, unknown>>) => {
      const res = await request.post(`${SUPABASE_URL}/rest/v1/rpc/save_weekly_availability`, {
        headers: rest(helper, { "Content-Type": "application/json" }),
        data: { p_slots: slots.map(({ day_of_week, is_available, start_time, end_time }) => ({ day_of_week, is_available, start_time, end_time })) },
      });
      expect(res.ok(), `writing weekly hours: ${res.status()} ${await res.text()}`).toBe(true);
    };
    /** The seeded shape: every day 9-5. */
    const DEFAULT_WEEK = [0, 1, 2, 3, 4, 5, 6].map((day_of_week) => ({
      day_of_week,
      is_available: true,
      start_time: "09:00:00",
      end_time: "17:00:00",
    }));

    let week = await readWeek();
    if (week.length === 0) {
      // The account owns this data and the journey is what writes it, so an
      // empty week is seeded rather than reported as a missing precondition —
      // a previous interrupted run is not a finding about the app.
      test.info().annotations.push({ type: "seeded", description: "helper had no weekly hours; wrote the default 9-5 week" });
      await writeWeek(DEFAULT_WEEK);
      week = await readWeek();
    }
    expect(week.length, "the helper has no saved weekly hours to start from").toBe(7);
    journey.cleanup("restore weekly hours", async () => {
      if (JSON.stringify(await readWeek()) === JSON.stringify(week)) return;
      await writeWeek(week);
    });
    await openFromProfile(hp, /^Availability/, "Availability");
    const sunday = hp.getByRole("switch", { name: "Toggle Sunday" });
    const wasOn = (await sunday.getAttribute("aria-checked")) === "true" || (await sunday.getAttribute("data-state")) === "checked";
    await sunday.click();
    // The save goes through the `save_weekly_availability` RPC now (one atomic
    // delete+insert under the same RLS policy; deployed on prod, verified
    // 2026-09-15 via to_regprocedure). The old two-step table write survives
    // in HelperAvailability.tsx only as a PGRST202 fallback for an
    // undeployed RPC, so waiting for a POST to the TABLE waited for a request
    // the app no longer makes — 30s, then red, on a save that had worked.
    // Accept either, because both are still reachable code paths.
    const saved = hp.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        (r.url().includes("/rest/v1/rpc/save_weekly_availability") || r.url().includes("/rest/v1/helper_availability")) &&
        r.ok(),
      { timeout: 30_000 },
    );
    await hp.getByRole("button", { name: "Save availability" }).click();
    await saved;
    await assertHealthy(hp, "availability saved");
    await hp.reload();
    await expect(hp.getByRole("switch", { name: "Toggle Sunday" }), "Sunday did not persist").toHaveAttribute("aria-checked", String(!wasOn), { timeout: 30_000 });
    await journey.milestone(hp, "availability-changed");
    await hp.getByRole("switch", { name: "Toggle Sunday" }).click();
    // Same two reachable save paths as above (RPC first, table write as the
    // PGRST202 fallback) — this second wait was still table-only.
    const restored = hp.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        (r.url().includes("/rest/v1/rpc/save_weekly_availability") || r.url().includes("/rest/v1/helper_availability")) &&
        r.ok(),
      { timeout: 30_000 },
    );
    await hp.getByRole("button", { name: "Save availability" }).click();
    await restored;
    await hp.reload();
    await expect(hp.getByRole("switch", { name: "Toggle Sunday" }), "Sunday was not restored").toHaveAttribute("aria-checked", String(wasOn), { timeout: 30_000 });
  });

  await test.step("a notification toggle persists, then restore", async () => {
    await openFromProfile(hp, /^Notification settings/, "Notification settings");

    /**
     * ESTABLISH THE PRECONDITION. "Saved Helpr availability nudges" is a
     * CHILD switch: NotificationPreferences.tsx renders it
     * `disabled={!loaded || !prefs.push_enabled}`. With the master off it is
     * correctly `disabled`, and clicking it can only ever time out. (This step
     * toggled "Daily match digest" until Q1585 removed that choice, owner
     * 2026-10-12.)
     *
     * This step assumed both parents were on, and that assumption is what kept
     * #1595 red for 221 hours — self-perpetuatingly. `keyboard-focus.spec.ts`
     * walks `page.getByRole("switch")` — EVERY switch on the screen — and
     * activates them, which turns the master push toggle off and LEAVES it
     * off. Measured on prod after tonight's run: both E2E accounts had
     * `push_enabled = false` with `updated_at` inside the run (helper
     * 23:02:59, poster 23:03:20), while every other seed account had it true.
     * So the first failure poisoned the account, and every run after it
     * started already broken.
     *
     * Turning the parents on here rather than fixing the other spec is
     * deliberate: a step that needs a precondition should assert it, not
     * inherit it from whatever ran before. That holds however the account got
     * into this state.
     */
    for (const parent of ["Push notifications master toggle"]) {
      const sw = hp.getByRole("switch", { name: parent });
      await expect(sw, `${parent} never became interactive`).toBeEnabled({ timeout: 30_000 });
      if ((await sw.getAttribute("aria-checked")) !== "true") {
        const on = hp.waitForResponse(
          (r) => r.request().method() === "POST" && r.url().includes("/rest/v1/notification_preferences") && r.ok(),
          { timeout: 60_000 },
        );
        await sw.click();
        await on;
        await expect(sw, `${parent} did not turn on`).toHaveAttribute("aria-checked", "true", { timeout: 30_000 });
      }
    }

    const NUDGES = "Saved Helpr availability nudges";
    await openNotificationGroups(hp);
    const child = hp.getByRole("switch", { name: NUDGES });
    await expect(child, "the nudges switch is still disabled — its parent is off").toBeEnabled({ timeout: 30_000 });
    const was = await child.getAttribute("aria-checked");
    /**
     * Wait for the WRITE, never a fixed timeout.
     *
     * NotificationPreferences.tsx:240 flips local state optimistically BEFORE
     * :244 awaits the upsert, so the `not.toHaveAttribute` two lines down is
     * satisfied by local state alone and proves nothing about the server. The
     * old `waitForTimeout(1_500)` then reloaded the page — and on the `slow`
     * rotation row the fixture injects 3-8s of latency into EVERY Supabase
     * call (fixtures.ts:205), so the reload tore the context down before the
     * POST ever reached PostgREST. The toggle "did not persist" because it was
     * never sent. e2e-journeys #1595, both engines, every `slow` night.
     *
     * The availability step 20 lines above already does this correctly; this
     * was the last bare timeout in the file. Register the listener BEFORE the
     * click, or a fast response can land first.
     */
    const savedPref = () =>
      hp.waitForResponse(
        (r) => r.request().method() === "POST" && r.url().includes("/rest/v1/notification_preferences") && r.ok(),
        { timeout: 60_000 },
      );
    let wrote = savedPref();
    await child.click();
    await expect(child).not.toHaveAttribute("aria-checked", String(was));
    await assertHealthy(hp, "toggle flipped");
    await wrote;
    await hp.reload();
    await openNotificationGroups(hp);
    await expect(hp.getByRole("switch", { name: NUDGES }), "the toggle did not persist").not.toHaveAttribute("aria-checked", String(was), { timeout: 30_000 });
    await journey.milestone(hp, "notification-toggled");
    wrote = savedPref();
    await hp.getByRole("switch", { name: NUDGES }).click();
    await wrote;
    await hp.reload();
    await openNotificationGroups(hp);
    await expect(hp.getByRole("switch", { name: NUDGES }), "the toggle was not restored").toHaveAttribute("aria-checked", String(was), { timeout: 30_000 });
  });

  await test.step("poster saves the Helpr, finds them in Saved Helprs, removes them", async () => {
    /**
     * Wait for the WRITE, never the heart (Q280). SaveHelperButton flips its
     * label OPTIMISTICALLY before it awaits the favorite_helpers insert, so
     * "Unsave Helpr" being visible proves nothing about the server. On the
     * `slow` row every backend call is held 3-8s in the route handler, and the
     * page.goto inside openFromProfile tore the page down first: in e2e-journeys
     * run 35905284660 (WebKit) the trace shows the POST with status -1, the
     * API gateway logged no POST from that browser at all, and Saved Helprs
     * rendered "1 saved" without Hallie. Same class as the notification toggle above.
     * Listener registered BEFORE the click, or a fast response lands first.
     */
    const favoriteWrite = (method: "POST" | "DELETE") =>
      pp.waitForResponse(
        (r) => r.request().method() === method && r.url().includes("/rest/v1/favorite_helpers") && r.ok(),
        { timeout: 60_000 },
      );
    await pp.goto(`/user/${helper.user.id}`);
    // The heart is named "Save Helpr" while it still loads whether this Helpr is saved (data-save-helper-loading), and a
    // plain name "Save Helpr" also matches "Unsave Helpr". Read too early, a saved Helpr looked unsaved and the next
    // press UNSAVED them (e2e-journeys 52564987270: GET, DELETE, never a POST). So: the loaded heart, by exact name.
    const save = pp.getByRole("button", { name: /^Save Helpr$|^Unsave Helpr$/ }).first();
    const heart = (name: "Save Helpr" | "Unsave Helpr") => pp.getByRole("button", { name, exact: true }).first();
    await expect(save).toBeVisible({ timeout: 30_000 });
    await expect(pp.locator("[data-save-helper-loading]"), "the heart never learned whether this Helpr is saved").toHaveCount(0, { timeout: 30_000 });
    await assertHealthy(pp, "helper public profile");
    // The seed (scripts/audit/prod-seed.mjs fav:helper) saves this pair, and
    // prod-audit's saved-helprs surfaces need a non-empty list: put a
    // pre-existing save back at the end instead of leaving the tab empty.
    const wasSaved = (await save.getAttribute("aria-label")) === "Unsave Helpr";
    if (wasSaved) {
      const removed = favoriteWrite("DELETE");
      await save.click(); // start from a clean state
      await removed;
      await expect(heart("Save Helpr")).toBeVisible();
    }
    const saved = favoriteWrite("POST");
    await heart("Save Helpr").click();
    await expect(heart("Unsave Helpr")).toBeVisible({ timeout: 20_000 });
    await saved;
    await journey.milestone(pp, "helper-saved");
    await openFromProfile(pp, /^Saved Helprs/, "Saved Helprs");
    await expect(pp.getByText(/Hallie/).first(), "the saved Helpr is not in Saved Helprs").toBeVisible({ timeout: 30_000 });
    await journey.milestone(pp, "saved-helprs-list");
    await pp.goto(`/user/${helper.user.id}`);
    const unsaved = favoriteWrite("DELETE");
    await heart("Unsave Helpr").click();
    await expect(heart("Save Helpr")).toBeVisible({ timeout: 20_000 });
    await unsaved;
    if (wasSaved) {
      const restored = favoriteWrite("POST");
      await heart("Save Helpr").click();
      await restored;
    }
  });

  await test.step("poster saves a search from Browse, sees it, deletes it", async () => {
    // Two pages drive this journey; the helper's was used last. A background
    // page gets no animation frames, so Playwright's "stable" check on the
    // Filters sheet's chip never completes (measured locally 2026-10-21: the
    // click waits 20s with the chip static; nightly-red #2436). Front first.
    await pp.bringToFront();
    // FTU-0358: the "Save this search" pill is the one way to save (the Saved searches dialog only lists them now).
    // A unique search word (?q=) gives the saved search a name this run can find: “<word>” in Jobs.
    const name = `Journey ${RUN}`;
    await pp.goto(`/jobs?q=${encodeURIComponent(name)}`); // the feed (Jobs > Browse) since 2026-10-19, Q2205
    await pp.getByTestId("save-search").filter({ visible: true }).first().click();
    await pp.getByRole("dialog").getByRole("button", { name: "Save search" }).click();
    await pp.getByRole("button", { name: "Filters" }).first().click();
    await pp.getByRole("dialog").getByRole("button", { name: /Saved searches/i }).click();
    // By NAME: the Filters sheet also holds a "Saved searches" row, so a text
    // filter matched both dialogs (strict-mode violation, nightly-red 2436).
    const dialog = pp.getByRole("dialog", { name: /^Saved searches$/i });
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    // The search word is in the row's name and in its line of filters; one row is what is asked for.
    await expect(dialog.getByText(name).first(), "the saved search did not appear in the list").toBeVisible({ timeout: 20_000 });
    await assertHealthy(pp, "saved search created");
    await journey.milestone(pp, "saved-search");
    const row = dialog.locator("div").filter({ hasText: name }).filter({ has: pp.getByRole("button", { name: "Delete saved search" }) }).last();
    await row.getByRole("button", { name: "Delete saved search" }).click();
    // FTU-0203: the first tap turns the bin into "Delete?"; the second one deletes. This looked for "Delete" with no
    // question mark and skipped it when absent, so nothing was ever deleted (e2e-journeys 52564987270).
    await dialog.getByRole("button", { name: "Delete?", exact: true }).click();
    await expect(dialog.getByText(name), "the saved search was not deleted").toHaveCount(0, { timeout: 20_000 });
    await dialog.getByRole("button", { name: "Close" }).last().click();
    // Leave Browse unfiltered for the next person on this account.
    await pp.getByRole("button", { name: "Filters" }).first().click();
    const clear = pp.getByRole("dialog").getByRole("button", { name: /clear/i }).first();
    if (await clear.isVisible().catch(() => false)) await clear.click();
  });

  await hctx.close();
  await pctx.close();
});

const j8 = scenarioTitle({ journey: "settings-signout", persona: "both", state: "approved", rotation, outcome: "smooth" });
test(j8, async ({ browser, request, journey }) => {
  test.setTimeout(8 * 60_000);
  test.skip(filteredOut(j8), "SCENARIO pins another scenario");
  const avail = sessionsAvailable();
  test.skip(!avail.ok, avail.why);
  const helper = await getSession(request, "helper");
  const ctx = await newUserContext(browser, helper, { rotation });
  const page = journey.track("helper", await ctx.newPage());

  // Board 18 (2026-10-20): the You tab lists Money · Notification settings · Settings ·
  // Contact support (YouMenu.tsx; renamed from "Alerts" in a97beb6631, 2026-10-21); the
  // account rows live one level down in You › Settings (board 52). Each row is
  // opened from the screen it now sits on. On /profile the row is found inside
  // the You menu (section "You"): the top bar has its own inbox button.
  for (const [from, button, heading] of [
    ["/profile", /^Money/, "Money"],
    ["/profile", /^Notification settings/, "Notification settings"],
    ["/profile", /^Contact support/, "Contact support"],
    ["/profile", /^Settings/, "Settings"],
    ["/profile?tab=settings", /^Account and security/, "Account and security"],
    ["/profile?tab=settings", /^Color and text/, "Color and text"],
    ["/profile?tab=settings", /^Legal and policies/, "Legal and policies"],
    ["/profile?tab=settings", /^Account standing/, "Account standing"],
  ] as const) {
    await test.step(`${heading} opens`, async () => {
      await page.goto(from);
      const ready = from === "/profile" ? page.getByRole("button", { name: "Log out" }) : page.getByRole("button", { name: button });
      await expect(ready.first(), "the page never finished loading").toBeVisible({ timeout: 45_000 });
      const scope = from === "/profile" ? page.getByRole("region", { name: "You", exact: true }) : page;
      await scope.getByRole("button", { name: button }).filter({ visible: true }).first().click();
      await expect(page.getByRole("heading", { level: 1 }).first(), `${heading} did not open`).toContainText(new RegExp(heading.split(" ")[0], "i"), { timeout: 30_000 });
      await assertHealthy(page, heading);
      await journey.milestone(page, `settings-${heading}`);
    });
  }

  // Log Out currently signs the account out EVERYWHERE (supabase-js default
  // scope "global"; filed in docs/OPEN.md). On a shared account that kicks
  // every other lane out, so it runs only where nothing else holds the
  // account: the nightly CI job, which sets JOURNEY_GLOBAL_SIGNOUT_OK=1.
  if (process.env.JOURNEY_GLOBAL_SIGNOUT_OK !== "1") {
    test.info().annotations.push({
      type: "uncovered",
      description: "sign out / sign back in not driven locally: Log Out revokes every session of the shared account (OPEN.md). Runs in e2e-journeys.yml.",
    });
    await ctx.close();
    return;
  }

  await test.step("sign out", async () => {
    await page.goto("/profile");
    await page.getByRole("button", { name: "Log Out" }).click();
    await expect(page.getByRole("heading", { name: "Log Out?" }), "Log Out asked for no confirmation").toBeVisible({ timeout: 10_000 });
    await journey.milestone(page, "log-out-confirm");
    await page.getByRole("button", { name: "Log Out" }).last().click();
    await expect.poll(async () => page.evaluate((k) => localStorage.getItem(k), AUTH_STORAGE_KEY), { timeout: 20_000, message: "the session is still stored after Log Out" }).toBeNull();
    forgetSession("helper"); // Log Out revoked every helper session, including the cached one
    await expect(page).not.toHaveURL(/\/profile/, { timeout: 20_000 });
    await page.goto("/jobs");
    await expect(page, "a signed-out visitor reached /jobs").toHaveURL(/\/(login|signup|$)|\/\?/, { timeout: 30_000 });
    await assertHealthy(page, "signed out");
    await journey.milestone(page, "signed-out");
  });

  await test.step("sign back in", async () => {
    /* A FRESH SESSION MINTED WITH THE SERVICE ROLE, put where the app keeps
       its own, then the app is reloaded onto it. This used to type the
       helper's password into /login (CI) or open a one-time link (local).
       Once Supabase Auth CAPTCHA is on (docs/OPEN.md Q1314), GoTrue refuses a
       password grant that carries no Turnstile token, and this build has no
       widget token to send, so the typed sign-in could only ever be refused.
       What this step proves is unchanged: after Log Out revoked every helper
       session, a NEW session lands the helper back on their own profile.
       Driving the login form itself under CAPTCHA is docs/OPEN.md Q1420. */
    const fresh = await getSession(request, "helper", true);
    await page.goto("/login");
    await page.evaluate(([k, v]) => window.localStorage.setItem(k, v), [AUTH_STORAGE_KEY, JSON.stringify(fresh)] as const);
    await page.goto("/home");
    await page.waitForTimeout(8_000);
    await journey.milestone(page, "after-sign-in-landing");
    test.info().annotations.push({ type: "sign-in-landing", description: page.url().replace(/#.*/, "#…") });
    // The helper's OWN name, read from their profile row with the fresh
    // session: a typed "Hallie Helper" went stale when prod's helper-e2e row
    // came to say "E2E Helper" (e2e-journeys 37926437936, 2026-10-09). The
    // heading is profile.full_name trimmed (Profile.tsx `displayName`).
    // Since 2026-10-09 (59f14c55a, owner) the page's h1 is "Profile" and the
    // name is IdentityHeader's h2 beside the photo; this asserted the name as
    // the h1 and failed every night after (38157785191, 38181872855) while the
    // page showed heading "E2E Helper" [level=2]. The levels come from the
    // app's own contract, pinned by profileLandingHeadingContract.test.tsx.
    const who = await request.get(`${SUPABASE_URL}/rest/v1/profiles?user_id=eq.${fresh.user.id}&select=full_name`, { headers: rest(fresh) });
    expect(who.ok(), `reading the helper's name: HTTP ${who.status()}`).toBe(true);
    const name = ((await who.json()) as Array<{ full_name: string | null }>)[0]?.full_name?.trim() ?? "";
    expect(name, "the helper's profile row has no full_name to sign back in as").not.toBe("");
    await page.goto("/profile");
    await expect(page.getByRole("heading", { name: PROFILE_PAGE_TITLE, exact: true, level: 1 }), "the signed-in /profile landing did not load").toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("heading", { name, exact: true, level: PROFILE_NAME_HEADING_LEVEL }), "not signed back in as the helper").toBeVisible({ timeout: 30_000 });
    await assertHealthy(page, "signed back in");
    await journey.milestone(page, "signed-back-in");
  });
  await ctx.close();
});
