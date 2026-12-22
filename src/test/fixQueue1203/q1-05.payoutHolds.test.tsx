/**
 * Fix queue 1203, packet Q1-05, DEC-569 (the half built here): a payout hold the database puts on a Declutter seller
 * (a sold listing flagged, or never checked: payout_holds, 20261109224952) shows on the payout screen the admin alert
 * links to (/admin?view=payouts), with Release and Deny. Before, that screen's Hold tab listed only JOB payout
 * batches (get_payout_batches reads jobs only), so a seller with no job pay waiting had a hold no admin could see or
 * lift. The other half of DEC-569 (an admin "refund the buyer" for that order) is not built here.
 *
 * Red before (origin/train/ftux-1203 e26444ca1f): with no job batch and one hold, the screen showed only
 * "Nothing to send"; the hold's reason and any Release button were nowhere.
 *
 * @mutate src/components/admin/AdminPayoutBatches.tsx |       {!isInitialLoading && !isError && holdsKnown && ( |       {false && (
 * @mutate src/components/admin/adminPayoutBatches/DenyPayoutDialog.tsx |   const [reason, setReason] = useState(""); |   const [reason, setReason] = useState("Compliance review failed");
 * @mutate src/components/admin/adminPayoutBatches/HoldsWithNoJobPay.tsx |   const rows = (holdRows ?? []).filter((h) => !batchHelperIds.has(h.helper_id)); |   const rows = (holdRows ?? []).filter(() => false);
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AdminPayoutBatches from "@/components/admin/AdminPayoutBatches";

vi.mock("@/lib/biometricGate", () => ({ requireBiometric: async () => true }));
vi.mock("@/hooks/useAuthReady", () => ({
  useAuthReady: () => ({ user: { id: "admin-1" }, ready: true, session: null, loading: false }),
}));
const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (...a: unknown[]) => toastError(...a), success: vi.fn() }) }));

const SELLER = "seller-1";
const JOB_HELPR = "helpr-1";
const REASON = 'Declutter: the automatic check flagged "Oak rocking chair" (photo shows a weapon) after it sold (order 3f2a9c1d-0000-4000-8000-000000000001). Lift this hold to pay the seller, or refund the buyer.';

const rpcMock = vi.fn();
const invokeMock = vi.fn();
let batches: unknown[] = [];
let holds: unknown[] = [];
let seedIds: string[] = [];
const names: Record<string, string> = { [SELLER]: "Marie Thibodeaux", [JOB_HELPR]: "Eli Trahan" };

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    // DEC-586: the test-account read asks admin_test_user_ids (fetchSeedUserIds); it answers the same seed ids.
    rpc: (...args: unknown[]) =>
      args[0] === "admin_test_user_ids"
        ? Promise.resolve({ data: ((args[1] as { p_user_ids: string[] }).p_user_ids).filter((id) => seedIds.includes(id)), error: null })
        : rpcMock(...args),
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    from: (table: string) => {
      if (table === "payout_transfers") {
        return { select: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }) };
      }
      if (table === "payout_holds") return { select: async () => ({ data: holds, error: null }) };
      if (table === "profiles") {
        return {
          select: () => ({
            in: (_c: string, ids: string[]) =>
              Object.assign(
                Promise.resolve({ data: ids.map((id) => ({ user_id: id, full_name: names[id] ?? null })), error: null }),
                { eq: async () => ({ data: ids.filter((id) => seedIds.includes(id)).map((user_id) => ({ user_id })), error: null }) },
              ),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  },
}));

const hold = (helper_id: string, reason = REASON) => ({
  helper_id, reason, held_at: "2026-12-04T15:00:00Z", held_by: null, denied_at: null, denied_reason: null,
});

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><AdminPayoutBatches /></QueryClientProvider>);
}

beforeEach(() => {
  rpcMock.mockReset();
  invokeMock.mockReset();
  toastError.mockReset();
  batches = [];
  holds = [];
  seedIds = [];
  rpcMock.mockImplementation(async (fn: string) => {
    if (fn === "get_payout_batches") return { data: batches, error: null };
    if (fn === "admin_payouts_held_for_review") return { data: [], error: null };
    if (fn === "admin_release_payout_hold") return { data: true, error: null };
    if (fn === "admin_deny_payout_hold") return { data: { helper_id: SELLER }, error: null };
    return { data: [], error: null };
  });
  invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
});

describe("DEC-569: a Declutter seller's payout hold shows on the payout screen and can be lifted", () => {
  it("DEC-569: with no job batch, the seller's hold is listed with its reason, and Release lifts it (and tells Stripe)", async () => {
    holds = [hold(SELLER)];
    renderScreen();
    expect(await screen.findByText(/Oak rocking chair/)).toBeInTheDocument();
    expect(await screen.findByText("Marie Thibodeaux")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Release hold$/ }));
    // A real payout follows a release: it is confirmed first, never fired from the row.
    expect(rpcMock).not.toHaveBeenCalledWith("admin_release_payout_hold", expect.anything());
    fireEvent.click(await screen.findByRole("button", { name: /^Release and pay$/ }));
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith("admin_release_payout_hold", { p_helper_id: SELLER }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("payout-hold-stripe-sync", { body: { helper_id: SELLER } }));
  });

  it("DEC-569: Deny on that hold asks for a reason and records it", async () => {
    holds = [hold(SELLER)];
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /^Deny$/ }));
    fireEvent.change(await screen.findByLabelText("Denial reason"), { target: { value: "Stolen item" } });
    fireEvent.click(screen.getByRole("button", { name: /^Deny Payout$/ }));
    // JOB-576: a second step says who is refunded; this seller has no job payment waiting, so nobody is.
    expect(await screen.findByText(/nobody is refunded here/)).toBeInTheDocument();
    expect(rpcMock).not.toHaveBeenCalledWith("admin_deny_payout_hold", expect.anything());
    fireEvent.click(screen.getByRole("button", { name: /^Deny Payout$/ }));
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith("admin_deny_payout_hold", { p_helper_id: SELLER, p_reason: "Stolen item" }));
  });

  it("FTU-1634: Deny opens with no pre-filled reason and says the Helpr reads it", async () => {
    holds = [hold(SELLER)];
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: /^Deny$/ }));
    const box = (await screen.findByLabelText("Denial reason")) as HTMLTextAreaElement;
    expect(box.value).toBe("");
    expect(screen.getByRole("button", { name: /^Deny Payout$/ })).toBeDisabled();
    expect(screen.getByText(/The Helpr gets a notice with this reason, word for word/)).toBeTruthy();
  });

  it("DEC-569: a hold whose person has a job batch stays on that batch only, and a test account's hold is never shown", async () => {
    batches = [{
      helper_id: JOB_HELPR, helper_name: "Eli Trahan", helper_email: "eli@example.com", stripe_account_id: "acct_1",
      job_count: 1, total_payout: 40, oldest_completed_at: "2026-12-01T12:00:00Z",
    }];
    holds = [hold(JOB_HELPR, "fraud review"), hold("seed-seller", 'Declutter: test listing "Seed lamp"')];
    seedIds = ["seed-seller"];
    renderScreen();
    expect(await screen.findByRole("tab", { name: /Hold for Review/ })).toBeInTheDocument();
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith("get_payout_batches"));
    // Let the people read settle, then judge.
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/Seed lamp/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Release hold$/ })).toBeNull();
  });
});
