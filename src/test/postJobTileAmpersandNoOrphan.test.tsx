/**
 * Jobs polish #135 (12-02): on Post a job's Trades screen the "Concrete & masonry" tile wrapped with the "&" left
 * alone at the end of the first line on phones. The tile now renders "& " as "&" + a no-break space, so the
 * ampersand always moves down with the next word. Render only: the accessible name still reads "Concrete & masonry".
 *
 * @mutate src/components/postjob/JobCategoryGroups.tsx | {label.replace(/& /g, "&\u00a0")} | {label}
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { JobCategoryGroups } from "@/components/postjob/JobCategoryGroups";

vi.mock("@/components/SuggestCategory", () => ({ SuggestCategory: () => null }));

const renderTrades = () =>
  render(
    <JobCategoryGroups category="" setCategory={vi.fn()} group="trades" setGroup={vi.fn()} onPicked={vi.fn()} />,
  );

describe("#135: an & in a category tile never hangs alone at a line end", () => {
  it("the Concrete tile keeps & with the next word and still reads Concrete & masonry", () => {
    renderTrades();
    // The accessible name, whitespace normalised (the no-break space counts as a space), still says it in full.
    const tile = screen.getByRole("button", { name: (n) => /Concrete & masonry/.test(n.replace(/\s+/g, " ")) });
    expect(tile.textContent).toContain("&\u00a0masonry");
    expect(tile.textContent).not.toContain("& masonry");
    expect((tile.textContent ?? "").replace(/\s+/g, " ")).toMatch(/Concrete & masonry/);
  });

  it("no tile on the Trades screen has an & followed by a breaking space", () => {
    renderTrades();
    const tiles = screen.getAllByRole("button").filter((b) => b.textContent?.includes("&"));
    expect(tiles.length).toBeGreaterThan(0);
    for (const b of tiles) expect(b.textContent).not.toMatch(/& /);
  });
});
