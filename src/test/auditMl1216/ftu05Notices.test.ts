/**
 * Audit ml-1216 lane ftu-05: notice and email words.
 * FTU-0545: the no-show warning says what it means (the next rung) as well as how to dispute it, in the app template
 * and in the server-written row, word for word (suppress_exact_duplicate_notification matches on the text).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NOTIFICATION_TEMPLATES } from "../../../supabase/functions/_shared/notification-templates";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";

const root = resolve(__dirname, "../../..");

describe("FTU-0545 no-show warning says what it means", () => {
  it("template and newest report_helper_no_show say the same thing", () => {
    const t = NOTIFICATION_TEMPLATES.no_show_reported.build({
      job: { id: "j1", title: "Mow two lawns" }, senderRole: "poster", noShowAction: "warning", now: new Date(),
    } as never);
    expect(t?.message).toBe(
      'You received a no-show warning for "Mow two lawns". A second no-show restricts your account for 7 days. If this is wrong, tell us from Warnings and strikes.',
    );
    const def = effectiveDefs(resolve(root, "supabase/migrations")).get("report_helper_no_show");
    const sql = readFileSync(resolve(root, "supabase/migrations", def!.file), "utf8");
    expect(sql).toContain("\". A second no-show restricts your account for 7 days. If this is wrong, tell us from Warnings and strikes.' END,");
  });
});

describe("FTU-0575 notification, drip and win-back emails greet by first name", () => {
  it("first word only", async () => {
    const { greetingFirstName } = await import("../../../supabase/functions/_shared/greetingFirstName");
    expect(greetingFirstName("Payton LeBlanc")).toBe("Payton");
    expect(greetingFirstName("  Payton   Marie LeBlanc ")).toBe("Payton");
    expect(greetingFirstName(null)).toBe("");
  });
  it("the senders pass it, never the full name", () => {
    const notify = readFileSync(resolve(root, "supabase/functions/send-notification-email/index.ts"), "utf8");
    expect(notify).toContain("greetingFirstName(profile.full_name)");
    expect(notify).not.toMatch(/safeLink,\s*profile\.full_name \|\| ''/);
    const auto = readFileSync(resolve(root, "supabase/functions/engagement-automations/index.ts"), "utf8");
    expect(auto).not.toMatch(/greetingName: (person|user)\.full_name/);
    expect(auto.match(/greetingName: greetingFirstName\(/g)?.length).toBe(3);
  });
});
