/**
 * FTU-1693: a job typed but never paid for is named on My posts and Home, with a way back to it.
 *
 * @mutate src/hooks/useUnfinishedPost.ts | const show = found && !(await draftAlreadyPaid()) ? found : null; | const show = found;
 * @mutate src/components/job-card/UnfinishedPostCard.tsx | navigate(GUEST_POST_RESUME_PATH) | navigate("/post-job")
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { readFileSync } from "node:fs";

const h = vi.hoisted(() => ({
  job: null as Record<string, unknown> | null,
  account: null as Record<string, unknown> | null,
  read: 0,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => { h.read++; return { data: h.job, error: null }; } }) }) }) },
}));
vi.mock("@/lib/jobPostDraftAccount", () => ({ readDraftFromAccount: async () => h.account, saveDraftToAccount: vi.fn(), clearDraftOnAccount: vi.fn() }));

import { UnfinishedPostCard } from "@/components/job-card/UnfinishedPostCard";
import { unfinishedPostOf } from "@/hooks/useUnfinishedPost";

const Where = () => <output data-testid="where">{useLocation().pathname + useLocation().search}</output>;
const show = () => render(<MemoryRouter initialEntries={["/posts"]}><UnfinishedPostCard /><Where /></MemoryRouter>);
const keep = (d: object) => localStorage.setItem("helpr_draft_job", JSON.stringify({ savedAt: Date.now(), ...d }));

beforeEach(() => { localStorage.clear(); h.job = null; h.account = null; h.read = 0; });

describe("an unfinished job post is named where its poster looks", () => {
  it("names the job and price, and opens it where it was left", async () => {
    keep({ title: "Mow my yard", budget: "45" });
    show();
    expect(await screen.findByText("Finish your job post: Mow my yard · $45")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Finish posting" }));
    expect(screen.getByTestId("where").textContent).toBe("/post-job?resume=draft");
  });

  it("finds a draft kept on the account when this device has none", async () => {
    h.account = { title: "Move a couch", budget: "" };
    show();
    expect(await screen.findByText("Finish your job post: Move a couch")).toBeTruthy();
  });

  it("says nothing once the job it became is paid, or its bank payment is on the way", async () => {
    keep({ title: "Mow my yard", budget: "45" });
    localStorage.setItem("helpr_draft_checkout_job", "j1");
    for (const job of [
      { payment_status: "escrow", stripe_payment_intent_id: "pi", status: "open" },
      { payment_status: "unpaid", stripe_payment_intent_id: "pi", status: "open" },
    ]) {
      h.job = job; h.read = 0;
      const { container, unmount } = show();
      await waitFor(() => expect(h.read).toBe(1));
      await new Promise((r) => setTimeout(r, 0));
      expect(container.querySelector("[data-unfinished-post]")).toBeNull();
      unmount();
    }
  });

  it("an old or untitled draft is not named", () => {
    expect(unfinishedPostOf({ title: "  ", budget: "40" })).toBeNull();
    expect(unfinishedPostOf({ title: "A", budget: "0" })).toEqual({ title: "A", price: null });
  });

  it("My posts and Home both use it", () => {
    expect(readFileSync("src/components/job-card/JobListPage.tsx", "utf8")).toContain("postedCounts.all === 0 && !searchQuery.trim() && !postedJobs.some(jobAwaitsBankPayment) && <UnfinishedPostCard");
    expect(readFileSync("src/pages/home/homeDashboard/GetStartedGuide.tsx", "utf8")).toContain('t("home.gs.postFinish"');
  });
});
