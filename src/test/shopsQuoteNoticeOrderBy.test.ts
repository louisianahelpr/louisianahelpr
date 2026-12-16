/**
 * SHO-348 (fix queue 12-15, Shops audit 12-03): the buyer's "Your custom order has a price" notice said "It stands for
 * 7 days.", leaving the buyer to count. The newest shops_quote_custom_request (20261216042225) names the day and the
 * time to order by, in Louisiana's clock (the price's expires_at, v_now + 7 days), and the Spanish notice reads both
 * shapes (with and without "ready from"), each day in Spanish.
 *
 * @mutate supabase/migrations/20261216042225_shops_quote_notice_order_by_day.sql | Order it by %s at %s in My orders. | It stands for 7 days.
 * @mutate supabase/functions/_shared/noticeEs.ts |       if (tok === "day" \|\| tok === "day2") vals[tok] = dayInSpanish(m[i + 1]); |       if (tok === "day") vals[tok] = dayInSpanish(m[i + 1]);
 */
import { describe, expect, it } from "vitest";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { newestFunction } from "@/test/helpers/parityReaders";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const flat = (name: string) => blankSqlComments(newestFunction(name).body).replace(/\s+/g, " ");

describe("SHO-348: the custom price notice says the day to order by", () => {
  it("the newest shops_quote_custom_request writes the order-by day and time, not 'stands for 7 days'", () => {
    const body = flat("shops_quote_custom_request");
    expect(body).toContain("Order it by %s at %s in My orders.");
    expect(body).not.toContain("It stands for 7 days");
    expect(body).toContain("to_char((v_now + interval '7 days') AT TIME ZONE 'America/Chicago', 'FMMonth FMDD')");
    expect(body).toContain("to_char((v_now + interval '7 days') AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM')");
    // The day it names is the day the price ends (expires_at), so the two can't drift apart.
    expect(body).toContain("expires_at = v_now + interval '7 days'");
  });

  it("reads in Spanish, with and without the ready-from day", () => {
    expect(noticeInSpanish("Bayou Cakes sent a price of $40.00 for your custom order, ready from December 18. Order it by December 22 at 3:10 PM in My orders."))
      .toBe("Bayou Cakes le mandó un precio de $40.00 por su pedido personalizado, listo desde el 18 de diciembre. Pídalo antes del 22 de diciembre a las 3:10 PM en Mis pedidos.");
    expect(noticeInSpanish("Bayou Cakes sent a price of $40.00 for your custom order. Order it by January 4 at 11:05 AM in My orders."))
      .toBe("Bayou Cakes le mandó un precio de $40.00 por su pedido personalizado. Pídalo antes del 4 de enero a las 11:05 AM en Mis pedidos.");
  });
});
