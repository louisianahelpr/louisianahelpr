/**
 * Audit 11-30 #41 (Spanish): the Deliver tab was fully English in Spanish mode (es-deliver-in-1.png): the explainer
 * ("Deliver Declutter items and get paid"), "Your vehicle" with its boxes, hints and Save, and the two lists' heads,
 * empty cards and notices. They read enDeclSell ddv.* now, with Spanish twins in esDeclSell.
 *
 * @mutate src/components/declutter/DeclutterDeliverExplainer.tsx |   const title = t("ddv.title"); |   const title = "Deliver Declutter items and get paid";
 * @mutate src/components/declutter/DeliverVehicleForm.tsx | text-ds-13">{t("ddv.v.truck")}</label> | text-ds-13">I have a truck</label>
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |           <h2 className="text-base font-semibold">{tr("ddv.canTake")}</h2> |           <h2 className="text-base font-semibold">Deliveries you can take</h2>
 * @mutate src/lib/i18n/esDeclSell.ts |   "ddv.v.reachNone": "Necesita un carro para hacer entregas. Los artículos grandes y extra grandes necesitan una camioneta.", |   "ddv.v.reachNone": "You need a car to take deliveries. Large and extra large items need a truck.",
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";

// DEC-200 (Q1-18): the Deliver screens read the one-time setup fee; none owed here.
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/lib/helprTasks/api", async (orig) => ({
  ...(await orig<object>()),
  fetchMyVehicle: async () => null,
  saveVehicle: async () => undefined,
  uploadVehiclePhoto: async () => "p",
  fetchMyTasks: async () => [],
  fetchOpenTasks: async () => [],
  fetchOpenCount: async () => [],
  fetchRouteSuggestions: async () => ({ suggestions: [], reason: null }),
  // FTU-1262 (fix queue 12-03 Q1-07): the strike count line reads Spanish too.
  fetchMyDeliveryStrikes: async () => 0,
}));
vi.mock("@/lib/declutter/deliveryTip", async (orig) => ({ ...(await orig<object>()), fetchTipsOnMyDeliveries: async () => new Map() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, loading: false }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { DeliverExplainer } from "@/components/declutter/DeclutterDeliverExplainer";
import { VehicleForm } from "@/components/declutter/DeliverVehicleForm";
import { DeliverView } from "@/components/declutter/DeclutterDeliveryViews";

const ENGLISH = /Deliver Declutter items|Your vehicle|I have a (car|truck)|Tick car or truck|Deliveries you can take|Your deliveries|Add your car|How deliveries work|Tips are all yours|\bSave\b/;

async function inSpanish(run: () => Promise<void>) {
  const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
  setLang("es");
  await ensureLangLoaded();
  try {
    await run();
  } finally {
    __resetLangForTests();
  }
}

const wrap = (ui: React.ReactNode) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}>{ui}</QueryClientProvider></MemoryRouter>);
};

afterEach(cleanup);

describe("audit 11-30 #41: the Deliver tab in Spanish", () => {
  it("every ddv.* key has a Spanish twin that is not the English words", () => {
    const keys = Object.keys(enDeclSell).filter((k) => k.startsWith("ddv."));
    expect(keys.length).toBeGreaterThan(40);
    for (const k of keys) {
      const es = (esDeclSell as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      if (!/^(Save|or)$/.test((enDeclSell as Record<string, string>)[k])) expect(es, k).not.toBe((enDeclSell as Record<string, string>)[k]);
    }
    // The back-out sheet and the can't-finish form (ddv.bo.*, ddv.cf.*) moved to enDeclDeliver (land #5196, Q178).
    const deliverKeys = Object.keys(enDeclDeliver).filter((k) => k.startsWith("ddv."));
    expect(deliverKeys.length).toBeGreaterThan(20);
    for (const k of deliverKeys) {
      const es = (esDeclDeliver as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      if (!/^(Save|or)$/.test((enDeclDeliver as Record<string, string>)[k])) expect(es, k).not.toBe((enDeclDeliver as Record<string, string>)[k]);
    }
  });

  it("the explainer and Your vehicle read Spanish; the English words are gone", async () => {
    await inSpanish(async () => {
      const { container } = wrap(<><DeliverExplainer /><VehicleForm userId="u1" /></>);
      expect(await screen.findByText("Marque carro o camioneta para guardar.")).toBeTruthy();
      expect(screen.getByText("Entregue artículos de Declutter y gane dinero")).toBeTruthy();
      expect(screen.getByText("Su vehículo")).toBeTruthy();
      expect(screen.getByText("Tengo camioneta pickup (para cosas grandes)")).toBeTruthy();
      expect(screen.getByText("Necesita un carro para hacer entregas. Los artículos grandes y extra grandes necesitan una camioneta.")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Guardar" })).toBeTruthy();
      expect(container.textContent).not.toMatch(ENGLISH);
    });
  });

  it("the tab's lists read Spanish (no car yet)", async () => {
    await inSpanish(async () => {
      const { container } = wrap(<DeliverView />);
      expect(await screen.findByText("Entregas que puede tomar")).toBeTruthy();
      expect(await screen.findByText("Agregue su carro en Su vehículo para hacer entregas.")).toBeTruthy();
      // FTU-1293: no empty "Your deliveries" box for a Helpr with none.
      expect(screen.queryByText("Todavía no ha tomado ninguna entrega")).toBeNull();
      expect(container.textContent).not.toMatch(ENGLISH);
    });
  });
});
