/**
 * Fix queue 12-03 (2026-12-11), Q5-43: Declutter admin and moderation. One test per finding, each named with its id.
 * Not built here: DEC-586 (test-account filter through is_test_subject) and DEC-599 (is_mine on the queues) both change the
 * return shape of declutter_admin_open_problems / declutter_admin_pending_items, which Q4-55 restated this week.
 * The SQL (DEC-593, DEC-594) is read from the effective function definitions and run on a real database in
 * src/test/pglite/q5_43.pglite.mjs (NEW_MIGRATION=skip red).
 *
 * @mutate src/pages/admin/preview/DeclutterPreviewPage.tsx | backTo="/admin?view=declutter" | backTo="/admin?tab=settings"
 * @mutate src/components/admin/settings/DeclutterProblemTalk.tsx | Chat before payment | Chat
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";

const read = (p: string) => readFileSync(resolve(__dirname, "../../../", p), "utf8");
const DEFS = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));

const talk = vi.hoisted(() => ({
  rows: [] as unknown[],
  geo: null as null | { latitude: number; longitude: number },
}));
vi.mock("@/lib/declutter/adminProblemCase", () => ({ fetchProblemTalk: async () => talk.rows }));
vi.mock("@/components/declutter/OrderTalkPhotoParts", () => ({ OrderTalkMessagePhoto: () => null }));
vi.mock("@/lib/geocode", () => ({ geocodeAddress: async () => talk.geo }));

import { ProblemTalk } from "@/components/admin/settings/DeclutterProblemTalk";
import { FindAddressButton } from "@/components/admin/settings/FindAddressButton";

describe("Q5-43", () => {
  it("DEC-595: the Declutter cards use plain names that match what members see", () => {
    const want: Record<string, string> = {
      "src/components/admin/settings/DeclutterReviewCard.tsx": 'title="Listings to review"',
      "src/components/admin/settings/DeclutterProblemsCard.tsx": 'title="Problems on paid sales"',
      "src/components/admin/settings/MeetupSpotsCard.tsx": 'title="Safe meeting spots"',
      "src/components/admin/settings/DeclutterShippingClaimsCard.tsx": 'title="Shipping claims and returns"',
      "src/components/admin/settings/DonationPartnersCard.tsx": 'title="Charities for donations"',
      "src/components/admin/settings/DeclutterFunnelCard.tsx": 'title="Buyers, step by step (last 7 days)"',
      "src/components/admin/settings/DeclutterPreviewCard.tsx": 'title="See what buyers and sellers see (practice data)"', // FTUD-294..304 (L11) renamed it
    };
    const cards = readdirSync(resolve(__dirname, "../../../src/components/admin/settings")).filter((f) => f.endsWith("Card.tsx") && read(`src/components/admin/settings/${f}`).includes('title="'));
    expect(cards.length).toBeGreaterThan(17);
    for (const [file, text] of Object.entries(want)) expect(read(file), file).toContain(text);
    expect(read("src/components/admin/settings/DeclutterReviewCard.tsx")).toMatch(/Show test accounts\s*<Switch/);
    // FTUD-218 (M13): on the Declutter page one page-level switch drives every card.
    expect(read("src/components/admin/AdminDeclutter.tsx")).toMatch(/Show test accounts on this page\s*<Switch/);
    expect(read("src/components/admin/AdminReports.tsx")).toMatch(/Show test accounts\s*<Switch/);
  });

  it("DEC-597: chat before payment comes first and has its own heading, then after payment, then questions", async () => {
    talk.rows = [
      { kind: "order_chat", side: "buyer", said_at: "2026-12-02T15:00:00Z", body: "After pay line", photo_path: null },
      { kind: "chat", side: "seller", said_at: "2026-12-01T15:00:00Z", body: "Before pay line" },
      { kind: "question", side: "buyer", said_at: "2026-12-01T12:00:00Z", body: "Is it solid?", answer: null, removed: false },
    ];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(<QueryClientProvider client={qc}><ProblemTalk problemId="p1" /></QueryClientProvider>);
    await waitFor(() => expect(screen.getByText("Chat before payment")).toBeTruthy());
    const heads = [...container.querySelectorAll("h5")].map((h) => h.textContent);
    expect(heads).toEqual(["Chat before payment", "Chat after payment", "Questions on the items"]);
    expect(container.innerHTML.indexOf("Before pay line")).toBeLessThan(container.innerHTML.indexOf("After pay line"));
  });

  it("DEC-588 / FTU-1665: every stage preview's back and Leave go to the Stage previews list or the Declutter view", () => {
    expect(read("src/pages/admin/preview/DeclutterPreviewPage.tsx")).toContain('backTo="/admin?view=declutter"');
    expect(read("src/pages/admin/preview/JobPreviewPage.tsx")).toContain('backTo="/admin?view=previews"');
    for (const f of ["Messages", "Onboarding", "Job"]) {
      expect(read(`src/pages/admin/preview/${f}PreviewPage.tsx`), f).toContain('navigate("/admin?view=previews")');
    }
    for (const f of ["Declutter", "Messages", "Onboarding", "Job"]) {
      expect(read(`src/pages/admin/preview/${f}PreviewPage.tsx`), f).not.toMatch(/tab=settings|view=reports|view=jobs/);
    }
  });

  it("DEC-591: Find this address fills latitude and longitude, and says so when it cannot", async () => {
    const onFound = vi.fn();
    talk.geo = { latitude: 30.4515, longitude: -91.1871 };
    render(<FindAddressButton address="100 Main St, Baton Rouge" onFound={onFound} />);
    fireEvent.click(screen.getByRole("button", { name: "Find this address" }));
    await waitFor(() => expect(onFound).toHaveBeenCalledWith("30.4515", "-91.1871"));
    talk.geo = null;
    onFound.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Find this address" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/couldn't find that address/));
    expect(onFound).not.toHaveBeenCalled();
    expect(read("src/components/admin/settings/MeetupSpotsCard.tsx")).toContain("<FindAddressButton");
    expect(read("src/components/admin/settings/DonationPartnersCard.tsx")).toContain("<FindAddressButton");
  });

  it("DEC-593: a gift-card-only order records the funnel 'paid' step", () => {
    const body = DEFS.get("redeem_gift_card_for_declutter_order")?.stmt ?? "";
    expect(body).toMatch(/declutter_mark_order_paid\(p_order_id[\s\S]*PERFORM public\.declutter_funnel_server_event\('paid', p_order_id\)/);
  });

  it("DEC-594: the overdue-check alert names no internal job and points to Health", () => {
    const body = DEFS.get("declutter_alert_overdue_checks")?.stmt ?? "";
    expect(body).toContain("Our automatic checker may be stuck. Open Health to see it, or ask the team.");
    expect(body).not.toMatch(/declutter-check-sweep may|declutter-ai-draft logs|cron runs/);
  });
});
