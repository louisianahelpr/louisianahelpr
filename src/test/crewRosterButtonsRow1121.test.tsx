/**
 * Jobs audit 11-21 (L26): on the job page the crew roster's "Message" (and its step buttons) were grey pills with the
 * icon stacked over a tiny label, unlike every other button on the page. The job page's roster (GroupJobHelpers with
 * onMessage) draws them as CrewRowButton, icon beside the words at the page's button size; the Posted card's roster
 * keeps the card grid's JobActionChip (its stack is for its tight multi-column grid at 375).
 *
 * @mutate src/components/GroupJobHelpers.tsx |   const CrewChip = onMessage ? CrewRowButton : JobActionChip; |   const CrewChip = JobActionChip;
 * @mutate src/components/job-card/CrewRowButton.tsx | className="w-full min-w-0 flex-row gap-1 | className="w-full min-w-0 flex-col gap-1
 *
 * Walk 3 12-1 (JP3-8): on the crew job page "Didn't show" was a filled red button that wrapped to two lines at 375,
 * the loudest thing on the page. It is the quiet outline there (the Posted card's chip keeps its tint) and the row
 * button's padding leaves its words one line.
 * @mutate src/components/GroupJobHelpers.tsx | // filled, it was the loudest button on the crew page. The Posted card's chip keeps its tint.\n                    tone={onMessage ? "quietDanger" : "danger"} | // filled, it was the loudest button on the crew page. The Posted card's chip keeps its tint.\n                    tone="danger"
 * @mutate src/components/job-card/CrewRowButton.tsx | rounded-full border-0 px-2 glass-press | rounded-full border-0 px-3 glass-press
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MessageCircle } from "lucide-react";
import { blankComments } from "@/test/helpers/blankNonCode";
import { JobActionChip } from "@/components/job-card/JobActionRow";
import { CrewRowButton } from "@/components/job-card/CrewRowButton";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticMedium: vi.fn() }));
const { GroupJobHelpers } = await import("@/components/GroupJobHelpers");

describe("the job page's crew buttons read in a row (L26)", () => {
  it("CrewRowButton: icon beside the words (flex-row), the page's text size, the chip's own tone", () => {
    render(
      <>
        <CrewRowButton icon={MessageCircle} label="Message" tone="message" onClick={() => {}} />
        <JobActionChip icon={MessageCircle} label="Chat" tone="message" onClick={() => {}} />
      </>,
    );
    const row = screen.getByRole("button", { name: "Message" });
    expect(row.className).toMatch(/\bflex-row\b/);
    expect(row.className).not.toMatch(/\bflex-col\b/);
    expect(row.querySelector("span")?.className).toMatch(/\btext-ds-15\b/);
    expect(row.hasAttribute("data-job-action-chip")).toBe(true);
    const stack = screen.getByRole("button", { name: "Chat" });
    expect(stack.className).toMatch(/\bflex-col\b/);
    // Message is one colour everywhere (owner; messageToneInvariant): the same tone style in both looks.
    expect(row.getAttribute("style")).toBe(stack.getAttribute("style"));
  });

  it("GroupJobHelpers draws every roster action through CrewChip, the row look when the roster has Message", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../components/GroupJobHelpers.tsx"), "utf8"));
    expect(src).toMatch(/const CrewChip = onMessage \? CrewRowButton : JobActionChip;/);
    const chips = src.match(/<CrewChip\s/g) ?? [];
    expect(chips.length).toBeGreaterThan(3);
    expect(src.match(/<JobActionChip\s/g) ?? []).toHaveLength(0);
  });
});

describe("the crew page's \"Didn't show\" is a quiet one-line button (walk 3 12-1, JP3-8)", () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2032-10-30T18:00:00Z")); });
  afterAll(() => { vi.useRealTimers(); });

  const roster = (onMessage?: (id: string) => void) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <GroupJobHelpers jobId="j" helpersNeeded={2} isOwner jobStatus="in_progress" dateNeeded="2032-10-30" startTime="09:00"
          onMessage={onMessage}
          initialHelpers={[{
            id: "s1", helper_id: "m1", status: "accepted", helperName: "Hallie",
            helper_confirmed_at: "2032-10-29T12:00:00Z", helper_on_the_way_at: null, helper_arrived_at: null,
            poster_confirmed_arrival_at: null, helper_completed_at: null,
          }]} />
      </QueryClientProvider>,
    );
  const chip = () => screen.getByRole("button", { name: /was a no-show/i });

  it("on the job page: no fill, the danger ink, a hairline outline", () => {
    roster(() => {});
    const b = chip();
    expect(b.hasAttribute("data-crew-row-button")).toBe(true);
    expect(b.style.background || b.style.backgroundColor).toBe("transparent");
    expect(b.getAttribute("style")).toContain("--border");
    expect(b.getAttribute("style")).not.toContain("--destructive / 0.11");
  });

  it("the Posted card's chip keeps its tint", () => {
    roster();
    const b = chip();
    expect(b.hasAttribute("data-crew-row-button")).toBe(false);
    expect(b.getAttribute("style")).toContain("--destructive");
    expect(b.style.background || b.style.backgroundColor).not.toBe("transparent");
    cleanup();
  });

  it("the row button's padding leaves 97px of words one line in a half-width button at 375", () => {
    render(<CrewRowButton icon={MessageCircle} label="Didn't show" tone="quietDanger" onClick={() => {}} />);
    const b = screen.getByRole("button", { name: "Didn't show" });
    expect(b.className).toMatch(/\bpx-2\b/);
    expect(b.className).toMatch(/\bgap-1\b/);
    expect(b.className).not.toMatch(/\bpx-3\b/);
  });
});
