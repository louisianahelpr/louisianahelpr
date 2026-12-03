/**
 * Fix queue 12-03, packet Q1-12, review round: the gaps the reviewer found in FTU-1436 / FTU-1701.
 * A poster's first offer is refused for their ID check (identity_required_to_offer). The fix has four client parts:
 *  (a) Post a job's Review, when a Helpr is named, says so before Continue (as the Hire and Book now sheets already do);
 *  (d) back from Stripe (?idv=complete) or verified straight away after an offer refusal, the ID sheet says to send the
 *      offer again, never only "You're all set";
 *  FTU-1701: the Hire sheet keeps its message and answer-by window when the send did not go out, and fills them back in.
 * The server halves (Spanish notice, verified email, the resumed session's reason) are in q1-12.edge.test.ts.
 *
 * @mutate src/pages/post-job/CheckoutStepView.tsx |   const posterIdFirst = usePosterIdComesFirst(!!form.offerToHelperId); |   const posterIdFirst = false;
 * @mutate src/components/identity/IdentityCheckSheet.tsx |     const entryReason: IdentityCheckReason = back && takeIdentityCheckForOffer() ? "post" : "general"; |     const entryReason: IdentityCheckReason = "general";
 * @mutate src/components/identity/IdentityCheckSheet.tsx |               {t(view === "verified" && reason === "post" ? "idv.verified.bodyOffer" : copy!.body)} |               {t(copy!.body)}
 * @mutate src/components/identity/IdentityCheckSheet.tsx |       noteIdentityCheckForOffer(reason === "post"); |       noteIdentityCheckForOffer(false);
 * @mutate src/components/ResponseDeadlineDialog.tsx |       saveOfferDraft(draftKey, { message, hours }); |       void draftKey;
 * @mutate src/components/job-card/ActivityDialogs.tsx |           draftKey={props.deadlineDialogApp.id} |           draftKey={null}
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

const h = vi.hoisted(() => ({
  idRow: { idv_status: null, is_seed: false } as { idv_status: string | null; is_seed: boolean } | null,
  profile: { idv_status: "verified" as string | null },
  invoke: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => ({ data: h.idRow, error: null }),
  };
  return {
    supabase: {
      from: () => chain,
      rpc: async () => ({ data: null, error: null }),
      functions: { invoke: (...a: unknown[]) => h.invoke(...a) },
      auth: {
        getSession: async () => ({ data: { session: { user: { id: "poster-1" } } } }),
        getUser: async () => ({ data: { user: { id: "poster-1" } } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
    },
  };
});
const stable = { user: { id: "poster-1" }, refresh: async () => {} };
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: stable.user, profile: h.profile, refresh: stable.refresh, loading: false }),
}));
vi.mock("@/hooks/useIdentityCheckOn", () => ({ useIdentityCheckOn: () => true, useIdentityCheckStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => {}) }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useStripeSalesTax", () => ({ useStripeSalesTax: () => ({ salesTax: 0, loading: false, jurisdiction: null }) }));

import { CheckoutStepView } from "@/pages/post-job/CheckoutStepView";
import type { usePostJobForm } from "@/pages/post-job/usePostJobForm";
import { IdentityCheckHost } from "@/components/identity/IdentityCheckSheet";
import { closeIdentityCheck, noteIdentityCheckForOffer, openIdentityCheck, takeIdentityCheckForOffer } from "@/lib/identityCheck";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { ResponseDeadlineDialog } from "@/components/ResponseDeadlineDialog";
import { readOfferDraft, saveOfferDraft } from "@/lib/posterIdAtOffer";
import { enIdentity } from "@/lib/i18n/enIdentity";
import { esIdentity } from "@/lib/i18n/esIdentity";

const ROOT = resolve(__dirname, "..", "..", "..");
const code = (rel: string) => blankComments(readFileSync(resolve(ROOT, rel), "utf8"));
const LINE = "Your first offer: Stripe checks a photo ID and a selfie before it goes out. It takes about 2 minutes, once.";
const OFFER_BODY = "You're all set. If you were sending an offer, send it again now.";
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

function makeForm(over: Record<string, unknown> = {}): ReturnType<typeof usePostJobForm> {
  return {
    setStep: vi.fn(), title: "Mow my lawn", description: "Front and back.", categoryLabel: "Yard work",
    category: "yard_work", imagePreviews: [], streetAddress: "314 Lynn St", city: "Delcambre", addrState: "LA", zipCode: "70528",
    dateNeeded: "2026-12-10", startTime: "09:00", estimatedHours: "", isFlexibleSchedule: false, specialRequirements: "",
    isRecurring: false, recurrenceInterval: "", recurrenceEndDate: "", recurrenceDays: [], recurrenceWeeks: 0,
    isGroupJob: false, helpersNeeded: "2", isUrgent: false, urgentFeeNum: 0, budgetNum: 40, helprActivity: null,
    customerFeeAmount: 0, onboardingFeeAmount: 0, totalCharge: 40, hasGift: false, giftAppliedAmount: 0, giftCreditAmount: 0,
    giftLoading: false, giftUnavailable: false, confirmed: false, setConfirmed: vi.fn(), saveCardForFuture: false,
    setSaveCardForFuture: vi.fn(), saving: false, redirecting: false, uploading: false, uploadProgress: null,
    handleSubmit: vi.fn(), parish: "Vermilion", offerToHelperId: null, offerToHelperName: "",
    ...over,
  } as unknown as ReturnType<typeof usePostJobForm>;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  sessionStorage.clear();
  setIdentityCheckOn(true);
});
afterEach(() => {
  act(() => closeIdentityCheck());
  cleanup();
  vi.restoreAllMocks();
  setIdentityCheckOn(false);
  h.idRow = { idv_status: null, is_seed: false };
  h.profile = { idv_status: "verified" };
  sessionStorage.clear();
});

describe("Q1-12 review round: FTU-1436 / FTU-1701", () => {
  it("FTU-1436 (a): Post a job's Review, with a Helpr named, tells an unverified poster about the ID check above the confirm box", async () => {
    h.idRow = { idv_status: null, is_seed: false };
    const { container } = render(<CheckoutStepView form={makeForm({ offerToHelperId: "helpr-9", offerToHelperName: "Andre B" })} />);
    const line = await screen.findByText(LINE);
    expect(line.hasAttribute("data-offer-poster-id-first")).toBe(true);
    // Above the confirm box and the button, so it is read before Continue.
    const confirm = container.querySelector('label[for="confirm-details"]')!;
    expect(line.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();

    // No Helpr named: an open post is not an offer, so no line.
    render(<CheckoutStepView form={makeForm()} />);
    await settle();
    expect(screen.queryByText(LINE)).toBeNull();
    cleanup();

    // Verified, or a test account: no line.
    h.idRow = { idv_status: "verified", is_seed: false };
    render(<CheckoutStepView form={makeForm({ offerToHelperId: "helpr-9" })} />);
    await settle();
    expect(screen.queryByText(LINE)).toBeNull();
    cleanup();

    // ID check switched off: no line.
    setIdentityCheckOn(false);
    h.idRow = { idv_status: null, is_seed: false };
    render(<CheckoutStepView form={makeForm({ offerToHelperId: "helpr-9" })} />);
    await settle();
    expect(screen.queryByText(LINE)).toBeNull();
  });

  it("FTU-1436 (d): back from Stripe after an offer refusal, the verified sheet says to send the offer again; any other return keeps 'You're all set'", async () => {
    expect(enIdentity["idv.verified.bodyOffer"]).toBe(OFFER_BODY);
    expect(esIdentity["idv.verified.bodyOffer"]).toBe("Ya está listo. Si estaba enviando una oferta, envíela de nuevo ahora.");

    // The sheet noted, when it sent the poster to Stripe, that it opened for an offer.
    noteIdentityCheckForOffer(true);
    render(<MemoryRouter initialEntries={["/jobs?tab=posted&idv=complete"]}><IdentityCheckHost /></MemoryRouter>);
    const sheet = await screen.findByTestId("identity-check-sheet");
    expect(sheet.getAttribute("data-view")).toBe("verified");
    expect(screen.getByText(OFFER_BODY)).toBeTruthy();
    expect(screen.queryByText(enIdentity["idv.verified.body"])).toBeNull();
    // Read once: the note is gone.
    expect(sessionStorage.getItem("lh.idv.forOffer")).toBeNull();
    act(() => closeIdentityCheck());
    cleanup();

    // A return from a check that did not start at an offer: the general words, unchanged.
    render(<MemoryRouter initialEntries={["/home?idv=complete"]}><IdentityCheckHost /></MemoryRouter>);
    await screen.findByTestId("identity-check-sheet");
    expect(screen.getByText(enIdentity["idv.verified.body"])).toBeTruthy();
    expect(screen.queryByText(OFFER_BODY)).toBeNull();
  });

  it("FTU-1436 (d): verified already when an offer is refused (sheet opened for 'post'), it says to send the offer again", async () => {
    render(<MemoryRouter initialEntries={["/jobs"]}><IdentityCheckHost /></MemoryRouter>);
    await act(async () => { openIdentityCheck("post"); });
    expect((await screen.findByTestId("identity-check-sheet")).getAttribute("data-view")).toBe("verified");
    expect(screen.getByText(OFFER_BODY)).toBeTruthy();
    act(() => closeIdentityCheck());
    await act(async () => { openIdentityCheck("general"); });
    expect(await screen.findByText(enIdentity["idv.verified.body"])).toBeTruthy();
  });

  it("FTU-1436 (d): Verify for an offer notes it before leaving for Stripe; a general check clears the note; the note expires", async () => {
    h.profile = { idv_status: null };
    h.invoke.mockResolvedValue({ data: { url: "https://verify.stripe.com/vs_1" }, error: null });
    render(<MemoryRouter initialEntries={["/jobs"]}><IdentityCheckHost /></MemoryRouter>);
    await act(async () => { openIdentityCheck("post"); });
    fireEvent.click(await screen.findByTestId("identity-check-primary"));
    await waitFor(() => expect(h.invoke).toHaveBeenCalled());
    expect(h.invoke.mock.calls[0][1]).toMatchObject({ body: { reason: "post" } });
    expect(sessionStorage.getItem("lh.idv.forOffer")).toMatch(/^\d+$/);

    act(() => closeIdentityCheck());
    await act(async () => { openIdentityCheck("general"); });
    fireEvent.click(await screen.findByTestId("identity-check-primary"));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledTimes(2));
    expect(sessionStorage.getItem("lh.idv.forOffer")).toBeNull();

    // Over 2 hours old: not an offer any more.
    sessionStorage.setItem("lh.idv.forOffer", String(Date.now() - 3 * 60 * 60 * 1000));
    expect(takeIdentityCheckForOffer()).toBe(false);
    noteIdentityCheckForOffer(true);
    expect(takeIdentityCheckForOffer()).toBe(true);
    expect(takeIdentityCheckForOffer()).toBe(false);
  });

  it("FTU-1701: a Hire that did not go out keeps the message and window, and the Hire sheet for that application fills them back in", async () => {
    h.idRow = { idv_status: "verified", is_seed: false };
    const refused = vi.fn(async () => { throw new Error("Verify your ID with Stripe before you send an offer."); });
    const sheet = (onConfirm: (h: number, m?: string) => Promise<void>, draftKey: string | null = "app-1") =>
      render(<MemoryRouter><ResponseDeadlineDialog open helperName="Andre" onConfirm={onConfirm} onClose={vi.fn()} draftKey={draftKey} /></MemoryRouter>);

    sheet(refused);
    fireEvent.change(screen.getByLabelText("Message to Helpr (optional)"), { target: { value: "Gate code is 4412, see you Tuesday." } });
    fireEvent.click(screen.getByRole("button", { name: "Hire Andre" }));
    await waitFor(() => expect(refused).toHaveBeenCalled());
    await screen.findByText(/Verify your ID with Stripe/);
    expect(readOfferDraft("app-1")).toEqual({ message: "Gate code is 4412, see you Tuesday.", hours: "24" });
    cleanup();

    // Back from Stripe (the page reloaded): the window they picked and their words are there again.
    saveOfferDraft("app-1", { message: "Gate code is 4412, see you Tuesday.", hours: "12" });
    const sent = vi.fn(async () => {});
    sheet(sent);
    expect(await screen.findByDisplayValue("Gate code is 4412, see you Tuesday.")).toBeTruthy();
    expect(screen.getByLabelText("Response deadline").textContent).toContain("12 hours");
    // Another application's sheet does not get them.
    cleanup();
    sheet(sent, "app-2");
    await settle();
    expect((screen.getByLabelText("Message to Helpr (optional)") as HTMLTextAreaElement).value).toBe("");
    cleanup();

    // A send that goes out clears the draft.
    sheet(sent);
    await screen.findByDisplayValue("Gate code is 4412, see you Tuesday.");
    fireEvent.click(screen.getByRole("button", { name: "Hire Andre" }));
    await waitFor(() => expect(sent).toHaveBeenCalledWith(12, "Gate code is 4412, see you Tuesday."));
    await waitFor(() => expect(readOfferDraft("app-1")).toBeNull());

    // Over a day old: dropped.
    sessionStorage.setItem("lh.offerDraft.app-1", JSON.stringify({ message: "old", hours: "4", at: Date.now() - 25 * 60 * 60 * 1000 }));
    expect(readOfferDraft("app-1")).toBeNull();

    // The job page's Hire sheet passes the application id.
    expect(code("src/components/job-card/ActivityDialogs.tsx")).toContain("draftKey={props.deadlineDialogApp.id}");
  });
});
