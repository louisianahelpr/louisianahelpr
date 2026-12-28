import { test, expect, buildFakeProfile, FAKE_HELPER, installSupabaseMocks, mockRpc, mockTable, seedAuthedSession, type FakeUser, type MockRule } from "./fixtures";
import { DATE } from "./seedData";
import { readFileSync } from "node:fs";

// App Store product-page screenshots, generated from the real app (1.0.4 refresh, owner 11-02: "refresh the App
// Store pictures"). OPT-IN, never part of CI: it makes marketing images and asserts only that each one shows the
// app working (populated, no error, no login form).
//
//   RUN_APPSTORE_SHOTS=1 PLAYWRIGHT_WEB_SERVER=1 \
//     npx playwright test --project=happy-path appstore-screenshots
//
// These are the RAW frames. The store set is made from them, each with a caption and in newcomer order (FTU-1567):
//   node scripts/caption-appstore-screenshots.mjs e2e-artifacts/appstore
//
// It drives the ACTUAL signed-in app with every Supabase call answered by the happy-path mocks (fixtures.ts), so
// the sample content below is all there is: no real member, listing or message is ever read, and no request
// reaches the live backend. The "nothing reaches the backend" half is not assumed, it is checked on every shot
// (see `assertNothingReachedTheNetwork`) and by the write probe at the bottom.
//
// App Review rejected v1.0 under 2.3.3 for iPad shots that "only display a login screen", so every shot below waits
// for content that proves the screen is populated.
//
// SIZES ARE EXACT. deliver picks the App Store device slot from the pixel size, and these are CSS size x
// deviceScaleFactor, never upscaled:
//   iPhone 6.9"  440 x 956  @3 = 1320 x 2868  (deliver's APP_IPHONE_67 slot, which App Store Connect shows as 6.9")
// The iPad frame is an 11" iPad's screen (820 x 1180): its words are bigger inside the caption's 2048 x 2732 picture
// (APP_IPAD_PRO_3GEN_129, exact size written by the caption script) than a 13" screen's, and it is the same layout.
// iPhone 6.7" (430 x 932 @3 = 1290 x 2796) is produced on request only (APPSTORE_SHOTS_67=1): fastlane 2.238 maps
// 1290x2796 AND 1320x2868 to the SAME slot (deliver/app_screenshot.rb DEVICE_RESOLUTIONS), so uploading both sets
// would put 16 pictures in one 10-picture slot.
const RUN = process.env.RUN_APPSTORE_SHOTS === "1";
const OUT = process.env.APPSTORE_SHOTS_DIR || "e2e-artifacts/appstore";

const DEVICES = [
  { key: "iphone69", css: { width: 440, height: 956 }, scale: 3 },
  { key: "ipad13", css: { width: 820, height: 1180 }, scale: 2.5 },
  ...(process.env.APPSTORE_SHOTS_67 === "1" ? [{ key: "iphone67", css: { width: 430, height: 932 }, scale: 3 }] : []),
];

const SUPABASE_HOST = "fncmgoasalhdgfwzhsqa.supabase.co";

// The signed-in member: a made-up name on the happy-path helper account (every account posts and works).
const SHOT_USER: FakeUser = { ...FAKE_HELPER, fullName: "Camille Thibodeaux" };

/*
 * DATES ARE RELATIVE AND created_at IS MORE THAN 20 MINUTES OLD. `useDashboardFilters.ts` drops a job whose
 * `date_needed` is before today, and hides a job younger than the free-tier early-access window (20 minutes,
 * src/lib/earlyAccess.ts) from this viewer. Hardcoded dates emptied this feed once (2026-09-15..21) while the spec
 * kept passing; the `shown.length` check below is what notices if it empties again.
 */
// Every shot is taken at half past two in the afternoon, Louisiana time, today: no chat at midnight.
const TODAY_CT = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
const SHOT_TIME = Date.parse(`${TODAY_CT}T14:30:00-06:00`);
const AGO = (minutes: number) => new Date(SHOT_TIME - minutes * 60_000).toISOString();

const POSTERS = ["Danielle P.", "Tre B.", "Marie H.", "Eli T.", "Renee G.", "Andre S.", "Lucas M.", "Nora V."];
const posterId = (i: number) => `cc000000-0000-4000-8000-00000000000${i + 1}`;

type JobFields = { title: string; category: string; budget: number; parish: string; location: string; latitude: number; longitude: number; date_needed: string; description: string; created_at: string } & Record<string, unknown>;
const job = (i: number, j: JobFields) => ({
  id: `aa000000-0000-4000-8000-00000000000${i + 1}`,
  status: "open", payment_status: "escrow", is_urgent: false, is_group_job: false, helpers_needed: 1,
  // The fee stamp create-payment puts on every job today (src/lib/helprFlatFee.ts), so "you earn" is the real figure.
  helper_fee_percent: 10, helper_fee_flat_cents: 70,
  credential_tier: 0, is_seed: false, customer_id: posterId(i), start_time: "09:00:00",
  ...j,
});

const FEED_JOBS = [
  job(0, { title: "Mow and edge a corner lot", category: "yard_work", budget: 85, parish: "Lafayette",
    location: "Lafayette, LA", latitude: 30.2, longitude: -92.05, date_needed: DATE(3),
    description: "Front and back, about a quarter acre. Bagging the clippings preferred.", created_at: AGO(95) }),
  job(1, { title: "Deep clean before move-out", category: "cleaning", budget: 220, parish: "Lafayette",
    location: "Lafayette, LA", latitude: 30.18, longitude: -92.03, date_needed: DATE(1), start_time: "13:00:00",
    description: "Two bedroom, one bath. Kitchen, bath, floors, and the inside of the windows. It is empty, so nothing to move. I have the mop and bucket.", created_at: AGO(45) }),
  job(2, { title: "Help unloading a moving truck", category: "moving", budget: 140, parish: "Lafayette",
    location: "Youngsville, LA", latitude: 30.0996, longitude: -91.9901, date_needed: DATE(5), start_time: "08:00:00",
    is_group_job: true, helpers_needed: 2,
    description: "26-foot truck to a second floor apartment. About three hours.", created_at: AGO(150) }),
  job(3, { title: "Fix a leaking kitchen faucet", category: "plumbing", budget: 110, parish: "Lafayette",
    location: "Broussard, LA", latitude: 30.1471, longitude: -91.9612, date_needed: DATE(2), start_time: "10:30:00",
    description: "Dripping at the base. The new cartridge is already bought.", created_at: AGO(70) }),
  job(4, { title: "Pressure wash a driveway", category: "pressure_washing", budget: 95, parish: "Lafayette",
    location: "Scott, LA", latitude: 30.2357, longitude: -92.0946, date_needed: DATE(4), start_time: "11:00:00",
    description: "Concrete drive and front walk. Mildew on the shaded side.", created_at: AGO(115) }),
  job(5, { title: "Put together a crib and dresser", category: "assembly", budget: 120, parish: "Lafayette",
    location: "Lafayette, LA", latitude: 30.21, longitude: -91.99, date_needed: DATE(6), start_time: "14:00:00",
    description: "Both still boxed, instructions inside. Haul the cardboard out after.", created_at: AGO(200) }),
  job(6, { title: "Trim low limbs on two oaks", category: "yard_work", budget: 260, parish: "Lafayette",
    location: "Carencro, LA", latitude: 30.3171, longitude: -92.049, date_needed: DATE(8), start_time: "07:30:00",
    description: "Limbs hanging over the shed roof. Bring your own pole saw.", created_at: AGO(260) }),
  job(7, { title: "Walk two dogs", category: "pet_care", budget: 45, parish: "Lafayette",
    location: "Lafayette, LA", latitude: 30.24, longitude: -92.0, date_needed: DATE(7), start_time: "08:30:00",
    description: "Both friendly, leashes by the door. About thirty minutes.", created_at: AGO(310) }),
];
const DETAIL_JOB = FEED_JOBS[1];

// ── Declutter sample ────────────────────────────────────────────────────────
// Made-up listings from made-up neighbors, with real photos that are NOT a member's: each file in store-photos/ is a
// public domain (CC0) picture, its source and license in store-photos/SOURCES.md. `file` is the photo, never an emoji
// (owner 12-27: the clip art looked fake). The buyer's price on every screen is the app's own (price + 5% + 70 cents).
const PHOTO_DIR = new URL("./store-photos/", import.meta.url);
const SELLERS = [
  { id: "dd000000-0000-4000-8000-000000000001", name: "Marie H." },
  { id: "dd000000-0000-4000-8000-000000000002", name: "Andre S." },
  { id: "dd000000-0000-4000-8000-000000000003", name: "Renee G." },
];
type Sample = { title: string; category: string; cents: number; area: string; lat: number; lng: number; seller: string; file: string; size?: "small" | "large"; stars?: number; mins: number; desc: string };
const ITEMS_SRC: Sample[] = [
  { title: "Round side table", category: "furniture", cents: 4500, area: "Lafayette", lat: 30.22, lng: -92.02, seller: SELLERS[0].id, file: "side-table", mins: 40,
    desc: "Dark wood top on metal legs. Solid, no wobble. About two feet across." },
  { title: "Red cruiser bike", category: "bikes", cents: 8000, area: "Lafayette", lat: 30.21, lng: -92.03, seller: SELLERS[2].id, file: "bicycle", mins: 75,
    desc: "Rides smooth. Tires hold air, brakes work, rear rack included." },
  { title: "Classical guitar", category: "musical_instruments", cents: 9000, area: "Lafayette", lat: 30.23, lng: -92.01, seller: SELLERS[1].id, file: "guitar", mins: 120,
    desc: "Plays well, new strings last month." },
  { title: "Two yard chairs", category: "outdoor_garden", cents: 5000, area: "Broussard", lat: 30.15, lng: -91.96, seller: SELLERS[0].id, file: "lawn-chairs", size: "large", mins: 160,
    desc: "White wood, sturdy. Selling the pair." },
  { title: "Record player", category: "electronics", cents: 6000, area: "Scott", lat: 30.24, lng: -92.09, seller: SELLERS[1].id, file: "turntable", mins: 210,
    desc: "Works great. Dust cover and cables included." },
  { title: "Accent chair", category: "furniture", cents: 0, area: "Lafayette", lat: 30.2, lng: -92.01, seller: SELLERS[2].id, file: "chair", mins: 260,
    desc: "Free. We moved and have no room for it. Come get it." },
  { title: "Pair of table lamps", category: "home_decor", cents: 3000, area: "Youngsville", lat: 30.1, lng: -91.99, seller: SELLERS[0].id, file: "lamp", mins: 300,
    desc: "Both work. Pleated shades, no stains." },
  { title: "Skateboard", category: "sports_outdoors", cents: 2500, area: "Carencro", lat: 30.32, lng: -92.05, seller: SELLERS[1].id, file: "skateboard", mins: 340,
    desc: "Wheels roll smooth. Light use." },
  { title: "Potted succulent", category: "home_decor", cents: 1200, area: "Lafayette", lat: 30.19, lng: -92.0, seller: SELLERS[2].id, file: "succulent", mins: 380,
    desc: "Healthy, in a white pot. Needs a sunny window." },
];
// The signed-in member's own listings, for Selling.
const MINE_SRC: Sample[] = [
  { title: "Two wood coffee tables", category: "furniture", cents: 6000, area: "Lafayette", lat: 30.22, lng: -92.0, seller: SHOT_USER.id, file: "coffee-tables", size: "large", mins: 90,
    desc: "Selling both together. Light wood, clean tops." },
  { title: "Blue typewriter", category: "home_decor", cents: 5500, area: "Lafayette", lat: 30.22, lng: -92.0, seller: SHOT_USER.id, file: "typewriter", mins: 180,
    desc: "All the keys work. Needs a new ribbon." },
  { title: "Leather duffel bag", category: "clothing", cents: 3500, area: "Lafayette", lat: 30.22, lng: -92.0, seller: SHOT_USER.id, file: "duffel", mins: 400,
    desc: "Broken in, no tears. Zipper runs smooth." },
];
const itemId = (i: number) => `ee000000-0000-4000-8000-0000000000${String(10 + i)}`;
const ALL_SRC = [...ITEMS_SRC, ...MINE_SRC];
const ITEMS = ALL_SRC.map((s, i) => ({
  id: itemId(i), seller_id: s.seller, status: "live", title: s.title, description: s.desc, category: s.category,
  condition_stars: s.stars ?? 4, delivery_size: s.size ?? "small", price_cents: s.cents, current_price_cents: s.cents,
  area_label: s.area, area_lat: s.lat, area_lng: s.lng, created_at: AGO(s.mins + 30), live_at: AGO(s.mins),
  porch_ok: s.seller !== SHOT_USER.id, accepts_offers: s.cents > 0, handovers: s.seller === SHOT_USER.id ? ["home"] : ["home", "porch"],
}));
const PHOTOS = ALL_SRC.map((_, i) => ({ id: `ef000000-0000-4000-8000-0000000000${String(10 + i)}`, item_id: itemId(i), storage_path: `sample/${itemId(i)}.jpg`, position: 0 }));
const DETAIL_ITEM = ITEMS[0];

/** The photo behind a storage URL (public and transformed). An unknown path throws: no shot may show a stand-in. */
function photoJpeg(path: string): Buffer {
  const i = PHOTOS.findIndex((p) => path.includes(p.item_id));
  if (i < 0) throw new Error(`no sample photo for ${path}`);
  return readFileSync(new URL(`${ALL_SRC[i].file}.jpg`, PHOTO_DIR));
}

const SEEDED_POSTER = "00000000-0000-4000-8000-00000000c1ce"; // the shared seed's poster (home's live job)
const PROFILES = [
  { id: SEEDED_POSTER, user_id: SEEDED_POSTER, first_name: "Lucas", last_name: "M.", full_name: "Lucas M.", avatar_url: null, location: "Lafayette, LA" },
  ...SELLERS.map((s) => ({ id: s.id, user_id: s.id, first_name: s.name.split(" ")[0], last_name: s.name.split(" ")[1], full_name: s.name, avatar_url: null, location: "Lafayette, LA" })),
  ...FEED_JOBS.map((j, i) => ({ id: j.customer_id, user_id: j.customer_id, first_name: POSTERS[i].split(" ")[0], last_name: POSTERS[i].split(" ")[1], full_name: POSTERS[i], avatar_url: null, location: j.location })),
];

const msg = (n: number, jobIdx: number, fromMe: boolean, content: string, minsAgo: number, read = true) => ({
  id: `3f000000-0000-4000-8000-0000000000${String(10 + n)}`, job_id: FEED_JOBS[jobIdx].id,
  sender_id: fromMe ? SHOT_USER.id : FEED_JOBS[jobIdx].customer_id, receiver_id: fromMe ? FEED_JOBS[jobIdx].customer_id : SHOT_USER.id,
  content, created_at: AGO(minsAgo), read, is_system: false,
});
const MESSAGES = [
  msg(0, 1, true, "Hi Tre! I can do this one. Is there a vacuum there?", 64),
  msg(1, 1, false, "Mine just quit. Can you bring yours?", 52),
  msg(2, 1, true, "Sure, I'll bring mine. Do you want the oven done too?", 41),
  msg(3, 1, false, "That would be great. The kitchen is the worst of it.", 33),
  msg(4, 1, true, "No problem. Is 1:00 still good?", 25),
  msg(5, 1, false, "1:00 is perfect. I'll be there to let you in.", 16),
  msg(10, 1, true, "Great. It should take me about three hours.", 9),
  msg(11, 1, false, "Sounds good. Thank you!", 6),
  msg(6, 3, true, "I can come by Wednesday morning for the faucet.", 70),
  msg(7, 3, false, "Perfect, I'll leave the cartridge on the counter.", 55),
  msg(8, 4, false, "The hose bib is on the left side of the house.", 180),
  msg(9, 2, true, "I can be one of the two. What time is the truck arriving?", 300),
];

// The switches that are on for EVERYONE on prod (public.feature_switches, read 2026-12-27; sponsor_25days left out, the
// giveaway ended Dec 25). Anything a regular member cannot see (shops, rentals, shipping, memberships, instant book)
// stays off, so no shot shows it.
const LIVE_SWITCHES = Object.fromEntries([
  "ai_support_answers", "applicant_proof", "card_hold_at_post", "checkout_nudge", "come_back_emails",
  "confirm_reminders", "declutter", "declutter_add_helpr", "declutter_haul_away", "declutter_manager",
  "declutter_moving_out", "declutter_price_hint", "declutter_refund_requests", "declutter_seller_delivery",
  "declutter_wanted", "job_reach", "payout_after_hire", "payout_setup", "quotes", "refund_requests",
  "scanner_safe_confirm_links", "sms_alerts",
].map((k) => [k, true]));

/** public.platform_settings as prod answers it (read 2026-12-27): no setup fee is charged any more. */
const PLATFORM = [{ id: "7d000000-0000-4000-8000-000000000001", customer_fee_percent: 12, helper_fee_percent: 12, hybrid_idv_enabled: false,
  idv_auto_approve_threshold: 85, onboarding_fee_cents: 0, min_supported_build: 7117, feature_flags: {} }];

function rules(): MockRule[] {
  return [
    // The member lives in Lafayette, so Declutter shows how far each item is.
    { match: (u, m) => m === "GET" && u.pathname === "/rest/v1/profiles" && (u.searchParams.get("user_id") ?? "").includes(SHOT_USER.id),
      handle: () => ({ status: 200, body: [{ ...buildFakeProfile(SHOT_USER), location: "Lafayette, LA", zip_code: "70501", latitude: 30.2241, longitude: -92.0198 }] }) },
    mockRpc("get_public_platform_settings", PLATFORM),
    mockRpc("declutter_browse", { items: ITEMS, total: ITEMS.length, more: false }),
    mockRpc("declutter_my_item_view_counts", MINE_SRC.map((_, i) => ({ item_id: itemId(ITEMS_SRC.length + i), views: [8, 9, 6][i] }))),
    mockTable("notifications", []),
    mockRpc("feature_switches_for_me", LIVE_SWITCHES),
    // No stars or review counts anywhere: a made-up rating on a product page would be a fake review.
    mockRpc("get_public_profile_stats", []),
    mockRpc("declutter_visible_reviews", []),
    mockTable("open_jobs_browse", FEED_JOBS, { honorFilters: true }),
    // No jobs of the member's own: the job page then treats the viewer as a Helpr who can apply, and no badge asks for them.
    mockTable("jobs", []),
    mockRpc("get_message_thread_job_titles", FEED_JOBS.map((j) => ({ job_id: j.id, title: j.title }))),
    // Nothing that reads as a problem on Home: no disputes, no fix requests.
    mockTable("disputes", []),
    mockTable("job_revisions", []),
    mockTable("declutter_items", ITEMS, { honorFilters: true }),
    mockTable("declutter_item_photos", PHOTOS, { honorFilters: true }),
    // Every made-up person, whichever ids were asked for (the client keys by id, so extras are harmless).
    mockRpc("get_safe_profiles", PROFILES),
    // Sample threads with recent times (the shared seed's are dated 2026-08-14).
    mockTable("messages", MESSAGES, { honorFilters: true }),
    // No gift card banner on Post a job: the shared seed gives this member two.
    mockTable("gift_cards", []),
  ];
}

const SHOTS = [
  { slug: "02-jobs", url: "/jobs", wait: FEED_JOBS[0].title },
  { slug: "03-job", url: `/jobs/${DETAIL_JOB.id}`, wait: DETAIL_JOB.title },
  { slug: "04-post-job", url: "/post-job", wait: "" },
  { slug: "05-declutter", url: "/declutter", wait: ITEMS_SRC[0].title },
  { slug: "06-declutter-item", url: `/declutter/item/${DETAIL_ITEM.id}`, wait: DETAIL_ITEM.title },
  { slug: "07-selling", url: "/declutter?tab=selling", wait: MINE_SRC[0].title },
  { slug: "08-messages", url: `/messages?userId=${DETAIL_JOB.customer_id}&jobId=${DETAIL_JOB.id}`, wait: "Sounds good. Thank you!" },
];

/**
 * The screens as the App Store build draws them. In a browser an iPad-wide page gets the website's left rail, which the
 * iPad app never shows (useIsWebDesktop is false there), and the paid Bump row, which the app hides. Capacitor's own
 * custom-platform hook makes the bundle answer "ios"; its plugins fall back to their web versions.
 * The Keychain plugin has no such fallback (its iOS half would call itself forever), so it gets an empty in-memory one.
 */
async function asTheIphoneApp(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    const kept = new Map<string, unknown>();
    const keychain: Record<string, (o: { prefixedKey: string; data?: unknown }) => unknown> = {
      setSynchronizeKeychain: () => undefined,
      internalGetItem: (o) => ({ data: kept.get(o.prefixedKey) ?? null }),
      internalSetItem: (o) => void kept.set(o.prefixedKey, o.data),
      internalRemoveItem: (o) => ({ success: kept.delete(o.prefixedKey) }),
      internalClearItemsWithPrefix: () => kept.clear(),
      internalGetPrefixedKeys: () => ({ keys: [...kept.keys()] }),
    };
    Object.assign(window, {
      CapacitorCustomPlatform: { name: "ios", plugins: {} },
      Capacitor: {
        PluginHeaders: [{ name: "SecureStorage", methods: Object.keys(keychain).map((name) => ({ name, rtype: "promise" })) }],
        nativePromise: async (_plugin: string, method: string, options: { prefixedKey: string }) => keychain[method](options),
      },
    });
  });
  // The app looks for its live update on the website: none here, and nothing else outside this machine is asked.
  await page.route(/^https:\/\/www\.louisianahelpr\.com\//, (r) => r.abort());
}

/** Registered after the mocks, so it answers first. */
async function servePhotos(page: import("@playwright/test").Page) {
  await page.route((u) => u.hostname === SUPABASE_HOST && u.pathname.startsWith("/storage/v1/"), (r) =>
    r.fulfill({ status: 200, contentType: "image/jpeg", headers: { "access-control-allow-origin": "*" }, body: photoJpeg(new URL(r.request().url()).pathname) }));
}

/** Words no store picture may carry: closed sections, retired fees and prices, the giveaway, test rows, errors. */
const NEVER = /\bSoon\b|\bShops\b|\bHomes\b|\bExplore\b|[Ss]etup fee|a mile\b|Bump to the top|25 Days|[Gg]iveaway|[Hh]oliday|SEED|\bTEST\b/;

/**
 * Proof, per shot, that the live backend was never reached: every response from the Supabase host must have been
 * answered by page.route (Playwright gives a fulfilled response no server address), and none may come from a
 * service worker (the happy-path project blocks them; this checks it held).
 */
function watchBackend(page: import("@playwright/test").Page) {
  const reached: string[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (r) => {
    if (!r.url().includes(SUPABASE_HOST)) return;
    pending.push((async () => {
      const addr = await r.serverAddr().catch(() => null);
      if (addr || r.fromServiceWorker()) reached.push(`${r.request().method()} ${r.url()}`);
    })());
  });
  return async () => {
    await Promise.all(pending);
    expect(reached, "a request reached the live backend").toEqual([]);
  };
}

for (const device of DEVICES) {
  test.describe(device.key, () => {
    // A Lafayette location, so Declutter shows distances instead of asking for the location.
    test.use({ deviceScaleFactor: device.scale, geolocation: { latitude: 30.2241, longitude: -92.0198 }, permissions: ["geolocation"] });

    for (const shot of SHOTS) {
      test(`screenshot ${shot.slug}`, async ({ page, context, baseURL }) => {
        test.skip(!RUN, "opt-in: set RUN_APPSTORE_SHOTS=1 (see the note above)");
        test.setTimeout(60_000);
        await seedAuthedSession(context, SHOT_USER, baseURL ?? "");
        await asTheIphoneApp(page);
        await installSupabaseMocks(page, { user: SHOT_USER, rules: rules() });
        await servePhotos(page);
        const checkBackend = watchBackend(page);
        await page.addInitScript((userId) => {
          try {
            localStorage.setItem("helpr_onboarding", JSON.stringify({ seen: true, completed: true }));
            localStorage.setItem("helpr_welcomed", "1");
            // The first-visit tips, already closed.
            localStorage.setItem("lh.declutter.memberIntroSeen", "9");
            localStorage.setItem(`helpr_browse_how_it_works_${userId}`, "1");
          } catch { /* no-storage guard */ }
        }, SHOT_USER.id);
        await page.clock.setFixedTime(SHOT_TIME);
        await page.setViewportSize(device.css);
        await page.goto(shot.url);
        await page.waitForTimeout(2500);

        // MapKit JS cannot load offline, so a map panel would show "The map isn't available right now". Use the list.
        const listToggle = page.getByRole("button", { name: /list view|show list|hide the map/i }).first();
        if (await listToggle.isVisible().catch(() => false)) {
          await listToggle.click().catch(() => {});
          await page.waitForTimeout(1200);
        }

        // Declutter asks before it uses the location; the context already granted it (Lafayette), so take the offer.
        const useLocation = page.getByRole("button", { name: "Use my location" }).first();
        if (await useLocation.isVisible().catch(() => false)) {
          await useLocation.click().catch(() => {});
          await page.waitForTimeout(1200);
        }

        if (shot.wait) {
          await expect(page.getByText(shot.wait, { exact: false }).filter({ visible: true }).first(), `${shot.slug} never rendered ${JSON.stringify(shot.wait)}`)
            .toBeVisible({ timeout: 10_000 });
        }
        await page.waitForLoadState("networkidle").catch(() => {});
        await page.waitForTimeout(800);

        const text = (await page.textContent("body")) ?? "";
        expect(text, `${shot.slug} shows an error banner`).not.toMatch(/isn't available right now|something went wrong|couldn't load/i);
        expect(text.trim().length, `${shot.slug} rendered almost nothing`).toBeGreaterThan(80);
        expect(text, `${shot.slug} is a login screen`).not.toMatch(/Forgot Password\?/i);
        const seen = await page.locator("body").innerText();
        expect(seen.match(NEVER)?.[0] ?? null, `${shot.slug} shows something it must not`).toBeNull();
        if (shot.slug.includes("declutter")) {
          // One buyer price, the same on the card and on the item page: price + 5% + 70 cents.
          const c = DETAIL_ITEM.price_cents;
          expect(seen).toContain(`$${((c + Math.round(c * 0.05) + 70) / 100).toFixed(2)}`);
        }
        if (shot.url === "/jobs") {
          // POPULATED, not merely non-empty: the empty feed also clears the checks above.
          const shown = FEED_JOBS.filter((j) => text.includes(j.title));
          expect(shown.length, `${shot.slug} captured an EMPTY FEED; every FEED_JOBS date_needed must be DATE(n)`).toBeGreaterThan(0);
        }

        // JPEG at quality 70: full resolution, no alpha, and small enough for git (scripts/check-asset-weight.mjs).
        await page.screenshot({ path: `${OUT}/${device.key}-${shot.slug}.jpg`, type: "jpeg", quality: 70, fullPage: false });
        await checkBackend();
      });
    }
  });
}

// The write probe: a Declutter write sent from the page is answered by the mock and never leaves the machine. The
// live backend would refuse this fake session (401); the mock answers 200 with no server address.
test("screenshot write probe: writes never reach the backend", async ({ page, context, baseURL }) => {
  test.skip(!RUN, "opt-in: set RUN_APPSTORE_SHOTS=1 (see the note above)");
  await seedAuthedSession(context, SHOT_USER, baseURL ?? "");
  await installSupabaseMocks(page, { user: SHOT_USER, seed: true, rules: rules() });
  await page.goto("/home");
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/rpc/declutter_create_item")),
    page.evaluate(async (host) => {
      await fetch(`https://${host}/rest/v1/rpc/declutter_create_item`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    }, SUPABASE_HOST),
  ]);
  expect(await resp.serverAddr(), "the write reached a server").toBeNull();
  expect(resp.status()).toBe(200);
  expect(await page.evaluate(() => navigator.serviceWorker?.controller ?? null), "a service worker controls the page").toBeNull();
});

// Proof this spec can fail. The defect it exists to catch is a feed that silently EMPTIES while the spec stays
// green, which is what happened for six days when the FEED_JOBS `date_needed` literals expired. With `<` flipped to
// `>` the filter drops every FUTURE-dated job, and the `shown.length` assertion is what notices.
// @mutate src/hooks/useDashboardFilters.ts | lastDay.slice(0, 10) < todayLocalDate | lastDay.slice(0, 10) > todayLocalDate
