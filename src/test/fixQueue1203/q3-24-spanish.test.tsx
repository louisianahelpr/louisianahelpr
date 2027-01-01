/**
 * Fix queue 1203, packet Q3-24, FTU-1369: Spanish speakers saw English across the money pages. esMoneyPages covered
 * the main labels, but the owed line, the 1099-K banner, the insights charts, the week projection, the monthly goal,
 * the tax export dialog, the gift toasts and each payout's lines were typed in English. Each now reads its Spanish twin
 * (enMoneyPages/esMoneyPages "mny.x.*", enAccount/esAccount "gc.x.*"); English readers keep the same words.
 * EarningsToolsMenu (named in the finding) was already translated on the train. The downloaded CSV/PDF keep their
 * English column names (the tax file a member hands on), so only the dialog around them changed.
 *
 * Red before: on origin/train/ftux-1203 the "mny.x."/"gc.x." keys did not exist and each Spanish render below showed
 * the English words.
 *
 * @mutate src/components/money/FeesOwedLine.tsx | >{t("mny.x.owedTitle")}</p> | >You owe Helpr</p>
 * @mutate src/components/profile/earningsTab/ThresholdBanner.tsx |           {t("mny.x.thBody", { n: FORM_1099K_TRANSACTION_THRESHOLD })} |           With {FORM_1099K_TRANSACTION_THRESHOLD}+ transactions you may get a 1099-K.
 * @mutate src/components/profile/MonthlyGoalCard.tsx | <Target className="w-3.5 h-3.5 mr-1.5" /> {t("mny.x.gSet")} | <Target className="w-3.5 h-3.5 mr-1.5" /> Set a monthly earnings goal
 * @mutate src/components/EarningsExport.tsx | <SelectItem value="ytd">{t("mny.x.exYtd")}</SelectItem> | <SelectItem value="ytd">This year so far</SelectItem>
 * @mutate src/pages/profile/giftCards/useGiftClaimAndReturn.ts | toast(wordInLang("gc.x.sent", "Gift sent"), { | toast("Gift sent", {
 * @mutate src/components/profile/earningsTab/moneyWords.ts |   if (FIXED_KINDS.has(kind)) return moneyWord(label); |   if (FIXED_KINDS.has(kind)) return label;
 * @mutate src/pages/profile/PayoutHistory.tsx | <span className="min-w-0 truncate" style={ink}>{payoutLineWord(l.kind, l.label, lang)}</span> | <span className="min-w-0 truncate" style={ink}>{l.label}</span>
 */
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { readFileSync } from "node:fs";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";

const toastFn = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastFn }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn(), hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn() }, rpc: vi.fn(), from: vi.fn() },
}));
const owed = vi.hoisted(() => ({ rows: [] as { id: string; kind: "fault" | "seller"; cents: number; jobTitle?: string | null }[] }));
vi.mock("@/components/money/payoutProblems", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/money/payoutProblems")>();
  return { ...real, useFeesOwed: () => ({ data: owed.rows }) };
});

import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { FeesOwedLine } from "@/components/money/FeesOwedLine";
import { ThresholdBanner } from "@/components/profile/earningsTab/ThresholdBanner";
import { MonthlyGoalCard } from "@/components/profile/MonthlyGoalCard";
import { EarningsBreakdownCharts } from "@/components/profile/EarningsBreakdownCharts";
import { EarningsExport } from "@/components/EarningsExport";
import { useGiftClaimAndReturn } from "@/pages/profile/giftCards/useGiftClaimAndReturn";
import { payoutLineWord } from "@/components/profile/earningsTab/moneyWords";

const placeholders = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
const text = () => document.body.textContent ?? "";
const withQuery = (ui: ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const spanish = async () => { setLang("es"); await ensureLangLoaded(); };
const src = (p: string) => blankComments(readFileSync(p, "utf8"));

afterEach(() => {
  cleanup();
  __resetLangForTests();
  owed.rows = [];
  toastFn.mockClear();
  toastFn.error.mockClear();
  localStorage.clear();
});

describe("Q3-24 FTU-1369: the money pages in Spanish", () => {
  it("FTU-1369: every new money and gift word has a Spanish twin in es.ts, with the same blanks", () => {
    const pairs: [Record<string, string>, Record<string, string>, string][] = [
      [enMoneyPages, esMoneyPages, "mny.x."],
      [enAccount, esAccount, "gc.x."],
    ];
    const read: string[] = [];
    for (const [en, esPart, prefix] of pairs) {
      for (const k of Object.keys(en).filter((key) => key.startsWith(prefix))) {
        read.push(k);
        expect((es as Record<string, string>)[k], k).toBe(esPart[k]);
        expect(esPart[k], `${k} still English`).not.toBe(en[k]);
        expect(placeholders(esPart[k]), k).toEqual(placeholders(en[k]));
        // The owner's copy rule: no em dashes in a new word.
        expect(en[k], k).not.toContain("—");
        expect(esPart[k], k).not.toContain("—");
      }
    }
    expect(read.length).toBeGreaterThan(136);
  });

  it("FTU-1369: the owed line reads Spanish", async () => {
    await spanish();
    owed.rows = [{ id: "a", kind: "seller", cents: 500 }];
    withQuery(<FeesOwedLine />);
    expect(text()).toContain("Le debe a Louisiana Helpr");
    expect(text()).toContain("Monto que debe por una venta reembolsada");
    expect(text()).toContain("Se descuenta de su próximo pago por una venta");
    expect(text()).toContain("Por ahora no tiene que hacer nada.");
    for (const w of ["You owe Louisiana Helpr", "Nothing to do now.", "Comes out of", "Amount owed"]) expect(text(), w).not.toContain(w);
  });

  it("FTU-1369: the 1099-K banner reads Spanish", async () => {
    await spanish();
    render(<ThresholdBanner ytdYear={2026} onOpenExport={() => {}} onDismiss={() => {}} />);
    expect(text()).toContain("Ya pasó la marca de");
    expect(text()).toContain("formulario de impuestos 1099-K de Stripe");
    expect(screen.getByRole("button", { name: /Descargar resumen para impuestos/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cerrar" })).toBeTruthy();
    for (const w of ["You've crossed", "transactions you may", "Download tax statement"]) expect(text(), w).not.toContain(w);
  });

  it("FTU-1369: the monthly goal card reads Spanish, month name included", async () => {
    await spanish();
    render(<MonthlyGoalCard completedJobs={[]} thisMonthDollars={0} />);
    expect(screen.getByRole("button", { name: /Poner una meta de ganancias del mes/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cambiar la meta del mes" })).toBeTruthy();
    const month = new Date().toLocaleDateString("es-US", { month: "long" });
    expect(text()).toContain(month);
    expect(text()).not.toContain("Set a monthly earnings goal");
  });

  it("FTU-1369: the goal's progress words read Spanish", async () => {
    await spanish();
    localStorage.setItem("helpr:earnings_goal", "100");
    render(<MonthlyGoalCard completedJobs={[]} thisMonthDollars={40} />);
    expect(text()).toContain("de una meta de $100");
    expect(text()).toContain("Faltan $60.00");
    expect(text()).not.toMatch(/to go|goal/);
  });

  it("FTU-1369: More insights' empty line reads Spanish", async () => {
    await spanish();
    render(<EarningsBreakdownCharts earningsJobs={[]} feeFallbackPercent={10} firstPayoutFee={0} ledger={undefined as never} salePayouts={[]} />);
    expect(text()).toContain("Todavía no hay nada que mostrar.");
    expect(text()).not.toContain("Nothing to chart yet");
  });

  it("FTU-1369: the tax export dialog reads Spanish", async () => {
    // Jan 1 to Apr 15 opens on last year (JOB-343, tax season); the rest of the year on this year so far.
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    vi.setSystemTime(new Date("2027-01-01T18:00:00Z"));
    await spanish();
    render(<EarningsExport helperId="h1" helperName="Ann" open hideTrigger onOpenChange={() => {}} />);
    expect(text()).toContain("El año pasado (2026)");
    expect(text()).not.toContain("Last year");
    cleanup();
    vi.setSystemTime(new Date("2026-11-20T18:00:00Z"));
    render(<EarningsExport helperId="h1" helperName="Ann" open hideTrigger onOpenChange={() => {}} />);
    expect(text()).toContain("Exportar ganancias");
    expect(text()).toContain("Fechas");
    expect(text()).toContain("Este año hasta hoy");
    expect(screen.getByRole("button", { name: /Descargar CSV/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Descargar PDF/ })).toBeTruthy();
    expect(text()).toContain("Incluye los trabajos, ventas, entregas, cargos por cancelación, propinas y retiros por referidos que le pagamos.");
    for (const w of ["Earnings export", "Date range", "This year so far", "Download CSV", "Download PDF", "Includes date"]) {
      expect(text(), w).not.toContain(w);
    }
  });

  it("FTU-1369: the week projection card's words come from the dictionary (no English typed in the card)", () => {
    const card = src("src/components/profile/EarningsForecastCard.tsx");
    for (const w of ["This week's projection", "How this is calculated", "By Sunday\n", "Estimate —", "Earned so far ·", "We sum what you take home"]) {
      expect(card, w).not.toContain(w);
    }
    for (const k of ["mny.x.fcCaption", "mny.x.fcHowBody", "mny.x.fcBySunday", "mny.x.fcEst0", "mny.x.fcEst1", "mny.x.fcEstN", "mny.x.fcSoFar"]) {
      expect(card, k).toContain(`t("${k}"`);
    }
  });

  it("FTU-1369: the gift toasts read Spanish", async () => {
    await spanish();
    function Probe() { useGiftClaimAndReturn({ authLoading: true, userId: undefined }); return null; }
    withQuery(<MemoryRouter initialEntries={["/profile?tab=gift_card&gift=success"]}><Probe /></MemoryRouter>);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(toastFn).toHaveBeenCalledWith("Regalo enviado", expect.objectContaining({ description: expect.stringContaining("Le mandamos por correo") }));
    cleanup();
    toastFn.mockClear();
    withQuery(<MemoryRouter initialEntries={["/profile?tab=gift_card&gift=cancelled"]}><Probe /></MemoryRouter>);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(toastFn).toHaveBeenCalledWith("Regalo cancelado", { description: "No se hizo ningún cobro." });
  });

  it("FTU-1369: each payout line's own words read Spanish; a member's title stays as written", async () => {
    await spanish();
    const w = (kind: string, label: string) => payoutLineWord(kind, label, "es");
    expect(w("other", "Payment")).toBe("Pago");
    expect(w("reversal", "Taken back")).toBe("Devuelto");
    expect(w("other", "Instant cash-out")).toBe("Retiro al instante");
    expect(w("instant_fee", "Instant cash-out fee returned")).toBe("Cargo por retiro al instante devuelto");
    expect(w("referral", "Referral credit")).toBe("Crédito por recomendación");
    expect(w("fee_owed", "Fee owed, paid back")).toBe("Cargo que debía, ya pagado");
    expect(w("fee_owed", "One-time setup fee")).toBe("Cargo único de configuración");
    expect(w("tip", "Tip: Mow the yard")).toBe("Propina: Mow the yard");
    expect(w("tip", "Tip: a delivery")).toBe("Propina: una entrega");
    expect(w("cancellation_fee", "Cancelled job: Paint a fence")).toBe("Trabajo cancelado: Paint a fence");
    expect(w("manager_share", "Your share: Oak chair and 2 more")).toBe("Su parte: Oak chair y 2 más");
    expect(w("crew_block_fee", "Closed crew spot: Move a couch")).toBe("Lugar de equipo cerrado: Move a couch");
    expect(w("sale", "A Declutter sale")).toBe("Una venta de Declutter");
    expect(w("sale", "Lamp and 1 more")).toBe("Lamp y 1 más");
    expect(w("shop_sale", "A Shops order")).toBe("Un pedido de Shops");
    expect(w("job", "A job")).toBe("Un trabajo");
    // A job someone titled "Payment" is their words, not ours.
    expect(w("job", "Payment")).toBe("Payment");
    expect(payoutLineWord("other", "Payment", "en")).toBe("Payment");
    // The line with a link (its text and its title) and the line without one: all three, and no bare English label.
    const page = src("src/pages/profile/PayoutHistory.tsx");
    expect(page.split("{payoutLineWord(l.kind, l.label, lang)}")).toHaveLength(4);
    expect(page).not.toContain("{l.label}");
  });
});
