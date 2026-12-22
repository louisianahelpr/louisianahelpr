/**
 * FTU-0540: an accepted crew member sees who else is on the crew, by first name and photo.
 *
 * @mutate src/pages/jobs/appliedJobCard/CrewRoster.tsx | {m.is_me ? wordInLang("jw.crewRosterYou", "You") : name} | {name}
 * @mutate src/pages/jobs/appliedJobCard/CrewRoster.tsx | if (!data?.some((m) => !m.is_me)) return null; | if (!data) return null;
 * @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx | {step !== "confirm" && userId && <CrewRoster | {step === "confirm" && userId && <CrewRoster
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

import { CrewRoster } from "@/pages/jobs/appliedJobCard/CrewRoster";

const me = { is_me: true, first_name: "Ana", avatar_url: null };
const show = () =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CrewRoster jobId="j" userId="u" /></QueryClientProvider>);

describe("FTU-0540: the crew, for its members", () => {
  beforeEach(() => rpc.mockReset());

  it("names each member, and the reader as You", async () => {
    rpc.mockResolvedValue({ data: [me, { is_me: false, first_name: "Bo", avatar_url: null }, { is_me: false, first_name: null, avatar_url: null }], error: null });
    const { container } = show();
    await waitFor(() => expect(container.querySelectorAll("[data-crew-roster] li")).toHaveLength(3));
    expect([...container.querySelectorAll("li > span:last-child")].map((s) => s.textContent)).toEqual(["You", "Bo", "A Helpr"]);
    expect(rpc).toHaveBeenCalledWith("get_crew_roster", { p_job_id: "j" });
  });

  it("draws nothing while the reader is the only one", async () => {
    rpc.mockResolvedValue({ data: [me], error: null });
    const { container } = show();
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector("[data-crew-roster]")).toBeNull();
  });

  it("is on the crew card once the member accepted", () => {
    expect(readFileSync("src/pages/jobs/appliedJobCard/CrewMemberSection.tsx", "utf8")).toContain('{step !== "confirm" && userId && <CrewRoster');
  });
});
