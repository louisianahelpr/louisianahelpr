/**
 * Fix queue 1203, packets Q5-135 (Home dashboard, Jobs) and Q5-131 (gift guides tools). Low findings, smallest fixes.
 *
 * @mutate src/pages/home/homeDashboard/comingUp.ts | &order=${encodeURIComponent(orderId)}` | `
 * @mutate src/pages/home/homeDashboard/HomeMoreRows.tsx | more && hasJobs && hasItems ? [ | false ? [
 * @mutate src/pages/home/homeDashboard/NewMemberHome.tsx | .filter((j) => !appliedJobIds.includes(j.id)) | .filter(() => true)
 * @mutate src/pages/home/HomeDashboard.tsx | (firstJob?.isNew === false \|\| summary.usesDeclutter) && <Suspense | <Suspense
 * @mutate src/pages/home/HomeDashboard.tsx | size="sm" variant="outline" data-testid="live-now-action" | size="sm" data-testid="live-now-action"
 * @mutate src/pages/home/homeDashboard/FirstJobHome.tsx | aria-label={tr("home.fj.title")} className="liquid-glass p-card flex flex-col gap-1"> | aria-label={tr("home.fj.title")} className="flex flex-col gap-1 px-1">
 * @mutate src/pages/home/homeDashboard/homeFirstExtras.tsx | text-muted-foreground line-clamp-2 [overflow-wrap:anywhere]" data-next-up-meta | text-muted-foreground truncate" data-next-up-meta
 * @mutate src/pages/jobs/AppliedJobCard.tsx | moneyVoid={isCancelled ? | moneyVoid={false ?
 * @mutate src/pages/jobs/JobsSection.tsx | showAdd={tab !== "working"} | showAdd
 * @mutate src/pages/info/giftGuides/GiftWishShare.tsx | {isMobileUa(ua) && !native && ( | {isMobileUa(ua) && (
 * @mutate src/pages/info/giftGuides/giftWishStyles.ts | bottom:calc(16px + env(safe-area-inset-bottom) + var(--bottom-nav-h, 96px));transform | bottom:calc(16px + env(safe-area-inset-bottom));transform
 * @mutate src/pages/info/giftGuides/SaveForSomeone.tsx | return setErr(WISH.editBadBudget); | return setErr("Type an amount like 25 or 25.50.");
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |     setJustHid(true); |     void 0;
 * @mutate src/pages/home/homeDashboard/getStartedState.ts |   writeState(userId, { startedAt: s?.startedAt ?? Date.now() }); |   void s;
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |     window.addEventListener(GET_STARTED_EVENT, sync); |     void sync;
 * @mutate src/components/sections/CustomizeSheet.tsx |           {open && <ShowGetStartedRow userId={userId} className={row} />} |           {null}
 * @mutate src/components/NotificationPanelView.tsx | text-foreground">{t("inbox.title")}</span> | text-foreground">{t("nav.messages")}</span>
 * @mutate src/components/UserAvatar.tsx |     recordAvatarVerdict(src, rejection); |     void 0;
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx | photo: hasPhoto && (photoSrc === undefined \|\| photoShows), town | photo: hasPhoto, town
 * @mutate src/components/sections/SectionCreateFab.tsx | document.querySelectorAll(FAB_CLEAR_SELECTOR) | document.querySelectorAll("[data-card-heart]")
 * @mutate src/pages/home/homeDashboard/ForSaleNearYou.tsx | <InlineTextButton data-fab-clear="" onClick | <InlineTextButton onClick
 * @mutate src/pages/info/giftGuides/fun/SecretSantaReveal.tsx | {ideas.length > 0 && (\n            <div className="gg-fun-card" data-reveal-ideas=""> | {(ideas.length > 0 \|\| user) && (\n            <div className="gg-fun-card" data-reveal-ideas="">
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";
import { deriveComingUp } from "@/pages/home/homeDashboard/comingUp";
import { ActiveRows } from "@/pages/home/homeDashboard/HomeMoreRows";
import { enHomeMore } from "@/lib/i18n/enHomeMore";
import { esHomeMore } from "@/lib/i18n/esHomeMore";
import { WISH } from "@/content/giftWishList";
import { FUN_WORDS } from "@/content/giftGuideFun1120";
import { useGiftToastLift } from "@/pages/info/giftGuides/giftToastLift";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GetStartedGuide, getStartedKey } from "@/pages/home/homeDashboard/GetStartedGuide";
import { enNewMember } from "@/lib/i18n/enNewMember";
import UserAvatar from "@/components/UserAvatar";
import { avatarShowsPhoto, recordAvatarVerdict } from "@/lib/avatarVerdicts";
import { FAB_CLEAR_SELECTOR, liftOverHearts } from "@/components/sections/SectionCreateFab";
import { esNewMember } from "@/lib/i18n/esNewMember";
import { CustomizeSheet } from "@/components/sections/CustomizeSheet";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", async (orig) => ({ ...(await orig<typeof import("react-router-dom")>()), useNavigate: () => navigate }));

vi.mock("@/integrations/supabase/client", () => {
  const chain = (): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    for (const op of ["select", "eq", "neq", "in", "order", "limit", "or", "is"]) c[op] = () => c;
    c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], count: 0, error: null, status: 200 }).then(ok);
    return c;
  };
  return { supabase: { from: () => chain(), rpc: () => Promise.resolve({ data: [], error: null }) } };
});
vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({ underAge: false, explain: vi.fn(), gate: (_k: string, go: () => void) => go, gatedProps: () => ({}) }),
}));

const code = (rel: string) => blankComments(readFileSync(join(process.cwd(), rel), "utf8"));

describe("Q5-135 Home dashboard", () => {
  it("FTU-0097: a Declutter pickup row in Coming up opens its order, not the tab", () => {
    const at = new Date(Date.now() + 86_400_000).toISOString();
    const rows = deriveComingUp({
      postedJobs: [], appliedApps: [], myOrders: [], shopOrders: [],
      cart: [{ status: "paid", order_id: "ord-1", order_status: "paid", handover: "pickup", my_side: "buyer", item_title: "Oak rocking chair" }] as never,
      bookings: [{ order_id: "ord-1", slot_start: at }] as never,
    });
    expect(rows.find((r) => r.id === "d-ord-1")?.to).toBe("/declutter?tab=buying&order=ord-1");
  });

  it("FTU-0096: with jobs AND listings, the header names each list instead of one See all to Declutter", () => {
    navigate.mockClear();
    const job = (n: number) => ({ id: `job-${n}`, kind: "job", title: `Job ${n}`, applicants: 0, to: `/jobs/${n}` });
    const item = (n: number) => ({ id: `item-${n}`, kind: "item", title: `Item ${n}`, priceCents: 500, to: `/declutter/${n}` });
    render(<MemoryRouter><ActiveRows active={[item(1), item(2), item(3), job(1), job(2)] as never} /></MemoryRouter>);
    expect(screen.queryByText("See all")).toBeNull();
    fireEvent.click(screen.getByText(enHomeMore["home.more.seeJobs"]));
    expect(navigate).toHaveBeenLastCalledWith("/jobs?tab=posted");
    fireEvent.click(screen.getByText(enHomeMore["home.more.seeListings"]));
    expect(navigate).toHaveBeenLastCalledWith("/declutter?tab=selling");
    expect(esHomeMore["home.more.seeJobs"]).toBeTruthy();
    expect(esHomeMore["home.more.seeListings"]).toBeTruthy();
  });

  it("FTU-0090: Home's messages row names the same place as its Customize sheet (Inbox)", () => {
    expect(enHomeMore["home.more.messages"]).toBe("Recent in your Inbox");
    expect(esHomeMore["home.more.messages"]).toContain("Buzón");
  });

  it("FTU-0090: the bell panel's row to /messages says Inbox / Buzón too, like Home's row", () => {
    expect(enHomeMore["home.more.messages"]).toContain(en["inbox.title"]);
    expect(esHomeMore["home.more.messages"]).toContain(es["inbox.title"]);
    const panel = code("src/components/NotificationPanelView.tsx");
    expect(panel).toContain('text-foreground">{t("inbox.title")}</span>');
    expect(panel).toContain('t("notif.messagesUnread", { n: formatUnreadBadge(messagesUnread) }) : t("inbox.title")');
    expect(panel).not.toContain('t("nav.messages")');
    expect(en["inbox.title"]).toBe("Inbox");
    expect(es["inbox.title"]).toBe("Buzón");
    expect(en["notif.messagesUnread"]).toBe("Inbox, {n} unread");
    expect(es["notif.messagesUnread"]).toBe("Buzón, {n} sin leer");
  });

  it("FTU-0086: the quiet-day Jobs near you leaves out jobs the member applied to", () => {
    expect(code("src/pages/home/homeDashboard/NewMemberHome.tsx")).toContain(".filter((j) => !appliedJobIds.includes(j.id))");
    expect(code("src/pages/home/HomeDashboard.tsx")).toContain("appliedJobIds={summary.appliedJobIds}");
    expect(code("src/pages/home/homeDashboard/useHomeSummary.ts")).toContain("appliedJobIds: appliedIds");
  });

  it("FTU-0087: the has_phone texts prompt waits until the member has done something", () => {
    expect(code("src/pages/home/HomeDashboard.tsx")).toMatch(/\(firstJob\?\.isNew === false \|\| summary\.usesDeclutter\) && <Suspense fallback=\{null\}><SmsPhonePrompt moment="has_phone"/);
  });

  it("FTU-0103 FTU-0098 FTU-0102: one primary button, one checklist card, the to-do meta wraps", () => {
    expect(code("src/pages/home/HomeDashboard.tsx")).toContain('size="sm" variant="outline" data-testid="live-now-action"');
    expect(code("src/pages/home/homeDashboard/FirstJobHome.tsx")).toContain('aria-label={tr("home.fj.title")} className="liquid-glass p-card flex flex-col gap-1">');
    expect(code("src/pages/home/homeDashboard/homeFirstExtras.tsx")).toContain('text-muted-foreground line-clamp-2 [overflow-wrap:anywhere]" data-next-up-meta');
  });

  it("FTU-1750: a cancelled job's price is struck through, with Not paid unless a fee applies", () => {
    expect(code("src/pages/jobs/AppliedJobCard.tsx")).toContain('moneyVoid={isCancelled ? (job.helper_id === userId && (job.cancellation_fee ?? 0) > 0 && !!job.cancellation_fee_status && job.cancellation_fee_status !== "waived" ? "" : wordInLang("jw.notPaid", "Not paid")) : null}');
    const face = code("src/components/job-card/MineJobFace.tsx");
    expect(face).toContain('text-muted-foreground line-through">{money}</span>');
    expect(code("src/lib/i18n/enJobWorking.ts")).toContain('"jw.notPaid": "Not paid",');
    expect(code("src/lib/i18n/esJobWorking.ts")).toContain('"jw.notPaid": "No pagado",');
  });

  it("FTU-0095: an accidental Hide on Get started can be undone on the spot", async () => {
    localStorage.removeItem(getStartedKey("u-gs"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(<QueryClientProvider client={client}><MemoryRouter><GetStartedGuide userId="u-gs" fresh declutterOpen hasPhoto={false} alertsOff={false} /></MemoryRouter></QueryClientProvider>);
    await screen.findByTestId("get-started");
    fireEvent.click(screen.getByText(enNewMember["home.gs.hide"]));
    expect(screen.queryByTestId("get-started")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain(enNewMember["home.gs.hidden"]);
    fireEvent.click(screen.getByText(enNewMember["home.gs.undo"]));
    expect(await screen.findByTestId("get-started")).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(getStartedKey("u-gs"))!).dismissed).toBeUndefined();
    expect(esNewMember["home.gs.hidden"]).toBeTruthy();
    expect(esNewMember["home.gs.undo"]).toBeTruthy();
  });

  it("FTU-0095: the hidden line says where it comes back, and Customize's Show row brings it back after a remount", async () => {
    expect(enNewMember["home.gs.hidden"]).toBe("Get started is hidden. You can bring it back in Customize.");
    expect(esNewMember["home.gs.hidden"]).toContain("Personalizar");
    localStorage.removeItem(getStartedKey("u-gs2"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const guide = () => <QueryClientProvider client={client}><MemoryRouter><GetStartedGuide userId="u-gs2" fresh={false} declutterOpen hasPhoto={false} alertsOff={false} /></MemoryRouter></QueryClientProvider>;
    // Started earlier (fresh), then hidden; a fresh mount (a reload, another page) no longer has the Undo.
    localStorage.setItem(getStartedKey("u-gs2"), JSON.stringify({ startedAt: Date.now() - 86_400_000, dismissed: true }));
    const first = render(guide());
    expect(screen.queryByTestId("get-started")).toBeNull();
    expect(screen.queryByText(enNewMember["home.gs.undo"])).toBeNull();
    first.unmount();
    // Customize lists the hidden guide with a Show button.
    const sheet = render(<QueryClientProvider client={client}><MemoryRouter><CustomizeSheet open onOpenChange={() => {}} userId="u-gs2" /></MemoryRouter></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: enNewMember["home.gs.showAria"] }));
    expect(JSON.parse(localStorage.getItem(getStartedKey("u-gs2"))!).dismissed).toBeUndefined();
    expect(screen.queryByRole("button", { name: enNewMember["home.gs.showAria"] })).toBeNull();
    sheet.unmount();
    render(guide());
    expect(await screen.findByTestId("get-started")).toBeTruthy();
    expect(esNewMember["home.gs.show"]).toBeTruthy();
    expect(esNewMember["home.gs.hiddenRow"]).toBeTruthy();
  });

  it("FTU-0095: a guide already on Home comes back when Customize shows it (same render, no reload)", async () => {
    localStorage.setItem(getStartedKey("u-gs3"), JSON.stringify({ startedAt: Date.now() - 86_400_000, dismissed: true }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(<QueryClientProvider client={client}><MemoryRouter>
      <GetStartedGuide userId="u-gs3" fresh={false} declutterOpen hasPhoto={false} alertsOff={false} />
      <CustomizeSheet open onOpenChange={() => {}} userId="u-gs3" />
    </MemoryRouter></QueryClientProvider>);
    expect(screen.queryByTestId("get-started")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: enNewMember["home.gs.showAria"] }));
    expect(await screen.findByTestId("get-started")).toBeTruthy();
  });

  it("FTU-0095: Customize shows no Get started row while the guide is not hidden", async () => {
    localStorage.setItem(getStartedKey("u-gs4"), JSON.stringify({ startedAt: Date.now() }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(<QueryClientProvider client={client}><MemoryRouter><CustomizeSheet open onOpenChange={() => {}} userId="u-gs4" /></MemoryRouter></QueryClientProvider>);
    await screen.findByTestId("customize-sheet");
    expect(screen.queryByRole("button", { name: enNewMember["home.gs.showAria"] })).toBeNull();
  });

  it("FTU-0186 FTU-1752: the desktop top bar draws no + Post a job on Jobs > Working", () => {
    expect(code("src/pages/jobs/JobsSection.tsx")).toContain('section="jobs" desktopGap={false} showAdd={tab !== "working"} subtitle={newcomer} />');
  });
});

describe("Q5-131 gift guide tools", () => {
  it("FTU-1037: Text message shows only on phones; Messenger only where there is no share sheet", () => {
    const src = code("src/pages/info/giftGuides/GiftWishShare.tsx");
    expect(src).toMatch(/\{isMobileUa\(ua\) && \(\s*<Button asChild variant="outline" size="sm" className="gg-chip">\s*<a href=\{smsHref/);
    expect(src).toContain("{isMobileUa(ua) && !native && (");
  });

  it("FTU-1524: the guide's intro sits under its own About this guide heading", () => {
    const src = code("src/pages/info/giftGuides/GuideQa.tsx");
    expect(code("src/content/giftGuideQaWords.ts")).toContain('about: "About this guide"');
    expect(src).toContain("{QA_WORDS.about}");
    expect(src.indexOf("{QA_WORDS.about}")).toBeLessThan(src.indexOf('className="gqa-intro"'));
  });

  it("FTU-1044: both budget boxes carry the planner's $ and the one shared bad-amount line", () => {
    const save = code("src/pages/info/giftGuides/SaveForSomeone.tsx");
    expect(save).toContain("return setErr(WISH.editBadBudget);");
    expect(save).not.toContain("Type an amount like 25 or 25.50.");
    expect(save).toMatch(/<span className="gg-money-box"><span className="gg-money-sign" aria-hidden="true">\$<\/span>\s*<Input aria-label=\{WISH\.saveForBudget\}/);
    expect(code("src/pages/info/giftGuides/fun/SecretSanta.tsx")).toMatch(/gg-money-box w-full"><span className="gg-money-sign" aria-hidden="true">\$<\/span>\s*<Input id="santa-budget"/);
  });

  it("FTU-1515: saved TO My Wish List, and your own empty list uses the wish list's words", () => {
    expect(WISH.savedToMine("")).toBe("Saved to My Wish List");
    expect(WISH.savedToMine("Mom")).toBe("Saved to My Wish List and for Mom");
    expect(code("src/pages/info/giftGuides/SaveForSomeone.tsx")).toContain('s.some(([id]) => id === "me") ? WISH.savedToMine(others) : WISH.savedFor(others)');
    expect(code("src/pages/info/giftGuides/ManageList.tsx")).toContain('data-my-wish-empty="">{WISH.empty}</p>');
  });

  it("FTU-1045 FTU-1522: the heart's toast clears the phone dock and lifts the My lists pill", () => {
    const css = readFileSync(join(process.cwd(), "src/pages/info/giftGuides/giftWishStyles.ts"), "utf8");
    expect(css).toContain(".gg-toast{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom) + var(--bottom-nav-h, 96px));");
    expect(css).toContain("body[data-gg-toast] .gg-mylists-pill{bottom:calc(72px");
    // No :has(): jsdom re-matches it on every style read and the gift guide tests timed out.
    expect(css).not.toContain(":has(");
  });

  it("FTU-1522: the body carries data-gg-toast only while a toast is up, counted across both toasts", () => {
    const Probe = ({ a, b }: { a: boolean; b: boolean }) => {
      useGiftToastLift(a);
      useGiftToastLift(b);
      return null;
    };
    const view = render(<Probe a={false} b={false} />);
    expect(document.body.hasAttribute("data-gg-toast")).toBe(false);
    view.rerender(<Probe a b />);
    expect(document.body.hasAttribute("data-gg-toast")).toBe(true);
    view.rerender(<Probe a={false} b />);
    expect(document.body.hasAttribute("data-gg-toast")).toBe(true);
    view.rerender(<Probe a={false} b={false} />);
    expect(document.body.hasAttribute("data-gg-toast")).toBe(false);
    view.unmount();
    expect(code("src/pages/info/giftGuides/GiftGuideHints.tsx")).toContain("useGiftToastLift(on);");
    expect(code("src/pages/info/giftGuides/GiftGuideMyList.tsx")).toContain("useGiftToastLift(!!toast);");
  });

  it("V-527 FTU-1043 FTU-1039 V-525: planner lead, planner row labels, the Santa guide question and the swipe steps", () => {
    // FTU-1013 (Q3-02) reworded the privacy sentence; V-527's full "what the tool does" sentence still opens it.
    expect(FUN_WORDS.plannerLead.startsWith("Keep track of who you're shopping for, your budget and what you've already bought.")).toBe(true);
    const planner = code("src/pages/info/giftGuides/fun/GiftPlanner.tsx");
    expect(planner).toContain("placeholder={W.plannerIdeaPrice}");
    expect(planner).toContain("{W.plannerBoughtKey}");
    expect(FUN_WORDS.santaWhichGuide("Bob")).toBe("Which guide fits Bob?");
    const swipe = code("src/pages/info/giftGuides/fun/SwipeGifts.tsx");
    expect(swipe).toContain("{santa ? W.santaWhichGuide(santa.match) : W.swipeWho}");
    // Q4-50 review (FTU-1015): a Secret Santa round leaves off the third step (its "gift planner" line).
    expect(swipe).toContain("{(santa ? W.swipeSteps.slice(0, 2) : W.swipeSteps).map((s) => <li key={s}>{s}</li>)}");
    expect(FUN_WORDS.swipeSteps.length).toBe(3);
  });

  it("FTU-1040 FTU-1517: the reveal drops the repeat list button, the empty ideas card and the organiser links", () => {
    const src = code("src/pages/info/giftGuides/fun/SecretSantaReveal.tsx");
    expect(src).toContain("{state.r.matchWishList ? (theirDrawn ? null :");
    expect(src).toContain("onDrawn={setTheirDrawn}");
    expect(src).toContain("{ideas.length > 0 && (");
    expect(src).not.toContain("(ideas.length > 0 || user)");
    expect(src).toContain('<Link to="/gift-guides" className="gg-link" data-reveal-missing-browse="">');
    expect(src).not.toContain("{W.santaTitle} ›</Link>");
    expect(src).toContain("banner={G.pageBanners.reveal} unmarked>");
    expect(code("src/pages/info/giftGuides/fun/FunPage.tsx")).toContain("page: unmarked ? undefined : path");
  });
});

describe("Q5-135 photo step and the Create button", () => {
  it("V-087: an avatar that falls back to initials (load error) leaves Add a profile photo unticked", async () => {
    const src = "https://example.test/storage/v1/object/public/avatars/u-v087/avatar.png";
    expect(avatarShowsPhoto(src)).toBe(true);
    const { container } = render(<UserAvatar userId="u-v087" src={src} name="Ada Woods" />);
    const img = () => container.querySelector("img");
    fireEvent.error(img()!); // the CORS try
    fireEvent.error(img()!); // the plain retry: a real failure
    expect(avatarShowsPhoto(src)).toBe(false);
    expect(avatarShowsPhoto("https://api.dicebear.com/7.x/initials/svg?seed=AW")).toBe(false);

    localStorage.removeItem(getStartedKey("u-v087"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(<QueryClientProvider client={client}><MemoryRouter><GetStartedGuide userId="u-v087" fresh declutterOpen hasPhoto photoSrc={src} alertsOff={false} /></MemoryRouter></QueryClientProvider>);
    await screen.findByTestId("get-started");
    const step = document.querySelector('[data-checklist-step="photo"]')!;
    expect(step).toBeTruthy();
    expect(step.hasAttribute("data-done")).toBe(false);

    // Once a photo shows for that src, the step ticks.
    act(() => recordAvatarVerdict(src, null));
    expect(document.querySelector('[data-checklist-step="photo"]')!.hasAttribute("data-done")).toBe(true);
  });

  it("FTU-1725: the resting Create button moves up off Home's See all links", () => {
    // Measured on the live 375 screenshot (2026-12-04): the pill at x 247-358, y 653-697; For sale near you's See all at x 316-358, y 645-657.
    expect(liftOverHearts({ left: 247, right: 358, top: 653, bottom: 697 }, [{ left: 316, right: 358, top: 645, bottom: 657 }])).toBeGreaterThan(0);
    const fab = code("src/components/sections/SectionCreateFab.tsx");
    expect(fab).toContain("document.querySelectorAll(FAB_CLEAR_SELECTOR)");
    expect(FAB_CLEAR_SELECTOR).toContain("[data-fab-clear]");
    expect(FAB_CLEAR_SELECTOR).toContain("[data-card-heart]");
    expect(code("src/pages/home/homeDashboard/ForSaleNearYou.tsx")).toContain('<InlineTextButton data-fab-clear="" onClick={() => navigate("/declutter")}');
    expect(code("src/pages/home/homeDashboard/NewMemberHome.tsx").match(/<InlineTextButton data-fab-clear="" onClick=\{\(\) => navigate\("\/jobs"\)\}/g)?.length).toBe(2);
    expect(code("src/components/sections/GroupSection.tsx").match(/<InlineTextButton data-fab-clear=""/g)?.length).toBe(2);
    expect(code("src/pages/home/homeDashboard/HelprsNearYou.tsx")).toContain('data-helprs-see-all="" data-fab-clear=""');
  });
});
