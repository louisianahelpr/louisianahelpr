/**
 * HOM-03, HOM-24, HOM-33 (homes audit 12-27): in an emergency "I'm safe. Tell my landlord now" told nobody. That one tap
 * now sends the alert, the screen says only what really went out, a failure says the landlord was NOT told, and the
 * safety steps are in Spanish. The server half (every channel, any hour, who may) is the PGlite proof
 * src/test/pglite/homesAudit1227.pglite.mjs, section HOM-03.
 *
 * @mutate src/components/rentals/MaintenanceRequestForm.tsx | onClick={() => tell.mutate()}> | onClick={() => setDetails(EMPTY_DETAILS)}>
 * @mutate src/components/rentals/MaintenanceRequestForm.tsx |           {tell.isError && ( |           {false && (
 * @mutate src/components/rentals/EmergencyReport.tsx |   const reached = told === null \|\| told.phone \|\| told.email; |   const reached = told === null \|\| told.app \|\| told.phone \|\| told.email;
 * @mutate src/components/rentals/EmergencyReport.tsx | told.email ? t("hm.em.way.email") : ""] | t("hm.em.way.email")]
 * @mutate src/lib/rentals/copy.ts | EMERGENCY_STEPS.map((s, i) => wordInLang(`hm.em.s${i + 1}`, s)) | EMERGENCY_STEPS.map((s) => s)
 * @mutate supabase/functions/send-push-notification/index.ts |     const inQuiet = payload.must_reach !== true && payload.after_quiet_hours !== true && isInQuietHours( |     const inQuiet = isInQuietHours(
 * @mutate supabase/functions/send-notification-email/index.ts |     const sendAnyway = mustReach \|\| (heldBack |     const sendAnyway = (heldBack
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({ reportEmergency: vi.fn(), addRequestDetails: vi.fn(), fileRequest: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/rentals/api", () => api);
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), toasts) }));

import { MaintenanceRequestForm } from "@/components/rentals/MaintenanceRequestForm";
import { RentalsCopyError } from "@/lib/rentals/copy";
import { RENTALS_ERROR_COPY } from "@/lib/rentals/errorCopy";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { esHomes } from "@/lib/i18n/esHomes";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { blankComments } from "../helpers/blankNonCode";

const TELL = /I'm safe\. Tell my landlord now/;
const onFiled = vi.fn();
function openEmergency() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MaintenanceRequestForm tenancyId="t1" uid="u1" onFiled={onFiled} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Request a repair|Pedir una reparación/ }));
  fireEvent.click(screen.getAllByRole("radio")[0]);
}
const told = (v: object) => ({ requestId: "r1", told: { at: "2026-12-28T09:12:00Z", app: true, phone: true, email: true, ...v } });

beforeEach(() => {
  vi.clearAllMocks();
  api.reportEmergency.mockResolvedValue(told({}));
  api.addRequestDetails.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("HOM-03: the emergency tap is the alert", () => {
  it("one tap tells the landlord with nothing typed, and says when and how", async () => {
    openEmergency();
    fireEvent.click(screen.getByRole("button", { name: TELL }));
    await waitFor(() => expect(api.reportEmergency).toHaveBeenCalledWith("u1", "t1", ""));
    const card = await screen.findByTestId("emergency-told");
    expect(card.textContent).toContain("Your landlord was told at 3:12 AM");
    expect(card.textContent).toContain("in the app, to their phone and by email");
    expect(card.textContent).toContain("We can't tell if they've read it yet");
    expect(onFiled).toHaveBeenCalled();
  });

  it.each([["phone", "We sent it in the app and by email."], ["email", "We sent it in the app and to their phone."]])("claims only the ways that really went out: no %s", async (not, words) => {
    api.reportEmergency.mockResolvedValue(told({ [not]: false }));
    openEmergency();
    fireEvent.click(screen.getByRole("button", { name: TELL }));
    const card = await screen.findByTestId("emergency-told");
    expect(card.textContent).toContain(words);
    expect(card.textContent).not.toContain(not);
  });

  it.each([["nothing", false], ["only the notice inside the app", true]])("%s went out: says so and to call, never 'told'", async (_n, app) => {
    api.reportEmergency.mockResolvedValue(told({ app, phone: false, email: false }));
    openEmergency();
    fireEvent.click(screen.getByRole("button", { name: TELL }));
    expect((await screen.findByTestId("emergency-not-reached")).textContent).toMatch(/couldn't reach your landlord.*no phone alert or email went out\. Call your landlord now/);
    expect(screen.queryByTestId("emergency-told")).toBeNull();
  });

  it("a refused or lost tap says the landlord was not told, and the button is still there", async () => {
    api.reportEmergency.mockRejectedValue(new RentalsCopyError(RENTALS_ERROR_COPY.tenancy_not_found, { message: "tenancy_not_found" }));
    openEmergency();
    fireEvent.click(screen.getByRole("button", { name: TELL }));
    expect((await screen.findByTestId("emergency-not-sent")).textContent).toMatch(/^Your landlord was not told\..*call your landlord yourself/);
    expect(screen.getByRole("button", { name: TELL })).toBeTruthy();
  });

  it("the details follow on the same request, and the landlord's copy is confirmed out loud (HOM-24)", async () => {
    openEmergency();
    fireEvent.click(screen.getByRole("button", { name: TELL }));
    await screen.findByTestId("emergency-told");
    fireEvent.change(screen.getByLabelText("What's wrong?"), { target: { value: "plumbing" } });
    fireEvent.change(screen.getByLabelText("Describe the problem"), { target: { value: "Water all over the kitchen" } });
    fireEvent.click(screen.getByRole("button", { name: "Send the details" }));
    await waitFor(() => expect(api.addRequestDetails).toHaveBeenCalledTimes(1));
    expect(api.addRequestDetails.mock.calls[0].slice(0, 2)).toEqual(["u1", "r1"]);
    expect(api.addRequestDetails.mock.calls[0][2]).toMatchObject({ category: "plumbing", description: "Water all over the kitchen" });
    expect(api.fileRequest).not.toHaveBeenCalled();
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith("Your landlord has the details.", undefined));
  });

  it("HOM-33: in Spanish the safety steps, the button and what happened are Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    openEmergency();
    const steps = screen.getByRole("alert").textContent ?? "";
    for (const k of ["hm.em.title", "hm.em.s1", "hm.em.s2", "hm.em.s3", "hm.em.s4", "hm.em.s5"] as const) expect(steps, k).toContain(esHomes[k]);
    expect(steps).not.toMatch(/Stay safe|landlord|danger/);
    fireEvent.click(screen.getByRole("button", { name: esHomes["hm.em.tell"] }));
    expect((await screen.findByTestId("emergency-told")).textContent).toMatch(/Avisamos a su arrendador.*en la aplicación, a su teléfono y por correo/);
    expect(noticeInSpanish("Your tenant at Oak Street reported an emergency. Open it now and answer them.")).toBe("Su inquilino en Oak Street reportó una emergencia. Ábrala ahora y respóndale.");
  });
});

describe("HOM-03: the senders pass quiet hours and the switches only for must_reach", () => {
  const src = (f: string) => blankComments(readFileSync(`supabase/functions/${f}/index.ts`, "utf8")).replace(/\s+/g, " ");
  it("the push", () => {
    expect(src("send-push-notification").length).toBeGreaterThan(5000);
    expect(src("send-push-notification")).toContain("const inQuiet = payload.must_reach !== true && payload.after_quiet_hours !== true && isInQuietHours(");
  });
  it("the email, and a bounced address is still checked after it", () => {
    const s = src("send-notification-email");
    const at = s.indexOf("const sendAnyway = mustReach ||");
    expect(at).toBeGreaterThan(0);
    expect(s.indexOf("from('suppressed_emails')")).toBeGreaterThan(at);
  });
});
