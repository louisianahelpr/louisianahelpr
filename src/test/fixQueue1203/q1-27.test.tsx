/**
 * Fix queue 12-03, packet Q1-27 (Shops trust: reviews and rating, paperwork; Shops notices, texts and account
 * deletion). One test per finding, each named by its id. The SQL halves also run on a real database (each applied
 * 3x, NEW_MIGRATION=skip RED, measured 12-06):
 *   SHO-475 src/test/pglite/shopsDownloadReceiptEmail.pglite.mjs     (the real declutter_notice_type chain, one email)
 *   SHO-416 + SHO-417 src/test/pglite/shopsReviewsBlockAndOnePerBuyer.pglite.mjs
 *   SHO-474 src/test/pglite/shopsAcceptReminderTexts.pglite.mjs      (the real router, never a stub that keeps p_type)
 *   SHO-415 src/test/pglite/shopsReviewsAboutMe.pglite.mjs
 *   SHO-037 src/test/pglite/shopsRegistrationNotFound.pglite.mjs
 * Here: the newest definitions the migrations leave, the edge/shared modules, and the real screens with only the data
 * calls stubbed.
 *
 * @mutate supabase/functions/_shared/purgeBuckets.ts |   "shop-digital",\n] as const; | ] as const;
 * @mutate scripts/lib/privacyJourney.mjs | "application-attachments", "shop-digital"]; | "application-attachments"];
 * @mutate supabase/migrations/20261216120000_sho235_shop_order_end_emails.sql | 'Order cancelled by the shop',\n                       'Your download is ready') | 'Order cancelled by the shop')
 * @mutate supabase/migrations/20261211030000_q4_98_declutter_checkout_texts_open_the_step.sql |     WHEN p_type IN ('new_offers', 'shops_orders') AND p_title IN ('Answer the new order', 'Order drops soon') THEN 'needs_you' |     WHEN p_type = 'new_offers' AND p_title IN ('Answer the new order', 'Order drops soon') THEN 'needs_you'
 * @mutate supabase/migrations/20261211030000_q4_98_declutter_checkout_texts_open_the_step.sql |                      'declutter_offers', 'declutter_refunds', 'declutter_pickups', 'shops_orders', 'declutter_sales')) |                      'declutter_offers', 'declutter_refunds', 'declutter_pickups', 'declutter_sales'))
 * @mutate supabase/functions/_shared/smsPolicy.ts |   if (kind === "needs_you" && typeof link === "string" && SMS_FIXED_LINKS.has(link)) return link; |
 * @mutate supabase/functions/send-sms-notification/index.ts |       link: claim.link,\n |
 * @mutate supabase/migrations/20261206172033_shops_reviews_block_and_one_per_buyer.sql |     RAISE EXCEPTION 'review_blocked' USING ERRCODE = '42501', |     RAISE NOTICE 'review_blocked' USING ERRCODE = '42501',
 * @mutate supabase/migrations/20261206172033_shops_reviews_block_and_one_per_buyer.sql |     FROM (SELECT DISTINCT ON (COALESCE(r.reviewer_id, r.id)) r.stars |     FROM (SELECT r.stars
 * @mutate src/components/profile/reviewsTab/reviewsAboutYou.tsx |     ...shops.map((r) => ({ |     ...[].map((r: ShopReviewAboutYou) => ({
 * @mutate src/components/profile/reviewsTab/reviewsAboutYou.tsx | reportedType="shop_review" reportedId={row.shopReviewId} | reportedType="review" reportedId={row.shopReviewId}
 * @mutate src/components/profile/ReviewsTab.tsx |     () => aboutYouRows(reviews, declutterQuery.data ?? [], shopQuery.data ?? []), |     () => aboutYouRows(reviews, declutterQuery.data ?? []),
 * @mutate supabase/migrations/20261206172709_shops_registration_not_found_leaves_queue.sql |  AND s.sos_checked_at IS NULL)); | ));
 * @mutate supabase/migrations/20261206172709_shops_registration_not_found_leaves_queue.sql |   IF v_before IS DISTINCT FROM v_result THEN |   IF false THEN
 * @mutate src/components/shops/shopEditForm.tsx |   if (status === "not_found") return | if (false) return
 * @mutate src/components/shops/ShopEditView.tsx | <ShopSosStatus status={form.sosNumber.trim() === (shop.data?.sos_number ?? "") ? shop.data?.sos_status : null} /> | <ShopSosStatus status={null} />
 */
import { readFileSync } from "node:fs";
// Q1142: the tracked listing (the real readdirSync outside src/, as for supabase/migrations here).
import { readdirSync } from "../helpers/trackedFiles";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "buyer-1" }, profile: {}, isLoading: false }) }));
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/components/ReportDialog", () => ({
  default: ({ reportedType, reportedId }: { reportedType: string; reportedId: string }) => <div role="dialog" data-type={reportedType} data-id={reportedId} />,
}));

import { IDENTITY_BUCKETS } from "../../../supabase/functions/_shared/purgeBuckets";
import { IDENTITY_BUCKETS as JOURNEY_BUCKETS } from "../../../scripts/lib/privacyJourney.mjs";
import { buildSmsBody, smsLinkPath } from "../../../supabase/functions/_shared/smsPolicy";
import { ReviewsTab } from "@/components/profile/ReviewsTab";
import { ShopSosStatus } from "@/components/shops/shopEditForm";
import { SHOPS_ERROR_COPY, SHOPS_ERROR_KEYS } from "@/lib/shops/errors";
import { SHOPS_RPC_ERROR_COPY } from "@/lib/shops/rpcErrorCopy";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";

const ROOT = process.cwd();
const MIG = resolve(ROOT, "supabase/migrations");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const defs = effectiveDefs(MIG);
const body = (name: string) => {
  const d = defs.get(name);
  if (!d) throw new Error(`no live definition of ${name}`);
  return blankSqlComments(d.stmt);
};
const migrations = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort();
/** The trigger as the migrations leave it: the newest CREATE TRIGGER statement, or null when a later DROP removes it. */
function liveTrigger(name: string): string | null {
  let live: string | null = null;
  for (const f of migrations) {
    const sql = blankSqlComments(readFileSync(resolve(MIG, f), "utf8"));
    const re = new RegExp(`(DROP TRIGGER IF EXISTS ${name}\\b[^;]*;)|(CREATE TRIGGER ${name}\\b[\\s\\S]*?EXECUTE FUNCTION[^;]*;)`, "g");
    for (const m of sql.matchAll(re)) live = m[2] ?? null;
  }
  return live;
}

afterEach(cleanup);

describe("SHO-476 account deletion erases a seller's download files (shop-digital)", () => {
  it("SHO-476 shop-digital is an identity bucket, so the whole <uid>/ prefix is erased and the journey checks it", () => {
    expect(IDENTITY_BUCKETS.length).toBeGreaterThan(3);
    expect(IDENTITY_BUCKETS).toContain("shop-digital");
    // The privacy journey lists the same buckets (it re-lists each at <uid>/ after a real deletion).
    expect([...JOURNEY_BUCKETS].sort()).toEqual([...IDENTITY_BUCKETS].sort());
    // Every file's path starts with its owner's uid (the table's CHECK), so <uid>/ covers them all. Found by its text,
    // not by a pinned file name, and never dropped since.
    const migs = readdirSync(resolve(process.cwd(), "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();
    const withCheck = migs.filter((f) => blankSqlComments(read(`supabase/migrations/${f}`)).includes("split_part(storage_path, '/', 1) = owner_id::text"));
    expect(withCheck.length).toBeGreaterThan(0);
    const after = migs.filter((f) => f > withCheck[0]).map((f) => blankSqlComments(read(`supabase/migrations/${f}`)));
    expect(after.filter((s) => /shop_digital_files[\s\S]{0,80}DROP CONSTRAINT/i.test(s))).toEqual([]);
    // The purge erases each identity bucket under <uid>/ (recursive listing), after checking it exists.
    const purge = blankComments(read("supabase/functions/_shared/accountPurge.ts"));
    expect(purge).toContain("const missing = await missingBuckets(admin, IDENTITY_BUCKETS);");
    expect(purge).toContain("targets.push({ bucket, paths: await listAllObjects(admin, bucket, userId) });");
  });
});

describe("SHO-475 a paid download's receipt is emailed", () => {
  it("SHO-475 'Your download is ready' is in the live Shops email trigger, and the dead 'payment' trigger is gone", () => {
    const live = liveTrigger("trg_email_shop_order_notice");
    expect(live).not.toBeNull();
    expect(live).toContain("NEW.type = 'shops_orders'");
    const ordersList = /NEW\.title IN \(([^)]*)\)\s*AND NEW\.link LIKE '\/shops\/orders%'/.exec(live ?? "")?.[1] ?? "";
    expect(ordersList).toContain("'Order accepted'");
    expect(ordersList).toContain("'Your download is ready'");
    expect(liveTrigger("trg_email_shop_download_ready")).toBeNull();
    // The sender still writes that exact title and link (newest shop_order_captured).
    const captured = body("shop_order_captured");
    expect(captured).toMatch(/declutter_notify\(o\.buyer_id, 'payment', 'Your download is ready',[\s\S]*?'\/shops\/orders', o\.seller_id\)/);
  });
});

describe("SHO-474 a shop's order reminders are texted", () => {
  it("SHO-474 the stored type 'shops_orders' wakes the SMS trigger, gets a needs-you kind and a step_done check", () => {
    const trig = liveTrigger("notifications_fan_out_to_sms") ?? "";
    expect(trig).toMatch(/NEW\.type IN \([^)]*'shops_orders'[^)]*\)/);
    const kind = body("sms_kind_for");
    expect(kind).toMatch(/WHEN p_type IN \('new_offers', 'shops_orders'\) AND p_title IN \('Answer the new order', 'Order drops soon'\) THEN 'needs_you'/);
    // Ahead of the job-offer line, and no other Shops notice is texted.
    expect(kind.indexOf("'Answer the new order'")).toBeLessThan(kind.indexOf("'New job offer'"));
    expect(kind.match(/'shops_orders'/g)?.length).toBe(1);
    const claim = body("sms_claim_due");
    expect(claim).toMatch(/r\.kind = 'needs_you' AND n\.type IN \('declutter_offers', 'declutter_refunds', 'new_offers', 'shops_orders', 'declutter_pickups'\)/); // DEC-242 (Q4-46) adds the no-show answer's type
    expect(claim).toContain("'link', CASE WHEN r.kind = 'needs_you' AND n.link LIKE '/shops/dashboard%' THEN '/shops/dashboard'");
  });

  it("SHO-474 the text links the shop's order list, and only that fixed path ever comes from the claim", () => {
    expect(smsLinkPath("needs_you", null, "/shops/dashboard")).toBe("/shops/dashboard");
    expect(smsLinkPath("needs_you", null, "/shops/dashboard?x=1")).toBe("/declutter");
    expect(smsLinkPath("needs_you", null, "https://evil.example/x")).toBe("/declutter");
    expect(smsLinkPath("needs_you", null)).toBe("/declutter");
    expect(smsLinkPath("message", null, "/shops/dashboard")).toBe("/messages");
    const job = "0b8f1c62-3d55-4a39-9a4e-4f1f0c2b7a11";
    expect(smsLinkPath("needs_you", job, "/shops/dashboard")).toBe(`/jobs?job=${job}`);
    const text = buildSmsBody({ kind: "needs_you", link: "/shops/dashboard", firstText: false, appUrl: "https://www.louisianahelpr.com/" });
    expect(text).toBe("Louisiana Helpr: A reply or approval is due soon. https://www.louisianahelpr.com/shops/dashboard Reply STOP to opt out.");
    const sender = blankComments(read("supabase/functions/send-sms-notification/index.ts"));
    expect(sender).toMatch(/buildSmsBody\(\{[^}]*link: claim\.link,/);
    expect(enNotifPrefs["np.sms.what"]).toContain("a Shops order waiting on your answer");
    expect(esNotifPrefs["np.sms.what"]).toContain("un pedido de Shops que espera su respuesta");
  });
});

describe("SHO-416 a block stops reviews", () => {
  it("SHO-416 shops_leave_review refuses review_blocked and shops_my_order_review says can_review false across a block", () => {
    const leave = body("shops_leave_review");
    const block = leave.indexOf("are_users_blocked(v_uid, CASE WHEN v_side = 'buyer' THEN v_owner ELSE o.buyer_id END)");
    expect(block).toBeGreaterThan(leave.indexOf("'order_not_found'"));
    expect(block).toBeLessThan(leave.indexOf("INSERT INTO public.shop_reviews"));
    expect(leave).toMatch(/RAISE EXCEPTION 'review_blocked' USING ERRCODE = '42501'/);
    const mine = body("shops_my_order_review");
    expect(mine).toMatch(/'can_review',[^,]*shop_order_review_window_open\(o\.id\)\s*AND NOT COALESCE\(public\.are_users_blocked\(v_uid, CASE WHEN v_side = 'buyer' THEN v_owner ELSE o\.buyer_id END\), false\)/);
  });

  it("SHO-416 the refusal reads as words in English and Spanish", () => {
    expect(SHOPS_RPC_ERROR_COPY.shops_leave_review.review_blocked).toBe(SHOPS_ERROR_COPY.review_blocked);
    expect(SHOPS_ERROR_COPY.review_blocked).toBe(enShopsBrowse["shb.err.reviewBlocked"]);
    expect(SHOPS_ERROR_KEYS.review_blocked).toBe("shb.err.reviewBlocked");
    expect(esShopsBrowse["shb.err.reviewBlocked"]).toMatch(/bloqueó/);
  });
});

describe("SHO-417 one buyer counts once in a shop's rating", () => {
  it("SHO-417 shop_review_rating keeps each buyer's latest public review only, and the floor counts buyers", () => {
    const rating = body("shop_review_rating");
    expect(rating).toMatch(/SELECT DISTINCT ON \(COALESCE\(r\.reviewer_id, r\.id\)\) r\.stars/);
    expect(rating).toMatch(/ORDER BY COALESCE\(r\.reviewer_id, r\.id\), r\.created_at DESC/);
    expect(rating).toMatch(/CASE WHEN count\(\*\) >= 3 THEN round\(avg\(x\.stars\)::numeric, 1\) END, count\(\*\)::integer/);
    // The list itself is unchanged: every public buyer review still shows.
    expect(body("shops_shop_reviews")).toMatch(/r\.reviewer_side = 'buyer' AND public\.shop_review_public\(r\.id\)\s*AND \(p_before_at IS NULL/); // SHO-432 adds the Show more cursor
    expect(body("shops_shop_reviews")).toMatch(/ORDER BY r\.created_at DESC, r\.id LIMIT 100/);
  });
});

describe("SHO-415 a shop's review of its buyer shows under Reviews about you", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockImplementation(async (name: string) => {
      if (name === "shops_reviews_about_me") {
        return { data: [{ id: "sr1", stars: 4, comment: "Easy pickup, thanks", created_at: "2026-11-30T15:00:00Z", shop_name: "Bayou Bakes" }], error: null };
      }
      return { data: [], error: null };
    });
  });
  const renderTab = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <ReviewsTab reviews={[]} loading={false} avgRating={null} reviewCount={0} onBack={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it("SHO-415 the shop-side review renders under Reviews about you, named by the shop, with Report", async () => {
    renderTab();
    const words = await screen.findByText("“Easy pickup, thanks”");
    const row = words.closest("[data-review-row]") as HTMLElement;
    expect(row).toHaveAttribute("data-review-row", "shop");
    expect(row.querySelector("[data-review-who]")?.textContent).toBe("Bayou Bakes · sold to you");
    expect(row.textContent).toContain(enJobWorking["jdn.shopsOrder"]);
    expect(esJobWorking["jdn.shopsOrder"]).toBe("Un pedido de Shops");
    expect(rpc).toHaveBeenCalledWith("shops_reviews_about_me");
    fireEvent.click(screen.getByRole("button", { name: "Report" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("data-type", "shop_review");
    expect(dialog).toHaveAttribute("data-id", "sr1");
  });

  it("SHO-415 before the reader is deployed (PGRST202) the tab shows its empty state, never an error", async () => {
    rpc.mockImplementation(async (name: string) =>
      name === "shops_reviews_about_me" ? { data: null, error: { code: "PGRST202", message: "not found" } } : { data: [], error: null });
    renderTab();
    expect(await screen.findByText(/No reviews yet/i)).toBeInTheDocument();
    expect(document.querySelector("[data-review-row]")).toBeNull();
  });

  it("SHO-415 the reader returns only the caller's public shop-side reviews, with the shop's name and no owner", () => {
    const fn = body("shops_reviews_about_me");
    expect(fn).toMatch(/WHERE r\.reviewee_id = v_uid\s*AND r\.reviewer_side = 'shop'\s*AND public\.shop_review_public\(r\.id\)/);
    expect(fn).toContain("SELECT r.id, r.stars, r.comment, r.created_at, s.name");
    expect(fn).not.toMatch(/owner_id|full_name|reviewer_id/);
    const mig = blankSqlComments(read("supabase/migrations/20261206172427_shops_reviews_about_me.sql"));
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.shops_reviews_about_me() FROM PUBLIC, anon;");
  });
});

describe("SHO-037 'Not found' on a Secretary of State number leaves the queue and tells the owner", () => {
  it("SHO-037 the queue lists only numbers not checked yet, and both outcomes record the check and notify the owner", () => {
    expect(body("shops_admin_paperwork")).toMatch(/WHERE s\.sos_number IS NOT NULL AND s\.sos_verified_at IS NULL AND s\.sos_checked_at IS NULL/);
    const check = body("shops_admin_check_registration");
    expect(check).toMatch(/sos_checked_at = now\(\),\s*sos_check_result = v_result,/);
    expect(check).toMatch(/declutter_notify\(v_owner, 'info', 'Registered business',[\s\S]*?'\/shops\/mine'\)/);
    expect(check).toMatch(/declutter_notify\(v_owner, 'warning', 'We couldn''t find your business number',[\s\S]*?Check it on My shop\.',\s*'\/shops\/mine'\)/);
    const mig = blankSqlComments(read(`supabase/migrations/${defs.get("shops_sos_number_changed")?.file}`));
    expect(mig).toMatch(/CREATE TRIGGER trg_shops_sos_number_changed\s*BEFORE UPDATE OF sos_number ON public\.shops/);
    expect(mig).toMatch(/IF NEW\.sos_number IS DISTINCT FROM OLD\.sos_number THEN\s*NEW\.sos_checked_at := NULL;\s*NEW\.sos_check_result := NULL;/);
    expect(body("shops_get_shop")).toMatch(/'sos_status', CASE WHEN v_mine AND v_s\.sos_number IS NOT NULL THEN/);
  });

  it("SHO-037 My shop says where the number stands: waiting, registered, or not found", () => {
    const { rerender } = render(<ShopSosStatus status="waiting" />);
    expect(screen.getByText(enShopsBrowse["shb.sos.waiting"])).toHaveAttribute("data-shop-sos-status", "waiting");
    rerender(<ShopSosStatus status="registered" />);
    expect(screen.getByText(enShopsBrowse["shb.sos.registered"])).toHaveAttribute("data-shop-sos-status", "registered");
    rerender(<ShopSosStatus status="not_found" />);
    const nf = screen.getByText(enShopsBrowse["shb.sos.notFound"]);
    expect(nf).toHaveAttribute("data-shop-sos-status", "not_found");
    expect(nf.className).toMatch(/text-destructive-ink/);
    rerender(<ShopSosStatus status={null} />);
    expect(screen.getByText(enShopsBrowse["shb.sos.hint"])).toHaveAttribute("data-shop-sos-status", "none");
    for (const k of ["shb.sos.hint", "shb.sos.waiting", "shb.sos.registered", "shb.sos.notFound"] as const) {
      expect(esShopsBrowse[k], k).toBeTruthy();
      expect(enShopsBrowse[k]).not.toMatch(/—|!/);
    }
    // The edit form shows the saved number's status, and the plain hint while the number is being changed.
    const view = blankComments(read("src/components/shops/ShopEditView.tsx"));
    expect(view).toContain('<ShopSosStatus status={form.sosNumber.trim() === (shop.data?.sos_number ?? "") ? shop.data?.sos_status : null} />');
    const card = blankComments(read("src/components/admin/ShopsPaperworkCard.tsx"));
    expect(card).toContain('toast(found ? "Marked registered. The owner was told." : "Marked not found. The owner was told to check the number.");');
  });
});
