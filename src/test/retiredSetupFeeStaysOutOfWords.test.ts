import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { enShopOrders } from "@/lib/i18n/enShopOrders";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

/**
 * Q2895 / V-006: the one-time setup fee is retired (owner 2026-12-15, "It's gone, fix the words"). A screen may name it
 * only with a live amount above 0 (or on the record of a job that really paid it), never as "any setup fee" or "if this
 * was your first job". The rendered fee-0 cases sit in shopOrderSheetTotal, shopCustomOrderForm, q2-08-shop-page,
 * q4-73 and refundPanelAudit1216; this pins the words themselves.
 *
 * @mutate src/components/refund/RefundRequestDialog.tsx | everything except the card cost. Your receipt | everything except the card cost, and the one-time setup fee if this was your first job. Your receipt
 * @mutate src/lib/i18n/enJobWorking.ts | The card cost isn't refunded." | The card cost, and a first job's one-time setup fee, aren't refunded."
 */
const read = (p: string) => blankComments(readFileSync(resolve(__dirname, "..", p), "utf8"));
const SCREENS = [
  "components/DisputeDialog.tsx",
  "components/refund/RefundRequestDialog.tsx",
  "components/refund/RefundRequestPanel.tsx",
  ...readdirSync(resolve(__dirname, "../components/shops")).filter((f) => f.endsWith(".tsx") && !f.includes(".test.")).map((f) => `components/shops/${f}`),
];

describe("Q2895: no member screen hints at the retired setup fee", () => {
  it("names no maybe-fee on the refund, dispute and Shops screens", () => {
    expect(SCREENS.length).toBeGreaterThan(20);
    for (const f of SCREENS) {
      expect(read(f), f).not.toMatch(/(any|first job's|and) (the )?one-time (account )?setup fee|setup fee if this was/i);
    }
  });

  it("the dictionaries carry no no-amount setup fee line, in English or Spanish", () => {
    for (const k of ["shb.sp.dl.payMaybe", "shb.sp.dl.payWithSetupMaybe", "sho.sheet.taxSetupAdded"]) {
      expect({ ...enShopsBrowse, ...enShopOrders }).not.toHaveProperty([k]);
    }
    expect(enJobWorking["jw.dispute.posterRefundBullet"]).not.toMatch(/setup/i);
    expect(esJobWorking["jw.dispute.posterRefundBullet"]).not.toMatch(/configuraci|apertura/i);
  });
});
