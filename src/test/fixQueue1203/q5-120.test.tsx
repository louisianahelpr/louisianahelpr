/**
 * Fix queue 12-03, Q5-120 (front door, sign-up, guest, Jobs settings, account-state screens) and Q5-117 (You,
 * profiles, settings). One test per finding, each named with its id; the copy-only findings share one test that
 * names all of them.
 *
 * @mutate src/components/landing/goSignedInOr.ts |   if (signedIn === signedOut \|\| definitelyGuest()) return void navigate(signedOut); |
 * @mutate src/components/profile/profileLanding/YouCard.tsx |   const needsBasics = !facts && !!profile && (!profile.avatar_url \|\| !profile.bio?.trim()); |   const needsBasics = false;
 * @mutate src/hooks/useHelperAnalytics.ts |     enabled: !!userId && on, |     enabled: !!userId,
 * @mutate src/pages/profile/useInstantBookTabRedirect.ts |     navigate("/jobs/settings", { replace: true }); |     navigate("/profile?tab=settings", { replace: true });
 * @mutate src/pages/profile/BlockedPeopleTab.tsx | <ul className="liquid-glass overflow-hidden flex flex-col [&>*+*]:border-t [&>*+*]:border-[hsl(var(--sand))]" data-blocked-list=""> | <ul className="rounded-2xl overflow-hidden" data-blocked-list="">
 * @mutate src/pages/profile/wrapped/fetchWrappedStats.ts |     incomplete: coreErrors.length > 0 \|\| !!ledgerRes.error \|\| |     incomplete: coreErrors.length > 0,
 * @mutate src/lib/i18n/inLang.ts | if (getLang() !== "es") return fill(english, vars); | if (getLang() !== "es") return english;
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankComments } from "../helpers/blankNonCode";

const state = vi.hoisted(() => ({
  token: false,
  rpc: vi.fn(),
  getSession: vi.fn(),
  ibSwitch: { on: false, settled: true },
}));
vi.mock("@/lib/persistedAuthToken", () => ({ hasPersistedAuthToken: () => state.token, definitelyGuest: () => !state.token }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: state.rpc, auth: { getSession: state.getSession } },
}));
vi.mock("@/hooks/useFeature", () => ({
  useFeature: () => false,
  useFeatureStatus: () => state.ibSwitch,
}));

const { goSignedInOr } = await import("@/components/landing/goSignedInOr");
const { SettingsGroup } = await import("@/components/profile/profileLanding/SettingsSection");
const { JOBS_SETTINGS_GROUPS } = await import("@/components/profile/profileLanding/jobsSettingsGroups");
const { enJobsSettings } = await import("@/lib/i18n/enJobsSettings");
const { esJobsSettings } = await import("@/lib/i18n/esJobsSettings");
const { YouCard, EDIT_PROFILE_PATH } = await import("@/components/profile/profileLanding/YouCard");
const { enYourPage } = await import("@/lib/i18n/enYourPage");
const { esYourPage } = await import("@/lib/i18n/esYourPage");
const { enCore } = await import("@/lib/i18n/enCore");
const { es } = await import("@/lib/i18n/es");
const { enGuest } = await import("@/lib/i18n/enGuest");
const { enReport } = await import("@/lib/i18n/enReport");
const { enPublic } = await import("@/lib/i18n/enPublic");
const { enFrontDoor } = await import("@/lib/i18n/enFrontDoor");
const { esFrontDoor } = await import("@/lib/i18n/esFrontDoor");
const { wordInLang } = await import("@/lib/i18n/inLang");
const { PetDetail } = await import("@/pages/profile/petProfiles/PetDetail");
const { enAccount } = await import("@/lib/i18n/enAccount");
const { esAccount } = await import("@/lib/i18n/esAccount");
const { PUBLIC_PAGE_META, NOINDEX_PAGE_META } = await import("@/lib/publicPageMeta.mjs");
const { SUPPORT_REPLY_PROMISE } = await import("@/lib/supportTopics");
const { STREET_ADDRESS_RULE } = await import("@/lib/streetAddressRule");
const { useHelperAnalytics } = await import("@/hooks/useHelperAnalytics");
const { useInstantBookTabRedirect } = await import("@/pages/profile/useInstantBookTabRedirect");

const ROOT = process.cwd();
const code = (rel: string) => blankComments(readFileSync(join(ROOT, rel), "utf8"));
const noop = () => {};
type CardProfile = Parameters<typeof YouCard>[0]["profile"];
const card = (p: Record<string, unknown> | null) => p as unknown as CardProfile;

beforeEach(() => {
  state.token = false;
  state.rpc.mockReset();
  state.getSession.mockReset().mockResolvedValue({ data: { session: null } });
  state.ibSwitch = { on: false, settled: true };
});
afterEach(() => cleanup());

describe("Q5-120: front door, Jobs settings, account-state screens", () => {
  it("FTU-0059: a typed search or a guest's join tap moves at once, with no session wait", () => {
    const nav = vi.fn();
    // Same place either way (the hero search): synchronous, even with a saved token.
    state.token = true;
    void goSignedInOr(nav, "/search?q=couch", "/search?q=couch");
    expect(nav).toHaveBeenCalledWith("/search?q=couch");
    expect(state.getSession).not.toHaveBeenCalled();
    // No saved sign-in (a guest): straight to the signed-out place, no auth chunk.
    nav.mockClear();
    state.token = false;
    void goSignedInOr(nav, "/home", "/signup");
    expect(nav).toHaveBeenCalledWith("/signup");
    expect(state.getSession).not.toHaveBeenCalled();
  });

  it("FTU-0059: a saved token still checks the session before choosing", async () => {
    const nav = vi.fn();
    state.token = true;
    state.getSession.mockResolvedValue({ data: { session: { user: { id: "u1" } } } });
    const done = goSignedInOr(nav, "/home", "/signup");
    expect(nav).not.toHaveBeenCalled();
    await done;
    expect(nav).toHaveBeenCalledWith("/home");
  });

  it("FTU-1433: Jobs settings rows use You › Settings' phone sizes (15 / 13 / 12), desktop unchanged", () => {
    const group = JOBS_SETTINGS_GROUPS[1];
    render(<MemoryRouter><SettingsGroup group={group} onSelect={noop} /></MemoryRouter>);
    const first = group.items[0];
    const title = [...document.querySelectorAll("p")].find((p) => p.textContent?.startsWith(first.label));
    const line = [...document.querySelectorAll("p")].find((p) => p.textContent === first.desc);
    const head = [...document.querySelectorAll("p")].find((p) => p.textContent === group.title);
    expect(title?.className).toMatch(/(^|\s)text-ds-15(\s|$)/);
    expect(title?.className).toMatch(/\blg:text-ds-16\b/);
    expect(line?.className).toMatch(/(^|\s)text-ds-13(\s|$)/);
    expect(line?.className).toMatch(/\blg:text-ds-14\b/);
    expect(head?.className).toMatch(/(^|\s)text-ds-12(\s|$)/);
    expect(head?.className).not.toMatch(/(^|\s)text-ds-10(\s|$)/);
  });

  it("FTU-1434: Schedule sits in its own first group, saying it covers posted and helping jobs, in both languages", () => {
    expect(JOBS_SETTINGS_GROUPS.length).toBe(3);
    const [first, post, work] = JOBS_SETTINGS_GROUPS;
    expect(first.title).toBe("All your jobs");
    expect(first.items.map((i) => i.key)).toEqual(["schedule"]);
    expect(first.items[0].desc).toBe("Jobs you posted and jobs you're helping on");
    expect(post.title).toBe("When you hire help"); // V-145 (Q3-39)
    expect(work.title).toBe("When you do jobs for others");
    expect(work.items.some((i) => i.key === "schedule")).toBe(false);
    expect(enJobsSettings["jset.group.both"]).toBe("All your jobs");
    expect(esJobsSettings["jset.group.both"]).toBe("Todos sus trabajos");
    expect(esJobsSettings["jset.schedule.desc"]).toBe("Trabajos que publicó y trabajos en los que ayuda");
    expect(code("src/pages/jobs/JobsSettings.tsx")).toContain('const GROUP_KEYS: MsgKey[] = ["jset.group.both", "jset.group.post", "jset.group.work"];');
  });

  it("V-150 V-151: My pets, Home history and Work record say what they're for, in both languages", () => {
    const desc = (k: string) => JOBS_SETTINGS_GROUPS.flatMap((g) => g.items).find((i) => i.key === k)?.desc;
    expect(desc("pets")).toBe("Share your pets' needs with the sitters and walkers you hire");
    expect(desc("home-history")).toBe("Every job done at your home, like repairs and cleanings, in one list");
    expect(desc("work-record")).toBe("A record of what you've earned here, to show a landlord or lender");
    for (const k of ["pets", "home-history", "work-record"]) {
      expect((enJobsSettings as Record<string, string>)[`jset.${k}.desc`], k).toBe(desc(k));
    }
    expect(esJobsSettings["jset.work-record.desc"]).toMatch(/arrendador o prestamista/);
    const all = JOBS_SETTINGS_GROUPS.flatMap((g) => g.items.map((i) => i.desc)).join(" ");
    expect(all).not.toMatch(/permanent maintenance record|Shareable verified earnings document|Pet profiles & vet notes/);
  });

  it("FTU-1428: a new member's You card links to Edit profile when there's no photo or no bio", () => {
    const draw = (profile: Record<string, unknown> | null, rating: number | null = null, reviews = 0) =>
      render(
        <MemoryRouter initialEntries={["/profile"]}>
          <YouCard profile={card(profile)} userId="u1" displayName="Marie B." avgRating={rating} reviewCount={reviews} />
          <Probe />
        </MemoryRouter>,
      );
    draw({ avatar_url: null, bio: "", idv_status: null });
    const link = screen.getByTestId("you-card-add-basics");
    expect(link.textContent).toBe("Add a photo and a few words");
    fireEvent.click(link);
    expect(where.path).toBe(EDIT_PROFILE_PATH);
    cleanup();
    draw({ avatar_url: "https://x/a.jpg", bio: "Fixes fences.", idv_status: null });
    expect(screen.queryByTestId("you-card-add-basics")).toBeNull();
    cleanup();
    // A facts line (rating) keeps its slot.
    draw({ avatar_url: null, bio: "", idv_status: null }, 4.5, 2);
    expect(screen.queryByTestId("you-card-add-basics")).toBeNull();
    expect(enYourPage["yp.you.addBasics"]).toBe("Add a photo and a few words");
    expect(esYourPage["yp.you.addBasics"]).toBe("Agregue una foto y unas palabras");
  });

  it("FTU-0165: guest surfaces use the header's words: Join free, Log in, Notify me when work lands", () => {
    expect(enCore["g.signUp"]).toBe("Join free");
    expect(enCore["g.signUp"]).toBe(enCore["g.joinFree"]);
    expect((es as Record<string, string>)["g.signUp"]).toBe((es as Record<string, string>)["g.joinFree"]);
    expect(code("src/components/declutter/DeclutterGuest.tsx")).toContain('const CORE_GUEST = { "g.logIn": "Log in", "g.signUp": "Join free" } as const;');
    expect(enGuest["g.trades"]).toBe("Swap one of your things for this, no money. Sign up and list an item to offer a trade.");
    expect(enReport["rep.signIn"]).toBe("Log in to continue.");
    expect(enPublic["pub.guest.notifyCta"]).toBe("Get job alerts");
  });

  it("FTU-0023 FTU-1674: the restricted-account page reads plainly, the appeal is body size with a reply time, the tab says restricted", () => {
    const src = code("src/pages/auth/AccountBanned.tsx");
    expect(src).toMatch(/<p className="text-ds-13 font-sans"[^>]*data-ban-appeal="">/);
    expect(src).toContain('wordInLang("fd.ban.replyPromise", SUPPORT_REPLY_PROMISE)');
    expect(enFrontDoor["fd.ban.replyPromise"]).toBe(SUPPORT_REPLY_PROMISE);
    expect(esFrontDoor["fd.ban.replyPromise"]).toBe("Por lo general respondemos en unas pocas horas.");
    expect(enFrontDoor["fd.ban.appealLine"]).toBe("If you think we got this wrong, contact our team with your account email and we’ll look again.");
    expect(enFrontDoor["fd.ban.rules"]).toBe("Read the community rules");
    for (const k of ["fd.ban.appealLine", "fd.ban.rules"] as const) {
      expect(src, k).toContain(`"${k}", "${enFrontDoor[k]}"`);
    }
    const meta = (PUBLIC_PAGE_META as Record<string, { title: string; ogTitle?: string }>)["/account-banned"]
      ?? (NOINDEX_PAGE_META as Record<string, { title: string; ogTitle?: string }>)["/account-banned"];
    expect(meta.title).toBe("Account restricted — Helpr");
    expect(meta.ogTitle).toBe("Account restricted — Helpr");
  });

  it("FTU-0025: the forgot-password 'sent' tips are 13px, not 11px", () => {
    const src = code("src/pages/auth/ForgotPassword.tsx");
    expect(src).toMatch(/<p className="text-ds-13 font-sans"[^>]*>\s*\{t\("forgot\.spamHint"\)\}/);
    expect(src).toMatch(/<p className="text-ds-13 font-sans"[^>]*data-forgot-support="">/);
  });

  it("FTU-0123: the full form's footer uses the consent step's quiet delete line, no red trash button", () => {
    const src = code("src/pages/auth/CompleteProfile.tsx");
    expect(src).not.toMatch(/\bTrash2\b/);
    expect(src).not.toContain("text-destructive-ink hover:text-destructive-ink");
    // Once as the consent step's footer, once in the full form's footer.
    expect(src.match(/\{deleteLink\}/g)?.length).toBe(2);
    expect(src).toMatch(/\{t\("profileGate\.notNow"\)\}[\s\S]*\{deleteLink\}[\s\S]*profileGate\.stuck/);
    expect(src).toContain("footer={deleteLink}");
    // The one definition sits before the consent branch, so both steps share it.
    expect(src.indexOf("const deleteLink = (")).toBeLessThan(src.indexOf("if (profile && user && !consentDone)"));
  });
});

describe("Q5-117: You, profiles, settings", () => {
  it("FTU-0692: Analytics, while off, never reads its numbers and redirects before the loading frame", () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
    );
    renderHook(() => useHelperAnalytics("u1", 90, false), { wrapper });
    expect(state.rpc).not.toHaveBeenCalled();
    const src = code("src/pages/profile/HelperAnalytics.tsx");
    expect(src).toContain("useHelperAnalytics(user?.id, range, membershipsOn)");
    expect(src.indexOf("if (!membershipsOn) {")).toBeGreaterThan(-1);
    expect(src.indexOf("if (!membershipsOn) {")).toBeLessThan(src.indexOf("if (userLoading || isLoading) {"));
  });

  it("FTU-0614: the Blocked people list is the Settings card: liquid-glass with sand hairlines", () => {
    const src = code("src/pages/profile/BlockedPeopleTab.tsx");
    expect(src).toContain('<ul className="liquid-glass overflow-hidden flex flex-col [&>*+*]:border-t [&>*+*]:border-[hsl(var(--sand))]" data-blocked-list="">');
    expect(src).not.toContain("border-b border-border last:border-b-0");
  });

  it("FTU-0646: a failed payout-ledger read is reported and marks the year incomplete instead of throwing", () => {
    const src = code("src/pages/profile/wrapped/fetchWrappedStats.ts");
    expect(src).not.toMatch(/unwrap\(await supabase\.from\("payout_transfers"\)/);
    expect(src).toMatch(/const ledgerRes = await supabase\.from\("payout_transfers"\)/);
    expect(src).toMatch(/if \(ledgerRes\.error\) report\(ledgerRes\.error/);
    expect(src).toContain("const ledger = (ledgerRes.error ? [] : ledgerRes.data ?? [])");
    expect(src).toContain("incomplete: coreErrors.length > 0 || !!ledgerRes.error || ");
  });

  it("FTU-0647 (share text and people count): the shared words carry the site; cancelled jobs add no one", () => {
    const src = code("src/pages/profile/HelprWrapped.tsx");
    expect(src).toContain("`I ${summary} on Louisiana Helpr this year! 🎉 louisianahelpr.com`, { summary })");
    expect(src).not.toContain("@LouisianaHelpr");
    const read = code("src/pages/profile/wrapped/fetchWrappedStats.ts");
    expect(read).toContain('const finished = postedRows.filter((j) => j.status === "completed" && inYear(serviceDate(j)));');
    expect(read).toContain("...finished.map((j) => j.helper_id).filter(Boolean) as string[]");
  });

  it("FTU-0642: removing a pet says its care sheet also leaves any job it's attached to", () => {
    expect(code("src/pages/profile/PetProfiles.tsx")).toContain('wordInLang("acct.pets.removeBody", "This can\'t be undone. {name}\'s care sheet is also removed from any job you attached it to.", { name: petToDelete.name })');
    expect(enAccount["acct.pets.removeBody"]).toBe("This can't be undone. {name}'s care sheet is also removed from any job you attached it to.");
    expect(esAccount["acct.pets.removeBody"]).toMatch(/\{name\}/);
  });

  it("FTU-1603: an old ?tab=instant_book link goes to Jobs settings once the switch answers off", () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={["/profile?tab=instant_book"]}>{children}<Probe /></MemoryRouter>
    );
    renderHook(() => useInstantBookTabRedirect("instant_book"), { wrapper });
    expect(where.path).toBe("/jobs/settings");
    cleanup();
    state.ibSwitch = { on: false, settled: false };
    renderHook(() => useInstantBookTabRedirect("instant_book"), { wrapper });
    expect(where.path).toBe("/profile?tab=instant_book");
  });

  it("FTU-0616: the You landing no longer reads earnings", () => {
    const src = code("src/pages/profile/useProfileTabQueries.ts");
    const call = /useProfileEarnings\(\s*userId,\s*([^)]*)\)/.exec(src)?.[1] ?? "";
    expect(call).toContain('tab === "earnings"');
    expect(call).not.toContain('"landing"');
  });

  it("FTU-0643: the phone card shows the microchip number, 'Add pet' casing, no nested scrollers on desktop", () => {
    const petCard = code("src/pages/profile/petProfiles/PetCard.tsx");
    expect(petCard).toMatch(/<Fingerprint className="w-3 h-3" \/> \{wordInLang\("[^"]+", "Microchip ID"\)\}\s*<\/p>\s*<p[^>]*>\{pet\.microchip_id\}<\/p>/);
    expect(code("src/pages/profile/petProfiles/PetForm.tsx")).toContain(': wordInLang("jt.pets.addPet", "Add pet");');
    const page = code("src/pages/profile/PetProfiles.tsx");
    expect(page).not.toContain("max-h-[calc(100dvh-16rem)]");
    expect(page).not.toContain("max-h-[calc(100dvh-10rem)]");
  });

  it("FTU-0641: on desktop the rail pencil opens the pet's inline editor, and the hint names the pencil", () => {
    const page = code("src/pages/profile/PetProfiles.tsx");
    expect(page).toMatch(/onSelect=\{\(\) => selectPetDesktop\(pet\)\}\s*onEdit=\{editDesktop\}/);
    expect(page).toMatch(/const editDesktop = \(pet: PetProfile\) => \{\s*selectPetDesktop\(pet\);\s*setDesktopEditingId\(pet\.id\);/);
    expect(page).toContain("editing={desktopEditingId === activePet.id}");
    const detail = code("src/pages/profile/petProfiles/PetDetail.tsx");
    expect(detail).not.toContain("useState(false)");
    expect(detail).not.toContain("Tap Edit");
    expect(enAccount["acct.pets.noCareDetails"]).toBe("No care details yet. Use the pencil next to {name} to add feeding, medical notes and a vet.");
    expect(esAccount["acct.pets.noCareDetails"]).toMatch(/\{name\}/);
  });

  it("FTU-0641, FTU-0642: an English reader sees the pet's own name, never a literal {name}", () => {
    const pet = { id: "p1", name: "Biscuit", species: "dog" } as unknown as Parameters<typeof PetDetail>[0]["pet"];
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <PetDetail pet={pet} ownerId="u1" onSaved={noop} onRequestDelete={noop} deletePending={false} editing={false} onEditingChange={noop} />
      </QueryClientProvider>,
    );
    expect(container.textContent).toContain("Use the pencil next to Biscuit to add feeding");
    expect(container.textContent).not.toContain("{name}");
    expect(wordInLang("acct.pets.removeBody", enAccount["acct.pets.removeBody"], { name: "Biscuit" })).toBe(
      "This can't be undone. Biscuit's care sheet is also removed from any job you attached it to.",
    );
  });

  it("FTU-0637: Host automation asks for the street address on a full-width row, with Post a job's rule", () => {
    const src = code("src/pages/profile/strSettings/AddCalendarForm.tsx");
    expect(src).not.toContain("City / Address");
    expect(src).not.toContain("e.g. New Orleans, LA");
    expect(src).not.toContain("grid grid-cols-2 gap-3");
    expect(src).toContain('wordInLang("str.addr.label", "Property street address")');
    expect(src).toContain('wordInLang("str.addr.help", `Helprs see only the town. ${STREET_ADDRESS_RULE}`)');
    expect(enAccount["str.addr.help"]).toBe(`Helprs see only the town. ${STREET_ADDRESS_RULE}`);
    expect(esAccount["str.addr.label"]).toBe("Dirección de la propiedad");
  });

  it("V-382: a receipt's item name wraps to two lines before it is cut", () => {
    const src = code("src/pages/profile/Receipts.tsx");
    expect(src).toContain('className="block text-ds-14 font-semibold line-clamp-2 break-words" style={ink} title={r.title} data-receipt-title="">{r.title}</span>');
    expect(src).not.toContain('font-semibold truncate" style={ink}>{r.title}');
  });
});

const where = { path: "" };
function Probe() {
  const l = useLocation();
  where.path = `${l.pathname}${l.search}`;
  return null;
}
