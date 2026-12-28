/**
 * Fix queue 12-03 Q3-43, FTU-0826 (Declutter): the porch and delivery status lines, the porch photo captions, the money
 * notes, the seller's payout rule, the handover sheets' Retake and porch photo, the order chat's photo parts and
 * contact-details line, and the Updating pill read the member's language (they were inline English inside otherwise
 * translated cards). spanishScreensUseDictionary.test.ts now lists the four component files, so a new written-in
 * English line there fails too.
 *
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx | you(wl("dho.nx.pickPorchTime", "Pick a time to collect it from the porch"), by) | you("Pick a time to collect it from the porch", by)
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx | text: wl("dho.nx.tapGotIt", "Tap I got it once you have it") } | text: "Tap I got it once you have it" }
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx | {refunded ? REFUNDED_IN_FULL.seller : t("dsl.nx.handedOver")} | {refunded ? REFUNDED_IN_FULL.seller : "Handed over."}
 * @mutate src/lib/declutter/sellerPayoutRule.ts | return wordInLang(`dpo.rule.${kind}`, englishPayoutRule(kind)); | return englishPayoutRule(kind);
 * @mutate src/components/declutter/OrderTalkPhotoParts.tsx | aria-label={wl("cp.ot.addPhoto", "Add a photo")} | aria-label="Add a photo"
 * @mutate src/components/declutter/DeclutterOrderTalk.tsx | (&ldquo;{leak.match}&rdquo;). {tr("cp.ot.leak")}</p>} | (&ldquo;{leak.match}&rdquo;). Keep contact details and payment out of the chat.</p>}
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { blankComments } from "@/test/helpers/blankNonCode";
import { standing, deliveryStanding, DeliveryDoneStatus, SellerDeliveryMoney } from "@/components/declutter/DeclutterPorchHandover";
import { OrderTalkPhotoPicker } from "@/components/declutter/OrderTalkPhotoParts";
import { sellerPayoutRule, englishPayoutRule, type SellerPayoutKind } from "@/lib/declutter/sellerPayoutRule";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enChatParts } from "@/lib/i18n/enChatParts";
import { esChatParts } from "@/lib/i18n/esChatParts";

const ROOT = resolve(__dirname, "..", "..", "..");
const KINDS: SellerPayoutKind[] = ["pickup_home", "meetup", "porch", "seller_delivery", "delivery"];

afterEach(() => { cleanup(); __resetLangForTests(); });

async function spanish() {
  setLang("es");
  await ensureLangLoaded();
}

describe("FTU-0826: porch and delivery lines, money notes and the payout rule in the member's language", () => {
  it("FTU-0826: the buyer's porch, door and delivery status lines read Spanish (and stay English in English)", async () => {
    expect(standing("porch", "buyer", 0, null).text).toBe("Pick a time to collect it from the porch");
    expect(deliveryStanding("buyer", 2, false).text).toBe("Tap I got it once you have it");
    await spanish();
    expect(standing("porch", "buyer", 0, null).text).toBe("Elija una hora para recogerlo del porche");
    expect(standing("porch", "buyer", 1, null).text).toMatch(/^Todavía no está afuera/);
    expect(standing("pickup_home", "buyer", 0, null).text).toBe("Reserve una hora de recogida");
    expect(standing("meetup", "buyer", 1, null).text).toBe("Reservado. La hora y el lugar están abajo.");
    expect(deliveryStanding("buyer", 0, false).text).toBe("Elija una hora de entrega");
    expect(deliveryStanding("buyer", 2, false).text).toBe("Toque Lo recibí cuando lo tenga");
    expect(deliveryStanding("buyer", 3, false).text).toBe("Entregado.");
  });

  it("FTU-0826: the seller's payout rule reads Spanish, and its English is the dictionary's word for word", async () => {
    const en = enDeclSell as Record<string, string>;
    for (const k of KINDS) expect(en[`dpo.rule.${k}`], k).toBe(englishPayoutRule(k));
    for (const k of KINDS) expect(sellerPayoutRule(k), k).toBe(englishPayoutRule(k));
    await spanish();
    for (const k of KINDS) {
      expect(sellerPayoutRule(k), k).toBe((esDeclSell as Record<string, string>)[`dpo.rule.${k}`]);
      expect(sellerPayoutRule(k), k).toMatch(/^Se le paga 24 horas/);
    }
  });

  it("FTU-0826: the money notes, the finished delivery line and the chat's photo tile read Spanish", async () => {
    await spanish();
    render(<SellerDeliveryMoney itemsCents={4000} problemOpen />);
    expect(document.body.textContent).toMatch(/^Sus \$40(\.00)? esperan hasta que decidamos\.$/);
    cleanup();
    render(<DeliveryDoneStatus free={false} />);
    expect(screen.getByText("Entregado.")).toBeTruthy();
    cleanup();
    render(<OrderTalkPhotoPicker file={null} onChange={() => {}} />);
    expect(screen.getByRole("button", { name: "Agregar una foto" })).toBeTruthy(); // MNO-15: the job chat's +
    expect(document.body.textContent).not.toMatch(/Add a photo|Handed over|waits until we decide/);
  });

  it("FTU-0826: the order chat's contact-details line comes from the dictionary", () => {
    const code = blankComments(readFileSync(join(ROOT, "src/components/declutter/DeclutterOrderTalk.tsx"), "utf8"));
    expect(code).toContain('{tr("cp.ot.leak")}');
    expect(code).not.toMatch(/Keep contact details and payment out of the chat/);
  });

  it("FTU-0826: every new key has its own Spanish", () => {
    const keys: [Record<string, string>, Record<string, string>, RegExp][] = [
      [enDeclSell, esDeclSell, /^(dho\.nx\.|dho\.who\.|dho\.(itsOut|youPutOut|buyerSeesPhoto|reportProblem|youPaid\w*|yoursWaits)$|dhs\.(retake|porchPhotoFrom)$|dpo\.rule\.)/],
      [enChatParts, esChatParts, /^cp\.ot\.(addPhoto|photoToSend|removePhoto|openPhoto|photo|photoInChat|leak(\.\w+)?|updating)$/],
    ];
    const found = keys.flatMap(([en, es, re]) => Object.keys(en).filter((key) => re.test(key)).map((k) => [k, en[k], es[k]] as const));
    expect(found.length).toBeGreaterThan(40);
    for (const [k, en, es] of found) {
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe(en);
    }
  });
});
