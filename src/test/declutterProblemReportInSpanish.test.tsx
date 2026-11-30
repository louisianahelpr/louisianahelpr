/**
 * Audit 11-30 #7 (High, chip-poster-e2e-Porresponder-375-es-1.png): in Spanish, a held Declutter order's problem
 * report was English: the tracker's "On hold until the problem is decided.", the note ("Problem reported. We're looking
 * at it.", "Not as described, reported by the buyer.", "Next: we read both sides..."), the sides box ("The buyer's
 * report:", "Add your side") and Get help now. Every word now comes from the dictionary ("dpr.*", enDeclSell.ts /
 * esDeclSell.ts), and these screens render no English word in Spanish.
 *
 * @mutate src/components/declutter/DeclutterProblemOpen.tsx | <p className="font-semibold">{t(PROBLEM_OPEN_HEADLINE)}</p> | <p className="font-semibold">Problem reported. We're looking at it.</p>
 * @mutate src/components/declutter/DeclutterProblemOpen.tsx | export const problemOnHold = () => t("dpr.onHold"); | export const problemOnHold = () => "On hold until the problem is decided.";
 * @mutate src/components/declutter/DeclutterProblemSides.tsx |           {t(p.other_side_note ? "dpr.changeSide" : "dpr.addSide")} |           {p.other_side_note ? "Change your side" : "Add your side"}
 * @mutate src/components/jobs/GetHelpNow.tsx |         {t("dpr.getHelpNow")} |         Get help now
 * @mutate src/lib/i18n/esDeclSell.ts |   "dpr.reasonBy": "{reason}, reportado por {by}.", |   "dpr.reasonBy": "{reason}, reported by {by}.",
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import type { OpenProblem, OrderProblem } from "@/lib/declutter/handover";

const orderProblem: Partial<OrderProblem> = {
  id: "p1", reporter_side: "buyer", reason: "not_as_described", note: "The seat will not stay up.", photo_paths: [], status: "open", created_at: "2026-11-20T14:00:00Z",
};
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<object>()),
  fetchOrderProblem: async () => orderProblem,
  handoverPhotoUrl: async () => null,
}));

import { ProblemOpenNote, problemOnHold } from "@/components/declutter/DeclutterProblemOpen";
import { DeclutterProblemSides } from "@/components/declutter/DeclutterProblemSides";
import { SafetyHelp } from "@/components/jobs/GetHelpNow";

const note = (p: Partial<OpenProblem>, side: "buyer" | "seller", answered = false) =>
  <ProblemOpenNote problem={{ id: "p1", order_id: "o1", reporter_side: "buyer", reason: "not_as_described", ...p } as OpenProblem} side={side} answered={answered} />;

function screens() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <p data-testid="hold">{problemOnHold()}</p>
        {note({ buyer_wants: "refund" }, "seller")}
        {note({ buyer_wants: "swap_fix" }, "buyer")}
        {note({ reporter_side: "buyer", reason: "no_show" }, "seller", true)}
        {note({ reporter_side: "helpr", reason: "other" }, "buyer")}
        {note({ reporter_side: "system", reason: "other" }, "seller")}
        <DeclutterProblemSides orderId="o1" side="seller" />
        <SafetyHelp orderId="o1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const dprKeys = (Object.keys(en) as (keyof typeof en)[]).filter((k) => k.startsWith("dpr."));

describe("audit 11-30 #7: a held order's problem report follows the member's language", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
  });

  it("every problem-report word has its Spanish, with the same placeholders", () => {
    expect(dprKeys.length).toBeGreaterThan(60);
    for (const k of dprKeys) {
      expect(es[k], `${k} still English`).not.toBe(en[k]);
      expect([...es[k].matchAll(/\{\w+\}/g)].map((m) => m[0]).sort(), k).toEqual([...en[k].matchAll(/\{\w+\}/g)].map((m) => m[0]).sort());
    }
  });

  it("English: the words the cards said before", async () => {
    screens();
    expect(screen.getByTestId("hold").textContent).toBe("On hold until the problem is decided.");
    expect((await screen.findAllByText("Problem reported. We're looking at it.")).length).toBe(5);
    expect(screen.getByText(/Not as described, reported by the buyer\./)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Add your side" })).toBeTruthy();
    expect(screen.getByText("The buyer's report:")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Get help now/ })).toBeTruthy();
  });

  it("Spanish: no English word on the tracker, the notes, the sides box or Get help now", async () => {
    setLang("es");
    await ensureLangLoaded();
    const { container } = screens();
    expect(await screen.findByRole("button", { name: "Agregar su versión" })).toBeTruthy();
    expect(screen.getByTestId("hold").textContent).toBe("En espera hasta que se decida el problema.");
    expect(screen.getByText(/No es como se describió, reportado por el comprador\./)).toBeTruthy();
    expect(screen.getByText("El reporte del comprador:")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Obtener ayuda ahora/ })).toBeTruthy();
    const text = container.textContent ?? "";
    // Every English sentence or label of the family (a few words or more) is gone from the Spanish screens.
    const english = dprKeys.map((k) => en[k].replace(/\{\w+\}/g, "").trim()).filter((w) => w.split(/\s+/).length >= 3);
    expect(english.length).toBeGreaterThan(40);
    for (const w of english) expect(text, w).not.toContain(w);
    expect(text).not.toMatch(/\b(reported by|The buyer|Add your side|Get help now|Nobody is paid)\b/);
  });
});
