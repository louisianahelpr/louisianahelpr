/**
 * M13 (iOS design audit 11-16): a guest's cold launch landed on a jobs list with no visible label and no way to
 * Declutter, though Declutter is open to everyone. Both guest screens draw the same labelled "Jobs | Declutter" switch,
 * the current one marked; Declutter only while it is open.
 *
 * First launch 12-03 (owner: "the chips for jobs and declutter take up too much space"): the switch is underline tabs,
 * the members' SectionTabs look: page links with aria-current (no pressed chips, no FilterChips), at y58 on both screens (no -mt-2: review 12-03),
 * Owner 12-12: the row is the two tabs only; "+ Post a job" / "+ Sell" is the round floating "+" (SectionCreateFab).
 *
 * @mutate src/pages/home/DashboardGuest.tsx |     {appLook && <GuestSectionSwitch at="jobs" />} |
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | <GuestSectionSwitch at="declutter" /> | <div />
 * @mutate src/components/sections/GuestSectionSwitch.tsx |   if (at !== "declutter" && !open?.has("declutter")) return null; |   if (open) return null;
 * @mutate src/components/sections/GuestSectionSwitch.tsx |               aria-current={sel ? "page" : undefined} |               aria-pressed={sel}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";

const state = vi.hoisted(() => ({ open: new Set<string>(["declutter"]) as Set<string> | null }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: state.open, settled: true, failed: false }) }));

import { GuestSectionSwitch } from "@/components/sections/GuestSectionSwitch";

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}
function show(at: "jobs" | "declutter") {
  render(
    <MemoryRouter initialEntries={[at === "jobs" ? "/browse" : "/declutter"]}>
      <GuestSectionSwitch at={at} />
      <Routes><Route path="*" element={<Where />} /></Routes>
    </MemoryRouter>,
  );
}
const tabs = () => [...document.querySelectorAll<HTMLAnchorElement>("[data-guest-section]")];
afterEach(() => { cleanup(); state.open = new Set(["declutter"]); });

describe("a guest's first screen is labelled and reaches Declutter (M13, tabs since 12-03)", () => {
  it("Jobs | Declutter as page links, the current one aria-current; a tap opens the other", () => {
    show("jobs");
    expect(tabs().map((c) => c.textContent)).toEqual(["Jobs", "Declutter"]);
    expect(tabs().map((c) => c.tagName)).toEqual(["A", "A"]);
    expect(tabs()[0].getAttribute("aria-current")).toBe("page");
    expect(tabs()[1].getAttribute("aria-current")).toBeNull();
    expect(document.querySelector("[aria-pressed]")).toBeNull();
    expect(screen.getByRole("navigation", { name: "Sections" })).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Declutter" }));
    expect(screen.getByTestId("where").textContent).toBe("/declutter");
    cleanup();
    show("declutter");
    expect(tabs()[1].getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByRole("link", { name: "Jobs" }));
    expect(screen.getByTestId("where").textContent).toBe("/browse");
  });

  it("the tabs have no fill: the members' underline tab look, 44px, the selected one underlined", () => {
    show("jobs");
    expect(tabs().length).toBeGreaterThan(1);
    for (const t of tabs()) {
      expect(t.className).toMatch(/\bsection-tab\b/);
      expect(t.className).toMatch(/\bh-11 min-h-11\b/);
      expect(t.className).not.toMatch(/\bbtn-grad-primary\b|\bbg-/);
    }
    expect(tabs()[0].className).toMatch(/\bsection-tab-selected\b/);
    expect(tabs()[1].className).not.toMatch(/\bsection-tab-selected\b/);
    expect(document.querySelector("[data-guest-section-switch]")!.className).toMatch(/\bborder-b\b/);
  });

  it("owner 12-12: the row is the two tabs and nothing else (no add button at its end)", () => {
    show("jobs");
    const row = document.querySelector("[data-guest-section-switch]")!;
    expect(row.children).toHaveLength(1);
    expect(row.querySelector("a[href='/post-job'], a[href='/declutter/sell']")).toBeNull();
  });

  it("no tabs while Declutter is not open to everyone: nothing", () => {
    state.open = new Set();
    show("jobs");
    expect(tabs()).toHaveLength(0);
    expect(document.querySelector("[data-guest-section-switch]")).toBeNull();
    cleanup();
    state.open = null;
    show("jobs");
    expect(tabs()).toHaveLength(0);
  });

  it("both guest screens draw it, with no margin of its own and no add button in it; no FilterChips", () => {
    const jobs = blankComments(readFileSync("src/pages/home/DashboardGuest.tsx", "utf8"));
    expect(jobs).toContain('<GuestSectionSwitch at="jobs" />');
    expect(blankComments(readFileSync("src/components/declutter/DeclutterGuestHome.tsx", "utf8"))).toContain('<GuestSectionSwitch at="declutter" />');
    expect(readFileSync("src/components/sections/GuestSectionSwitch.tsx", "utf8")).not.toMatch(/FilterChips|aria-pressed/);
  });
});
