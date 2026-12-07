/**
 * Fix queue 12-3, Q3-17 (help, legal and info pages: Support, NotFound, SMS opt-in, Safety, the town pages, Help center).
 * One test per finding, named by its id (First-time user audit 1203). Merged repeats share their lead's test.
 *
 * @mutate src/pages/info/SupportAi.tsx | const AI_TOPICS: readonly string[] = ["message", "declutter_order", "job", "payments", "other"]; | const AI_TOPICS: readonly string[] = ["message", "declutter_order", "job", "payments", "other", "report", "suggestion"];
 * @mutate src/pages/info/SupportAi.tsx |         {wl("fd.sup.ai.notSent", "Your message hasn’t been sent yet.")} |
 * @mutate src/pages/info/Support.tsx |                     placeholder={wl("fd.sup.subjectPh", "A few words, like: My payout hasn’t arrived")} // V-645: what goes here, not the topic again |
 * @mutate src/pages/info/NotFound.tsx |   const guestPhone = !user && !isWebDesktop; |   const guestPhone = false;
 * @mutate src/pages/info/NotFound.tsx |               <Link to="/help" className="inline-flex min-h-11 items-center px-2" style={{ color: "hsl(var(--bark))" }} data-not-found-help="">{w("pub.nf.helpLink", "Help")}</Link> |
 * @mutate src/components/marketing/PublicHeaderPage.tsx |           {phoneAppChrome && <GuestJoinCard />} |
 * @mutate src/pages/info/Safety.tsx |           <a href="tel:911" className="underline underline-offset-2">{t("safety.call911")}</a> |
 * @mutate src/pages/info/HireTownPage.tsx |   return TOWN_PAGE_TOWNS.filter((t) => t.slug !== town.slug && ACADIANA_TOWNS.includes(t.slug) === inAcadiana); |   return TOWN_PAGE_TOWNS.filter((t) => t.slug !== town.slug);
 * @mutate src/pages/info/SmsOptInBody.tsx |         Text alerts are optional. Turn them on in You › Notifications › Text alerts. |         Text alerts are optional. Turn them on in Profile, Notifications, Text alerts.
 * @mutate src/pages/info/SmsOptInBody.tsx |               <Link to={SMS_OPT_IN_JOIN_HREF} | <Link to="/login"
 */
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
vi.mock("@/lib/useIdCheckOnForViewer", () => ({ useIdCheckOnForViewer: () => true }));
vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({ underAge: false, explain: () => {}, gate: () => () => {}, gatedProps: () => ({}) }),
}));
vi.mock("@/components/PageHeader", () => ({ default: ({ title }: { title: string }) => <h1>{title}</h1> }));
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
    for (const t of ["report_someone", "report", "suggestion", "login"]) expect(skipsAiCheck(t, ""), t).toBe(true);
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
    expect(screen.getByRole("link", { name: "Join free" }).getAttribute("href")).toBe("/signup?redirect=%2Fhelp");
    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/login?redirect=%2Fhelp");
    cleanup();
    mountPage(false);
    expect(screen.queryByText("New to Louisiana Helpr?")).toBeNull();
    cleanup();
    state.user = { id: "u-1" };
    mountPage(true);
    expect(screen.queryByText("New to Louisiana Helpr?")).toBeNull();
    cleanup();
    state.user = null;
    state.desktop = true;
    mountPage(true);
    expect(screen.queryByText("New to Louisiana Helpr?")).toBeNull();
    bothLanguages(["pub.guestJoin.lead", "pub.guestJoin.join", "pub.guestJoin.login"]);
    // The Help center links the other public pages above Contact support.
    const src = blankComments(readFileSync("src/pages/info/HelpCenter.tsx", "utf8"));
    for (const to of ["/safety", "/fees", "/rules", "/terms", "/privacy"]) expect(src).toContain(`["${to}", "fd.help.link`);
    expect(src.indexOf("data-help-page-links")).toBeLessThan(src.indexOf("<PolicyFooter cta />"));
    expect(src.indexOf("data-help-page-links")).toBeGreaterThan(0);
    bothLanguages(["fd.help.morePages", "fd.help.linkSafety", "fd.help.linkFees", "fd.help.linkRules", "fd.help.linkTerms", "fd.help.linkPrivacy"]);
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
