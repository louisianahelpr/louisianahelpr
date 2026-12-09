/**
 * Fix queue 12-03, packet Q3-06, JOB-393 (the Jobs settings half): the "After a job" row on /jobs/settings said the
 * same line for everyone, so a poster could not tell there whether an automatic tip was on, how much, or whether
 * finished jobs are approved for them. The row now states the saved settings from the cached own profile.
 *
 * @mutate src/pages/jobs/JobsSettings.tsx | desc: i.key === "auto-tip" ? afterAJob : t(`jset.${i.key}.desc` as MsgKey) | desc: t(`jset.${i.key}.desc` as MsgKey)
 * @mutate src/pages/jobs/afterAJobRowDesc.ts |   const release = profile.auto_release_on_complete ? | const release = false ?
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

let profileRow: Record<string, unknown> | null = null;
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: profileRow, refresh: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", async () => (await import("@/test/helpers/emptySupabaseClient")).emptySupabaseModule());

const { default: JobsSettings } = await import("@/pages/jobs/JobsSettings");
const { enJobsSettings } = await import("@/lib/i18n/enJobsSettings");
const { esJobsSettings } = await import("@/lib/i18n/esJobsSettings");

afterEach(() => cleanup());

const rowText = () => {
  render(<MemoryRouter><JobsSettings /></MemoryRouter>);
  const label = screen.getByText("After a job");
  return label.closest("button, a, [role='button'], li")?.textContent ?? "";
};

describe("Q3-06 JOB-393", () => {
  it("JOB-393: the After a job row says the saved automatic tip percent and that the poster approves each job", () => {
    profileRow = { auto_tip_mode: "percent", auto_tip_value: 15, auto_release_on_complete: false };
    expect(rowText()).toContain("Automatic tip 15%. You approve each finished job.");
  });

  it("JOB-393: a flat tip and approval on read as such", () => {
    profileRow = { auto_tip_mode: "fixed", auto_tip_value: 7.5, auto_release_on_complete: true };
    expect(rowText()).toContain("Automatic tip $7.50. We approve finished jobs for you.");
  });

  it("JOB-393: tip off says so", () => {
    profileRow = { auto_tip_mode: "off", auto_tip_value: null, auto_release_on_complete: false };
    expect(rowText()).toContain("No automatic tip. You approve each finished job.");
  });

  it("JOB-393: before the profile arrives the row keeps its general line", () => {
    profileRow = null;
    expect(rowText()).toContain(enJobsSettings["jset.auto-tip.desc"]);
  });

  it("JOB-393: every new row word has Spanish", () => {
    for (const k of ["jset.auto-tip.tipOff", "jset.auto-tip.tipPercent", "jset.auto-tip.tipFixed", "jset.auto-tip.approveOn", "jset.auto-tip.approveOff"] as const) {
      expect(esJobsSettings[k], k).toBeTruthy();
      expect(esJobsSettings[k]).not.toBe(enJobsSettings[k]);
    }
  });
});
