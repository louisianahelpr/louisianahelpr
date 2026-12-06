/**
 * Fix queue 12-03, Q4-30 DEC-420: a public profile's "I have this" never sends a seller who is too far from the post
 * to fill a whole new listing that can't answer it. A post missing from a full read of the posts near the seller is
 * closed or out of reach, so the seller is told why and stays on the Wanted tab. The quick list is used only when the
 * read failed or came back at its cap, where the post may still be in reach.
 *
 * @mutate src/components/declutter/useWantedAnswerLink.ts |     if (!post && quickList && maybeInReach) { |     if (!post && quickList) {
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { WantedNear } from "@/lib/declutter/wanted";

vi.mock("sonner", () => {
  const toast = Object.assign(vi.fn(), { error: vi.fn() });
  return { toast };
});

const { toast } = await import("sonner");
const { useWantedAnswerLink, WANTED_NEAR_CAP } = await import("@/components/declutter/useWantedAnswerLink");
const { quickListHref, wantedAnswerHref } = await import("@/lib/declutter/wantedLinks");

const post = (id: string): WantedNear => ({
  id, what: "Crib", category: "baby", max_price_cents: 5000, poster_name: "Ann B.", miles: 3,
  expires_at: "2027-01-01T00:00:00Z", replied: false,
});
const quick = quickListHref({ id: "far", max_price_cents: 5000, what: "Crib" });

function Probe({ data, isError, open }: { data: WantedNear[]; isError: boolean; open: (p: WantedNear) => void }) {
  useWantedAnswerLink({ data, isLoading: false, isError }, open, { gone: "gone", alreadyAnswered: "answered" });
  return null;
}
function At() {
  const l = useLocation();
  return <p data-testid="at">{l.pathname + l.search}</p>;
}
const mount = (data: WantedNear[], isError = false) => {
  const open = vi.fn();
  const view = render(
    <MemoryRouter initialEntries={[{ pathname: "/declutter", search: `?${wantedAnswerHref({ id: "far" }).split("?")[1]}`, state: { quickList: quick } }]}>
      <Routes><Route path="/declutter" element={<Probe data={data} isError={isError} open={open} />} /><Route path="*" element={null} /></Routes>
      <At />
    </MemoryRouter>,
  );
  return { open, at: () => view.getByTestId("at").textContent };
};

afterEach(() => {
  cleanup();
  vi.mocked(toast.error).mockClear();
});

describe("Q4-30 DEC-420: I have this from a profile, for a post the seller can't reach", () => {
  it("DEC-420 a post missing from a full read near the seller says why and never opens the sell flow", () => {
    const near = [post("p1"), post("p2")];
    expect(near.length).toBeGreaterThan(0);
    const { open, at } = mount(near);
    expect(open).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("gone");
    expect(at()).toBe("/declutter?tab=wanted");
    expect(at()).not.toContain("/declutter/sell");
  });

  it("DEC-420 the quick list is kept only when the read failed or hit its cap, where the post may still be in reach", () => {
    expect(WANTED_NEAR_CAP).toBe(50);
    const capped = mount(Array.from({ length: WANTED_NEAR_CAP }, (_, i) => post(`p${i}`)));
    expect(capped.at()).toBe(quick);
    cleanup();
    const failed = mount([], true);
    expect(failed.at()).toBe(quick);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("DEC-420 a post in reach still opens I have this on it, so a listing the seller has can answer", () => {
    const { open, at } = mount([post("p1"), post("far")]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0].id).toBe("far");
    expect(at()).toBe("/declutter?tab=wanted");
  });
});
