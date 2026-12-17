/**
 * Fix queue 12-03, Q5-116 (WarningsTab, YourPageLink, SaveBar, the profile edit form, public profiles, the top bar's
 * Help and Inbox). One test per finding, each named with its id. FTU-0228's page render is in q5-116-tabs.test.tsx.
 *
 * @mutate src/components/profile/profileEditForm/SaveBar.tsx |         onClick={onDiscard} |         onClick={() => {}}
 * @mutate src/components/profile/profileEditForm/SaveBar.tsx |         variant="primary" |         variant="ghost"
 * @mutate src/components/profile/profileEditForm/TrustMarksCard.tsx | usePayoutSetupBlock() === "needs_hire" ? wordInLang("acct.trust.bankAfterFirst", "After first hire or sale") : wordInLang("pef.trustLater", "Later") | wordInLang("pef.trustLater", "Later")
 * @mutate src/components/profile/profileEditForm/RecentWorkSection.tsx |               onClick={() => setConfirmAt(i)} |               onClick={() => removePortfolioAt(i)}
 * @mutate src/components/profile/WarningsTab.tsx | <div key={v.id} className="rounded-ds-md liquid-glass p-card space-y-2"> | <div key={v.id} className="rounded-ds-md liquid-glass p-card space-y-2 transition-all hover:-translate-y-0.5 hover:shadow-md">
 * @mutate src/components/profile/SettingsTab.tsx |               {item.key === "report_bug" && <ShakeToReportCard />} |
 * @mutate src/pages/u/PublicProfilePage.tsx |           {guestShell && ( |           {!user && (
 * @mutate src/components/declutter/MovingSaleBanner.tsx | memberProfilePath(sellerId, { from: PROFILE_FROM_DECLUTTER }) | memberProfilePath(sellerId)
 * @mutate src/components/help/HelpEntry.tsx |         {showLabel && <span data-top-bar-word="help" | {false && <span data-top-bar-word="help"
 * @mutate src/components/DesktopTopNav.tsx | <InboxButton showLabel /> | <InboxButton />
 * @mutate src/components/sections/AppTopBar.tsx |       {isWebDesktop && <span data-top-bar-word="settings" |       {false && <span data-top-bar-word="settings"
 * @mutate src/components/sections/AppTopBar.tsx |       {isWebDesktop && <span data-top-bar-word="settings" |       {true && <span data-top-bar-word="settings"
 * @mutate src/components/profile/profileEditForm/SaveBar.tsx |         {wordInLang("pef.saveBar.discard", "Discard")} |         Discard
 * @mutate src/components/profile/savedHelpersTab/useSavedHelpers.ts |   if ((h.job_categories ?? []).includes(category)) return true; |   if (false) return true;
 * @mutate src/components/profile/savedHelpersTab/useSavedHelpers.ts |       if (categoryFilter && !matchesSkillFilter(h, categoryFilter)) return false; |       if (categoryFilter && !(h.skills \|\| "").toLowerCase().includes(categoryFilter)) return false;
 * @mutate src/lib/i18n/enAccount.ts |   "acct.warningsTitle": "Account standing", |   "acct.warningsTitle": "Warnings and strikes on your account",
 * @mutate src/lib/i18n/enYourPage.ts |   "yp.hiddenOther": "Neighbors can't open it right now. Ask us and we'll sort it out.", |   "yp.hiddenOther": "Neighbors can't open it while your account is under review. A test account never has a public page.",
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { MemoryRouter } from "react-router-dom";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";

const state = vi.hoisted(() => ({ block: "needs_hire" as "paused" | "needs_hire" | null, webDesktop: false }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => state.webDesktop }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({
  usePayoutSetupPaused: () => state.block !== null,
  usePayoutSetupBlock: () => state.block,
}));
vi.mock("@/lib/identityCheckSwitch", () => ({ useIdentityCheckOnStore: () => false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: null, isLoading: false }) }));

const { SaveBar } = await import("@/components/profile/profileEditForm/SaveBar");
const { TrustMarksCard } = await import("@/components/profile/profileEditForm/TrustMarksCard");
const { RecentWorkSection } = await import("@/components/profile/profileEditForm/RecentWorkSection");
const { activeTab, preferredProfileTab } = await import("@/components/profile/publicProfile/PublicProfileTabs");
const { HelpEntry } = await import("@/components/help/HelpEntry");
const { SectionSettingsButton } = await import("@/components/sections/AppTopBar");
const { enYourPage } = await import("@/lib/i18n/enYourPage");
const { esYourPage } = await import("@/lib/i18n/esYourPage");
const { enAccount } = await import("@/lib/i18n/enAccount");
const { esAccount } = await import("@/lib/i18n/esAccount");
const { enPublic } = await import("@/lib/i18n/enPublic");
const { esPublic } = await import("@/lib/i18n/esPublic");

const src = (rel: string) => blankComments(readFileSync(join(process.cwd(), rel), "utf8"));

afterEach(() => {
  cleanup();
  __resetLangForTests();
  state.webDesktop = false;
});

describe("Q5-116: You, profiles, settings (WarningsTab, YourPageLink, SaveBar)", () => {
  it("FTU-0611 / FTU-1424: Shake to report is a translated row in Settings > More, not in Account and security", () => {
    const security = src("src/components/profile/SecurityTab.tsx");
    const settings = src("src/components/profile/SettingsTab.tsx");
    const card = src("src/components/profile/ShakeToReportCard.tsx");
    expect(security.length).toBeGreaterThan(5000);
    expect(security).not.toContain("<ShakeToReportCard");
    expect(settings).toContain('{item.key === "report_bug" && <ShakeToReportCard />}');
    // Its words come from enAccount / esAccount; no English is written in the component.
    expect(card).not.toMatch(/Shake your phone|stays off|>\s*Shake to report/);
    expect(card).not.toContain("w-9 h-9");
    for (const key of ["acct.shake.title", "acct.shake.body", "acct.shake.denied"] as const) {
      expect(card).toContain(`t("${key}")`);
      expect(enAccount[key].length).toBeGreaterThan(5);
      expect(esAccount[key].length).toBeGreaterThan(5);
    }
    // FTU-1424 then FTU-0612: the lock names the phone's own unlock ({method}); with none read, neutral words.
    expect(enAccount["sec.faceTitleNamed"]).toBe("Require {method} to open");
    expect(esAccount["sec.faceTitleNamed"]).toContain("{method}");
    expect(enAccount["sec.faceTitle"]).not.toMatch(/Face ID|Touch ID/);
  });

  it("FTU-0622: Warnings history cards do not lift on hover (they are not links)", () => {
    const tab = src("src/components/profile/WarningsTab.tsx");
    expect(tab.length).toBeGreaterThan(3000);
    expect(tab).not.toMatch(/hover:-translate-y-0\.5/);
  });

  it("FTU-1429: the public profile card says who sees the page and what is on it", () => {
    expect(src("src/components/profile/YourPageLink.tsx")).toContain('t("yp.whoSees")');
    expect(enYourPage["yp.whoSees"]).toBe("Anyone with the link sees your listings, open jobs, Helpr work and Wanted posts. Never your address.");
    expect(esYourPage["yp.whoSees"]).toMatch(/Nunca su dirección/);
  });

  it("FTU-0618: removing a Recent work photo asks first; Keep it removes nothing", () => {
    const remove = vi.fn();
    render(
      <RecentWorkSection portfolioUrls={["https://x.test/a.jpg"]} portfolioUploading={false} portfolioInputRef={{ current: null }} handlePortfolioPick={() => {}} removePortfolioAt={remove} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove this photo" }));
    expect(remove).not.toHaveBeenCalled();
    expect(screen.getByText("Remove this photo?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove this photo" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(remove).toHaveBeenCalledWith(0);
    expect(esAccount["profile.recentWork.removeTitle"]).toBe("¿Quitar esta foto?");
  });

  it("FTU-0621 / FTU-1410: Save is the shared primary button; Discard undoes in place instead of leaving", () => {
    const onDiscard = vi.fn();
    const onSave = vi.fn();
    render(<SaveBar dirty saving={false} justSaved={false} onDiscard={onDiscard} onSave={onSave} />);
    const save = screen.getByRole("button", { name: "Save changes" });
    expect(save.className).toContain("btn-grad-primary");
    expect(save.getAttribute("style") ?? "").not.toMatch(/background|box-shadow/);
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
    // The form wires Discard to the in-place revert, not to the leave-and-ask path.
    const form = src("src/components/profile/ProfileEditForm.tsx");
    expect(form).toContain("onDiscard={revert}");
    expect(form).not.toMatch(/<SaveBar[\s\S]{0,300}onBack=/);
  });

  it("FTU-1410: Discard is a translated word; a Spanish reader sees Descartar", async () => {
    expect(enAccount["pef.saveBar.discard"]).toBe("Discard");
    expect(esAccount["pef.saveBar.discard"]).toBe("Descartar");
    setLang("es");
    await act(async () => { await ensureLangLoaded(); });
    const onDiscard = vi.fn();
    render(<SaveBar dirty saving={false} justSaved={false} onDiscard={onDiscard} onSave={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it("FTU-0619: an unfinished payout bank says when setup comes, not a bare Later", () => {
    const profile = { user_id: "u", idv_status: null, stripe_payouts_enabled: false } as never;
    state.block = "needs_hire";
    const { unmount } = render(<MemoryRouter><TrustMarksCard profile={profile} phone="" /></MemoryRouter>);
    expect(screen.getByText("After first hire or sale")).toBeInTheDocument();
    expect(screen.queryByText("Later")).toBeNull();
    unmount();
    // Setup switched off for everyone keeps "Later" (owner 10-25).
    state.block = "paused";
    render(<MemoryRouter><TrustMarksCard profile={profile} phone="" /></MemoryRouter>);
    expect(screen.getByText("Later")).toBeInTheDocument();
    state.block = "needs_hire";
    expect(enAccount["acct.trust.bankAfterFirst"]).toBe("After first hire or sale");
    expect(esAccount["acct.trust.bankAfterFirst"]).toBe("Después del primer trabajo o venta");
  });

  it("FTU-0233: a guest on a public profile gets a Report this profile link, only once auth says guest", () => {
    const page = src("src/pages/u/PublicProfilePage.tsx");
    expect(page).toContain("const guestShell = isReady && !user;");
    expect(page).toMatch(/\{guestShell && \([\s\S]{0,400}data-testid="pp-guest-report"/);
    expect(page).not.toMatch(/\{!user && \([\s\S]{0,400}data-testid="pp-guest-report"/);
    expect(page).toContain("/support?topic=report_someone&subject=");
    expect(enPublic["pub.reportProfile"]).toBe("Report this profile");
    expect(esPublic["pub.reportProfile"]).toBe("Reportar este perfil");
  });

  it("FTU-0221: skills are named as what lists a Helpr in Find a Helpr", () => {
    expect(src("src/components/profile/publicProfile/PublicProfileOwnerSteps.tsx")).toContain('wordInLang("pub.ownerStep.skills", "Add your skills so neighbors can find you in Find a Helpr")');
    expect(enPublic["pub.ownerStep.skills"]).toBe("Add your skills so neighbors can find you in Find a Helpr");
    expect(esPublic["pub.ownerStep.skills"]).toBe("Agregue sus habilidades para que los vecinos lo encuentren en Buscar un Helpr");
    const find = src("src/pages/helprs/FindHelprs.tsx");
    expect(find).toMatch(/\{meNoSkills && \([\s\S]{0,300}data-helprs-join=""/);
    expect(find).toContain('to="/profile?tab=profile&focus=skills"');
    expect(esPublic["pub.helprs.joinLead"]).toBe("¿Quiere aparecer aquí?");
  });

  it("FTU-0228: Work first for a member with finished jobs; For sale from Declutter or with a moving sale; every Declutter link says from=declutter", () => {
    const tabs = [{ key: "sale" as const, label: "For sale" }, { key: "work" as const, label: "Work" }];
    const worked = { helpr: { jobs_done: 3, reviews: [] } } as never;
    const fresh = { helpr: { jobs_done: 0, reviews: [] } } as never;
    expect(activeTab(tabs, null, preferredProfileTab(worked, null))).toBe("work");
    expect(activeTab(tabs, null, preferredProfileTab(worked, "declutter"))).toBe("sale");
    expect(activeTab(tabs, null, preferredProfileTab(worked, null, true))).toBe("sale");
    // Not known yet: no preference, so the first tab shows until the moving-sale answer lands (one move to Work then).
    expect(preferredProfileTab(worked, null, null)).toBeNull();
    expect(activeTab(tabs, null, preferredProfileTab(fresh, null))).toBe("sale");
    // A tap still wins.
    expect(activeTab(tabs, "sale", preferredProfileTab(worked, null))).toBe("sale");
    // The moving-sale share URL, the bunch share URL and "See the whole sale", and the item page's public-page link.
    expect(src("src/components/declutter/MovingSaleBanner.tsx")).toContain("memberProfilePath(sellerId, { from: PROFILE_FROM_DECLUTTER })");
    const bunch = src("src/components/declutter/DeclutterBunchResults.tsx");
    expect(bunch.match(/memberProfilePath\(userId, \{ from: PROFILE_FROM_DECLUTTER \}\)/g)?.length).toBe(2);
    expect(bunch).not.toContain("memberProfilePath(userId)");
    expect(src("src/components/declutter/DeclutterItemView.tsx")).toContain("memberProfilePath(it.seller_id, { from: PROFILE_FROM_DECLUTTER })");
  });

  it("V-034: the desktop bar writes Help and Inbox next to their icons; Help is a question mark with a tooltip", () => {
    const { container } = render(<MemoryRouter><HelpEntry showLabel /></MemoryRouter>);
    const help = screen.getByTestId("help-entry");
    expect(help.querySelector('[data-top-bar-word="help"]')?.textContent).toBe("Help");
    expect(help.getAttribute("title")).toBe("Help");
    expect(help.className).toContain("!w-auto");
    expect(container.querySelector(".lucide-life-buoy")).toBeNull();
    cleanup();
    // Phone bars (no showLabel): the icon alone, still with its tooltip and spoken name.
    render(<MemoryRouter><HelpEntry /></MemoryRouter>);
    expect(screen.getByTestId("help-entry").querySelector("[data-top-bar-word]")).toBeNull();
    expect(screen.getByRole("button", { name: "Help" }).getAttribute("title")).toBe("Help");
    const nav = src("src/components/DesktopTopNav.tsx");
    expect(nav).toContain("<HelpEntry showLabel />");
    expect(nav).toContain("<InboxButton showLabel />");
    const inbox = src("src/components/inbox/InboxButton.tsx");
    expect(inbox).toContain('{showLabel && <span data-top-bar-word="inbox" className="text-ds-14 font-semibold">{name}</span>}');
    expect(inbox).toContain("title={name}");
  });

  it("V-034: the section gear says its name next to the icon at desktop web width, and stays a bare gear on phone", () => {
    const settings = { label: "Jobs settings", path: "/jobs/settings" };
    state.webDesktop = true;
    render(<MemoryRouter><SectionSettingsButton settings={settings} /></MemoryRouter>);
    const gear = screen.getByTestId("section-settings");
    expect(gear.querySelector('[data-top-bar-word="settings"]')?.textContent).toBe("Jobs settings");
    expect(gear.getAttribute("title")).toBe("Jobs settings");
    expect(gear.className).toContain("!w-auto");
    cleanup();
    state.webDesktop = false;
    render(<MemoryRouter><SectionSettingsButton settings={settings} /></MemoryRouter>);
    const phoneGear = screen.getByRole("button", { name: "Jobs settings" });
    expect(phoneGear.querySelector("[data-top-bar-word]")).toBeNull();
    expect(phoneGear.getAttribute("title")).toBe("Jobs settings");
    expect(phoneGear.className).not.toContain("!w-auto");
  });
});

// Fix queue 12-03, Q5-116 (Mon Dec 7 resume): the findings the earlier build left open.
const { matchesSkillFilter } = await import("@/components/profile/savedHelpersTab/useSavedHelpers");

describe("Q5-116 resume: Saved Helprs filter, Account standing title, hidden-profile notice, photo prompt", () => {
  const SRC = join(__dirname, "../..");
  const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

  it("FTU-0633: Filter by skill keeps a Helpr you finished that kind of job with, even when their skills text never names it", () => {
    const mower = { skills: "mowing, edging", job_categories: ["yard_work"] };
    expect(matchesSkillFilter(mower, "yard_work")).toBe(true);
    expect(matchesSkillFilter(mower, "cleaning")).toBe(false);
    // The skills text still counts, and a database before the migration (no job_categories) falls back to it.
    expect(matchesSkillFilter({ skills: "Cleaning, laundry", job_categories: [] }, "cleaning")).toBe(true);
    expect(matchesSkillFilter({ skills: "Cleaning", job_categories: undefined }, "cleaning")).toBe(true);
    expect(matchesSkillFilter({ skills: null, job_categories: null }, "cleaning")).toBe(false);
    // The hook filters through it, not through the skills text alone.
    const hook = blankComments(read("components/profile/savedHelpersTab/useSavedHelpers.ts"));
    expect(hook).toMatch(/if \(categoryFilter && !matchesSkillFilter\(h, categoryFilter\)\) return false;/);
    // The newest get_my_saved_helpers returns the categories (the PGlite proof runs it: savedHelprsJobCategories.pglite.mjs).
    const defs = effectiveDefs(join(SRC, "../supabase/migrations"));
    const stmt = blankSqlComments(defs.get("get_my_saved_helpers")?.stmt ?? "");
    expect(stmt).toMatch(/job_categories text\[\]/);
    expect(stmt).toMatch(/array_agg\(DISTINCT j\.category::text/);
    expect(read("integrations/supabase/types.ts")).toMatch(/get_my_saved_helpers: \{[\s\S]{0,400}?job_categories: string\[\]/);
  });

  it("V-420: the Account standing title is short enough to keep the full page-title size on a phone, like Membership and Help", () => {
    const LONG_TITLE_CHARS = Number(/const LONG_TITLE_CHARS = (\d+);/.exec(read("components/PageHeader.tsx"))?.[1]);
    expect(LONG_TITLE_CHARS).toBeGreaterThan(0);
    for (const title of [enAccount["acct.warningsTitle"], esAccount["acct.warningsTitle"]]) {
      expect(title.length).toBeLessThanOrEqual(LONG_TITLE_CHARS);
    }
    expect(enAccount["acct.warningsTitle"]).toBe("Account standing");
    // The tab draws it through the shared header, with no size class of its own.
    const tab = blankComments(read("components/profile/WarningsTab.tsx"));
    expect(tab).toMatch(/<ProfileTabHeader\s+title=\{t\("acct\.warningsTitle"\)\}/);
  });

  it("FTU-0099 FTU-0615: the hidden-profile notice never tells a real member about test accounts or a review", async () => {
    const { enYourPage } = await import("@/lib/i18n/enYourPage");
    const { esYourPage } = await import("@/lib/i18n/esYourPage");
    for (const copy of [enYourPage["yp.hiddenOther"], esYourPage["yp.hiddenOther"]]) {
      expect(copy).not.toMatch(/test|review|prueba|revisi/i);
    }
    expect(enYourPage["yp.hiddenOther"]).toBe("Neighbors can't open it right now. Ask us and we'll sort it out.");
  });

  it("FTU-1699: the profile photo prompt speaks to every neighbor, not only people being hired", () => {
    expect(enAccount["profile.photo.addCaption"]).toBe("Add a photo so neighbors know who they're dealing with.");
    expect(esAccount["profile.photo.addCaption"]).toMatch(/vecinos/);
    expect(read("components/profile/profileEditForm/PhotoNameSection.tsx")).not.toMatch(/who they're hiring/);
  });
});
