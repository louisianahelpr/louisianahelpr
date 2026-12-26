/**
 * Fix queue 12-03, packet Q1-12, review round: the gaps the reviewer found in FTU-1436 / FTU-1701.
 * A poster's first offer is refused for their ID check (identity_required_to_offer). The fix has four client parts:
 *  (a) Post a job's Review, when a Helpr is named, says so before Continue (as the Hire and Book now sheets already do);
 *  (d) verified straight away after an offer refusal, the ID sheet says to send the offer again (the train's words);
 *  FTU-1701: the Hire sheet keeps its message and answer-by window when the send did not go out, and fills them back in.
 * The return from Stripe and the server halves (verify_reason=post, the verified notice and email) shipped on the train
 * as FTU-0747 / Q4-27 (q4-27-idsheet.test.tsx), so this branch keeps that one version and does not add a second.
 *
 * @mutate src/pages/post-job/CheckoutStepView.tsx |   const posterIdFirst = usePosterIdComesFirst(!!form.offerToHelperId); |   const posterIdFirst = false;
 * @mutate src/components/jobs/InstantBookPanel.tsx |   const posterIdFirst = usePosterIdComesFirst(!!confirm); |   const posterIdFirst = false;
 * @mutate src/components/ResponseDeadlineDialog.tsx |       saveOfferDraft(draftKey, { message, hours }); |       void draftKey;
 * @mutate src/components/job-card/ActivityDialogs.tsx |           draftKey={props.deadlineDialogApp.id} |           draftKey={null}
 * @mutate src/components/ResponseDeadlineDialog.tsx |       if (draftKey && postedJob?.id && posterIdRefused) noteOfferResume | if (false) noteOfferResume
 * @mutate src/components/job-card/activityActions/useResumeOfferAfterId.ts |     if (app) openHire(app); |     void app;
 * @mutate src/components/job-card/activityActions/useResumeOfferAfterId.ts |         if (live) offs.push(m.whenIdentitySheetClosed(() => { if (live) setResume(note); })); |         if (live) setResume(note);
 * @mutate src/components/job-card/activityActions/useResumeOfferAfterId.ts |         if (!live \|\| !hasIdBadge( |         if (!live \|\| !String(
 * @mutate src/components/job-card/useActivityActions.ts |   useResumeOfferAfterId({ postedJobs, | void ({ postedJobs,
 * @mutate src/pages/posts/postedJobs/applicantsPanel/ApplicantIdNote.tsx |       {posterToo ? wordInLang | {false ? wordInLang
 * @mutate src/lib/authSignOut.ts |   clearOfferSessionKeys();\n |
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
  /** InstantBookPanel's reads: the job row, and the Helprs it can book. */
  jobRow: null as Record<string, unknown> | null,
  candidates: [] as Record<string, unknown>[],
  /** How many times a profile row was read (the resume hook's verified check). */
  profileReads: 0,
  /** rpc_instant_book's answer (FTU-0741). */
  bookError: null as { message: string; code?: string } | null,
}));

vi.mock("@/integrations/supabase/client", () => {
  const chainFor = (table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => {
        if (table === "profiles") h.profileReads += 1;
        return { data: table === "jobs" ? h.jobRow : h.idRow, error: null };
      },
    };
    return chain;
  };
  return {
    supabase: {
      from: (table: string) => chainFor(table),
      rpc: async (name: string) => ({ data: name === "instant_book_candidates" ? h.candidates : null, error: name === "rpc_instant_book" ? h.bookError : null }),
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
import { closeIdentityCheck, openIdentityCheck } from "@/lib/identityCheck";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { ResponseDeadlineDialog } from "@/components/ResponseDeadlineDialog";
import { InstantBookPanel } from "@/components/jobs/InstantBookPanel";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { noteOfferResume, readOfferDraft, readOfferResume, saveOfferDraft } from "@/lib/posterIdAtOffer";
import { useResumeOfferAfterId } from "@/components/job-card/activityActions/useResumeOfferAfterId";
import { ApplicantIdNote } from "@/pages/posts/postedJobs/applicantsPanel/ApplicantIdNote";
import { clearOfferSessionKeys } from "@/lib/offerSessionKeys";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import { esJobPoster } from "@/lib/i18n/esJobPoster";
import type { EnrichedApplication, Job } from "@/components/job-card/activityConstants";
import { useState } from "react";
import { enIdentity } from "@/lib/i18n/enIdentity";

const ROOT = resolve(__dirname, "..", "..", "..");
const code = (rel: string) => blankComments(readFileSync(resolve(ROOT, rel), "utf8"));
const LINE = "Your first offer: Stripe checks a photo ID and a selfie before it goes out. It takes about 2 minutes, once.";
const OFFER_BODY = "Your ID check is done. Send your offer again.";
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

function makeForm(over: Record<string, unknown> = {}): ReturnType<typeof usePostJobForm> {
  return {
    setStep: vi.fn(), title: "Mow my lawn", description: "Front and back.", categoryLabel: "Yard work",
    category: "yard_work", imagePreviews: [], streetAddress: "123 Example St", city: "Delcambre", addrState: "LA", zipCode: "70528",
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
  h.jobRow = null;
  h.candidates = [];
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

  it("FTU-1436 (a): the Book now confirm tells an unverified poster about the ID check; a verified poster reads no such line", async () => {
    h.jobRow = { status: "open", helper_id: null, direct_offer_status: null, instant_decline_until: null, payment_status: "held" };
    h.candidates = [{ helper_id: "00000000-0000-0000-0000-000000000001", display_name: "Andre Broussard", avatar_url: null, jobs_done: 5, rating: 4.8, review_count: 5 }];
    const panel = () =>
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter><InstantBookPanel jobId="job-1" /></MemoryRouter>
        </QueryClientProvider>,
      );
    const holdLine = /They have 2 hours to decline\. If they don't, your card is charged and they're hired\./;

    // Unverified, not a test account, ID check on: the confirm's description ends with the first-offer line.
    h.idRow = { idv_status: null, is_seed: false };
    panel();
    fireEvent.click(await screen.findByRole("button", { name: /^Book .* now$/ }));
    const description = await screen.findByText(holdLine);
    await waitFor(() => expect(description.textContent).toContain("Your first offer: Stripe checks a photo ID"));
    expect(description.textContent).toContain(LINE);
    cleanup();

    // Verified: the same confirm, without the line.
    h.idRow = { idv_status: "verified", is_seed: false };
    panel();
    fireEvent.click(await screen.findByRole("button", { name: /^Book .* now$/ }));
    const verified = await screen.findByText(holdLine);
    await settle();
    expect(verified.textContent).not.toContain("Your first offer: Stripe checks a photo ID");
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

  it("FTU-1701: a Hire that did not go out keeps the message and window, and the Hire sheet for that application fills them back in", async () => {
    h.idRow = { idv_status: "verified", is_seed: false };
    const refused = vi.fn(async () => { throw new Error("Verify your ID with Stripe before you send an offer."); });
    const sheet = (onConfirm: (h: number, m?: string) => Promise<void>, draftKey: string | null = "app-1") =>
      render(<MemoryRouter><ResponseDeadlineDialog open helperName="Andre" onConfirm={onConfirm} onClose={vi.fn()} draftKey={draftKey} /></MemoryRouter>);

    sheet(refused);
    // FTU-0260: the message box opens from its link.
    fireEvent.click(screen.getByRole("button", { name: /Add a message/ }));
    fireEvent.change(screen.getByLabelText("Message to Helpr (optional)"), { target: { value: "Gate code is 4412, see you Tuesday." } });
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    await waitFor(() => expect(refused).toHaveBeenCalled());
    // FTU-0741: the ID refusal closes this sheet (the ID sheet is the one thing on screen); the typed words are kept.
    await waitFor(() => expect(readOfferDraft("app-1")).toEqual({ message: "Gate code is 4412, see you Tuesday.", hours: "24" }));
    act(() => closeIdentityCheck());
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
    // FTU-0260: no words kept for this one, so the box stays behind its link.
    expect(screen.queryByLabelText("Message to Helpr (optional)")).toBeNull();
    expect(screen.getByRole("button", { name: /Add a message/ })).toBeTruthy();
    cleanup();

    // A send that goes out clears the draft.
    sheet(sent);
    await screen.findByDisplayValue("Gate code is 4412, see you Tuesday.");
    expect(readOfferDraft("app-1")?.message).toBe("Gate code is 4412, see you Tuesday.");
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    // The send went out, and then the draft is gone (it was there before the tap).
    await waitFor(() => {
      expect(sent).toHaveBeenCalledWith(12, "Gate code is 4412, see you Tuesday.");
      expect(readOfferDraft("app-1")).toBeNull();
    });

    // Over a day old: dropped.
    sessionStorage.setItem("lh.offerDraft.app-1", JSON.stringify({ message: "old", hours: "4", at: Date.now() - 25 * 60 * 60 * 1000 }));
    expect(readOfferDraft("app-1")).toBeNull();

    // The job page's Hire sheet passes the application id.
    expect(code("src/components/job-card/ActivityDialogs.tsx")).toContain("draftKey={props.deadlineDialogApp.id}");
  });
  // FTU-0741 / FTU-0236: the first offer of an unverified poster. The Hire button says the ID comes first, and a refusal
  // for the poster's ID is not a red "Couldn't send:" under the ID sheet: this sheet closes and the ID sheet is the one
  // thing on screen (what was typed is kept and the sheet reopens once verified, FTU-1701). If the ID sheet cannot
  // open, the words stay here so the poster is never left with nothing.
  // @mutate src/components/ResponseDeadlineDialog.tsx |       if (posterIdRefused && (await openPosterIdCheckForRefusalOrWords(err).catch(() => false))) { |       if (false) {
  // @mutate src/components/ResponseDeadlineDialog.tsx | : posterIdFirst ? t("jp.hire.verifyHire", { name: them }) | : posterIdFirst ? t("jp.hire.title", { name: them })
  it("FTU-0741: an unverified poster's Hire says Verify ID and hire; an ID refusal closes the sheet with no red block", async () => {
    h.idRow = { idv_status: null, is_seed: false };
    const onClose = vi.fn();
    const refused = vi.fn(async () => { throw new Error("Verify your ID with Stripe before you send an offer. It takes about 2 minutes, once. Then send it again."); });
    render(<MemoryRouter><IdentityCheckHost /><ResponseDeadlineDialog open helperName="Andre" onConfirm={refused} onClose={onClose} draftKey="app-1" job={{ id: "job-1" }} /></MemoryRouter>);
    const hire = await screen.findByRole("button", { name: "Verify ID and send offer" });
    fireEvent.click(hire);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(screen.queryByText(/Couldn't send/)).toBeNull();
    expect(document.querySelector("[role='alert']")).toBeNull();
    act(() => closeIdentityCheck());
    cleanup();

    // A verified poster: the plain Hire label.
    h.idRow = { idv_status: "verified", is_seed: false };
    render(<MemoryRouter><ResponseDeadlineDialog open helperName="Andre" onConfirm={vi.fn(async () => {})} onClose={vi.fn()} draftKey="app-2" /></MemoryRouter>);
    await settle();
    expect(screen.getByRole("button", { name: "Send offer" })).toBeTruthy();
    cleanup();

    // The ID sheet cannot open (switched off on this page): the words stay in the sheet, which stays open.
    setIdentityCheckOn(false);
    const onClose2 = vi.fn();
    render(<MemoryRouter><ResponseDeadlineDialog open helperName="Andre" onConfirm={refused} onClose={onClose2} draftKey="app-3" /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    await screen.findByText(/Verify your ID with Stripe/);
    expect(onClose2).not.toHaveBeenCalled();
  });

  // @mutate src/components/jobs/InstantBookPanel.tsx |         void openPosterIdCheckFor(e).then((opened) => { if (!opened) setError(posterIdAtOfferCopy()); }); |         void openPosterIdCheckFor(e); setError(posterIdAtOfferCopy());
  it("FTU-0741: Book now refused for the poster's ID opens the ID sheet with no red line under it", async () => {
    h.jobRow = { status: "open", helper_id: null, direct_offer_status: null, instant_decline_until: null, payment_status: "held" };
    h.candidates = [{ helper_id: "00000000-0000-0000-0000-000000000001", display_name: "Andre Broussard", avatar_url: null, jobs_done: 5, rating: 4.8, review_count: 5 }];
    h.idRow = { idv_status: null, is_seed: false };
    h.bookError = { message: "identity_required_to_offer", code: "42501" };
    try {
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter><IdentityCheckHost /><InstantBookPanel jobId="job-1" /></MemoryRouter>
        </QueryClientProvider>,
      );
      fireEvent.click(await screen.findByRole("button", { name: /^Book .* now$/ }));
      await screen.findByText(/They have 2 hours to decline/);
      fireEvent.click(screen.getByRole("button", { name: "Book now" }));
      await screen.findByTestId("identity-check-sheet");
      await settle();
      expect(screen.queryByText(/Verify your ID with Stripe before you send an offer/)).toBeNull();
    } finally {
      h.bookError = null;
      act(() => closeIdentityCheck());
    }
  });

  it("FTU-1701 (1): the applicants list's ID line says the poster verifies too, at the first offer, while the poster's ID is not verified", async () => {
    const both = "Helprs verify their ID with Stripe after they accept, before they head out to your job. You verify yours once, when you send your first offer.";
    expect(enJobPoster["jp.idNoteWithPoster"]).toBe(both);
    expect(esJobPoster["jp.idNoteWithPoster"]).toBe("Los Helprs verifican su identificación con Stripe después de aceptar, antes de salir para su trabajo. Usted verifica la suya una vez, cuando envía su primera oferta.");
    expect(esJobPoster["jp.idNoteHelprs"]).toBe("Los Helprs verifican su identificación con Stripe después de aceptar, antes de salir para su trabajo.");
    h.idRow = { idv_status: null, is_seed: false };
    render(<ApplicantIdNote anyUnverified />);
    expect(await screen.findByText(both)).toBeTruthy();
    cleanup();
    h.idRow = { idv_status: "verified", is_seed: false };
    render(<ApplicantIdNote anyUnverified />);
    await settle();
    expect(screen.getByText("Helprs verify their ID with Stripe after they accept, before they head out to your job.")).toBeTruthy();
    expect(screen.queryByText(both)).toBeNull();
  });

  it("FTU-1701 (2): a Hire refused for the poster's ID notes the application; once verified and the ID sheet is closed, that Hire sheet opens again", async () => {
    // The Hire sheet: a refusal for the poster's ID notes the job and application; any other failure does not.
    const sheet = (onConfirm: () => Promise<void>) =>
      render(<MemoryRouter><ResponseDeadlineDialog open helperName="Andre" onConfirm={onConfirm} onClose={vi.fn()} draftKey="app-1" job={{ id: "job-1" }} /></MemoryRouter>);
    sheet(vi.fn(async () => { throw new Error("That Helpr took another job."); }));
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    await screen.findByText(/took another job/);
    expect(readOfferResume()).toBeNull();
    cleanup();
    sheet(vi.fn(async () => { throw new Error("Verify your ID with Stripe before you send an offer. It takes about 2 minutes, once. Then send it again."); }));
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    await waitFor(() => expect(readOfferResume()).toEqual({ jobId: "job-1", applicationId: "app-1" }));
    act(() => closeIdentityCheck());
    cleanup();

    // The Posted list: opens job-1's applicants, then app-1's Hire sheet, only once verified and the ID sheet closed.
    const JOB = { id: "job-1", title: "Mow my lawn" } as unknown as Job;
    const APP = { id: "app-1", job_id: "job-1", helper_id: "helpr-1", status: "pending" } as unknown as EnrichedApplication;
    const openHire = vi.fn();
    const loaded = vi.fn();
    function PostedList() {
      const [selectedJob, setSelectedJob] = useState<Job | null>(null);
      const [applications, setApplications] = useState<EnrichedApplication[]>([]);
      const [loading, setLoading] = useState(false);
      const loadApplications = async (job: Job) => {
        loaded(job.id);
        setSelectedJob(job);
        setLoading(true);
        setApplications([]);
        await new Promise((r) => setTimeout(r, 5));
        setApplications([APP]);
        setLoading(false);
      };
      useResumeOfferAfterId({ postedJobs: [JOB], selectedJob, applications, applicationsLoading: loading, loadApplications, openHire });
      return null;
    }
    // In the app: the note is written while the Posted list is on screen and the ID sheet is open; not verified yet.
    h.idRow = { idv_status: null, is_seed: false };
    await act(async () => { openIdentityCheck("post"); });
    noteOfferResume({ jobId: "job-1", applicationId: "app-1" });
    const view = render(<MemoryRouter><PostedList /></MemoryRouter>);
    await settle();
    expect(loaded, "not verified yet: nothing opens").not.toHaveBeenCalled();
    // Verified while the ID sheet still shows "You're all set": it waits for the sheet to close.
    h.idRow = { idv_status: "verified", is_seed: false };
    await settle();
    expect(loaded, "the ID sheet is still open").not.toHaveBeenCalled();
    act(() => closeIdentityCheck());
    await waitFor(() => expect(openHire).toHaveBeenCalledWith(APP));
    expect(loaded).toHaveBeenCalledWith("job-1");
    expect(readOfferResume(), "used once").toBeNull();
    view.unmount();

    // On the web: back from Stripe the page loads again with the note and the sheet shows "verified": it waits for
    // the sheet to close, then opens.
    openHire.mockClear();
    noteOfferResume({ jobId: "job-1", applicationId: "app-1" });
    await act(async () => { openIdentityCheck("post"); });
    render(<MemoryRouter><PostedList /></MemoryRouter>);
    await settle();
    await settle();
    expect(openHire, "the verified sheet is still open").not.toHaveBeenCalled();
    act(() => closeIdentityCheck());
    await waitFor(() => expect(openHire).toHaveBeenCalledWith(APP));
    // An unverified poster's note opens nothing.
    cleanup();
    openHire.mockClear();
    loaded.mockClear();
    h.idRow = { idv_status: null, is_seed: false };
    const readsBefore = h.profileReads;
    noteOfferResume({ jobId: "job-1", applicationId: "app-1" });
    render(<MemoryRouter><PostedList /></MemoryRouter>);
    // The check read the profile, and then had time to load the ID code and the applicants (the verified case above
    // opens in this time): an unverified row starts nothing, not even the applicants load.
    await waitFor(() => expect(h.profileReads).toBeGreaterThan(readsBefore));
    for (let i = 0; i < 10; i++) await settle();
    expect(loaded, "an unverified poster: the applicants are not even loaded").not.toHaveBeenCalled();
    expect(openHire).not.toHaveBeenCalled();
    // The Hire sheet it opens is the one that reads the typed words back (draftKey = the application id) ...
    expect(code("src/components/job-card/ActivityDialogs.tsx")).toContain("draftKey={props.deadlineDialogApp.id}");
    // ... and the Posted list wires it to that sheet.
    expect(code("src/components/job-card/useActivityActions.ts")).toContain("useResumeOfferAfterId({ postedJobs, selectedJob, applications, applicationsLoading, loadApplications, openHire: setDeadlineDialogApp });");
  });

  it("FTU-1701 review: sign-out clears the saved offer message and the reopen note; the draft lasts 2 hours", () => {
    saveOfferDraft("app-9", { message: "Call me at 337-555-0101", hours: "24" });
    noteOfferResume({ jobId: "job-9", applicationId: "app-9" });
    sessionStorage.setItem("lh.other", "kept");
    clearOfferSessionKeys();
    expect(readOfferDraft("app-9")).toBeNull();
    expect(readOfferResume()).toBeNull();
    expect(sessionStorage.getItem("lh.other")).toBe("kept");
    expect(code("src/lib/authSignOut.ts")).toMatch(/\n\s*clearOfferSessionKeys\(\);/);
    sessionStorage.setItem("lh.offerDraft.app-9", JSON.stringify({ message: "old", hours: "4", at: Date.now() - 3 * 60 * 60 * 1000 }));
    expect(readOfferDraft("app-9"), "over 2 hours").toBeNull();
  });
});
