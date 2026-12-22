/**
 * Audit 12-1 #46 (rest): the signed-in Help tab's topic picker read English in Spanish ("What's this about?", the
 * topic names and their one-line descriptions, Subject, Screenshot, Send another). It now reads the same words the
 * public /support form does (fd.sup.*, topicWords) plus acct.help.* for the lines only this tab has.
 *
 * @mutate src/pages/info/support/SupportFormParts.tsx | <span className="font-sans font-semibold">{topicWords(topic, "label")}</span> | <span className="font-sans font-semibold">{topic.label}</span>
 * @mutate src/pages/info/support/SupportFormParts.tsx | {wordInLang("fd.sup.about", "What’s this about?")} * | What&apos;s this about? *
 * @mutate src/components/support/SupportScreenshot.tsx | toast.error(wordInLang("acct.help.shotTooBig", "Screenshot must be under 5 MB.")); | toast.error("Screenshot must be under 5 MB.");
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { SUPPORT_REPLY_PROMISE, SUPPORT_TOPICS, topicWords } from "@/lib/supportTopics";
import { wordInLang } from "@/lib/i18n/inLang";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

// FTU-0926 (12-21): the tab draws the shared support form, so these are the files its words live in.
const TAB_FILES = [
  "src/components/profile/SupportInline.tsx",
  "src/components/support/SupportForm.tsx",
  "src/components/support/supportDraft.ts",
  "src/components/support/SupportScreenshot.tsx",
  "src/pages/info/support/SupportFormParts.tsx",
];
const tab = () => TAB_FILES.map((f) => blankComments(readFileSync(resolve(__dirname, "..", "..", f), "utf8"))).join("\n");
const reads = (s: string, key: string) => ["wordInLang", "wl"].some((fn) => s.includes(`${fn}("${key}"`));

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
    for (const k of ["fd.sup.about", "pub.support.chooseTopic", "fd.sup.subjectOptional", "acct.help.change", "acct.help.upload", "fd.sup.sendAnother"]) {
      expect(reads(s, k), k).toBe(true);
    }
    expect(s).not.toMatch(/\{(c|topic|selected|selectedTopic)\.(label|description|messageLabel|messagePlaceholder|submitLabel)\}/);
    expect(s).not.toContain("What&apos;s this about?");
  });

  it("review 12-1: the reply promise, the validation line, the toasts and the tab title read Spanish too", async () => {
    const s = tab();
    // SUPPORT_REPLY_PROMISE is only ever the English fallback of a dictionary word, never rendered raw.
    expect(s).not.toMatch(/(?<!\$)\{SUPPORT_REPLY_PROMISE\}/);
    expect((enAccount as Record<string, string>)["acct.help.replyPromise"]).toBe(SUPPORT_REPLY_PROMISE);
    for (const k of ["fd.sup.err.message", "acct.help.shotType", "acct.help.shotTooBig", "acct.help.shotFailed", "fd.sup.err.send", "acct.help.reportTitle", "fd.sup.title"]) {
      expect(reads(s, k), k).toBe(true);
    }
    // No toast.error / validation line with a bare English string literal left on this tab.
    expect(s).not.toMatch(/toast\.error\("/);
    expect(s).not.toMatch(/\? "Tell us/);
    setLang("es");
    await ensureLangLoaded();
    expect(wordInLang("acct.help.replyPromise", SUPPORT_REPLY_PROMISE)).toBe("Por lo general respondemos en unas pocas horas.");
    expect(wordInLang("acct.help.shotType", "x", { name: "a.gif" })).toBe('"a.gif" no es un tipo de archivo compatible. Use una imagen JPG, PNG, WebP o HEIC.');
  });
});
