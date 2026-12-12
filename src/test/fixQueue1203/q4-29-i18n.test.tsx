/**
 * Fix queue 12-03, packet Q4-29, FTU-0115 (first-time user audit 12-03): the permission explainer (its title, line
 * and both buttons) and the "Referral code" card were English for a member who picked Español. The tour's half was
 * fixed earlier (q4-29.test.tsx / newMemberHome1114); this file holds the sheet and the card.
 *
 * @mutate src/hooks/permissionRationaleCopy.ts |   const kindCopy = state.kind ? (lang === "es" ? spanishCopy(state.kind, t) : COPY[state.kind]) : null; |   const kindCopy = state.kind ? COPY[state.kind] : null;
 * @mutate src/hooks/permissionRationaleCopy.ts |   const notNow = lang === "es" ? t("perm.notNow") : "Not now"; |   const notNow = "Not now";
 * @mutate src/hooks/permissionRationaleCopy.ts | { ...base, cta: lang === "es" ? t("perm.continue") : "Continue" } | { ...base, cta: "Continue" }
 * @mutate src/components/referral/EnterReferralCodeCard.tsx |         {t("referral.title")} |         Referral code
 * @mutate src/components/referral/EnterReferralCodeCard.tsx |   const answerText = (a: string) => t(ANSWERS[a], { n: REFERRAL_CLAIM_DAYS }); |   const answerText = (a: string) => ANSWERS[a];
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { created_at: new Date().toISOString() } } } }) },
    rpc: (...a: unknown[]) => rpc(...a),
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { PermissionRationaleDialog } from "@/components/PermissionRationaleDialog";
import { explainPermission, __resolveRationale, type PermissionKind } from "@/hooks/usePermissionRationale";
import { EnterReferralCodeCard } from "@/components/referral/EnterReferralCodeCard";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enPermission } from "@/lib/i18n/enPermission";
import { esPermission } from "@/lib/i18n/esPermission";
import { enReferral } from "@/lib/i18n/enReferral";
import { esReferral } from "@/lib/i18n/esReferral";

const KINDS: PermissionKind[] = ["camera", "photos", "location", "declutter_location", "shops_location", "contacts", "notifications", "notifications_home_screen"];

afterEach(() => {
  act(() => __resolveRationale(false));
  cleanup();
  act(() => __resetLangForTests());
});

async function spanish() {
  await act(async () => {
    setLang("es");
    await ensureLangLoaded();
  });
}

async function openSheet(kind: PermissionKind, continueOnly = false) {
  render(<PermissionRationaleDialog />);
  act(() => {
    void explainPermission(kind, () => {}, continueOnly ? { continueOnly } : undefined);
  });
  await act(async () => {});
  return screen.getByRole("alertdialog");
}

describe("FTU-0115: the permission explainer and the referral card speak Spanish", () => {
  it("FTU-0115: every permission kind has its words in English and Spanish (inventory floor)", () => {
    expect(KINDS.length).toBeGreaterThan(7);
    for (const k of KINDS) {
      for (const part of ["title", "body", "cta"] as const) {
        const key = `perm.${k}.${part}` as keyof typeof enPermission;
        expect(enPermission[key], key).toBeTruthy();
        expect(esPermission[key], key).toBeTruthy();
        expect(esPermission[key], key).not.toBe(enPermission[key]);
      }
    }
  });

  it("FTU-0115: the English words match the sheet's own COPY table word for word (no second English to drift)", () => {
    const src = readFileSync(resolve(process.cwd(), "src/hooks/permissionRationaleCopy.ts"), "utf8");
    for (const [key, value] of Object.entries(enPermission)) {
      if (key === "perm.notNow" || key === "perm.continue") continue;
      expect(src.includes(JSON.stringify(value)), key).toBe(true);
    }
  });

  it("FTU-0115: a Spanish member's location sheet is all Spanish, title, line and both buttons", async () => {
    await spanish();
    const sheet = await openSheet("location");
    const text = sheet.textContent ?? "";
    expect(text).toContain("Ubicación");
    expect(text).toContain(esPermission["perm.location.body"]);
    expect(screen.getByRole("button", { name: "Compartir ubicación" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ahora no" })).toBeTruthy();
    expect(text).not.toMatch(/Not now|Share location|We use your location/);
  });

  it("FTU-0115: the iPhone app's one-button sheet says Continuar in Spanish", async () => {
    await spanish();
    await openSheet("camera", true);
    expect(screen.getByRole("button", { name: "Continuar" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });

  it("FTU-0115: English stays exactly as before", async () => {
    await openSheet("location");
    expect(screen.getByRole("button", { name: "Share location" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not now" })).toBeTruthy();
  });

  it("FTU-0115: the referral card and its answers are in Spanish", async () => {
    expect(Object.keys(esReferral).sort()).toEqual(Object.keys(enReferral).sort());
    await spanish();
    rpc.mockResolvedValue({ data: "no_such_code", error: null });
    render(<EnterReferralCodeCard />);
    expect(await screen.findByText("Código de referido")).toBeTruthy();
    expect(screen.getByText(/Agréguelo en los próximos 7 días/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Código de referido"), { target: { value: "abc123" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));
    await waitFor(() => expect(screen.getByTestId("referral-claim-answer").textContent).toBe(esReferral["referral.no_such_code"]));
    expect(document.body.textContent).not.toMatch(/Referral code|We couldn't find/);
  });
});
