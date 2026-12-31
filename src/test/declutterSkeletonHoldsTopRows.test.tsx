// @mutate src/components/declutter/DeclutterSkeletons.tsx | <DeclutterPlaceBones />{cards} | {cards}
// @mutate src/components/declutter/DeclutterSkeletons.tsx | {tab === "browse" && !guest && !guestJoin && memberIntroPending() && <DeclutterIntroBones />} |
// @mutate src/components/declutter/DeclutterSkeletons.tsx | {tab === "browse" && <div aria-hidden data-skeleton-part="results-top" />} | {desktop && guest && <div aria-hidden data-skeleton-part="results-top" />}
// @mutate src/components/declutter/DeclutterSkeletons.tsx | seen >= 1); | seen >= 0);
/**
 * #4253: Declutter's loading frame drew its first photos straight under the tabs. Browse puts up to three things above
 * them, so the photos dropped when it arrived (loading-states run 52855920559, 2026-12-30, 375: poster-e2e's photos sat
 * where a 57px line lands, a guest's where "Add your ZIP" lands: "row 275px -> 57px" and "275px -> 44px"):
 *   1. a new member's one line (DeclutterMemberIntro), known at once from this device's own marks;
 *   2. the results anchor, no height but one 16px gap, at every width, for members and guests;
 *   3. where the miles come from, 44px (DeclutterMilesOrigin / DeclutterAddZip).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/components/sections/SectionScreen", () => ({ SectionScreen: ({ children }: { children: React.ReactNode }) => <div data-screen="">{children}</div> }));

import { DeclutterBrowseBones, DeclutterHomeSkeleton, memberIntroPending } from "@/components/declutter/DeclutterSkeletons";
import { MEMBER_INTRO_SEEN_KEY, MEMBER_INTRO_SESSION_KEY } from "@/components/declutter/DeclutterMemberIntro";
import { enDeclBrowse } from "@/lib/i18n/enDeclBrowse";

const TOKEN = "sb-test-auth-token";
const signIn = () => localStorage.setItem(TOKEN, '{"refresh_token":"r"}');
const parts = (el: JSX.Element) => {
  const { container } = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
  return { container, order: [...container.querySelectorAll("[data-skeleton-part]")].map((e) => e.getAttribute("data-skeleton-part")) };
};

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); });

describe("Declutter's loading frame holds the rows above the first photos", () => {
  it("a new member: the one line, the anchor, the miles line, then the photos", () => {
    signIn();
    const { container, order } = parts(<DeclutterHomeSkeleton />);
    expect(order.length).toBeGreaterThan(2);
    expect(order).toEqual(["member-intro", "results-top", "place"]);
    const intro = container.querySelector('[data-skeleton-part="member-intro"]')!;
    // The real line's own words, so it wraps to the real height at every width.
    expect(intro.textContent).toBe(`${enDeclBrowse["decl.memberIntro"]} ${enDeclBrowse["decl.memberIntroHow"]}`);
    const place = container.querySelector('[data-skeleton-part="place"]')!;
    expect(place.className).toContain("min-h-11");
    expect(place.className).toContain("-mb-4");
    expect(place.nextElementSibling?.tagName).toBe("UL");
  });

  it("a member who has seen the line, and a guest: no line, the anchor and the miles line stay", () => {
    signIn();
    localStorage.setItem(MEMBER_INTRO_SEEN_KEY, "1");
    expect(parts(<DeclutterHomeSkeleton />).order).toEqual(["results-top", "place"]);
    cleanup();
    localStorage.clear();
    const guest = parts(<DeclutterHomeSkeleton />);
    expect(guest.order).toEqual(["results-top", "place"]);
    expect(guest.container.querySelector('[data-skeleton-part="place"]')!.className).toContain("-mb-2");
  });

  it("another tab's bones get none of them", () => {
    signIn();
    expect(parts(<DeclutterHomeSkeleton tab="selling" />).order).toEqual([]);
  });

  it("Browse's own wait draws the miles line too (its line and anchor are the real ones there)", () => {
    expect(parts(<DeclutterBrowseBones />).order).toEqual(["place"]);
  });

  it("the margins are the real lines' own", () => {
    const real = readFileSync(resolve(process.cwd(), "src/components/declutter/DeclutterMilesFrom.tsx"), "utf8");
    expect(real).toMatch(/data-miles-origin=\{origin\.source\} className="-mb-4 flex min-h-11/);
    expect(real).toMatch(/data-add-zip="" className="-mb-2 flex min-h-11/);
  });
});

describe("memberIntroPending reads DeclutterMemberIntro's own marks", () => {
  it("before, during and after the first visit", () => {
    expect(memberIntroPending()).toBe(true);
    localStorage.setItem(MEMBER_INTRO_SEEN_KEY, "1");
    expect(memberIntroPending()).toBe(false);
    sessionStorage.setItem(MEMBER_INTRO_SESSION_KEY, "1");
    expect(memberIntroPending(), "still the first sitting").toBe(true);
    sessionStorage.setItem(MEMBER_INTRO_SESSION_KEY, "closed");
    expect(memberIntroPending(), "closed by the member").toBe(false);
  });
});
