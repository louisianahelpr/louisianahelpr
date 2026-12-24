/**
 * FTU-1600: the public shop page said "Sign in" and "Sign in to report it" while the landing, Login page and every
 * gated notice say "Log in". Same word everywhere (Spanish already said "Inicie sesión").
 * @mutate src/lib/i18n/enShopsBrowse.ts | "shb.pub.signIn": "Log in" | "shb.pub.signIn": "Sign in"
 */
import { describe, expect, it } from "vitest";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";

describe("FTU-1600: the shop page says Log in", () => {
  it("uses Log in, never Sign in", () => {
    expect(enShopsBrowse["shb.pub.signIn"]).toBe("Log in");
    expect(enShopsBrowse["shb.sp.reportSignIn"]).toBe("Log in to report it");
  });
});
