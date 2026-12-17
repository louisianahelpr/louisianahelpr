/**
 * Audit 12-1 Medium #45: inside the Spanish Money page the payout account card was still English in both states.
 * Not set up: "Where should we send your money?", "Add a bank once…", the three checks, "This is a registered
 * business (LLC or corporation)", "Add your bank (with Stripe)". Set up: "Refresh status", "Payouts are on", "Bank
 * ending 6789.", "Default", "Manage payouts on Stripe", "Payouts run automatically…". Each now reads its Spanish twin
 * (enMoneyPages/esMoneyPages "mny.ps.*"); English reads the old words (PayoutSetupForm.test.tsx still pins them).
 * Copy only: no money logic changed (the four biometric gates and the stripe-connect calls are untouched).
 *
 * @mutate src/components/PayoutSetupForm.tsx |               {wordInLang("mny.ps.whereTitle", "Where should we send your money?")} |               Where should we send your money?
 * @mutate src/components/PayoutSetupForm.tsx |               {wordInLang("mny.ps.onTitle", "Payouts are on")} |               Payouts are on
 * @mutate src/components/payouts/PayoutBusinessFields.tsx |           {wordInLang("mny.ps.isBusiness", "This is a registered business (LLC or corporation)")} |           This is a registered business (LLC or corporation)
 * @mutate src/components/payouts/payoutSourcesLine.ts |   if (getLang() === "es") { |   if (getLang() === "xx") {
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => k === "declutter" }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: async () => true }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: vi.fn() },
    auth: { getUser: async () => ({ data: { user: { id: "helper-1" } }, error: null }) },
  },
}));
const fx = vi.hoisted(() => ({ status: null as Record<string, unknown> | null, methods: [] as Record<string, unknown>[] }));
vi.mock("@/lib/payoutSetupQueries", () => ({
  fetchPayoutStatus: async () => fx.status,
  fetchPayoutMethods: async () => fx.methods,
  payoutStatusQueryOptions: {},
  payoutMethodsQueryOptions: {},
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "helper-1" }, ready: true, session: null }) }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: { PayoutSetupStarted: "a", PayoutSetupCompleted: "b" } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { PayoutSetupForm } from "@/components/PayoutSetupForm";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";

const placeholders = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PayoutSetupForm />
    </QueryClientProvider>,
  );
const text = () => document.body.textContent ?? "";

const ENGLISH_LEFT = [
  "Where should we send your money?", "Add a bank once", "Your bank login", "Handled by Stripe, our payments partner",
  "days after the job is approved", "registered business", "Add your bank", "Refresh status", "Payouts are on",
  "Bank ending", "Default", "Manage payouts on Stripe", "Nothing to press",
];

describe("audit 12-1 #45: the payout account card in Spanish", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
  });

  it("every mny.ps word has a Spanish twin in es.ts, with the same blanks", () => {
    const keys = Object.keys(enMoneyPages).filter((k) => k.startsWith("mny.ps."));
    expect(keys.length).toBeGreaterThan(30);
    for (const k of keys) {
      expect((es as Record<string, string>)[k], k).toBe((esMoneyPages as Record<string, string>)[k]);
      expect((esMoneyPages as Record<string, string>)[k], `${k} still English`).not.toBe((enMoneyPages as Record<string, string>)[k]);
      expect(placeholders((esMoneyPages as Record<string, string>)[k]), k).toEqual(placeholders((enMoneyPages as Record<string, string>)[k]));
    }
  });

  it("not set up: no English left", async () => {
    setLang("es");
    await ensureLangLoaded();
    fx.status = { connected: false, details_submitted: false, payouts_enabled: false, requirements: [] };
    fx.methods = [];
    show();
    await screen.findByText("¿A dónde le enviamos su dinero?");
    expect(text()).toContain("Agregue un banco una vez. Cada pago de Trabajos y Declutter llega ahí.");
    expect(text()).toContain("Es un negocio registrado (LLC o corporación)");
    expect(screen.getByRole("button", { name: /Agregar su banco \(con Stripe\)/ })).toBeTruthy();
    for (const w of ENGLISH_LEFT) expect(text(), w).not.toContain(w);
  });

  it("set up: no English left", async () => {
    setLang("es");
    await ensureLangLoaded();
    fx.status = { connected: true, details_submitted: true, payouts_enabled: true, requirements: [] };
    fx.methods = [{ id: "ba_1", type: "bank_account", bank_name: "Chase", last4: "6789", default_for_currency: true }];
    show();
    await screen.findByText("Los pagos están activados");
    await screen.findByText("Banco que termina en 6789.");
    expect(text()).toContain("Predeterminado");
    expect(text()).toContain("Administrar los pagos en Stripe");
    // JOB-329: no Remove button; the card says where to change a bank, in Spanish.
    expect(text()).toContain("Para cambiar o quitar un banco, toque Administrar los pagos en Stripe.");
    for (const w of ENGLISH_LEFT) expect(text(), w).not.toContain(w);
  });
});
