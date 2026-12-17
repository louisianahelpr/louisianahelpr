/**
 * shopsErrorMessage, the one place a Shops screen turns an error into words
 * (lh-silent-failure re-review of 603408318e).
 *
 *  1. A ListingPhotoError (cleanListingPhoto, used by shop photos in slice 1's
 *     api.ts and item photos in items.ts) shows its own plain words, as
 *     declutterErrorMessage does; it used to fall through to "Something went
 *     wrong".
 *  2. The contact-leak refusal shows the server's sentence, read from the
 *     NEWEST definitions of both triggers, which no longer point at a Message
 *     button shops do not have (the Shops Message button item in docs/OPEN.md).
 *  3. item_changed (lh-authz-rls re-review N1) has its words.
 *
 * @mutate src/lib/shops/errors.ts |   if (err instanceof ListingPhotoError && err.message) return err.message;\n | \n
 * @mutate src/lib/shops/errors.ts |   if (/does not allow contact details in Shops\.$/.test(message)) return message; |   if (/members reach you with the Message button/.test(message)) return message;
 * @mutate supabase/migrations/20261019072541_shops_faqs.sql | off your items; Louisiana Helpr does not allow contact details in Shops.'; | off your items; members reach you with the Message button.';
 * @mutate supabase/migrations/20261203192627_shops_social_pages.sql | v_where \|\| '. Keep phone numbers, emails, websites and social accounts out of your shop''s text. Add your social pages under Social pages instead.'; | v_where \|\| '. Keep phone numbers, emails, websites and social accounts off your shop; members reach you with the Message button.';
 *
 *  4. Social pages (20261203192627, owner 12-03, no website box: Q3 no): the shop text refusal and both FAQ
 *     refusals point at the Social pages box, and still show as the server wrote them.
 * @mutate supabase/migrations/20261203192627_shops_social_pages.sql | ' in a question or answer. Keep phone numbers, emails, websites and social accounts off your questions and answers. Add your social pages under Social pages instead.'; | ' in a question or answer. Keep phone numbers, emails, websites and social accounts off your shop; Louisiana Helpr does not allow contact details in Shops.';
 * @mutate supabase/migrations/20261206180247_shops_items_q2_01.sql | ' across your questions and answers. Keep phone numbers, emails, websites and social accounts off your questions and answers. Add your social pages under Social pages instead.'; | ' across your questions and answers. Add your website and social pages under Social pages instead.';
 * @mutate src/lib/shops/errors.ts |   if (e.code === "23514" && / Add your social pages under Social pages instead\.$/.test(message)) return socialPagesRefusal(message); |
 *
 *  5. In Spanish the Social pages tail of each refusal reads in Spanish (shb.err.shopTextSocialPages /
 *     faqSocialPages); the server's reason before it stays as written.
 * @mutate src/lib/shops/errors.ts |     return copy && copy !== key ? `${message.slice(0, -tail.length)} ${copy}` : message; |     return message;
 */
import { describe, expect, it } from "vitest";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { join } from "node:path";
import { ListingPhotoError } from "@/lib/declutter/errors";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { SHOPS_ERROR_COPY, shopsErrorMessage } from "./errors";

const GENERIC = "Couldn't do that just now. Check your connection and try again.";
const DEFS = effectiveDefs(join(process.cwd(), "supabase/migrations"));

/** The sentence a contact-leak trigger raises, built from its newest body. */
function leakSentence(fn: string, reason: string, where: string): string {
  const body = blankSqlComments(DEFS.get(fn)?.stmt ?? "");
  const m = /MESSAGE = v_reason \|\| ' in the ' \|\| v_where \|\| '((?:[^']|'')*)';/.exec(body);
  expect(m, `${fn} raises a MESSAGE`).not.toBeNull();
  return `${reason} in the ${where}${m![1].replace(/''/g, "'")}`;
}

describe("shopsErrorMessage", () => {
  it("shows a ListingPhotoError's own words", () => {
    expect(shopsErrorMessage(new ListingPhotoError("That photo could not be cleaned. Try another one."))).toBe(
      "That photo could not be cleaned. Try another one.",
    );
    expect(shopsErrorMessage(new ListingPhotoError(""))).toBe(GENERIC);
  });

  it("shows both contact-leak refusals as the server wrote them, with no Message button", () => {
    for (const [fn, where] of [["reject_contact_leak_in_shop_item", "description"], ["reject_contact_leak_in_shop", "about"]] as const) {
      const sentence = leakSentence(fn, "Phone number detected", where);
      expect(sentence).not.toMatch(/Message button/);
      expect(shopsErrorMessage({ code: "23514", message: sentence })).toBe(sentence);
    }
    expect(shopsErrorMessage({ code: "23514", message: "new row violates check constraint" })).toBe(
      "Check the details: each field must be filled in.",
    );
  });

  it("the shop text and FAQ refusals point at Social pages (no website, Q3 no) and show as written", () => {
    const shop = leakSentence("reject_contact_leak_in_shop", "Social media handle detected", "about");
    expect(shop).toBe(
      "Social media handle detected in the about. Keep phone numbers, emails, websites and social accounts out of your shop's text. Add your social pages under Social pages instead.",
    );
    expect(shopsErrorMessage({ code: "23514", message: shop })).toBe(shop);
    const faqWords = "Keep phone numbers, emails, websites and social accounts off your questions and answers. Add your social pages under Social pages instead.";
    for (const [fn, lead] of [["shop_faq_clean_and_check", " in a question or answer. "], ["shop_faqs_check_joined", " across your questions and answers. "]] as const) {
      const body = blankSqlComments(DEFS.get(fn)?.stmt ?? "");
      const m = /MESSAGE = v_reason \|\| '((?:[^']|'')*)';/.exec(body);
      expect(m, `${fn} raises a MESSAGE`).not.toBeNull();
      const tail = m![1].replace(/''/g, "'");
      expect(tail, fn).toBe(lead + faqWords);
      const sentence = `Phone number detected${tail}`;
      expect(shopsErrorMessage({ code: "23514", message: sentence }), fn).toBe(sentence);
    }
    // The item refusal keeps its wording (spec: item and chat wording stay as they are).
    expect(leakSentence("reject_contact_leak_in_shop_item", "Website link detected", "description")).toMatch(
      /off your items; Louisiana Helpr does not allow contact details in Shops\.$/,
    );
  });

  it("the Social pages refusal tails read in the member's language, English and Spanish", async () => {
    const shop = leakSentence("reject_contact_leak_in_shop", "Social media handle detected", "about");
    const faqBody = blankSqlComments(DEFS.get("shop_faq_clean_and_check")?.stmt ?? "");
    const faqTail = /MESSAGE = v_reason \|\| '((?:[^']|'')*)';/.exec(faqBody)![1].replace(/''/g, "'");
    const faq = `Phone number detected${faqTail}`;
    // The English keys are exactly the tails the newest SQL raises, so English reads unchanged.
    expect(shop.endsWith(` ${enShopsBrowse["shb.err.shopTextSocialPages"]}`)).toBe(true);
    expect(faq.endsWith(` ${enShopsBrowse["shb.err.faqSocialPages"]}`)).toBe(true);
    expect(shopsErrorMessage({ code: "23514", message: shop })).toBe(shop);
    expect(shopsErrorMessage({ code: "23514", message: faq })).toBe(faq);
    try {
      setLang("es");
      await ensureLangLoaded();
      expect(shopsErrorMessage({ code: "23514", message: shop })).toBe(
        `Social media handle detected in the about. ${esShopsBrowse["shb.err.shopTextSocialPages"]}`,
      );
      expect(shopsErrorMessage({ code: "23514", message: faq })).toBe(
        `Phone number detected in a question or answer. ${esShopsBrowse["shb.err.faqSocialPages"]}`,
      );
      expect(esShopsBrowse["shb.err.shopTextSocialPages"]).toMatch(/^Deja los teléfonos.*Redes sociales\.$/);
      expect(esShopsBrowse["shb.err.faqSocialPages"]).toMatch(/preguntas y respuestas\. Agrega tus redes en Redes sociales\.$/);
    } finally {
      __resetLangForTests();
    }
  });

  it("names item_changed", () => {
    expect(shopsErrorMessage(new Error("item_changed"))).toBe(SHOPS_ERROR_COPY.item_changed);
    expect(SHOPS_ERROR_COPY.item_changed).toMatch(/changed this item/);
  });

  it("SHO-351: the too-soon and custom-orders refusals fit custom orders (no 'items', no 'three choices')", () => {
    expect(shopsErrorMessage(new Error("ready_date_too_soon"))).toBe("That date is too soon. Pick a later day.");
    expect(SHOPS_ERROR_COPY.invalid_custom_orders).toBe("Pick one of the choices for custom orders.");
  });
});
