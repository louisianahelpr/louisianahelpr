/**
 * What a member who cannot see the screen, or has no mouse, is told (audit 2026-12-28).
 * SPQ-06: 308 Declutter pins hidden under the map's bubbles were each a Tab stop.
 * SPQ-11: a search or a filter said "Searching…" and never what it found.
 * SPQ-18: photo pickers with no name; an unread chat whose own button never said so.
 * SPQ-19: a set of 25 choices took 25 Tab presses, and arrow keys did nothing.
 *
 * @mutate src/components/declutter/DeclutterMap.tsx |   usePinFocusability(mapRef, mapReady, placedKey); |
 * @mutate src/components/ui/ResultsAnnouncer.tsx |       setSaid(text); |
 * @mutate src/components/ui/ResultsAnnouncer.tsx |     if (!text \|\| text === known.current) return; |     if (!text) return;
 * @mutate src/components/ui/FilterChips.tsx |     <ResultsAnnouncer text={shown === null | <ResultsAnnouncer text={true
 * @mutate src/components/ui/rovingRadios.ts |   if (next !== pill) next.click(); |
 * @mutate src/components/ui/ChoicePill.tsx |   useLayoutEffect(() => syncRovingRadios(ref.current)); |
 * @mutate src/components/ui/HiddenFileInput.tsx | aria-hidden={props.tabIndex === -1 ? true : undefined} |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ResultsAnnouncer, saidResults } from "@/components/ui/ResultsAnnouncer";
import { FilterChips } from "@/components/ui/FilterChips";
import { StatusBoxes } from "@/components/sections/StatusBoxes";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { usePinFocusability } from "@/components/browseMap/usePinFocusability";
import { blankComments } from "./helpers/blankNonCode";
import { walkSource } from "./helpers/walkSource";

const ROOT = resolve(__dirname, "../..");
const code = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const said = () => document.querySelector("[data-results-said]")?.textContent ?? "";

describe("what a search or a filter found is said (SPQ-11)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { cleanup(); vi.useRealTimers(); });
  const settle = () => act(() => { vi.advanceTimersByTime(600); });

  it("says a new answer once it settles, not what was there when the page opened", () => {
    const { rerender } = render(<ResultsAnnouncer text="30 Helprs" />);
    settle();
    expect(said()).toBe("");
    rerender(<ResultsAnnouncer text={null} />);
    rerender(<ResultsAnnouncer text="4 Helprs" />);
    rerender(<ResultsAnnouncer text={saidResults("lamp", 12)} />);
    expect(said()).toBe("");
    settle();
    expect(said()).toBe("12 results for “lamp”");
    expect(document.querySelector("[data-results-said]")).toHaveAttribute("aria-live", "polite");
    expect(saidResults("lamp", 1)).toBe("1 result for “lamp”");
  });

  it("the Inbox chips and the status row say the pressed one and how many it lists", () => {
    const chips = [{ value: "all", label: "All" }, { value: "unread", label: "Unread · 3" }] as const;
    const row = (value: "all" | "unread", shown: number | null) => <FilterChips chips={chips} value={value} onChange={() => undefined} label="Filter" chipAttr="data-c" shown={shown} />;
    const inbox = render(row("all", 9));
    inbox.rerender(row("unread", 3));
    settle();
    expect(said()).toBe("Unread: 3");
    inbox.unmount();
    const boxes = [{ key: "done", label: "Done", count: 249 }];
    const posted = render(<StatusBoxes boxes={boxes} value={null} onToggle={() => undefined} allCount={794} emptyLine={false} />);
    posted.rerender(<StatusBoxes boxes={boxes} value="done" onToggle={() => undefined} allCount={794} emptyLine={false} />);
    settle();
    expect(said()).toBe("Done: 249");
  });

  it("every screen the audit found silent has the line", () => {
    for (const f of ["src/pages/search/SearchPage.tsx", "src/pages/helprs/FindHelprs.tsx", "src/pages/info/HelpCenter.tsx", "src/pages/info/holidays/HolidayHub.tsx", "src/components/profile/ScheduleTab.tsx", "src/components/ui/FilterChips.tsx", "src/components/sections/StatusBoxes.tsx"]) {
      expect(code(f), f).toMatch(/<ResultsAnnouncer text=\{/);
    }
  });
});

describe("a set of choices is one Tab stop with arrow keys (SPQ-19)", () => {
  function Set() {
    const [on, setOn] = useState("Any");
    return (
      <div role="radiogroup" aria-label="Skill">
        {["Any", "Cleaning", "Moving"].map((s) => <ChoicePill key={s} selected={on === s} onClick={() => setOn(s)}>{s}</ChoicePill>)}
      </div>
    );
  }
  afterEach(cleanup);
  const stops = () => screen.getAllByRole("radio").filter((r) => r.tabIndex === 0).map((r) => r.textContent);

  it("Tab reaches the chosen one only; arrows, Home and End move and pick, and wrap", () => {
    render(<Set />);
    expect(stops()).toEqual(["Any"]);
    const key = (k: string) => fireEvent.keyDown(document.activeElement!, { key: k });
    screen.getByText("Any").focus();
    key("ArrowRight");
    expect(document.activeElement).toHaveTextContent("Cleaning");
    expect(screen.getByRole("radio", { checked: true })).toHaveTextContent("Cleaning");
    expect(stops()).toEqual(["Cleaning"]);
    key("End");
    expect(stops()).toEqual(["Moving"]);
    key("ArrowDown");
    expect(stops()).toEqual(["Any"]);
  });

  it("with nothing chosen yet, the first one takes Tab", () => {
    render(<div role="radiogroup" aria-label="Day"><ChoicePill selected={false}>Mon</ChoicePill><ChoicePill selected={false}>Tue</ChoicePill></div>);
    expect(stops()).toEqual(["Mon"]);
  });
});

describe("names (SPQ-18)", () => {
  afterEach(cleanup);
  it("a photo picker opened by its button is not a second, nameless thing", () => {
    render(<><HiddenFileInput data-testid="behind" tabIndex={-1} /><HiddenFileInput data-testid="own" aria-label="Add a photo" /></>);
    expect(screen.getByTestId("behind")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("own")).not.toHaveAttribute("aria-hidden");
  });

  it("a list holds list items: no date line is a separator inside one", () => {
    const files = walkSource([resolve(ROOT, "src")]).filter((f: string) => f.endsWith(".tsx") && !f.includes(".test."));
    expect(files.length).toBeGreaterThan(500);
    expect(files.filter((f: string) => /<li\b[^>]*role="separator"/.test(blankComments(readFileSync(f, "utf8"))))).toEqual([]);
  });

  it("an unread chat says so in its own button", () => {
    const row = code("src/components/messages/ConversationRow.tsx");
    expect(row).toMatch(/className="flex-1 min-w-0 text-left self-center"\s*>\s*(?:\{\s*\}\s*)?\{hasUnreadFromOther && <span className="sr-only">/);
  });
});

describe("pins under a bubble leave the Tab order (SPQ-06)", () => {
  afterEach(cleanup);
  it("on both maps", async () => {
    const box = document.createElement("div");
    box.innerHTML = '<div class="browse-map-pin" id="under" tabindex="0" style="pointer-events:none"></div><div class="browse-map-pin" id="alone" tabindex="0" style="pointer-events:auto"></div>';
    document.body.append(box);
    const map = { element: box, addEventListener: () => undefined, removeEventListener: () => undefined };
    function Map() { usePinFocusability({ current: map } as never, true, "pins"); return null; }
    render(<Map />);
    await vi.waitFor(() => expect(box.querySelector<HTMLElement>("#under")!.tabIndex).toBe(-1));
    expect(box.querySelector("#under")).toHaveAttribute("aria-hidden", "true");
    expect(box.querySelector<HTMLElement>("#alone")!.tabIndex).toBe(0);
    box.remove();
    expect(code("src/components/declutter/DeclutterMap.tsx")).toContain("usePinFocusability(mapRef, mapReady, placedKey);");
    expect(code("src/components/BrowseMap.tsx")).toContain("usePinFocusability(mapRef, mapReady, visibleJobs);");
  });
});
