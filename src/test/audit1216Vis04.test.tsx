/**
 * Visual audit 12-16, lane vis-04 (You pages): Settings, Color and text, Tips and approvals, Home history, Reviews,
 * Schedule and Account and security.
 *
 * @mutate src/components/ui/switch.tsx |         "data-[state=unchecked]:border-[hsl(var(--ink-deep)/0.5)]",\n |
 * @mutate src/components/profile/AccessibilityTab.tsx | {seniorMode ? wordInLang("sec.on", "On") : wordInLang("sec.off", "Off")} | {""}
 * @mutate src/components/profile/ScheduleTab.tsx |                 {hasAnyUpcoming && ( |                 {true && (
 * @mutate src/components/profile/SecurityTab.tsx | {t("sec.logOutAllDevices")} | {t("acct.everywhere")}
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({}) } }));
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn(), hapticSuccess: vi.fn(), hapticMedium: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: null, user: null, isAdmin: false }) }));
vi.mock("@/hooks/useDarkMode", () => ({ useDarkMode: () => ({ theme: "light", setTheme: vi.fn() }) }));

import { Switch } from "@/components/ui/switch";
import { AccessibilityTab } from "@/components/profile/AccessibilityTab";
import { ScheduleTab } from "@/components/profile/ScheduleTab";
import { BIGGER_TEXT_SUB } from "@/components/profile/biggerTextWords";
import { enSettings } from "@/lib/i18n/enSettings";
import { enAccount } from "@/lib/i18n/enAccount";
import { es } from "@/lib/i18n/es";
import { TAB_TITLES } from "@/pages/profile/types";
import { JOBS_SETTINGS_GROUPS } from "@/components/profile/profileLanding/jobsSettingsGroups";

const read = (p: string) => blankComments(readFileSync(resolve(process.cwd(), p), "utf8"));

describe("V-326: an off switch has a visible edge", () => {
  it("the off track carries a mid-gray border (the pale fill alone was barely visible on white)", () => {
    render(<Switch checked={false} onCheckedChange={() => {}} aria-label="Show in search" />);
    expect(screen.getByRole("switch").className).toContain("data-[state=unchecked]:border-[hsl(var(--ink-deep)/0.5)]");
  });
});

describe("V-327 V-328: Settings subtitles read plainly", () => {
  it("blocked people, saved searches, profile link and report a bug say what they do", () => {
    const tab = read("src/components/profile/SettingsTab.tsx");
    expect(tab).toContain(`sub="See or unblock people you've blocked"`);
    expect(tab).toContain('sub="Get a heads-up when something new matches a search you saved"');
    // Train merge: vis-03 (V-325) already reworded these two the same way; its words are kept.
    expect(enSettings["settings.profileLinkSub"]).toBe("See and share the page others see about you");
    expect(enAccount["acct.linkNone"]).toBe("See and share the page others see about you");
    expect(enSettings["settings.reportBugSub"]).toBe("Something not working? Tell us and we'll look into it");
    for (const k of ["settings.blockedSub", "settings.savedSearchesSub", "settings.profileLinkSub", "settings.reportBugSub", "settings.logInWith"] as const) {
      expect(es[k], k).not.toBe(enSettings[k]);
    }
    expect(Object.values(enSettings).join(" ")).not.toMatch(/People you blocked, and unblock|Get told when|One link to what you post/);
  });

  it("V-328: the account row's sign-in line is a sentence, never a bare 'Password'", async () => {
    const { accountLines } = await import("@/components/profile/SettingsTab");
    expect(accountLines("a@b.co", [{ provider: "email" }])).toEqual(["a@b.co", "Log in with password"]);
  });
});

describe("V-330: Bigger text says what it does and shows its state in words", () => {
  it("plain description, and On / Off beside the switch", () => {
    expect(BIGGER_TEXT_SUB).toBe("Makes words and buttons bigger and easier to press");
    expect(enSettings["settings.biggerTextSub"]).toBe(BIGGER_TEXT_SUB);
    expect(enAccount["acct.biggerSub"]).toBe(BIGGER_TEXT_SUB);
    const { rerender } = render(<MemoryRouter><AccessibilityTab onBack={() => {}} seniorMode={false} onToggleSeniorMode={() => {}} /></MemoryRouter>);
    expect(document.querySelector("[data-bigger-state]")?.textContent).toBe("Off");
    rerender(<MemoryRouter><AccessibilityTab onBack={() => {}} seniorMode onToggleSeniorMode={() => {}} /></MemoryRouter>);
    expect(document.querySelector("[data-bigger-state]")?.textContent).toBe("On");
  });
});

describe("V-335 V-336: Tips and approvals", () => {
  it("V-335: the 100%-of-every-tip line sits inside the Tip automatically card", () => {
    const src = read("src/pages/profile/AutoTip.tsx");
    const card = src.slice(src.indexOf('id="auto-tip-heading"'), src.indexOf("</section>", src.indexOf('id="auto-tip-heading"')));
    expect(card).toContain("data-auto-tip-card");
  });

  it("V-336: the page and its menu row are named Tips and approvals, in both languages", () => {
    expect(TAB_TITLES.auto_tip).toBe("Tips and approvals");
    expect(JOBS_SETTINGS_GROUPS.flatMap((g) => g.items).find((i) => i.key === "auto-tip")?.label).toBe("Tips and approvals");
    expect(read("src/pages/profile/AutoTip.tsx")).toContain('<ProfileTabHeader title={wordInLang("aut.title", "Tips and approvals")}');
    expect(es["jset.auto-tip.label"]).toBe("Propinas y aprobaciones");
    expect(es["aut.title"]).toBe(es["jset.auto-tip.label"]);
  });
});

describe("V-354 V-355 V-356 V-357: My home's job history", () => {
  const src = read("src/pages/profile/HomeHistory.tsx");
  it("the empty state has no dash-led line, an example row, why it helps, and what posting costs", () => {
    expect(src).not.toContain("— who came out");
    expect(src).toContain("Every finished job is saved here: who did it, what it cost, and the date.");
    expect(src).toContain("data-home-history-sample");
    expect(src).toContain("Handy for warranties, insurance, or selling your house.");
    expect(src).toContain('wordInLang("pub.town.free"');
  });
  it("V-356: the name says it is about your home's jobs", () => {
    expect(TAB_TITLES.home_history).toBe("My home's job history");
    expect(src).toContain(`<ProfileTabHeader title={wordInLang("jt.home.myHomesJobHistory", "My home's job history")}`);
    expect(JOBS_SETTINGS_GROUPS.flatMap((g) => g.items).find((i) => i.key === "home-history")?.label).toBe("My home's job history");
  });
});

describe("V-392: How reviews work is a readable link", () => {
  it("15px, underlined, with a 44px tap box", () => {
    const src = read("src/components/profile/ReviewsTab.tsx");
    const block = /<Button[^>]*?data-how-reviews-link=""[^>]*>/.exec(src)?.[0] ?? "";
    const btn = /className="([^"]+)"/.exec(block)?.[1] ?? "";
    expect(block).toContain('size="sm"'); // h-11: the 44px tap box
    expect(btn).toContain("text-ds-15");
    expect(btn).toContain("underline");
    expect(btn).not.toContain("text-ds-11");
  });
});

describe("V-399 V-400 V-401: Schedule", () => {
  function renderSchedule() {
    return render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <ScheduleTab postedJobs={[]} assignedJobs={[]} loading={false} userId="" onBack={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it("V-399: no filter pill on an empty list; its label names jobs", () => {
    renderSchedule();
    expect(screen.queryByRole("button", { name: /^Filter:/ })).toBeNull();
    expect(read("src/components/profile/ScheduleTab.tsx")).toContain('{ value: "all", label: "All jobs" }');
  });

  it("V-400: the legend is 13px, Today is a small numbered cell, the job dot is 8px", () => {
    renderSchedule();
    const legend = document.querySelector("[data-schedule-legend]") as HTMLElement;
    expect(legend.className).toContain("text-ds-13");
    expect(legend.className).not.toContain("text-ds-11 ");
    expect(document.querySelector("[data-legend-today]")?.textContent).toMatch(/^\d{1,2}$/);
    expect(document.querySelector("[data-legend-job-dot]")?.className).toContain("w-2 h-2");
  });

  it("V-401: Post a job comes first and both buttons are full width on a phone", () => {
    renderSchedule();
    const row = document.querySelector("[data-schedule-empty-actions]") as HTMLElement;
    const buttons = [...row.querySelectorAll("button")];
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(["Post a job", "Browse jobs"]);
    expect(buttons).toHaveLength(2);
    for (const b of buttons) expect(b.className).toContain("w-full");
  });
});

describe("V-405 V-406 V-407 V-408: Account and security", () => {
  const src = read("src/components/profile/SecurityTab.tsx");
  it("V-405: the email address is body size", () => {
    expect(src).toMatch(/data-security-email-address="" className="text-ds-15/);
  });
  it("V-406: the log-out-all button says it includes this device", () => {
    expect(enAccount["sec.logOutAllDevices"]).toBe("Log out of all devices (including this one)");
    expect(src).toContain('{t("sec.logOutAllDevices")}');
    expect(es["sec.logOutAllDevices"]).toBeTruthy();
  });
  it("V-407: password and sign-in wording", () => {
    expect(enAccount["sec.pwBody"]).toBe("We'll email you a secure link to set a new one.");
    expect(enAccount["sim.title"]).toBe("Ways to log in");
    expect(enAccount["sim.sameAccount"]).toBe("Any of these opens the same account.");
  });
  it("V-408: a Delete account row opens the same dialog as Settings", () => {
    expect(src).toContain("onClick={onRequestDelete}");
    expect(read("src/pages/profile/ProfileTabPanels.tsx")).toContain("<SecurityTab email={user?.email} onBack={onBackFromTab} onRequestDelete={onRequestDelete} />");
  });
});
