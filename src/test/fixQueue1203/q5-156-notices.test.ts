/**
 * Fix queue 12-03, packet Q5-156, second pass: the member-facing notices admin actions write.
 *
 * FTU-1649: one "account open again" notice (supabase/functions/_shared/accountReopenedNotice.ts) used by the
 * ban review dismiss, the auto-restrict reverse, the unban button and the expiry sweep (SQL restated in
 * 20261204003000_account_reopened_one_notice.sql; PGlite proof: node src/test/pglite/accountReopenedNotice.pglite.mjs).
 * FTU-1668: those notices say "our team" and "Louisiana Helpr", never "an admin" / "administrator" / "from Admin".
 * @mutate supabase/functions/_shared/accountReopenedNotice.ts | ACCOUNT_REOPENED_TITLE = 'Your account is open again' | ACCOUNT_REOPENED_TITLE = 'Ban lifted'
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "../helpers/blankNonCode";
import { readdirSync } from "../helpers/trackedFiles";
import {
  ACCOUNT_REOPENED_LINK,
  ACCOUNT_REOPENED_TAIL,
  ACCOUNT_REOPENED_TITLE,
  accountReopenedMessage,
} from "../../../supabase/functions/_shared/accountReopenedNotice";
import { banConfirmedMessage, banDismissedMessage, banReviewCopy } from "../../../supabase/functions/admin-user-actions/banReviewCopy";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const ROOT = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const code = (p: string) => blankComments(read(p));

/** The newest CREATE of public.sweep_expired_auto_bans across the migrations (what prod runs). */
function newestSweep(): string {
  const dir = join(ROOT, "supabase", "migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().reverse();
  expect(files.length).toBeGreaterThan(2443);
  for (const f of files) {
    const sql = readFileSync(join(dir, f), "utf8");
    const at = sql.search(/create\s+or\s+replace\s+function\s+public\.sweep_expired_auto_bans\s*\(/i);
    if (at >= 0) return sql.slice(at, sql.indexOf("$$;", at));
  }
  throw new Error("no sweep_expired_auto_bans");
}

const OLD_LIFTED = /Restriction lifted|Ban lifted|suspension window has ended|lifted the temporary restriction/;

describe("Q5-156 notices", () => {
  it("FTU-1649: every path that lifts a restriction writes the one shared notice", () => {
    expect(ACCOUNT_REOPENED_TITLE).toBe("Your account is open again");
    expect(ACCOUNT_REOPENED_LINK).toBe("/home");
    expect(accountReopenedMessage("Our team lifted the ban on your account")).toBe(
      "Our team lifted the ban on your account. You can post, apply and message as usual.",
    );

    // Ban review dismiss (admin-user-actions): body built by the shared helper, title + link from the constants.
    for (const t of ["off_platform", "cancel_with_helper", "job_denial", "no_show", "something_new"]) {
      const msg = banDismissedMessage(banReviewCopy([t]));
      expect(msg).toContain(`. ${ACCOUNT_REOPENED_TAIL}`);
      expect(msg).not.toMatch(/—/);
    }
    const actions = code("supabase/functions/admin-user-actions/index.ts");
    expect(actions).toMatch(/title: ACCOUNT_REOPENED_TITLE,[\s\S]{0,400}message: banDismissedMessage\(copy\),[\s\S]{0,80}link: ACCOUNT_REOPENED_LINK/);

    // Auto-restrict reverse and the unban button.
    for (const p of ["src/components/admin/AutoRestrictedRail.tsx", "src/components/admin/adminusers/useAdminUserActions.ts"]) {
      const src = code(p);
      expect(src, p).toMatch(/title: ACCOUNT_REOPENED_TITLE,\s*message: accountReopenedMessage\("[^"]+"\),[\s\S]{0,40}link: ACCOUNT_REOPENED_LINK/);
      expect(src, p).not.toMatch(OLD_LIFTED);
      expect(src, p).not.toMatch(/✅/);
    }

    // The expiry sweep (SQL): same title, tail and link as the constants.
    const sweep = newestSweep();
    expect(sweep).toContain(`'${ACCOUNT_REOPENED_TITLE}'`);
    expect(sweep).toMatch(new RegExp(`'[^']*\\. ${ACCOUNT_REOPENED_TAIL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}'`));
    expect(sweep).toContain(`'${ACCOUNT_REOPENED_LINK}'`);
    expect(sweep).not.toMatch(OLD_LIFTED);

    // Spanish readers get it in Spanish.
    expect(noticeInSpanish(ACCOUNT_REOPENED_TITLE)).toBe("Su cuenta está abierta de nuevo");
    expect(noticeInSpanish("Your pause has ended. You can post, apply and message as usual.")).not.toMatch(/You can post/);
  });

  it("FTU-1668: member-facing admin notices say our team and Louisiana Helpr", () => {
    const STAFF = /\b(an admin|administrator|from Admin)\b/i;
    // Every string these notices are built from, read as code (comments blanked).
    expect(banConfirmedMessage(banReviewCopy(["no_show"]), "help@example.com")).not.toMatch(STAFF);
    expect(banDismissedMessage(banReviewCopy(["no_show"]))).not.toMatch(STAFF);
    expect(banReviewCopy(["off_platform"]).dismissAdvice).toContain("on Louisiana Helpr");

    const memberFacing = [
      "supabase/functions/admin-user-actions/banReviewCopy.ts",
      "src/components/admin/AutoRestrictedRail.tsx",
      "supabase/functions/admin-update-email/index.ts",
      "src/components/DisputeTimelineDialog.tsx",
      "src/pages/auth/AccountBanned.tsx",
      "src/components/admin/AdminReports.tsx",
    ];
    for (const p of memberFacing) expect(code(p), p).not.toMatch(STAFF);

    // admin-user-actions also writes staff-only replies ("User is already an admin."): check the member notices.
    const actions = code("supabase/functions/admin-user-actions/index.ts");
    expect(actions).not.toMatch(/'An admin reviewed/);
    // FTU-0756/1641 reworded the ID rejection; it still names our team.
    expect(actions).toContain("'Our team couldn\\'t approve your ID check.'");

    expect(code("supabase/functions/admin-update-email/index.ts")).toContain("subject: 'Your Louisiana Helpr email address was changed'");
    const reply = code("supabase/functions/admin-support-reply/index.ts");
    expect(reply).not.toMatch(/A reply from Helpr support|message to Helpr support/);
    expect(reply).toContain("'A reply from Louisiana Helpr support'");
    expect(code("src/components/DisputeTimelineDialog.tsx")).toContain('"re-opened by our team for a new decision"');
    // DEC-583: AdminReports now messages the member through the shared AdminMessageUserDialog (a real DM), not a bell notice.
    const reports = code("src/components/admin/AdminReports.tsx");
    expect(reports).toContain("<AdminMessageUserDialog profile={messageTarget}");
    expect(reports).not.toMatch(/createNotification|Message from Admin/);
    expect(code("src/pages/auth/AccountBanned.tsx")).not.toMatch(/access to Helpr/);
  });

  it("FTU-1668: the banned screen's Louisiana Helpr wording is in English and Spanish", async () => {
    const { enFrontDoor } = await import("@/lib/i18n/enFrontDoor");
    const { esFrontDoor } = await import("@/lib/i18n/esFrontDoor");
    const en = enFrontDoor as Record<string, string>;
    const es = esFrontDoor as Record<string, string>;
    for (const k of ["fd.ban.permBodyReason", "fd.ban.permBody"]) {
      expect(en[k]).toContain("Your access to Louisiana Helpr");
      expect(es[k]).toContain("Su acceso a Louisiana Helpr");
    }
  });
});
