/**
 * UI sweep, error pass (#4733): with every ratings read failing, /profile showed the card with no stars and not a word
 * about it, as if the member had no reviews. Profile.tsx hands ProfileLanding `statsError` and `onRetryStats`; the
 * landing took neither. It now says so in one row, with a Try again that re-reads only the ratings.
 *
 * @mutate src/components/profile/ProfileLanding.tsx | {statsError && <ProfileSectionError | {false && <ProfileSectionError
 * @mutate src/components/profile/ProfileLanding.tsx | onRetry={() => onRetryStats?.()} | onRetry={() => undefined}
 * @mutate src/pages/profile/Profile.tsx | statsError={statsQuery.isError} | statsError={false}
 */
import { readFileSync } from "node:fs";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/components/sections/AppTopBar", () => ({ AppTopBar: () => null }));
vi.mock("@/components/profile/profileLanding/YouMenu", () => ({ YouMenu: () => null }));
vi.mock("@/components/profile/profileLanding/YouCard", () => ({ YouCard: () => <div>card</div> }));
vi.mock("@/components/profile/profileLanding/PayoutSlot", () => ({ PayoutSlot: () => null }));
vi.mock("@/components/profile/profileLanding/YourActivity", () => ({ YourActivity: () => null }));
vi.mock("@/components/profile/YourPageLink", () => ({ YourPageLink: () => null }));
vi.mock("@/components/profile/useMyPageHidden", () => ({ useMyPageHidden: () => false }));

import { ProfileLanding } from "@/components/profile/ProfileLanding";

type Props = ComponentProps<typeof ProfileLanding>;
const mount = (over: Partial<Props>) => {
  const props = { profile: null, onSelectTab: vi.fn(), onRequestDelete: vi.fn(), onRequestLogout: vi.fn(), ...over };
  return render(<ProfileLanding {...(props as unknown as Props)} />);
};

describe("a failed ratings read is said on /profile", () => {
  it("shows the row, and Try again re-reads the ratings", () => {
    const retry = vi.fn();
    mount({ statsError: true, onRetryStats: retry });
    expect(screen.getByRole("alert").textContent).toContain("Couldn't load your rating and reviews.");
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("says nothing when the read worked", () => {
    mount({ statsError: false });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Profile hands the landing the ratings query's own state and refetch", () => {
    const profile = blankComments(readFileSync("src/pages/profile/Profile.tsx", "utf8"));
    expect(profile).toContain("statsError={statsQuery.isError}");
    expect(profile).toMatch(/onRetryStats=\{\(\) => \{ statsQuery\.refetch\(\); \}\}/);
  });
});
