// DisputeDialog — a same-frame double submit files ONE dispute.
//
// `submitting` is React state, so it does not land until the next render: two
// clicks inside one JS task both got past it and both called
// `rpc_open_dispute`. The second blocked on that RPC's FOR UPDATE, then took
// its existing-dispute branch and appended the SAME evidence urls a second
// time — every photo stored twice, and `evidence_urls` growing on each retry.
//
// The database is set-like about that now (open_dispute_as, 20260915034822)
// and that is the guarantee. This is the other half: a synchronous ref so the
// second call is never made, matching the guard Apply now, hire, review, tip
// and the admin dispute actions already carry.
//
// RED with `submittingRef` removed from DisputeDialog: 2 rpc calls. GREEN: 1.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act, waitFor, fireEvent } from "@testing-library/react";

// jsdom has no layout, and Radix Select's open effect calls all three. Stubbed
// here rather than in the shared setup so no other lane's suite changes.
Element.prototype.scrollIntoView = vi.fn();
Element.prototype.hasPointerCapture = vi.fn(() => false) as never;
Element.prototype.releasePointerCapture = vi.fn() as never;

const rpcMock = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    // Never resolves: the first submit stays in flight for the whole test, so
    // a second call could only come from a missing guard — not from a retry.
    rpc: (...args: unknown[]) => {
      rpcMock(...args);
      return new Promise(() => {});
    },
    auth: { getUser: async () => ({ data: { user: { id: "poster-1" } } }) },
    storage: { from: () => ({ upload: async () => ({ error: null }), createSignedUrl: async () => ({ data: null, error: null }) }) },
    from: () => ({ update: () => ({ eq: () => ({ in: () => ({ select: async () => ({ data: [], error: null }) }) }) }) }),
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticHeavy: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
import { DisputeDialog } from "./DisputeDialog";
import { disputeReasonsFor, DISPUTE_DETAILS_MIN } from "./disputeReasons";

const QueryClientProviderWrap = ({ children }: { children: React.ReactNode }) => children;
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn(async () => undefined) }),
}));

describe("DisputeDialog — same-frame double submit files one dispute", () => {
  beforeEach(() => rpcMock.mockReset());

  it("two clicks in one task send exactly one rpc_open_dispute", async () => {
    render(
      <QueryClientProviderWrap>
        <DisputeDialog
          jobId="job-1"
          side="poster"
          open
          onClose={() => {}}
          onDisputed={() => {}}
        />
      </QueryClientProviderWrap>,
    );

    // Pick the first reason and write enough detail to clear the floor.
    const reason = disputeReasonsFor("poster")[0];
    const option = screen.getByRole("radio", { name: reason.label });
    await act(async () => { fireEvent.click(option); });

    const details = screen.getByRole("textbox") as HTMLTextAreaElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(details, "x".repeat(DISPUTE_DETAILS_MIN + 20));
      details.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const submit = await screen.findByRole("button", { name: /^open dispute$/i });
    act(() => {
      submit.click();
      submit.click();
    });

    await waitFor(() => expect(rpcMock).toHaveBeenCalled());
    expect(rpcMock.mock.calls.filter((c) => c[0] === "rpc_open_dispute")).toHaveLength(1);
  });
});

// The synchronous in-flight ref IS the guarantee this file buys.
// @mutate src/components/DisputeDialog.tsx | if (submittingRef.current) return; | if (false) return;

// Board 54 (Something's not right): one radio card per reason for that side,
// the job named on top, and the commit is the olive "Open dispute" (fix queue Q4-73 FTU-0527: was "Send to Helpr
// support", but our team takes it only if nobody settles it).
// @mutate src/components/DisputeDialog.tsx | {jobTitle && ( | {false && (
describe("DisputeDialog — board 54 layout", () => {
  it.each(["poster", "helper"] as const)("%s: a radio per reason, the job named, Open dispute", (side) => {
    render(<DisputeDialog jobId="job-1" side={side} open onClose={() => {}} onDisputed={() => {}} jobTitle="Assemble a bookshelf" />);
    const radios = screen.getAllByRole("radio");
    expect(radios.length).toBe(disputeReasonsFor(side).length);
    expect(radios.length).toBeGreaterThan(3);
    expect(screen.getByText("Assemble a bookshelf")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open dispute" })).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});

// Lead 2026-10-21: the details hint is neutral until the member left the box
// too short; only then does it turn --alert.
// @mutate src/components/DisputeDialog.tsx | color: !detailsOk && detailsFlagged ? | color: !detailsOk ?
describe("DisputeDialog — details hint", () => {
  it("is neutral before typing and turns alert after a too-short blur", async () => {
    render(<DisputeDialog jobId="job-1" side="poster" open onClose={() => {}} onDisputed={() => {}} />);
    const hint = document.getElementById("dispute-details-requirement")!;
    expect(hint.getAttribute("style")).not.toContain("--alert-ink");
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "bad" } });
    fireEvent.blur(box);
    expect(document.getElementById("dispute-details-requirement")!.getAttribute("style")).toContain("--alert-ink");
  });
});

// Lander review 2026-10-21: Cancel and Escape do nothing while filing.
// @mutate src/components/DisputeDialog.tsx | if (!o && !submitting) onClose(); | if (!o) onClose();
describe("DisputeDialog — no close while filing", () => {
  it("Cancel is disabled and Escape is ignored once Send is pressed", async () => {
    const onClose = vi.fn();
    render(<DisputeDialog jobId="job-1" side="poster" open onClose={onClose} onDisputed={() => {}} />);
    fireEvent.click(screen.getByRole("radio", { name: disputeReasonsFor("poster")[0].label }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "x".repeat(DISPUTE_DETAILS_MIN + 5) } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /^open dispute$/i })); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toHaveProperty("disabled", true));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });
});
