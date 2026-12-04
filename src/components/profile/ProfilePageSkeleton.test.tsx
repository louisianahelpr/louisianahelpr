import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ProfilePageSkeleton } from "./ProfilePageSkeleton";
import { YOU_ROWS, YOU_STATIC_CAPTIONS } from "./profileLanding/YouMenu";
import { PROFILE_PAGE_TITLE } from "./profileLanding/headingContract";
import { blankComments } from "@/test/helpers/blankNonCode";

// The shared top bar reads the session and the bell's feed; the skeleton only needs its title here.
vi.mock("@/components/sections/AppTopBar", () => ({
  AppTopBar: ({ title }: { title?: string }) => <header><h1>{title}</h1></header>,
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ isAdmin: false, user: null }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
// FTU-0601: the tile count's own rule (useOpenActivitySections) is covered in fixQueue1203/q4-41; this file draws none.
vi.mock("@/components/profile/profileLanding/openActivitySections", () => ({ useOpenActivitySections: () => ({ open: [], closed: [] }), TILES_PER_SECTION: 2 }));
// FTU-0600 / FTU-1412: the payout reserve is drawn while payout setup is offered or the hire answer is still loading,
// and not once we know setup is not offered (the real slot draws nothing then).
const payout = vi.hoisted(() => ({ row: "offered" as "hidden" | "pending" | "offered" }));
vi.mock("@/hooks/usePayoutRowState", () => ({ usePayoutRowState: () => payout.row }));

/**
 * /profile's FIRST FRAME HAS WORDS IN IT (Q1173, the owner's data-aware
 * skeleton rule, Q722).
 *
 * Measured 2026-10-03 (Q1158 lab, local build, prod data, 375 Slow 4G + 4x
 * CPU): the landing's skeleton was bones only, on screen at 4.16 s, and FCP
 * waited for the profile card at 4.96 s. Since board 18 (2026-10-20) the
 * landing is the "You" top bar, the profile card, the activity tiles and FOUR
 * rows (Money · Notifications · Settings · Talk to a real person). The title and the
 * rows' words are known before any data, so the skeleton draws them for real
 * (YouMenuList itself, inert); the card and tiles (data) stay as bones.
 */

// @mutate src/components/profile/ProfilePageSkeleton.tsx | <YouMenuList captions={youStaticCaptions()} last={GIFT_GUIDES_ROW} /> | <Skeleton className="h-[224px] rounded-ds-lg" />
// @mutate src/components/profile/ProfilePageSkeleton.tsx | <AppTopBar title={profilePageTitle()} showProfile={false} /> | <AppTopBar title=" " showProfile={false} />
// @mutate src/components/profile/profileLanding/YouMenu.tsx | disabled={!onSelect} | disabled={false}
// @mutate src/components/profile/ProfilePageSkeleton.tsx | const payoutHidden = usePayoutRowState() === "hidden"; | const payoutHidden = usePayoutRowState() !== "offered";

const renderSkeleton = () =>
  render(
    <MemoryRouter>
      <ProfilePageSkeleton />
    </MemoryRouter>,
  );

describe("the Profile landing skeleton draws what is known before data (Q1173)", () => {
  it("paints the landing's real title as the page's h1", () => {
    renderSkeleton();
    expect(screen.getByRole("heading", { level: 1, name: PROFILE_PAGE_TITLE })).toBeTruthy();
  });

  it("FTU-0600: no payout reserve once we know payout setup is not offered, so nothing flashes and collapses", () => {
    payout.row = "hidden";
    try {
      const { container } = renderSkeleton();
      expect(container.querySelectorAll("[data-payout-copy]").length).toBe(0);
      expect(container.querySelectorAll("button").length).toBe(YOU_ROWS.length);
    } finally {
      payout.row = "offered";
    }
  });

  it("FTU-1412: the payout reserve stays while the hire answer is still loading", () => {
    payout.row = "pending";
    try {
      const { container } = renderSkeleton();
      const reserve = [...container.querySelectorAll("button")].filter((b) => b.querySelector("[data-payout-copy]"));
      expect(reserve.length).toBe(1);
      expect(container.querySelectorAll("button").length).toBe(YOU_ROWS.length + 1);
    } finally {
      payout.row = "offered";
    }
  });

  it("paints board 18's four rows and their known captions, inert", () => {
    expect(YOU_ROWS.length, "YOU_ROWS is empty: this guard has rotted").toBe(4);
    const { container } = renderSkeleton();
    const root = within(container);
    for (const row of YOU_ROWS) {
      expect(root.getByText(row.label), `the skeleton has no "${row.label}" row`).toBeTruthy();
      const cap = YOU_STATIC_CAPTIONS[row.key];
      if (cap) expect(root.getByText(cap)).toBeTruthy();
    }
    // Every button in the first frame: the four rows, plus the payout row's own reserve.
    const rows = container.querySelectorAll("button");
    const payoutReserve = [...rows].filter((b) => b.querySelector("[data-payout-copy]"));
    expect(payoutReserve.length, "the skeleton's payout slot is not the row's own reserve").toBe(1);
    expect(rows.length).toBe(YOU_ROWS.length + 1);
    for (const row of rows) {
      expect(row.disabled, `"${row.textContent}" is tappable in the skeleton`).toBe(true);
      expect(row.tabIndex).toBe(-1);
    }
  });

  it("the skeleton's static captions read no data, so it never shows a guess", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "profileLanding/YouMenu.tsx"), "utf8"));
    const block = src.slice(src.indexOf("export const YOU_STATIC_CAPTIONS"), src.indexOf("export function youMoneyCaption"));
    expect(block.length, "YOU_STATIC_CAPTIONS not found: this guard has rotted").toBeGreaterThan(40);
    expect(block).not.toMatch(/\buse[A-Z]\w*\s*\(|\bprofile\??\.|earnings/);
  });
});
