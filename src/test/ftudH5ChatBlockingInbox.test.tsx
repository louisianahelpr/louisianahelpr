/**
 * FTUD-H5 (first-time-user audit 12-11, ~/.lh-shots/ftu-declutter-1211/findings.md): Declutter chat safety, the
 * question refusals, the inbox and the to-dos.
 *
 * FTUD-40: after opening a to-do (&order=...), tapping the other tab bounced back, because the order link stayed in the
 * address. A tab switch now drops order, offer, talk and order_talk (with view and status, as before).
 * @mutate src/components/declutter/declutterTabRow.tsx | "view", "status", "order", "offer", "talk", "order_talk" | "view", "status"
 * @mutate src/components/declutter/DeclutterHomeView.tsx |   const goTab = (v: string) => setParams((p) => tabSwitchParams(p, v), { replace: true }); |   const goTab = (v: string) => setParams((p) => { const n = new URLSearchParams(p); n.set("tab", v); return n; }, { replace: true });
 *
 * FTUD-41/42: the contact filter's refusal on a question or answer is plain words picked by its reason, in EN and ES.
 * @mutate src/lib/declutter/errors.ts |   if (e.code === "23514") { const leak = questionLeakWords(message); if (leak) return leak; } |
 * @mutate src/lib/declutter/errors.ts |   const pay = m[1].startsWith("Off-platform"); |   const pay = false;
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { tabSwitchParams } from "@/components/declutter/declutterTabRow";
import { declutterErrorMessage, questionLeakWords } from "@/lib/declutter/errors";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { enQuestions } from "@/lib/i18n/enQuestions";
import { esQuestions } from "@/lib/i18n/esQuestions";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const leak = (reason: string, where: string) =>
  Object.assign(new Error(`${reason} in the ${where}. Keep contact details and payment off the listing; questions, payment and pickup happen in the app.`), { code: "23514" });

afterEach(() => __resetLangForTests());

describe("FTUD-40: a tab switch drops the open-this-one-thing links", () => {
  it("order, offer, talk and order_talk come off; other params stay", () => {
    const p = new URLSearchParams("tab=selling&order=o1&offer=f1&talk=t1&order_talk=o1&view=x&status=y&q=lamp");
    const next = tabSwitchParams(p, "buying");
    for (const k of ["order", "offer", "talk", "order_talk", "view", "status"]) expect(next.has(k), k).toBe(false);
    expect(next.get("tab")).toBe("buying");
    expect(next.get("q")).toBe("lamp");
    expect(tabSwitchParams(p, "browse").has("tab")).toBe(false);
  });

  it("the tab row's goTab goes through it", () => {
    const src = read("src/components/declutter/DeclutterHomeView.tsx");
    expect(src).toContain("const goTab = (v: string) => setParams((p) => tabSwitchParams(p, v), { replace: true });");
    expect((src.match(/onChange=\{goTab\}/g) ?? []).length).toBeGreaterThan(1);
  });
});

describe("FTUD-41/42: a question's contact-filter refusal is human words, by reason", () => {
  it("English: contact details and payment each get their own line, for the asker and the seller", () => {
    expect(declutterErrorMessage(leak("Phone number detected", "question"))).toBe(enQuestions["dq.leak.contactAsk"]);
    expect(declutterErrorMessage(leak("Email address detected", "question"))).toBe(enQuestions["dq.leak.contactAsk"]);
    expect(declutterErrorMessage(leak("Off-platform payment intent detected", "question"))).toBe(enQuestions["dq.leak.payAsk"]);
    expect(declutterErrorMessage(leak("Off-platform payment service mentioned", "question"))).toBe(enQuestions["dq.leak.payAsk"]);
    expect(declutterErrorMessage(leak("Phone number detected", "answer"))).toBe(enQuestions["dq.leak.contactAnswer"]);
    expect(declutterErrorMessage(leak("Off-platform payment service mentioned", "answer"))).toBe(enQuestions["dq.leak.payAnswer"]);
    expect(enQuestions["dq.leak.payAsk"]).toBe("You pay in the app with a card when you buy. The seller can't take cash or Venmo here.");
    for (const k of ["dq.leak.contactAsk", "dq.leak.payAsk", "dq.leak.contactAnswer", "dq.leak.payAnswer"] as const) {
      expect(enQuestions[k]).not.toMatch(/detected|listing|—/);
    }
  });

  it("the listing's own refusal is untouched (only questions and answers change)", () => {
    expect(questionLeakWords("Phone number detected in the title. Keep contact details and payment off the listing; x")).toBeNull();
    expect(declutterErrorMessage(leak("Phone number detected", "description"))).toMatch(/^Phone number detected in the description/);
  });

  it("Spanish: the same lines in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(declutterErrorMessage(leak("Phone number detected", "question"))).toBe(esQuestions["dq.leak.contactAsk"]);
    expect(declutterErrorMessage(leak("Off-platform payment intent detected", "question"))).toBe(esQuestions["dq.leak.payAsk"]);
    expect(esQuestions["dq.payByCard"]).toBeTruthy();
    expect(esQuestions["dq.payByCard"]).not.toBe(enQuestions["dq.payByCard"]);
  });
});
