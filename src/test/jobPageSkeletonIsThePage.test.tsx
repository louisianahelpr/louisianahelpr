// @mutate src/pages/jobs/jobPage/JobPageSkeleton.tsx | <section data-bone="details" | <section hidden data-bone="detail"
// @mutate src/pages/jobs/jobPage/JobPage.tsx |     return <JobPageSkeleton />; |     return null;
// @mutate src/pages/jobs/JobDetail.tsx | <Suspense fallback={<JobPageSkeleton />}> | <Suspense fallback={null}>
// @mutate src/pages/jobs/JobDetail.tsx | hasPersistedAuthToken()) return <JobPageSkeleton />; | false) return <JobPageSkeleton />;
/**
 * #4253: the job page waited as one feed row (76px) and arrived as a page of cards (loading-states run 52855920559,
 * 2026-12-30, 375: "row 22px -> 120px" for the poster). Every wait on the way in now draws the page's own boxes, in its
 * own grid, and a member's three waits (sign-in read, code, job) are one unchanged frame.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { JobPageBones } from "@/pages/jobs/jobPage/JobPageSkeleton";
import { blankComments } from "./helpers/blankNonCode";

const src = (p: string) => blankComments(readFileSync(resolve(process.cwd(), p), "utf8"));
const bones = (el: JSX.Element) => [...render(el).container.querySelectorAll("[data-bone]")].map((b) => b.getAttribute("data-bone"));
afterEach(cleanup);

describe("the job page waits in its own shape", () => {
  it("a member: head with two facts, Details, the next step, the side card", () => {
    expect(bones(<JobPageBones />)).toEqual(["head", "fact", "fact", "details", "steps", "side"]);
  });

  it("a guest: the intro, head, Details and the button, with no next-step card", () => {
    expect(bones(<JobPageBones guest />)).toEqual(["intro", "head", "fact", "fact", "details", "button"]);
  });

  it("the grid is JobPage's own", () => {
    const { container } = render(<JobPageBones />);
    const grid = (container.firstElementChild as HTMLElement).className;
    expect(grid).toContain("lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]");
    expect(src("src/pages/jobs/jobPage/JobPage.tsx")).toContain(`data-layout="v2" className="${grid}"`);
  });

  it("every member wait draws the same frame, and no wait is a feed row", () => {
    expect(src("src/pages/jobs/jobPage/JobPage.tsx")).toMatch(/if \(q\.isPending\) \{\s*return <JobPageSkeleton \/>;/);
    expect(src("src/pages/jobs/jobPage/JobClosedForMe.tsx")).toContain("return <JobPageSkeleton />;");
    const detail = src("src/pages/jobs/JobDetail.tsx");
    expect(detail).toContain("<Suspense fallback={<JobPageSkeleton />}>");
    expect(detail).toMatch(/authLoading && !sessionLost && authPhase !== "offline-empty" && hasPersistedAuthToken\(\)\) return <JobPageSkeleton \/>;/);
    for (const f of ["src/pages/jobs/JobDetail.tsx", "src/pages/jobs/jobPage/JobPage.tsx", "src/pages/jobs/jobPage/JobClosedForMe.tsx"]) expect(src(f)).not.toContain("JobCardSkeleton");
  });
});
