/**
 * Fix queue 12-3, Q3-17 (help, legal and info pages: Support, NotFound, SMS opt-in, Safety, the town pages, Help center).
 * One test per finding, named by its id (First-time user audit 1203). Merged repeats share their lead's test.
 *
 * @mutate src/pages/info/SupportAi.tsx | const AI_TOPICS: readonly string[] = ["message", "declutter_order", "job", "payments"]; | const AI_TOPICS: readonly string[] = ["message", "declutter_order", "job", "payments", "other"];
 * @mutate src/pages/info/SupportAi.tsx |         {wl("fd.sup.ai.notSent", "Your message hasn’t been sent yet.")} |
 * @mutate src/components/support/SupportForm.tsx |           placeholder={wl("fd.sup.subjectPh", "A few words, like: My payout hasn’t arrived")} // V-645: what goes here, not the topic again |
 * @mutate src/components/support/supportDraft.ts |   return draft.subject.trim() \|\| (findSupportTopic(draft.topic)?.label ?? ""); |   return draft.subject.trim();
 * @mutate src/components/support/SupportForm.tsx | {wl("fd.sup.subjectOptional", "Subject (optional)")} | {wl("fd.sup.subject", "Subject")} *
 * @mutate src/pages/info/NotFound.tsx |   const guestPhone = knownGuest && !isWebDesktop; |   const guestPhone = false;
 * @mutate src/pages/info/NotFound.tsx |   const knownGuest = isReady && !user; |   const knownGuest = !user;
 * @mutate src/pages/info/SmsOptIn.tsx | <SmsOptInBody signedIn={!!user} authReady={isReady} /> | <SmsOptInBody signedIn={!!user} />
 * @mutate src/pages/info/SmsOptInBody.tsx |         {!authReady ? ( |         {false ? (
 * @mutate src/pages/info/NotFound.tsx |               <Link to="/help" className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4" style={{ color: "hsl(var(--bark))" }} data-not-found-help="">{w("pub.nf.helpLink", "Help")}</Link> |
 * @mutate src/components/marketing/PublicHeaderPage.tsx |           {guestJoin && phoneAppChrome && !hideGuestJoinCard && <GuestJoinCard />} |
 * @mutate src/components/marketing/PublicHeaderPage.tsx |           {guestJoin && phoneAppChrome && !hideGuestJoinCard && <GuestJoinCard />} |           {phoneAppChrome && !hideGuestJoinCard && <GuestJoinCard />}
 * @mutate src/components/marketing/PublicHeaderPage.tsx |   const actions = guestJoin && phoneAppChrome && !isWebDesktop ? <> |   const actions = phoneAppChrome && !isWebDesktop ? <>
 * @mutate src/pages/info/Safety.tsx | <PublicHeaderPage phoneAppChrome guestJoin title={t("safety.title")} | <PublicHeaderPage phoneAppChrome title={t("safety.title")}
 * @mutate src/components/marketing/PublicHeaderPage.tsx |       titleActions={actions} |       titleActions={titleActions}
 * @mutate src/pages/info/SmsOptIn.tsx | bottomPaddingClassName="pb-8" hideGuestJoinCard headerWrapperClassName | bottomPaddingClassName="pb-8" headerWrapperClassName
 * @mutate src/components/marketing/FaqRow.tsx |           {links && links.length > 0 && ( |           {false && links && (
 * @mutate src/pages/info/HelpCenter.tsx |  links={answerLinks(anchor, item.a)} /> |  />
 * @mutate src/pages/info/helpCenter/helpAnswerLinks.ts |     const links = all.filter((l, i) => (!l.membersOnly \|\| !!user) && all.findIndex((x) => x.to === l.to) === i); |     const links = all.filter((l, i) => all.findIndex((x) => x.to === l.to) === i);
 * @mutate src/pages/info/Safety.tsx |           <a href="tel:911" className="underline underline-offset-2">{t("safety.call911")}</a> |
 * @mutate src/pages/info/HireTownPage.tsx |   return TOWN_PAGE_TOWNS.filter((t) => t.slug !== town.slug && ACADIANA_TOWNS.includes(t.slug) === inAcadiana); |   return TOWN_PAGE_TOWNS.filter((t) => t.slug !== town.slug);
 * @mutate src/pages/info/SmsOptInBody.tsx |         Text alerts are optional. Turn them on in You › Notifications › Text alerts. |         Text alerts are optional. Turn them on in Profile, Notifications, Text alerts.
 * @mutate src/pages/info/SmsOptInBody.tsx |               <Link to={SMS_OPT_IN_JOIN_HREF} | <Link to="/login"
 * @mutate src/pages/info/HireTownPage.tsx |           <TownHelprs skill={skillChipLabel(service.category as JobCategory)} town={town.name} onListed={setListed} /> |
 * @mutate src/pages/info/hireTown/TownHelprs.tsx |   if (helprs.length === 0) { |   if (helprs.length < 0) {
 * @mutate src/pages/info/hireTown/TownHelprs.tsx | onListed?.(d.helprs.length); |
 * @mutate src/pages/info/HireTownPage.tsx |         {service.category === "yard_work" && <TownPhoto />} |         <TownPhoto />
 * @mutate src/pages/info/hireTown/TownPhoto.tsx |         loading="lazy" |
 * @mutate src/pages/info/Index.tsx |         <LandingQuestions /> |
 * @mutate src/pages/info/Index.tsx |   mainEntity: LANDING_FAQ.map( |   mainEntity: [].map(
 * @mutate src/components/Footer.tsx |                 {w("footer.hireLocal", "Hire local help")} |                 {w("footer.findHelpr", "Find a Helpr")}
 * @mutate src/components/Navbar.tsx | {wordInLang("footer.hireLocal", "Hire local help")} | {wordInLang("footer.findHelpr", "Find a Helpr")}
 */
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";

const state = vi.hoisted(() => ({
  user: null as null | { id: string },
  ready: true,
  desktop: false,
  aiOn: false,
  invokes: [] as Array<{ name: string; body: Record<string, unknown> }>,
  rpcs: [] as Array<{ name: string; args: Record<string, unknown> }>,
  helprs: [] as Array<Record<string, unknown>>,
}));

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (key: string) => key === "ai_support_answers" && state.aiOn }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: state.user, isReady: state.ready }) }));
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
    // V-154: the town page's Helprs read (find_helprs, then get_public_profile_stats for the cards shown).
    rpc: (name: string, args: Record<string, unknown>) => {
      state.rpcs.push({ name, args });
      if (name === "find_helprs") return Promise.resolve({ data: state.helprs, error: null });
      if (name === "get_public_profile_stats") {
        const ids = args.p_user_ids as string[];
        return Promise.resolve({ data: ids.map((id, i) => ({ user_id: id, review_count: i === 0 ? 4 : 0, avg_rating: i === 0 ? 4.75 : null, completed_jobs_as_helper: 0 })), error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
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
import SmsOptInPage from "@/pages/info/SmsOptIn";
import { SMS_PHONE_PROMPT_TITLE, SMS_TEXTS_PROMPT_TITLE } from "@/components/notificationPreferences/SmsPhonePrompt";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { esFrontDoor } from "@/lib/i18n/esFrontDoor";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { enLanding } from "@/lib/i18n/enLanding";
import { esLanding } from "@/lib/i18n/esLanding";
import LandingQuestions from "@/components/landing/LandingQuestions";
import { LANDING_FAQ } from "@/components/landing/landingFaq";

const names = () => state.invokes.map((i) => i.name);
const en = { ...enFrontDoor, ...enPublic, ...enLanding } as Record<string, string>;
const es = { ...esFrontDoor, ...esPublic, ...esLanding } as Record<string, string>;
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
  state.ready = true;
  state.desktop = false;
  state.aiOn = false;
  state.invokes = [];
  state.rpcs = [];
  state.helprs = [];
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

  it("V-645: Subject is optional with an example; a blank one sends the chosen topic's name, not a second required question", async () => {
    render(<MemoryRouter initialEntries={["/support?topic=payments"]}><Support /></MemoryRouter>);
    const subject = screen.getByLabelText("Subject (optional)") as HTMLInputElement;
    expect(subject.placeholder).toBe("A few words, like: My payout hasn’t arrived");
    expect(subject.value).toBe("");
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Remy Broussard" } });
    fireEvent.change(screen.getByLabelText(/your email/i), { target: { value: "remy@cajunmail.com" } });
    fireEvent.change(document.querySelector("#support-message") as HTMLTextAreaElement, { target: { value: "My payout from last week still hasn't shown up." } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    await waitFor(() => expect(names()).toContain("contact-support"));
    const sent = state.invokes.find((i) => i.name === "contact-support")!.body;
    expect(sent.topic).toBe("payments");
    expect(sent.subject).toBe("Payments or payouts");
    // A typed subject still goes as typed.
    cleanup();
    state.invokes.length = 0;
    render(<MemoryRouter initialEntries={["/support?topic=payments"]}><Support /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Remy Broussard" } });
    fireEvent.change(screen.getByLabelText(/your email/i), { target: { value: "remy@cajunmail.com" } });
    fireEvent.change(screen.getByLabelText("Subject (optional)"), { target: { value: "Payout late" } });
    fireEvent.change(document.querySelector("#support-message") as HTMLTextAreaElement, { target: { value: "My payout from last week still hasn't shown up." } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    await waitFor(() => expect(names()).toContain("contact-support"));
    expect(state.invokes.find((i) => i.name === "contact-support")!.body.subject).toBe("Payout late");
    bothLanguages(["fd.sup.subjectPh", "fd.sup.subjectOptional"]);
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
  it("FTU-1122 FTU-1616 FTU-1135 FTU-1559: a signed-out phone visitor gets the guest top row, a line saying what the site is, and a Help link", async () => {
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

  it("FTU-1122 (review): while auth is still loading, nobody sees the guest row or the guest explainer", async () => {
    state.ready = false;
    mountNotFound();
    expect(screen.getByRole("link", { name: "Help" })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("top-bar-guest")).toBeNull();
    expect(document.querySelector("[data-not-found-guest-bar]")).toBeNull();
    expect(screen.queryByText(/^Louisiana Helpr: /)).toBeNull();
  });
});

describe("Q3-17: the in-app-look public pages", () => {
  const mountPage = (phoneAppChrome: boolean) =>
    render(
      <MemoryRouter initialEntries={["/help"]}>
        <PublicHeaderPage title="Help center" bottomPaddingClassName="pb-8" phoneAppChrome={phoneAppChrome} guestJoin><p>Body</p></PublicHeaderPage>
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
        <PublicHeaderPage title="Text alerts" bottomPaddingClassName="pb-8" phoneAppChrome guestJoin hideGuestJoinCard><p>Body</p></PublicHeaderPage>
      </MemoryRouter>,
    );
    expect(screen.queryByText("New to Louisiana Helpr?")).toBeNull();
    expect(within(screen.getByTestId("page-header")).getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/login?redirect=%2Fsms-opt-in");
    expect(blankComments(readFileSync("src/pages/info/SmsOptIn.tsx", "utf8"))).toContain(" bottomPaddingClassName=\"pb-8\" hideGuestJoinCard ");
    cleanup();
    // Q3-17 review: opt-in. A phoneAppChrome page without guestJoin (the guest job page) gets neither.
    render(
      <MemoryRouter initialEntries={["/jobs/abc"]}>
        <PublicHeaderPage title="Move a sofa" bottomPaddingClassName="pb-8" phoneAppChrome><p>Body</p></PublicHeaderPage>
      </MemoryRouter>,
    );
    expect(document.querySelector("[data-guest-join-card]")).toBeNull();
    expect(document.querySelector("[data-guest-header-login]")).toBeNull();
    for (const f of ["HelpCenter", "Support", "Safety", "Fees", "Legal", "LegalFullText", "SmsOptIn"]) {
      expect(blankComments(readFileSync(`src/pages/info/${f}.tsx`, "utf8")), f).toContain("<PublicHeaderPage phoneAppChrome guestJoin ");
    }
    expect(blankComments(readFileSync("src/pages/jobs/JobDetail.tsx", "utf8"))).not.toMatch(/\bguestJoin\b/);
    bothLanguages(["pub.guestJoin.lead", "pub.guestJoin.join", "pub.guestCard.logIn"]);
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
    expect(body.match(/You › Notifications › Text alerts/g)?.length).toBe(2); // V-656 (vis-08): the "What you’ll see" paragraph no longer repeats the path the steps give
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

  it("V-651 (review): the page shows neither button while auth is loading, then the member's once it settles", () => {
    state.user = { id: "u-1" };
    state.ready = false;
    const { rerender } = render(<MemoryRouter><SmsOptInPage /></MemoryRouter>);
    expect(screen.queryByRole("link", { name: "Log in to turn on text alerts" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Join free" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Turn on text alerts" })).toBeNull();
    state.ready = true;
    rerender(<MemoryRouter><SmsOptInPage /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Turn on text alerts" }).getAttribute("href")).toBe("/profile?tab=notifications");
    expect(screen.queryByRole("link", { name: "Log in to turn on text alerts" })).toBeNull();
  });
});

describe("Q3-17: the town pages show real Helprs", () => {
  const helpr = (n: number, verified: boolean) => ({
    user_id: `u${n}`, full_name: `Helpr${n} L.`, avatar_url: null, skills: "Cleaning", town: "New Iberia", parish: "Iberia", is_id_verified: verified,
  });

  it("V-154: under the buttons, how many Helprs in the town do the work, three cards (photo, name, town, ID verified, rating) and See all", async () => {
    state.helprs = [helpr(1, true), helpr(2, false), helpr(3, false), helpr(4, false)];
    mountTown("/hire/cleaning/new-iberia");
    const heading = await screen.findByRole("heading", { name: "4 Helprs in New Iberia do this work" });
    expect(state.rpcs[0]).toEqual({ name: "find_helprs", args: { p_skill: "Cleaning", p_town: "New Iberia", p_limit: 30 } });
    // Ratings are read for the three cards shown only.
    await waitFor(() => expect(state.rpcs[1]?.args.p_user_ids).toEqual(["u1", "u2", "u3"]));
    const block = heading.closest("[data-town-helprs-list]")!;
    // SPQ-12 (2026-12-28): under How it works. It comes about two seconds late on a slow phone, and above it pushed what
    // the reader was reading off the screen (layout shift 0.12).
    // @mutate src/pages/info/HireTownPage.tsx |         <section aria-labelledby="town-how" className="space-y-3"> |         <TownHelprs skill={skillChipLabel(service.category as JobCategory)} town={town.name} /><section aria-labelledby="town-how" className="space-y-3">
    const ctas = document.querySelector("[data-town-ctas]")!;
    expect(ctas.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.getElementById("town-how")!.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const cards = [...block.querySelectorAll("[data-town-helpr-card]")];
    expect(cards).toHaveLength(3);
    expect(cards[0].textContent).toContain("Helpr1 L.");
    expect(cards[0].textContent).toContain("New Iberia");
    expect(cards[0].textContent).toContain("ID verified");
    expect(cards[0].textContent).toContain("4.8 (4 reviews)");
    expect(cards[1].textContent).toContain("New");
    expect(cards[1].textContent).not.toContain("ID verified");
    expect(cards[0].querySelector("a")!.getAttribute("href")).toMatch(/u1/);
    expect(within(block as HTMLElement).getByRole("link", { name: "See all" }).getAttribute("href")).toBe("/helprs?skill=Cleaning&town=New%20Iberia");
    bothLanguages(["pub.town.helprsCount", "pub.town.helprsOne", "pub.town.helprsAll", "pub.town.helprNew"]);
  });

  it("PUB-06 (audit 12-27): with nobody listed for the work, it says so in words (never a 0), and no button opens an empty list", async () => {
    state.helprs = [];
    mountTown("/hire/cleaning/delcambre");
    const none = (await screen.findByRole("heading", { name: "No Helprs in Delcambre list this work yet" })).closest("[data-town-no-helprs]") as HTMLElement;
    expect(none.textContent).toContain("You can still post the job. Helprs from other towns can see it and apply.");
    expect(within(none).getByRole("link", { name: "Add your skills" }).getAttribute("href")).toBe("/profile?tab=profile&focus=skills");
    expect(none.textContent).not.toMatch(/\b0\b/);
    expect(screen.queryByRole("link", { name: "See Helprs in Delcambre" })).toBeNull();
    expect(document.querySelector("[data-town-helprs]")!.getAttribute("href")).toBe("/helprs");
    bothLanguages(["pub.town.noneTitle", "pub.town.noneBody", "pub.town.noneFirst", "pub.town.intro"]);
    expect(document.querySelector("[data-town-helprs-list]")).toBeNull();
    expect(screen.getByRole("heading", { name: "Other help in Delcambre" })).toBeTruthy();
  });
});

describe("Q3-17: the town pages show a real photo", () => {
  it("V-154: one real photo at the top (the landing's finished job), lazy with its size set, alt text in both languages, even at zero Helprs; PUB-20: on the yard work pages only", async () => {
    state.helprs = [];
    mountTown("/hire/pet-care/baton-rouge");
    expect(document.querySelector("[data-town-page]")).toBeTruthy();
    expect(document.querySelector("[data-town-photo]")).toBeNull();
    cleanup();
    mountTown("/hire/yard-work/abbeville");
    const fig = document.querySelector("[data-town-photo]") as HTMLElement;
    expect(fig).toBeTruthy();
    // At the top of the page column, before the intro and the buttons.
    const column = document.querySelector("[data-town-page]")!;
    expect(column.firstElementChild).toBe(fig);
    const img = within(fig).getByRole("img", { name: "A freshly mowed yard in New Iberia" }) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("/landing/new-iberia-yard.jpg");
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("width")).toBe("72");
    expect(img.getAttribute("height")).toBe("72");
    expect(fig.textContent).toContain("Mowed 2 yards in New Iberia");
    await waitFor(() => expect(state.rpcs.map((r) => r.name)).toContain("find_helprs"));
    expect(document.querySelector("[data-town-helprs-list]")).toBeNull();
    expect(document.querySelector("[data-town-photo]")).toBeTruthy();
    bothLanguages(["landing.proof.photoAlt", "landing.proof.yards", "landing.proof.doneOn"]);
  });
});

describe("Q3-17: the landing's questions", () => {
  it("FTU-0047: the newcomer questions are on the page, not only in the hidden FAQ markup, from the one list the markup reads", async () => {
    render(<MemoryRouter><LandingQuestions /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Questions" })).toBeTruthy();
    expect(LANDING_FAQ).toHaveLength(3);
    for (const f of LANDING_FAQ) {
      const q = screen.getByRole("button", { name: f.q });
      fireEvent.click(q);
      expect(await screen.findByText(f.a)).toBeTruthy();
      expect(en[f.qKey]).toBe(f.q);
      expect(en[f.aKey]).toBe(f.a);
    }
    expect(screen.getByRole("link", { name: "More answers in the Help center" }).getAttribute("href")).toBe("/help");
    // The cost answer says posting and listing are free and fees show before paying (the money band's facts).
    expect(LANDING_FAQ[2].a).toMatch(/posting a job or listing an item/);
    // Index.tsx draws the block between How it works and the join block, and its FAQPage markup is built from LANDING_FAQ.
    const index = blankComments(readFileSync("src/pages/info/Index.tsx", "utf8"));
    expect(index).toMatch(/<HowItWorksSection \/>\s*<Suspense fallback=\{null\}>\s*<LandingQuestions \/>\s*<\/Suspense>\s*<TrustAndJoin \/>/);
    expect(index).toContain("mainEntity: LANDING_FAQ.map(");
    expect(index).not.toContain("What is Helpr?");
    expect(index).toMatch(/optionalLazy\(\(\) => import\("@\/components\/landing\/LandingQuestions"\)/);
    bothLanguages(["landing.faq.title", "landing.faq.more", ...LANDING_FAQ.flatMap((f) => [f.qKey, f.aKey])]);
  });
});

describe("Q3-17: the footer and top bar words", () => {
  it("V-647: the footer says in plain words what the sections are, and the directory link says Hire local help", () => {
    const footer = blankComments(readFileSync("src/components/Footer.tsx", "utf8"));
    expect(footer).toContain('w("footer.whatWeDo", "Hire local help, find work, or buy and sell used things.")');
    expect(footer).toContain('w("footer.whatWeDoShops", "Hire local help, find work, buy and sell used things, or shop local stores.")');
    const helprsLink = footer.slice(footer.indexOf('<Link to="/helprs" className={FOOTER_LINK}>'));
    expect(helprsLink.slice(0, helprsLink.indexOf("</Link>"))).toContain('{w("footer.hireLocal", "Hire local help")}');
    expect(footer).not.toContain('"Find a Helpr"');
    const nav = blankComments(readFileSync("src/components/Navbar.tsx", "utf8"));
    expect(nav).toContain('<Link to="/helprs" data-testid="nav-find-helpr">{wordInLang("footer.hireLocal", "Hire local help")}</Link>');
    bothLanguages(["footer.whatWeDo", "footer.whatWeDoShops", "footer.hireLocal"]);
  });
});
