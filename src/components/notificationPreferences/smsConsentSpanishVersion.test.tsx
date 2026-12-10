/**
 * Q2870 (audit 11-30 High #8 follow-up): a text-alerts opt-in made from the SPANISH consent box must be recorded
 * under the Spanish consent version. The card tells set_sms_consent which language the box was shown in
 * (p_lang); the server maps 'es' to 'sms-v2-es' (migration 20261201083040, PGlite proof
 * src/test/pglite/smsConsentSpanishVersion.pglite.mjs). An English opt-in keeps the 2-argument call (the server's
 * default is 'en'), so it works before and after that migration; only a Spanish one sends p_lang (lander, train 12-01:
 * no PGRST202 fallback, src/test/missingRpcIsNamed.test.ts).
 *
 * @mutate src/components/notificationPreferences/SmsAlertsCard.tsx | optIn && getLang() === "es" ? { ...args, p_lang: "es" } : args | args
 * @mutate src/components/notificationPreferences/SmsAlertsCard.tsx | optIn && getLang() === "es" ? { ...args, p_lang: "es" } : args | optIn ? { ...args, p_lang: getLang() } : args
 * @mutate src/components/notificationPreferences/SmsAlertsCard.tsx | font-semibold">{t("np.sms.codeLabel")}</Label> | font-semibold">Code from the text</Label>
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, ready: true }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import SmsAlertsCard from "./SmsAlertsCard";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import type { SmsConsent } from "@/lib/smsConsent";

const OFF: SmsConsent = { phone_e164: null, sms_opt_in: false, opted_in_at: null, opted_out_at: null, opt_out_source: null, pending_phone: null, pending_since: null };
const WAITING: SmsConsent = { ...OFF, pending_phone: "+13375550123", pending_since: new Date().toISOString() };
const setCalls = () => rpc.mock.calls.filter((c) => c[0] === "set_sms_consent");

let threeArgMissing = false;
beforeEach(() => {
  threeArgMissing = false;
  rpc.mockReset();
  rpc.mockImplementation((name: string, args?: Record<string, unknown>) => {
    if (name === "get_my_sms_consent") return Promise.resolve({ data: OFF, error: null });
    if (name === "set_sms_consent") {
      if (threeArgMissing && args && "p_lang" in args) return Promise.resolve({ data: null, error: { code: "PGRST202", message: "not found" } });
      return Promise.resolve({ data: WAITING, error: null });
    }
    return Promise.resolve({ data: null, error: null });
  });
});
afterEach(() => __resetLangForTests());

async function optIn() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <SmsAlertsCard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const phone = await screen.findByLabelText(/^(Mobile number|Número de celular)$/); // V-360: the box no longer holds a sample number
  fireEvent.change(phone, { target: { value: "3375550123" } });
  fireEvent.click(screen.getByRole("checkbox"));
  const turnOn = screen.getAllByRole("button").find((b) => !(b as HTMLButtonElement).disabled && /w-full/.test(b.className));
  expect(turnOn).toBeTruthy();
  fireEvent.click(turnOn!);
}

describe("Q2870: the text-alerts opt-in says which language its consent was shown in", () => {
  it("Spanish box: set_sms_consent is called with p_lang 'es'", async () => {
    setLang("es");
    await ensureLangLoaded();
    await optIn();
    await waitFor(() => expect(setCalls()).toHaveLength(1));
    expect(setCalls()[0][1]).toEqual({ p_opt_in: true, p_phone: "3375550123", p_lang: "es" });
    // Round 2 (audit 11-30 #8 rest): the waiting step reads Spanish too, carrier keyword YES kept.
    expect(await screen.findByText(/Le enviamos un texto al/)).toBeTruthy();
    expect(screen.getByText("Código del texto")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancelar esta solicitud" })).toBeTruthy();
    expect(screen.queryByText(/We texted|Code from the text|Cancel this request/)).toBeNull();
  });

  it("English box: the 2-argument call (the server's default is English), the one older and newer servers both take", async () => {
    await optIn();
    await waitFor(() => expect(setCalls()).toHaveLength(1));
    expect(setCalls()[0][1]).toEqual({ p_opt_in: true, p_phone: "3375550123" });
  });

  it("an English opt-in still goes in while the 3-argument form is not live yet (one call, no retry)", async () => {
    threeArgMissing = true;
    await optIn();
    await waitFor(() => expect(setCalls()).toHaveLength(1));
    expect(setCalls()[0][1]).toEqual({ p_opt_in: true, p_phone: "3375550123" });
  });
});
