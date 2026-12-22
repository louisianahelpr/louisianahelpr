/**
 * FTU-0164 (audit 12-16 lane ftu-01): the phone guest Browse skeleton mirrors the page and draws six cards like
 * DashboardGuest's own loader. Since the quiet Jobs list (owner 2026-12-21, test updated 2026-12-22) the page's bar is
 * the H, the wordmark and "Join / Log in" only, and the search and filter icons sit at the right end of the tab row.
 *
 * @mutate src/components/GuestBrowseSkeleton.tsx |         {Array.from({ length: 6 }).map((_, i) => (\n          <JobCardSkeleton key={i} />\n        ))}\n      </div>\n    </div>\n  </div>\n\n    ); |         {Array.from({ length: 5 }).map((_, i) => (\n          <JobCardSkeleton key={i} />\n        ))}\n      </div>\n    </div>\n  </div>\n\n    );
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
import GuestBrowseSkeleton from "@/components/GuestBrowseSkeleton";

afterEach(cleanup);

describe("FTU-0164 guest Browse skeleton (phone)", () => {
  it("the bar, the tab row and its two icons are the page's shape, and six cards follow", () => {
    render(<GuestBrowseSkeleton />);
    const root = screen.getByTestId("guest-browse-skeleton");
    const row = root.querySelector("[data-skeleton-top-row]")!;
    // The bar: H, wordmark, spacer, "Join / Log in". No icons.
    expect(row.children.length).toBe(4);
    expect(row.querySelectorAll(".h-10.w-10, .h-11.w-11").length).toBe(0);
    // The tab row: "Jobs" and "Declutter" left, search and filters (44px each) right.
    const tabs = root.querySelector("[data-skeleton-section-switch]")!;
    expect(tabs.children.length).toBe(2);
    expect(tabs.children[0].children.length).toBe(2);
    expect(tabs.children[1].querySelectorAll(".h-11.w-11").length).toBe(2);
    expect(root.querySelectorAll("[data-feed-row-skeleton]").length).toBe(6);
  });
});
