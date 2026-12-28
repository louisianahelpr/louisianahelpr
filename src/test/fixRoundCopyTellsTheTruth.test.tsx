/**
 * JOB-294: at revision_deadline the platform opens the dispute itself (auto-release-payment) and Helpr support
 * decides; the screens said "they can file a dispute" / "can respond before the job closes".
 * JOB-309: while a fix is owed the approve sheet said "<who> says it's done".
 *
 * @mutate src/pages/posts/postedJobCard/steps/InProgressStep.tsx | fixOwed={workIsBackWithHelper(job)} | fixOwed={false}
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/components/PhotoProof", () => ({ PhotoProofGroup: () => null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) },
}));
vi.mock("@/lib/notifications", () => ({ notifyJobParty: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticMedium: vi.fn() }));

const { CompletionChoiceSheet } = await import("@/pages/posts/CompletionChoiceSheet");

function show(fixOwed: boolean) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <CompletionChoiceSheet open jobId="j" jobTitle="Mow" helperId="h" helperName="Lexi" userId="u"
          jobPrice={40} fixOwed={fixOwed} onClose={() => {}} onConfirm={() => {}} onRevisionSubmitted={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("JOB-309: approving while the fix is owed", () => {
  it("asks 'Approve without the fix?' and says the fix isn't marked done", () => {
    show(true);
    expect(screen.getByText("Approve without the fix?")).toBeInTheDocument();
    expect(screen.queryByText("Lexi says it's done")).toBeNull();
    expect(screen.getByText("Lexi hasn't marked the fix done yet. Approving releases the payment as it is.")).toBeInTheDocument();
  });
  it("with no fix owed it stays '<who> says it's done'", () => {
    show(false);
    expect(screen.getByText("Lexi says it's done")).toBeInTheDocument();
    expect(document.querySelector("[data-approve-fix-owed]")).toBeNull();
  });
  it("the card passes the fix state", () => {
    const src = blankComments(readFileSync("src/pages/posts/postedJobCard/steps/InProgressStep.tsx", "utf8"));
    expect(src).toContain("fixOwed={workIsBackWithHelper(job)}");
  });
});

describe("JOB-294: the fix window copy says what really happens", () => {
  it("the poster's fix form names the 3 days, Mark fixed, and Helpr support", () => {
    show(false);
    fireEvent.click(screen.getByRole("button", { name: "Something's not right" }));
    expect(screen.getByText("Lexi gets your note right away and has 3 days to fix it and tap Mark fix done.")).toBeInTheDocument();
    expect(screen.getByText(/Your money stays held until you tap Approve and release\. If Lexi hasn't sent the fix 3 days from now, Helpr support steps in and decides\./)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/you can open a dispute|before the job closes/);
  });
  it("the Helpr's fix countdown says Helpr support decides, not 'they can file a dispute'", () => {
    const src = blankComments(readFileSync("src/pages/jobs/appliedJobCard/steps/RevisionStep.tsx", "utf8"));
    expect(src).not.toMatch(/can file a dispute|they can dispute or complete/);
    expect(src).toContain("If it isn't marked fixed in time, Helpr support steps in and decides the payment.");
  });
});
