/**
 * Fix queue 12-03, packet Q3-36 (Admin: AdminBanReview, BanDialog, ActionsTab). One test per finding, each named
 * by its id.
 *
 * @mutate src/components/admin/BanDialog.tsx |           duration_days: parseInt(duration),\n          reason_category: reasonCategory,\n          reason_note: reasonNote.trim(),\n          private_note: privateNote.trim(),\n |           duration_days: parseInt(duration),\n          reason_category: reasonCategory,\n          reason_note: reasonNote.trim(),\n
 * @mutate src/components/admin/BanDialog.tsx | <label htmlFor="ban-member-reason" className="block text-ds-13 font-medium text-foreground">Reason they&rsquo;ll read</label> | <label htmlFor="ban-member-reason" className="block text-ds-13 font-medium text-foreground">Reason note</label>
 * @mutate src/components/admin/AdminBanReview.tsx |             Reason they&rsquo;ll read (shown on their account screen) |             Ban reason
 * @mutate src/components/admin/AdminBanReview.tsx |       return withoutTestRows(collapsed).sort(bySoonestRestrictionEnd); |       return withoutTestRows(collapsed);
 * @mutate src/components/admin/userDetail/ActionsTab.tsx |             disabled={isBannedStanding}\n |
 * @mutate src/components/admin/AdminJobs.tsx | as ${jobStatusLabel(overrideStatus).toLowerCase()}. | as ${overrideStatus}.
 * @mutate supabase/migrations/20261209120100_ban_review_holds_restriction_and_warning_never_lowers_a_ban.sql |       IF v_case_opened IS NOT NULL THEN | IF false THEN
 * @mutate supabase/migrations/20261209120100_ban_review_holds_restriction_and_warning_never_lowers_a_ban.sql |       AND p_action IN ('warning', 'formal_warning', 'final_warning', 'suspension')) | AND false)
 * @mutate supabase/functions/admin-user-actions/index.ts | if (/already_banned/.test(applyErr.message)) return json(409, { error: ALREADY_BANNED_MESSAGE, code: 'already_banned' }) |
 * @mutate src/components/admin/BanDialog.tsx | .filter((opt) => !(opt.key === "temporary" && temporaryBlocked)) | .filter(() => true)
 * @mutate src/components/admin/FormalWarningDialog.tsx |             disabled={busy \|\| !note.trim() \|\| banned} |             disabled={busy \|\| !note.trim()}
 * @mutate src/pages/home/applyErrorCopy.ts |   "Your account is temporarily restricted. Please try again later.":\n    "You can’t apply to jobs for now. Questions? Message our team from Help.",\n |
 * @mutate supabase/functions/admin-user-actions/index.ts |         emailResult = await queueEmail(admin, {\n          to: profile.email,\n          subject: notice.title, |         emailResult = { ok: false }; void ({\n          to: profile.email,\n          subject: notice.title,
 * @mutate src/components/admin/BanDialog.tsx |       if (missed) toast.warning(missed); |
 * @mutate src/components/admin/AdminBanReview.tsx |           restriction_ends_at: r.review_due_at ?? nameById | restriction_ends_at: nameById
 * @mutate src/pages/home/applyErrorCopy.ts |   if (message === "applications_paused") return applicationsPausedCopy(detail); |
 * @mutate supabase/migrations/20261209120500_applications_paused_names_its_end.sql |     RAISE EXCEPTION 'applications_paused' |     RAISE EXCEPTION 'Your account is temporarily restricted. Please try again later.'
 * @mutate src/components/admin/userDetail/ActionsTab.tsx |                 Lift the ban first\n |
 * @mutate src/components/admin/RestrictApplicationsDialog.tsx |               It ends on its own, and no one has to lift it. | Please try again later.
 * @mutate supabase/functions/admin-user-actions/accountActionNotice.ts |       preheader: `Your account is suspended until ${end}.`, |       preheader: `Your account is paused until ${end}.`,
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
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/lib/notifications", () => ({ createNotification: (...a: unknown[]) => createNotificationMock(...a) }));
vi.mock("@/lib/adminAudit", () => ({ logAdminAction: (...a: unknown[]) => logAdminActionMock(...a) }));
vi.mock("@/lib/biometricGate", () => ({ requireBiometric: async () => true }));
vi.mock("@/components/admin/AdminUserNotes", () => ({ default: () => null }));
vi.mock("@/components/admin/UserVerificationHistory", () => ({ default: () => null }));
vi.mock("@/components/admin/userDetail/UserAuditLog", () => ({ UserAuditLog: () => null }));
vi.mock("@/components/admin/userDetail/DeclutterAmountsOwed", () => ({ DeclutterAmountsOwed: () => null }));
vi.mock("@/components/admin/userDetail/DeclutterManagers", () => ({ DeclutterManagers: () => null }));
vi.mock("@/components/admin/userDetail/DeclutterMemberStrikes", () => ({ DeclutterMemberStrikes: () => null }));
vi.mock("@/components/admin/userDetail/ActiveRestriction", () => ({ ActiveRestriction: () => null }));
vi.mock("@/components/admin/RestrictApplicationsDialog", () => ({ RestrictApplicationsDialog: () => null }));
vi.mock("@/components/admin/AdminMessageUserDialog", () => ({ AdminMessageUserDialog: () => null }));

import { BanDialog } from "@/components/admin/BanDialog";
import { FormalWarningDialog } from "@/components/admin/FormalWarningDialog";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { ActionsTab } from "@/components/admin/userDetail/ActionsTab";
import { Tabs } from "@/components/ui/tabs";
import { bySoonestRestrictionEnd, restrictionEndsLabel } from "@/components/admin/banNoticeCopy";
import { resolveApplyErrorCopy } from "@/pages/home/applyErrorCopy";
import type { Database } from "@/integrations/supabase/types";
import { toast } from "sonner";
import {
  ACCOUNT_ACTION_MISTAKE_LINE,
  accountActionNotice,
} from "../../../supabase/functions/admin-user-actions/accountActionNotice";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];
const root = resolve(__dirname, "..", "..", "..");
const src = (p: string) => blankComments(readFileSync(resolve(root, p), "utf8"));

const profile = { id: "p1", user_id: "member-1", full_name: "Marie Beaumont", idv_status: null } as unknown as Profile;

beforeEach(() => {
  getUserMock.mockReset();
  getUserMock.mockResolvedValue({ data: { user: { id: "admin-1" } } });
  invokeMock.mockReset();
  invokeMock.mockResolvedValue({ data: { success: true, email_sent: true, notified: true }, error: null });
  vi.mocked(toast.warning).mockReset();
  createNotificationMock.mockReset();
  logAdminActionMock.mockReset();
  fromMock.mockReset();
  fromMock.mockImplementation(() => {
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.limit = () => Promise.resolve({ data: [], error: null });
    // FormalWarningDialog counts the strikes on record (.in(...)): none here.
    chain.in = () => Promise.resolve({ count: 0, error: null });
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
    // FTU-1640: the member's notice is sent by the server now, never from the browser.
    expect(createNotificationMock).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
    expect(logAdminActionMock.mock.calls[0][3]).toMatchObject({ private_note: "SECRET call notes from the buyer" });
  });

  it("FTU-1640: the admin is told when the member's email didn't go out", async () => {
    invokeMock.mockResolvedValue({ data: { success: true, email_sent: false, notified: true }, error: null });
    const onSuccess = vi.fn();
    render(<BanDialog profile={profile} onClose={vi.fn()} onSuccess={onSuccess} />);
    fireEvent.change(screen.getByLabelText(/Reason they.ll read/), { target: { value: "Spam listings." } });
    fireEvent.click(screen.getByRole("button", { name: /Ban for 7 days/ }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(toast.warning).toHaveBeenCalledWith("The action is in place, but their email didn’t go out. They got the app notice only.");
    expect(createNotificationMock).not.toHaveBeenCalled();
  });

  it("FTU-1640: notice copy: plain titles, end date in CT, the member-facing reason, a reply line", () => {
    const until = new Date("2026-12-09T21:00:00Z");
    expect(accountActionNotice("warning", "Spam", null).title).toBe("Final warning on your account");
    const temp = accountActionNotice("temporary", "You asked a buyer to pay you on Cash App.", until);
    expect(temp.title).toBe("Account suspended until Wed, Dec 9, 3:00 PM CT");
    expect(temp.bellMessage).toContain("You asked a buyer to pay you on Cash App.");
    expect(accountActionNotice("permanent", "Fraud", null).title).toBe("Account permanently banned");
    expect(ACCOUNT_ACTION_MISTAKE_LINE).toBe("Think this is a mistake? Reply to this email.");
    for (const k of ["warning", "temporary", "permanent"] as const) {
      const n = accountActionNotice(k, "x", until);
      for (const line of [n.title, n.bellMessage, n.lead, n.preheader]) {
        expect(line).not.toMatch(/[\u{1F300}-\u{1FAFF}☀-➿]|—|\badmin\b/iu);
      }
    }
  });

  it("FTU-1640: apply_account_action always emails the member (AdminActionEmail, no preference check) and returns email_sent", () => {
    const edge = blankComments(readFileSync(resolve(root, "supabase/functions/admin-user-actions/index.ts"), "utf8"));
    const start = edge.indexOf("if (action === 'apply_account_action') {");
    const end = edge.indexOf("if (!profile?.email) {", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const branch = edge.slice(start, end);
    const applied = branch.indexOf("admin.rpc('admin_apply_account_action'");
    const bell = branch.indexOf("await notifyUser({");
    const render = branch.indexOf("React.createElement(AdminActionEmail, {");
    const queued = branch.indexOf("emailResult = await queueEmail(admin, {");
    expect(applied).toBeGreaterThan(-1);
    expect(bell).toBeGreaterThan(applied);
    expect(render).toBeGreaterThan(applied);
    expect(queued).toBeGreaterThan(render);
    expect(branch).toContain("accountActionNotice(kind, reason,");
    expect(branch).toContain("body: ACCOUNT_ACTION_MISTAKE_LINE");
    expect(branch).toContain("...emailStatusFields(emailResult)");
    expect(branch).toContain("templateName: 'admin_account_action'");
    // Transactional: nothing in the branch reads a notification preference.
    expect(branch).not.toMatch(/email_system_alerts|notification_preferences|create-notification/);
  });

  it("FTU-1628: the ban-review confirm note says the member reads it, in the member's voice", () => {
    const s = src("src/components/admin/AdminBanReview.tsx");
    expect(s).toContain("Reason they&rsquo;ll read (shown on their account screen)");
    expect(s).toContain("e.g. You asked for payment off the app three times after a warning.");
    expect(s).not.toContain("clear intent");
  });

  it("FTU-1633: each case shows when its restriction ends, soonest first", () => {
    const now = new Date("2026-12-07T12:00:00Z");
    // The restriction holds until an admin decides (sweep below), so the card says when a decision is due.
    expect(restrictionEndsLabel("2026-12-09T21:00:00Z", now)).toBe(
      "Decide by Wed, Dec 9, 3:00 PM CT (in 3 days). The restriction stays on until you do.",
    );
    expect(restrictionEndsLabel("2026-12-06T21:00:00Z", now)).toBe(
      "Past due since Sun, Dec 6, 3:00 PM CT. The restriction stays on until you decide.",
    );
    expect(restrictionEndsLabel(null, now)).toBeNull();
    const rows = [
      { id: "late", restriction_ends_at: "2026-12-12T00:00:00Z" },
      { id: "none", restriction_ends_at: null },
      { id: "soon", restriction_ends_at: "2026-12-08T00:00:00Z" },
    ];
    expect([...rows].sort(bySoonestRestrictionEnd).map((r) => r.id)).toEqual(["soon", "late", "none"]);
    const s = src("src/components/admin/AdminBanReview.tsx");
    expect(s).toContain("auto_suspended_until");
    // Once held, the card reads the ORIGINAL end the sweep recorded, never the moving column.
    expect(s).toContain("restriction_ends_at: r.review_due_at ?? nameById.get(r.user_id)?.auto_suspended_until ?? null");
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
      // Visible too (a title tooltip never shows on a phone), and tied to the button.
      const hint = document.querySelector("[data-formal-warning-hint]");
      expect(hint).toHaveTextContent("Lift the ban first");
      expect(btn).toHaveAttribute("aria-describedby", hint!.id);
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
    expect(document.querySelector("[data-formal-warning-hint]")).toBeNull();
  });

  it("FTU-1655: status override and removal notices use member words, not the raw status or 'admin'", () => {
    const s = src("src/components/admin/AdminJobs.tsx");
    // JOB-573: one name for the actor in every member-facing admin notice, the backout notice's "Helpr support".
    expect(s).toContain('title: "Helpr support updated your job"');
    expect(s).toContain('title: "Helpr support removed your job"');
    expect(s).toContain("jobStatusLabel(overrideStatus).toLowerCase()");
    expect(s).not.toContain("was set to ${overrideStatus} by an admin");
    expect(s).not.toContain("Job removed by admin");
  });

  it("FTU-1633: the expiry sweep holds an open ban-review case instead of saying 'open again'", () => {
    // Behaviour: node src/test/pglite/banReviewHoldsRestriction.pglite.mjs (red on the definitions before it).
    const defs = effectiveDefs(resolve(root, "supabase/migrations"));
    const body = blankSqlComments(defs.get("sweep_expired_auto_bans")!.stmt);
    const hold = body.search(/action_taken\s*=\s*'pending_ban_review'/);
    const skip = body.search(/IF v_case_opened IS NOT NULL THEN[\s\S]*?CONTINUE;/);
    const lift = body.search(/SET ban_status = 'active'/);
    const reopened = body.indexOf("'Your account is open again'");
    expect(hold).toBeGreaterThan(-1);
    expect(skip).toBeGreaterThan(hold);
    expect(lift).toBeGreaterThan(skip);
    expect(reopened).toBeGreaterThan(skip);
    expect(body).toContain("'Your pause is still on'");
  });

  it("FTU-1636: the server refuses a warning or strike on a banned account (already_banned)", () => {
    const defs = effectiveDefs(resolve(root, "supabase/migrations"));
    const body = blankSqlComments(defs.get("admin_apply_account_action")!.stmt);
    expect(body).toMatch(
      /IN \('banned', 'temp_banned', 'permanently_banned'\)\s+AND p_action IN \('warning', 'formal_warning', 'final_warning', 'suspension'\)\)\s+OR \(v_old = 'permanently_banned' AND p_action = 'temporary'\) THEN\s+RAISE EXCEPTION 'already_banned'/,
    );
    // Before the first write.
    expect(body.indexOf("'already_banned'")).toBeLessThan(body.indexOf("INSERT INTO public.user_bans"));
    const edge = blankComments(readFileSync(resolve(root, "supabase/functions/admin-user-actions/index.ts"), "utf8"));
    expect(edge.match(/\/already_banned\/\.test\(applyErr\.message\)/g)?.length).toBe(2);
    expect(edge).toContain("error: ALREADY_BANNED_MESSAGE, code: 'already_banned'");
  });

  // BanDialog has no Warning tier since FTU-1637 (train); a warning goes through Formal warning, covered below.
  it("FTU-1636: BanDialog offers no Temp Ban on a permanently banned account (a timed ban would shorten it)", () => {
    render(<BanDialog profile={{ ...profile, ban_status: "permanently_banned" } as Profile} onClose={vi.fn()} onSuccess={vi.fn()} />);
    expect(screen.queryByRole("radio", { name: /Temp Ban/ })).toBeNull();
    expect(screen.getByRole("radio", { name: /Perm Ban/ })).toBeInTheDocument();
  });

  it("FTU-1636: BanDialog still offers Temp Ban on a temp-banned account", () => {
    render(<BanDialog profile={{ ...profile, ban_status: "temp_banned" } as Profile} onClose={vi.fn()} onSuccess={vi.fn()} />);
    expect(screen.getByRole("radio", { name: /Temp Ban/ })).toBeInTheDocument();
  });

  it.each(["banned", "temp_banned", "permanently_banned"])("FTU-1636: FormalWarningDialog will not strike a %s account", (status) => {
    render(<FormalWarningDialog profile={{ ...profile, ban_status: status } as Profile} onClose={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This account is already banned. Lift the ban first if you want to warn instead.",
    );
    fireEvent.change(screen.getByLabelText(/Note to the member/), { target: { value: "Left the gate open." } });
    expect(screen.getByRole("button", { name: /Issue strike/ })).toBeDisabled();
  });

  it("FTU-1636: FormalWarningDialog still strikes an account in good standing", () => {
    render(<FormalWarningDialog profile={{ ...profile, ban_status: "active" } as Profile} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/Note to the member/), { target: { value: "Left the gate open." } });
    expect(screen.getByRole("button", { name: /Issue strike/ })).not.toBeDisabled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("FTU-1658: the applications restriction no longer says 'try again later' (old sentence kept as a fallback)", () => {
    const copy = resolveApplyErrorCopy("Your account is temporarily restricted. Please try again later.");
    expect(copy).toBe("You can’t apply to jobs for now. Questions? Message our team from Help.");
  });

  it("FTU-1658: the admin's Restrict applications dialog quotes what the Helpr now reads, not 'try again later'", () => {
    const dialog = src("src/components/admin/RestrictApplicationsDialog.tsx");
    expect(dialog).not.toMatch(/try again later/i);
    expect(dialog).toContain("You can&rsquo;t apply to jobs until &lt;the end date&gt;. Questions? Message our team from Help.");
    expect(dialog).toContain("It ends on its own, and no one has to lift it.");
  });

  it("FTU-1640: a temporary ban says 'suspended' in the bell and the email, and never promises it opens on its own", () => {
    const n = accountActionNotice("temporary", "x", new Date("2026-12-09T21:00:00Z"));
    for (const line of [n.title, n.bellMessage, n.preheader, n.lead]) {
      expect(line).toContain("suspended until Wed, Dec 9, 3:00 PM CT");
      expect(line).not.toMatch(/\bpaused\b|on its own/i);
    }
    expect(n.lead).toContain("We'll let you know when it opens again.");
  });

  it("FTU-1658: applications_paused names its end date in CT", () => {
    expect(resolveApplyErrorCopy("applications_paused", "2030-03-04T21:00:00Z")).toBe(
      "You can’t apply to jobs until Mon, Mar 4, 3:00 PM CT. Questions? Message our team from Help.",
    );
    // No (or an unreadable) date still gets a sentence, never the raw code or "try again".
    expect(resolveApplyErrorCopy("applications_paused")).toBe("You can’t apply to jobs for now. Questions? Message our team from Help.");
    expect(resolveApplyErrorCopy("applications_paused", "not a date")).toBe("You can’t apply to jobs for now. Questions? Message our team from Help.");
    const defs = effectiveDefs(resolve(root, "supabase/migrations"));
    const body = blankSqlComments(defs.get("block_shadowbanned_applications")!.stmt);
    expect(body).toMatch(/RAISE EXCEPTION 'applications_paused'\s+USING DETAIL = /);
    expect(body).not.toContain("Please try again later");
    // useApplyFlow hands DETAIL through.
    const flow = src("src/pages/home/useApplyFlow.ts");
    expect(flow.match(/resolveApplyErrorCopy\([^\n]*\.details\)/g)?.length).toBe(2);
  });

  it("FTU-1658: the Spanish reader gets the same sentence in Spanish", async () => {
    const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
    try {
      setLang("es");
      await ensureLangLoaded();
      const copy = resolveApplyErrorCopy("applications_paused", "2030-03-04T21:00:00Z");
      expect(copy).toMatch(/^No puede solicitar trabajos hasta el .+ CT\. ¿Preguntas\? Escríbanos desde Ayuda\.$/);
      expect(resolveApplyErrorCopy("applications_paused")).toBe("Por ahora no puede solicitar trabajos. ¿Preguntas? Escríbanos desde Ayuda.");
    } finally {
      __resetLangForTests();
    }
  });
});
