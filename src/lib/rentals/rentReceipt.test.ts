/**
 * R5 receipts (a PDF since 2026-12-28, HOM-42): the member gets one file named for the day and the payment, is told it
 * downloaded, and a failure is told and reported instead of passing silently. What the receipt says:
 * src/test/homesAudit1227/money.test.tsx.
 * @mutate src/lib/rentals/rentReceipt.ts |     toast.error(t("hm.rec.failed")); |
 * @mutate src/lib/rentals/rentReceipt.ts |     doc.text(lines, MARGIN, y, { lineHeightFactor: 1.3 }); |
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const toasts: Array<[string, string]> = [];
vi.mock("sonner", () => ({
  toast: Object.assign((m: string) => { toasts.push(["plain", m]); }, { error: (m: string) => { toasts.push(["error", m]); } }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const reports = vi.hoisted(() => vi.fn());
vi.mock("@/lib/errorLogger", () => ({ report: reports }));
const share = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => "downloaded"));
vi.mock("@/lib/nativeShare", () => ({ shareFileNative: share }));
const drawn: string[] = [];
vi.mock("@/lib/pdfDocument", () => {
  const doc = { setFont: () => {}, setFontSize: () => {}, splitTextToSize: (s: string) => [s], text: (s: string | string[]) => { drawn.push([s].flat().join(" ")); } };
  return {
    CONTENT_W: 500, INK: 0, MARGIN: 40, MUTED: 0,
    createLetterheadPdf: async () => ({ doc, ink: () => {}, rule: () => {}, y: 100 }),
    finishPdf: (_d: unknown, fileName: string) => ({ fileName }),
  };
});

import { saveRentReceipt } from "./rentReceipt";
import type { RentLedger, RentPayment } from "./rent";

const PAY: RentPayment = { id: "abcdef12-0000", amount_cents: 90000, paid_on: "2026-11-01", method: "zelle", reported_by: "tenant", status: "confirmed", decline_reason: null,
  decided_at: "2026-11-02T18:00:00Z", corrections: [], correctable_until: null, disputes: [] };
const LEDGER: RentLedger = { side: "tenant", tenancy_status: "active", lease_ends_on: null, open: true, open_until: null, plan: null, balance_cents: 0, tenant_name: "Terry T.", landlord_name: "Dana L.",
  home: { label: "Oak", unit_label: "Main", street_address: "1 Oak St", city: "Lafayette", zip_code: "70501" }, charges: [], payments: [PAY] };

beforeEach(() => {
  toasts.length = 0;
  drawn.length = 0;
  vi.clearAllMocks();
});

describe("saveRentReceipt", () => {
  it("hands over one PDF with the receipt's lines on it, and says so", async () => {
    await saveRentReceipt(LEDGER, PAY);
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0][0]).toMatchObject({ fileName: "rent-receipt-2026-11-01-abcdef12.pdf" });
    for (const line of ["Terry T.", "Dana L.", "1 Oak St, Lafayette, LA 70501", "$900.00"]) expect(drawn).toContain(line);
    expect(toasts).toEqual([["plain", "Receipt downloaded"]]);
    expect(reports).not.toHaveBeenCalled();
  });
  it("tells the member and reports it when the file can't be made", async () => {
    share.mockRejectedValueOnce(new Error("storage is full"));
    await expect(saveRentReceipt(LEDGER, PAY)).resolves.toBeUndefined();
    expect(toasts).toEqual([["error", "Couldn't make the receipt. Try again."]]);
    expect(reports).toHaveBeenCalledTimes(1);
  });
});
