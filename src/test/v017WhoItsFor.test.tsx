import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { TAB_SIDE, WhoItsFor } from "@/components/profile/WhoItsFor";
import { ProfileTabFallback } from "@/components/profile/ProfileTabFallback";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

/**
 * V-017 (visual audit 12-03): the screens that only matter to one side of a job say so under their title, on the real
 * tab and on its loading placeholder alike, so nobody thinks they must fill them in and nothing moves when it lands.
 *
 * @mutate src/components/profile/WhoItsFor.tsx |   availability: "work", |   availability: "hire",
 * @mutate src/components/profile/ProfileTabFallback.tsx |     <WhoItsFor tab={reserveTabFor(tab)} /> |
 * @mutate src/components/profile/AvailabilityTab.tsx |       <WhoItsFor tab="availability" /> |
 * @mutate src/components/profile/CredentialsTab.tsx |       <WhoItsFor tab="credentials" /> |
 * @mutate src/pages/profile/WorkRecord.tsx |       <WhoItsFor tab="work_record" /> |
 * @mutate src/pages/profile/InstantBookTab.tsx |       <WhoItsFor tab="instant_book" /> |
 * @mutate src/pages/profile/AutoTip.tsx |       <WhoItsFor tab="auto_tip" /> |
 * @mutate src/components/profile/SavedHelpersTab.tsx |       <WhoItsFor tab="saved_helpers" /> |
 */
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const FILES: Record<string, string> = {
  availability: "src/components/profile/AvailabilityTab.tsx",
  credentials: "src/components/profile/CredentialsTab.tsx",
  work_record: "src/pages/profile/WorkRecord.tsx",
  instant_book: "src/pages/profile/InstantBookTab.tsx",
  auto_tip: "src/pages/profile/AutoTip.tsx",
  saved_helpers: "src/components/profile/SavedHelpersTab.tsx",
};

const Shell = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
);

afterEach(cleanup);

describe("V-017: one-sided screens say who they are for", () => {
  it("covers exactly the one-sided tabs, each on the right side", () => {
    expect(TAB_SIDE).toEqual({
      availability: "work", credentials: "work", work_record: "work", instant_book: "work",
      auto_tip: "hire", saved_helpers: "hire",
    });
    expect(Object.keys(FILES).length).toBeGreaterThan(5);
    expect(Object.keys(FILES).sort()).toEqual(Object.keys(TAB_SIDE).sort());
  });

  it.each(Object.entries(FILES))("%s draws the line right under its header", (tab, file) => {
    const src = readFileSync(file, "utf8");
    expect(src.replace(/\s+/g, " ")).toMatch(new RegExp(`/> <WhoItsFor tab="${tab}" />`));
  });

  it("the placeholder draws the same line, and a two-sided tab draws none", () => {
    const wait = render(<Shell><ProfileTabFallback tab="availability" /></Shell>);
    expect(wait.container.querySelector("[data-who-its-for]")?.textContent).toBe("Optional. For people who do jobs. Skip it if you only hire.");
    cleanup();
    const both = render(<Shell><ProfileTabFallback tab="receipts" /></Shell>);
    expect(both.container.querySelector("[data-who-its-for]")).toBeNull();
    cleanup();
    const hire = render(<WhoItsFor tab="auto_tip" />);
    expect(hire.container.textContent).toBe("Optional. For when you hire someone. Skip it if you only do jobs.");
  });

  it("has Spanish for every new line", () => {
    for (const k of ["pf.side.work", "pf.side.hire", "sch.emptyBody"]) {
      const es = (esAccount as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      expect(es).not.toBe((enAccount as Record<string, string>)[k]);
    }
  });
});
