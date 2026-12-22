/**
 * The two money rows say what each one covers: their names alone can't, because the
 * senders don't split them cleanly (prod titles, 60 days, read 2026-10-30). NOID-15 (10-31)
 * moved payouts and tips to financial_alerts (src/test/payoutAndTipNoticesOneRow.test.ts),
 * so Job payments no longer owns up to an overlap.
 *
 * @mutate src/components/notificationPreferences/CategoryRow.tsx | {item.description && ( | {false && (
 * @mutate src/components/notificationPreferences/constants.tsx |  description: "Job receipts and refunds.", |  description: "Job receipts, refunds and saved cards. Some payouts and tips too.",
 * @mutate src/components/notificationPreferences/constants.tsx |  description: "The hold and charge on your card for a job you post, adding your bank, payouts and tips.", |
 * @mutate src/components/notificationPreferences/constants.tsx | label: "Buying & selling", | label: "Sales",
 * @mutate src/components/notificationPreferences/constants.tsx | label: "Pickups", description: "Pickup and delivery times, reminders and updates.", | label: "Pickups",
 * @mutate src/components/notificationPreferences/constants.tsx | label: "New messages", description: "Job messages and Declutter chats. A job message you haven't read gets a reminder after 15 minutes and again after 2 hours; a Declutter chat gets one reminder. Texts only come if Text alerts are on. A chat is emailed with the first reminder.", | label: "New messages",
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { CategoryRow } from "./CategoryRow";
import { declutterRows, defaultPrefs, rows } from "./constants";

const show = (key: string) => {
  const item = rows.find((r) => r.key === key);
  if (!item) throw new Error(`no row ${key}`);
  return render(
    <CategoryRow item={item} prefs={defaultPrefs} emailMasterEnabled emailShownOn saving={false} loaded savingKey={null} locked={false} onToggle={() => {}} />,
  );
};

describe("the money rows' descriptions", () => {
  it("Receipts and refunds (payments) says refunds and finished jobs, and no longer claims payouts or tips", () => {
    show("payments");
    expect(screen.getByText("Job receipts and refunds.")).toBeInTheDocument();
    // FTU-0488: card holds are switched by Payouts and tips, so this row no longer claims saved cards.
    expect(screen.queryByText(/saved cards/i)).toBeNull();
    expect(screen.queryByText(/payouts|tips/i)).toBeNull();
  });

  it("Payouts and tips (financial_alerts) says held money, payouts and tips", () => {
    show("financial_alerts");
    expect(screen.getByText("The hold and charge on your card for a job you post, adding your bank, payouts and tips.")).toBeInTheDocument();
  });

  it("neither uses a word the notice rules bar", () => {
    for (const r of rows) expect(r.description ?? "").not.toMatch(/escrow|\bfee\b/i);
  });

  // FTU-0489 / V-363 (fix queue Q3-16): every main row carries one now (only 6 of 14 did); the giveaway row's text existed
  // in enNotifPrefs but never showed.
  it("FTU-0489: every main row carries a one-line description (floor: the list still has its rows)", () => {
    expect(rows.length).toBeGreaterThan(10);
    for (const r of rows) expect(r.description ?? "", r.key).toMatch(/^[A-Z].{15,}\.$/);
  });

  // F102 (owner UI audit 11-09): plain outcome names, not overlapping category words.
  // @mutate src/components/notificationPreferences/constants.tsx | label: "Receipts and refunds", | label: "Job payments",
  // @mutate src/components/notificationPreferences/constants.tsx | label: "Payouts and tips", | label: "Payments and tips",
  // @mutate src/components/notificationPreferences/constants.tsx | label: "Account and safety alerts", | label: "System alerts",
  it("F102: the overlapping switch names are plain outcomes", () => {
    const label = (k: string) => rows.find((r) => r.key === k)?.label;
    expect(label("job_updates")).toBe("Changes to my jobs");
    expect(label("work_status")).toBe("Helpr's progress");
    expect(label("payments")).toBe("Receipts and refunds");
    expect(label("financial_alerts")).toBe("Payouts and tips");
    expect(label("system_alerts")).toBe("Account and safety alerts");
    const all = rows.map((r) => r.label);
    for (const old of ["Job updates", "Work status", "Job payments", "Payments and tips", "System alerts"]) expect(all).not.toContain(old);
  });

  it("FTU-0489: Reviews draws its description under the label", () => {
    show("reviews");
    expect(screen.getByText("When someone reviews you, and reminders to leave yours.")).toBeInTheDocument();
  });

  // A3-105 (audit 11-01): the unread-message reminders (20261101183017, type 'message') had no mention; the Messages
  // row now says they exist and what controls their texts.
  it("Messages names the unread reminders and says texts follow Text alerts", () => {
    show("messages");
    expect(screen.getByText(/Declutter chats\. A job message you haven't read gets a reminder after 15 minutes and again after 2 hours; a Declutter chat gets one reminder\. Texts only come if Text alerts are on\./, { normalizer: (x) => x })).toBeInTheDocument();
  });
});

// A3-103 (audit 11-01): every Declutter switch says what it sends, and the row that carries the BUYER's checkout
// deadline (declutter_sales: "Reserved: check out within 30 minutes") is named for both sides.
describe("the Declutter rows' descriptions", () => {
  it("every Declutter row has one line (floor: all eight rows)", () => {
    expect(declutterRows.length).toBeGreaterThan(7);
    for (const r of declutterRows) expect(r.description ?? "", r.key).toMatch(/^[A-Z].{15,}\.$/);
    for (const r of declutterRows) expect(r.description ?? "").not.toMatch(/escrow|\bfee\b/i);
  });

  it("the sales row is named for buyers and sellers and says it holds the checkout deadlines", () => {
    const sales = declutterRows.find((r) => r.key === "declutter_sales");
    expect(sales?.label).toBe("Buying & selling");
    expect(sales?.description).toMatch(/checkout deadlines when you buy/);
    render(<CategoryRow item={sales!} prefs={defaultPrefs} emailMasterEnabled emailShownOn saving={false} loaded savingKey={null} locked={false} onToggle={() => {}} />);
    expect(screen.getByText(sales!.description!)).toBeInTheDocument();
  });
});
