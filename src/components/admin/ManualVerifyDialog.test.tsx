import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ManualVerifyDialog, MANUAL_VERIFY_NOTE_PROMPT } from "./ManualVerifyDialog";
import type { Database } from "@/integrations/supabase/types";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];

const invokeMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: (...args: unknown[]) => invokeMock(...args),
    },
  },
}));

const toastSuccess = vi.fn();
const toastError = vi.fn();
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  }),
}));

/** FTU-1643: the button waits for what the admin checked. */
const typeChecked = (text = "Matched the license photo in the Stripe session") =>
  fireEvent.change(screen.getByLabelText(MANUAL_VERIFY_NOTE_PROMPT), { target: { value: text } });

const sampleProfile = {
  id: "profile-id-1",
  user_id: "user-id-1",
  full_name: "Marie Beaumont",
  email: "marie@example.com",
} as unknown as Profile;

describe("ManualVerifyDialog", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  it("renders nothing when profile is null", () => {
    const { container } = render(
      <ManualVerifyDialog profile={null} onClose={vi.fn()} />,
    );
    expect(screen.queryByText(/Manually verify/)).toBeNull();
    expect(container.firstChild).toBeNull();
  });

  it("renders the user's name in the title", () => {
    render(<ManualVerifyDialog profile={sampleProfile} onClose={vi.fn()} />);
    expect(screen.getByText(/Manually verify Marie B\./)).toBeInTheDocument();
    expect(screen.getByText(/logged in the admin audit log/i)).toBeInTheDocument();
  });

  it("calls admin-user-actions with action='manual_verify' on confirm", async () => {
    invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    render(
      <ManualVerifyDialog
        profile={sampleProfile}
        onClose={onClose}
        onSuccess={onSuccess}
      />,
    );
    typeChecked();
    screen.getByRole("button", { name: /Manually Verify/ }).click();
    await waitFor(() => expect(invokeMock).toHaveBeenCalledTimes(1));
    expect(invokeMock).toHaveBeenCalledWith("admin-user-actions", {
      body: {
        action: "manual_verify",
        userId: "user-id-1",
        note: "Matched the license photo in the Stripe session",
        reasonCategory: "",
        bypassStrike: false,
      },
    });
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
  });

  it("FTU-1643: needs what was checked, and never invites verifying someone you know", () => {
    render(<ManualVerifyDialog profile={sampleProfile} onClose={vi.fn()} />);
    const button = screen.getByRole("button", { name: /Manually Verify/ });
    expect(button).toBeDisabled();
    typeChecked("   ");
    expect(button).toBeDisabled();
    typeChecked();
    expect(button).not.toBeDisabled();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/know personally/);
    expect(text).not.toMatch(/approval will be set/);
  });

  it("toasts an error when the edge function fails", async () => {
    invokeMock.mockResolvedValue({ data: null, error: new Error("That user could not be changed right now.") });
    const onClose = vi.fn();
    render(<ManualVerifyDialog profile={sampleProfile} onClose={onClose} />);
    typeChecked();
    screen.getByRole("button", { name: /Manually Verify/ }).click();
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining("That user could not be changed right now."));
    expect(onClose).not.toHaveBeenCalled();
  });

  /*
   * The failure above proved the latch ENGAGES around a refused call. It said
   * nothing about the release, and `inFlight` is a ref: without the
   * `finally`, one failed verify leaves the admin pressing an enabled button
   * that does nothing for the life of the dialog. `setBusy(false)` is a
   * different line and re-enables the control either way, so the symptom is
   * silence, not a stuck spinner.
   */
  it("RELEASES the in-flight latch, so the admin can verify again", async () => {
    invokeMock.mockResolvedValueOnce({ data: null, error: new Error("That user could not be changed right now.") });
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    render(<ManualVerifyDialog profile={sampleProfile} onClose={onClose} onSuccess={onSuccess} />);
    typeChecked();
    const button = screen.getByRole("button", { name: /Manually Verify/ });
    button.click();
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    await waitFor(() => expect(button).not.toBeDisabled());

    invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
    button.click();
    await waitFor(() => expect(invokeMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  });
});

// @mutate src/components/admin/ManualVerifyDialog.tsx |       if (error) throw await functionInvokeError(error); |       void error;
// @mutate src/components/admin/ManualVerifyDialog.tsx | } finally {\n      inFlight.current = false;\n      setBusy(false);\n    } | } finally {\n      setBusy(false);\n    }
