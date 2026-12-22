/**
 * Fix queue 1203, packet Q4-128 (Declutter: reviews, seller badges, strikes, blocks and reports).
 *
 * DEC-508: findDeclutterInFlight names which check blocked (`why`), delete-own-account answers that check's own
 * sentence, and the dialog's view has its own words per `why`. Red before: every Declutter block answered the jobs
 * sentence ("You have an open job...") with no `why`.
 * DEC-507 / V-419 / FTU-0588: the Warnings tab scopes its strike lines, lists each Declutter strike's reason with a link
 * into Declutter, outlines the empty meter segments, and each history card has a "Think this is a mistake?" link.
 *
 * @mutate supabase/functions/_shared/accountPurge.ts | ? (lines.data[0].buyer_id === userId ? "cart_buyer" : "cart_seller") | ? "cart_buyer"
 * @mutate supabase/functions/_shared/accountPurge.ts | { label: "seller payout owed", why: "payout", | { label: "seller payout owed", why: "problem",
 * @mutate supabase/functions/delete-own-account/index.ts |             ? DECLUTTER_WHY_MESSAGES[active.why] | ? "x"
 * @mutate src/components/profile/WarningsTab.tsx | declutterStrikeEnds.length >= 3 ? t("acct.goodDeclutterPaused") : t("acct.good") | t("acct.good")
 * @mutate src/components/profile/WarningsTab.tsx | "bg-transparent border border-[hsl(var(--olivewood)/0.45)]" | "bg-[hsl(var(--olivewood)/0.15)]"
 * @mutate src/components/profile/WarningsTab.tsx | data-warning-dispute="" | data-x=""
 * @mutate src/components/profile/WarningsTab.tsx | (v.violation_type === "no_show" ? v.job_id : null) | (null as string \| null)
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: null }) }));
vi.mock("@/lib/applicationsPausedRead", () => ({ fetchMyApplicationsPausedUntil: async () => null }));
const ends = vi.hoisted(() => ({ value: [] as string[] }));
vi.mock("@/lib/declutter/strikes", () => ({
  fetchMyActiveStrikeEnds: vi.fn(async () => ends.value),
  fetchMyActiveStrikes: vi.fn(async () => ends.value.length),
  declutterReopensOn: (e: string[]) => (e.length >= 3 ? e[e.length - 3] : null),
}));
vi.mock("@/lib/declutter/api", () => ({
  fetchMyActiveStrikeReasons: vi.fn(async () => ends.value.map((e) => ({ reason: "missed_checkout", expires_at: e }))),
  fetchMyActiveStrikes: vi.fn(async () => ends.value.length),
  fetchMyCart: vi.fn(async () => []),
  fetchMyOffers: vi.fn(async () => []),
}));

import { WarningsTab } from "@/components/profile/WarningsTab";
import "@/lib/i18n/enScreens";
import { t } from "@/lib/i18n/language";
import { deleteRefusalView, readDeleteRefusal } from "@/lib/deleteRefusal";

const PURGE = new URL("../../../supabase/functions/_shared/accountPurge.ts", import.meta.url).pathname;
type ActiveWork = { ok: boolean; active: boolean; reason?: string; why?: string };
const mod = (await import(/* @vite-ignore */ PURGE)) as {
  findActiveWork: (admin: unknown, userId: string) => Promise<ActiveWork>;
  DECLUTTER_WHY_MESSAGES: Record<string, string>;
};

type Row = Record<string, unknown>;
function fakeAdmin(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      const preds: Array<(r: Row) => boolean> = [];
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => (preds.push((r) => r[c] === v), q),
        neq: () => q, is: () => q, not: () => q, gte: () => q,
        gt: (c: string, v: unknown) => (preds.push((r) => String(r[c] ?? "") > String(v)), q),
        in: (c: string, vs: unknown[]) => (preds.push((r) => vs.includes(r[c])), q),
        or: (expr: string) => {
          if (!["declutter_cart_items", "declutter_problems", "declutter_refund_requests"].includes(table)) return preds.push(() => false), q;
          const terms = expr.split(",").map((x) => x.split(".eq."));
          preds.push((r) => terms.some(([c, v]) => r[c] === v));
          return q;
        },
        limit: () => q,
        then: (res: (v: unknown) => unknown) => Promise.resolve({ data: (tables[table] ?? []).filter((r) => preds.every((p) => p(r))), error: null }).then(res),
      };
      return q;
    },
    rpc: () => Promise.resolve({ data: null, error: null }),
    storage: { from: () => ({}), listBuckets: () => Promise.resolve({ data: [], error: null }) },
  };
}

const BUYER = "11111111-1111-4111-8111-111111111111";
const SELLER = "22222222-2222-4222-8222-222222222222";

describe("DEC-508: each Declutter block on deleting an account says its own thing", () => {
  it("DEC-508: the cart check says which side the member is on", async () => {
    const cart = [{ id: "c1", buyer_id: BUYER, seller_id: SELLER, status: "in_cart" }];
    expect(await mod.findActiveWork(fakeAdmin({ declutter_cart_items: cart }), BUYER)).toMatchObject({ active: true, reason: "declutter", why: "cart_buyer" });
    expect(await mod.findActiveWork(fakeAdmin({ declutter_cart_items: cart }), SELLER)).toMatchObject({ active: true, reason: "declutter", why: "cart_seller" });
  });

  it("DEC-508: payout, problem, open refund and recent decline each name themselves", async () => {
    expect(await mod.findActiveWork(fakeAdmin({ declutter_payouts: [{ id: "p", seller_id: SELLER, status: "pending" }] }), SELLER)).toMatchObject({ why: "payout" });
    expect(await mod.findActiveWork(fakeAdmin({ declutter_problems: [{ id: "x", buyer_id: BUYER, seller_id: SELLER, status: "open" }] }), SELLER)).toMatchObject({ why: "problem" });
    expect(await mod.findActiveWork(fakeAdmin({ declutter_refund_requests: [{ id: "r", buyer_id: BUYER, seller_id: SELLER, status: "open" }] }), BUYER)).toMatchObject({ why: "refund" });
    const declined = { id: "r", buyer_id: BUYER, seller_id: SELLER, status: "declined", declined_at: new Date().toISOString() };
    expect(await mod.findActiveWork(fakeAdmin({ declutter_refund_requests: [declined] }), BUYER)).toMatchObject({ why: "refund_declined" });
  });

  it("DEC-508: the server sentences are not the jobs one", () => {
    expect(Object.keys(mod.DECLUTTER_WHY_MESSAGES).sort()).toEqual(["cart_buyer", "cart_seller", "delivery", "payout", "payout_failed", "problem", "raise", "refund", "refund_declined"]);
    for (const m of Object.values(mod.DECLUTTER_WHY_MESSAGES)) expect(m).not.toMatch(/job/i);
  });

  it("DEC-508: the dialog reads `why` and shows that sentence, in English and Spanish", () => {
    const r = readDeleteRefusal({ status: 409 }, { code: "declutter", why: "payout" }, "x");
    expect(r?.why).toBe("payout");
    const view = deleteRefusalView(r!);
    expect(view.body).toBe("deleteRefusal.declutterPayout");
    expect(t("deleteRefusal.declutterPayout")).toMatch(/still owe you money from a Declutter sale/);
    expect(deleteRefusalView({ code: "declutter", side: null, why: null, message: "x" }).body).toBe("deleteRefusal.declutter");
  });
});

function renderTab(violations: Parameters<typeof WarningsTab>[0]["violations"] = []) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <WarningsTab violations={violations} loading={false} onBack={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DEC-507 / V-419 / FTU-0588: the Warnings tab", () => {
  afterEach(() => cleanup());

  it("DEC-507: at 3 Declutter strikes the hero says Declutter is paused, scopes both counts, lists reasons and links to Declutter", async () => {
    ends.value = ["2027-06-01T12:00:00Z", "2027-06-02T12:00:00Z", "2027-06-03T12:00:00Z"];
    renderTab();
    expect(await screen.findByText("Good standing, Declutter paused")).toBeTruthy();
    expect(screen.getByText("Account: 0 of 3 strikes (jobs and messages). Your Declutter strikes are below.")).toBeTruthy();
    expect(screen.getByText("Declutter: 3 of 3 strikes (buying and selling)")).toBeTruthy();
    expect(await screen.findAllByText(/Goes away/)).toHaveLength(3);
    const link = document.querySelector("[data-declutter-strikes-link]") as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("/declutter?tab=selling");
    expect(link.textContent).toBe("See them in Declutter");
  });

  it("V-419: an empty strike segment is an outlined pill, not a bare gray bar", async () => {
    ends.value = [];
    renderTab([{ id: "v1", violation_type: "job_denial", description: null, action_taken: "none", created_at: "2026-12-01T12:00:00Z", job_id: null }]);
    await waitFor(() => expect(document.querySelector('[role="img"] span')).not.toBeNull());
    const segs = Array.from(document.querySelectorAll('[role="img"] span'));
    const empty = segs.filter((s) => /bg-transparent/.test(s.className));
    expect(empty.length).toBeGreaterThan(0);
    for (const s of empty) expect(s.className).toMatch(/border-\[hsl\(var\(--olivewood\)\/0\.45\)\]/);
    expect(segs.some((s) => /bg-\[hsl\(var\(--olivewood\)\/0\.15\)\]/.test(s.className))).toBe(false);
  });

  it("FTU-0588: each history card has a Think this is a mistake link to a prefilled support message", async () => {
    ends.value = [];
    renderTab([{ id: "v1", violation_type: "no_show", description: null, action_taken: "warning", created_at: "2026-12-01T12:00:00Z", job_id: null }]);
    await screen.findByText("Think this is a mistake? Tell us");
    const link = document.querySelector("[data-warning-dispute]") as HTMLAnchorElement;
    const href = link.getAttribute("href")!;
    expect(href.startsWith("/support?topic=message&subject=")).toBe(true);
    expect(decodeURIComponent(href)).toMatch(/Warning on .+: .+/);
  });

  it("JOB-420: a no-show with its job asks for the Helpr's side and carries the job into the support case", async () => {
    ends.value = [];
    renderTab([{ id: "v1", violation_type: "no_show", description: null, action_taken: "final_warning", created_at: "2026-12-01T12:00:00Z", job_id: "3f2a9c1e-7b4d-4e8a-9c11-000000000001" }]);
    await waitFor(() => expect(document.querySelector("[data-warning-dispute]")?.textContent).toContain("Tell us what happened"));
    const href = (document.querySelector("[data-warning-dispute]") as HTMLAnchorElement).getAttribute("href")!;
    expect(href.startsWith("/support?topic=message&subject=")).toBe(true);
    const subject = new URL(href, "https://x.test").searchParams.get("subject")!;
    expect(subject).toBe("No-show on job #3f2a9c1e");
    expect(screen.queryByText("Think this is a mistake? Tell us")).toBeNull();
    // The case the Help form files with that subject is what the admin support list shows.
    expect(readFileSync("src/components/admin/AdminSupport.tsx", "utf8")).toContain("subjectFromReason(ticket.reason)");
    expect(readFileSync("src/components/support/SupportForm.tsx", "utf8")).toMatch(/get\("subject"\)/);
  });
});
