/**
 * Fix queue 12-03, Q4-49 (review pass): the two findings the first pass left undone.
 *
 * FTU-0351: the job sheet's Where tile shows a town and a half-mile circle. A reader who is not the poster and not the
 * hired Helpr is now told when the street address comes (jw.page.addrLater), and the map says it is an approximate area.
 * FTU-0386: the crew row's "Confirm they've arrived" chip opens the same ArriveConfirm as the job page and the Posted
 * card; one tap no longer calls rpc_poster_confirm_member_arrival.
 *
 * @mutate src/components/dashboard/jobDetailDialog/JobStatTiles.tsx |             {addressHidden ? ( |             {false ? (
 * @mutate src/components/dashboard/jobDetailDialog/JobStatTiles.tsx | (viewerUserId !== job.customer_id && viewerUserId !== job.helper_id) | true
 * @mutate src/components/dashboard/jobDetailDialog/JobStatTiles.tsx |                   {wordInLang("jw.page.approxArea", "Approximate area")} | {null}
 * @mutate src/components/GroupJobHelpers.tsx |                     onClick={() => setPendingArrival(h)} |                     onClick={() => void confirmArrival(h)}
 * @mutate src/components/GroupJobHelpers.tsx |           if (target) void confirmArrival(target); |           void target;
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EnrichedJob } from "@/components/dashboard/types";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticMedium: vi.fn(), hapticWarning: vi.fn() }));
vi.mock("@/components/dashboard/jobDetailDialog/JobLocationPreview", () => ({
  JobLocationPreview: () => <div data-testid="map" />,
}));

const { JobStatTiles } = await import("@/components/dashboard/jobDetailDialog/JobStatTiles");
const { GroupJobHelpers } = await import("@/components/GroupJobHelpers");
const { supabase } = await import("@/integrations/supabase/client");

afterEach(cleanup);

const ADDR_LATER = "You'll get the street address after you accept the job.";
const job = (over: Partial<EnrichedJob> = {}) => ({
  id: "job-1", title: "Move a couch", description: "Second floor.", category: "moving", budget: 100,
  date_needed: "2054-11-20", location: "1 Ryan St, Lake Charles, LA 70601", customer_id: "poster", helper_id: null,
  status: "open", created_at: "2054-09-19T12:00:00Z", start_time: null, is_flexible_schedule: false, expires_at: null,
  is_group_job: false, helpers_needed: 1, ...over,
}) as unknown as EnrichedJob;

describe("FTU-0351 the job sheet says when the street address comes and that the map is approximate", () => {
  it("FTU-0351 a Helpr browsing (or a guest) is told the street address comes after they accept", () => {
    render(<JobStatTiles job={job()} distMilesForDriving={null} drivingLabel={null} viewerUserId="helpr-1" />);
    expect(screen.getByText(ADDR_LATER)).toBeInTheDocument();
    cleanup();
    render(<JobStatTiles job={job()} distMilesForDriving={null} drivingLabel={null} viewerUserId={null} />);
    expect(screen.getByText(ADDR_LATER)).toBeInTheDocument();
  });

  it("FTU-0351 the poster and the hired Helpr already have the address: no line", () => {
    render(<JobStatTiles job={job()} distMilesForDriving={null} drivingLabel={null} viewerUserId="poster" />);
    expect(screen.queryByText(ADDR_LATER)).toBeNull();
    cleanup();
    render(<JobStatTiles job={job({ helper_id: "helpr-1", status: "accepted" })} distMilesForDriving={null} drivingLabel={null} viewerUserId="helpr-1" />);
    expect(screen.queryByText(ADDR_LATER)).toBeNull();
  });

  it("FTU-0351 the map opened from Where carries an 'Approximate area' caption", () => {
    const { container } = render(<JobStatTiles job={job()} distMilesForDriving={null} drivingLabel={null} viewerUserId="helpr-1" />);
    expect(container.querySelector("[data-approx-area]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Where:/ }));
    expect(screen.getByTestId("map")).toBeInTheDocument();
    expect(container.querySelector("[data-approx-area]")?.textContent).toBe("Approximate area");
  });

  it("FTU-0351 the caption is in English and Spanish", () => {
    expect(enJobWorking["jw.page.approxArea"]).toBe("Approximate area");
    expect((esJobWorking as Record<string, string>)["jw.page.approxArea"]).toBeTruthy();
  });
});

describe("FTU-0386 the crew row asks before it confirms an arrival", () => {
  const rpc = supabase.rpc as unknown as ReturnType<typeof vi.fn>;
  const roster = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <GroupJobHelpers jobId="j" helpersNeeded={2} isOwner jobStatus="in_progress" dateNeeded="2032-10-30" startTime="09:00"
          initialHelpers={[{
            id: "s1", helper_id: "m1", status: "accepted", helperName: "Hallie Broussard",
            helper_confirmed_at: "2032-10-29T12:00:00Z", helper_on_the_way_at: "2032-10-30T13:30:00Z",
            helper_arrived_at: "2032-10-30T14:00:00Z", helper_arrival_verified_at: null, poster_confirmed_arrival_at: null,
            helper_completed_at: null,
          }]} />
      </QueryClientProvider>,
    );

  it("FTU-0386 one tap opens 'Did Hallie arrive?' and calls nothing; 'Not yet' calls nothing", () => {
    rpc.mockReset();
    roster();
    fireEvent.click(screen.getByRole("button", { name: /Confirm Hallie Broussard arrived/ }));
    expect(screen.getByText("Did Hallie arrive?")).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalledWith("rpc_poster_confirm_member_arrival", expect.anything());
    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    expect(rpc).not.toHaveBeenCalledWith("rpc_poster_confirm_member_arrival", expect.anything());
  });

  it("FTU-0386 only 'Yes, they're here' confirms the member's arrival", async () => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: { poster_confirmed_arrival_at: "2032-10-30T14:05:00Z" }, error: null });
    roster();
    fireEvent.click(screen.getByRole("button", { name: /Confirm Hallie Broussard arrived/ }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, they're here" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("rpc_poster_confirm_member_arrival", { _job_id: "j", _helper_id: "m1" }));
  });
});
