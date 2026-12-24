/**
 * FTU-1598: a paused shop's page told everyone to "find another local shop", while a guest or a member Shops is closed
 * to only gets Browse Declutter and Go home. The paused body no longer depends on Shops (the "Find another local shop"
 * line stays only beside the members' Browse shops button, shb.un.body).
 *
 * @mutate src/lib/i18n/enShopsBrowse.ts | "shb.pub.pausedBody": "The shop isn't taking orders right now. Check back later." | "shb.pub.pausedBody": "The shop isn't taking orders right now. Check back later, or find another local shop."
 */
import { describe, expect, it } from "vitest";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";

describe("FTU-1598: the paused shop body", () => {
  it("English and Spanish say only check back later", () => {
    expect(enShopsBrowse["shb.pub.pausedBody"]).toBe("The shop isn't taking orders right now. Check back later.");
    expect(esShopsBrowse["shb.pub.pausedBody"]).toBe("La tienda no está aceptando pedidos ahora. Vuelva más tarde.");
    expect(enShopsBrowse["shb.un.bodyGuest"]).not.toMatch(/another local shop/);
  });
});
