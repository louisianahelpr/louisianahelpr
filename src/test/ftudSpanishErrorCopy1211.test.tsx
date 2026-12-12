/**
 * Declutter first-time-user audit 12-11, lane L10 (Spanish consistency and error copy):
 *   FTUD-249 usted everywhere in Declutter's Spanish (no "Cerca de ti", no "Tu precio ... baja tu").
 *   FTUD-283 one Spanish name each: a listing is "anuncio" (a Se busca post stays "publicación"), porch pickup is
 *            "Recoger en el porche", "Finding you…" is "Buscando su ubicación…"; the approve line agrees ("lo/los apruebe").
 *   FTUD-285 the generic server error no longer blames the member's connection.
 *   FTUD-287 "Please sign in again" carries a Sign in button back to the same page.
 *   FTUD-288 a check_violation names the field that failed.
 *   FTUD-289 the embedded payment sheet reads in Spanish, and Back closes it.
 *   FTUD-361 the haul-away job's origin line reads "Artículos a recoger:".
 *
 * @mutate src/lib/i18n/esDeclutter.ts | "decl.loc.near": "Cerca de usted · lo más cercano primero" | "decl.loc.near": "Cerca de ti · lo más cercano primero"
 * @mutate src/lib/i18n/esDeclTop5.ts | "dt5.so.noRoom": "Su precio más bajo | "dt5.so.noRoom": "Tu precio más bajo
 * @mutate src/lib/i18n/esListingParts.ts | "lp.m.tMenu": "Administrar anuncio" | "lp.m.tMenu": "Administrar publicación"
 * @mutate src/lib/i18n/esItemPage.ts | "ip.porchPickup": "Recoger en el porche" | "ip.porchPickup": "Recogida en el porche"
 * @mutate src/lib/i18n/esDeclutter.ts | "decl.mf.finding": "Buscando su ubicación…" | "decl.mf.finding": "Buscando dónde está…"
 * @mutate src/lib/i18n/esListForSeller.ts | hasta que usted los apruebe | hasta que usted lo apruebe
 * @mutate src/lib/i18n/esJobWorking.ts | "jw.page.originHaul": "Artículos a recoger:" | "jw.page.originHaul": "Se lleva:"
 * @mutate src/lib/declutter/errors.ts | const GENERIC = "That didn't work on our end. Try again in a minute."; | const GENERIC = "Couldn't do that just now. Check your connection and try again.";
 * @mutate src/lib/declutter/errors.ts | for (const [re, code, english] of CHECK_COPY) if (name && re.test(name)) return inLang(code, english); |
 * @mutate src/lib/declutter/errors.ts | registerErrorToastAction(signInAgainAction); |
 * @mutate src/lib/toastPolicy.ts |       const data = (toast as ErrorActionToast).addAction?.(message, given) ?? given; |       const data = given;
 * @mutate src/components/payments/EmbeddedCheckoutSheet.tsx |   useCloseOnBack(true, onClose); |
 * @mutate src/components/payments/EmbeddedCheckoutSheet.tsx | title={wordInLang("dck.ec.title", "Pay securely")} | title="Pay securely"
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

vi.mock("@stripe/stripe-js", () => ({ loadStripe: () => new Promise(() => {}) }));
vi.mock("@stripe/react-stripe-js", () => ({
  EmbeddedCheckoutProvider: ({ children }: { children: unknown }) => children,
  EmbeddedCheckout: () => null,
}));

import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { esListForSeller } from "@/lib/i18n/esListForSeller";
import { enListForSeller } from "@/lib/i18n/enListForSeller";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { esDeclTop5 } from "@/lib/i18n/esDeclTop5";
import { esDeclErrors } from "@/lib/i18n/esDeclErrors";
import { esCheckoutLang } from "@/lib/i18n/esCheckoutLang";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { declutterErrorMessage, signInAgainUrl, withErrorAction } from "@/lib/declutter/errors";
import { applyToastPolicy } from "@/lib/toastPolicy";
import EmbeddedCheckoutSheet from "@/components/payments/EmbeddedCheckoutSheet";

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

const EN = { ...(en as Record<string, string>), ...(enListForSeller as Record<string, string>) };
const ES = { ...(es as Record<string, string>), ...(esListForSeller as Record<string, string>) };

describe("FTUD-249: Declutter's Spanish says usted", () => {
  it("no tú forms in the Declutter browse and seller-tools words", () => {
    const TU = /(^|[^\p{L}])(tú|tu|tus|ti|contigo|estás|tienes|puedes|quieres|baja tu)(?=$|[^\p{L}])/iu;
    const rows = [...Object.entries(esDeclutter), ...Object.entries(esDeclTop5)];
    expect(rows.length).toBeGreaterThan(400);
    expect(rows.filter(([, v]) => TU.test(v)).map(([k]) => k)).toEqual([]);
    expect(esDeclutter["decl.loc.near"]).toBe("Cerca de usted · lo más cercano primero");
    expect(esDeclTop5["dt5.so.noRoom"]).toMatch(/^Su precio más bajo .* baje su precio más bajo en Administrar anuncio\.$/);
  });
});

describe("FTUD-283: one Spanish name each", () => {
  // Keys whose English names a listing but whose Spanish rightly says "publicación" for a Se busca post (or a shop's).
  const POST_NOT_LISTING = new Set([
    "deleteAccount.erasedListings", "profileGate.introName", "dsl.wr.freeNote", "dsl.wr.alertGone",
    "sf.t.freeNoWanted", "sed.stmt.file_matches_listing",
  ]);
  it("a listing is an anuncio wherever the English says listing", () => {
    const listingKeys = Object.keys(EN).filter((k) => /\blistings?\b/i.test(EN[k]) && typeof ES[k] === "string");
    expect(listingKeys.length).toBeGreaterThan(150);
    const stillPublicacion = listingKeys.filter((k) => /publicaci/i.test(ES[k]) && !POST_NOT_LISTING.has(k));
    expect(stillPublicacion).toEqual([]);
  });

  it("'Porch pickup' and 'Finding you…' have one Spanish each", () => {
    // decl.card.porch is the photo chip on a card: kept short ("En el porche") on purpose, since the long form
    // truncated there (design audit r2 #35, src/test/designAuditR2.test.ts).
    const SHORT_CHIP = new Set(["decl.card.porch"]);
    const spanishFor = (english: string) => {
      const keys = Object.keys(EN).filter((k) => EN[k] === english && typeof ES[k] === "string" && !SHORT_CHIP.has(k));
      return { keys, words: [...new Set(keys.map((k) => ES[k]))] };
    };
    const porch = spanishFor("Porch pickup");
    expect(porch.keys.length).toBeGreaterThan(3);
    expect(porch.words).toEqual(["Recoger en el porche"]);
    const finding = spanishFor("Finding you…");
    expect(finding.keys.length).toBeGreaterThan(4);
    expect(finding.words).toEqual(["Buscando su ubicación…"]);
  });

  it("the approve line agrees with anuncio, one and many", () => {
    expect(esListForSeller["lfs.ap.wroteOne"]).toMatch(/este anuncio .* hasta que usted lo apruebe\.$/);
    expect(esListForSeller["lfs.ap.wroteN"]).toMatch(/estos \{n\} anuncios .* hasta que usted los apruebe\.$/);
  });
});

describe("FTUD-361: the haul-away origin line", () => {
  it("reads 'Artículos a recoger:'", () => {
    expect(ES["jw.page.originHaul"]).toBe("Artículos a recoger:");
  });
});

describe("FTUD-285: a server failure doesn't blame the connection", () => {
  it("English and Spanish", async () => {
    const english = declutterErrorMessage({ message: "some_unknown_code" });
    expect(english).toBe("That didn't work on our end. Try again in a minute.");
    expect(english).not.toMatch(/connection/i);
    setLang("es");
    await ensureLangLoaded();
    const spanish = declutterErrorMessage({ message: "some_unknown_code" });
    expect(spanish).toBe(esDeclErrors["de.generic"]);
    expect(spanish).not.toMatch(/conexi/i);
  });
});

describe("FTUD-288: a check_violation says which check failed", () => {
  const check = (name: string) =>
    declutterErrorMessage({ message: `new row for relation "declutter_items" violates check constraint "${name}"`, code: "23514" });
  it("names the field the constraint guards", () => {
    expect(check("declutter_items_title_check")).toBe("Check the title. It needs 3 to 80 characters.");
    expect(check("declutter_items_price_cap")).toBe("Check the price. It needs to be $1 to $1,000.");
    expect(check("declutter_items_current_price_cap")).toBe("Check the price. It needs to be $1 to $1,000.");
    expect(check("declutter_item_private_floor_cap")).toBe("Check the lowest price. It needs to be $1 to $1,000.");
    expect(check("declutter_items_description_check")).toBe("Check the description. It can be up to 2,000 characters.");
    expect(check("declutter_items_category_check")).toBe("Pick a category for the item.");
    expect(check("declutter_items_condition_stars_check")).toBe("Pick the item's condition.");
    expect(check("declutter_items_status_check")).toBe("One of the details isn't allowed. Look over each field and try again.");
    expect(declutterErrorMessage({ message: "x", code: "23514" })).not.toMatch(/title/i);
  });
  it("in Spanish too", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(check("declutter_items_title_check")).toBe(esDeclErrors["de.check_title"]);
    expect(check("declutter_items_status_check")).toBe(esDeclErrors["de.check"]);
  });
});

describe("FTUD-287: 'sign in again' has a Sign in button back to this page", () => {
  it("the error toast gets the button; other errors and toasts with their own action are left alone", () => {
    const words = declutterErrorMessage({ message: "not_authenticated" });
    expect(words).toBe("Please sign in again to continue.");
    const data = withErrorAction(words) as { action?: { label: string; onClick: () => void } };
    expect(data.action?.label).toBe("Sign in");
    expect(withErrorAction("That didn't work on our end. Try again in a minute.")).toBeUndefined();
    const own = { action: { label: "Undo", onClick: () => {} } };
    expect(withErrorAction(words, own)).toBe(own);
    expect(signInAgainUrl("/declutter/sell?resume=draft")).toBe("/login?redirect=%2Fdeclutter%2Fsell%3Fresume%3Ddraft");
    expect(signInAgainUrl("https://evil.example")).toBe("/login");
  });

  it("toast.error itself carries it once the policy is applied", async () => {
    const { toast } = await import("sonner");
    const seen: unknown[] = [];
    const spy = vi.spyOn(toast, "error").mockImplementation((_m, d) => { seen.push(d); return 1; });
    applyToastPolicy();
    toast.error(declutterErrorMessage({ message: "not_authenticated" }));
    expect((seen[0] as { action?: { label: string } }).action?.label).toBe("Sign in");
    spy.mockRestore();
  });

  it("in Spanish the button says Iniciar sesión", async () => {
    setLang("es");
    await ensureLangLoaded();
    const words = declutterErrorMessage({ message: "not_authenticated" });
    expect(words).toBe(esDeclErrors["de.not_authenticated"]);
    expect((withErrorAction(words) as { action?: { label: string } }).action?.label).toBe("Iniciar sesión");
  });
});

describe("FTUD-289: the embedded payment sheet", () => {
  it("Back closes the sheet instead of leaving checkout", () => {
    const onClose = vi.fn();
    render(<EmbeddedCheckoutSheet clientSecret="cs_x" publishableKey="pk_test_x" onClose={onClose} />);
    expect(screen.getByText("Pay securely")).toBeTruthy();
    act(() => { window.dispatchEvent(new PopStateEvent("popstate")); });
    expect(onClose).toHaveBeenCalled();
  });
  it("reads in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<EmbeddedCheckoutSheet clientSecret="cs_x" publishableKey="pk_test_x" onClose={() => {}} />);
    expect(screen.getByText(esCheckoutLang["dck.ec.title"])).toBeTruthy();
    expect(screen.getByText(esCheckoutLang["dck.ec.body"])).toBeTruthy();
    expect(screen.queryByText("Pay securely")).toBeNull();
  });
});
