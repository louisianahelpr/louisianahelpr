// Admin action dialogs — synchronous in-flight guard on submit.
//
// `busy` is React state, so two clicks dispatched in one frame (both inside
// the same act, no re-render between) both read false and both invoked
// admin-user-actions. Same class and fix as useApplyFlow.test.tsx.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";

const invokeMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: (...args: unknown[]) => {
        invokeMock(...args);
        return new Promise(() => {}); // stays in flight
      },
    },
    // FormalWarningDialog reads the member's warnings on record when it opens (Q4-42); that read stays in flight too
    // (it was an unhandled "supabase.from is not a function" rejection with no table here).
    from: () => {
      const q = { select: () => q, eq: () => q, in: () => new Promise(() => {}) };
      return q;
    },
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

import { ManualVerifyDialog } from "./ManualVerifyDialog";
import { ResetPasswordDialog } from "./ResetPasswordDialog";
import { FormalWarningDialog } from "./FormalWarningDialog";

const profile = { user_id: "u-1", full_name: "Test User" } as never;

function doubleClick(button: HTMLElement) {
  act(() => {
    button.click();
    button.click();
  });
}

describe("admin dialogs — same-frame double click sends one request", () => {
  beforeEach(() => invokeMock.mockReset());

  it("ManualVerifyDialog", () => {
    const { container } = render(<ManualVerifyDialog profile={profile} onClose={vi.fn()} />);
    // FTU-1643: the button waits for what the admin checked.
    fireEvent.change(container.ownerDocument.querySelector("textarea") as HTMLTextAreaElement, { target: { value: "Matched the license photo" } });
    doubleClick(screen.getByRole("button", { name: "Manually Verify" }));
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });

  it("ResetPasswordDialog", () => {
    render(<ResetPasswordDialog profile={profile} onClose={vi.fn()} />);
    const buttons = screen.getAllByRole("button").filter((b) => !/cancel|close/i.test(b.textContent ?? "") && b.textContent);
    doubleClick(buttons[buttons.length - 1]);
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });

  it("FormalWarningDialog", async () => {
    const { container } = render(<FormalWarningDialog profile={profile} onClose={vi.fn()} />);
    const textarea = (container.ownerDocument.querySelector("textarea")) as HTMLTextAreaElement;
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(textarea, { target: { value: "note" } });
    const buttons = screen.getAllByRole("button").filter((b) => !/cancel|close/i.test(b.textContent ?? "") && b.textContent);
    doubleClick(buttons[buttons.length - 1]);
    expect(invokeMock).toHaveBeenCalledTimes(1);
  });
});

// The synchronous in-flight ref IS the guard — `busy` state cannot see a
// second click dispatched in the same frame.
// @mutate src/components/admin/ManualVerifyDialog.tsx | if (inFlight.current) return; |
