/**
 * DEC-488: MONEY_TYPES held declutter_sales and declutter_refunds whole, so chat, hold and reminder notices
 * ("Reserved: check out within 30 minutes", "Refund request", "Check out within 24 hours") wore the rust money tint
 * that Board 28 keeps for money. Those two kinds now tint by title: payment, payout and refund titles stay rust.
 *
 * @mutate src/components/notificationPanel/NotificationLeading.tsx | const money = moneyKind \|\| isShopsMoneyNotice(n) \|\| isDeclutterMoneyNotice(n); | const money = moneyKind \|\| isShopsMoneyNotice(n) \|\| n.type.startsWith("declutter_");
 * @mutate src/components/notificationPanel/notificationPanelHelpers.tsx | return DECLUTTER_MONEY_TITLES.has(title) \|\| title.startsWith("Your payout for "); | return true;
 */
import { describe, expect, it } from "vitest";
import { join, resolve } from "node:path";
import { render } from "@testing-library/react";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { NotificationLeading } from "@/components/notificationPanel/NotificationLeading";
import { isDeclutterMoneyNotice } from "@/components/notificationPanel/notificationPanelHelpers";
import type { Notification } from "@/components/notificationPanel/types";

const note = (type: string, title: string): Notification =>
  ({ id: `n-${title}`, type, title, message: "", read: false, created_at: new Date().toISOString(), link: null, actor_id: null, job_id: null }) as unknown as Notification;

const tintOf = (type: string, title: string): string | null => {
  const { container } = render(<NotificationLeading n={note(type, title)} face={undefined} />);
  return container.querySelector("[data-notif-tint]")?.getAttribute("data-notif-tint") ?? null;
};

const MONEY = [
  ["declutter_sales", "Payment received"],
  ["declutter_sales", "Buyer paid"],
  ["declutter_sales", "Your payout was sent"],
  ["declutter_sales", 'Your payout for "Lamp" is on its way'],
  ["declutter_refunds", "Refund on its way"],
  ["declutter_refunds", "Buyer refunded"],
] as const;

const NOT_MONEY = [
  ["declutter_sales", "Reserved: check out within 30 minutes"],
  ["declutter_sales", "Check out within 24 hours"],
  ["declutter_sales", "Sold: waiting for the buyer to pay"],
  ["declutter_sales", "New message about your order"],
  ["declutter_sales", "Unread message"],
  ["declutter_refunds", "Refund request"],
  ["declutter_refunds", "Louisiana Helpr will decide"],
] as const;

describe("DEC-488: only Declutter money notices wear the money tint", () => {
  it("is not vacuous", () => {
    expect(MONEY.length + NOT_MONEY.length).toBeGreaterThan(10);
  });

  it.each(MONEY)("%s '%s' stays rust", (type, title) => {
    expect(isDeclutterMoneyNotice({ type, title })).toBe(true);
    expect(tintOf(type, title)).toBe("money");
  });

  it.each(NOT_MONEY)("%s '%s' is plain", (type, title) => {
    expect(isDeclutterMoneyNotice({ type, title })).toBe(false);
    expect(tintOf(type, title)).toBe("plain");
  });

  it("'Card saved' keeps its good-money glyph", () => {
    expect(tintOf("declutter_sales", "Card saved")).toBe("good");
  });

  it("every money title it lists is a title declutter_notice_type still files", () => {
    const defs = effectiveDefs(join(resolve(__dirname, "../.."), "supabase", "migrations"));
    const fn = defs.get("declutter_notice_type");
    expect(fn).toBeTruthy();
    const body = blankSqlComments(fn!.stmt);
    expect(body.length).toBeGreaterThan(2000);
    for (const [, title] of MONEY.filter(([, t]) => !t.startsWith("Your payout for"))) {
      expect(body, title).toContain(`'${title.replace(/'/g, "''")}'`);
    }
  });
});
