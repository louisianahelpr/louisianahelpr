/**
 * Declutter first-time-user audit 12-11, Spanish and VoiceOver (FTUD-152, 154, 155, 156, 157, 158, 192).
 *
 * @mutate src/components/ui/ErrorState.tsx |   const retryLabel = retryLabelProp ?? wordInLang("core.tryAgain", "Try again"); |   const retryLabel = retryLabelProp ?? "Try again";
 * @mutate src/components/ui/ErrorState.tsx | onRetry ? wordInLang("core.errStateOffline", OFFLINE_BODY) | onRetry ? OFFLINE_BODY
 * @mutate src/components/ui/PhotoPickButton.tsx | words ?? wordInLang("core.photoTake", "Take a photo") | words ?? "Take a photo"
 * @mutate src/lib/declutter/errors.ts |   if (isNetworkFailure(err)) return connectionTroubleInLang(); |   if (isNetworkFailure(err)) return CONNECTION_TROUBLE_COPY;
 * @mutate src/lib/declutter/errors.ts | breaks our community rules/.test(message)) return serverRefusalInLang(message); | breaks our community rules/.test(message)) return message;
 * @mutate src/lib/declutter/haulAwayErrors.ts | test(raw)) return say(code, table[code]); | test(raw)) return table[code];
 * @mutate src/lib/declutter/meetupErrors.ts | test(raw)) return say(code, table[code]); | test(raw)) return table[code];
 * @mutate src/lib/declutter/wanted.ts | out.category = wordInLang("dwt.category", "Pick a category."); | out.category = "Pick a category.";
 * @mutate src/lib/declutter/aiReply.ts |   return wordInLang(`dar.${known}`, REPLY_ERROR_COPY[known]); |   return REPLY_ERROR_COPY[known];
 * @mutate src/lib/declutter/timeLeft.ts | const locale = () => (getLang() === "es" ? "es-US" : "en-US"); | const locale = () => "en-US";
 * @mutate src/components/declutter/DeliveryTalk.tsx | const when = (iso: string) => orderWhen(iso); | const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short" });
 * @mutate src/lib/i18n/esDeclutter.ts |   "decl.card.trades": "Acepta intercambios", |   "decl.card.trades": "Acepta cambios",
 * @mutate src/lib/i18n/esOffer.ts | Quítelo de su carrito, sin penalización. | Quítelo de su carrito, sin falta.
 * @mutate src/lib/i18n/esDeclTop5.ts |   "dt5.sale.title": "Rebaja en todos sus anuncios", |   "dt5.sale.title": "Oferta en todos sus anuncios",
 * @mutate src/components/declutter/DeclutterItemCard.tsx | {t("decl.card.wasPrice", { price: buyerPriceLabel(item.price_cents) })} | {t("decl.card.wasPrice", { price: "" })}
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | !member && lang === "es" ? | !member && lang === "xx" ?
 * @mutate src/components/sections/AppTopBar.tsx |   return w && w !== add.labelKey ? w : add.label; |   return add.label;
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx | <SectionActionPill className="mt-3" onClick={() => navigate(sectionByKey("declutter").add.path)}>{t("decl.hv.sellOne")}</SectionActionPill> | <SectionActionPill className="mt-3" onClick={() => navigate(sectionByKey("declutter").add.path)}>{sectionByKey("declutter").add.label}</SectionActionPill>
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "../helpers/blankNonCode";
import { setLang, ensureLangLoaded, __resetLangForTests, t } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { NOTICE_SHAPES } from "@/lib/i18n/noticeEs";
import { ErrorState } from "@/components/ui/ErrorState";
import { PhotoPickButton } from "@/components/ui/PhotoPickButton";
import { ItemCard } from "@/components/declutter/DeclutterItemCard";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { rpcErrorMessage as haulRpc } from "@/lib/declutter/haulAwayErrors";
import { rpcErrorMessage as meetupRpc } from "@/lib/declutter/meetupErrors";
import { wantedFormProblems } from "@/lib/declutter/wanted";
import { suggestedReplyErrorMessage } from "@/lib/declutter/aiReply";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { addLabel } from "@/components/sections/AppTopBar";
import { sectionByKey } from "@/components/sections/sectionsConfig";
import { enDeclutter } from "@/lib/i18n/enDeclutter";

const ROOT = join(__dirname, "../../..");
const src = (p: string) => blankComments(readFileSync(join(ROOT, p), "utf8"));
const spanish = async () => { setLang("es"); await act(async () => { await ensureLangLoaded(); }); };
afterEach(() => { cleanup(); __resetLangForTests(); });

describe("FTUD-152: shared error, photo and refusal words in Spanish", () => {
  it("ErrorState's default title, body and retry button", async () => {
    await spanish();
    render(<ErrorState onRetry={() => {}} />);
    expect(screen.getByText("No pudimos cargar esto.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Intentar de nuevo" })).toBeTruthy();
    expect(screen.queryByText(/Try again/)).toBeNull();
  });

  it("ErrorState in English is unchanged", () => {
    render(<ErrorState onRetry={() => {}} />);
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByText("We couldn’t load this.")).toBeTruthy();
  });

  it("ErrorState offline words", async () => {
    await spanish();
    expect(es["core.errStateOffline"]).toMatch(/^Está sin conexión/);
    expect(src("src/components/ui/ErrorState.tsx")).toMatch(/wordInLang\("core\.errStateOffline", OFFLINE_BODY\)/);
  });

  it("PhotoPickButton says Tomar una foto", async () => {
    await spanish();
    render(<PhotoPickButton id="p1" onPick={() => {}} />);
    expect(screen.getByText("Tomar una foto")).toBeTruthy();
  });

  it("Connection trouble and the server's own refusal sentences", async () => {
    await spanish();
    expect(declutterErrorMessage(new TypeError("Failed to fetch"))).toBe(t("fd.auth.connection"));
    expect(declutterErrorMessage({ code: "23514", message: "Phone number detected in the message. Keep contact details and payment out of the chat." }))
      .toBe("Hay un número de teléfono en el mensaje. No ponga datos de contacto ni de pago en el chat.");
    expect(declutterErrorMessage({ code: "23514", message: "That message breaks our community rules. Please reword it." }))
      .toBe("Ese mensaje no cumple las reglas de la comunidad. Escríbalo de otra forma.");
  });

  it("haul-away, meetup, Wanted and suggested-reply refusals", async () => {
    await spanish();
    expect(haulRpc("declutter_link_haul_away", { message: "haul_away_too_soon" })).toMatch(/^Espere un poco más/);
    expect(haulRpc("declutter_link_haul_away", { message: "item_not_found" })).toBe(t("de.item_not_found" as never));
    expect(t("de.item_not_found" as never)).not.toBe("de.item_not_found");
    expect(meetupRpc("declutter_meetup_here", { message: "not_booked_yet" })).toBe("Primero reserve una hora para encontrarse.");
    expect(wantedFormProblems({ what: "", category: "", maxPrice: "", radius: 0 } as never).category).toBe("Elija una categoría.");
    expect(suggestedReplyErrorMessage(new Error("rate_limited"))).toMatch(/^Demasiadas sugerencias/);
    expect(suggestedReplyErrorMessage(new Error("weird"))).toMatch(/^Ahora no hay una respuesta sugerida/);
  });

  it("dates in chats and deliveries follow the language", async () => {
    await spanish();
    expect(orderWhen("2026-12-11T18:00:00Z")).toMatch(/vie/);
    expect(src("src/components/declutter/DeliveryTalk.tsx")).not.toMatch(/toLocaleString\(\[\]/);
    expect(src("src/components/declutter/DeclutterDeliveryViews.tsx")).not.toMatch(/toLocale(Time|)String\(\[\]|"en-US"/);
    expect(src("src/components/declutter/DeclutterQuestions.tsx")).not.toMatch(/toLocaleDateString\(\[\]/);
  });
});

describe("FTUD-154 / 155 / 156: the right Spanish words", () => {
  it("154: trades are intercambios, money is paid", () => {
    for (const k of ["decl.card.trades", "decl.filter.trades", "lp.ld.tradesTitle", "lp.tr.on", "lp.tr.off", "ss.trades", "lp.rs.trades1"] as const) {
      expect(es[k], k).toMatch(/intercambios/i);
      expect(es[k], k).not.toMatch(/\bcambios\b/);
    }
    expect(es["dsl.tr.answerBy"]).toContain("No se paga dinero");
  });

  it("155: no-strike never says sin falta (it means without fail)", () => {
    const hits = Object.entries(es).filter(([, v]) => /\bsin falta\b/i.test(v)).map(([k]) => k);
    expect(Object.keys(es).length).toBeGreaterThan(2000);
    expect(hits).toEqual([]);
    expect(NOTICE_SHAPES.filter(([, v]) => /\bsin falta\b/i.test(v))).toEqual([]);
    expect(es["osw.removeNoStrike"]).toContain("sin penalización");
  });

  it("156: the seller's sale is a rebaja, an offer stays an oferta", () => {
    const sale = Object.entries(es).filter(([k]) => k.startsWith("dt5.sale."));
    expect(sale.length).toBeGreaterThan(15);
    expect(sale.filter(([, v]) => /oferta/i.test(v))).toEqual([]);
    expect(es["dt5.sale.title"]).toBe("Rebaja en todos sus anuncios");
    expect(es["ip.sale"]).toMatch(/^Rebaja:/);
    expect(es["dt5.so.send"]).toMatch(/oferta/);
  });
});

describe("FTUD-157: VoiceOver hears the old price", () => {
  const item = {
    id: "i9", seller_id: "u2", status: "live", title: "Oak rocking chair", category: "furniture", condition_stars: 4,
    price_cents: 4000, current_price_cents: 3000, area_label: "Mid-City", area_lat: 30.45, area_lng: -91.15, porch_ok: true,
  } as never;
  it("the card's hidden words name the price it was", () => {
    render(<MemoryRouter><ItemCard item={item} miles={0.5} approximate={false} /></MemoryRouter>);
    const sr = [...document.querySelectorAll(".sr-only")].map((n) => n.textContent ?? "").find((x) => x.startsWith("Price dropped, was"));
    expect(sr).toMatch(/^Price dropped, was \$\d/);
    expect(enDeclutter["decl.card.wasPrice"]).toContain("{price}");
    expect(src("src/components/declutter/ItemHeaderPrice.tsx")).toMatch(/t\("decl\.card\.wasPrice", \{ price:/);
  });
});

describe("FTUD-158 / 192: Spanish guests and sellers", () => {
  it("158: a Spanish guest gets a plain line under Declutter", () => {
    expect(es["decl.guestSub"]).toBe("Comprar y vender cosas usadas");
    expect(src("src/components/declutter/DeclutterBrowseView.tsx")).toMatch(/!member && lang === "es" \? <p[^>]*>\{t\("decl\.guestSub"\)\}/);
  });

  it("192: Sell an item is Vender un artículo", async () => {
    await spanish();
    expect(addLabel(sectionByKey("declutter").add, t)).toBe("Vender un artículo");
    expect(addLabel(sectionByKey("jobs").add, t)).toBe("Post a job");
    expect(src("src/components/declutter/DeclutterHomeView.tsx")).not.toMatch(/sectionByKey\("declutter"\)\.add\.label/);
  });
});
