/**
 * FTU-1652: the final-warning bar sat over every signed-in screen with no way to put it away. It now has a
 * "Hide for now" button that lasts for the session and gives the page its space back. A suspension has none.
 *
 * @mutate src/components/StrikeBanner.tsx |     (status.ban_status === "final_warning" && !warningHidden)\n  ); |     status.ban_status === "final_warning"\n  );
 * @mutate src/components/StrikeBanner.tsx | sessionStorage.setItem(HIDDEN_KEY, profile.user_id); | void HIDDEN_KEY;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const who = vi.hoisted(() => ({ profile: {} as Record<string, unknown> }));
const space = vi.hoisted(() => ({ set: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: who.profile }) }));
vi.mock("@/hooks/useMyBanReviewOpen", () => ({ useMyBanReviewOpen: () => false }));
vi.mock("@/hooks/useMyFinalWarningUntil", () => ({ useMyFinalWarningUntil: () => null }));
vi.mock("@/lib/offlineBannerLayout", () => ({ useBannerContribution: () => 0, useSetBannerContribution: () => space.set }));

import StrikeBanner from "@/components/StrikeBanner";

const show = () => render(<MemoryRouter initialEntries={["/home"]}><StrikeBanner /></MemoryRouter>);
const warned = (id: string) => ({ user_id: id, ban_status: "final_warning", auto_suspended_until: null });

describe("FTU-1652: the final-warning bar can be put away for the session", () => {
  beforeEach(() => { sessionStorage.clear(); space.set.mockClear(); who.profile = warned("u1"); });
  afterEach(cleanup);

  it("hides, gives its space back, stays hidden this session, and is back in a new one", () => {
    // jsdom measures every element as 0 high, so give the bar a real height.
    const box = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ height: 44 } as DOMRect);
    show();
    expect(space.set).toHaveBeenLastCalledWith(44);
    fireEvent.click(screen.getByRole("button", { name: "Hide for now" }));
    expect(screen.queryByText("Final warning:")).toBeNull();
    expect(space.set).toHaveBeenLastCalledWith(0);
    // The hidden bar must not reserve space again on a later mount (a stale 44 would leave an empty gap).
    cleanup(); space.set.mockClear(); show();
    expect(screen.queryByText("Final warning:")).toBeNull();
    expect(space.set).not.toHaveBeenCalledWith(44);
    cleanup(); sessionStorage.clear(); show();
    expect(screen.getByText("Final warning:")).toBeTruthy();
    box.mockRestore();
  });

  it("hiding it on one account does not hide it for the next person to sign in", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Hide for now" }));
    cleanup(); who.profile = warned("u2"); show();
    expect(screen.getByText("Final warning:")).toBeTruthy();
  });

  it("a suspension cannot be put away", () => {
    who.profile = { user_id: "u1", ban_status: "temp_banned", auto_suspended_until: new Date(Date.now() + 86_400_000).toISOString() };
    show();
    expect(screen.getByText("Account suspended")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
