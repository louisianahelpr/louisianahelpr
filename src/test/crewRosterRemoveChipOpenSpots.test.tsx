/**
 * JOB-531 (audit 1216): Remove was a bare 16px XCircle (the no-show chip's icon) alone on its row; it is a labelled
 * "Remove" chip like the other crew actions now.
 * JOB-534 (audit 1216): each unfilled seat was its own 56px "Open spot" row (a crew of 10 was a wall of them); one
 * row now says "{n} open spots" with up to 4 dashed circles.
 *
 * @mutate src/components/job-card/CrewOpenSpotsRow.tsx | Math.min(remaining, 4) | remaining
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticMedium: vi.fn(), hapticLight: vi.fn(), hapticWarning: vi.fn() }));

const { GroupJobHelpers } = await import("@/components/GroupJobHelpers");

const member = (id: string, name: string) => ({
  id, helper_id: `h-${id}`, status: "accepted", helperName: name, helper_confirmed_at: "2032-10-29T12:00:00Z",
  helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null, helper_completed_at: null,
  poster_confirmed_completion_at: null,
});

function roster(helpersNeeded: number, onMessage?: () => void) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <GroupJobHelpers jobId="j" helpersNeeded={helpersNeeded} isOwner jobStatus="open" dateNeeded="2032-10-30" startTime="09:00"
        onMessage={onMessage} initialHelpers={[member("a", "Yusef")]} />
    </QueryClientProvider>,
  );
}

describe("crew roster while it fills (JOB-531, JOB-534)", () => {
  for (const onMessage of [undefined, () => {}]) {
    it(`Remove is a labelled chip in the row's action group (${onMessage ? "job page" : "Posted card"})`, () => {
      roster(3, onMessage);
      const btn = screen.getByRole("button", { name: "Remove Yusef from this crew" });
      expect(btn.textContent?.trim()).toBe("Remove");
      expect(btn.closest("[data-crew-actions]")).not.toBeNull();
    });
  }

  it("a crew of 10 with 9 open seats shows one '9 open spots' row, not nine rows", () => {
    roster(10);
    const rows = document.querySelectorAll("[data-open-spots]");
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toBe("9 open spots");
    expect(rows[0].querySelectorAll(".border-dashed").length).toBe(4);
    expect(document.body.textContent).not.toMatch(/Open spot/);
  });

  it("one open seat reads '1 open spot'", () => {
    roster(2);
    expect(document.querySelector("[data-open-spots]")?.textContent).toBe("1 open spot");
  });
});
