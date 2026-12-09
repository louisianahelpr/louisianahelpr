/**
 * Audit 12-1 Medium #66 (part): screens a notification lands on said English in Spanish: the deep-link misses
 * ("That job is no longer in Posted.", "We couldn't find that order…", "This conversation isn't available.") and the
 * Declutter strikes line ("You have 1 of 3 strikes."). Each reads the dictionary now.
 * Not in this change: the Gift card tab, the Reviews tab title, the rebook note (Post a job), SponsorPage's loader.
 *
 * @mutate src/components/job-card/useManageDeepLink.ts |     : wordInLang("dl.notOnPosted", "That job is no longer in Posted."); |     : "That job is no longer in Posted.";
 * @mutate src/pages/messages/messagesData/loadConversations.ts |   if (!res.data) return { problem: wordInLang("dl.threadGone", "This conversation isn't available.") }; |   if (!res.data) return { problem: "This conversation isn't available." };
 * @mutate src/components/declutter/DeclutterTabHeads.tsx |   const title = n > 3 ? t("dsl.strike.many", { n }) : t("dsl.sw.strikesNow", { n }); |   const title = n > 3 ? t("dsl.strike.many", { n }) : `You have ${n} of 3 strikes.`;
 * @mutate src/components/declutter/useLinkedOrder.ts |     toast(wordInLang("dl.orderMissing", LINKED_ORDER_MISSING)); |     toast(LINKED_ORDER_MISSING);
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { notOnPostedCopy } from "@/components/job-card/useManageDeepLink";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

const src = (f: string) => blankComments(readFileSync(resolve(__dirname, "..", "..", f), "utf8"));

describe("audit 12-1 #66 (part): notification landings in Spanish", () => {
  afterEach(() => __resetLangForTests());

  it("every new word has a Spanish twin", () => {
    const keys = Object.keys(enAccount).filter((k) => /^dl\.(notPaid|notOnPosted|orderMissing|noTeamMsg|threadFailed|threadGone|linkGone)$/.test(k));
    expect(keys.length).toBeGreaterThan(5);
    for (const k of keys) {
      expect((es as Record<string, string>)[k], k).toBe((esAccount as Record<string, string>)[k]);
      expect((esAccount as Record<string, string>)[k], k).not.toBe((enAccount as Record<string, string>)[k]);
    }
  });

  it("the Posted miss: English unchanged, Spanish in Spanish", async () => {
    expect(notOnPostedCopy(undefined)).toBe("That job is no longer in Posted.");
    setLang("es");
    await ensureLangLoaded();
    expect(notOnPostedCopy(undefined)).toBe("Ese trabajo ya no está en Publicados.");
  });

  it("the thread and order misses and the strikes line go through the dictionary", () => {
    const load = src("src/pages/messages/messagesData/loadConversations.ts");
    expect(load).toContain('wordInLang("dl.threadGone", "This conversation isn\'t available.")');
    expect(load.match(/wordInLang\("dl\.threadFailed"/g)?.length).toBe(2);
    expect(load).not.toMatch(/problem: "/);
    expect(src("src/components/declutter/useLinkedOrder.ts")).toContain('toast(wordInLang("dl.orderMissing", LINKED_ORDER_MISSING));');
    // Q4-34 (DEC-506): past 3 strikes the title is dsl.strike.many, up to 3 dsl.sw.strikesNow.
    expect(src("src/components/declutter/DeclutterTabHeads.tsx")).toContain('t("dsl.sw.strikesNow", { n })');
  });
});
