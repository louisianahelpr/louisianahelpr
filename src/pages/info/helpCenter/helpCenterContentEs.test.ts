// Audit 11-30 High #1: the Spanish Help center is the English one, item for item.
// @mutate src/pages/info/helpCenter/helpCenterContentEs.ts | q: "¿Cómo se decide el precio?", | q: "¿Cómo se decide el precio?", a: "x" }, { q: "extra",
import { describe, expect, it } from "vitest";
import { COMMON_PROBLEMS, FAQ_SECTIONS, TOPICS, fillSetupFeeAmount, withSetupFeeAmount } from "./helpCenterContent";
import {
  COMMON_PROBLEMS_ES,
  FAQ_SECTIONS_ES,
  SETUP_FEE_PHRASE_ES,
  TOPICS_ES,
  fillSetupFeeAmountEs,
  withDeclutterShippingEs,
  withSetupFeeAmountEs,
} from "./helpCenterContentEs";
import { withDeclutterShipping } from "../declutterShippingCopy";

const FEE = "$2";
const digitRuns = (text: string): string[] => text.match(/\d+/g) ?? [];
const missingNumbers = (en: string, es: string): string[] => {
  const esRuns = new Set(digitRuns(es));
  return digitRuns(en).filter((run) => !esRuns.has(run));
};

describe("Help center Spanish twin (helpCenterContentEs.ts)", () => {
  it("has every FAQ section and item, in the same order, with the English anchor topic", () => {
    const total = FAQ_SECTIONS_ES.reduce((n, s) => n + s.items.length, 0);
    expect(total).toBeGreaterThan(20);
    expect(FAQ_SECTIONS_ES.map((s) => s.topic)).toEqual(FAQ_SECTIONS.map((s) => s.topic));
    expect(FAQ_SECTIONS_ES.map((s) => s.items.length)).toEqual(FAQ_SECTIONS.map((s) => s.items.length));
    for (const s of FAQ_SECTIONS_ES) expect(s.topicEs.trim()).not.toBe("");
  });

  it("has every topic blurb and common problem, same order and ids", () => {
    expect(TOPICS_ES.length).toBe(TOPICS.length);
    expect(TOPICS_ES.length).toBeGreaterThan(5);
    expect(COMMON_PROBLEMS_ES.map((p) => p.id)).toEqual(COMMON_PROBLEMS.map((p) => p.id));
    expect(COMMON_PROBLEMS_ES.length).toBeGreaterThan(3);
    // TOPICS_ES labels are the Spanish section headings, in section order.
    expect(TOPICS_ES.map((t) => t.label)).toEqual(FAQ_SECTIONS_ES.map((s) => s.topicEs));
  });

  it("no Spanish text is empty or left in English", () => {
    const en = withSetupFeeAmount(FAQ_SECTIONS, FEE);
    const es = withSetupFeeAmountEs(FAQ_SECTIONS_ES, FEE);
    es.forEach((section, s) => section.items.forEach((item, i) => {
      expect(item.q.trim()).not.toBe("");
      expect(item.a.trim()).not.toBe("");
      expect(item.q).not.toBe(en[s].items[i].q);
      expect(item.a).not.toBe(en[s].items[i].a);
    }));
    TOPICS_ES.forEach((t, i) => {
      expect(t.desc.trim()).not.toBe("");
      expect(t.desc).not.toBe(TOPICS[i].desc);
    });
    COMMON_PROBLEMS_ES.forEach((p, i) => {
      expect(p.title).not.toBe(COMMON_PROBLEMS[i].title);
      expect(p.steps.length).toBe(3);
      p.steps.forEach((step, k) => {
        expect(step.trim()).not.toBe("");
        expect(step).not.toBe(COMMON_PROBLEMS[i].steps[k]);
      });
    });
  });

  it("every number in an English answer is in its Spanish twin (fees filled, shipping on and off)", () => {
    for (const shipping of [false, true]) {
      const en = withSetupFeeAmount(shipping ? withDeclutterShipping(FAQ_SECTIONS) : FAQ_SECTIONS, FEE);
      const es = withSetupFeeAmountEs(shipping ? withDeclutterShippingEs(FAQ_SECTIONS_ES) : FAQ_SECTIONS_ES, FEE);
      expect(es.map((s) => s.items.length)).toEqual(en.map((s) => s.items.length));
      const misses = es.flatMap((section, s) => section.items.flatMap((item, i) => {
        const miss = missingNumbers(en[s].items[i].a, item.a);
        return miss.length ? [`${section.topic} #${i}: ${miss.join(",")}`] : [];
      }));
      expect(misses).toEqual([]);
    }
    COMMON_PROBLEMS_ES.forEach((p, i) => p.steps.forEach((step, k) => {
      expect(missingNumbers(fillSetupFeeAmount(COMMON_PROBLEMS[i].steps[k], FEE), fillSetupFeeAmountEs(step, FEE))).toEqual([]);
    }));
  });

  it("names no setup fee (retired, owner 2026-12-15, audit V-006) and swaps in the shipping sentence", () => {
    const filled = withSetupFeeAmountEs(FAQ_SECTIONS_ES, FEE);
    expect(filled.flatMap((s) => s.items).filter((item) => /cargo único de configuración|configurar la cuenta/.test(item.a))).toEqual([]);
    expect(filled.flatMap((s) => s.items).some((item) => item.a.includes(SETUP_FEE_PHRASE_ES))).toBe(false);
    const decl = withDeclutterShippingEs(FAQ_SECTIONS_ES).find((s) => s.topic === "Declutter")!;
    expect(decl.items.some((item) => item.a.includes("No se ofrece envío."))).toBe(false);
    expect(decl.items.some((item) => item.a.includes("Los artículos pequeños también se pueden enviar"))).toBe(true);
  });
});
