import { describe, it, expect, vi, beforeEach } from "vitest";
import { render as rtlRender, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement } from "react";
import { AdminUserDetailDialog } from "./AdminUserDetailDialog";
import type { Database } from "@/integrations/supabase/types";

// ActionsTab calls useNavigate() (impersonation jump), so the dialog
// must render inside a Router.
const render = (ui: React.ReactElement) =>
  rtlRender(<MemoryRouter>{ui}</MemoryRouter>);

type Profile = Database["public"]["Tables"]["profiles"]["Row"];

// The dialog touches supabase only for the acting admin id (the old inline
// "Move to Pending" handler went with Q193); a thin stub is
// enough to satisfy the import.
// Hoisted so individual tests can change who the acting admin is — the
// self-ban guard in ActionsTab turns on when this id matches the profile
// on screen.
const { getUserMock } = vi.hoisted(() => ({ getUserMock: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  // `auth.getUser` is read by ActionsTab to decide whether the profile on
  // screen is the acting admin's own (self-ban guard); beforeEach sets the
  // default answer.
  supabase: {
    from: vi.fn(),
    auth: { getUser: () => getUserMock() },
  },
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

// AdminUserNotes / UserVerificationHistory each fetch their own data on
// mount — stub them out so this test stays focused on the dialog shell.
vi.mock("./AdminUserNotes", () => ({
  default: () => <div data-testid="admin-user-notes" />,
}));
vi.mock("./UserVerificationHistory", () => ({
  default: () => <div data-testid="user-verification-history" />,
}));
// Q1928 gap 1: the Actions tab's Declutter amounts owed card reads through react-query (its own test covers it).
vi.mock("./userDetail/DeclutterAmountsOwed", () => ({ DeclutterAmountsOwed: () => <div data-testid="declutter-amounts-owed" /> }));
vi.mock("./userDetail/DeclutterManagers", () => ({ DeclutterManagers: () => <div data-testid="declutter-managers" /> }));
vi.mock("./userDetail/DeclutterMemberStrikes", () => ({ DeclutterMemberStrikes: () => <div data-testid="declutter-member-strikes" /> }));
vi.mock("./userDetail/ActiveRestriction", () => ({ ActiveRestriction: () => null }));

const pendingProfile = {
  id: "profile-1",
  user_id: "user-1",
  full_name: "Marie Beaumont",
  email: "marie@example.com",
  
  ban_status: "active",
  email_verified: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-05-01T00:00:00Z",
  application_count: 1,
  avatar_url: null,
  idv_status: null,
} as unknown as Profile;

// Every prop the parent threads in. Data props get empty/neutral values;
// the callbacks are fresh spies per test so each `it` asserts in isolation.
function makeProps(viewProfile: Profile | null) {
  return {
    viewProfile,
    setViewProfile: vi.fn(),
    profileReviews: [],
    profileReviewsLeft: [],
    profileViolations: [],
    profileJobs: [],
    emailTracking: [],
    emailSendStats: [],
    lastLoginSummary: {},
    resending: null,
    resendVerificationEmail: vi.fn(),
    unbanUser: vi.fn(),
    viewHistoryFor: vi.fn(),
    setEditEmailProfile: vi.fn(),
    setBanProfile: vi.fn(),
    setDeleteProfile: vi.fn(),
    setManualVerifyProfile: vi.fn(),
    setWarningProfile: vi.fn(),
    setResetPwProfile: vi.fn(),
  };
}

/** The dialog opens on Overview (design audit area 10 #13); these tests drive the Actions tab. Radix Tabs switch on
 *  mousedown. */
function renderOnActions(ui: ReactElement) {
  const r = render(ui);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Actions" }));
  return r;
}

describe("AdminUserDetailDialog", () => {
  beforeEach(() => {
    // Default: the acting admin is someone OTHER than the profile on screen,
    // which is the enabled-control path every other test asserts against.
    getUserMock.mockReset();
    getUserMock.mockResolvedValue({ data: { user: { id: "acting-admin" } } });
  });

  it("renders nothing when viewProfile is null", () => {
    render(<AdminUserDetailDialog {...makeProps(null)} />);
    expect(screen.queryByText("User profile")).not.toBeInTheDocument();
  });

  it("renders the header and all six tabs for a profile", () => {
    render(<AdminUserDetailDialog {...makeProps(pendingProfile)} />);
    expect(screen.getByText("User profile")).toBeInTheDocument();
    // Admin sees the FULL name in the header (owner 2026-10-27, Q2421), not "Marie B.".
    expect(screen.getByText("Marie Beaumont")).toBeInTheDocument();
    for (const tab of ["Actions", "Overview", "Jobs", "Reviews", "Docs", "Emails"]) {
      expect(screen.getByRole("tab", { name: tab })).toBeInTheDocument();
    }
  });

  // Design audit area 10 #13 (11-18): opens on Overview; the Actions tab holds the tools, and its status heading
  // shows only with a status chip under it (no empty heading).
  // @mutate src/components/admin/AdminUserDetailDialog.tsx | <Tabs defaultValue="overview" | <Tabs defaultValue="actions"
  // @mutate src/components/admin/userDetail/ActionsTab.tsx |       {activityChip && (\n | {true && (\n
  it("opens on the Overview tab", () => {
    render(<AdminUserDetailDialog {...makeProps(pendingProfile)} />);
    expect(screen.getByRole("tab", { name: "Overview" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Bio")).toBeInTheDocument();
    expect(screen.queryByText("Admin tools")).toBeNull();
  });

  it("the Actions tab has no empty status heading while the login map is unknown", () => {
    renderOnActions(<AdminUserDetailDialog {...{ ...makeProps(pendingProfile), lastLoginSummary: null }} />);
    expect(screen.getByText("Admin tools")).toBeInTheDocument();
    expect(screen.queryByText("Account status")).toBeNull();
  });

  it("renders Admin Tools above the note composer and verification history", () => {
    // Admin Tools (Suspend/Ban, Delete, Manually Verify, etc.) must be
    // visible on first paint — previously it sat below the note composer
    // and verification history, off-screen until scrolled.
    renderOnActions(<AdminUserDetailDialog {...makeProps(pendingProfile)} />);
    const positions = [
      screen.getByText("Account status"),
      screen.getByText("Admin tools"),
      screen.getByTestId("admin-user-notes"),
      screen.getByTestId("user-verification-history"),
    ];
    for (let i = 0; i < positions.length - 1; i++) {
      const relation = positions[i].compareDocumentPosition(positions[i + 1]);
      expect(relation & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("offers no Approve / Deny, even on a leftover pending profile (Q193)", () => {
    renderOnActions(<AdminUserDetailDialog {...makeProps(pendingProfile)} />);
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Deny" })).toBeNull();
  });

  it("wires every Admin Tools button to its opener prop", () => {
    const props = makeProps(pendingProfile);
    renderOnActions(<AdminUserDetailDialog {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /Manually verify/ }));
    fireEvent.click(screen.getByRole("button", { name: /Formal warning/ }));
    fireEvent.click(screen.getByRole("button", { name: /Reset password/ }));
    fireEvent.click(screen.getByRole("button", { name: /View history/ }));
    fireEvent.click(screen.getByRole("button", { name: /Suspend \/ Ban/ }));
    fireEvent.click(screen.getByRole("button", { name: /Delete Account/ }));
    expect(props.setManualVerifyProfile).toHaveBeenCalledWith(pendingProfile);
    expect(props.setWarningProfile).toHaveBeenCalledWith(pendingProfile);
    expect(props.setResetPwProfile).toHaveBeenCalledWith(pendingProfile);
    expect(props.viewHistoryFor).toHaveBeenCalledWith(pendingProfile);
    expect(props.setBanProfile).toHaveBeenCalledWith(pendingProfile);
    expect(props.setDeleteProfile).toHaveBeenCalledWith(pendingProfile);
  });

  it("keeps Manually Verify open for a payouts-only account: payout setup is not an ID check (owner 2026-10-21)", () => {
    const payoutsOnly = { ...pendingProfile, stripe_identity_verified: true, idv_status: "not_started" } as typeof pendingProfile;
    renderOnActions(<AdminUserDetailDialog {...makeProps(payoutsOnly)} />);
    expect(screen.getByRole("button", { name: /Manually verify/ })).not.toBeDisabled();
  });

  it.each([
    ["idv_status verified", { idv_status: "verified" }],
  ])("disables Manually Verify on an already-verified account: %s (Q234)", (_label, patch) => {
    const verified = { ...pendingProfile, ...patch } as typeof pendingProfile;
    const props = makeProps(verified);
    renderOnActions(<AdminUserDetailDialog {...props} />);
    const btn = screen.getByRole("button", { name: /Manually verify/ });
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(props.setManualVerifyProfile).not.toHaveBeenCalled();
  });

  it("disables Suspend / Ban on the acting admin's OWN row", async () => {
    // A self-issued ban locks the admin out of this console with no
    // self-serve undo, and the database refuses the row outright
    // (trg_reject_self_issued_ban, ERRCODE 22023). Offering the control
    // anyway means the only feedback is a raw Postgres string.
    getUserMock.mockResolvedValue({ data: { user: { id: pendingProfile.user_id } } });
    const props = makeProps(pendingProfile);
    renderOnActions(<AdminUserDetailDialog {...props} />);
    const banBtn = await screen.findByRole("button", { name: /Suspend \/ Ban/ });
    await waitFor(() => expect(banBtn).toBeDisabled());
    fireEvent.click(banBtn);
    expect(props.setBanProfile).not.toHaveBeenCalled();
    // DH-005: Delete Account is refused server-side for your own row too
    // (admin-delete-user 400), so it is not offered either.
    expect(screen.getByRole("button", { name: /Delete Account/ })).toBeDisabled();
  });

  it("wires the edit-email pencil to setEditEmailProfile", () => {
    const props = makeProps(pendingProfile);
    renderOnActions(<AdminUserDetailDialog {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit email" }));
    expect(props.setEditEmailProfile).toHaveBeenCalledWith(pendingProfile);
  });

  it("renders the Overview tab content without crashing on date fields", () => {
    render(<AdminUserDetailDialog {...makeProps(pendingProfile)} />);
    // Radix Tabs activate on mousedown — fireEvent.click alone won't switch.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Overview" }));
    expect(screen.getByText("Bio")).toBeInTheDocument();
    expect(screen.getByText("Contact & Account")).toBeInTheDocument();
  });

  it("offers no Move to Pending / denial resend (Q193; the column is dropped, Q288)", () => {
    renderOnActions(<AdminUserDetailDialog {...makeProps(pendingProfile)} />);
    expect(screen.queryByRole("button", { name: /Move to Pending/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Resend Denial Email/ })).toBeNull();
  });
});

// AUTHORIZATION: the self-ban guard. With `isSelf` stuck false the console
// offers an admin the one irreversible action that locks them out of it and
// that the database refuses outright (trg_reject_self_issued_ban, 22023).
// @mutate src/components/admin/userDetail/ActionsTab.tsx | const isSelf = !!currentAdminId && currentAdminId === viewProfile.user_id; | const isSelf = false;
