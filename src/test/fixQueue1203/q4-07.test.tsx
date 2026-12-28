/**
 * Fix queue 1203, Q4-07 + Q4-115 (Jobs: Paying to post, SettingsTab parts 1 and 2). One test per finding, named by
 * its id. Findings: First-time user audit 1203/visual-findings.json.
 *
 * @mutate src/components/profile/SettingsTab.tsx | <Row testId="getting-paid" label="Getting paid" | <Row testId="getting-paid-x" label="Payment methods"
 * @mutate src/pages/profile/types.ts |   warnings: "Account standing", |   warnings: "Warnings and strikes",
 * @mutate src/pages/profile/BlockedPeopleTab.tsx | to="/profile?tab=support&topic=report_someone" | to="/profile?tab=support"
 * @mutate src/components/profile/sessionSeenWords.ts |   if (opts.count !== undefined && opts.count > 1) parts.push | if ((opts.count ?? 31) > 1) parts.push
 * @mutate src/pages/profile/WorkRecord.tsx |                       money={data.totalEarnings > 0} |                       money
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";

const user = vi.hoisted(() => ({ current: { id: "u1", email: "lexi@example.com", identities: [{ provider: "email" }] } as unknown }));
vi.mock("@/pages/post-job/useSavedJobAddress", () => ({ useSavedJobAddress: () => ({ savedAddress: null, otherSavedAddresses: [] }) }));
vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: user.current, profile: null, isAdmin: false, refresh: vi.fn() }) }));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useDarkMode", () => ({ useDarkMode: () => ({ theme: "system" }) }));
vi.mock("@/components/sections/useSectionPrefs", async () => {
  const { SECTIONS } = await import("@/components/sections/sectionsConfig");
  return { useSectionPrefs: () => ({ visible: SECTIONS, prefs: { order: SECTIONS.map((s) => s.key), hidden: [] }, setHidden: vi.fn() }) };
});
// Blocked people: the member has blocked no one.
vi.mock("@/integrations/supabase/client", () => {
  const chain = { select: () => chain, eq: () => chain, order: () => Promise.resolve({ data: [], error: null }) };
  return { supabase: { from: () => chain, rpc: () => Promise.resolve({ data: [], error: null }) } };
});
vi.mock("@/pages/user/useUnblock", () => ({ useUnblock: () => ({ unblocking: false, handleUnblock: vi.fn() }) }));

import { SettingsTab } from "@/components/profile/SettingsTab";
import BlockedPeopleTab from "@/pages/profile/BlockedPeopleTab";
import { MembershipsUnavailable } from "@/components/profile/subscriptionTab/MembershipFootnotes";
import { sessionSeenWords } from "@/components/profile/sessionSeenWords";
import { SUPPORT_LABEL_CLASS } from "@/pages/info/support/SupportFormParts";
import { esFrontDoor } from "@/lib/i18n/esFrontDoor";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enSettings } from "@/lib/i18n/enSettings";
import { es } from "@/lib/i18n/es";
import type { Profile } from "@/components/profile/profileLanding/types";

afterEach(cleanup);

const read = (path: string) => blankComments(readFileSync(resolve(process.cwd(), path), "utf8"));

const wrap = (node: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{node}</MemoryRouter>
  </QueryClientProvider>
);

const renderSettings = (extra: Partial<Profile> = {}) => {
  const onSelectTab = vi.fn();
  const onRequestDelete = vi.fn();
  const view = render(wrap(
    <SettingsTab profile={{ user_id: "u1", share_job_photos: true, show_in_search: false, ...extra } as Partial<Profile> as Profile} onSelectTab={onSelectTab} onRequestLogout={vi.fn()} onRequestDelete={onRequestDelete} onBack={() => {}} />,
  ));
  return { ...view, onSelectTab, onRequestDelete };
};

describe("Fix queue 1203 Q4-07: You › Settings", () => {
  it("V-318: Settings has a Getting paid row that opens Money (payout setup and history)", () => {
    const { container, onSelectTab } = renderSettings();
    const row = container.querySelector('[data-settings-row="getting-paid"]') as HTMLElement;
    expect(row).toBeTruthy();
    expect(row.textContent).toContain("Getting paid");
    expect(row.textContent).toContain("Where your earnings go. Bank account and payout history.");
    // In Your account, near the top (right under Edit profile).
    const group = row.closest("section") as HTMLElement;
    expect(group.getAttribute("aria-label")).toBe("Your account");
    fireEvent.click(row);
    expect(onSelectTab).toHaveBeenCalledWith("earnings");
  });

  it("V-319: the row reads Account standing, not Warnings and strikes", () => {
    const { container } = renderSettings();
    const row = container.querySelector('[data-settings-row="warnings"]') as HTMLElement;
    expect(row.textContent).toContain("Account standing");
    expect(row.textContent).not.toMatch(/strike/i);
    expect(container.textContent).not.toContain("Warnings and strikes");
  });

  it("V-319: the standing subtitle is true for a clean member and for a member with a warning", () => {
    // Settings never loads warnings or strikes (that query runs only on the standing page), so the line must not
    // promise "no warnings" or "if you ever get one" to anyone. The warned member has a warning AND a Declutter strike
    // already in the cache (the same keys WarningsTab reads); the row still says only what is true for both.
    const subOf = (container: HTMLElement) => (container.querySelector('[data-settings-row="warnings"]') as HTMLElement);
    const clean = renderSettings();
    expect(subOf(clean.container).textContent).toContain("See any warnings on your account");
    cleanup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["profile", "u1", "violations"], [
      { id: "v1", violation_type: "late_cancel", description: null, action_taken: "warning", created_at: "2026-11-01T00:00:00Z", job_id: null },
    ]);
    client.setQueryData(["declutter", "strikes", "u1", "ends"], ["2027-01-01T00:00:00Z"]);
    const warned = render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <SettingsTab profile={{ user_id: "u1", share_job_photos: true, show_in_search: false } as Partial<Profile> as Profile} onSelectTab={vi.fn()} onRequestLogout={vi.fn()} onBack={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const warnedRow = subOf(warned.container);
    expect(warnedRow.textContent).toContain("See any warnings on your account");
    expect(warnedRow.textContent).not.toMatch(/no warnings|good standing|if you ever/i);
    expect(warnedRow.querySelector("svg.lucide-check")).toBeNull();
    expect(enSettings["settings.standingSub"]).toBe("See any warnings on your account");
    expect((es as Record<string, string>)["settings.standingSub"]).toBe("Vea las advertencias que tenga en su cuenta");
  });

  it("V-320: Delete account is the last row on the page, below Log out, outside every card", () => {
    const { container, onRequestDelete } = renderSettings();
    const rows = [...container.querySelectorAll("[data-settings-row]")].map((r) => (r as HTMLElement).dataset.settingsRow);
    expect(rows.length).toBeGreaterThan(10);
    expect(rows[rows.length - 1]).toBe("delete-account");
    expect(rows[rows.length - 2]).toBe("logout");
    const del = container.querySelector('[data-settings-row="delete-account"]') as HTMLElement;
    expect(del.closest("section")).toBeNull();
    expect(del.closest(".liquid-glass")).toBeNull();
    fireEvent.click(del);
    expect(onRequestDelete).toHaveBeenCalledTimes(1);
  });

  it("V-321 (subtitle): the job-photo switch says where photos are shown and that the customer is asked (PRO-01)", () => {
    const { container } = renderSettings();
    const row = container.querySelector('[data-settings-row="share-job-photos"]') as HTMLElement;
    expect(row.textContent).toContain("can show on a Helpr's page, but only after the person who posted that job says yes");
    expect(row.textContent).not.toMatch(/We always hide|ads/);
    expect(row.textContent).not.toContain("what Helprs do");
  });

  // V-021 width cap undone 2026-12-04: owner rule 10-21 'it should all be wide' (onePageColumn guard) wins.

  it("V-318/V-319/V-321: the new Settings words are in English and Spanish", () => {
    const esAll = es as Record<string, string>;
    for (const k of ["settings.gettingPaid", "settings.gettingPaidSub", "settings.warnings", "settings.standingSub", "settings.sharePhotosWhere"] as const) {
      expect(enSettings[k]).toBeTruthy();
      expect(esAll[k]).toBeTruthy();
      expect(esAll[k]).not.toBe(enSettings[k]);
    }
    expect(enSettings["settings.gettingPaid"]).toBe("Getting paid");
    expect(enSettings["settings.warnings"]).toBe("Account standing");
  });
});

describe("Fix queue 1203 Q4-07: other You pages", () => {
  it("V-302: on a phone the activity tile stacks label over a gray status with no dot; one line from sm up", () => {
    const src = read("src/components/profile/profileLanding/YourActivity.tsx");
    expect(src).toContain('className={`flex flex-col sm:block text-ds-15 font-bold');
    expect(src).toContain('<span aria-hidden="true" className="hidden sm:inline"> ·</span>');
    expect(src).toMatch(/data-activity-status="" className=\{`text-ds-13 sm:text-ds-15 font-normal text-muted-foreground/);
  });

  it("V-331: the Analytics page sends the member to Money while it is off (no 'off for now' dead end)", () => {
    const src = read("src/pages/profile/HelperAnalytics.tsx");
    expect(src).toMatch(/if \(!membershipsOn\) \{\s*return <Navigate to="\/profile\?tab=earnings" replace \/>;/);
    expect(src).not.toContain("is off for now");
  });

  it("V-341: no one blocked says what a block does, where the menu is, and links to a safety report", async () => {
    render(wrap(<BlockedPeopleTab onBack={() => {}} />));
    const card = await waitFor(() => {
      const c = document.querySelector("[data-blocked-empty]") as HTMLElement;
      expect(c).toBeTruthy();
      return c;
    });
    expect(within(card).getByRole("heading", { name: "No one blocked" })).toBeTruthy();
    expect(card.textContent).toContain("tap the three dots (⋮), then Block user");
    expect(card.textContent).toContain("can't message you");
    expect(card.textContent).toContain("we won't tell them");
    const link = within(card).getByRole("link", { name: "Report a safety problem" });
    expect(link.getAttribute("href")).toBe("/profile?tab=support&topic=report_someone");
  });

  it("V-404: plain words for where you're logged in, and no sign-in counts on a device row", () => {
    expect(enAccount["sec.whereLoggedIn"]).toBe("Where you're logged in");
    expect(enAccount["sec.whereLoggedInBody"]).toContain("Don't recognize a device?");
    const sec = read("src/components/profile/SecurityTab.tsx");
    expect(sec).toContain('{t(sessionsLive ? "sec.whereLoggedIn" : "sec.recentLogins")}'); // SET-04
    expect(sec).not.toContain("count: group.count");
    const NOW = Date.UTC(2026, 11, 3, 12);
    expect(sessionSeenWords({ isThisDevice: false, lastSeenAt: NOW - 3 * 86_400_000, now: NOW })).toBe("Last seen 3d ago");
  });

  // @mutate src/components/profile/PasswordResetCard.tsx | t("sec.changePassword")} | t("sec.reset")}
  it("V-402: Account and security row actions are one outline pill: Change email, Change password, Turn on, Connect", () => {
    const sec = read("src/components/profile/SecurityTab.tsx");
    const email = /<Button[^>]*?data-security-email-change=""[\s\S]*?<\/Button>/.exec(sec)?.[0] ?? "";
    expect(email).toContain('variant="outline"');
    expect(email).toContain('{t("sec.changeEmail")}');
    const pw = read("src/components/profile/PasswordResetCard.tsx");
    expect(pw).toContain('variant="outline"');
    expect(pw).toContain('t("sec.changePassword")}');
    const twoStep = read("src/components/profile/TwoFactorCard.tsx");
    expect(/variant="outline"[\s\S]{0,220}\{t\("sec\.turnOn"\)\}/.test(twoStep)).toBe(true);
    const sim = read("src/components/profile/SignInMethodsCard.tsx");
    const connect = /<Button[^>]*?data-sign-in-connect=\{p\}[\s\S]*?<\/Button>/.exec(sim)?.[0] ?? "";
    expect(connect).toContain('variant="outline"');
    expect(connect).toContain('t("sim.connect")}');
    expect(connect).not.toContain('variant="link"');
    expect(enAccount["sec.changeEmail"]).toBe("Change email");
    expect(enAccount["sec.changePassword"]).toBe("Change password");
    expect(enAccount["sim.connect"]).toBe("Connect");
    for (const k of ["sec.changeEmail", "sec.changePassword", "sim.connect"] as const) {
      expect((esAccount as Record<string, string>)[k], k).toBeTruthy();
      expect((esAccount as Record<string, string>)[k]).not.toBe(enAccount[k]);
    }
  });

  it("V-411: Host automation says it is free, that it takes a calendar link (never the Airbnb password), at body size above the button", () => {
    const src = read("src/pages/profile/StrSettings.tsx");
    const list = src.indexOf("data-str-promises");
    const button = src.indexOf("Add a calendar", list);
    expect(list).toBeGreaterThan(0);
    expect(button).toBeGreaterThan(list);
    expect(enAccount["acct.str.free"]).toBe("Free to use. You only pay when you hire a cleaner.");
    expect(enAccount["acct.str.link"]).toContain("We never ask for your Airbnb password.");
    for (const k of ["acct.str.free", "acct.str.link", "acct.str.notPosted", "acct.str.emptyBody"] as const) {
      expect(src).toContain(`wordInLang("${k}", "${enAccount[k]}")`);
    }
    expect(enAccount["acct.str.emptyBody"]).not.toContain("—");
    // EmptyState wraps `body` in a <p>: the list is spans with list roles, never a <ul>/<li> inside the <p>.
    const block = src.slice(src.indexOf("data-str-promises") - 200, src.indexOf("data-str-promises") + 900);
    expect(block).toContain('<span role="list"');
    expect(block.match(/<span role="listitem" className="list-item">/g)?.length).toBe(3);
    expect(block).not.toMatch(/<ul|<li/);
  });

  it("V-412: the Membership page is a card that says no membership is needed and nothing here charges", () => {
    render(wrap(<MembershipsUnavailable onBack={() => {}} />));
    const card = document.querySelector("[data-memberships-card]") as HTMLElement;
    expect(card.className).toContain("liquid-glass");
    expect(within(card).getByRole("heading", { name: "No membership needed" })).toBeTruthy();
    expect(card.textContent).toContain("Nothing on this page will charge you.");
    expect(within(card).getByRole("button", { name: "Back to my account" })).toBeTruthy();
    expect(document.body.textContent).not.toContain("aren't available right now");
  });

  it("V-415: the form says the reply comes in Messages and by email, and shows the email address", () => {
    // FTU-0926 (12-21): the You tab draws the shared SupportForm.
    const src = read("src/components/support/SupportForm.tsx");
    expect(src).toContain("We reply in Messages (Louisiana Helpr Team) and by email. ${SUPPORT_REPLY_PROMISE}");
    expect(src.indexOf('data-support-email=""')).toBeGreaterThan(src.indexOf('type="submit"'));
    // Spanish names the Inbox tab "Buzón" (inbox.title), never a "Bandeja".
    expect((es as Record<string, string>)["inbox.title"]).toBe("Buzón");
    expect((esFrontDoor as Record<string, string>)["fd.sup.replyInApp"]).toBeTruthy();
    expect((esFrontDoor as Record<string, string>)["fd.sup.replyInApp"]).not.toMatch(/Bandeja/);
  });

  it("V-416: the form's field labels are 15px semibold dark text, helper lines 14px gray, the dropdown value 16px regular", () => {
    expect(SUPPORT_LABEL_CLASS).toBe("text-ds-15 font-semibold text-foreground");
    const parts = read("src/pages/info/support/SupportFormParts.tsx");
    const all = [read("src/components/support/SupportForm.tsx"), parts, read("src/components/support/SupportScreenshot.tsx")].join("\n");
    const labels = all.match(/<Label\b[^>]*>/g) ?? [];
    expect(labels.length).toBeGreaterThanOrEqual(6);
    for (const l of labels) expect(l).toContain("className={SUPPORT_LABEL_CLASS}");
    expect(parts).toContain('className="mt-1.5 text-ds-16 [&>span_.font-semibold]:font-normal"');
    expect(parts).toContain('className="mt-1.5 font-sans text-ds-14 font-medium leading-snug text-muted-foreground"');
  });

  it("V-426: total earnings is dark text at $0, brand olive only above $0, never the rust money colour", () => {
    const src = read("src/pages/profile/WorkRecord.tsx");
    expect(src).toContain("money={data.totalEarnings > 0}");
    const block = src.slice(src.indexOf("function StatBlock"));
    expect(block).not.toContain("--accent-ink");
    expect(block).toContain('color: money ? "hsl(var(--primary))" : "hsl(var(--ink-deep))"');
  });

  // V-434 width cap undone 2026-12-04: owner rule 10-21 'it should all be wide' (onePageColumn guard) wins.
  it("V-434: the Wrapped card starts at the title's edge, and an empty year shows a grayed preview", () => {
    const src = read("src/pages/profile/HelprWrapped.tsx");
    expect(src).toContain('<div className="pb-2 flex flex-col items-start">');
    expect(src).not.toContain("max-w-[420px]");
    expect(src).toContain('data-wrapped-preview=""');
  });

  it("V-341/V-404/V-411/V-412/V-415/V-434: every new account word has its Spanish", () => {
    const keys = Object.keys(enAccount).filter((k) => /^(acct\.(help\.(reportTitle|upload)|blockedEmptyTitle|blockedReport|str\.|mb\.(noneNeeded|backToAccount)|wrapped\.)|sec\.whereLoggedIn)/.test(k));
    expect(keys.length).toBeGreaterThan(14);
    const esA = esAccount as Record<string, string>;
    for (const k of keys) expect(esA[k], k).toBeTruthy();
    // Plain copy: no em dash in any new line.
    for (const k of keys) expect((enAccount as Record<string, string>)[k], k).not.toContain("—");
  });
});
