/**
 * Fix queue 12-03, packet Q3-36 (Admin: AdminBanReview, BanDialog, ActionsTab). One test per finding, each named
 * by its id.
 *
 * @mutate src/components/admin/BanDialog.tsx |           private_note: privateNote.trim(),\n |
 * @mutate src/components/admin/BanDialog.tsx | <label htmlFor="ban-member-reason" className="block text-ds-13 font-medium text-foreground">Reason they&rsquo;ll read</label> | <label htmlFor="ban-member-reason" className="block text-ds-13 font-medium text-foreground">Reason note</label>
 * @mutate src/components/admin/AdminBanReview.tsx |             Reason they&rsquo;ll read (shown on their account screen) |             Ban reason
 * @mutate src/components/admin/AdminBanReview.tsx |       return withoutTestRows(collapsed).sort(bySoonestRestrictionEnd); |       return withoutTestRows(collapsed);
 * @mutate src/components/admin/userDetail/ActionsTab.tsx |             disabled={isBannedStanding}\n |
 * @mutate src/components/admin/AdminJobs.tsx | as ${jobStatusLabel(overrideStatus).toLowerCase()}. | as ${overrideStatus}.
 * @mutate src/pages/home/applyErrorCopy.ts |   "Your account is temporarily restricted. Please try again later.":\n    "You can't apply to jobs for now. Questions? Message our team from Help.",\n |
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { blankComments } from "../helpers/blankNonCode";

const { getUserMock, invokeMock, fromMock, createNotificationMock, logAdminActionMock } = vi.hoisted(() => ({
  getUserMock: vi.fn(),
  invokeMock: vi.fn(),
  fromMock: vi.fn(),
  createNotificationMock: vi.fn(),
  logAdminActionMock: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: () => getUserMock() },
    from: (...args: unknown[]) => fromMock(...args),
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/notifications", () => ({ createNotification: (...a: unknown[]) => createNotificationMock(...a) }));
vi.mock("@/lib/adminAudit", () => ({ logAdminAction: (...a: unknown[]) => logAdminActionMock(...a) }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: async () => true }));
vi.mock("@/components/admin/AdminUserNotes", () => ({ default: () => null }));
vi.mock("@/components/admin/UserVerificationHistory", () => ({ default: () => null }));
vi.mock("@/components/admin/userDetail/UserAuditLog", () => ({ UserAuditLog: () => null }));
vi.mock("@/components/admin/userDetail/DeclutterAmountsOwed", () => ({ DeclutterAmountsOwed: () => null }));
vi.mock("@/components/admin/RestrictApplicationsDialog", () => ({ RestrictApplicationsDialog: () => null }));
vi.mock("@/components/admin/AdminMessageUserDialog", () => ({ AdminMessageUserDialog: () => null }));

import { BanDialog } from "@/components/admin/BanDialog";
import { ActionsTab } from "@/components/admin/userDetail/ActionsTab";
import { Tabs } from "@/components/ui/tabs";
import { bySoonestRestrictionEnd, restrictionEndsLabel } from "@/components/admin/banNoticeCopy";
import { resolveApplyErrorCopy } from "@/pages/home/applyErrorCopy";
import type { Database } from "@/integrations/supabase/types";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];
const root = resolve(__dirname, "..", "..", "..");
const src = (p: string) => blankComments(readFileSync(resolve(root, p), "utf8"));

const profile = { id: "p1", user_id: "member-1", full_name: "Marie Beaumont", idv_status: null } as unknown as Profile;

beforeEach(() => {
  getUserMock.mockReset();
  getUserMock.mockResolvedValue({ data: { user: { id: "admin-1" } } });
  invokeMock.mockReset();
  invokeMock.mockResolvedValue({ data: { success: true }, error: null });
  createNotificationMock.mockReset();
  logAdminActionMock.mockReset();
  fromMock.mockReset();
  fromMock.mockImplementation(() => {
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.limit = () => Promise.resolve({ data: [], error: null });
    return chain;
  });
});

describe("Q3-36 admin ban tools", () => {
  it("FTU-1627 FTU-1640: the private note never reaches the member; only the labelled reason does", async () => {
    const onSuccess = vi.fn();
    render(<BanDialog profile={profile} onClose={vi.fn()} onSuccess={onSuccess} />);
    expect(screen.getByText(/They.ll see this on their account screen\./)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Reason they.ll read/), { target: { value: "You asked a buyer to pay you on Cash App." } });
    fireEvent.change(screen.getByLabelText(/Private note \(admins only\)/), { target: { value: "SECRET call notes from the buyer" } });
    expect(screen.getByLabelText(/Reason they.ll read/)).toHaveAttribute("maxLength", "300");
    fireEvent.click(screen.getByRole("button", { name: /Ban for 7 days/ }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());

    const body = JSON.stringify(invokeMock.mock.calls[0][1].body);
    expect(body).toContain("You asked a buyer to pay you on Cash App.");
    expect(body).not.toContain("SECRET");
    const notice = createNotificationMock.mock.calls[0][0] as { title: string; message: string };
    expect(notice.message).toContain("You asked a buyer to pay you on Cash App.");
    expect(notice.message).not.toContain("SECRET");
    // FTU-1640 (copy half): no emoji, no Title Case, the end date in CT instead of "for 7 days".
    expect(notice.title).toMatch(/^Account suspended until .+ CT$/);
    expect(notice.title).not.toMatch(/[\u{1F300}-\u{1FAFF}☀-➿]/u);
    expect(logAdminActionMock.mock.calls[0][3]).toMatchObject({ private_note: "SECRET call notes from the buyer" });
  });

  it("FTU-1628: the ban-review confirm note says the member reads it, in the member's voice", () => {
    const s = src("src/components/admin/AdminBanReview.tsx");
    expect(s).toContain("Reason they&rsquo;ll read (shown on their account screen)");
    expect(s).toContain("e.g. You asked for payment off the app three times after a warning.");
    expect(s).not.toContain("clear intent");
  });

  it("FTU-1633: each case shows when its restriction ends, soonest first", () => {
    const now = new Date("2026-12-07T12:00:00Z");
    expect(restrictionEndsLabel("2026-12-09T21:00:00Z", now)).toBe("Restriction ends Wed, Dec 9, 3:00 PM CT (in 3 days)");
    expect(restrictionEndsLabel(null, now)).toBeNull();
    const rows = [
      { id: "late", restriction_ends_at: "2026-12-12T00:00:00Z" },
      { id: "none", restriction_ends_at: null },
      { id: "soon", restriction_ends_at: "2026-12-08T00:00:00Z" },
    ];
    expect([...rows].sort(bySoonestRestrictionEnd).map((r) => r.id)).toEqual(["soon", "late", "none"]);
    const s = src("src/components/admin/AdminBanReview.tsx");
    expect(s).toContain("auto_suspended_until");
    expect(s).toContain("withoutTestRows(collapsed).sort(bySoonestRestrictionEnd)");
    expect(s).toContain("restrictionEndsLabel(c.restriction_ends_at)");
  });

  it.each(["temp_banned", "permanently_banned", "banned"])(
    "FTU-1636: Formal warning is off on a %s account, titled 'Lift the ban first'",
    (status) => {
      render(
        <Tabs value="actions">
          <ActionsTab
            viewProfile={profile}
            viewBanStatus={status}
            lastLoginSummary={{}}
            unbanUser={vi.fn()}
            viewHistoryFor={vi.fn()}
            setBanProfile={vi.fn()}
            setDeleteProfile={vi.fn()}
            setManualVerifyProfile={vi.fn()}
            setWarningProfile={vi.fn()}
            setResetPwProfile={vi.fn()}
          />
        </Tabs>,
      );
      const btn = screen.getByRole("button", { name: /Formal warning/ });
      expect(btn).toBeDisabled();
      expect(btn).toHaveAttribute("title", "Lift the ban first");
    },
  );

  it("FTU-1636: Formal warning stays on for an account in good standing", () => {
    render(
      <Tabs value="actions">
        <ActionsTab
          viewProfile={profile}
          viewBanStatus="active"
          lastLoginSummary={{}}
          unbanUser={vi.fn()}
          viewHistoryFor={vi.fn()}
          setBanProfile={vi.fn()}
          setDeleteProfile={vi.fn()}
          setManualVerifyProfile={vi.fn()}
          setWarningProfile={vi.fn()}
          setResetPwProfile={vi.fn()}
        />
      </Tabs>,
    );
    expect(screen.getByRole("button", { name: /Formal warning/ })).not.toBeDisabled();
  });

  it("FTU-1655: status override and removal notices use member words, not the raw status or 'admin'", () => {
    const s = src("src/components/admin/AdminJobs.tsx");
    expect(s).toContain('title: "Our team updated your job"');
    expect(s).toContain('title: "Our team removed your job"');
    expect(s).toContain("jobStatusLabel(overrideStatus).toLowerCase()");
    expect(s).not.toContain("was set to ${overrideStatus} by an admin");
    expect(s).not.toContain("Job removed by admin");
  });

  it("FTU-1658: the applications restriction no longer says 'try again later'", () => {
    const copy = resolveApplyErrorCopy("Your account is temporarily restricted. Please try again later.");
    expect(copy).toBe("You can't apply to jobs for now. Questions? Message our team from Help.");
  });
});
