/**
 * Fix queue 12-03, packet Q4-42 (second pass, 12-9): FTU-1648. Lifting a ban
 * emails the member (a banned member may never open the bell again), and a
 * lifted ban settlement review says the automatic match was a mistake.
 *
 * Runs the REAL admin-user-actions source through the edge harness. A lifted
 * review's bell row is written there (server-audited); the Users unban and the
 * auto-restrict reverse skip their own row when the server already wrote one.
 *
 * @mutate supabase/functions/admin-user-actions/index.ts |       if (wasBanned && reopened) { |       if (false) {
 * @mutate supabase/functions/admin-user-actions/index.ts |           const copy = banLiftEmail(liftedReview) |           const copy = banLiftEmail(false)
 * @mutate supabase/functions/admin-user-actions/index.ts |       if (wasBanned && reopened && liftedReview) { |       if (false) {
 * @mutate src/lib/adminBanStatus.ts |     liftedReview: d.liftedReview === true, |     liftedReview: false,
 * @mutate src/components/admin/adminusers/useAdminUserActions.ts |     const { error: notifyErr } = liftedReview ? { error: null } : await |     const { error: notifyErr } = await
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { resetStripeMock } from "../edge/mocks/stripe";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { queuedEmails, emailRenders, resetEmailMocks } from "../edge/mocks/email";
import {
  banLiftEmail,
  banLiftFalseMatchMessage,
} from "../../../supabase/functions/_shared/accountReopenedNotice";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "../helpers/blankNonCode";

const clientInvoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...a: unknown[]) => clientInvoke(...a) } },
}));
import { setProfileBanStatus } from "@/lib/adminBanStatus";

const MEMBER = "member-1";
const json = async (res: Response) => JSON.parse(await res.text()) as Record<string, unknown>;

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
});
afterEach(() => vi.unstubAllGlobals());

async function setBan(banStatus: string, before: string) {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", SUPABASE_ANON_KEY: "anon" });
  scenario.authUser = { id: "admin-1", email: "admin@example.test" };
  scenario.rpc.has_role = true;
  scenario.reads.profiles = { rows: [{ user_id: MEMBER, email: "m@example.test", full_name: "Mo", ban_status: before }] };
  const fn = await loadEdgeFunction("admin-user-actions");
  return fn.fetch(fn.request({ headers: { Authorization: "Bearer admin-jwt" }, body: { action: "set_ban_status", userId: MEMBER, banStatus } }));
}

const rendered = () => JSON.stringify(emailRenders);
const bells = () => scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert").map((w) => w.payload);
const code = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));

describe("Q4-42 FTU-1648: a ban lift tells the member", () => {
  it("FTU-1648: lifting a ban settlement review emails the member that the match was a mistake", async () => {
    scenario.rpc.lift_ban_settlement_review = { lifted: true, ban_status: "active", suspended_until: null };
    const res = await setBan("active", "permanently_banned");
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body).toMatchObject({ success: true, liftedReview: true, email_sent: true });
    expect(queuedEmails).toHaveLength(1);
    expect(queuedEmails[0]).toMatchObject({ to: "m@example.test", subject: "Your account is open again", templateName: "admin_ban_lifted" });
    expect(rendered()).toContain("Your Louisiana Helpr account is open again. Sorry for the trouble.");
    expect(rendered()).toContain("It was linked to another account by mistake.");
    expect(bells()).toEqual([expect.objectContaining({
      user_id: MEMBER,
      title: "Your account is open again",
      message: "Your account was linked to another account by mistake, so our team lifted the ban. You can post, apply and message as usual. Sorry for the trouble.",
      link: "/home",
    })]);
    expect(body).toMatchObject({ notified: true });
  });

  it("FTU-1648: the Users Lift Ban (no review) emails too, without the mistake line", async () => {
    scenario.rpc.lift_ban_settlement_review = { lifted: false };
    const res = await setBan("active", "temp_banned");
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ liftedReview: false, email_sent: true });
    expect(queuedEmails).toHaveLength(1);
    expect(rendered()).toContain("Your Louisiana Helpr account is open again. Sorry for the trouble.");
    expect(rendered()).not.toContain("by mistake");
    // The Users screen writes its own bell row for a plain unban.
    expect(bells()).toEqual([]);
  });

  it("FTU-1648: no lift email when the account was not banned, or stays suspended", async () => {
    scenario.rpc.lift_ban_settlement_review = { lifted: false };
    expect((await setBan("active", "final_warning")).status).toBe(200);
    expect(queuedEmails).toHaveLength(0);

    resetSupabaseMock();
    resetEmailMocks();
    // Q1413: the lift kept a suspension earned during the review.
    scenario.rpc.lift_ban_settlement_review = { lifted: true, ban_status: "temp_banned", suspended_until: new Date(Date.now() + 86_400_000).toISOString() };
    expect((await setBan("active", "permanently_banned")).status).toBe(200);
    expect(queuedEmails).toHaveLength(0);
  });

  it("FTU-1648: the copy is plain, kind, and reads in Spanish in the app", () => {
    const withMatch = banLiftEmail(true);
    expect(withMatch.paragraphs).toEqual([
      "Your Louisiana Helpr account is open again. Sorry for the trouble.",
      "It was linked to another account by mistake.",
      "You can post, apply and message as usual.",
    ]);
    expect(banLiftEmail(false).paragraphs).not.toContain("It was linked to another account by mistake.");
    const bell = banLiftFalseMatchMessage();
    for (const line of [...withMatch.paragraphs, bell]) {
      expect(line).not.toMatch(/—|community guidelines|going forward/i);
    }
    expect(noticeInSpanish(bell)).not.toBe(bell);
    expect(noticeInSpanish(bell)).toContain("por error");
  });

  it("FTU-1648: the browser callers skip their own bell row when the server already wrote one", async () => {
    clientInvoke.mockResolvedValueOnce({ data: { success: true, appliedBanStatus: "active", liftedReview: true }, error: null });
    expect((await setProfileBanStatus({ userId: MEMBER, banStatus: "active", rejectedMessage: "x" })).liftedReview).toBe(true);
    clientInvoke.mockResolvedValueOnce({ data: { success: true, appliedBanStatus: "active" }, error: null });
    expect((await setProfileBanStatus({ userId: MEMBER, banStatus: "active", rejectedMessage: "x" })).liftedReview).toBe(false);

    expect(code("src/components/admin/adminusers/useAdminUserActions.ts")).toMatch(
      /\(\{ liftedReview \} = await setProfileBanStatus\([\s\S]{0,1500}liftedReview \? \{ error: null \} : await supabase\.from\("notifications"\)\.insert/,
    );
    expect(code("src/components/admin/AutoRestrictedRail.tsx")).toMatch(
      /\(\{ liftedReview \} = await setProfileBanStatus\([\s\S]{0,1200}if \(!liftedReview\) await createNotification\(/,
    );
  });
});
