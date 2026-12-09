/**
 * Fix queue 1203, packet Q3-32, FTU-0349 (review 12-9): the apply step itself says applying is free and what happens
 * after, for a member who has never applied. The Browse strip can be hidden; this line is on the apply path.
 * The payout days come from STANDARD_PAYOUT_DAYS_AFTER_APPROVAL, never a typed "3".
 *
 * @mutate src/components/dashboard/applyConfirmDialog/ApplyBody.tsx |       <ApplyFirstTimeHow userId={userId} />\n |
 * @mutate src/components/dashboard/applyConfirmDialog/applyHowLine.tsx |   if (!ctx?.appliedJobIds \|\| ctx.appliedJobIds.size > 0) return null; |   if (!ctx?.appliedJobIds) return null;
 * @mutate src/components/dashboard/applyConfirmDialog/applyHowLine.tsx | get paid ${days} days after the job is approved.` | get paid 3 days after the job is approved.`
 * @mutate src/components/dashboard/BrowseIntroStrip.tsx | {applyHowSentence()} | {wordInLang("jh.browseIntro.how", "Apply free. If you're picked, you accept the offer, do the job, and get paid 3 days after the job is approved.")}
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u-new" }, isReady: true }) }));
vi.mock("@/hooks/useAwardBlockReason", () => ({ useAwardBlockReason: () => null }));
vi.mock("@/lib/useOnlineStatus", () => ({ useOnlineStatus: () => ({ online: true }) }));

import { ApplyBody } from "@/components/dashboard/applyConfirmDialog/ApplyBody";
import { queryKeys } from "@/lib/queryKeys";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../supabase/functions/_shared/escrowTiming";

const code = (p: string) => blankComments(readFileSync(p, "utf8"));
const HOW = `Apply free. If you're picked, you accept the offer, do the job, and get paid ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days after the job is approved.`;

function renderApply(appliedJobIds: Set<string> | undefined) {
  const qc = new QueryClient();
  if (appliedJobIds) qc.setQueryData(queryKeys.dashboard.context("u-new"), { appliedJobIds });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ApplyBody
          open
          confirmApplyJob={{ id: "job-1", budget: 35 } as never}
          platformFee={12}
          applyMessage=""
          setApplyMessage={() => {}}
          applyLoading={false}
          handleApplyConfirm={() => {}}
          hideEarnings
          onClose={() => {}}
          applyFiles={[]}
          setApplyFiles={() => {}}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => cleanup());

describe("Q3-32 FTU-0349: the apply step says applying is free and what happens next, the first time", () => {
  it("a member with no applications reads the line, 13px grey, right above Apply now", () => {
    renderApply(new Set());
    const line = screen.getByText(HOW);
    expect(line.getAttribute("data-apply-how-first")).toBe("");
    const cls = (line.getAttribute("class") ?? "").split(/\s+/);
    expect(cls).toContain("text-ds-13");
    expect(cls).toContain("text-muted-foreground");
    const apply = screen.getByRole("button", { name: "Apply now" });
    // Above the button in document order.
    expect(line.compareDocumentPosition(apply) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a member who has applied before does not; nor does one whose applications are not read yet", () => {
    renderApply(new Set(["job-9"]));
    expect(document.querySelector("[data-apply-how-first]")).toBeNull();
    cleanup();
    renderApply(undefined);
    expect(document.querySelector("[data-apply-how-first]")).toBeNull();
    expect(screen.getByRole("button", { name: "Apply now" })).toBeTruthy();
  });

  it("the payout days come from STANDARD_PAYOUT_DAYS_AFTER_APPROVAL, in English and Spanish, and the strip shares the sentence", () => {
    expect(enJobsHelpr["jh.browseIntro.howDays"]).toBe(HOW.replace(String(STANDARD_PAYOUT_DAYS_AFTER_APPROVAL), "{days}"));
    expect(esJobsHelpr["jh.browseIntro.howDays"]).toContain("{days} días");
    const line = code("src/components/dashboard/applyConfirmDialog/applyHowLine.tsx");
    expect(line).toContain("get paid ${days} days after the job is approved.`");
    expect(line).toContain("const days = STANDARD_PAYOUT_DAYS_AFTER_APPROVAL;");
    expect(line).not.toMatch(/paid \d+ days/);
    const strip = code("src/components/dashboard/BrowseIntroStrip.tsx");
    expect(strip).toContain("{applyHowSentence()}");
    expect(strip).not.toMatch(/paid \d+ days/);
    expect(code("src/components/dashboard/applyConfirmDialog/ApplyBody.tsx")).toContain("<ApplyFirstTimeHow userId={userId} />");
  });
});
