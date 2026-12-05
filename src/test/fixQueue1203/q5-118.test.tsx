/**
 * Fix queue 1203, Q5-118 + Q5-115 (You, profiles, settings: PublicProfilePage, UserProfile, BookMeShareButton and
 * SettingsTab part 3). One test per finding, named by its id. Findings: First-time user audit 1203/visual-findings.json
 * (V-) and full-audit-findings-from-journal.json (FTU-).
 *
 * @mutate src/components/profile/SettingsTab.tsx |     if (!tabLink) return item.href ? navigate(item.href) : onSelectTab(item.key); |     return item.href ? navigate(item.href) : onSelectTab(item.key);
 * @mutate src/components/profile/SettingsTab.tsx |       <Group title="Alerts"> |       <Group title="Updates">
 * @mutate src/pages/u/PublicProfilePage.tsx | <p className="line-clamp-2 break-words text-ds-14 | <p className="truncate text-ds-14
 * @mutate src/pages/user/RecognitionRow.tsx |         "A paid background screening was completed and cleared.", |         "A paid background screening was completed and cleared. Earned by ordering a background check from Profile.",
 * @mutate src/components/declutter/useWantedAnswerLink.ts |     if (post && !post.replied) open(post); |     if (post && !post.replied) void post;
 * @mutate src/pages/u/PublicProfilePage.tsx | <Link to={signedIn ? wantedAnswerHref(w) : guestAware(quickListHref(w), signedIn)} | <Link to={guestAware(quickListHref(w), signedIn)}
 * @mutate src/components/profile/publicProfile/ProfileGoneActions.tsx |         <Link to="/helprs"> |         <Link to="/jobs">
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";
import { toast } from "sonner";

vi.mock("@/pages/post-job/useSavedJobAddress", () => ({ useSavedJobAddress: () => ({ savedAddress: null, otherSavedAddresses: [] }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1", email: "lexi@example.com", identities: [] }, profile: null, isAdmin: false, refresh: vi.fn() }) }));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useDarkMode", () => ({ useDarkMode: () => ({ theme: "system" }) }));
vi.mock("@/components/sections/useSectionPrefs", async () => {
  const { SECTIONS } = await import("@/components/sections/sectionsConfig");
  return { useSectionPrefs: () => ({ visible: SECTIONS, prefs: { order: SECTIONS.map((s) => s.key), hidden: [] }, setHidden: vi.fn() }) };
});
vi.mock("@/integrations/supabase/client", () => {
  const chain = { select: () => chain, eq: () => chain, order: () => Promise.resolve({ data: [], error: null }) };
  return { supabase: { from: () => chain, rpc: () => Promise.resolve({ data: [], error: null }) } };
});

import { SettingsTab, profileTabLink } from "@/components/profile/SettingsTab";
import { ProfileGoneActions } from "@/components/profile/publicProfile/ProfileGoneActions";
import { enSettings } from "@/lib/i18n/enSettings";
import { es } from "@/lib/i18n/es";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { enYourPage } from "@/lib/i18n/enYourPage";
import { esYourPage } from "@/lib/i18n/esYourPage";
import type { Profile } from "@/components/profile/profileLanding/types";
import { useWantedAnswerLink } from "@/components/declutter/useWantedAnswerLink";
import { quickListHref, wantedAnswerHref } from "@/lib/declutter/wantedLinks";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import type { WantedNear } from "@/lib/declutter/wanted";

afterEach(cleanup);

const read = (path: string) => blankComments(readFileSync(resolve(process.cwd(), path), "utf8"));

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.search}</p>;
}

const renderSettings = () => {
  const onSelectTab = vi.fn();
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/profile?tab=settings"]}>
        <SettingsTab profile={{ user_id: "u1", share_job_photos: true, show_in_search: false } as Partial<Profile> as Profile} onSelectTab={onSelectTab} onRequestLogout={vi.fn()} onBack={() => {}} />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, onSelectTab };
};

const groupOf = (container: HTMLElement, row: string) =>
  (container.querySelector(`[data-settings-row="${row}"]`)?.closest("section") as HTMLElement | null)?.getAttribute("aria-label");

describe("Fix queue 1203 Q5-115: You › Settings part 3", () => {
  it("FTU-0592: Gift card and Report a bug open as tabs from Settings (so Back returns to Settings)", () => {
    expect(profileTabLink("/profile?tab=gift_card")).toEqual({ tab: "gift_card", extra: [] });
    expect(profileTabLink("/profile?tab=support&topic=report")).toEqual({ tab: "support", extra: [["topic", "report"]] });
    expect(profileTabLink("/u/lexi")).toBeNull();
    expect(profileTabLink(undefined)).toBeNull();

    const { container, onSelectTab, getByTestId } = renderSettings();
    const gift = container.querySelector('[data-settings-row="gift-card"]') as HTMLElement;
    expect(gift).toBeTruthy();
    fireEvent.click(gift);
    expect(onSelectTab).toHaveBeenLastCalledWith("gift_card", []);
    const bug = container.querySelector('[data-settings-row="report_bug"]') as HTMLElement;
    expect(bug).toBeTruthy();
    fireEvent.click(bug);
    // Review pass: the extra params go to the tab nav, which opens the tab and ?topic=report in ONE navigation
    // (SettingsTab setting the URL itself raced the tab change). Integration: q5-115-reportBugFromSettings.test.tsx.
    expect(onSelectTab).toHaveBeenLastCalledWith("support", [["topic", "report"]]);
    expect(getByTestId("where").textContent).toBe("?tab=settings");
  });

  it("FTU-0613: 'Look and language' heading; Saved address and Payment methods sit in Your account, not Privacy", () => {
    const { container } = renderSettings();
    expect(groupOf(container, "language")).toBe("Look and language");
    expect(groupOf(container, "saved-address")).toBe("Your account");
    expect(groupOf(container, "payment-methods")).toBe("Your account");
    expect(groupOf(container, "download-data")).toBe("Privacy");
  });

  it("FTU-1419: Download my data says it is a JSON file that opens on a computer", () => {
    const { container } = renderSettings();
    const row = container.querySelector('[data-settings-row="download-data"]') as HTMLElement;
    expect(row.textContent).toContain("A file (JSON) with everything Helpr holds about you. Opens on a computer.");
  });

  it("FTU-1421: Your sections explains its switches; Updates is now Alerts", () => {
    const { container } = renderSettings();
    const sections = container.querySelector('section[aria-label="Your sections"]') as HTMLElement;
    expect(sections.querySelector("[data-settings-group-note]")?.textContent)
      .toBe("Turn off what you don't use. It disappears from your menu, and you can turn it back on any time.");
    expect(groupOf(container, "notifications")).toBe("Alerts");
    expect(container.querySelector('section[aria-label="Updates"]')).toBeNull();
  });

  it("FTU-0613 FTU-1419 FTU-1421: every new Settings string has its Spanish", () => {
    for (const k of ["settings.lookAndLanguage", "settings.alerts", "settings.yourSectionsNote", "settings.downloadSubFile"] as const) {
      expect(enSettings[k]).toBeTruthy();
      expect((es as Record<string, string>)[k]).toBeTruthy();
    }
  });

  it("V-430: the Issued to / ID / Member since values share one style (14px semi-bold dark) and top line", () => {
    const src = read("src/pages/profile/WorkRecord.tsx");
    const row = src.slice(src.indexOf('grid grid-cols-3 items-start'), src.indexOf("Work summary"));
    expect(row.length).toBeGreaterThan(200);
    const values = row.match(/<p data-work-record-value=""[^>]*>/g) ?? [];
    expect(values).toHaveLength(3);
    for (const v of values) {
      expect(v).toContain("text-ds-14 font-semibold");
      expect(v).toContain('hsl(var(--ink-deep))');
    }
    expect(row).not.toContain("olivewood");
  });

  it("V-435 V-436: Wrapped uses a bar chart (not the gift guides' gift box) and a readable 14px helper line", () => {
    const wrapped = read("src/pages/profile/HelprWrapped.tsx");
    expect(wrapped).not.toMatch(/<Gift\b/);
    expect(wrapped).toContain("<BarChart3 ");
    const help = wrapped.match(/<p data-wrapped-empty-help=""[^>]*>/)?.[0] ?? "";
    expect(help).toContain("text-ds-14");
    expect(help).toContain("text-muted-foreground");
    expect(help).not.toContain("text-ds-11");
    const groups = read("src/components/profile/profileLanding/jobsSettingsGroups.tsx");
    expect(groups).toMatch(/key: "wrapped"[^\n]*<BarChart3 /);
  });
});

describe("Fix queue 1203 Q5-118: public profile pages", () => {
  const pp = read("src/pages/u/PublicProfilePage.tsx");

  it("V-183: desktop item titles get two lines before they are cut", () => {
    const title = pp.match(/<p className="[^"]*" title=\{l\.title\}>/)?.[0] ?? "";
    expect(title).toContain("line-clamp-2");
    expect(title).not.toMatch(/\btruncate\b/);
  });

  it("V-184: desktop skill chips are 14px in full ink, after a 'Can help with:' label", () => {
    const row = pp.slice(pp.indexOf('data-pp-skills-row=""'), pp.indexOf('data-testid="pp-actions"'));
    expect(row).toContain('wordInLang("pub.pp.canHelpWith", "Can help with:")');
    expect(row).toContain("text-ds-14 text-foreground");
    expect(row).not.toContain("text-xs");
    expect(esPublic["pub.pp.canHelpWith"]).toBeTruthy();
  });

  it("V-185: the Apply note sits under the Open jobs heading at 14px and says what Apply means", () => {
    const jobs = pp.slice(pp.indexOf('<Section id="pp-jobs"'), pp.indexOf("</Section>", pp.indexOf('<Section id="pp-jobs"')));
    expect(jobs.indexOf("data-pp-jobs-help")).toBeGreaterThan(-1);
    expect(jobs.indexOf("data-pp-jobs-help")).toBeLessThan(jobs.indexOf("<ul"));
    expect(jobs).toContain('className="mb-3 text-ds-14 text-muted-foreground" data-pp-jobs-help=""');
    expect(enPublic["pub.pp.applyHelp"]).toBe("Get paid to do these jobs. Applying needs a free account. You’ll come right back to this job after signing up.");
    expect(esPublic["pub.pp.applyHelp"]).toBeTruthy();
    expect(pp).not.toContain("Free to sign up. We bring you right back.<");
  });

  it("FTU-0220: your own empty page says 'You haven't posted anything yet' with ways to fill it", () => {
    const own = pp.slice(pp.indexOf('data-pp-own-nothing=""'), pp.indexOf("hasn&apos;t posted anything yet"));
    expect(own).toContain("pub.pp.ownNothing");
    expect(own).toContain('to="/post-job"');
    expect(own).toContain('to="/declutter/sell"');
    expect(own).toContain('to="/profile?tab=profile"');
    expect(pp).toMatch(/\{nothing && \(ctaReady && isMe \?/);
    for (const k of ["pub.pp.ownNothing", "pub.pp.postJob", "pub.pp.listItem", "pub.pp.or", "pub.pp.addSkills"] as const) expect(esPublic[k]).toBeTruthy();
  });

  it("FTU-0227: /u and /user both say 'Member since' with the shared memberSinceLabel", () => {
    expect(pp).toContain('import { memberSinceLabel } from "@/lib/declutter/memberSince";');
    expect(pp).not.toContain("Member since {since}");
    const card = read("src/pages/user/ProfileHeaderCard.tsx");
    expect(card).toContain('from "@/lib/declutter/memberSince"');
    expect(card).not.toContain("Since {memberSinceLabel}");
  });

  it("FTU-0232: a missing profile offers Find a Helpr, Browse Declutter and Go home on /u and /user", () => {
    const { container } = render(<MemoryRouter><ProfileGoneActions signedIn={false} /></MemoryRouter>);
    const links = [...container.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(links).toEqual([["Find a Helpr", "/helprs"], ["Browse Declutter", "/declutter"], ["Go home", "/"]]);
    expect(pp).toContain("action={<ProfileGoneActions signedIn={!!user} />}");
    const up = read("src/pages/user/UserProfile.tsx");
    expect(up).toContain("action={<ProfileGoneActions signedIn={!!currentUserId} />}");
    expect(up).not.toContain(">Browse jobs<");
  });

  it("FTU-0235: one label for the one link, 'Share my profile'", () => {
    const btn = read("src/pages/user/BookMeShareButton.tsx");
    expect(btn).toContain(">Share my profile<");
    expect(btn).toContain('aria-label="Share your profile link"');
    expect(btn).not.toContain("Share my page");
    expect(pp).toContain('"Share my profile"');
    expect(enYourPage["yp.shareMyProfile"]).toBe("Share my profile");
    expect(esYourPage["yp.shareMyProfile"]).toBeTruthy();
    expect(read("src/components/profile/YourPageLink.tsx")).toContain('aria-label={t("yp.shareMyProfile")}');
  });

  it("FTU-0225 FTU-1604: no membership return banner or ?pro= handling (memberships are retired)", () => {
    expect(existsSync(resolve(process.cwd(), "src/pages/user/ProReturnBanner.tsx"))).toBe(false);
    expect(existsSync(resolve(process.cwd(), "src/pages/user/useProReturn.ts"))).toBe(false);
    const up = read("src/pages/user/UserProfile.tsx");
    const body = read("src/pages/user/UserProfileLoadingBody.tsx");
    expect(up.length).toBeGreaterThan(1000);
    expect(up + body).not.toMatch(/proReturn|ProReturn|get\("pro"\)/);
  });

  it("FTU-0764: the Background-Checked badge no longer says it is ordered from Profile", () => {
    const rr = read("src/pages/user/RecognitionRow.tsx");
    expect(rr).toContain('"A paid background screening was completed and cleared."');
    expect(rr).not.toContain("Earned by ordering a background check from Profile");
  });
});

describe("Fix queue 1203 Q5-118: a profile's I have this can use a listing you already have", () => {
  const post = (id: string, replied = false): WantedNear => ({ id, what: "Crib", category: "baby", max_price_cents: 5000, poster_name: "Ann B.", miles: 3, expires_at: "2027-01-01T00:00:00Z", replied });
  const quick = quickListHref({ id: "p9", max_price_cents: 5000, what: "Crib" });
  // The hook lives in the Wanted tab's section on /declutter, so it is mounted only there, as in the app.
  function Probe({ data, open }: { data: WantedNear[]; open: (p: WantedNear) => void }) {
    useWantedAnswerLink({ data, isLoading: false, isError: false }, open, "gone");
    return null;
  }
  function At() {
    const l = useLocation();
    return <p data-testid="at">{l.pathname + l.search}</p>;
  }
  const mount = (url: string, data: WantedNear[], state?: unknown) => {
    const open = vi.fn();
    const view = render(<MemoryRouter initialEntries={[{ pathname: url.split("?")[0], search: `?${url.split("?")[1] ?? ""}`, state }]}><Routes><Route path="/declutter" element={<Probe data={data} open={open} />} /><Route path="*" element={null} /></Routes><At /></MemoryRouter>);
    return { open, at: () => view.getByTestId("at").textContent };
  };

  it("FTU-1325: a member's I have this on a profile goes to the Wanted tab, with the quick list kept for later", () => {
    const pp = read("src/pages/u/PublicProfilePage.tsx");
    expect(pp).toContain("<Link to={signedIn ? wantedAnswerHref(w) : guestAware(quickListHref(w), signedIn)} state={signedIn ? { quickList: quickListHref(w) } : undefined}");
    expect(wantedAnswerHref({ id: "p1" })).toBe("/declutter?tab=wanted&answer=p1");
    expect(read("src/components/declutter/DeclutterWantedReplies.tsx")).toContain('useWantedAnswerLink(near, setReplying, tr("dsl.wh.answerGone"));');
    expect(enDeclSell["dsl.wh.answerGone"]).toBe("That post has closed, or it's too far from you to answer.");
    expect(esDeclSell["dsl.wh.answerGone"]).toBeTruthy();
  });

  it("FTU-1325: ?answer with no ?item opens I have this on that post with nothing picked, then clears the link", () => {
    const { open, at } = mount("/declutter?tab=wanted&answer=p1", [post("p2"), post("p1")]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0].id).toBe("p1");
    expect(at()).toBe("/declutter?tab=wanted");
  });

  it("FTU-1325: a post out of reach falls back to the quick list; with none, it says why", () => {
    const a = mount("/declutter?tab=wanted&answer=p9", [post("p1")], { quickList: quick });
    expect(a.open).not.toHaveBeenCalled();
    expect(a.at()).toBe(quick);
    cleanup();
    const b = mount("/declutter?tab=wanted&answer=p9", [post("p1")]);
    expect(b.open).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("gone");
    expect(b.at()).toBe("/declutter?tab=wanted");
  });

  it("FTU-1325: an answered post says so; the seller alert's ?item link is left to its own handler", () => {
    const a = mount("/declutter?tab=wanted&answer=p1", [post("p1", true)]);
    expect(a.open).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("You already answered this post.");
    cleanup();
    const b = mount("/declutter?tab=wanted&answer=p1&item=i1", [post("p1")]);
    expect(b.open).not.toHaveBeenCalled();
    expect(b.at()).toBe("/declutter?tab=wanted&answer=p1&item=i1");
  });
});
