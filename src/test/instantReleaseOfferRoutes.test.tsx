/**
 * JOB-232 (Jobs deep audit 12-03): the one-time Instant Release toast's action set window.location.href (a full reload,
 * a cold boot in the iOS web view) and read "Turn It On" in Title Case. It changes route now, "Turn it on".
 *
 * @mutate src/components/job-card/activityActions/useLifecycleHandlers.ts | onClick: () => goTo("/profile?tab=auto_tip") | onClick: () => { window.location.href = "/profile?tab=auto_tip"; }
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { act } from "react";
import { blankComments } from "./helpers/blankNonCode";
import { useNavigateIfRouted } from "@/hooks/useNavigateIfRouted";

const ROOT = resolve(__dirname, "../..");

describe("JOB-232: the Instant Release offer changes route", () => {
  it("the action navigates in-app and is sentence case", () => {
    const code = blankComments(readFileSync(resolve(ROOT, "src/components/job-card/activityActions/useLifecycleHandlers.ts"), "utf8"));
    expect(code).toContain('label: "Turn it on"');
    expect(code).not.toContain("Turn It On");
    // One in-app route helper for every action (same train): goTo navigates when routed, else a popstate move.
    expect(code).toMatch(/if \(deps\.navigate\) \{\s*deps\.navigate\(to\)/);
    expect(code).toContain('onClick: () => goTo("/profile?tab=auto_tip")');
    for (const f of ["src/components/job-card/useActivityActions.ts", "src/pages/jobs/jobPage/usePosterPageFlows.tsx"]) {
      expect(blankComments(readFileSync(resolve(ROOT, f), "utf8")), f).toMatch(/createLifecycleHandlers\(\{\s*navigate,/);
    }
  });

  it("useNavigateIfRouted: a route change inside a router, undefined outside", () => {
    expect(renderHook(() => useNavigateIfRouted()).result.current).toBeUndefined();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(MemoryRouter, { initialEntries: ["/jobs"] }, children);
    const { result } = renderHook(() => ({ go: useNavigateIfRouted(), loc: useLocation() }), { wrapper });
    act(() => result.current.go!("/profile?tab=auto_tip"));
    expect(result.current.loc.pathname + result.current.loc.search).toBe("/profile?tab=auto_tip");
  });
});
