/**
 * JFI-02 (Jobs find audit 12-27): signed in, Back with a job or the Filters sheet open left Jobs for the page before it.
 * Both have their own history entry now.
 *
 * @mutate src/pages/home/useDetailJob.ts |       }, { replace: onSheetEntry, state: |       }, { replace: true, state:
 * @mutate src/pages/home/useDetailJob.ts |     if (hadJobParam.current && !jobParam) { |     if (false) {
 * @mutate src/hooks/useFiltersSheetEntry.ts |       if (stateObject(at.state)[MARK] === mine.id && shown === mine.view) go(-1); |       if (stateObject(at.state)[MARK] === mine.id) go(-1);
 * @mutate src/hooks/useFiltersSheetEntry.ts |       now.current.close(); |
 */
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { useState } from "react";
import { MemoryRouter, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { EnrichedJob } from "@/components/dashboard/types";
import { useFiltersSheetEntry } from "@/hooks/useFiltersSheetEntry";
import { useSearchParamMirror } from "@/hooks/useSearchParamMirror";
import { useDetailJob } from "@/pages/home/useDetailJob";
import { readFileSync } from "node:fs";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const jobs = [{ id: "a", title: "Rake leaves" }, { id: "b", title: "Mow" }] as unknown as EnrichedJob[];
const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={["/home", "/jobs?cat=yard"]} initialIndex={1}>{children}</MemoryRouter>;

function sheet() {
  return renderHook(() => {
    const [searchParams, setSearchParams] = useSearchParams();
    const loc = useLocation();
    return { at: loc.pathname + loc.search, nav: useNavigate(), ...useDetailJob({ containerRef: { current: null }, searchParams, setSearchParams, allJobs: jobs, feedSettled: true }) };
  }, { wrapper }).result;
}

describe("Back closes the open job and keeps the list", () => {
  it("open, Back: the same list; Back again: the page before", () => {
    const r = sheet();
    act(() => r.current.openDetailJob(jobs[0]));
    expect(r.current.at).toBe("/jobs?cat=yard&job=a&tab=browse");
    act(() => r.current.nav(-1));
    expect([r.current.at, r.current.detailJob]).toEqual(["/jobs?cat=yard", null]);
    act(() => r.current.nav(-1));
    expect(r.current.at).toBe("/home");
  });

  it("the X leaves no extra entry, even pressed twice, and a second job reuses the first one's", () => {
    const r = sheet();
    act(() => r.current.openDetailJob(jobs[0]));
    act(() => r.current.openDetailJob(jobs[1]));
    expect(r.current.at).toContain("job=b");
    act(() => { r.current.closeDetailJob(); r.current.closeDetailJob(); });
    expect([r.current.at, r.current.detailJob]).toEqual(["/jobs?cat=yard", null]);
    act(() => r.current.nav(-1));
    expect(r.current.at).toBe("/home");
  });
});

function filters() {
  return renderHook(() => {
    const [open, setOpen] = useState(false);
    const [cat, setCat] = useState("yard");
    useSearchParamMirror({ cat }, (read) => setCat(read("cat")));
    useFiltersSheetEntry(open, cat, () => setOpen(false));
    const loc = useLocation();
    return { at: loc.pathname + loc.search, nav: useNavigate(), open, setOpen, cat, setCat };
  }, { wrapper }).result;
}

describe("Back closes the Filters sheet", () => {
  it("nothing picked: Back closes it, and closing it leaves no extra entry", () => {
    const r = filters();
    act(() => r.current.setOpen(true));
    act(() => r.current.nav(-1));
    expect([r.current.at, r.current.open]).toEqual(["/jobs?cat=yard", false]);
    act(() => r.current.setOpen(true));
    act(() => r.current.setOpen(false));
    act(() => r.current.nav(-1));
    expect(r.current.at).toBe("/home");
  });

  it("something picked, then closed: the choice stays, and one Back goes to the list as it was", () => {
    const r = filters();
    act(() => r.current.setOpen(true));
    act(() => r.current.setCat("pets"));
    act(() => r.current.setOpen(false));
    expect([r.current.at, r.current.cat]).toEqual(["/jobs?cat=pets", "pets"]);
    act(() => r.current.nav(-1));
    expect([r.current.at, r.current.cat]).toEqual(["/jobs?cat=yard", "yard"]);
    act(() => r.current.nav(-1));
    expect(r.current.at).toBe("/home");
  });

  it("Browse uses it", () => {
    expect(readFileSync("src/hooks/useDashboardFilters.ts", "utf8")).toContain("useFiltersSheetEntry(filtersOpen, filterKey,");
  });
});
