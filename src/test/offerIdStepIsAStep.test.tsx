/**
 * JOB-170 (audit 12-03): a Hire refused for the poster's own ID check showed as a red "Couldn't send:" failure, and on
 * native (where the Hire sheet stays open under the ID sheet) it stayed red after the poster verified. The refusal is
 * a step: the sheet shows it as a plain line (role="status", no alert), and drops it once the ID sheet closes with the
 * poster verified. Any other refusal is still the red block. (Resuming the offer after the check: FTU-1701,
 * fixQueue1203/q1-12.offer.test.tsx.)
 * Train audit-highs-1215: FTU-0741 (ftu-a lane) closes the Hire sheet when the ID sheet really opens, so the plain
 * line is the fallback for an ID sheet that did not open (its module failed to load, or open answered false). Both
 * paths are checked here: never the red block for the poster's ID.
 *
 * @mutate src/components/ResponseDeadlineDialog.tsx |       if (isPosterIdRefusalOrItsWords(err)) setIdStep(msg);\n      else setErrorMessage(msg); |       setErrorMessage(msg);
 * @mutate src/components/ResponseDeadlineDialog.tsx |   useEffect(() => (idStep ? whenPosterVerifiedAfterIdSheet(() => setIdStep(null)) : undefined), [idStep]); |
 * @mutate src/lib/posterIdAtOffer.ts |             if (live && hasIdBadge((data as { idv_status?: string \| null } \| null)?.idv_status ?? null)) cb(); |             if (live) cb();
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({ idRow: { idv_status: null as string | null, is_seed: false } }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: h.idRow, error: null }) };
  return {
    supabase: {
      from: () => chain,
      rpc: async () => ({ data: null, error: null }),
      functions: { invoke: vi.fn() },
      auth: {
        getSession: async () => ({ data: { session: { user: { id: "poster-1" } } } }),
        getUser: async () => ({ data: { user: { id: "poster-1" } } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
    },
  };
});
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const idSheet = vi.hoisted(() => ({ opens: false }));
vi.mock("@/lib/posterIdAtOffer", async (orig) => {
  const real = await orig<typeof import("@/lib/posterIdAtOffer")>();
  return { ...real, openPosterIdCheckForRefusalOrWords: async (err: unknown) => (idSheet.opens ? real.openPosterIdCheckForRefusalOrWords(err) : false) };
});

import { ResponseDeadlineDialog } from "@/components/ResponseDeadlineDialog";
import { closeIdentityCheck, openIdentityCheck } from "@/lib/identityCheck";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";

const ID_WORDS = "Verify your ID with Stripe before you send an offer. It takes about 2 minutes, once. Then send it again.";
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const sheet = (onConfirm: () => Promise<void>, onClose = vi.fn()) =>
  render(<MemoryRouter><ResponseDeadlineDialog open helperName="Andre" onConfirm={onConfirm} onClose={onClose} draftKey="app-1" job={{ id: "job-1" }} /></MemoryRouter>);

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
  idSheet.opens = false;
  sessionStorage.clear();
});

describe("the poster's ID check at the offer is a step, not a failure (JOB-170)", () => {
  it("shows the ID refusal as a plain line, never the red 'Couldn't send' block", async () => {
    sheet(vi.fn(async () => { throw new Error(ID_WORDS); }));
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    expect((await screen.findByRole("status")).textContent).toBe(ID_WORDS);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/Couldn't send/)).toBeNull();
  });

  it("FTU-0741: when the ID sheet opens, the Hire sheet steps aside with no red block", async () => {
    idSheet.opens = true;
    const onClose = vi.fn();
    sheet(vi.fn(async () => { throw new Error(ID_WORDS); }), onClose);
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    await settle();
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/Couldn't send/)).toBeNull();
  });

  it("any other refusal is still the red block", async () => {
    sheet(vi.fn(async () => { throw new Error("That Helpr took another job."); }));
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't send:.*took another job/);
  });

  it("the line goes once the ID sheet closes with the poster verified, and stays while they are not", async () => {
    sheet(vi.fn(async () => { throw new Error(ID_WORDS); }));
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    await screen.findByRole("status");
    await settle();
    // Not verified yet: closing the ID sheet leaves the step.
    act(() => { openIdentityCheck("post"); });
    act(() => closeIdentityCheck());
    await settle();
    expect(screen.queryByText(ID_WORDS)).not.toBeNull();
    // Verified: the next close clears it.
    h.idRow = { idv_status: "verified", is_seed: false };
    act(() => { openIdentityCheck("post"); });
    act(() => closeIdentityCheck());
    await settle();
    expect(screen.queryByText(ID_WORDS)).toBeNull();
  });
});
