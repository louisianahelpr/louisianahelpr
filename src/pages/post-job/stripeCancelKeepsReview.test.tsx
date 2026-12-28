/**
 * IPH-01 (audit 2026-12-27), found by walking the fix in WebKit: Stripe's cancel link opened Post a job's "When and
 * where", two screens before the Review the poster had left. App.tsx draws <Routes location={...}>, and under that prop
 * React Router tells every page that each navigation is a "POP", so the post flow read the link, and the clean address
 * after it, as two presses of Back. Drawn here the way App.tsx draws it, on a real browser history.
 *
 * @mutate src/pages/post-job/usePostStepHistory.ts |     if (moved && popped) { |     if (moved && navigationType === "POP") {
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { BrowserRouter, Route, Routes, useLocation, useNavigate, useNavigationType, type NavigateFunction } from "react-router-dom";
import { usePostStepHistory } from "./usePostStepHistory";

const stepBack = vi.fn();
let go: NavigateFunction;
let type = "";
function Flow({ depth }: { depth: number }) {
  go = useNavigate();
  type = useNavigationType();
  usePostStepHistory(depth, stepBack);
  return null;
}
function AsInApp({ depth }: { depth: number }) {
  return <Routes location={useLocation()}><Route path="/post-job" element={<Flow depth={depth} />} /></Routes>;
}
const at = (depth: number) => <BrowserRouter><AsInApp depth={depth} /></BrowserRouter>;
const flush = () => act(async () => { await new Promise((r) => { setTimeout(r, 30); }); });

beforeEach(() => { window.history.replaceState(null, "", "/post-job"); stepBack.mockClear(); });
afterEach(cleanup);

describe("Post a job's Review, back from Stripe in the app", () => {
  it("the cancel link and the clean address after it are not presses of Back; a real Back still is one", async () => {
    const { rerender } = render(at(0));
    await flush();
    rerender(at(5));
    await flush();
    rerender(at(6));
    await flush();
    expect(window.history.state.usr).toMatchObject({ postStep: 6 });

    await act(async () => { await go("/post-job?checkout=cancelled&left_job=j1"); });
    await flush();
    expect(type, "the premise: under <Routes location> every navigation reads as POP").toBe("POP");
    await act(async () => { await go("/post-job", { replace: true, state: { keptPost: true } }); });
    await flush();
    expect(stepBack, "Review was stepped back by the link that returned to it").not.toHaveBeenCalled();

    // Back to Review's own entry: still Review. Back again, to Budget's: one step.
    await act(async () => { window.history.back(); });
    await waitFor(() => expect(window.history.state.usr).toMatchObject({ postStep: 6 }));
    await flush();
    expect(stepBack).not.toHaveBeenCalled();
    await act(async () => { window.history.back(); });
    await waitFor(() => expect(window.history.state.usr).toMatchObject({ postStep: 5 }));
    await flush();
    expect(stepBack).toHaveBeenCalledTimes(1);
  });
});
