/**
 * Fix queue 1203, packet Q4-55 (Declutter: admin and moderation). One test per finding, named with its id.
 * The SQL side runs verbatim in PGlite: src/test/pglite/fixQueueQ455.pglite.mjs (ALL PASS; 14 FAILED with
 * NEW_MIGRATION=skip): DEC-244, DEC-257, DEC-575, DEC-577, DEC-578, DEC-580.
 * DEC-573: a listing report keeps a copy and "View Listing" opens an admin read of the listing whatever its status;
 * SQL proof src/test/pglite/dec573ReportedListing.pglite.mjs (ALL PASS; 10 FAILED with NEW_MIGRATION=skip).
 *
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx |   const [fault, setFault] = useState<"" \| "seller" \| "buyer" \| "none" \| "helpr">(""); |   const [fault, setFault] = useState<"" \| "seller" \| "buyer" \| "none" \| "helpr">("none");
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx |         {row.reporter_side !== "helpr" && ( |         {true && (
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx |   const deliveryReason = damagedOrMissing && helprDelivery && !!steps?.helpr_picked_up_at && row.detail?.order_status === "paid"; |   const deliveryReason = damagedOrMissing;
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx |   const refundRefused = helprDelivery && | const refundRefused = false &&
 * @mutate src/components/admin/settings/SignedProblemPhoto.tsx |   if (url.isError \|\| url.data === null) { |   if (url.isError \|\| url.data === null) { return null;
 * @mutate src/components/admin/settings/DeclutterProblemRefundRequest.tsx |   if (!d.refund_note && !d.refund_status) return null; |   return null;
 * @mutate src/components/admin/settings/DeclutterProblemRefundRequest.tsx |   return [...rows.filter((r) => r.reason === "safety"), ...rows.filter((r) => r.reason !== "safety")]; |   return rows;
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx |           <ProblemPeople d={d} orderId={orderId} /> |
 * @mutate src/components/admin/settings/DeclutterReviewCard.tsx |       {facts ? <p | {false ? <p
 * @mutate src/components/admin/settings/DeclutterFunnelCard.tsx |     out.push({ step, detail: null, events: own?.events ?? 0, people: own?.people ?? 0, sub: false }); |     if (own) out.push({ ...own, sub: false });
 * @mutate src/components/admin/adminReports/ReportedCopy.tsx | onClick={() => { setReason(""); setAsking(part); }}> | onClick={() => { setReason("x"); void remove(part); }}>
 * @mutate src/components/admin/adminReports/ReportSubjectButton.tsx |       <Button size="sm" variant="outline" onClick={() => setOpen(true)}> |       <Button size="sm" variant="outline" onClick={() => navigate(`/declutter/item/${itemId}`)}>
 * @mutate src/components/admin/adminReports/ReportedCopy.tsx |   declutter_item: "Reported listing: ", |
 * @mutate src/components/admin/adminReports/ReportedCopy.tsx | (report.reported_type.startsWith("declutter_") && !isListing) | report.reported_type.startsWith("declutter_")
 * @mutate src/components/admin/adminReports/adminListing.ts |   return (l.status === "live" \|\| l.status === "reserved") && !l.seller_hidden; |   return true;
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = {
  rows: [] as unknown[], kase: null as unknown, pending: [] as unknown[], funnel: [] as unknown[],
  failSign: new Set<string>(), removed: [] as unknown[][], notes: [] as unknown[],
  adminItem: null as unknown, rpcs: [] as unknown[][],
};

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: async () => true }));
vi.mock("@/lib/helprTasks/photoUrl", () => ({ taskPhotoUrl: async (p: string) => `https://signed.test/${p}` }));
vi.mock("@/lib/notifications", () => ({ createNotification: async (n: unknown) => { state.notes.push(n); return { error: null }; } }));
// FTUD-206 (12-11): Message buyer/seller opens the two-way Team thread (AdminMessageUserDialog has its own tests).
vi.mock("@/components/admin/AdminMessageUserDialog", () => ({
  AdminMessageUserDialog: ({ profile, initialText }: { profile: { user_id: string } | null; initialText?: string }) =>
    profile ? <p data-team-dialog={profile.user_id}>{initialText}</p> : null,
}));
vi.mock("@/lib/declutter/handover", () => ({
  fetchOpenProblemsWithDetail: async () => state.rows,
  handoverPhotoUrl: async (p: string) => { if (state.failSign.has(p)) throw new Error("sign failed"); return `https://signed.test/${p}`; },
  adminDecideProblem: async () => ({}),
  adminDecideDeliveryDamage: async () => ({}),
  adminDecideStuckDelivery: async () => ({}),
  withDecideBy: async (rows: unknown[]) => rows,
}));
vi.mock("@/lib/declutter/adminProblemCase", () => ({
  fetchProblemTalk: async () => [],
  fetchProblemCase: async () => state.kase,
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchPendingForAdmin: async () => state.pending,
  photoPublicUrl: (p: string) => `https://public.test/${p}`,
  removeReportedQuestion: async (...a: unknown[]) => { state.removed.push(["question", ...a]); return "removed"; },
  removeReportedReview: async (...a: unknown[]) => { state.removed.push(["review", ...a]); return "removed"; },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string, args: unknown) => {
      state.rpcs.push([name, args]);
      return name === "declutter_admin_item" ? { data: state.adminItem, error: null } : { data: state.funnel, error: null };
    },
  },
}));

import { DeclutterProblemsCard } from "@/components/admin/settings/DeclutterProblemsCard";
import { DeclutterReviewCard } from "@/components/admin/settings/DeclutterReviewCard";
import { DeclutterFunnelCard } from "@/components/admin/settings/DeclutterFunnelCard";
import { ReportedCopy } from "@/components/admin/adminReports/ReportedCopy";
import { ReportSubjectButton } from "@/components/admin/adminReports/ReportSubjectButton";
import type { Report } from "@/components/admin/adminReports/reportType";
import { MemoryRouter } from "react-router-dom";
import { safetyFirst } from "@/components/admin/settings/DeclutterProblemRefundRequest";
import type { AdminProblem } from "@/lib/declutter/handover";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const root = resolve(__dirname, "../../..");
// Q4-78 (20261211004101) restated remove_question/remove_review; read each function's NEWEST definition, not the file.
const Q455_FNS = ["declutter_admin_open_problems", "declutter_admin_problem_case", "declutter_admin_pending_items", "declutter_report_problem",
  "declutter_admin_remove_question", "declutter_admin_remove_review"];
const NEWEST = effectiveDefs(resolve(root, "supabase/migrations"));
const migration = Q455_FNS.map((n) => {
  const def = NEWEST.get(n);
  if (!def) throw new Error(`no definition of ${n}`);
  return def.stmt;
}).join("\n");

const detail = (over: Record<string, unknown> = {}) => ({
  handover: "porch", order_status: "paid", items_cents: 3200, bundle_discount_cents: 0, delivery_cents: 0, premium_cents: 480,
  tax_cents: 0, total_cents: 3680, paid_at: "2026-12-01T12:00:00Z", item_titles: ["Oak side table"], item_photo_paths: [],
  buyer_id: "b-1", buyer_name: "Hallie B", seller_id: "s-1", seller_name: "Sam S", set_out_photo_path: null, set_out_at: null,
  picked_up_photo_path: null, picked_up_at: null, picked_up_distance_m: null, confirmed_at: null, confirmed_by: null,
  helpr_delivery: false, ...over,
});
const row = (over: Record<string, unknown> = {}, d: Record<string, unknown> = {}) => ({
  id: "p1", order_id: "o1234567-0000", reporter_side: "buyer", reason: "not_as_described", note: "The leg is broken.",
  photo_paths: [], created_at: "2026-12-02T12:00:00Z", detail: detail(d), ...over,
});

function show(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}
const button = (name: string | RegExp) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;

beforeEach(() => {
  state.rows = []; state.kase = null; state.pending = []; state.funnel = [];
  state.failSign = new Set(); state.removed = []; state.notes = [];
  state.adminItem = null; state.rpcs = [];
});

describe("Q4-55 Declutter problems card", () => {
  it("DEC-581: whose fault starts unpicked, and every decision that uses it waits for a pick", async () => {
    state.rows = [row({}, { order_status: "handed_over" })];
    show(<DeclutterProblemsCard />);
    const select = (await screen.findByLabelText("Whose fault?")) as HTMLSelectElement;
    expect(select.value).toBe("");
    expect(screen.getByText("Pick whose fault it was first. It decides who pays the card fee.")).toBeTruthy();
    expect(button("Refund the buyer")?.disabled).toBe(true);
    expect(button("Pay the seller")?.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Or refund part/), { target: { value: "5" } });
    expect(button("Refund part")?.disabled).toBe(true);
    fireEvent.change(select, { target: { value: "seller" } });
    expect(button("Refund the buyer")?.disabled).toBe(false);
    expect(button("Pay the seller")?.disabled).toBe(false);
    expect(button("Refund part")?.disabled).toBe(false);
    expect(screen.queryByText(/Pick whose fault it was first/)).toBeNull();
  });

  it("DEC-580: buttons the server always refuses are not offered", async () => {
    // A Helpr's report: "Pay the seller" is always refused (delivery_decision_needed).
    state.rows = [row({ reporter_side: "helpr", reason: "no_show" }, { helpr_delivery: true, handover: "delivery" })];
    state.kase = { helpr_accepted_at: "2026-12-02T10:00:00Z", helpr_picked_up_at: null, helpr_delivered_at: null };
    const a = show(<DeclutterProblemsCard />);
    expect(await screen.findByText("Refund the buyer")).toBeTruthy();
    expect(button("Pay the seller")).toBeNull();
    a.unmount();
    // Damaged, the Helpr has it, order paid: no plain refund, "Damaged in delivery" with the pointer.
    state.rows = [row({ reason: "damaged" }, { helpr_delivery: true, handover: "delivery", order_status: "paid" })];
    state.kase = { helpr_accepted_at: "2026-12-02T10:00:00Z", helpr_picked_up_at: "2026-12-02T11:00:00Z", helpr_delivered_at: null };
    const b = show(<DeclutterProblemsCard />);
    expect(await screen.findByText("The Helpr has this item, so decide it with the delivery buttons below.")).toBeTruthy();
    expect(button("Refund the buyer")).toBeNull();
    expect(button("Damaged in delivery")).toBeTruthy();
    b.unmount();
    // Damaged before the Helpr picked it up: no "Damaged in delivery" (the server needs a pickup).
    state.kase = { helpr_accepted_at: "2026-12-02T10:00:00Z", helpr_picked_up_at: null, helpr_delivered_at: null };
    const c = show(<DeclutterProblemsCard />);
    expect(await screen.findByText("Refund the buyer")).toBeTruthy();
    expect(button("Damaged in delivery")).toBeNull();
    c.unmount();
    // A stuck delivery the Helpr has: no plain refund.
    state.rows = [row({ reporter_side: "helpr", reason: "other" }, { helpr_delivery: true, handover: "delivery" })];
    state.kase = { helpr_accepted_at: "2026-12-02T10:00:00Z", helpr_picked_up_at: "2026-12-02T11:00:00Z", helpr_delivered_at: null, helpr_stuck_at: "2026-12-02T12:00:00Z" };
    show(<DeclutterProblemsCard />);
    expect(await screen.findByText("The Helpr has this item, so decide it with the delivery buttons below.")).toBeTruthy();
    expect(button("Refund the buyer")).toBeNull();
    expect(button("Nobody's fault")).toBeTruthy();
  });

  it("DEC-582: a photo that can't load says so with Try again, a loaded one opens full size, and the reporter's words are labelled", async () => {
    state.failSign = new Set(["b/declutter/problem/o1/bad.jpg"]);
    state.rows = [row({ photo_paths: ["b/declutter/problem/o1/bad.jpg", "b/declutter/problem/o1/ok.jpg"] })];
    show(<DeclutterProblemsCard />);
    expect(await screen.findByText(/This photo couldn't load\./)).toBeTruthy();
    expect(button("Try again")).toBeTruthy();
    expect(screen.getByText("The buyer said:")).toBeTruthy();
    const open = await screen.findByRole("button", { name: "Open photo: The buyer's photo 2" });
    fireEvent.click(open);
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("DEC-257: what the buyer asked for is shown, a safety report is tagged and sorted first, and its admin notice says SAFETY", async () => {
    state.rows = [row({ reason: "safety", note: "He was angry." }, { buyer_wants: "swap_fix" })];
    show(<DeclutterProblemsCard />);
    expect(await screen.findByText("The buyer asks for: a swap or a fix")).toBeTruthy();
    expect(document.querySelector("[data-safety-tag]")?.textContent).toBe("Safety");
    const sorted = safetyFirst([{ id: "a", reason: "damaged" }, { id: "b", reason: "safety" }, { id: "c", reason: "other" }] as AdminProblem[]);
    expect(sorted.map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(migration).toContain("CASE WHEN p_reason = 'safety' THEN 'Declutter SAFETY report' ELSE 'Declutter problem reported' END");
    expect(migration).toMatch(/ORDER BY \(p\.reason = 'safety'\) DESC, p\.created_at, p\.id;/);
  });

  it("DEC-244: the refund request's words, photos, return proof and the seller's answer are on the card", async () => {
    state.rows = [row({}, {
      refund_reason: "not_as_described", refund_note: "The drawer sticks.", refund_status: "to_admin",
      refund_photo_paths: ["b/declutter/refund/o1/1.jpg"], refund_seller_note: "It was fine.", return_way: "drop_off",
      return_dropped_off_at: "2026-12-03T15:00:00Z", return_photo_path: "b/declutter/return/o1/1.jpg", returned_photo_path: null,
    })];
    show(<DeclutterProblemsCard />);
    const block = (await screen.findByText(/^Refund request/)).closest("[data-admin-refund-request]") as HTMLElement;
    expect(within(block).getByText(/sent to us/)).toBeTruthy();
    expect(within(block).getByText("The drawer sticks.", { exact: false })).toBeTruthy();
    expect(within(block).getByText(/The buyer asked \(not as described\):/)).toBeTruthy();
    expect(within(block).getByText(/The seller answered:/)).toBeTruthy();
    expect(within(block).getByText(/Return: the buyer drops it off\. Handed back/)).toBeTruthy();
    expect(await within(block).findByRole("button", { name: "Open photo: The buyer's refund photo 1" })).toBeTruthy();
    expect(await within(block).findByRole("button", { name: "Open photo: The buyer's return photo" })).toBeTruthy();
  });

  it("DEC-577: both names open the profile, each side shows its strikes, and either side can be messaged about the order", async () => {
    state.rows = [row({}, { buyer_strikes: 0, seller_strikes: 2 })];
    show(<DeclutterProblemsCard />);
    const buyer = await screen.findByRole("link", { name: "Hallie B" });
    // FTUD-297: names open admin People, not the public profile.
    expect(buyer.getAttribute("href")).toBe("/admin?view=people&user=b-1");
    expect(screen.getByRole("link", { name: "Sam S" }).getAttribute("href")).toBe("/admin?view=people&user=s-1");
    expect(document.querySelector('[data-problem-person="seller"]')?.textContent).toContain("2 Declutter strikes");
    expect(document.querySelector('[data-problem-person="buyer"]')?.textContent).toContain("no Declutter strikes");
    fireEvent.click(screen.getByRole("button", { name: "Message seller" }));
    // FTUD-206: the two-way Team thread to the seller, about this order; no one-way bell notice.
    expect((await waitFor(() => document.querySelector('[data-team-dialog="s-1"]')))?.textContent).toMatch(/^About your Declutter order HLP-/);
    expect(state.notes).toHaveLength(0);
  });
});

describe("Q4-55 listings to review", () => {
  it("DEC-578: the card shows the seller, their record, the category, condition and wait, and each photo opens", async () => {
    state.pending = [{
      item_id: "i1", seller_id: "s-9", title: "Lamp", description: "", price_cents: 1500, area_label: "Lafayette",
      ai_checked_at: "2026-12-01T00:00:00Z", ai_flag_reason: "Maybe a weapon", approved_listings: 3,
      photo_paths: ["s-9/declutter/i1/a.jpg"], category: "home_decor", condition_stars: 4,
      submitted_at: new Date(Date.now() - 3 * 3600_000).toISOString(), seller_name: "Sue Seller", was_live: true,
    }];
    show(<DeclutterReviewCard />);
    const seller = await screen.findByRole("link", { name: "Sue Seller" });
    expect(seller.getAttribute("href")).toBe("/admin?view=people&user=s-9"); // FTUD-297
    expect(screen.getByText(/3 listings approved before/)).toBeTruthy();
    const facts = document.querySelector("[data-review-facts]")?.textContent ?? "";
    expect(facts).toContain("Lightly used");
    expect(facts).toMatch(/Sent about 3 hours ago/);
    expect(screen.getByText("Edited after it went live")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open photo 1" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });
});

describe("Q4-55 buying funnel", () => {
  it("DEC-585: every step shows (0 when nobody reached it), with a share of viewers, decline codes under Payment failed, and its own name", async () => {
    state.funnel = [
      { step: "item_view", detail: null, events: 40, people: 30 },
      { step: "buy_now_tap", detail: null, events: 9, people: 6 },
      { step: "payment_failed", detail: null, events: 2, people: 2 },
      { step: "payment_failed", detail: "card_declined", events: 1, people: 1 },
      { step: "payment_failed", detail: "do_not_honor", events: 1, people: 1 },
      { step: "payment_failed", detail: "some_new_code", events: 1, people: 1 },
    ];
    show(<DeclutterFunnelCard />);
    // Q5-43 (25371a291c) shortened the card title to "Buyers, step by step".
    expect(await screen.findByText("Buyers, step by step (last 7 days)")).toBeTruthy();
    await screen.findByText("Viewed an item");
    const rows = Array.from(document.querySelectorAll("[data-declutter-funnel] tbody tr")).map((tr) => Array.from(tr.querySelectorAll("td")).map((td) => td.textContent));
    expect(rows.map((r) => r[0])).toEqual([
      "Viewed an item", "Tapped Buy now", "Opened the payment page", "Came back from the payment page", "Paid", "Payment failed",
      // FTUD-300: decline codes in plain words; an unknown one still shows.
      "· The bank said no, no reason given", "· The bank said no, no reason given", "· some new code",
    ]);
    expect(rows[4]).toEqual(["Paid", "0", "0", "0%"]);
    expect(rows[1][3]).toBe("20%");
    expect(rows[6][3]).toBe("");
    const analytics = readFileSync(resolve(root, "src/components/admin/adminAnalytics/SectionFunnel.tsx"), "utf8");
    expect(analytics).toContain('"Declutter listings: listed to handed over"');
  });

  it("DEC-585: under 5 viewers the share says Not enough yet", async () => {
    state.funnel = [{ step: "item_view", detail: null, events: 4, people: 3 }];
    show(<DeclutterFunnelCard />);
    await screen.findByText("Viewed an item");
    expect(screen.getAllByText("Not enough yet")).toHaveLength(6);
  });
});

describe("Q4-55 reported questions, answers and reviews", () => {
  it("DEC-575: removing asks first with a reason the author reads, and the server tells them", async () => {
    show(<ReportedCopy report={{ id: "r1", reported_type: "declutter_answer", reported_id: "q1", reported_content: "Call me", status: "pending" }} onDone={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove Answer" }));
    expect(state.removed).toEqual([]);
    expect(await screen.findByText("Remove this answer?")).toBeTruthy();
    expect(screen.getByText(/We tell the seller and they read your reason\./)).toBeTruthy();
    const remove = screen.getByRole("button", { name: "Remove" }) as HTMLButtonElement;
    expect(remove.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reason they read"), { target: { value: "Phone numbers stay in the app" } });
    fireEvent.click(remove);
    await waitFor(() => expect(state.removed).toEqual([["question", "q1", "answer", "r1", "Phone numbers stay in the app"]]));
    expect(migration).toContain("format('Louisiana Helpr removed your %s on \"%s\".', p_part, v_item.title)");
    expect(migration).toContain("PERFORM public.declutter_notify(r.reviewer_id, 'declutter_sales', 'Your review was removed',");
    // The member reads it in Spanish too.
    expect(noticeInSpanish("Your answer was removed")).toBe("Se quitó su respuesta");
    expect(noticeInSpanish('Louisiana Helpr removed your answer on "Oak chair". Why: Phone numbers stay in the app'))
      .toBe('Louisiana Helpr quitó su respuesta en "Oak chair". Motivo: Phone numbers stay in the app');
    expect(noticeInSpanish('Louisiana Helpr removed your review on "Oak chair" and "Lamp".')).toBe('Louisiana Helpr quitó su reseña sobre "Oak chair" y "Lamp".');
  });
});

describe("Q4-55 reported listings", () => {
  const listing = (over: Record<string, unknown> = {}) => ({
    item_id: "i1", title: "Brass lamp", description: "Works fine, call me off the app", price_cents: 1550, status: "paused",
    seller_id: "s-1", seller_hidden: false, is_seed: false, category: "home", condition_stars: 4,
    review_note: "Paused after a report", photo_paths: ["s-1/lamp-1.jpg", "s-1/lamp-2.jpg"], ...over,
  });
  const listingReport = { id: "r9", reported_type: "declutter_item", reported_id: "i1", status: "pending" } as unknown as Report;

  it("DEC-573: View Listing opens the listing as an admin sees it, whatever its status, with what members see", async () => {
    state.adminItem = listing();
    show(<MemoryRouter><ReportSubjectButton report={listingReport} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /View Listing/ }));
    expect(await screen.findByText("Admin view: this listing is paused by the seller.")).toBeTruthy();
    expect(state.rpcs).toContainEqual(["declutter_admin_item", { p_item_id: "i1" }]);
    expect(screen.getByText("$15.50")).toBeTruthy();
    expect(screen.getByText("Works fine, call me off the app")).toBeTruthy();
    expect(screen.getByText("Paused after a report")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open photo 2" })).toBeTruthy();
    // Members can't see a paused listing, so there's no member page to open.
    expect(button("Open Listing Page")).toBeNull();
  });

  it("DEC-573: a live listing also offers the member page; a hidden test one says so", async () => {
    state.adminItem = listing({ status: "live" });
    const { unmount } = show(<MemoryRouter><ReportSubjectButton report={listingReport} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /View Listing/ }));
    expect(await screen.findByRole("button", { name: "Open Listing Page" })).toBeTruthy();
    unmount();
    state.adminItem = listing({ status: "live", seller_hidden: true, is_seed: true });
    show(<MemoryRouter><ReportSubjectButton report={listingReport} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /View Listing/ }));
    expect(await screen.findByText("Admin view: this listing is up for sale, hidden by the seller, a test listing.")).toBeTruthy();
    expect(button("Open Listing Page")).toBeNull();
  });

  it("DEC-573: the report keeps the listing as it read, its photos open, and nothing offers to remove a question", () => {
    show(<ReportedCopy report={{ id: "r9", reported_type: "declutter_item", reported_id: "i1", status: "pending",
      reported_content: "Item: Brass lamp\nPrice: $15.50\nWorks fine\nPhotos: s-1/lamp-1.jpg, s-1/lamp-2.jpg" }} onDone={() => undefined} />);
    expect(screen.getByText("Reported listing:", { exact: false })).toBeTruthy();
    expect(screen.getByText(/Item: Brass lamp/).textContent).not.toContain("Photos:");
    expect(screen.getByRole("list", { name: "Photos when it was reported" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open photo 1" })).toBeTruthy();
    expect(button("Remove Question")).toBeNull();
    const sql = readFileSync(resolve(root, "supabase/migrations/20261210211000_q4_55_dec573_reported_listing_copy_and_admin_read.sql"), "utf8");
    // Postgres runs BEFORE triggers in name order: the copy must run after report_message_party_and_copy clears it.
    expect("trg_reports_declutter_item_copy" > "trg_report_message_party_and_copy").toBe(true);
    expect(sql).toContain("CREATE TRIGGER trg_reports_declutter_item_copy\n  BEFORE INSERT ON public.reports");
  });
});
