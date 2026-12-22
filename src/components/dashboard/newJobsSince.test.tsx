/**
 * FTU-0213: "3 new" on a saved Jobs search opened Browse with nothing marking which jobs were new.
 *
 * @mutate src/components/dashboard/feedCards.tsx | {isNewJob(job, common.newSince) && <NewJobLabel />} | {null}
 * @mutate src/components/dashboard/newJobsSince.tsx | (opened.raw !== raw || opened.search === search) | true
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";

vi.mock("@/components/dashboard/SwipeableJobCard", () => ({ default: ({ job }: { job: { title: string } }) => <p>{job.title}</p> }));

import { JobFeedCard, type JobCardCommonProps } from "@/components/dashboard/feedCards";
import { useNewJobsSince } from "@/components/dashboard/newJobsSince";
import type { EnrichedJob } from "@/components/dashboard/types";

const SINCE = "2026-12-01T12:00:00.000Z";
const job = (id: string, created_at: string) => ({ id, title: id, created_at }) as unknown as EnrichedJob;

function Feed() {
  const go = useNavigate();
  const common = { newSince: useNewJobsSince() } as unknown as JobCardCommonProps;
  return (
    <>
      <JobFeedCard job={job("after", "2026-12-02T00:00:00.000Z")} index={0} common={common} />
      <JobFeedCard job={job("before", "2026-11-30T00:00:00.000Z")} index={1} common={common} />
      <button onClick={() => go(`/jobs?tab=browse&q=yard&new=${SINCE}&job=after`)}>open a job</button>
      <button onClick={() => go(`/jobs?tab=browse&q=paint&new=${SINCE}`)}>change the search</button>
    </>
  );
}
const show = (url: string) => render(<MemoryRouter initialEntries={[url]}><Feed /></MemoryRouter>);

describe("FTU-0213: Jobs Browse marks the jobs a saved search counted as new", () => {
  it("only a job posted after the last look wears New, until the search changes", () => {
    const { container } = show(`/jobs?tab=browse&q=yard&new=${SINCE}`);
    const labels = () => container.querySelectorAll("[data-new-job]");
    expect(labels()).toHaveLength(1);
    expect(labels()[0].textContent).toBe("New");
    expect(labels()[0].nextElementSibling?.textContent).toBe("after");
    fireEvent.click(screen.getByText("open a job"));
    expect(labels()).toHaveLength(1);
    fireEvent.click(screen.getByText("change the search"));
    expect(labels()).toHaveLength(0);
  });

  it("no new= in the address, or a bad one, marks nothing", () => {
    expect(show("/jobs?tab=browse&q=yard").container.querySelector("[data-new-job]")).toBeNull();
    expect(show("/jobs?tab=browse&new=yesterday").container.querySelector("[data-new-job]")).toBeNull();
  });
});
