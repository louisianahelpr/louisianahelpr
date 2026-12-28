/**
 * Fix queue 12-03, packet Q4-42: admin actions and what the member hears.
 *
 * Each test name starts with its finding id. Source checks read code with
 * comments blanked (blankComments), so a comment naming the fix cannot pass.
 *
 * @mutate src/components/admin/AdminSidebar.tsx | hover:bg-muted [@media(pointer:coarse)]:hidden", | hover:bg-muted",
 * @mutate src/components/admin/FormalWarningDialog.tsx |           title="Formal warning" |           title="Issue manual strike"
 * @mutate src/components/admin/supportCloseDraft.ts |     if (!draftOpen(ticketId) && reachable && opts.replyCount(ticketId) === 0) { |     if (false) {
 * @mutate src/components/admin/DeleteUserDialog.tsx |   const ready = confirmText === CONFIRM_PHRASE && reason.trim().length > 0; |   const ready = confirmText === CONFIRM_PHRASE;
 * @mutate supabase/functions/admin-support-reply/index.ts |     const formReply = !!guest \|\| lockedOut |     const formReply = !!guest
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, fireEvent, waitFor, renderHook, act } from "@testing-library/react";
import { blankComments } from "../helpers/blankNonCode";
import type { Database } from "@/integrations/supabase/types";

const invokeMock = vi.fn();
const strikeCount = vi.fn(() => Promise.resolve({ count: 2 as number | null, error: null as { message: string } | null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    from: () => ({ select: () => ({ eq: () => ({ in: () => strikeCount() }) }) }),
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
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: vi.fn(() => Promise.resolve(true)) }));

import { FormalWarningDialog, strikeOutcome } from "@/components/admin/FormalWarningDialog";
import { DeleteUserDialog } from "@/components/admin/DeleteUserDialog";
import {
  banLiftedToast,
  emailChangeToast,
  formalWarningToast,
  manualVerifyToast,
  resetPasswordToast,
} from "@/components/admin/adminActionToasts";
import { SUPPORT_CLOSE_DRAFT, SUPPORT_FILTER_PILLS, useSupportCloseDraft } from "@/components/admin/supportCloseDraft";
import { stalledReviewNote } from "@/components/admin/stalledReviewNote";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];
const ROOT = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const code = (p: string) => blankComments(read(p));
const marie = { id: "p1", user_id: "u1", full_name: "Marie Beaumont", email: "marie@example.com" } as unknown as Profile;

beforeEach(() => {
  invokeMock.mockReset();
  toastSuccess.mockReset();
  toastError.mockReset();
  strikeCount.mockClear();
});

describe("Q4-42 admin rail and words", () => {
  it("FTU-1660: the unpinned pin glyph is not rendered on a touch screen", () => {
    const src = code("src/components/admin/AdminSidebar.tsx");
    const unpinned = src.match(/: "opacity-0 group-hover\/item:opacity-60[^"]*"/)?.[0] ?? "";
    expect(unpinned).toContain("[@media(pointer:coarse)]:hidden");
  });

  it("FTU-1647: ban-review refusals name the rail's own words, never 'the Fraud console'", () => {
    for (const f of ["src/components/admin/BanDialog.tsx", "supabase/functions/admin-user-actions/index.ts"]) {
      const src = code(f);
      expect(src, f).not.toMatch(/Fraud console/);
      expect(src, f).toContain("Confirm or lift it under Fraud → Ban settlement reviews first.");
    }
    expect(code("src/components/admin/adminNavGroups.tsx")).toMatch(/\{ id: "fraud", label: "Fraud"/);
    expect(code("src/components/admin/AdminBanEvasionReview.tsx")).toContain('title="Ban settlement reviews"');
  });
});

describe("Q4-42 warnings", () => {
  it("FTU-1637: Suspend / Ban has no Warning tier, and Formal warning's dialog says Formal warning", async () => {
    const ban = code("src/components/admin/BanDialog.tsx");
    expect(ban).not.toMatch(/key: "warning"/);
    expect(ban).not.toMatch(/action: "warning"/);
    render(<FormalWarningDialog profile={marie} onClose={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Formal warning" })).toBeInTheDocument();
    expect(screen.queryByText(/Issue manual strike/)).toBeNull();
    await waitFor(() => expect(strikeCount).toHaveBeenCalled());
  });

  it("FTU-1638: the dialog shows the count on record and names what the next strike does", async () => {
    render(<FormalWarningDialog profile={marie} onClose={vi.fn()} />);
    expect(await screen.findByText(/On record: 2 strikes\. This will be strike 3: a 7-day suspension\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Issue strike 3: suspend 7 days" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByText(/On record: 2 strikes\. No strike is added\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send warning, no strike" })).toBeInTheDocument();
    expect(strikeOutcome(0).button).toBe("Issue strike 1");
    expect(strikeOutcome(1).button).toBe("Issue strike 2: final warning");
  });

  it("FTU-1638: a bypass adds no strike row, changes no standing, and says no strike was added", () => {
    const src = code("supabase/functions/admin-user-actions/index.ts");
    const branch = src.slice(src.indexOf("if (bypassStrike) {"), src.indexOf("const effectivePriorStrikes"));
    expect(branch.length).toBeGreaterThan(200);
    expect(branch).not.toMatch(/user_violations/);
    expect(branch).toContain("strike_added: false");
    expect(branch).toContain("A warning from our team (no strike added)");
    expect(branch).not.toContain("admin_apply_account_action");
    expect(branch).toMatch(/return new Response/);
    // The old courtesy lowered the number in the email and still saved a counted row.
    expect(src).not.toMatch(/Math\.max\(0, \(priorStrikes \|\| 0\) - 1\)/);
    expect(noticeInSpanish("A warning from our team (no strike added)")).toBe("Una advertencia de nuestro equipo (sin penalización)");
  });
});

describe("Q4-42 admin confirmations", () => {
  it("FTU-1639: Formal warning confirms the strike, what it did, and that the email failed", async () => {
    invokeMock.mockResolvedValue({ data: { success: true, strike_number: 3, action_taken: "suspension", email_sent: false }, error: null });
    const onSuccess = vi.fn();
    render(<FormalWarningDialog profile={marie} onClose={vi.fn()} onSuccess={onSuccess} />);
    await screen.findByText(/On record: 2 strikes/);
    fireEvent.change(screen.getByPlaceholderText(/You left the poster's gate open/i), { target: { value: "Rude to the poster." } });
    fireEvent.click(screen.getByRole("button", { name: "Issue strike 3: suspend 7 days" }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(toastSuccess).toHaveBeenCalledWith("Strike 3: suspended for 7 days. The email didn't go out, so tell them directly.", undefined);
  });

  it("FTU-1639: every admin account dialog reads the server's answer into a confirmation", () => {
    expect(formalWarningToast({ strike_number: 2, action_taken: "final_warning", email_sent: true })).toBe("Strike 2 recorded: the final warning banner is on. Email sent.");
    expect(formalWarningToast({ strike_number: 1, action_taken: "note", email_sent: true })).toBe("Warning sent with no strike added. Email sent.");
    expect(manualVerifyToast({ email_sent: false })).toBe("ID marked verified. The email didn't go out, so tell them directly.");
    expect(resetPasswordToast({ email_sent: true }, "x@y.com")).toBe("Reset link emailed to x@y.com.");
    expect(emailChangeToast({ notice_email_sent: true, new_address_email_sent: true })).toBe("Sign-in email changed. The old address was told.");
    for (const [f, fn] of [
      ["src/components/admin/ResetPasswordDialog.tsx", "resetPasswordToast(data"],
      ["src/components/admin/ManualVerifyDialog.tsx", "manualVerifyToast(data"],
      ["src/components/admin/EditEmailDialog.tsx", "emailChangeToast(data"],
      ["src/components/admin/FormalWarningDialog.tsx", "formalWarningToast(data"],
    ] as const) {
      expect(code(f), f).toContain(`confirmConsequential(${fn}`);
    }
  });

  it("FTU-1673: Lift Ban confirms it, and says when the member couldn't be notified", () => {
    expect(banLiftedToast("Marie Beaumont", true)).toBe("Ban lifted. Marie Beaumont was told.");
    expect(banLiftedToast("Marie Beaumont", false)).toBe("Ban lifted, but Marie Beaumont couldn't be notified. Tell them directly.");
    expect(code("src/components/admin/adminusers/useAdminUserActions.ts")).toContain("confirmConsequential(banLiftedToast(profile.full_name, !notifyErr));");
  });
});

describe("Q4-42 member hears back", () => {
  it("FTU-1645: Resolve or Dismiss on an unanswered ticket opens the closing note instead of closing in silence", () => {
    const close = vi.fn();
    const { result, rerender } = renderHook(({ n }) => useSupportCloseDraft({ replyCount: () => n, close }), { initialProps: { n: 0 as number | null } });
    act(() => result.current.closeOrDraft("t1", true, "dismissed"));
    expect(close).not.toHaveBeenCalled();
    expect(result.current.openWithFor("t1")?.text).toBe(SUPPORT_CLOSE_DRAFT);
    expect(result.current.openWithFor("t2")).toBeUndefined();
    rerender({ n: 1 });
    act(() => result.current.closeOrDraft("t1", true, "resolved"));
    expect(close).toHaveBeenCalledWith("t1", "resolved");
    rerender({ n: 0 });
    act(() => result.current.closeOrDraft("t3", false, "dismissed"));
    expect(close).toHaveBeenCalledWith("t3", "dismissed");
    expect(SUPPORT_FILTER_PILLS.map((p) => p.label)).toEqual(["Pending", "Resolved", "Dismissed", "All"]);
    const support = code("src/components/admin/AdminSupport.tsx");
    expect(support).toContain("openWith={openWithFor(ticket.id)}");
    expect(support).toMatch(/onClick=\{\(\) => closeOrDraft\(ticket\.id, [^)]*"dismissed"\)\}/);
    expect(support).toMatch(/\(filter !== "resolved" && !dismissedOnly\) \|\| row\.status === filter/); // ADM-22: each closed tab keeps its own
    expect(code("src/components/admin/SupportReply.tsx")).toMatch(/setText\(openText\);\s*setResolve\(canResolve\);\s*setOpen\(true\);/);
  });

  it("FTU-1645 (review): the closing note promises nothing the app doesn't do", () => {
    expect(SUPPORT_CLOSE_DRAFT).not.toMatch(/reopen/i);
    expect(SUPPORT_CLOSE_DRAFT).toBe("Thanks for writing in. We've closed this request. If you still need help, just write back and we'll pick it up.");
  });

  it("FTU-1645 (review): a drafted Dismiss stays dismissed after the send, and spam can still close quietly", () => {
    const close = vi.fn();
    const { result } = renderHook(() => useSupportCloseDraft({ replyCount: () => 0, close }));
    expect(result.current.closeLabel("t1", "dismissed")).toBe("Dismiss");
    act(() => result.current.closeOrDraft("t1", true, "dismissed"));
    expect(result.current.closeLabel("t1", "dismissed")).toBe("Dismiss without reply");
    expect(result.current.closeLabel("t2", "resolved")).toBe("Resolve");
    // The send closed it as resolved: the hook moves it to dismissed.
    act(() => result.current.afterSent("t1", true));
    expect(close).toHaveBeenCalledWith("t1", "dismissed");
    expect(result.current.openWithFor("t1")).toBeUndefined();
    // Unticked "Mark resolved": nothing is closed behind the admin's back.
    close.mockClear();
    act(() => result.current.closeOrDraft("t4", true, "dismissed"));
    act(() => result.current.afterSent("t4", false));
    expect(close).not.toHaveBeenCalled();
    // A drafted Resolve needs nothing more after the send.
    act(() => result.current.closeOrDraft("t5", true, "resolved"));
    act(() => result.current.afterSent("t5", true));
    expect(close).not.toHaveBeenCalled();
    // Spam: press Dismiss, then "Dismiss without reply" closes with no message.
    act(() => result.current.closeOrDraft("t6", true, "dismissed"));
    act(() => result.current.closeOrDraft("t6", true, "dismissed"));
    expect(close).toHaveBeenCalledWith("t6", "dismissed");
    expect(result.current.openWithFor("t6")).toBeUndefined();
    const support = code("src/components/admin/AdminSupport.tsx");
    expect(support).toContain("onSent={(closed) => { afterReply(); afterSent(ticket.id, closed); }}");
    expect(support).toContain('{closeLabel(ticket.id, "dismissed")}');
    expect(support).toContain('{closeLabel(ticket.id, "resolved")}');
    expect(code("src/components/admin/SupportReply.tsx")).toContain('onSent((result.resolve ?? (result.resolved ? "resolved" : "")) === "resolved");');
  });

  it("FTU-1657: Mark Reviewed messages both sides in their team thread, and the row links to message them", () => {
    expect(stalledReviewNote("Mow the lawn")).toBe('Our team is looking at "Mow the lawn". Your money is safe while we sort it out. We\'ll message you here with what happens next.');
    const src = code("src/components/admin/AdminStalledJobs.tsx");
    expect(src).toMatch(/rpc\("admin_send_team_message", \{ p_user_id: id, p_content: content \}\)/);
    expect(src).toMatch(/\[row\.customer_id, row\.helper_id\]/);
    expect(src).toContain("const notTold = await tellBothSides(row);");
    expect(src).toContain("teamThreadLink(row.customer_id)");
    expect(src).toContain("teamThreadLink(row.helper_id)");
  });

  it("FTU-1654: admin delete needs the reason they'll read, sends it, and lists what is kept", async () => {
    invokeMock.mockResolvedValue({ data: { success: true, email_sent: true }, error: null });
    render(<DeleteUserDialog profile={marie} onClose={vi.fn()} onSuccess={vi.fn()} />);
    expect(screen.queryByText(/All user data will be removed/)).toBeNull();
    expect(screen.getByText(/Kept without their name: payment records/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Type DELETE to confirm/), { target: { value: "DELETE" } });
    const btn = screen.getByRole("button", { name: /Delete Permanently/ });
    expect(btn).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Reason they'll read"), { target: { value: "Repeated fake listings." } });
    expect(btn).not.toBeDisabled();
    fireEvent.click(btn);
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("admin-delete-user", { body: { userId: "u1", reason: "Repeated fake listings." } }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Account deleted. They were emailed the reason.", undefined));
    const fn = code("supabase/functions/admin-delete-user/index.ts");
    expect(fn).toMatch(/if \(!reason\) \{/);
    expect(fn).toContain('templateName: "admin_account_closed"');
    expect(fn.indexOf('templateName: "admin_account_closed"')).toBeGreaterThan(fn.indexOf("auth.admin.deleteUser(userId)"));
  });

  it("FTU-1542: a locked-out member's support reply sends them to the form, and the ban screen says replies come by email", () => {
    const src = code("supabase/functions/admin-support-reply/index.ts");
    expect(src).toMatch(/const lockedOut = !!member && isLockedOut\(member\.ban_status/);
    expect(src).toMatch(/const formReply = !!guest \|\| lockedOut\b/);
    expect(src).toContain(".select('full_name, email, ban_status, auto_suspended_until')");
    expect(src).toMatch(/ctaUrl: formReply\s*\?/);
    expect(src).toContain("ctaLabel: formReply ? 'Write back to us' : 'Reply in the app',");
    expect(code("src/pages/auth/AccountBanned.tsx")).toContain('wordInLang("fd.ban.replyByEmail"');
    expect(read("src/lib/i18n/esFrontDoor.ts")).toContain('"fd.ban.replyByEmail":');
  });

  it("FTU-1653: admin email change tells the new address, undoes a half change, and 'not me' reaches a person", () => {
    const fn = code("supabase/functions/admin-update-email/index.ts");
    const failed = fn.slice(fn.indexOf("if (profileErr) {"), fn.indexOf("if (profileErr) {") + 900);
    expect(failed).toContain("updateUserById(userId, { email: oldEmail");
    expect(failed).toContain("status: 500");
    expect(fn).toContain("React.createElement(AdminNewLoginEmail, { newEmail: normalizedEmail })");
    expect(fn).toContain("new_address_email_sent: newNoticeResult.ok");
    const tpl = code("supabase/functions/_shared/email-templates/email-changed.tsx");
    const adminTpl = tpl.slice(tpl.indexOf("export const AdminEmailChangedEmail"), tpl.indexOf("const ADMIN_CHANGE_NOT_ME_URL"));
    expect(adminTpl).toContain(`label="This wasn't me: contact us"`);
    expect(adminTpl).not.toContain("/forgot-password");
    expect(tpl).toContain("encodeURIComponent('My login email was changed')");
  });

  it("FTU-0755: a retake request reads as a retake, with the team's note, and never says 'upload' or 'only once'", () => {
    const sheet = code("src/components/identity/IdentityCheckSheet.tsx");
    expect(sheet).toMatch(/profile\?\.idv_status === "not_started"/);
    expect(sheet).toContain('t(retake ? "idv.retakeTitle" : "idv.startTitle")');
    expect(sheet).toMatch(/retake\s*\? t\("idv\.retakeLead"/);
    expect(read("src/lib/i18n/enIdentity.ts")).toContain('"idv.retakeTitle": "Retake your ID photos"');
    expect(read("src/lib/i18n/esIdentity.ts")).toContain('"idv.retakeLead":');
    const fn = code("supabase/functions/admin-user-actions/index.ts");
    const branch = fn.slice(fn.indexOf("if (action === 'request_id_reupload')"), fn.indexOf("if (action === 'reset_password')"));
    expect(branch).not.toMatch(/upload a clearer|get you started|setting you up/i);
    expect(branch).toContain("ctaLabel: 'Retake my ID photos'");
    expect(noticeInSpanish("Please retake your ID photos")).toBe("Vuelva a tomar las fotos de su identificación");
  });
});
