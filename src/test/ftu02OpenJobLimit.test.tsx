/**
 * FTU-0300 / FTU-0301 (audit 12-16 lane ftu-02): the 5-open-job notice names the page "Posts" like the nav, is a
 * neutral card (a limit, not an error) with a 44px link, and every other way to start brings it back at the cap.
 * @mutate src/pages/post-job/EntryChoice.tsx | (atOpenJobLimit ? showLimitNotice() : open()) | open()
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { OpenJobLimitNotice } from "@/pages/post-job/OpenJobLimitNotice";
import { readSource } from "@/test/helpers/walkSource";

describe("open-job limit notice", () => {
  it("links 'Go to Posts' at 44px, in a neutral card", () => {
    render(<MemoryRouter><OpenJobLimitNotice count={5} /></MemoryRouter>);
    const link = screen.getByRole("link", { name: "Go to Posts" });
    expect(link.className).toContain("min-h-[44px]");
    expect(link.className).toContain("text-ds-13");
    expect(document.querySelector("[data-open-job-limit]")?.getAttribute("style") ?? "").not.toMatch(/destructive/);
  });

  it("template, saved Helpr, AI, repost and the draft are all stopped at the cap", () => {
    const entry = readSource("src/pages/post-job/EntryChoice.tsx") ?? "";
    expect(entry).toContain("const capped = (open: () => void) => () => (atOpenJobLimit ? showLimitNotice() : open());");
    expect(entry.match(/capped\(\(\) =>/g)?.length).toBe(5);
  });
});
