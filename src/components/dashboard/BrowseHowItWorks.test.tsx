/**
 * FTU-0349: Browse says how applying works (free, picked = an offer you accept, paid 3 days after approval) until the
 * member hides it, per account.
 *
 * @mutate src/components/dashboard/BrowseTasksFeed.tsx |             {!showFullSkeleton && <BrowseHowItWorks userId={user?.id} />} |
 * @mutate src/components/dashboard/BrowseHowItWorks.tsx |     safeStorage.setItem(key, "1"); |
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BrowseHowItWorks, BROWSE_HOW_IT_WORKS_HREF, browseHowItWorksKey } from "./BrowseHowItWorks";
import { blankComments } from "@/test/helpers/blankNonCode";

afterEach(() => { cleanup(); localStorage.clear(); });

const show = (userId: string | null) => render(<MemoryRouter><BrowseHowItWorks userId={userId} /></MemoryRouter>);

describe("FTU-0349: how it works, on Browse", () => {
  it("says applying is free, the offer step and when pay comes, with a Help link", () => {
    show("u1");
    expect(screen.getByText(/Apply free\. If you're picked, you accept the offer, do the job, and get paid 3 days after it's approved\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "How it works" }).getAttribute("href")).toBe(BROWSE_HOW_IT_WORKS_HREF);
    expect(BROWSE_HOW_IT_WORKS_HREF).toBe("/help#faq-finding-work");
  });

  it("the X hides it for that account and it stays hidden; another account still sees it", () => {
    show("u1");
    fireEvent.click(screen.getByRole("button", { name: "Hide this tip" }));
    expect(document.querySelector("[data-browse-how-it-works]")).toBeNull();
    expect(localStorage.getItem(browseHowItWorksKey("u1"))).toBe("1");
    cleanup();
    show("u1");
    expect(document.querySelector("[data-browse-how-it-works]")).toBeNull();
    cleanup();
    show("u2");
    expect(document.querySelector("[data-browse-how-it-works]")).not.toBeNull();
  });

  it("the feed mounts it above the list", () => {
    const feed = blankComments(readFileSync(join(process.cwd(), "src/components/dashboard/BrowseTasksFeed.tsx"), "utf8"));
    expect(feed).toContain("<BrowseHowItWorks userId={user?.id} />");
  });
});
