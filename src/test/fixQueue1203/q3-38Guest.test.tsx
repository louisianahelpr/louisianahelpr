/**
 * Fix queue 12-03, packet Q3-38, FTU-1688: Declutter and Jobs say what they are to a guest (who posts it, how pay works).
 *
 * @mutate src/components/sections/SectionNewcomerLine.tsx | if (!userId && !isLoading) { | if (false) {
 * @mutate src/lib/i18n/enCreateSheets.ts | Pay in the app, then pick up from the porch or meet up. | Pay in the app.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const who = vi.hoisted(() => ({ user: null as { id: string } | null, isLoading: false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: who.user, isLoading: who.isLoading }) }));
vi.mock("@/components/sections/sectionUsed", () => ({ fetchSectionUsed: async () => true }));

import SectionNewcomerLine from "@/components/sections/SectionNewcomerLine";
import { enCreateSheets } from "@/lib/i18n/enCreateSheets";
import { esCreateSheets } from "@/lib/i18n/esCreateSheets";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const wrap = (el: React.ReactNode) => <QueryClientProvider client={new QueryClient()}>{el}</QueryClientProvider>;

describe("Q3-38 guest lines", () => {
  afterEach(cleanup);
  it("FTU-1688: a guest sees the Declutter line and the Jobs line", () => {
    who.user = null; who.isLoading = false;
    const a = render(wrap(<SectionNewcomerLine section="declutter" />));
    expect(a.container.querySelector("[data-section-guest-line='declutter']")?.textContent)
      .toBe("Used things for sale by Louisiana neighbors. Pay in the app, then pick up from the porch or meet up.");
    a.unmount();
    const b = render(wrap(<SectionNewcomerLine section="jobs" />));
    expect(b.container.querySelector("[data-section-guest-line='jobs']")?.textContent)
      .toBe("Paid jobs posted by Louisiana neighbors. Sign up free to apply. You get paid through Helpr when the work is approved.");
  });
  it("FTU-1688: nothing while the sign-in is still loading, and no guest line for a member", () => {
    who.user = null; who.isLoading = true;
    expect(render(wrap(<SectionNewcomerLine section="jobs" />)).container.textContent).toBe("");
    cleanup();
    who.user = { id: "u1" }; who.isLoading = false;
    expect(render(wrap(<SectionNewcomerLine section="jobs" />)).container.querySelector("[data-section-guest-line]")).toBeNull();
  });
  it("FTU-1688: both pages draw it, and Spanish has both lines", () => {
    const root = resolve(__dirname, "../../..");
    expect(readFileSync(resolve(root, "src/pages/home/DashboardGuest.tsx"), "utf8")).toContain('<SectionNewcomerSubtitle section="jobs" />');
    const browse = readFileSync(resolve(root, "src/components/declutter/DeclutterBrowseView.tsx"), "utf8");
    expect(browse).toContain('const newcomer = <SectionNewcomerSubtitle section="declutter" />');
    for (const k of ["cz.guest.jobs", "cz.guest.declutter"] as const) {
      expect(esCreateSheets[k]).toBeTruthy();
      expect(enCreateSheets[k]).not.toMatch(/—/);
    }
  });
});
