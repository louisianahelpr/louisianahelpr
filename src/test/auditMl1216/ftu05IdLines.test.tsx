/**
 * Audit ml-1216 lane ftu-05.
 * FTU-0535: the compact ID line on a hired Helpr's card says it blocks "I'm on my way" and can take up to a day.
 * FTU-0536: the ID reminder notice opens the job's Working card with the ID sheet, never Home.
 *
 * @mutate supabase/functions/payout-setup-reminders/index.ts | const link = payoutReady ? identityReminderLink(c.job_id) : | const link = payoutReady ? IDENTITY_REMINDER_LINK :
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/identityCheckSwitch", () => ({ useIdentityCheckOnStore: () => true }));

import { IdentityPromptCard } from "@/components/identity/IdentityPromptCard";
import { identityReminderLink, IDENTITY_REMINDER_LINK } from "../../../supabase/functions/_shared/payoutSetupReminder";

describe("FTU-0535 compact ID line", () => {
  it("names the On my way block and the possible wait", () => {
    render(<IdentityPromptCard compact reason="start" idvStatus={null} />);
    expect(screen.getByTestId("identity-prompt-why").textContent).toBe(
      "Do it now: you can't tap I'm on my way without it. About 2 minutes, sometimes up to a day to clear.",
    );
  });
  it("only while the check has not started", () => {
    render(<IdentityPromptCard compact reason="start" idvStatus="processing" />);
    expect(screen.queryByTestId("identity-prompt-why")).toBeNull();
  });
});

describe("FTU-0536 ID reminder link", () => {
  it("opens the job's Working card with the ID sheet", () => {
    expect(identityReminderLink("job-1")).toBe("/jobs?tab=working&job=job-1&open=1&verify_id=1&verify_reason=start");
    expect(identityReminderLink(null)).toBe("/jobs?tab=working&verify_id=1&verify_reason=start");
    expect(IDENTITY_REMINDER_LINK).not.toMatch(/^\/home/);
  });
  it("the reminder run uses the per-job link", () => {
    const s = readFileSync(resolve(__dirname, "../../../supabase/functions/payout-setup-reminders/index.ts"), "utf8");
    expect(s).toContain("identityReminderLink(c.job_id)");
  });
});
