/**
 * Fix queue 1203, Q5-118 (You, profiles, settings: PublicProfilePage, UserProfile, BookMeShareButton). One test per
 * finding, named by its id. Findings: First-time user audit 1203/visual-findings.json (V-) and
 * full-audit-findings-from-journal.json (FTU-). Q5-115 (SettingsTab part 3) is its own packet, not here.
 *
 * @mutate src/components/profile/ProfileLinkRow.tsx | {t("yp.shareMyProfile")} | {t("acct.shareProfile")}
 * @mutate src/pages/user/BookMeShareButton.tsx | aria-label={t("yp.shareMyProfileLink")} | aria-label="Share your profile link"
 * @mutate src/components/profile/publicProfile/PublicProfileOwnerSteps.tsx | <div className="mt-3 flex flex-wrap gap-2"> | <div className="mt-3 flex flex-wrap gap-2"><button type="button" data-testid="pp-owner-copy">Copy link</button>
 * @mutate src/components/declutter/useWantedAnswerLink.ts | else if (post) toast(words.alreadyAnswered); | else if (post) toast("You already sent an offer on this post.");
 * @mutate src/components/declutter/useWantedAnswerLink.ts |     if (go) navigate(go, { replace: true }); |     void go;
 * @mutate src/pages/u/PublicProfilePage.tsx | <p className="line-clamp-2 break-words text-ds-14 | <p className="truncate text-ds-14
 * @mutate src/pages/user/RecognitionRow.tsx |         "A paid background screening was completed and cleared.", |         "A paid background screening was completed and cleared. Earned by ordering a background check from Profile.",
 * @mutate src/components/declutter/useWantedAnswerLink.ts |     if (post && !post.replied) open(post); |     if (post && !post.replied) void post;
 * @mutate src/pages/u/PublicProfilePage.tsx | <Link to={signedIn ? wantedAnswerHref(w) : guestAware(quickListHref(w), signedIn)} | <Link to={guestAware(quickListHref(w), signedIn)}
 * @mutate src/components/profile/publicProfile/ProfileGoneActions.tsx |         <Link to="/helprs"> |         <Link to="/jobs">
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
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
  const rpc = (name: string) => Promise.resolve({ data: name === "rpc_ensure_my_handle" ? "eli-b" : [], error: null });
  return { supabase: { from: () => chain, rpc } };
});

import { ProfileGoneActions } from "@/components/profile/publicProfile/ProfileGoneActions";
import { ProfileLinkRow } from "@/components/profile/ProfileLinkRow";
import { PublicProfileOwnerSteps } from "@/components/profile/publicProfile/PublicProfileOwnerSteps";
import { OwnProfileActions } from "@/pages/user/BookMeShareButton";
import { useAnswerLinkWithoutArea } from "@/components/declutter/useWantedAnswerLink";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { enYourPage } from "@/lib/i18n/enYourPage";
import { esYourPage } from "@/lib/i18n/esYourPage";
import { useWantedAnswerLink } from "@/components/declutter/useWantedAnswerLink";
import { quickListHref, wantedAnswerHref } from "@/lib/declutter/wantedLinks";
import { SELL_START_PATH } from "@/lib/declutter/sellChooser";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import type { WantedNear } from "@/lib/declutter/wanted";

afterEach(() => {
  cleanup();
  __resetLangForTests();
  window.localStorage.clear();
});

const read = (path: string) => blankComments(readFileSync(resolve(process.cwd(), path), "utf8"));

describe("Fix queue 1203 Q5-118: public profile pages", () => {
  const pp = read("src/pages/u/PublicProfilePage.tsx");

  it("V-183: desktop item titles get two lines before they are cut", () => {
    const title = pp.match(/<p className="[^"]*"(?: data-pp-list-title="")? title=\{l\.title\}>/)?.[0] ?? "";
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
    // The Sell link names the one-item form through SELL_START_PATH (declutterSellChooser's bare-path guard).
    expect(own).toContain("to={SELL_START_PATH}");
    expect(SELL_START_PATH).toBe("/declutter/sell");
    expect(own).toContain('to="/profile?tab=profile"');
    expect(pp).toMatch(/\{nothing && \(ctaReady && isMe \?/);
    for (const k of ["pub.pp.ownNothing", "pub.pp.postJob", "pub.pp.listItem", "pub.pp.or", "pub.pp.addSkills"] as const) expect(esPublic[k]).toBeTruthy();
  });

  it("FTU-0220: your own strip has no second Copy link; Share my profile is the one control for the link", () => {
    const { getByTestId, queryByTestId, queryByRole } = render(<MemoryRouter><PublicProfileOwnerSteps p={{ handle: "eli-b", photo_url: null, bio: null, skills: null }} /></MemoryRouter>);
    expect(getByTestId("pp-owner-edit").getAttribute("href")).toBe("/profile?tab=profile");
    expect(queryByTestId("pp-owner-copy")).toBeNull();
    expect(queryByRole("button", { name: /copy link/i })).toBeNull();
    expect(pp).toContain('{isMe ? wordInLang("yp.pp.shareMine", "Share my profile") :');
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
    expect(btn).not.toContain("Share my page");
    expect(pp).toContain('"Share my profile"');
    expect(enYourPage["yp.shareMyProfile"]).toBe("Share my profile");
    expect(esYourPage["yp.shareMyProfile"]).toBe("Compartir mi perfil");
    expect(enYourPage["yp.shareMyProfileLink"]).toBe("Share your profile link");
    expect(esYourPage["yp.shareMyProfileLink"]).toBeTruthy();
    expect(read("src/components/profile/YourPageLink.tsx")).toContain('aria-label={t("yp.shareMyProfile")}');
  });

  it("FTU-0235: Settings' profile link row says 'Share my profile', not 'Share profile'", async () => {
    const { getByRole, findByRole, queryByRole } = render(<QueryClientProvider client={new QueryClient()}><ProfileLinkRow name="Eli" /></QueryClientProvider>);
    fireEvent.click(getByRole("button", { name: /public profile link/i }));
    const share = await findByRole("button", { name: "Share my profile" });
    expect(share.textContent?.trim()).toBe("Share my profile");
    expect(queryByRole("button", { name: "Share profile" })).toBeNull();
  });

  it("FTU-0235: the own-profile Share button reads 'Share my profile' and speaks Spanish", async () => {
    const draw = () => render(<MemoryRouter><OwnProfileActions userId="u1" displayName="Eli B." /></MemoryRouter>);
    const en = draw().getByTestId("own-profile-book-me");
    // V-195 (fix queue 12-3 Q3-28): a phone shows the short "Share" in place of the long label, so read the long one.
    const long = (b: HTMLElement) => b.querySelector(":scope > span:not([data-own-share-short])")?.textContent?.trim();
    expect(long(en)).toBe("Share my profile");
    expect(en.getAttribute("aria-label")).toBe("Share your profile link");
    cleanup();
    setLang("es");
    await act(async () => { await ensureLangLoaded(); });
    const es = draw().getByTestId("own-profile-book-me");
    await waitFor(() => expect(long(es)).toBe("Compartir mi perfil"));
    expect(es.getAttribute("aria-label")).toBe(esYourPage["yp.shareMyProfileLink"]);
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
    useWantedAnswerLink({ data, isLoading: false, isError: false }, open, { gone: "gone", alreadyAnswered: "answered" });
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
    expect(read("src/components/declutter/DeclutterWantedReplies.tsx")).toContain('setReplying, { gone: tr("dsl.wh.answerGone"), alreadyAnswered: tr("dsl.wh.alreadyAnswered") });'); // the posts read is passed only once the place is known (at)
    expect(enDeclSell["dsl.wh.answerGone"]).toBe("That post has closed, or it's too far from you to send an offer.");
    expect(esDeclSell["dsl.wh.answerGone"]).toBeTruthy();
  });

  it("FTU-1325: ?answer with no ?item opens I have this on that post with nothing picked, then clears the link", () => {
    const { open, at } = mount("/declutter?tab=wanted&answer=p1", [post("p2"), post("p1")]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0].id).toBe("p1");
    expect(at()).toBe("/declutter?tab=wanted");
  });

  it("FTU-1325: a post left off a full read falls back to the quick list; with none, it says why", () => {
    // DEC-420 (Q4-30): only a read at its cap can have left an in-reach post off; a shorter read means out of reach.
    const full = Array.from({ length: 50 }, (_, i) => post(`p${i + 10}`));
    const a = mount("/declutter?tab=wanted&answer=p9", full, { quickList: quick });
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
    expect(toast).toHaveBeenCalledWith("answered");
    expect(enDeclSell["dsl.wh.alreadyAnswered"]).toBe("You already sent an offer on this post.");
    expect(esDeclSell["dsl.wh.alreadyAnswered"]).toBe("Ya envió una oferta a esta publicación.");
    expect(read("src/components/declutter/useWantedAnswerLink.ts")).not.toContain("You already answered");
    cleanup();
    const b = mount("/declutter?tab=wanted&answer=p1&item=i1", [post("p1")]);
    expect(b.open).not.toHaveBeenCalled();
    expect(b.at()).toBe("/declutter?tab=wanted&answer=p1&item=i1");
  });
  it("FTU-1325: a seller with no area set still gets the quick list; nothing moves without one or with an alert's ?item", () => {
    function NoArea({ noArea }: { noArea: boolean }) {
      useAnswerLinkWithoutArea(noArea);
      return null;
    }
    const at = (url: string, noArea: boolean, state?: unknown) => {
      const view = render(<MemoryRouter initialEntries={[{ pathname: url.split("?")[0], search: `?${url.split("?")[1] ?? ""}`, state }]}><Routes><Route path="/declutter" element={<NoArea noArea={noArea} />} /><Route path="*" element={null} /></Routes><At /></MemoryRouter>);
      const where = view.getByTestId("at").textContent;
      cleanup();
      return where;
    };
    expect(at("/declutter?tab=wanted&answer=p9", true, { quickList: quick })).toBe(quick);
    expect(at("/declutter?tab=wanted&answer=p9", false, { quickList: quick })).toBe("/declutter?tab=wanted&answer=p9");
    expect(at("/declutter?tab=wanted&answer=p9", true)).toBe("/declutter?tab=wanted&answer=p9");
    expect(at("/declutter?tab=wanted&answer=p9&item=i1", true, { quickList: quick })).toBe("/declutter?tab=wanted&answer=p9&item=i1");
    expect(read("src/components/declutter/DeclutterWantedViews.tsx")).toContain('useAnswerLinkWithoutArea(!underAge && !!user && origin.status !== "pending" && !at);');
  });
});
