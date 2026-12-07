/**
 * Fix queue 12-3, Q3-17 (help, legal and info pages: Support, NotFound, SMS opt-in, Safety, the town pages, Help center).
 * One test per finding, named by its id (First-time user audit 1203). Merged repeats share their lead's test.
 *
 * @mutate src/pages/info/SupportAi.tsx | const AI_TOPICS: readonly string[] = ["message", "declutter_order", "job", "payments"]; | const AI_TOPICS: readonly string[] = ["message", "declutter_order", "job", "payments", "other"];
 * @mutate src/pages/info/SupportAi.tsx |         {wl("fd.sup.ai.notSent", "Your message hasn’t been sent yet.")} |
 * @mutate src/pages/info/Support.tsx |                     placeholder={wl("fd.sup.subjectPh", "A few words, like: My payout hasn’t arrived")} // V-645: what goes here, not the topic again |
 * @mutate src/pages/info/NotFound.tsx |   const guestPhone = !user && !isWebDesktop; |   const guestPhone = false;
 * @mutate src/pages/info/NotFound.tsx |               <Link to="/help" className="inline-flex min-h-11 items-center px-2" style={{ color: "hsl(var(--bark))" }} data-not-found-help="">{w("pub.nf.helpLink", "Help")}</Link> |
 * @mutate src/components/marketing/PublicHeaderPage.tsx |           {phoneAppChrome && !hideGuestJoinCard && <GuestJoinCard />} |
 * @mutate src/components/marketing/PublicHeaderPage.tsx |       titleActions={actions} |       titleActions={titleActions}
 * @mutate src/pages/info/SmsOptIn.tsx | bottomPaddingClassName="pb-8" hideGuestJoinCard> | bottomPaddingClassName="pb-8">
 * @mutate src/components/marketing/FaqRow.tsx |           {links && links.length > 0 && ( |           {false && links && (
 * @mutate src/pages/info/HelpCenter.tsx |  links={answerLinks(anchor)} /> |  />
 * @mutate src/pages/info/helpCenter/helpAnswerLinks.ts |     const links = HELP_ANSWER_LINKS.get(anchor)?.filter((l) => !l.membersOnly \|\| !!user); |     const links = HELP_ANSWER_LINKS.get(anchor);
 * @mutate src/pages/info/Safety.tsx |           <a href="tel:911" className="underline underline-offset-2">{t("safety.call911")}</a> |
 * @mutate src/pages/info/HireTownPage.tsx |   return TOWN_PAGE_TOWNS.filter((t) => t.slug !== town.slug && ACADIANA_TOWNS.includes(t.slug) === inAcadiana); |   return TOWN_PAGE_TOWNS.filter((t) => t.slug !== town.slug);
 * @mutate src/pages/info/SmsOptInBody.tsx |         Text alerts are optional. Turn them on in You › Notifications › Text alerts. |         Text alerts are optional. Turn them on in Profile, Notifications, Text alerts.
 * @mutate src/pages/info/SmsOptInBody.tsx |               <Link to={SMS_OPT_IN_JOIN_HREF} | <Link to="/login"
 */
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";

const state = vi.hoisted(() => ({
  user: null as null | { id: string },
  desktop: false,
  aiOn: false,
  invokes: [] as Array<{ name: string; body: Record<string, unknown> }>,
}));

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (key: string) => key === "ai_support_answers" && state.aiOn }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: state.user, isReady: true }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => state.desktop }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: null, isLoading: false }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/useOnboardingFee", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useOnboardingFee")>()),
  useOnboardingFeeCents: () => null,
}));
vi.mock("@/lib/useIdCheckOnForViewer", () => ({ useIdCheckOnForViewer: () => true }));
vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({ underAge: false, explain: () => {}, gate: () => () => {}, gatedProps: () => ({}) }),
}));
vi.mock("@/components/PageHeader", () => ({
  default: ({ title, titleActions }: { title: string; titleActions?: ReactNode }) => <div data-testid="page-header"><h1>{title}</h1>{titleActions}</div>,
}));
vi.mock("@/components/marketing/PublicLayout", () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/sections/AppTopBar", () => ({
  AppTopBar: ({ backHome }: { backHome?: boolean }) => <div data-testid="top-bar-guest" data-back-home={String(backHome)} />,
}));
vi.mock("@/components/support/BugReportAttachments", () => ({ BugReportAttachments: () => null, useBugReportContext: () => null }));
vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: (name: string, opts: { body: Record<string, unknown> }) => {
        state.invokes.push({ name, body: opts.body });
        if (name === "support-ai-answer") return Promise.resolve({ data: { answered: true, answer: "From the Help center." }, error: null });
        return Promise.resolve({ data: { success: true }, error: null });
      },
    },
  },
}));

import Support from "@/pages/info/Support";
import { AiSuggestion, skipsAiCheck } from "@/pages/info/SupportAi";
import HelpCenter from "@/pages/info/HelpCenter";
import FaqRow from "@/components/marketing/FaqRow";
import { HELP_ANSWER_LINKS, HELP_ANSWER_LINK_QUESTIONS, useHelpAnswerLinks } from "@/pages/info/helpCenter/helpAnswerLinks";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { helpQuestionAnchor } from "@/lib/helpSuggestions";
import NotFound from "@/pages/info/NotFound";
import Safety from "@/pages/info/Safety";
import HireTownPage from "@/pages/info/HireTownPage";
import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { SMS_OPT_IN_ACTION_HREF, SMS_OPT_IN_JOIN_HREF, SmsOptInBody } from "@/pages/info/SmsOptInBody";
import { SMS_PHONE_PROMPT_TITLE, SMS_TEXTS_PROMPT_TITLE } from "@/components/notificationPreferences/SmsPhonePrompt";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { esFrontDoor } from "@/lib/i18n/esFrontDoor";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";

const names = () => state.invokes.map((i) => i.name);
const en = { ...enFrontDoor, ...enPublic } as Record<string, string>;
const es = { ...esFrontDoor, ...esPublic } as Record<string, string>;
/** Every key has English and a different Spanish (brand-only words excepted by the caller). */
function bothLanguages(keys: string[]) {
  expect(keys.length).toBeGreaterThan(0);
  for (const k of keys) {
    expect(en[k], `en ${k}`).toBeTruthy();
    expect(es[k], `es ${k}`).toBeTruthy();
    expect(es[k], `es ${k} is translated`).not.toBe(en[k]);
  }
}

beforeEach(() => {
  state.user = null;
  state.desktop = false;
  state.aiOn = false;
  state.invokes = [];
});
afterEach(() => cleanup());

describe("Q3-17: Contact support", () => {
  it("FTU-1531: the AI step runs only for questions the Help center can answer; a bug report or suggestion goes straight to the team", async () => {
    for (const t of ["report_someone", "report", "suggestion", "login", "other"]) expect(skipsAiCheck(t, ""), t).toBe(true);
    for (const t of ["message", "job", "declutter_order", "payments"]) expect(skipsAiCheck(t, ""), t).toBe(false);
    expect(skipsAiCheck("message", "Account suspension appeal")).toBe(true);

    state.aiOn = true;
    render(<MemoryRouter initialEntries={["/support?topic=report"]}><Support /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Remy Broussard" } });
    fireEvent.change(screen.getByLabelText(/your email/i), { target: { value: "remy@cajunmail.com" } });
    fireEvent.change(screen.getByLabelText(/subject/i), { target: { value: "Map won't load" } });
    fireEvent.change(screen.getByLabelText(/what went wrong/i), { target: { value: "The map stays blank on my phone every time." } });
    fireEvent.click(screen.getByRole("button", { name: /send|report/i }));
    await waitFor(() => expect(names()).toContain("contact-support"));
    expect(names()).not.toContain("support-ai-answer");
  });

  it("FTU-1538: the AI suggestion says the message isn't sent yet, names what each button does, in both languages", () => {
    render(<AiSuggestion suggestion="Payouts start after the poster approves." sending={false} onAnswered={() => {}} onSend={() => {}} />);
    const region = screen.getByRole("region");
    expect(region.textContent!.startsWith("Your message hasn’t been sent yet.")).toBe(true);
    expect(screen.getByRole("button", { name: "That answered it, don’t send" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send my message to the team" })).toBeTruthy();
    bothLanguages(["fd.sup.ai.region", "fd.sup.ai.notSent", "fd.sup.ai.heading", "fd.sup.ai.disclaimer", "fd.sup.ai.answered", "fd.sup.ai.send"]);
    // No English left inline in the panel: every visible word goes through wl().
    const src = blankComments(readFileSync("src/pages/info/SupportAi.tsx", "utf8"));
    const panel = src.slice(src.indexOf("export function AiSuggestion"));
    expect(panel).not.toMatch(/>\s*[A-Z][a-z]+ [a-z]+[^<{]*</);
  });

  it("V-645: Subject says what goes in it (an example), so it doesn't read as the topic question again", () => {
    render(<MemoryRouter initialEntries={["/support?topic=message"]}><Support /></MemoryRouter>);
    expect((screen.getByLabelText(/subject/i) as HTMLInputElement).placeholder).toBe("A few words, like: My payout hasn’t arrived");
    bothLanguages(["fd.sup.subjectPh"]);
  });
});

function mountNotFound(path = "/sponsr") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="*" element={<NotFound />} /></Routes>
    </MemoryRouter>,
  );
}

describe("Q3-17: the 404", () => {
  it("FTU-1122 FTU-1615 FTU-1616 FTU-1135 FTU-1559: a signed-out phone visitor gets the guest top row, a line saying what the site is, and a Help link", async () => {
    mountNotFound();
    const bar = await screen.findByTestId("top-bar-guest");
    expect(bar.getAttribute("data-back-home")).toBe("true");
    expect(screen.getByText("Louisiana Helpr: Hire help, find work, or buy and sell. One account, real neighbors.")).toBeTruthy();
    const help = screen.getByRole("link", { name: "Help" });
    expect(help.getAttribute("href")).toBe("/help");
    expect(help.className).toContain("min-h-11");
    expect(screen.getByRole("link", { name: "Declutter (buy and sell)" }).getAttribute("href")).toBe("/declutter");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Page not found");
    bothLanguages(["pub.nf.declutterLink", "pub.nf.helpLink"]);
  });

  it("FTU-1122: a member, and the desktop browser, keep what they had (no guest row, no explainer)", async () => {
    state.user = { id: "u-1" };
    mountNotFound();
    expect(screen.queryByText(/^Louisiana Helpr: /)).toBeNull();
    state.user = null;
    state.desktop = true;
    cleanup();
    mountNotFound();
    expect(screen.getByRole("link", { name: "Help" })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("top-bar-guest")).toBeNull();
  });
});

describe("Q3-17: the in-app-look public pages", () => {
  const mountPage = (phoneAppChrome: boolean) =>
    render(
      <MemoryRouter initialEntries={["/help"]}>
        <PublicHeaderPage title="Help center" bottomPaddingClassName="pb-8" phoneAppChrome={phoneAppChrome}><p>Body</p></PublicHeaderPage>
      </MemoryRouter>,
    );

  it("FTU-0939: a signed-out phone visitor on Help, Support, Safety and Legal can join or log in; members and desktop see nothing new", () => {
    mountPage(true);
    expect(screen.getByText("New to Louisiana Helpr?")).toBeTruthy();
    const card = document.querySelector("[data-guest-join-card]") as HTMLElement;
    expect(within(card).getByRole("link", { name: "Join free" }).getAttribute("href")).toBe("/signup?redirect=%2Fhelp");
    expect(within(card).getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/login?redirect=%2Fhelp");
    // Q3-17 review: "Log in" also sits on the title row, so the visitor needn't scroll to the bottom for it.
    const header = screen.getByTestId("page-header");
    const headerLogin = within(header).getByRole("link", { name: "Log in" });
    expect(headerLogin.getAttribute("href")).toBe("/login?redirect=%2Fhelp");
    expect(headerLogin.className).toContain("min-h-11");
    cleanup();
    mountPage(false);
    expect(screen.queryByText("New to Louisiana Helpr?")).toBeNull();
    expect(screen.queryByRole("link", { name: "Log in" })).toBeNull();
    cleanup();
    state.user = { id: "u-1" };
    mountPage(true);
    expect(screen.queryByText("New to Louisiana Helpr?")).toBeNull();
    expect(screen.queryByRole("link", { name: "Log in" })).toBeNull();
    cleanup();
    state.user = null;
    state.desktop = true;
    mountPage(true);
    expect(screen.queryByText("New to Louisiana Helpr?")).toBeNull();
    expect(screen.queryByRole("link", { name: "Log in" })).toBeNull();
    cleanup();
    state.desktop = false;
    // /sms-opt-in already offers "New here? Join free" in its body (V-651), so it leaves the closing card off.
    render(
      <MemoryRouter initialEntries={["/sms-opt-in"]}>
        <PublicHeaderPage title="Text alerts" bottomPaddingClassName="pb-8" phoneAppChrome hideGuestJoinCard><p>Body</p></PublicHeaderPage>
      </MemoryRouter>,
    );
    expect(screen.queryByText("New to Louisiana Helpr?")).toBeNull();
    expect(within(screen.getByTestId("page-header")).getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/login?redirect=%2Fsms-opt-in");
    expect(blankComments(readFileSync("src/pages/info/SmsOptIn.tsx", "utf8"))).toContain(" bottomPaddingClassName=\"pb-8\" hideGuestJoinCard>");
    bothLanguages(["pub.guestJoin.lead", "pub.guestJoin.join", "pub.guestJoin.login"]);
    // The Help center links the other public pages above Contact support.
    const src = blankComments(readFileSync("src/pages/info/HelpCenter.tsx", "utf8"));
    for (const to of ["/safety", "/fees", "/rules", "/terms", "/privacy"]) expect(src).toContain(`["${to}", "fd.help.link`);
    expect(src.indexOf("data-help-page-links")).toBeLessThan(src.indexOf("<PolicyFooter cta />"));
    expect(src.indexOf("data-help-page-links")).toBeGreaterThan(0);
    bothLanguages(["fd.help.morePages", "fd.help.linkSafety", "fd.help.linkFees", "fd.help.linkRules", "fd.help.linkTerms", "fd.help.linkPrivacy"]);
  });

  it("FTU-0939: Help answers that name Fees, the community rules or Settings link there (Settings for members only)", async () => {
    // Every listed question still exists, so no link silently drops off.
    expect(HELP_ANSWER_LINK_QUESTIONS.length).toBeGreaterThan(5);
    expect(HELP_ANSWER_LINKS.size).toBe(HELP_ANSWER_LINK_QUESTIONS.length);
    const tos = [...HELP_ANSWER_LINKS.values()].flat().map((l) => l.to);
    for (const to of ["/fees", "/rules", "/profile?tab=settings", "/profile?tab=security"]) expect(tos).toContain(to);
    bothLanguages(["fd.help.ans.fees", "fd.help.ans.rules", "fd.help.ans.settings", "fd.help.ans.security"]);
    for (const l of [...HELP_ANSWER_LINKS.values()].flat()) expect(en[l.key], l.key).toBe(l.en);

    // The answer draws its links, each a 44px tap target.
    render(
      <MemoryRouter>
        <FaqRow q="What does it cost?" a="The full list is on our Fees page." defaultOpen links={[{ to: "/fees", key: "fd.help.ans.fees", en: "See every fee" }]} />
      </MemoryRouter>,
    );
    const fees = screen.getByRole("link", { name: "See every fee" });
    expect(fees.getAttribute("href")).toBe("/fees");
    expect(fees.className).toContain("min-h-11");
    cleanup();

    // A guest gets Fees and rules, never a Settings link; a member gets Settings too.
    const costAnchor = helpQuestionAnchor("Getting Started", FAQ_SECTIONS.find((x) => x.topic === "Getting Started")!.items.findIndex((i) => i.q === "What does it cost?"));
    const deleteAnchor = helpQuestionAnchor("Account & Settings", FAQ_SECTIONS.find((x) => x.topic === "Account & Settings")!.items.findIndex((i) => i.q === "Can I delete my account?"));
    const guest = renderHook(() => useHelpAnswerLinks()).result.current;
    expect(guest(costAnchor)?.map((l) => l.to)).toEqual(["/fees"]);
    expect(guest(deleteAnchor)).toBeUndefined();
    state.user = { id: "u-1" };
    const member = renderHook(() => useHelpAnswerLinks()).result.current;
    expect(member(deleteAnchor)?.map((l) => l.to)).toEqual(["/profile?tab=settings"]);
    state.user = null;

    // The Help center itself: the question the URL names opens with its link under the answer.
    window.location.hash = `#${costAnchor}`;
    render(<MemoryRouter initialEntries={["/help"]}><HelpCenter /></MemoryRouter>);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    const row = document.getElementById(costAnchor) as HTMLElement;
    expect(within(row).getByRole("link", { name: "See every fee" }).getAttribute("href")).toBe("/fees");
    window.location.hash = "";
  });

  it("FTU-0923: the Safety page says what to do: meeting safely, the SOS button, scams, 911, report and block, with links", () => {
    render(<MemoryRouter><Safety /></MemoryRouter>);
    const tips = document.querySelector("[data-safety-tips]") as HTMLElement;
    expect(tips.querySelectorAll("li").length).toBeGreaterThan(5);
    expect(tips.textContent).toMatch(/SOS button/);
    expect(tips.textContent).toMatch(/Venmo, Cash App, Zelle/);
    expect(tips.textContent).toMatch(/Block user/);
    expect(screen.getByRole("link", { name: "Call 911" }).getAttribute("href")).toBe("tel:911");
    expect(screen.getByRole("link", { name: "Community rules" }).getAttribute("href")).toBe("/rules");
    expect(screen.getByRole("link", { name: "Help center" }).getAttribute("href")).toBe("/help");
    expect(screen.getByRole("link", { name: "Contact support" }).getAttribute("href")).toBe("/support?topic=report_someone");
    bothLanguages(["safety.beforeHire", "safety.atHome", "safety.meetSafe", "safety.scams", "safety.reportBlock", "safety.danger", "safety.call911", "safety.moreHelp", "safety.rulesLink", "safety.helpLink", "safety.supportLink"]);
    // Copy rules: no em dashes in the new words.
    for (const k of Object.keys(enPublic).filter((k) => k.startsWith("safety."))) expect(en[k]).not.toContain("—");
  });
});

function mountTown(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/hire/:service/:town" element={<HireTownPage />} /></Routes>
    </MemoryRouter>,
  );
}

describe("Q3-17: the town pages", () => {
  it("V-156: two labelled groups, nearby towns only (no Baton Rouge from New Iberia), short chips", () => {
    mountTown("/hire/cleaning/new-iberia");
    expect(screen.getByRole("heading", { name: "Cleaning in nearby towns" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Other help in New Iberia" })).toBeTruthy();
    const towns = [...document.querySelectorAll('[data-town-more="towns"] a')].map((a) => a.textContent);
    expect(towns).toEqual(["Lafayette", "Delcambre", "Abbeville"]);
    const services = [...document.querySelectorAll('[data-town-more="services"] a')];
    expect(services.length).toBeGreaterThan(5);
    expect(services.map((a) => a.textContent)).toContain("Yard work");
    expect(services[0].getAttribute("aria-label")).toMatch(/ in New Iberia$/);
    cleanup();
    mountTown("/hire/cleaning/baton-rouge");
    expect(document.querySelector('[data-town-more="towns"]')).toBeNull();
    expect(screen.getByRole("heading", { name: "Other help in Baton Rouge" })).toBeTruthy();
    bothLanguages(["pub.town.nearTowns", "pub.town.otherHelp"]);
  });
});

describe("Q3-17: /sms-opt-in", () => {
  it("V-649 V-650 FTU-0940 FTU-1550: says what the texts are for and cost, names the You tab, and tells of the one-time pop-up", () => {
    render(<MemoryRouter><SmsOptInBody /></MemoryRouter>);
    const body = document.body.textContent ?? "";
    expect(screen.getByText(/^Get a text when a neighbor messages you/).textContent).toMatch(/We don’t charge for texts\..*Reply STOP/);
    expect(body).not.toMatch(/Profile, Notifications, Text alerts/);
    expect(body.match(/You › Notifications › Text alerts/g)?.length).toBe(3);
    const popup = document.querySelector("[data-sms-opt-in-popup]")!.textContent!;
    expect(popup).toContain(SMS_PHONE_PROMPT_TITLE);
    expect(popup).toContain(SMS_TEXTS_PROMPT_TITLE);
    expect(popup).toContain("turns nothing on");
    bothLanguages(["pub.sms.what", "pub.sms.popup"]);
  });

  it("V-651 FTU-1550: a guest's button says it logs them in, with a Join free link; a member's goes straight to the box", () => {
    render(<MemoryRouter><SmsOptInBody /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Log in to turn on text alerts" }).getAttribute("href")).toBe(SMS_OPT_IN_ACTION_HREF);
    expect(screen.getByRole("link", { name: "Join free" }).getAttribute("href")).toBe("/signup?redirect=%2Fprofile%3Ftab%3Dnotifications");
    expect(SMS_OPT_IN_JOIN_HREF).toBe("/signup?redirect=%2Fprofile%3Ftab%3Dnotifications");
    cleanup();
    render(<MemoryRouter><SmsOptInBody signedIn /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Turn on text alerts" }).getAttribute("href")).toBe("/profile?tab=notifications");
    expect(screen.queryByRole("link", { name: "Join free" })).toBeNull();
    bothLanguages(["pub.sms.loginButton", "pub.sms.newHere", "pub.sms.joinFree"]);
  });
});
