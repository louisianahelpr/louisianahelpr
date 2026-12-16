// @mutate src/components/shops/ShopCustomRequestsList.tsx |   return new Date(expiresAt).toLocaleString(undefined, | return new Date(expiresAt.slice(0, 10) + "T12:00:00").toLocaleString(undefined,
// @mutate src/components/shops/ShopCustomRequestsList.tsx |   const end = new Date(Number.isFinite(wantedEnd) ? Math.min(weekEnd, wantedEnd) : weekEnd); |   const end = new Date(weekEnd);
/*
 * TZ SWEEP (Shops deep audit 12-03, SHO-324 / SHO-325): a price's "good until" and a request's "answer by" are read in
 * the member's own clock, as the server ends them. A price sent at 7:00 PM CST on Dec 3 ends Dec 10, 7:00 PM CST (a
 * UTC slice said Dec 11); a request needed by Dec 5 ends with Dec 5 in Louisiana, not 7 days after it was sent.
 */
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const { answerByText, priceGoodUntilText } = await import("./ShopCustomRequestsList");

const ORIGINAL_TZ = process.env.TZ;
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

describe("custom request dates in Louisiana", () => {
  it("SHO-324: a price sent in the evening is good until that evening a week on, not a day later", () => {
    process.env.TZ = "America/Chicago";
    const text = priceGoodUntilText("2026-12-11T01:00:00Z");
    expect(text).toMatch(/December 10/);
    expect(text).toMatch(/7:00/);
  });
  it("SHO-325: a need-by date sooner than 7 days sets the answer-by day", () => {
    process.env.TZ = "America/Chicago";
    expect(answerByText("2026-12-03T15:00:00Z", "2026-12-05", "shop")).toBe(", answer by December 5");
    expect(answerByText("2026-12-03T15:00:00Z", "2026-12-20", "buyer")).toBe(", the shop has until December 10");
    expect(answerByText("2026-12-03T15:00:00Z", null, "shop")).toBe(", answer by December 10");
  });
});
