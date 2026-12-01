/**
 * Audit 12-1 #46 (rest): the signed-in Help tab's topic picker read English in Spanish ("What's this about?", the
 * topic names and their one-line descriptions, Subject, Screenshot, Send another). It now reads the same words the
 * public /support form does (fd.sup.*, topicWords) plus acct.help.* for the lines only this tab has.
 *
 * @mutate src/components/profile/SupportInline.tsx | <span className="font-sans font-semibold">{topicWords(c, "label")}</span> | <span className="font-sans font-semibold">{c.label}</span>
 * @mutate src/components/profile/SupportInline.tsx |             {wordInLang("fd.sup.about", "What’s this about?")} |             What&apos;s this about?
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { SUPPORT_TOPICS, topicWords } from "@/lib/supportTopics";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

const tab = () => blankComments(readFileSync(resolve(__dirname, "..", "..", "src/components/profile/SupportInline.tsx"), "utf8"));

describe("audit 12-1 #46: the Help tab's topic picker in Spanish", () => {
  afterEach(() => __resetLangForTests());

  it("the tab's own new words have Spanish twins", () => {
    const keys = Object.keys(enAccount).filter((k) => k.startsWith("acct.help.") && !["acct.help.quick", "acct.help.browse", "acct.help.tour"].includes(k));
    expect(keys.length).toBeGreaterThan(8);
    for (const k of keys) {
      const w = (esAccount as Record<string, string>)[k];
      expect((es as Record<string, string>)[k], k).toBe(w);
      expect(w, `${k} still English`).not.toBe((enAccount as Record<string, string>)[k]);
    }
  });

  it("every topic the tab lists has Spanish words", async () => {
    setLang("es");
    await ensureLangLoaded();
    for (const t of SUPPORT_TOPICS) {
      for (const f of ["label", "description", "messageLabel", "messagePlaceholder", "submitLabel"] as const) {
        expect(topicWords(t, f), `${t.key}.${f}`).not.toBe(t[f]);
      }
    }
  });

  it("the tab draws the picker and form through the dictionary, never the raw English topic fields", () => {
    const s = tab();
    for (const k of ["fd.sup.about", "pub.support.chooseTopic", "fd.sup.subject", "acct.help.change", "acct.help.upload", "fd.sup.sendAnother"]) {
      expect(s, k).toContain(`wordInLang("${k}"`);
    }
    expect(s).not.toMatch(/\{(c|selected)\.(label|description|messageLabel|messagePlaceholder|submitLabel)\}/);
    expect(s).not.toContain("What&apos;s this about?");
  });
});
