/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15). SHO-075: a changed pickup address never told the buyers with accepted
 * orders. Behaviour: src/test/pglite/shopsPickupAddressChangeTellsBuyers.pglite.mjs (ALL PASS; NEW_MIGRATION=skip 4
 * failed; planted "no 7-day window" 2 failed). This pins the trigger, the Spanish notice and the owner's line.
 *
 * @mutate supabase/migrations/20261216191900_shops_pickup_address_change_tells_buyers.sql |   AFTER UPDATE OF line1, line2, city, postal_code ON public.shop_pickup_addresses | AFTER UPDATE OF line1 ON public.shop_pickup_addresses
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |        AND NOT EXISTS (SELECT 1 FROM public.shop_order_lines l WHERE l.order_id = so.id AND l.at_buyer) |        AND true
 * @mutate src/components/shops/ShopPickupAddressSection.tsx | {current.data && <p className="text-ds-11 text-muted-foreground" data-testid="shop-pickup-buyers-told">{t("sed.pk.buyersTold")}</p>} | {null}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { newestTriggerText } from "../helpers/migrationTriggers";
import { blankSqlComments } from "../helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
const pk = vi.hoisted(() => ({ fetchMyPickupAddress: vi.fn(), fetchMyPickupAddressProblem: vi.fn(async () => null) }));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/pickupAddress")>()), ...pk }));
import ShopPickupAddressSection from "@/components/shops/ShopPickupAddressSection";

const MIG = "supabase/migrations";
const SQL = blankSqlComments(effectiveDefs(MIG).get("shop_pickup_address_changed_tell_buyers")?.stmt ?? "").replace(/\s+/g, " ");
const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ShopPickupAddressSection /></QueryClientProvider>);
afterEach(cleanup);

describe("SHO-075: a changed pickup address tells the buyers who can see it", () => {
  it("fires on any address column, and follows shops_order_pickup_address's reveal rule", () => {
    expect(newestTriggerText(MIG, "trg_shop_pickup_address_changed_tell_buyers").replace(/\s+/g, " ")).toContain("AFTER UPDATE OF line1, line2, city, postal_code ON public.shop_pickup_addresses");
    for (const rule of ["so.status = 'accepted'", "public.shop_local_today() <= so.ready_date + 7", "NOT so.is_digital",
      "(so.fulfillment = 'pickup' OR (so.fulfillment = 'helpr_delivers' AND so.helpr_unfilled_at IS NOT NULL))",
      "AND NOT EXISTS (SELECT 1 FROM public.shop_order_lines l WHERE l.order_id = so.id AND l.at_buyer)"]) expect(SQL).toContain(rule);
  });
  it("the notice reads in Spanish", () => {
    expect(noticeInSpanish("Pickup address changed")).toBe("Cambió la dirección para recoger");
    expect(noticeInSpanish("The shop changed its pickup address for your order for December 17. Open the order to see the new address before you go."))
      .toBe("La tienda cambió la dirección para recoger su pedido del 17 de diciembre. Abra el pedido para ver la nueva dirección antes de ir.");
  });
  it("the owner is told, before saving a change, that buyers get a notice", async () => {
    pk.fetchMyPickupAddress.mockResolvedValue({ line1: "12 Oak St", line2: null, city: "Lafayette", state: "LA", postal_code: "70501" });
    wrap();
    expect((await screen.findByTestId("shop-pickup-buyers-told")).textContent).toBe("If you change it, buyers with an accepted pickup order get a notice to check the new address.");
  });
  it("a first address (nobody to tell yet) shows no such line", async () => {
    pk.fetchMyPickupAddress.mockResolvedValue(null);
    wrap();
    await screen.findByText("Add your pickup address to start taking orders.");
    expect(screen.queryByTestId("shop-pickup-buyers-told")).toBeNull();
  });
});
