/**
 * Declutter's notices on the real backend, between the two shared seed accounts (helper-e2e sells, poster-e2e buys).
 * Nothing is ever paid: Declutter money runs on live Stripe, so both legs stop before Pay.
 *
 *   DEC-481  an offer writes the seller's 'New offer' (type declutter_offers, link ...&offer=<id>) and no email at all: a
 *            test account is never mailed, and email_declutter_notice stops before the call is made (a member's email
 *            is proven in src/test/pglite/declutterNoticesEmail.pglite.mjs); the seller's counter marks that row read
 *            and tells the buyer.
 *   DEC-424  the buyer posts a Wanted; the seller's alert opens I have this with the matching listing picked; the
 *            seller sends a price; the buyer accepts it from the notice's link and reaches checkout; the post is closed.
 *
 * Runs in the whole-project journeys job, not the notifications suite, whose request budget is sized for its own legs.
 *
 * @mutate-exempt Subject is deployed RPCs, triggers and send-notification-email reached on the live backend; the vacuity gate never deploys them. The producer registry entries that name this file are mutation-proven in src/test/notificationProducersCovered.test.ts.
 */
import type { APIRequestContext } from "@playwright/test";
import {
  test,
  expect,
  assertHealthy,
  getSession,
  newUserContext,
  rest,
  sessionsAvailable,
  skipUncovered,
  E2E_TITLE_MARKER,
  SUPABASE_URL,
  type Session,
} from "./fixtures";
import { serviceKey } from "./throwaway";
import { srFetch } from "../serviceRoleFetch";
import { ensureDeclutterFixture } from "../prod-audit/declutterFixture";

const avail = sessionsAvailable();
const RUN = Date.now().toString(36).slice(-6);
/** A word no other listing or post carries, letters only, so the Wanted match can only be this run's own listing. */
const ODD_WORD = `zq${RUN.replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)])}`;
const REST = `${SUPABASE_URL}/rest/v1`;

type Notice = { id: string; title: string; link: string | null; read: boolean };
type Cleanup = (label: string, fn: () => Promise<unknown>) => void;

/** One service-role read or delete; the key only ever goes through srFetch (never a Playwright trace). */
async function sr<T>(key: string, method: "GET" | "POST" | "DELETE", path: string, data?: unknown): Promise<T> {
  const r = await srFetch(key, method, `${REST}/${path}`, { data, extra: { Prefer: "return=representation" } });
  const body = await r.text();
  if (!r.ok()) throw new Error(`${method} ${path.split("?")[0]}: HTTP ${r.status()} ${body.slice(0, 200)}`);
  return (body ? JSON.parse(body) : null) as T;
}

async function rpc<T>(api: APIRequestContext, s: Session, name: string, data: Record<string, unknown>): Promise<T> {
  const r = await api.post(`${REST}/rpc/${name}`, { headers: rest(s), data });
  const body = await r.text();
  expect(r.ok(), `${name}: HTTP ${r.status()} ${body.slice(0, 300)}`).toBe(true);
  return (body ? JSON.parse(body) : null) as T;
}

/** The account's own notices matching `filter`, written since `since`, newest first (read with their own session). */
async function notices(api: APIRequestContext, s: Session, filter: string, since: string): Promise<Notice[]> {
  const r = await api.get(
    `${REST}/notifications?user_id=eq.${s.user.id}&${filter}&created_at=gte.${encodeURIComponent(since)}&select=id,title,link,read&order=created_at.desc`,
    { headers: rest(s) },
  );
  expect(r.ok(), `read notifications: HTTP ${r.status()}`).toBe(true);
  return (await r.json()) as Notice[];
}

async function oneNotice(api: APIRequestContext, s: Session, filter: string, since: string, what: string): Promise<Notice> {
  await expect.poll(async () => (await notices(api, s, filter, since)).length, { message: what, timeout: 30_000 }).toBeGreaterThan(0);
  return (await notices(api, s, filter, since))[0];
}

/** A live listing of the seller's (the admin approves it if it is held for a check), and a card on file for the buyer. Everything is removed when the test ends. */
async function setUp(api: APIRequestContext, admin: Session, seller: Session, buyer: Session, key: string, since: string, label: string, cleanup: Cleanup) {
  // Cleanups run last first, so these are registered in reverse: notices last, after everything that could write one.
  for (const s of [seller, buyer]) {
    cleanup("delete this run's Declutter notices", () =>
      sr(key, "DELETE", `notifications?user_id=eq.${s.user.id}&type=like.declutter_*&created_at=gte.${encodeURIComponent(since)}`),
    );
  }
  // An offer needs a card on file. This one is made up and is never charged; a real one is used as it stands.
  const cards = await sr<unknown[]>(key, "GET", `declutter_buyer_cards?user_id=eq.${buyer.user.id}&select=user_id`);
  if (cards.length === 0) {
    const fake = { stripe_customer_id: `cus_e2e${RUN}`, payment_method_id: `pm_e2e${RUN}` };
    cleanup("delete the made-up card", () =>
      sr(key, "DELETE", `declutter_buyer_cards?user_id=eq.${buyer.user.id}&stripe_customer_id=eq.${fake.stripe_customer_id}&payment_method_id=eq.${fake.payment_method_id}`),
    );
    await sr(key, "POST", "declutter_buyer_cards", { user_id: buyer.user.id, ...fake, brand: "visa", last4: "4242", card_mode: "live" });
  }
  const fixture = await ensureDeclutterFixture(api, { helper: seller, admin }, `${E2E_TITLE_MARKER} ${label} ${RUN}`, key);
  cleanup("remove the listing", () => fixture.undo(api));
  const itemId = fixture.liveId;
  if (!itemId) throw new Error(`the Declutter fixture made no live listing: ${fixture.log.join(" | ").slice(0, 400)}`);
  // The cart line outlives its listing (ON DELETE SET NULL), and an unpaid one would later strike the buyer: remove it first.
  cleanup("remove the cart line", () => sr(key, "DELETE", `declutter_cart_items?item_id=eq.${itemId}`));
  return itemId;
}

test.describe("Declutter notices", () => {
  test.skip(!avail.ok, avail.why);

  test("an offer tells the seller, and countering it marks that notice read", async ({ request, journey }) => {
    test.setTimeout(240_000);
    const key = serviceKey();
    if (!key) skipUncovered("Declutter offer notices", "SUPABASE_SERVICE_ROLE_KEY is not available: the listing and the card on file cannot be set up.");
    const admin = await getSession(request, "admin");
    const seller = await getSession(request, "helper");
    const buyer = await getSession(request, "poster");
    const since = new Date(Date.now() - 60_000).toISOString();
    const itemId = await setUp(request, admin, seller, buyer, key, since, "offer", journey.cleanup);

    const offerId = await rpc<string>(request, buyer, "declutter_make_offer", { p_item_id: itemId, p_amount_cents: 3000 });
    const offerNotice = `type=eq.declutter_offers&link=eq.${encodeURIComponent(`/declutter?tab=selling&offer=${offerId}`)}`;
    const told = await oneNotice(request, seller, offerNotice, since, "the seller is told about the offer");
    expect(told.title).toBe("New offer");
    expect(told.read).toBe(false);

    // The trigger runs in the notice's own transaction and send-notification-email logs within seconds: give a wrongly
    // sent one time to show, then there must be none.
    await new Promise((r) => setTimeout(r, 15_000));
    const emails = `notification_logs?user_id=eq.${seller.user.id}&channel=eq.email&category=eq.declutter_offers&created_at=gte.${encodeURIComponent(since)}&select=status,error_message`;
    expect(await sr<Array<{ status: string; error_message: string | null }>>(key, "GET", emails), "a test account was emailed about an offer").toEqual([]);

    await rpc(request, seller, "declutter_respond_offer", { p_offer_id: offerId, p_action: "counter", p_amount_cents: 3500 });
    const answered = await oneNotice(request, seller, offerNotice, since, "the seller's offer notice is still there");
    expect(answered.id).toBe(told.id);
    expect(answered.read, "answering the offer marks its notice read").toBe(true);

    const buyerLink = encodeURIComponent(`/declutter?tab=buying&offer=${offerId}`);
    const countered = await oneNotice(request, buyer, `type=eq.declutter_offers&link=eq.${buyerLink}`, since, "the buyer is told about the counteroffer");
    expect(countered.title).toBe("New counteroffer");
    await rpc(request, buyer, "declutter_respond_offer", { p_offer_id: offerId, p_action: "withdraw", p_amount_cents: null });
  });

  test("a Wanted post reaches a seller with a match, and the poster accepts and reaches checkout", async ({ browser, request, journey }) => {
    test.setTimeout(360_000);
    const key = serviceKey();
    if (!key) skipUncovered("Declutter Wanted", "SUPABASE_SERVICE_ROLE_KEY is not available: the listing and the card on file cannot be set up.");
    const admin = await getSession(request, "admin");
    const seller = await getSession(request, "helper");
    const buyer = await getSession(request, "poster");
    const since = new Date(Date.now() - 60_000).toISOString();
    const itemId = await setUp(request, admin, seller, buyer, key, since, `wanted ${ODD_WORD}`, journey.cleanup);

    const wantedId = await rpc<string>(request, buyer, "declutter_create_wanted", {
      // The odd word too: an alert goes to a seller once a week for each poster, and leftover "Fixture rocking chair"
      // listings from cut-off runs took it (32 of them on 2026-12-25), so this run's listing was never the one named.
      p_what: `Fixture rocking chair ${ODD_WORD}`, p_category: "furniture", p_max_price_cents: 4500,
      p_radius_miles: 5, p_lat: 30.4571, p_lng: -91.1874, p_public: true,
    });
    // Deleting the post also deletes its match, so the next run's alert isn't held by the once-a-week limit.
    journey.cleanup("remove the Wanted post", () => sr(key, "DELETE", `declutter_wanted?id=eq.${wantedId}`));

    // The seller's alert, then the page it opens.
    const alertLink = `/declutter?tab=wanted&answer=${wantedId}&item=${itemId}`;
    const alert = await oneNotice(request, seller, `type=eq.declutter_wanted&link=eq.${encodeURIComponent(alertLink)}`, since, "the seller is told someone wants one");
    expect(alert.title).toBe("Someone near you wants an item like yours");
    const sellerPage = journey.track("seller", await (await newUserContext(browser, seller)).newPage());
    await sellerPage.goto(alertLink);
    const answer = sellerPage.locator("[data-i-have-this]");
    await expect(answer).toBeVisible({ timeout: 30_000 });
    // The chair by name: this seller's listings no longer wait for a review, so the fixture's side table, tagged with
    // the same run, is live and offered here too (e2e-journeys 52498542610).
    await expect(answer.getByRole("radio", { name: new RegExp(`rocking chair.*${RUN}`) })).toBeChecked();
    await assertHealthy(sellerPage, "I have this, opened from the alert");
    await answer.locator("#wanted-reply-price").fill("38");
    await journey.milestone(sellerPage, "wanted-i-have-this");
    await answer.getByRole("button", { name: /^Send to / }).click();
    await expect(answer).toBeHidden({ timeout: 30_000 });

    // The poster's notice, then accepting from the page it opens.
    const offers = await sr<Array<{ id: string }>>(key, "GET", `declutter_offers?item_id=eq.${itemId}&buyer_id=eq.${buyer.user.id}&select=id`);
    expect(offers).toHaveLength(1);
    const offerLink = `/declutter?tab=buying&offer=${offers[0].id}`;
    const match = await oneNotice(request, buyer, `type=eq.declutter_offers&link=eq.${encodeURIComponent(offerLink)}`, since, "the poster is told a seller answered");
    expect(match.title).toBe("Offer on your Wanted post");
    const buyerPage = journey.track("buyer", await (await newUserContext(browser, buyer)).newPage());
    await buyerPage.goto(offerLink);
    const row = buyerPage.locator("[data-offer-row]").filter({ hasText: RUN });
    await row.locator("[data-offer-actions]").getByRole("button", { name: "Accept", exact: true }).click({ timeout: 30_000 });
    await buyerPage.locator('[data-confirm-sheet="accept-offer"]').getByRole("button", { name: "Accept", exact: true }).click();
    await buyerPage.locator('[data-confirm-sheet="close-wanted-after-accept"]').getByRole("button", { name: "Keep it open" }).click({ timeout: 30_000 });
    await buyerPage.locator('[data-accepted-next="buyer"]').getByRole("link", { name: "Check out" }).click();
    await expect(buyerPage.locator("[data-checkout-price-summary]")).toBeVisible({ timeout: 30_000 });
    await assertHealthy(buyerPage, "checkout after accepting a Wanted offer");
    await journey.milestone(buyerPage, "wanted-checkout");

    // Stop looking. Nothing is paid.
    await buyerPage.goto("/declutter?tab=wanted");
    await buyerPage.locator(`[data-wanted-post="${wantedId}"]`).getByRole("button", { name: "Close post" }).click({ timeout: 30_000 });
    await buyerPage.locator('[data-confirm-sheet="wanted-stop"]').getByRole("button", { name: "Close post" }).click();
    await expect
      .poll(async () => (await sr<Array<{ status: string }>>(key, "GET", `declutter_wanted?id=eq.${wantedId}&select=status`))[0]?.status, { message: "the post is closed", timeout: 30_000 })
      .toBe("closed");
  });
});
