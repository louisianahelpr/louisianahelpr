/**
 * Fix queue 12-03, packet Q4-29: FTU-1575. iPhone Safari outside the Home Screen gets "Get the app for
 * notifications", whose button opens the App Store listing, never the old "Add to Home Screen" steps.
 *
 * @mutate src/hooks/useWebPush.ts | () => { window.location.assign(APP_STORE_URL); } | () => {}
 * @mutate src/hooks/permissionRationaleCopy.ts |     cta: "Get the app", |     cta: "Got it",
 * @mutate src/hooks/useWebPush.ts | kind === "ask" ? loadAskWords(context) : loadAppWords() | kind === "ask" ? loadAskWords(context) : Promise.resolve(null)
 * @mutate src/lib/i18n/esPushAsk.ts |   "pushAsk.app.cta": "Descargar la app", |   "pushAsk.app.cta": "Get the app",
 * @mutate src/components/tour/ShortTour.tsx | text: desktop ? t("home.tour.messagesDesktop") : t("home.tour.messagesPhone") | text: desktop ? "Chats live here. Money and settings are under You" : "Chats live up here. Money and settings are under You (tap your photo)"
 *
 * Reviewer 12-03 (FTU-1575 / FTU-1574 follow-up): the sheet's words, the general ask's giveaway sentence, the tour
 * line and the giveaway reminder title all read Spanish for a Spanish member.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";

const env = { apis: false, iosTab: true };

vi.mock("@/lib/webPushSupport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/webPushSupport")>()),
  hasWebPushApis: () => env.apis,
  isIosOutsideHomeScreen: () => env.iosTab,
}));
vi.mock("@/lib/pushPermissionNudge", () => ({ waitForNoModal: async () => true }));
vi.mock("@/lib/analytics", () => ({ track: () => {} }));

import { offerWebPushAfterJobAction } from "@/hooks/useWebPush";
import { __resolveRationale } from "@/hooks/usePermissionRationale";
import { usePermissionRationaleSheet } from "@/hooks/permissionRationaleCopy";
import { APP_STORE_URL } from "@/lib/appStore";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { tourSteps } from "@/components/tour/ShortTour";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const sheet = () => renderHook(() => usePermissionRationaleSheet()).result.current;

describe("FTU-1575: iPhone web visitors are pointed at the App Store app for notifications", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("FTU-1575: the sheet's 'Get the app' opens the App Store listing", async () => {
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...original, assign } });
    try {
      const p = offerWebPushAfterJobAction();
      // The sheet opens (lazy explainer), then the visitor taps its primary button.
      await vi.waitFor(() => expect(sheet().state.kind).toBe("notifications_home_screen"));
      const { copy } = sheet();
      expect(copy?.title).toBe("Get the app for notifications");
      expect(copy?.cta).toBe("Get the app");
      expect(copy?.body).not.toMatch(/Home Screen/);
      expect(assign).not.toHaveBeenCalled();
      __resolveRationale(true);
      await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(APP_STORE_URL));
      await p;
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: original });
    }
  });

  it("FTU-1575: a Spanish member gets the 'Get the app' sheet, its button and the tour line in Spanish", async () => {
    try {
      setLang("es");
      await ensureLangLoaded();
      const p = offerWebPushAfterJobAction();
      await vi.waitFor(() => expect(sheet().state.kind).toBe("notifications_home_screen"));
      const { copy } = sheet();
      expect(copy?.title).toBe("Descargue la app para recibir avisos");
      expect(copy?.body).toBe("En iPhone, los avisos llegan por la app gratis de Louisiana Helpr. Entre con la misma cuenta.");
      expect(copy?.cta).toBe("Descargar la app");
      __resolveRationale(false);
      await p;
      const steps = tourSteps([], true, false);
      expect(steps[steps.length - 1]?.text).toBe("Aquí arriba llegan sus mensajes y avisos. El dinero y los ajustes están en Perfil (toque su foto)");
      expect(steps[0].text).toBe("Inicio le muestra lo que necesita de usted y lo nuevo cerca de usted");
      expect(steps.map((s) => s.text).join(" ")).not.toMatch(/\b(Chats live|Post a job|Home shows)\b/);
    } finally {
      __resetLangForTests();
    }
  });

  it("FTU-1574: the giveaway reminder title the new migration writes has a Spanish shape", () => {
    expect(noticeInSpanish("Today's giveaway")).toBe("El sorteo de hoy");
  });
});
