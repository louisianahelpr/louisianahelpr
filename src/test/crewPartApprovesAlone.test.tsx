/**
 * JOB-508: only a crew job posted since the 24-hour rule began says a Helpr's part is approved on its own. An older
 * one, one with no post time, and any failed or missing read say nothing about it: that job waits for the poster's tap.
 * The server half is approveEarlyCrewMembersClock.pglite.mjs (who is approved) and the last section of
 * crewLifecycleNoticesAndWindow.pglite.mjs (the notice).
 *
 * @mutate src/hooks/useCrewPartApprovesAlone.ts | Date.parse(createdAt) >= Date.parse(since) | true
 * @mutate src/hooks/useCrewPartApprovesAlone.ts | if (!createdAt \|\| !since) return false; | if (!createdAt \|\| !since) return true;
 * @mutate src/components/GroupJobHelpers.tsx | useCrewPartApprovesAlone(createdAt) | true
 * @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx | approvesAlone ? crewApprovedAloneBy(slot, job) : null | crewApprovedAloneBy(slot, job)
 * @mutate src/pages/posts/PostedJobCard.tsx | createdAt={job.created_at} | createdAt={undefined}
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | createdAt={job.created_at} | createdAt={undefined}
 * @mutate src/pages/jobs/jobPage/useJobPage.ts | poster_completed_at, created_at, completed_at | poster_completed_at, completed_at
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

const SINCE = "2026-12-24T06:00:00.123456+00:00";
const OLD = "2026-12-24T05:59:59+00:00";
const NEW = "2026-12-24T06:00:01+00:00";
const h = vi.hoisted(() => ({ since: null as unknown, rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const op of ["select", "eq", "gt", "is", "neq", "in"]) chain[op] = () => chain;
  chain.order = () => Promise.resolve({ data: [], error: null });
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
  return { supabase: { from: () => chain, rpc: h.rpc, functions: { invoke: vi.fn() } } };
});
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticMedium: vi.fn() }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));

const { crewPartApprovesAlone } = await import("@/hooks/useCrewPartApprovesAlone");
const { GroupJobHelpers } = await import("@/components/GroupJobHelpers");

const roster = (createdAt?: string) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <GroupJobHelpers jobId="j" helpersNeeded={2} isOwner jobStatus="in_progress" createdAt={createdAt}
          initialHelpers={["a", "b"].map((id) => ({
            id: `slot-${id}`, helper_id: id, status: "accepted", helperName: id === "a" ? "Ann B." : "Remy T.",
            helper_confirmed_at: "2026-12-24T10:00:00Z", helper_on_the_way_at: "2026-12-24T12:00:00Z",
            helper_arrived_at: "2026-12-24T13:00:00Z", poster_confirmed_arrival_at: "2026-12-24T13:00:00Z",
            helper_completed_at: id === "a" ? "2026-12-24T15:00:00Z" : null, poster_confirmed_completion_at: null,
          })) as never} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
const PROMISE = /approved on its own|after 24 hours/;

beforeEach(() => {
  localStorage.clear();
  h.rpc.mockReset().mockImplementation((fn: string) =>
    Promise.resolve(fn === "crew_auto_approval_since" ? h.since : { data: [], error: null }));
  h.since = { data: SINCE, error: null };
});
afterEach(() => cleanup());

describe("JOB-508: the 24-hour approval is only promised on a crew job it covers", () => {
  it("compares the post time with the start, and an unknown time is not covered", () => {
    expect(crewPartApprovesAlone(OLD, SINCE)).toBe(false);
    expect(crewPartApprovesAlone(SINCE, SINCE)).toBe(true);
    expect(crewPartApprovesAlone(NEW, SINCE)).toBe(true);
    expect(crewPartApprovesAlone(null, SINCE)).toBe(false);
    expect(crewPartApprovesAlone(NEW, null)).toBe(false);
  });

  it("a job posted since the start reads it in the steps and on the finished member's row", async () => {
    roster(NEW);
    await waitFor(() => expect(document.querySelector("[data-crew-how]")?.textContent).toContain("approved on its own after 24 hours"));
    // Both members are on screen, so the finished one below is really a row and not an empty list.
    expect(document.querySelectorAll("[data-crew-member]").length).toBe(2);
    expect(document.querySelectorAll("[data-crew-member]")[0].textContent).toMatch(PROMISE);
  });

  it.each([
    ["posted before it", OLD, { data: SINCE, error: null }],
    ["with the start not deployed yet", NEW, { data: null, error: { code: "PGRST202", message: "Could not find the function public.crew_auto_approval_since without parameters in the schema cache" } }],
    ["with the read failed", NEW, { data: null, error: { code: "XX000", message: "boom" } }],
  ])("a job %s never reads it, and still offers Confirm work", async (_n, createdAt, since) => {
    h.since = since;
    roster(createdAt);
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("crew_auto_approval_since"));
    await new Promise((r) => setTimeout(r, 30));
    expect(document.body.textContent).not.toMatch(PROMISE);
    expect(document.querySelector("[data-crew-how]")?.textContent).toContain("They're paid 3 days later.");
    expect(screen.getByRole("button", { name: /Confirm .*work/i })).toBeTruthy();
  });

  it("both places the poster sees the crew pass the post time, and the Helpr's own line asks the same question", () => {
    const code = (p: string) => blankComments(readFileSync(join(__dirname, "../..", p), "utf8"));
    for (const p of ["src/pages/posts/PostedJobCard.tsx", "src/pages/jobs/jobPage/JobPage.tsx"]) {
      expect(code(p), p).toMatch(/<GroupJobHelpers\b[^>]*createdAt=\{job\.created_at\}/);
    }
    // The prop is empty unless the job page's party read asks for the column.
    const party = /const PARTY_COLUMNS =\s*"([^"]+)"/.exec(code("src/pages/jobs/jobPage/useJobPage.ts"))?.[1].split(", ");
    expect(party).toContain("created_at");
    const mine = code("src/pages/jobs/appliedJobCard/CrewMemberSection.tsx");
    expect(mine).toContain("const approvesAlone = useCrewPartApprovesAlone(job.created_at);");
    expect(mine).toContain("approvesAlone ? crewApprovedAloneBy(slot, job) : null");
  });

  it("the plain step has no 24 hours in either language", () => {
    expect(enJobWorking["jw.crewHow3Tap"]).not.toMatch(/24/);
    expect(esJobWorking["jw.crewHow3Tap"]).toMatch(/\{days\} días/);
    expect(esJobWorking["jw.crewHow3Tap"]).not.toMatch(/24/);
  });
});
