/**
 * Fix queue 1203, Q5-21 (Declutter: problems, refunds and returns). One test per finding, named by its id.
 * DEC-259, DEC-263 need a server change (new migration) and DEC-267 spans files outside this packet: not built here.
 *
 * @mutate src/components/declutter/DeclutterProblemForm.tsx | {t(send.isPending ? "dpf.sending" : "dpf.send")} | {t("dpf.send")}
 * @mutate src/components/declutter/DeclutterProblemSides.tsx | {t(send.isPending ? "dpr.sending" : "dpr.send")} | {t("dpr.send")}
 * @mutate src/components/declutter/DeclutterProblemForm.tsx | placeholder={t(side === "seller" ? "dpf.placeholder.seller" : "dpf.placeholder")} | placeholder={t("dpf.placeholder")}
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";
import { en as MESSAGES } from "@/lib/i18n/en";
import "@/lib/i18n/enDeclBuy";
import "@/lib/i18n/enDeclSell";

const read = (p: string) => blankComments(readFileSync(resolve(process.cwd(), p), "utf8"));
const form = read("src/components/declutter/DeclutterProblemForm.tsx");
const sides = read("src/components/declutter/DeclutterProblemSides.tsx");
const es = (f: string) => readFileSync(resolve(process.cwd(), `src/lib/i18n/${f}.ts`), "utf8");
const dict = MESSAGES as Record<string, string>;

describe("Q5-21", () => {
  it("DEC-268: Send reads Sending… while the photos upload, in both languages", () => {
    expect(form).toContain('t(send.isPending ? "dpf.sending" : "dpf.send")');
    expect(sides).toContain('t(send.isPending ? "dpr.sending" : "dpr.send")');
    expect(dict["dpf.sending"]).toBe("Sending…");
    expect(dict["dpr.sending"]).toBe("Sending…");
    expect(es("esDeclPanels")).toContain('"dpf.sending": "Enviando…"');
    expect(es("esDeclSell")).toContain('"dpr.sending": "Enviando…"');
  });

  it("DEC-271: new placeholders for each side and the clearer swap choice", () => {
    expect(form).toContain('side === "seller" ? "dpf.placeholder.seller" : "dpf.placeholder"');
    expect(dict["dpf.placeholder"]).toBe("What happened? Photos help.");
    expect(dict["dpf.placeholder.seller"]).toBe("What happened? When were you there?");
    expect(dict["dpf.w.swap_fix"]).toBe("Fix it or swap it");
    expect(es("esDeclPanels")).toContain('"dpf.w.swap_fix": "Arreglarlo o cambiarlo"');
    expect(es("esDeclPanels")).toContain('"dpf.placeholder.seller"');
  });

  it("DEC-260: the three current sweep reasons map to translated lines", () => {
    for (const w of ["the seller agreed to a full refund but did not confirm getting the item back in time", "dropped the item off with a photo but the seller did not confirm getting it back", "back and the buyer did not answer in 24 hours$/"]) {
      expect(sides).toContain(w);
    }
    for (const k of ["dpr.why.noReturnTime", "dpr.why.droppedNoConfirm", "dpr.why.offerUnanswered"]) {
      expect(dict[k]).toBeTruthy();
      expect(es("esDeclSell")).toContain(`"${k}"`);
      expect(sides).toContain(`"${k}"`);
    }
  });
});
