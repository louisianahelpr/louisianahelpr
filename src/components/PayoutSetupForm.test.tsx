import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { PayoutSetupForm } from "./PayoutSetupForm";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";

/**
 * THE FOUR BIOMETRIC GATES IN FRONT OF "WHERE THIS HELPR GETS PAID".
 *
 * `requireBiometric()` opens with `if (!isNativePlatform) return true;`, so the
 * real module passes unconditionally under vitest. A test that imports it
 * cannot observe the gate at all: all four Face ID confirmations standing
 * between a merely-unlocked phone and the destination bank account for every
 * future payout could be deleted and the suite would stay green. That shipped
 * twice already, both times in front of an account-takeover primitive.
 *
 * So the gate is mocked with a handle the tests drive. It defaults to `true` in
 * `beforeEach` — a mock PINNED to `true` is the opposite of coverage, it
 * removes the gate from the test's world so the surrounding assertions pass —
 * and each refusal case drives it `false` and asserts THE ACTION DID NOT
 * HAPPEN.
 *
 * What each of the four protects, all via `stripe-connect`:
 *
 *   onboard            → a live Connect onboarding session, where the payout
 *                        bank account is set. Highest-value target in the app.
 *   dashboard          → an already-authenticated Express login link, where
 *                        external accounts can be added/swapped/made default.
 *   delete_payout_method → irreversibly removes a payout destination.
 *   reset              → DELETES the connected account and every method on it.
 *
 * `status` and `list_payout_methods` are READS that run on mount, before any
 * gate exists to pass, so they are excluded from the counters below rather
 * than being allowed to mask a write.
 */
const requireBiometricMock = vi.fn<(reason: string, options?: unknown) => Promise<boolean>>();
// Payout setup OPEN here (owner pause of 2026-10-23 is the `payout_setup` switch):
// this file tests the setup flow itself; the paused state is
// src/components/payouts/payoutSetupPaused.test.tsx.
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
// The payout line names only the sections whose switch is on for the viewer
// (audit 2026-10-28 P4-1); each START case sets the switches it means.
let featuresOn: Record<string, boolean> = {};
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => featuresOn[k] === true }));
vi.mock("@/lib/biometricGate", () => ({
  requireBiometric: (...args: unknown[]) =>
    (requireBiometricMock as unknown as (...a: unknown[]) => Promise<boolean>)(...args),
}));

const invokeMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    auth: { getUser: async () => ({ data: { user: { id: "helper-1" } }, error: null }) },
  },
}));

let statusFixture: Record<string, unknown> | null = null;
let methodsFixture: Record<string, unknown>[] = [];
vi.mock("@/lib/payoutSetupQueries", () => ({
  fetchPayoutStatus: async () => statusFixture,
  fetchPayoutMethods: async () => methodsFixture,
  payoutStatusQueryOptions: {},
  payoutMethodsQueryOptions: {},
}));

vi.mock("@/hooks/useAuthReady", () => ({
  useAuthReady: () => ({ user: { id: "helper-1" }, ready: true, session: null }),
}));

// FTU-0671: open payout failures drive the Stripe button's words. Empty unless a case sets one.
let openFailures: { id: string }[] = [];
vi.mock("@/components/money/payoutProblems", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/money/payoutProblems")>()),
  useOpenPayoutFailures: () => ({ data: openFailures }),
}));

const openExternalUrlMock = vi.fn();
vi.mock("@/lib/openExternalUrl", () => ({
  openExternalUrl: (...args: unknown[]) => openExternalUrlMock(...args),
}));

vi.mock("@/lib/authRedirects", () => ({
  getPublicReturnUrl: () => "https://louisianahelpr.com/profile",
  getPublicSiteUrl: () => "https://louisianahelpr.com",
}));

const trackMock = vi.fn();
vi.mock("@/lib/analytics", () => ({
  track: (...args: unknown[]) => trackMock(...args),
  AhaEvent: {
    PayoutSetupStarted: "payout_setup_started",
    PayoutSetupCompleted: "payout_setup_completed",
  },
}));

vi.mock("@/lib/ppoAttribution", () => ({ ppoTrackingProps: () => ({}) }));

vi.mock("@/lib/safeStorage", () => ({
  safeStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: (...a: unknown[]) => toastError(...a),
    success: (...a: unknown[]) => toastSuccess(...a),
    warning: (...a: unknown[]) => toastError(...a),
  }),
}));

vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(),
  hapticMedium: vi.fn(),
  hapticHeavy: vi.fn(),
  hapticSuccess: vi.fn(),
  hapticWarning: vi.fn(),
  hapticError: vi.fn(),
}));

/** Every `stripe-connect` call that CHANGES something. Reads are excluded. */
const READ_ACTIONS = new Set(["status", "list_payout_methods"]);
const writeCalls = (action?: string) =>
  invokeMock.mock.calls.filter(([fn, opts]) => {
    if (fn !== "stripe-connect") return false;
    const a = (opts as { body?: { action?: string } } | undefined)?.body?.action;
    if (!a || READ_ACTIONS.has(a)) return false;
    return action ? a === action : true;
  });

/** Let every microtask + timer the handler could still have queued drain. */
async function drain() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const CONNECTED_INCOMPLETE = {
  connected: true,
  details_submitted: false,
  payouts_enabled: false,
  transfers_status: "pending",
  requirements: ["individual.id_number"],
};

const FULLY_ONBOARDED = {
  connected: true,
  details_submitted: true,
  payouts_enabled: true,
  transfers_status: "active",
  requirements: [],
};

const TWO_METHODS = [
  { id: "ba_1", type: "bank_account", last4: "6789", bank_name: "Chase", brand: null, default_for_currency: true },
  { id: "ba_2", type: "bank_account", last4: "4321", bank_name: "Capital One", brand: null, default_for_currency: false },
];

function renderForm() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <PayoutSetupForm />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue({ data: { url: "https://connect.stripe.com/setup/x" }, error: null });
  openExternalUrlMock.mockReset();
  openExternalUrlMock.mockResolvedValue(undefined);
  trackMock.mockReset();
  toastError.mockReset();
  toastSuccess.mockReset();
  requireBiometricMock.mockReset();
  // Default PASS: every other case below must read exactly as it would with
  // no gate in the component at all.
  requireBiometricMock.mockResolvedValue(true);
  statusFixture = CONNECTED_INCOMPLETE;
  methodsFixture = [];
  featuresOn = {};
});

describe("PayoutSetupForm — the gate on starting/continuing Stripe onboarding", () => {
  it("a passed confirmation opens the onboarding link once", async () => {
    renderForm();
    const btn = await screen.findByRole("button", { name: /Finish payout setup/ });
    fireEvent.click(btn);

    await waitFor(() => expect(writeCalls("update_onboarding")).toHaveLength(1));
    expect(requireBiometricMock).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(openExternalUrlMock).toHaveBeenCalledTimes(1));
  });

  it("a refused prompt hands out NO onboarding link — no invoke, no funnel event", async () => {
    requireBiometricMock.mockResolvedValue(false);
    renderForm();
    const btn = await screen.findByRole("button", { name: /Finish payout setup/ });
    fireEvent.click(btn);

    // Wait for the GATE to have resolved, then drain. Asserting the absence
    // the instant the click returns would pass with the guard deleted, because
    // the invoke is a tick further along.
    await waitFor(() => expect(requireBiometricMock).toHaveBeenCalledTimes(1));
    await drain();

    // THE ACTION DID NOT HAPPEN.
    expect(writeCalls()).toHaveLength(0);
    expect(openExternalUrlMock).not.toHaveBeenCalled();
    // The gate runs BEFORE track() on purpose: a helper who failed the prompt
    // never started onboarding, so the funnel must not record that they did.
    expect(trackMock).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    // …and the button is still offering the action, not stuck on its
    // in-flight label. A refusal must leave the screen usable.
    expect(screen.getByRole("button", { name: /Finish payout setup/ })).toBeEnabled();
    expect(screen.queryByText(/Redirecting to Stripe/)).not.toBeInTheDocument();
  });

  it("the OS prompt names the payout account, not a generic 'confirm'", async () => {
    // A vague reason string on the sheet is how people learn to approve every
    // prompt without reading it.
    renderForm();
    fireEvent.click(await screen.findByRole("button", { name: /Finish payout setup/ }));
    await waitFor(() => expect(requireBiometricMock).toHaveBeenCalled());
    expect(String(requireBiometricMock.mock.calls[0][0])).toMatch(/payout account/i);
  });

  // FTUD-282 (12-11): adding a FIRST bank is not "changes to your payout account".
  it("FTUD-282: with no account yet, the prompt says it is to add your bank", async () => {
    statusFixture = { connected: false, details_submitted: false, payouts_enabled: false, requirements: [] };
    renderForm();
    fireEvent.click(await screen.findByRole("button", { name: /Set up payouts/ }));
    await waitFor(() => expect(requireBiometricMock).toHaveBeenCalled());
    expect(String(requireBiometricMock.mock.calls[0][0])).toBe("Confirm it's you to add your bank");
  });
});

describe("PayoutSetupForm — the gate on the Stripe dashboard login link", () => {
  beforeEach(() => {
    statusFixture = FULLY_ONBOARDED;
    methodsFixture = TWO_METHODS;
  });

  it("a passed confirmation opens the dashboard once", async () => {
    renderForm();
    fireEvent.click(await screen.findByRole("button", { name: /Manage payouts on Stripe/ }));
    await waitFor(() => expect(writeCalls("dashboard")).toHaveLength(1));
    await waitFor(() => expect(openExternalUrlMock).toHaveBeenCalledTimes(1));
  });

  it("FTU-0671: with an open payout failure the button reads Fix your bank on Stripe and still opens the dashboard", async () => {
    openFailures = [{ id: "f1" }];
    try {
      renderForm();
      fireEvent.click(await screen.findByRole("button", { name: /Fix your bank on Stripe/ }));
      expect(screen.queryByRole("button", { name: /Manage payouts on Stripe/ })).toBeNull();
      await waitFor(() => expect(writeCalls("dashboard")).toHaveLength(1));
    } finally {
      openFailures = [];
    }
  });

  it("a refused prompt issues NO Express login link", async () => {
    requireBiometricMock.mockResolvedValue(false);
    renderForm();
    const btn = await screen.findByRole("button", { name: /Manage payouts on Stripe/ });
    fireEvent.click(btn);

    await waitFor(() => expect(requireBiometricMock).toHaveBeenCalledTimes(1));
    await drain();

    // A `dashboard` link is a one-click authenticated session into Connect —
    // the request must never leave the device on a refusal.
    expect(writeCalls()).toHaveLength(0);
    expect(openExternalUrlMock).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Manage payouts on Stripe/ })).toBeEnabled();
  });
});

describe("JOB-330: a failed setup tap re-reads the payout status", () => {
  it("after the server clears a dead account, the next screen offers Set up payouts (not a stale update_onboarding)", async () => {
    statusFixture = CONNECTED_INCOMPLETE;
    methodsFixture = [];
    invokeMock.mockResolvedValue({ data: { error: "Your previous payout account is no longer valid. Tap Set up payouts on You › Money to start a fresh one." }, error: null });
    renderForm();
    // FTU-0339 (ftu train): the buttons say Finish payout setup / Set up payouts.
    const btn = await screen.findByRole("button", { name: /Finish payout setup/ });
    statusFixture = { connected: false, details_submitted: false, payouts_enabled: false, requirements: [] };
    fireEvent.click(btn);
    expect(await screen.findByRole("button", { name: /Set up payouts/ })).toBeInTheDocument();
  });
});

describe("JOB-349: a blocked payout account", () => {
  it("shows the real sentence with Help, and no Retry or setup button", async () => {
    statusFixture = { connected: false, details_submitted: false, payouts_enabled: false, requirements: [], blocked: true };
    methodsFixture = [];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter><PayoutSetupForm /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText("This payout account can't be used")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get help" })).toHaveAttribute("href", "/help");
    expect(screen.queryByRole("button", { name: /Retry/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Set up payouts/ })).toBeNull();
    expect(document.body.textContent).not.toMatch(/couldn't reach Stripe/);
  });
});

describe("JOB-329: no Remove button on a payout method (Express banks change on Stripe)", () => {
  beforeEach(() => {
    statusFixture = FULLY_ONBOARDED;
    methodsFixture = TWO_METHODS;
  });

  it("each bank row is read-only, and the card says where to change it", async () => {
    renderForm();
    await screen.findByText(/Chase ····6789/);
    const rows = [...document.querySelectorAll("div.rounded-ds-sm.liquid-glass")];
    expect(rows.length).toBe(2);
    for (const row of rows) expect(row.querySelector("button")).toBeNull();
    expect(screen.queryByRole("button", { name: /Remove payout method/ })).toBeNull();
    expect(document.body.textContent).toContain("To change or remove a bank, tap Manage payouts on Stripe.");
    expect(screen.getByRole("button", { name: /Manage payouts on Stripe/ })).toBeInTheDocument();
    await drain();
    expect(writeCalls("delete_payout_method")).toHaveLength(0);
  });
});

describe("PayoutSetupForm — the gate on resetting the whole payout account", () => {
  /** Click through the existing confirm dialog to reach the gated handler. */
  async function confirmReset() {
    renderForm();
    fireEvent.click(await screen.findByRole("button", { name: /Having issues\? Reset & start fresh/ }));
    const primary = await screen.findByRole("button", { name: "Reset and start over" });
    fireEvent.click(primary);
  }

  it("a passed confirmation resets once", async () => {
    await confirmReset();
    await waitFor(() => expect(writeCalls("reset")).toHaveLength(1));
    expect(requireBiometricMock).toHaveBeenCalledTimes(1);
  });

  it("a refused prompt deletes no connected account", async () => {
    requireBiometricMock.mockResolvedValue(false);
    await confirmReset();

    await waitFor(() => expect(requireBiometricMock).toHaveBeenCalledTimes(1));
    await drain();

    // `reset` is strictly more destructive than delete_payout_method — it
    // deletes the connected account AND every method on it.
    expect(writeCalls()).toHaveLength(0);
    expect(openExternalUrlMock).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    // The entry point is still there and not stuck on "Resetting…".
    expect(await screen.findByRole("button", { name: /Having issues\? Reset & start fresh/ })).toBeEnabled();
    expect(screen.queryByText(/Resetting…/)).not.toBeInTheDocument();
  });

  // @mutate src/components/PayoutSetupForm.tsx |         if (body?.code === "reset_limit") { |         if (body?.code === "reset_limit_off") {
  it("JOB-345 (Q4-71 review): the reset cap's 429 reads in Spanish for a Spanish member, the server's English otherwise", async () => {
    const serverSrc = readFileSync(resolve(__dirname, "../../supabase/functions/stripe-connect/index.ts"), "utf8");
    const english = enMoneyPages["mny.ps.resetLimit"];
    // The dictionary's English is the server's sentence word for word.
    expect(serverSrc).toContain(`JSON.stringify({ error: "${english}", code: "reset_limit" })`);
    const limited = () => ({
      data: null,
      error: { message: "Edge Function returned a non-2xx status code", context: new Response(JSON.stringify({ error: english, code: "reset_limit" }), { status: 429 }) },
    });
    invokeMock.mockImplementation(async (_fn: string, opts: { body?: { action?: string } }) =>
      opts?.body?.action === "reset" ? limited() : { data: { url: "https://connect.stripe.com/setup/x" }, error: null });
    try {
      setLang("es");
      await ensureLangLoaded();
      renderForm();
      fireEvent.click(await screen.findByRole("button", { name: esMoneyPages["mny.ps.resetLink"] }));
      fireEvent.click(await screen.findByRole("button", { name: esMoneyPages["mny.ps.resetGo"] }));
      await waitFor(() => expect(toastError).toHaveBeenCalledWith(esMoneyPages["mny.ps.resetLimit"]));
      expect(esMoneyPages["mny.ps.resetLimit"]).not.toBe(english);
      cleanup();
      __resetLangForTests();
      toastError.mockReset();
      await confirmReset();
      await waitFor(() => expect(toastError).toHaveBeenCalledWith(english));
    } finally {
      __resetLangForTests();
    }
  });
});

/*
 * THREE GATES, THREE MUTATIONS (JOB-329 removed the remove-method gate) — one per `if (!ok) return;`, because a single
 * registration would leave the other two deletable with this file green.
 * Each is anchored on the line that FOLLOWS the guard so the four otherwise
 * identical `if (!ok) return;` lines stay individually addressable.
 *
 * The real module returns true on web, so only the mocked refusals above can
 * see any of these lines disappear.
 */
// @mutate src/components/PayoutSetupForm.tsx | const ok = await requireBiometric(bioPrompt);\n    if (!ok) return; | const ok = await requireBiometric(bioPrompt);
// @mutate src/components/PayoutSetupForm.tsx | const ok = await requireBiometric(wordInLang("mny.ps.bioDashboard", "Confirm access to your Stripe payout dashboard"));\n    if (!ok) return; | const ok = await requireBiometric("Confirm access to your Stripe payout dashboard");
// @mutate src/components/PayoutSetupForm.tsx | const ok = await requireBiometric(wordInLang("mny.ps.bioReset", "Confirm resetting your payout account"));\n    if (!ok) return; | const ok = await requireBiometric("Confirm resetting your payout account");

/**
 * Board 87, Set up payouts: START (where should we send your money, what adding a bank involves),
 * CHECKING (all in, payouts not on yet: nothing to press), READY (payouts are on, the bank's last 4),
 * DIDN'T CONNECT (sent, Stripe wants more). The control labels are unchanged: each opens live Stripe
 * and the press sweep's never-press list names them.
 */
// @mutate src/components/PayoutSetupForm.tsx |               {payoutSources} |               Add a bank once. Every payout from Jobs, Declutter and your shop goes there.
// @mutate src/components/payouts/payoutSourcesLine.ts |   if (shops) names.push("your shop"); |   names.push("your shop");
// @mutate src/components/payouts/payoutAccountState.ts |   const checking = underReview \|\| (connected && submitted && !payoutsOn && due === 0 && (reason === null \|\| reason === "requirements.pending_verification")); |   const checking = false;
// @mutate src/components/payouts/payoutAccountState.ts |   const didNotConnect = afterSubmit && reqs.some((r) => BANK_ITEM.test(r)); |   const didNotConnect = false;
// @mutate src/components/payouts/payoutAccountState.ts |   const didNotConnect = afterSubmit && reqs.some((r) => BANK_ITEM.test(r)); |   const didNotConnect = afterSubmit;
// @mutate src/components/PayoutSetupForm.tsx |                 {wordInLang("mny.ps.bankEnding", `Bank ending ${payoutBank.last4}.`, { last4: payoutBank.last4 })} |                 Bank ending.
// @mutate src/components/PayoutSetupForm.tsx |       {!setupPaused && !isFullyOnboarded && !checking && ( |       {!setupPaused && !isFullyOnboarded && (
describe("PayoutSetupForm, board 87's four states", () => {
  const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

  it("START: no account yet says where the money goes and what adding a bank involves", async () => {
    statusFixture = { connected: false, details_submitted: false, payouts_enabled: false, requirements: [] };
    renderForm();
    await screen.findByText("Where should we send your money?");
    expect(text()).toContain("Add a bank once. Every payout from Jobs goes there.");
    expect(text()).toContain("Handled by Stripe, our payments partner. Louisiana Helpr never sees your bank login");
    // DEC-296: say up front what Stripe may ask for, so an SSN question never reads like a scam.
    expect(text()).toContain("Stripe may ask for your name, birthday, home address, the last 4 of your Social Security number and your bank, and sometimes a photo of your ID.");
    expect(screen.getByRole("button", { name: /Set up payouts/ })).toBeInTheDocument();
  });

  // FTU-1755 / FTU-1735 (audit 12-16): the start card wore the rust warning mark, and its what-to-expect lines wore
  // check marks, so an ordinary first step read as a problem and its descriptions as steps already done.
  // @mutate src/components/PayoutSetupForm.tsx | <Landmark data-payout-where-icon="" | <AlertCircle data-payout-where-icon=""
  it("START: a neutral bank icon, and plain dots (not check marks) before what setup asks for", async () => {
    statusFixture = { connected: false, details_submitted: false, payouts_enabled: false, requirements: [] };
    const { container } = renderForm();
    await screen.findByText("Where should we send your money?");
    const icon = container.querySelector("[data-payout-where-icon]")!;
    // Train merge with ftu-10 (FTU-1460): the neutral bank is Landmark in bark, as on the You row.
    expect(icon.getAttribute("class")).toMatch(/lucide-landmark/);
    expect(icon.getAttribute("style")).toContain("bark");
    const list = container.querySelector("[data-payout-start-list]")!;
    expect(list.querySelectorAll("svg")).toHaveLength(0);
    expect(list.querySelectorAll("[data-payout-start-dot]")).toHaveLength(3);
  });

  // Audit 2026-10-28 P4-1: the line named Jobs, Declutter and your shop for
  // every member while Declutter and Shops were still hidden from them.
  it("START: names Declutter and your shop only while their switch is on for the viewer", async () => {
    statusFixture = { connected: false, details_submitted: false, payouts_enabled: false, requirements: [] };
    renderForm();
    await screen.findByText("Where should we send your money?");
    expect(text()).not.toMatch(/Declutter|your shop/);
    cleanup();
    featuresOn = { declutter: true };
    renderForm();
    await screen.findByText("Where should we send your money?");
    expect(text()).toContain("Add a bank once. Every payout from Jobs and Declutter goes there.");
    cleanup();
    featuresOn = { declutter: true, shops: true };
    renderForm();
    await screen.findByText("Where should we send your money?");
    expect(text()).toContain("Add a bank once. Every payout from Jobs, Declutter and your shop goes there.");
  });

  it("CHECKING: everything sent, payouts not on yet: says so and offers nothing to press", async () => {
    statusFixture = { connected: true, details_submitted: true, payouts_enabled: false, requirements: [] };
    renderForm();
    await screen.findByText("Checking your bank");
    expect(text()).toContain("Money you earn meanwhile is kept for you.");
    expect(screen.queryByRole("button", { name: /Set up payouts|Finish payout setup/ })).toBeNull();
  });

  it("READY: payouts are on, with the default bank's last 4", async () => {
    statusFixture = FULLY_ONBOARDED;
    methodsFixture = TWO_METHODS;
    renderForm();
    await screen.findByText("Payouts are on");
    expect(await screen.findByText("Bank ending 6789.")).toBeInTheDocument();
  });

  it("DIDN'T CONNECT: sent and refused says nothing was lost, and points to a real person", async () => {
    statusFixture = { connected: true, details_submitted: true, payouts_enabled: false, requirements: ["external_account"] };
    renderForm();
    await screen.findByText("That bank didn't connect");
    expect(text()).toContain("Nothing was charged and nothing is lost.");
    expect(text()).toContain("Still stuck? Talk to a real person.");
    // JOB-358: the help is something to press.
    expect(screen.getByRole("link", { name: "Talk to a real person." })).toHaveAttribute("href", "/support?topic=message");
    expect(screen.getByRole("button", { name: /Finish payout setup/ })).toBeInTheDocument();
  });

  it("JOB-331: an ID item after submit is not a bank that failed", async () => {
    for (const req of ["individual.verification.document", "individual.id_number", "individual.ssn_last_4"]) {
      cleanup();
      statusFixture = { connected: true, details_submitted: true, payouts_enabled: false, requirements: [req] };
      renderForm();
      await screen.findByText("Stripe needs to check your ID");
      expect(text()).not.toContain("That bank didn't connect");
      expect(text()).toContain("Your bank is fine.");
    }
  });

  it("JOB-331: any other item after submit reads One more step", async () => {
    statusFixture = { connected: true, details_submitted: true, payouts_enabled: false, requirements: ["tos_acceptance.date"] };
    renderForm();
    await screen.findByText("One more step");
    expect(text()).not.toContain("That bank didn't connect");
  });

  it("an unfinished setup still reads One more step", async () => {
    renderForm();
    await screen.findByText("One more step");
  });
});

/**
 * Audit 2026-10-28 P4-5: a test account pressing "Set up payouts with Stripe"
 * got stripe-connect 403 {"error":"Test accounts can't set up a new payout
 * account. …"} and nothing on screen (the error reached the console; the toast,
 * if seen at all, was gone). The refusal is now written under the button in the
 * server's own words, with what to do next, until the next press.
 *
 * @mutate src/components/PayoutSetupForm.tsx |       setStartError(userFacingError(err, wordInLang("mny.ps.startFailed", "We couldn't start payout setup. Try again in a moment."))); |       userFacingError(err, wordInLang("mny.ps.startFailed", "We couldn't start payout setup. Try again in a moment."));
 */
describe("PayoutSetupForm — a refused start says why, on screen", () => {
  const REFUSAL = "Test accounts can't set up a new payout account. Use the sanctioned test fixture account instead.";
  const refused = () => ({
    data: null,
    error: Object.assign(new Error("Edge Function returned a non-2xx status code"), {
      context: new Response(JSON.stringify({ error: REFUSAL, reason: "test_seat_no_new_connect_account" }), { status: 403 }),
    }),
  });

  it("shows the server's words and a next step under the button, and clears them on the next press", async () => {
    statusFixture = { connected: false, details_submitted: false, payouts_enabled: false, transfers_status: null, requirements: [] };
    invokeMock.mockImplementation(async (_fn: string, opts?: { body?: { action?: string } }) =>
      opts?.body?.action === "onboard" ? refused() : { data: statusFixture, error: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderForm();
    fireEvent.click(await screen.findByRole("button", { name: /Set up payouts/ }));

    const alert = await screen.findByTestId("payout-start-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain(REFUSAL);
    expect(alert.textContent).toMatch(/Try again, or talk to a real person\./);
    expect(screen.getByRole("link", { name: "talk to a real person." })).toHaveAttribute("href", "/support?topic=message");
    expect(openExternalUrlMock).not.toHaveBeenCalled();

    // The next press starts clean: a success leaves no stale refusal behind.
    invokeMock.mockImplementation(async () => ({ data: { url: "https://connect.stripe.com/setup/x" }, error: null }));
    fireEvent.click(screen.getByRole("button", { name: /Set up payouts/ }));
    await waitFor(() => expect(openExternalUrlMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("payout-start-error")).toBeNull();
  });
});

/**
 * The start button's label wraps instead of running past its edges (320 px,
 * Money > Earned, measured 2026-10-28 as helper-e2e: content 249px in a 246px
 * button, "Stripe" cut at the right). Button's `wrap` size is the shared
 * primitive's grow-not-clip size (whitespace-normal, h-auto). The on-screen
 * class check is clipped-labels.spec.ts ("overflowing labels ... payout
 * setup"), which measures this card at 320 and 375.
 */
// @mutate src/components/PayoutSetupForm.tsx |             size="wrap"\n            onClick={handleOnboard} |             onClick={handleOnboard}
describe("PayoutSetupForm, the start button fits at 320", () => {
  it("the start/continue button wraps its label rather than running it past its edges", async () => {
    statusFixture = { connected: false, details_submitted: false, payouts_enabled: false, requirements: [] };
    renderForm();
    const button = await screen.findByRole("button", { name: /Set up payouts/ });
    expect(button.className).toMatch(/\bwhitespace-normal\b/);
    expect(button.className).toMatch(/\bh-auto\b/);
    expect(button.className).not.toMatch(/\bwhitespace-nowrap\b/);
  });
});

/**
 * M14 (audit 1105, Shops): an LLC or corporation can set up a business payout
 * account. Before an account exists, "This is a registered business (LLC or
 * corporation)" reveals a legal-name field; the onboard call then carries
 * business_type "company" and the name (stripe-connect creates a `company`
 * account: src/test/edge/stripeConnectCompanyAccount.test.ts). Unticked, the
 * call is exactly what it was. A blank name is caught on screen and nothing is
 * called. An existing account shows no choice (its type cannot change).
 *
 * @mutate src/components/PayoutSetupForm.tsx | body: { action, return_url: returnUrl, ...business }, | body: { action, return_url: returnUrl },
 * @mutate src/components/PayoutSetupForm.tsx | if (!status?.connected && isBusiness && businessName.trim().length < 2) { | if (false) {
 * @mutate src/components/PayoutSetupForm.tsx | {!status?.connected && (\n            <PayoutBusinessFields | {(\n            <PayoutBusinessFields
 */
describe("PayoutSetupForm, a registered business sets up a business payout account", () => {
  const noAccount = { connected: false, details_submitted: false, payouts_enabled: false, transfers_status: null, requirements: [] };
  const onboardBodies = () =>
    invokeMock.mock.calls
      .filter(([fn, o]) => fn === "stripe-connect" && (o as { body?: { action?: string } })?.body?.action === "onboard")
      .map(([, o]) => (o as { body: Record<string, unknown> }).body);

  beforeEach(() => {
    invokeMock.mockImplementation(async (_fn: string, opts?: { body?: { action?: string } }) =>
      opts?.body?.action === "onboard" ? { data: { url: "https://connect.stripe.com/setup/x" }, error: null } : { data: statusFixture, error: null });
  });

  it("ticked with a name, the onboard call asks for a company account with that name", async () => {
    statusFixture = noAccount;
    renderForm();
    fireEvent.click(await screen.findByRole("checkbox", { name: /registered business \(LLC or corporation\)/ }));
    fireEvent.change(screen.getByLabelText("Business legal name"), { target: { value: "  Dana's Bakery LLC " } });
    fireEvent.click(screen.getByRole("button", { name: /Set up payouts/ }));

    await waitFor(() => expect(onboardBodies().length).toBeGreaterThan(0));
    expect(onboardBodies()[0]).toMatchObject({ action: "onboard", business_type: "company", company_name: "Dana's Bakery LLC" });
  });

  it("unticked, the onboard call carries no business fields", async () => {
    statusFixture = noAccount;
    renderForm();
    fireEvent.click(await screen.findByRole("button", { name: /Set up payouts/ }));

    await waitFor(() => expect(onboardBodies().length).toBeGreaterThan(0));
    expect(onboardBodies()[0]).not.toHaveProperty("business_type");
    expect(onboardBodies()[0]).not.toHaveProperty("company_name");
  });

  it("ticked with no name, it says so on screen and calls nothing", async () => {
    statusFixture = noAccount;
    renderForm();
    fireEvent.click(await screen.findByRole("checkbox", { name: /registered business/ }));
    fireEvent.click(screen.getByRole("button", { name: /Set up payouts/ }));

    expect((await screen.findByTestId("payout-start-error")).textContent).toMatch(/business's legal name/);
    expect(onboardBodies()).toEqual([]);
    expect(requireBiometricMock).not.toHaveBeenCalled();
  });

  it("an account already on file shows no business choice", async () => {
    statusFixture = { connected: true, details_submitted: false, payouts_enabled: false, transfers_status: null, requirements: ["external_account"] };
    renderForm();
    await screen.findByRole("button", { name: /Finish payout setup/ });
    expect(screen.queryByRole("checkbox", { name: /registered business/ })).toBeNull();
  });
});

// Audit ml lane ftu-06 (2026-12-16): FTU-0684 (one label per action), FTU-0691 (no alarm icon on the first step),
// FTU-0701 (one refresh control once payouts are on).
describe("PayoutSetupForm, one label, a calm first step, one refresh", () => {
  it("FTU-0684/0691: no account yet: 'Set up payouts' with a money icon, not a warning", async () => {
    statusFixture = { connected: false, details_submitted: false, payouts_enabled: false, requirements: [] };
    renderForm();
    await screen.findByText("Where should we send your money?");
    expect(screen.getByRole("button", { name: /^Set up payouts$/ })).toBeInTheDocument();
    expect(document.querySelector("[data-payout-where-icon]")).not.toBeNull();
    expect(document.querySelector(".lucide-circle-alert")).toBeNull();
  });

  it("FTU-0684: an account already started says 'Finish payout setup'", async () => {
    statusFixture = { connected: true, details_submitted: true, payouts_enabled: false, requirements: ["external_account"] };
    renderForm();
    expect(await screen.findByRole("button", { name: /^Finish payout setup$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Refresh status/ })).toBeInTheDocument();
  });

  it("FTU-0701: once payouts are on, no 'Refresh status' chip", async () => {
    statusFixture = { connected: true, details_submitted: true, payouts_enabled: true, charges_enabled: true, transfers_status: "active", requirements: [] };
    methodsFixture = [{ id: "ba_1", type: "bank_account", bank_name: "Chase", last4: "6789", default_for_currency: true }];
    renderForm();
    await screen.findAllByText(/6789/);
    expect(screen.queryByRole("button", { name: /Refresh status/ })).toBeNull();
  });
});
