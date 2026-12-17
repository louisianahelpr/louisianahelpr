/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15): Shops words. Each case names its finding.
 * Red before: each @mutate below puts the English-only or old line back, measured by running this file.
 *
 * SHO-078: the time left to answer and the delivery-fee problems were English for a Spanish reader.
 * @mutate src/lib/shops/orders.ts | return left === null ? null : tr("sho.left.toAnswer", { left }); | return left === null ? null : `${left} left to answer`;
 * @mutate src/lib/shops/delivery.ts | return shopWords("Use whole dollars."); | return "Use whole dollars.";
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { timeLeftText } from "@/lib/shops/orders";
// The Shop tab's screens register the order words (enShopOrders) before a card reads them; so does this test.
import "@/lib/i18n/enShopOrders";
import { deliveryFeeProblem } from "@/lib/shops/delivery";

afterEach(() => { __resetLangForTests(); setLang("en"); });

describe("SHO-078: the Shop tab's left-over English", () => {
  it("time left and the delivery-fee problems read in Spanish", async () => {
    const now = Date.parse("2026-12-15T12:00:00Z");
    expect(timeLeftText("2026-12-15T14:05:00Z", now)).toBe("2h 5m left to answer");
    expect(timeLeftText("2026-12-15T12:30:00Z", now)).toBe("30m left to answer");
    expect(deliveryFeeProblem(550)).toBe("Use whole dollars.");
    __resetLangForTests();
    setLang("es");
    await ensureLangLoaded();
    expect(timeLeftText("2026-12-15T14:05:00Z", now)).toBe("Quedan 2h 5m para responder");
    expect(timeLeftText("2026-12-15T12:30:00Z", now)).toBe("Quedan 30m para responder");
    expect(deliveryFeeProblem(550)).toBe("Use dólares enteros.");
    expect(deliveryFeeProblem(300)).toBe("Que sea gratis, o de $5 a $150.");
  });
});
