/**
 * Fix queue 12-03, Q5-116 (WarningsTab, YourPageLink, SaveBar and the profile edit form, public profiles) and Q5-113
 * (You > Settings part 1, the You menu, Color and text, Availability, Home history). One test per finding, each named
 * with its id; the copy-only findings share one test that names all of them.
 *
 * @mutate src/components/profile/profileEditForm/SaveBar.tsx |         onClick={onDiscard} |         onClick={() => {}}
 * @mutate src/components/profile/profileEditForm/SaveBar.tsx |         variant="primary" |         variant="ghost"
 * @mutate src/components/profile/profileEditForm/TrustMarksCard.tsx | usePayoutSetupBlock() === "needs_hire" ? "After first hire or sale" : "Later" | "Later"
 * @mutate src/components/profile/profileEditForm/RecentWorkSection.tsx |               onClick={() => setConfirmAt(i)} |               onClick={() => removePortfolioAt(i)}
 * @mutate src/components/profile/publicProfile/PublicProfileTabs.tsx |   if (preferred && tabs.some((t) => t.key === preferred)) return preferred; |
 * @mutate src/components/profile/WarningsTab.tsx | p-card space-y-2"> | p-card space-y-2 transition-all hover:-translate-y-0.5 hover:shadow-md">
 * @mutate src/components/profile/SettingsTab.tsx |               {item.key === "report_bug" && <ShakeToReportCard />} |
 * @mutate src/components/LanguageToggle.tsx |             variant={lang === l ? "primary" : "outline"} |             variant="link"
 * @mutate src/components/ui/switch.tsx |         "data-[state=unchecked]:border-[hsl(var(--ink-deep)/0.5)]", |
 * @mutate src/components/HelperAvailability.tsx |           .filter((preset) => !preset.hideWhenNoop \|\| changesWeek(preset.apply)) |           .filter(() => true)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "../helpers/blankNonCode";

const state = vi.hoisted(() => ({ block: "needs_hire" as "paused" | "needs_hire" | null }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({
  usePayoutSetupPaused: () => state.block !== null,
  usePayoutSetupBlock: () => state.block,
}));
vi.mock("@/lib/identityCheckSwitch", () => ({ useIdentityCheckOnStore: () => false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const { SaveBar } = await import("@/components/profile/profileEditForm/SaveBar");
const { TrustMarksCard } = await import("@/components/profile/profileEditForm/TrustMarksCard");
const { avatarCaption } = await import("@/components/profile/profileEditForm/PhotoNameSection");
const { RecentWorkSection } = await import("@/components/profile/profileEditForm/RecentWorkSection");
const { activeTab, preferredProfileTab } = await import("@/components/profile/publicProfile/PublicProfileTabs");
const { YouMenuList, youStaticCaptions } = await import("@/components/profile/profileLanding/YouMenu");
const { LanguageToggle } = await import("@/components/LanguageToggle");
const { BIGGER_TEXT_SUB } = await import("@/components/profile/biggerTextWords");
const { enYourPage } = await import("@/lib/i18n/enYourPage");
const { esYourPage } = await import("@/lib/i18n/esYourPage");
const { enAccount } = await import("@/lib/i18n/enAccount");
const { esAccount } = await import("@/lib/i18n/esAccount");
const { enSettings } = await import("@/lib/i18n/enSettings");
const { es } = await import("@/lib/i18n/es");
const { enPublic } = await import("@/lib/i18n/enPublic");
const { esPublic } = await import("@/lib/i18n/esPublic");

const src = (rel: string) => blankComments(readFileSync(join(process.cwd(), rel), "utf8"));

afterEach(cleanup);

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
    // FTU-1424: the lock names both Face ID and Touch ID, like the body line under it.
    expect(enAccount["sec.faceTitle"]).toBe("Require Face ID or Touch ID to open");
    expect(esAccount["sec.faceTitle"]).toContain("Touch ID");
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

  it("FTU-1699: the photo prompt speaks to every member, not only people being hired", () => {
    expect(avatarCaption("no-photo")).toBe("Add a photo so neighbors know who they're dealing with.");
    expect(avatarCaption("blank-bitmap", false)).toBe("Add a photo so neighbors know who they're dealing with.");
    expect(src("src/components/profile/profileEditForm/PhotoNameSection.tsx")).not.toContain("who they're hiring");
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
  });

  it("FTU-0233: a guest on a public profile gets a Report this profile link", () => {
    const page = src("src/pages/u/PublicProfilePage.tsx");
    expect(page).toMatch(/\{!user && \([\s\S]{0,400}data-testid="pp-guest-report"/);
    expect(page).toContain("/support?topic=report_someone&subject=");
    expect(enPublic["pub.reportProfile"]).toBe("Report this profile");
    expect(esPublic["pub.reportProfile"]).toBe("Reportar este perfil");
  });

  it("FTU-0221: skills are named as what lists a Helpr in Find a Helpr", () => {
    expect(src("src/components/profile/publicProfile/PublicProfileOwnerSteps.tsx")).toContain('"Add your skills so neighbors can find you in Find a Helpr"');
    const find = src("src/pages/helprs/FindHelprs.tsx");
    expect(find).toMatch(/\{meNoSkills && \([\s\S]{0,300}data-helprs-join=""/);
    expect(find).toContain('to="/profile?tab=profile&focus=skills"');
    expect(esPublic["pub.helprs.joinLead"]).toBe("¿Quiere aparecer aquí?");
  });

  it("FTU-0228: a member with finished jobs or reviews opens on Work; ?from=declutter opens on For sale", () => {
    const tabs = [{ key: "sale" as const, label: "For sale" }, { key: "work" as const, label: "Work" }];
    const worked = { helpr: { jobs_done: 3, reviews: [] } } as never;
    const fresh = { helpr: { jobs_done: 0, reviews: [] } } as never;
    expect(activeTab(tabs, null, preferredProfileTab(worked, null))).toBe("work");
    expect(activeTab(tabs, null, preferredProfileTab(worked, "declutter"))).toBe("sale");
    expect(activeTab(tabs, null, preferredProfileTab(fresh, null))).toBe("sale");
    // A tap still wins.
    expect(activeTab(tabs, "sale", preferredProfileTab(worked, null))).toBe("sale");
  });
});

describe("Q5-113: You > Settings and the screens it opens", () => {
  it("V-305 / V-306: every You row has a plain caption right under its label and a chevron", () => {
    render(<YouMenuList captions={{ ...youStaticCaptions(), earnings: enYourPage["yp.you.cap.earningsIdle"] }} moneyIsAmount={false} onSelect={() => {}} />);
    expect(document.querySelectorAll("[data-you-chevron]").length).toBe(4);
    expect(screen.getByText("Account, password, language")).toBeInTheDocument();
    expect(screen.getByText("Message us. We usually answer in a few hours.")).toBeInTheDocument();
    const money = document.querySelector('[data-you-caption="earnings"]') as HTMLElement;
    expect(money.textContent).toBe("Earnings and payouts");
    expect(money.className).toContain("text-muted-foreground");
    for (const cap of Array.from(document.querySelectorAll("[data-you-caption]"))) {
      expect(cap.className).not.toContain("text-right");
      // Stacked under its label: the label and the caption share one column.
      expect(cap.parentElement?.className).toContain("flex-col");
    }
    expect(esYourPage["yp.you.cap.settingsLine"]).toBe("Cuenta, contraseña, idioma");
  });

  it("V-307: a member with no photo sees a camera badge on the avatar", () => {
    const card = src("src/components/profile/profileLanding/YouCard.tsx");
    expect(card).toMatch(/\{!verified && !!profile && !profile\.avatar_url && \([\s\S]{0,200}data-testid="you-card-add-photo-badge"/);
    expect(card).toContain("<Camera");
  });

  it("V-325 / V-327 / V-330: settings subtitles in plain words, in both languages", () => {
    const settings = src("src/components/profile/SettingsTab.tsx");
    expect(settings).toContain("sub=\"See or unblock people you've blocked\"");
    expect(settings).toContain('sub="Get a heads-up when something new matches a search you saved"');
    expect(settings).toContain('item.key === "report_bug" ? "Something not working?"');
    expect(enSettings["settings.referralsSub"]).toBe("Invite a friend. You each get $5 once you both finish a job or sale.");
    expect(enSettings["settings.reportBugAsk"]).toBe("Something not working?");
    expect(enSettings["settings.reportBugSub"]).toBe("Tell us and we'll fix it");
    expect(BIGGER_TEXT_SUB).toBe("Makes text and buttons bigger and easier to press.");
    expect(enAccount["acct.biggerSub"]).toBe(BIGGER_TEXT_SUB);
    expect(enSettings["settings.biggerTextSub"]).toBe(BIGGER_TEXT_SUB);
    const esMap = es as Record<string, string>;
    for (const k of ["settings.referralsSub", "settings.reportBugAsk", "settings.reportBugSub", "settings.blockedSub", "settings.savedSearchesSub"]) {
      expect(esMap[k], k).toBeTruthy();
    }
    // V-330: the switch says On or Off in words too.
    expect(src("src/components/profile/AccessibilityTab.tsx")).toContain('{seniorMode ? t("acct.switchOn") : t("acct.switchOff")}');
    expect(esAccount["acct.switchOn"]).toBe("Activado");
    const derived = src("src/components/profile/profileLanding/useProfileLandingDerived.tsx");
    expect(derived).not.toContain("Invite friends and earn credits");
  });

  it("V-326: an OFF switch has a visible edge", () => {
    expect(src("src/components/ui/switch.tsx")).toContain('"data-[state=unchecked]:border-[hsl(var(--ink-deep)/0.5)]"');
  });

  it("V-329: the language choice in Settings is two pills, the chosen one filled", () => {
    expect(src("src/components/profile/SettingsTab.tsx")).toContain('<LanguageToggle variant="pills" />');
    render(<LanguageToggle variant="pills" />);
    const english = screen.getByRole("button", { name: /English/ });
    const spanish = screen.getByRole("button", { name: /Español/ });
    expect(english.getAttribute("aria-pressed")).toBe("true");
    expect(english.className).toContain("btn-grad-primary");
    expect(spanish.className).not.toContain("btn-grad-primary");
    expect(screen.getByTestId("language-toggle").textContent).not.toContain("·");
  });

  it("V-340: Copy Mon to all is not drawn while it would change nothing", () => {
    expect(src("src/components/HelperAvailability.tsx")).toContain(".filter((preset) => !preset.hideWhenNoop || changesWeek(preset.apply))");
  });

  it("V-354 / V-355: Home history's empty state reads plainly, at a readable size, with a sample row", () => {
    const page = src("src/pages/profile/HomeHistory.tsx");
    expect(page).toContain("Every finished job is saved here: who did it, what it cost, and the date. It's your home's service record.");
    expect(page).toContain("Lawn mowing · Mar 3 · $60 · done by Jordan B.");
    expect(page).toContain("Handy for warranties, insurance, or selling your house.");
    expect(page).not.toContain("lands here for good —");
    expect(page).toMatch(/data-home-history-empty=""[\s\S]{0,120}text-ds-15/);
  });
});
