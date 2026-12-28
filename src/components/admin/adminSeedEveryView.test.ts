// @mutate src/components/admin/AdminHelperTiers.tsx | const seed = await fetchSeedUserIds(rows.map((r) => r.user_id)); | const seed = new Set<string>();
// @mutate src/components/admin/adminLogReads.ts | const seedIds = await fetchSeedUserIds(logRows.map((r) => r.user_id)); | const seedIds = new Set<string>();
// @mutate src/components/admin/AdminAnalytics.tsx | .select(columns).eq("is_seed", false).order("created_at", { ascending: false }); | .select(columns).order("created_at", { ascending: false });
// @mutate src/lib/capturedPayment.ts | (!!job.stripe_payment_intent_id \|\| job.gift_card_paid === true) | true
// @mutate src/lib/capturedPayment.ts | (!!job.stripe_payment_intent_id \|\| job.gift_card_paid === true) | (!!job.stripe_payment_intent_id)
// @mutate src/lib/capturedPayment.ts | gift_card_paid: giftCardPaidJobIds.has(row.id) | gift_card_paid: false
// @mutate src/pages/admin/Admin.tsx | withGiftCardPaid(rows, giftCardPaidRes.ids).filter(isCapturedPayment) | withGiftCardPaid(rows, giftCardPaidRes.ids)
// @mutate src/pages/admin/Admin.tsx | select("id, payment_status, stripe_payment_intent_id, budget, platform_fee_amount, customer_fee_amount") | select("budget, platform_fee_amount, customer_fee_amount")
// @mutate src/components/admin/useAdminUserSummaries.ts | for (const j of withGiftCardPaid(data, giftCardPaid.ids).filter(isCapturedPayment)) { | for (const j of data) {
// @mutate src/components/admin/AdminAnalytics.tsx | allJobs: withGiftCardPaid(allJobsData, giftCardPaidRes.ids), | allJobs: allJobsData,
// @mutate supabase/migrations/20261003050100_admin_gift_card_paid_job_ids.sql |    WHERE public.has_role((SELECT auth.uid()), 'admin'::public.app_role)\n     AND g.job_id IS NOT NULL |    WHERE g.job_id IS NOT NULL
// @mutate supabase/migrations/20261003050100_admin_gift_card_paid_job_ids.sql |      AND g.status = 'redeemed' |      AND true
// @mutate supabase/migrations/20261003050100_admin_gift_card_paid_job_ids.sql | ON FUNCTION public.admin_gift_card_paid_job_ids() FROM PUBLIC, anon; | ON FUNCTION public.admin_gift_card_paid_job_ids() FROM PUBLIC;
// @mutate supabase/migrations/20261003050100_admin_gift_card_paid_job_ids.sql | DROP FUNCTION IF EXISTS public.payment_captured(public.jobs); | SELECT 1;
/*
 * Q233 (+ Q368, owner 2026-09-24): every admin view either FILTERS seed
 * (is_seed) rows out of its numbers or KEEPS them in its list and marks each
 * one with the shared <TestTag />. Before this, Subscriptions, Payout Batches,
 * Helpr Tiers, Jobs and eight queues listed demo accounts beside real ones with
 * nothing to tell them apart, and "Payments Collected" summed jobs that sat in
 * a held payment status with no Stripe PaymentIntent behind them.
 *
 * The inventory is the admin page's own `switch (view)`: every `case "<id>":`
 * that renders a view must have an entry below, and every entry must still be
 * a case (two-way, so a new admin screen cannot ship unclassified and a removed
 * one cannot linger). Each entry's claim is then checked against the source.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { isCapturedPayment, withGiftCardPaid } from "@/lib/capturedPayment";
import { newestFunction } from "@/test/helpers/parityReaders";

const ROOT = join(__dirname, "..", "..", "..");
const code = (rel: string) => blankComments(readFileSync(join(ROOT, rel), "utf8"));

type Rule =
  /** Lists rows and DROPS seed ones (owner 2026-10-27: "i should never see
   *  test stuff in my admin panel"): every `resolve` file reads is_seed (a
   *  column select, `select("*")` on profiles, or fetchSeedUserIds), every
   *  `drop` file removes those rows before render, and no `render` file still
   *  draws a "Test" tag. */
  | { kind: "tags"; render: string[]; resolve: string[]; drop?: string[] }
  /** Aggregates only: every query in `file` excludes seed rows. */
  | { kind: "filters"; file: string }
  /** Exports: every file is all the real rows and none of the test ones (ADM-14, 2026-12-28). */
  | { kind: "export"; file: string }
  /** Shows no row that belongs to a member account. */
  | { kind: "none"; why: string };

const A = "src/components/admin/";
const VIEWS: Record<string, Rule> = {
  analytics: { kind: "filters", file: `${A}AdminAnalytics.tsx` },
  // `select("*")` on profiles carries is_seed.
  people: { kind: "tags", render: [`${A}adminusers/AdminUserRow.tsx`], resolve: [`${A}AdminUsers.tsx`] },
  jobs: { kind: "tags", render: [`${A}adminJobs/JobListItem.tsx`], resolve: ["src/lib/jobColumns.ts"], drop: [`${A}AdminJobs.tsx`] },
  settings: { kind: "none", why: "platform_settings and the admin role list; no member rows" },
  disputes: { kind: "tags", render: [`${A}adminDisputes/DisputeCard.tsx`], resolve: [`${A}AdminDisputes.tsx`] },
  notifications: { kind: "none", why: "the signed-in admin's own notification preferences" },
  notiflogs: { kind: "tags", render: [`${A}AdminNotificationLogs.tsx`], resolve: [`${A}adminLogReads.ts`] },
  reports: { kind: "tags", render: [`${A}AdminReports.tsx`], resolve: [`${A}adminReports/fetchReports.ts`] },
  support: { kind: "tags", render: [`${A}AdminSupport.tsx`], resolve: [`${A}AdminSupport.tsx`] },
  referrals: { kind: "tags", render: [`${A}AdminReferrals.tsx`], resolve: [`${A}AdminReferrals.tsx`] },
  fraud: { kind: "tags", render: [`${A}AdminFraudDashboard.tsx`], resolve: [`${A}AdminFraudDashboard.tsx`] },
  audit: { kind: "none", why: "rows are actions taken BY admins (admin_audit_log.admin_id); the actor is never a seed member" },
  health: { kind: "none", why: "system health checks; no member rows" },
  export: { kind: "export", file: `${A}AdminExport.tsx` },
  payouts: {
    kind: "tags",
    render: [`${A}adminPayoutBatches/BatchRow.tsx`, `${A}adminPayoutBatches/LedgerList.tsx`],
    resolve: [`${A}AdminPayoutBatches.tsx`],
  },
  tiers: { kind: "tags", render: [`${A}AdminHelperTiers.tsx`], resolve: [`${A}AdminHelperTiers.tsx`] },
  idvreview: { kind: "tags", render: [`${A}AdminIDVReview.tsx`], resolve: [`${A}AdminIDVReview.tsx`] },
  credentials: { kind: "tags", render: [`${A}AdminCredentialQueue.tsx`], resolve: [`${A}AdminCredentialQueue.tsx`] },
  exceptions: { kind: "tags", render: [`${A}AdminExceptionQueue.tsx`], resolve: [`${A}AdminExceptionQueue.tsx`] },
  banreview: { kind: "tags", render: [`${A}AdminBanReview.tsx`], resolve: [`${A}AdminBanReview.tsx`] },
  stalled: { kind: "tags", render: [`${A}AdminStalledJobs.tsx`], resolve: [`${A}AdminStalledJobs.tsx`] },
  shops: { kind: "tags", render: [`${A}AdminShopsOrders.tsx`], resolve: [`${A}AdminShopsOrders.tsx`] },
  marketing: { kind: "none", why: "email campaign composer; no member rows" },
  social: { kind: "none", why: "Facebook/Instagram post queue; no member rows" },
  // Design audit area 10 #2 (11-18): the Declutter cards moved out of Settings unchanged. Review and problems read
  // test listings only with "Show test listings" on (D2-4, owner-approved toggle); spots, partners, claims and the
  // funnel are platform rows.
  declutter: { kind: "none", why: "Declutter cards moved from Settings; test listings only behind Show test listings (D2-4)" },
  previews: { kind: "none", why: "a list of links to the stage previews; reads no rows" },
  sponsors: { kind: "none", why: "redirects to /admin/sponsors (25 Days sponsors, businesses not member accounts)" },
  wishlinks: { kind: "none", why: "admin_wish_link_requests leaves every is_seed request out on the server (20261121221514); rows hold no account id" },
  growth: { kind: "none", why: "the matchmaker link builder reads no rows; Who brings customers reads admin_booking_sources, which drops every test Helpr and test poster on the server (20261030013347; is_seed carve-out 'hides' in isSeedCarveOutsNeedEnrolment), so no test row reaches this view" },
};

/** A real read of is_seed — not merely the word in a type: a fetchSeedUserIds
 *  call, a select string naming the column, `select("*")` on profiles, or the
 *  shared job column list (which AdminJobs selects). */
// readJobsAheadOfDb("<columns>", ...) is a jobs select that retries without a column the
// database does not have yet (src/lib/jobColumns.ts); its column list counts like select's.
// shops_admin_queue (20261019071055) returns each row's order is_seed itself (o.is_seed / k.is_seed in its SELECTs).
const RESOLVES_SEED = /rpc\("shops_admin_queue"\)|fetchSeedUserIds\(\s*\w|(?:select|readJobsAheadOfDb)\(\s*["`][^"`]*\bis_seed\b|from\("profiles"\)\s*\.select\("\*"\)|^\s*"is_seed",$/m;

/** The `case "<id>":` labels of Admin.tsx's view switch, read from source. */
function switchCases(): string[] {
  const src = code("src/pages/admin/Admin.tsx");
  const start = src.indexOf("switch (view)");
  expect(start, "Admin.tsx no longer has `switch (view)` — re-point this guard").toBeGreaterThan(-1);
  const body = src.slice(start, src.indexOf("default:", start));
  return [...body.matchAll(/case\s+"(\w+)"\s*:/g)].map((m) => m[1]);
}

/** The row is removed before render: the shared helper, a server-side
 *  `.eq("is_seed", false)`, a `!x.is_seed` / `is_seed !== true` filter, a
 *  derived `!r.is_test`, or the Users screen's fixed `showTest = false`. */
const DROPS_SEED = /withoutTestRows\(|\.eq\("is_seed", false\)|!\w+(?:\.profiles)?\.is_seed\b|\.is_seed !== true|!r\.is_test\b|const showTest = false/;

describe("Q233: every admin view filters or hides seed rows", () => {
  it("the classification covers exactly the views Admin.tsx renders", () => {
    const cases = switchCases();
    expect(cases.length).toBeGreaterThan(20);
    expect([...cases].sort()).toEqual(Object.keys(VIEWS).sort());
  });

  for (const [view, rule] of Object.entries(VIEWS)) {
    if (rule.kind === "tags") {
      it(`${view}: is_seed is resolved and test rows never render`, () => {
        for (const f of rule.render) expect(code(f), f).not.toMatch(/TestTag/);
        for (const f of rule.resolve) expect(code(f), f).toMatch(RESOLVES_SEED);
        for (const f of rule.drop ?? rule.resolve) expect(code(f), f).toMatch(DROPS_SEED);
      });
    } else if (rule.kind === "filters") {
      it(`${view}: every profiles/jobs read excludes seed rows`, () => {
        const src = code(rule.file);
        const reads = [...src.matchAll(/from\("(profiles|jobs)"\)[^;]*/g)].map((m) => m[0]);
        // Exact: AdminAnalytics reads profiles once and jobs twice (2026-09-25). A new
        // read must raise this, which puts its is_seed filter in front of a reviewer.
        expect(reads.length).toBe(3);
        for (const r of reads) expect(r, r.slice(0, 120)).toMatch(/\.eq\("is_seed", false\)/);
      });
    } else if (rule.kind === "export") {
      it(`${view}: each CSV leaves test rows out and reads every page`, () => {
        const src = code(rule.file);
        const reads = src.split("readEveryRow((from, to) =>").slice(1).map((r) => r.slice(0, r.indexOf(".range(from, to)")));
        const members = reads.filter((r) => /from\("(profiles|jobs)"\)/.test(r));
        expect(members.length).toBe(3);
        for (const r of members) expect(r, r.slice(0, 120)).toMatch(/\.eq\("is_seed", false\)/);
        // No table is read in one go: the database cuts a long read short without saying so.
        expect(src.match(/supabase\s*\.from\(/g)?.length).toBe(reads.length);
      });
    }
  }

  it("the home page counts real rows only (owner 2026-10-27: no test side)", () => {
    const admin = code("src/pages/admin/Admin.tsx");
    const start = admin.indexOf("const loadStats");
    const statsBody = admin.slice(start, admin.indexOf("setStats(", start));
    // One query = from `supabase.from("jobs"|"profiles")` up to the next `supabase.`.
    const reads = statsBody.split("supabase.").filter((q) => /^from\("(profiles|jobs)"\)/.test(q));
    expect(reads.length).toBe(13); // exact (2026-10-28: the Active Subscriptions count removed, owner "we don't use subscriptions anymore"; 2026-10-27: the three test-side reads removed, then the disputed-jobs count moved to useAdminPendingCounts, the open-disputes count the left nav shows): a new stat read raises this
    for (const r of reads) expect(r, r.slice(0, 120)).toMatch(/\.eq\("is_seed", false\)/);
  });
});

describe("Q233: Payments Collected counts only charged payments", () => {
  it("a held status without a PaymentIntent is not a captured payment", () => {
    expect(isCapturedPayment({ payment_status: "escrow", stripe_payment_intent_id: "pi_1" })).toBe(true);
    expect(isCapturedPayment({ payment_status: "released", stripe_payment_intent_id: "pi_1" })).toBe(true);
    expect(isCapturedPayment({ payment_status: "escrow", stripe_payment_intent_id: null })).toBe(false);
    expect(isCapturedPayment({ payment_status: "payout_pending", stripe_payment_intent_id: "" })).toBe(false);
    expect(isCapturedPayment({ payment_status: "refunded", stripe_payment_intent_id: "pi_1" })).toBe(false);
  });

  it("Q443: a job a gift card paid in full counts as captured", () => {
    // redeem_gift_card leaves such a job in escrow with no job PI; the admin
    // reads learn which jobs those are from admin_gift_card_paid_job_ids().
    expect(isCapturedPayment({ payment_status: "escrow", stripe_payment_intent_id: null, gift_card_paid: true })).toBe(true);
    expect(isCapturedPayment({ payment_status: "escrow", stripe_payment_intent_id: null, gift_card_paid: false })).toBe(false);
    expect(isCapturedPayment({ payment_status: "refunded", stripe_payment_intent_id: null, gift_card_paid: true })).toBe(false);
    const marked = withGiftCardPaid([{ id: "job-a" }, { id: "job-b" }], new Set(["job-b"]));
    expect(marked.map((r) => r.gift_card_paid)).toEqual([false, true]);
  });

  it("Q443: admin_gift_card_paid_job_ids answers admins only, from redeemed paid gift cards", () => {
    const def = newestFunction("admin_gift_card_paid_job_ids");
    const body = def.body.replace(/\s+/g, " ");
    expect(body, def.file).toMatch(/WHERE public\.has_role\(\(SELECT auth\.uid\(\)\), 'admin'::public\.app_role\) AND g\.job_id IS NOT NULL/);
    expect(body, def.file).toMatch(/AND g\.status = 'redeemed' AND g\.payment_status = 'paid'/);
    const file = readFileSync(join(ROOT, "supabase/migrations", def.file.split("/").pop()!), "utf8");
    expect(file, def.file).toMatch(/REVOKE ALL ON FUNCTION public\.admin_gift_card_paid_job_ids\(\) FROM PUBLIC, anon;/);
    // The computed field it replaces 403'd every admin money read (a whole jobs
    // row needs offered_to_helper_id, which authenticated may not read). It
    // must stay dropped: db-smoke's rowtype-args-unreadable check is the class.
    expect(() => newestFunction("payment_captured")).toThrow(/no live definition/);
    // The Analytics page judges its loaded rows client-side, so the load marks them.
    expect(code(`${A}AdminAnalytics.tsx`)).toContain("allJobs: withGiftCardPaid(allJobsData, giftCardPaidRes.ids),");
  });

  it("every admin money read of a held status carries id + PI and is judged by isCapturedPayment (Q233, Q443)", () => {
    const files = [
      "src/pages/admin/Admin.tsx",
      `${A}AdminAnalytics.tsx`,
      `${A}useAdminUserSummaries.ts`,
    ];
    let n = 0;
    for (const f of files) {
      const src = code(f);
      expect(src, `${f} hand-writes the captured-status list`).not.toMatch(/\["escrow", "payout_pending", "released"\]/);
      expect(src, `${f} names the dropped computed field`).not.toMatch(/payment_captured/);
      const HELD = '.in("payment_status", [...CAPTURED_PAYMENT_STATUSES])';
      let here = 0;
      for (let i = src.indexOf(HELD); i !== -1; i = src.indexOf(HELD, i + 1)) {
        n++;
        here++;
        const sel = src.lastIndexOf(".select(", i);
        let selected = src.slice(sel, src.indexOf(")", sel) + 1);
        // A read through readJobsAheadOfDb selects the `columns` it is handed: judge the list it was given (Q2408).
        if (selected === ".select(columns)") {
          const ahead = src.lastIndexOf("readJobsAheadOfDb(", sel);
          expect(ahead, `${f}: .select(columns) outside readJobsAheadOfDb`).toBeGreaterThan(-1);
          const list = /^readJobsAheadOfDb\(\s*(`[^`]*`|"[^"]*")/.exec(src.slice(ahead))?.[1] ?? "";
          selected = list.startsWith("`${JOB_READABLE_COLUMNS}") ? ".select(JOB_READABLE_COLUMNS)" : `.select(${list})`;
        }
        // JOB_READABLE_COLUMNS is every column authenticated may read, id and PI included.
        if (selected !== ".select(JOB_READABLE_COLUMNS)") {
          expect(selected, f).toMatch(/\bid\b/);
          expect(selected, f).toMatch(/\bstripe_payment_intent_id\b/);
        }
      }
      if (here > 0) {
        expect(src, f).toContain("loadGiftCardPaidJobIds()");
        expect(src, f).toMatch(/withGiftCardPaid\([^\n]*\)\.filter\(isCapturedPayment\)/);
      }
    }
    expect(n).toBe(7);
    const helpers = code(`${A}adminAnalytics/adminAnalyticsHelpers.ts`);
    expect(helpers).toContain("allJobs.filter(isCapturedPayment)");
    expect(helpers).not.toMatch(/capturedPaymentStatuses/);
  });
});
