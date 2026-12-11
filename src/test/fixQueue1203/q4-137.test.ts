/**
 * Fix queue 12-03, packet Q4-137: FTU-1162 (the refund ask on the buyer's order card was English-only beside a
 * translated card head). Every string the refund panel shows comes from a drf./drr. key with a Spanish twin, and its
 * dates go through orderWhen (Central time, member's language).
 *
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | const at = orderWhen; | const at = (s: string) => new Date(s).toLocaleString();
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | {t("drf.ask")}</Button> | {"Ask for a refund"}</Button>
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | {t("drf.sendSeller")} | {"Send to the seller"}
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync("src/components/declutter/DeclutterRefundRequest.tsx", "utf8");
const i18n = (f: string) => readFileSync(`src/lib/i18n/${f}.ts`, "utf8");
const en = i18n("enDeclRefund") + i18n("enDeclPanels");
const es = i18n("esDeclRefund") + i18n("esDeclPanels");
const keys = [...new Set([...src.matchAll(/\bt\(\s*"((?:drf|drr)\.[A-Za-z.]+)"/g)].map((m) => m[1]))];

describe("FTU-1162 refund panel is Spanish end to end", () => {
  it("FTU-1162 every drf./drr. key the panel uses has an English line and a Spanish twin", () => {
    expect(keys.length).toBeGreaterThan(30);
    for (const k of keys) {
      expect(en, `en ${k}`).toContain(`"${k}":`);
      expect(es, `es ${k}`).toContain(`"${k}":`);
    }
  });
  it("FTU-1162 the refund buttons are keys, not typed English", () => {
    for (const w of ["Ask for a refund", "Send to the seller", "Take $", "Not now", "Take it back"]) expect(src).not.toContain(`>${w}`);
    expect(src).not.toMatch(/>\s*(Ask for a refund|Send to the seller)\s*</);
    expect(src).toContain('t("drf.ask")');
    expect(src).toContain('t("drf.sendSeller")');
  });
  it("FTU-1162 dates use orderWhen (Central, member's language), not the device locale", () => {
    expect(src).toContain("const at = orderWhen;");
    expect(src).not.toMatch(/toLocale(Date|Time)?String/);
  });
});
