/**
 * Declutter reconcile 12-12, OWNER DECISION packet, copy-only half (dfix-g-1212). The copy now says the owner's facts:
 *  - ID check (owner 2026-11-20): only the poster at the offer, the Helpr at hire, and the delivery Helpr; never to
 *    post, and never for Declutter or Shops. FTU-0108, FTU-0748, FTU-1439, FTU-1642: the ID-done email, the admin
 *    approve notice + email and the admin toast no longer say the check unlocked posting or Declutter; the sign-up
 *    email's ID note no longer says listing or buying asks for one. FTU-0761, V-639: /safety names the three moments
 *    and says Declutter never needs an ID. FTU-0941: Help answers the ID question in Trust & safety and in Declutter.
 *  - Members are 18+ (FTU-0950, Help half): "Can I deliver Declutter items?" no longer implies younger members.
 *  - Declutter fee (owner: "service fee" is the one name): FTU-0801, FTU-1071: /fees, Help, How it works, the price-drop
 *    line and the shipping answer call it the service fee, as checkout does. V-635: /fees has a worked example.
 *    FTU-0690: the no-JS /fees body carries the Declutter fee line, from checkout's own numbers.
 *  - Sellers see why buyers' price is higher (DEC-318, FTU-0846, FTU-1231, FTU-1770, FTU-1223): the sell preview says
 *    "Their price at checkout. You still get $40.", Manage and the Listed sheet say what buyers pay. Manage says it ONCE
 *    (lead 12-12): under the Change price box (DEC-365); FTU-1223's summary copy repeated it and was removed.
 *
 * Red first: every assertion below fails on origin/main cb77b107a6.
 *
 * @mutate supabase/functions/_shared/email-templates/account-status.tsx | . You can send offers, head out on jobs you&apos;re hired for, and take | , so you&apos;re all set to post jobs, take jobs, and buy and sell on Declutter. You can take
 * @mutate supabase/functions/admin-user-actions/index.ts | message: 'Our team checked your ID. You can send offers, | message: 'Our team checked your ID. You\'re all set to post jobs and buy and sell on Declutter. You can send offers,
 * @mutate src/components/admin/AdminIDVReview.tsx | "Approved. They can send offers and be hired now." | "Approved. They can post and accept jobs now."
 * @mutate src/lib/i18n/enPublic.ts | a driver before their first delivery." | a driver before their first delivery. Declutter buyers and sellers too."
 * @mutate src/lib/i18n/enPublic.ts |  Buying and selling on Declutter never needs an ID.", | ",
 * @mutate src/lib/i18n/enPublic.ts | plus a service fee of {pct}% | plus a buyer's fee of {pct}%
 * @mutate src/pages/info/Fees.tsx | {t("fees.declutterExample", { price: "$20", total: `$${(buyNowTotalCents(2000) / 100).toFixed(2)}` })} | {null}
 * @mutate src/lib/seoBodies.mjs |  On Declutter, the seller keeps the whole item price and the buyer pays a service fee of | Declutter's fee is
 * @mutate src/components/declutter/BuyerPreviewCard.tsx | {cents != null && cents > 0 && ( | {false && (
 * @mutate src/components/declutter/DeclutterManageListing.tsx | {buyerSees && <p id="manage-price-buyers" | {false && <p id="manage-price-buyers"
 * @mutate src/components/declutter/ListedWhatNext.tsx | detail: free ? t("decl.lwn.today") : t("decl.lwn.todayBuyersPay", | detail: t("decl.lwn.today") ?? t("decl.lwn.todayBuyersPay",
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | return `Yes, if you aren't banned, | return `Yes, if you're 18 or older, not banned,
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | q: "Do I need an ID to buy or sell on Declutter?", | q: "Do I need anything to buy or sell on Declutter?",
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | "Every Helpr verifies a photo ID with Stripe once, when they're first hired and before they can head to your job, and a delivery Helpr before their first delivery. You verify yours once too, the first time you send a Helpr an offer. " | ""
 */
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { enDeclVd2 } from "@/lib/i18n/enDeclVd2";
import { esDeclVd2 } from "@/lib/i18n/esDeclVd2";
import { enDeclTop5 } from "@/lib/i18n/enDeclTop5";
import { esDeclTop5 } from "@/lib/i18n/esDeclTop5";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { setHelpIdOn } from "@/pages/info/helpCenter/helpIdViewer";
import { infoPageBody } from "@/lib/seoBodies.mjs";
import { DECLUTTER_BUYER_FEE_WORDS } from "@/lib/declutter/money";
import { BuyerPreviewCard } from "@/components/declutter/BuyerPreviewCard";

vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));

const ROOT = resolve(__dirname, "../..");
const code = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

describe("12-12 owner facts: ID check wording", () => {
  it("FTU-0108 FTU-0748 FTU-1439 FTU-1642: ID-done messages never say ID unlocked posting or Declutter", () => {
    const files = [
      "supabase/functions/_shared/email-templates/account-status.tsx",
      "supabase/functions/admin-user-actions/index.ts",
      "src/components/admin/AdminIDVReview.tsx",
    ];
    for (const f of files) {
      const src = code(f);
      expect(src, f).not.toMatch(/buy and sell on\s+Declutter/);
      expect(src, f).not.toMatch(/post (and accept )?jobs/);
    }
    expect(code(files[0])).toContain("You can send offers, head out on jobs you&apos;re hired for, and take");
    expect(code(files[1])).toContain("message: 'Our team checked your ID. You can send offers, head out on jobs you\\'re hired for, and take deliveries.',");
    // JOB-584: names both sides (posters send offers, Helprs are hired).
    expect(code(files[2])).toContain('"Approved. They can send offers and be hired now."');
    const words = code("supabase/functions/_shared/email-templates/authEmailWords.ts");
    expect(words).not.toContain("list an item or buy one");
    expect(words).toContain("Buying and selling on Declutter never needs one.");
  });

  it("FTU-0761 V-639: /safety names the three ID moments and says Declutter never needs an ID (EN and ES)", () => {
    expect(enPublic["safety.idChecked"]).toMatch(/someone hiring before their first offer, a Helpr when first hired, a driver before their first delivery\.$/);
    expect(enPublic["safety.declutter"]).toMatch(/Buying and selling on Declutter never needs an ID\.$/);
    expect(esPublic["safety.idChecked"]).toMatch(/repartidor, antes de su primera entrega\.$/);
    expect(esPublic["safety.declutter"]).toMatch(/nunca necesita identificación\.$/);
  });

  it("FTU-0941 FTU-0950: Help answers the ID question and no answer implies under-18 members", () => {
    setIdentityCheckOn(true); setHelpIdOn(true);
    for (const sections of [FAQ_SECTIONS, FAQ_SECTIONS_ES]) {
      const items = sections.flatMap((s) => s.items);
      expect(items.length).toBeGreaterThan(40);
      const deliver = items.find((i) => /deliver Declutter items|hacer entregas de Declutter/.test(i.q));
      expect(deliver?.a).toMatch(/^(Yes, if you aren't banned|Sí, si no tiene la cuenta suspendida)/);
      const noId = items.find((i) => /Do I need an ID to buy or sell on Declutter|Necesito identificación para comprar o vender en Declutter/.test(i.q));
      expect(noId?.a).toMatch(/^No\. /);
      const verified = items.find((i) => /How are Helprs verified|Cómo se verifica a los Helprs/.test(i.q));
      expect(verified?.a).toMatch(/^(Every Helpr verifies a photo ID with Stripe once|Cada Helpr verifica una identificación con foto)/);
    }
  });
});

describe("12-12 owner facts: the Declutter service fee", () => {
  it("FTU-0801 FTU-1071: one name, service fee, in member copy (EN and ES)", () => {
    const en = [enPublic["fees.declutter"], enDeclVd2["vd2.hiw.buyerFee"], enDeclTop5["dt5.so.theySee"],
      code("src/pages/info/helpCenter/helpCenterContent.ts"), code("src/pages/info/declutterShippingCopy.ts")];
    for (const s of en) expect(s).not.toMatch(/buyer['’]s fee/);
    expect(enPublic["fees.declutter"]).toContain("plus a service fee of {pct}%");
    const es = [esPublic["fees.declutter"], esDeclVd2["vd2.hiw.buyerFee"], esDeclTop5["dt5.so.theySee"], code("src/pages/info/helpCenter/helpCenterContentEs.ts")];
    for (const s of es) expect(s).not.toMatch(/cargo de comprador|tarifa del comprador/);
    expect(esPublic["fees.declutter"]).toContain("más un cargo por servicio del {pct}%");
  });

  it("V-635: /fees shows a worked example from checkout's math", async () => {
    const { MemoryRouter } = await import("react-router-dom");
    const { default: Fees } = await import("@/pages/info/Fees");
    const { container } = render(<MemoryRouter><Fees /></MemoryRouter>);
    expect(container.querySelector("[data-fees-declutter-example]")?.textContent).toBe(
      "For example, a $20 item costs the buyer $21.70, and the seller gets $20.",
    );
  });

  it("FTU-0690: the no-JS /fees body carries the Declutter service fee, in checkout's own words", () => {
    const html = infoPageBody("/fees") ?? "";
    expect(html).toContain(`the buyer pays a service fee of ${DECLUTTER_BUYER_FEE_WORDS}, once per checkout.`);
    expect(html).toContain("the seller keeps the whole item price");
  });
});

describe("12-12 owner facts: sellers see why buyers' price is higher", () => {
  it("DEC-318 FTU-0846 FTU-1231 FTU-1770: the sell preview explains the higher figure without naming a fee", () => {
    const { container } = render(<BuyerPreviewCard src={null} title="Lamp" cents={4000} />);
    const why = container.querySelector("[data-sell-preview-why]")?.textContent;
    expect(why).toBe("Their price at checkout. You still get $40.");
    expect(container.textContent).toContain("$42.70");
    const free = render(<BuyerPreviewCard src={null} title="Chair" cents={0} />);
    expect(free.container.querySelector("[data-sell-preview-why]")).toBeNull();
  });

  it("FTU-1223 FTU-1231: Manage and the Listed sheet say what buyers pay", () => {
    const manage = code("src/components/declutter/DeclutterManageListing.tsx");
    // ONE line in Manage (lead 12-12): the price box's DEC-365 line; the summary no longer repeats it.
    expect(manage).toContain('{buyerSees && <p id="manage-price-buyers" className="text-ds-13 text-muted-foreground" data-buyer-sees="">{t("lp.m.buyersPay", { price: buyerSees })}</p>}');
    expect(manage.match(/buyersPay/g)?.length).toBe(1);
    const lwn = code("src/components/declutter/ListedWhatNext.tsx");
    expect(lwn).toContain('detail: free ? t("decl.lwn.today") : t("decl.lwn.todayBuyersPay", { amount: oneItemTotalDollars(it.current_price_cents) }),');
  });
});
