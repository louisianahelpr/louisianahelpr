/**
 * FTU-0164 (audit 12-16 lane ftu-01): the phone guest Browse skeleton mirrors the compact top bar (back slot, H, three
 * 40px icons, one pill) and draws six cards like DashboardGuest's own loader.
 *
 * @mutate src/components/GuestBrowseSkeleton.tsx |         {Array.from({ length: 6 }).map((_, i) => (\n          <JobCardSkeleton key={i} />\n        ))}\n      </div>\n    </div>\n  </div>\n\n    ); |         {Array.from({ length: 5 }).map((_, i) => (\n          <JobCardSkeleton key={i} />\n        ))}\n      </div>\n    </div>\n  </div>\n\n    );
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
import GuestBrowseSkeleton from "@/components/GuestBrowseSkeleton";

afterEach(cleanup);

describe("FTU-0164 guest Browse skeleton (phone)", () => {
  it("the top row is the compact bar's shape, and six cards follow", () => {
    render(<GuestBrowseSkeleton />);
    const root = screen.getByTestId("guest-browse-skeleton");
    const row = root.querySelector("[data-skeleton-top-row]")!;
    expect(row.querySelectorAll(".h-10.w-10").length).toBe(3);
    expect(row.querySelector(".h-11.w-11")).toBeTruthy();
    expect(root.querySelector(".space-y-list")!.children.length).toBe(6);
  });
});
