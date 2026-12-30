/**
 * Fix queue 1203, packet Q3-10 (Help, legal, info pages). Each test names its finding ids.
 *
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |         q: "What is Louisiana Helpr?", |         q: "What is this?",
 * @mutate src/pages/info/HelpCenter.tsx |           {!searching && sections.slice(0, 1).map((s) => renderTopic(s, guest))} |           {null}
 * @mutate src/pages/info/HelpCenter.tsx | sections.slice(0, 1).map((s) => renderTopic(s, guest)) | sections.slice(0, 1).map((s) => renderTopic(s))
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | it can't be disputed, but a one-Helpr job is still covered by the Helpr Guarantee | it's final and can't be disputed, and nothing covers it
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |         q: "What is the Helpr Guarantee?", |         q: "What is the promise?",
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | title: "Something I bought never arrived", | title: "My item never came",
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |         q: "I forgot my password", |         q: "Password",
 * @mutate src/pages/info/support/SupportFormParts.tsx | {selectedTopic?.key === "login" && ( | {false && (
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | q: "What does Louisiana Helpr charge?", | q: "What fees does Helpr charge?",
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |         q: "How do I use a gift card?", |         q: "Gift?",
 * @mutate src/pages/info/HelpCenter.tsx |   const open = searching \|\| (manualOpen ?? defaultOpen) \|\| (targeted && !dismissed); |   const open = searching \|\| (manualOpen ?? false) \|\| (targeted && !dismissed);
 * @mutate src/pages/info/HelpCenter.tsx |   const guest = !user && (isReady \|\| !hadSessionOnThisBrowser()); |   const guest = !user;
 * @mutate src/pages/info/legal/CommunitySection.tsx | <FixTimeline /></>, | <>If something’s wrong, request a revision first → file a dispute → admin decides. Each step has a 72-hour window.</></>,
 * @mutate supabase/functions/_shared/escrowTiming.ts | export const REVISION_AND_DISPUTE_WINDOW_HOURS = 72; | export const REVISION_AND_DISPUTE_WINDOW_HOURS = 48;
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | Ask for a change and the Helpr has ${REVISION_AND_DISPUTE_WINDOW_HOURS} hours to fix it | The Helpr gets time to fix it
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |         q: "How do I find work?", |         q: "Earning?",
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |         q: "Is it safe?", |         q: "Safety?",
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | ${helpIdOn() ? " We check each person's ID once | ${false ? " We check each person's ID once
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |         q: "I came from a Facebook giveaway post. What is this site?", |         q: "Giveaway?",
 * @mutate src/pages/info/legal/CommunitySection.tsx | <strong className="font-semibold">If you do the work:</strong> | <strong className="font-semibold">Helprs:</strong>
 * @mutate src/pages/info/legal/CommunitySection.tsx | paying outside the app, and pretending to be someone else go straight to our team. | off-platform payments, and identity fraud skip the ladder and go straight to an admin.
 * @mutate src/components/marketing/FaqRow.tsx |                 <AnswerText text={part} /> |                 {part}
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import HelpCenter, { HELP_INTRO } from "@/pages/info/HelpCenter";
import { COMMON_PROBLEMS, DONE_IS_FINAL, FAQ_SECTIONS, TOPICS } from "@/pages/info/helpCenter/helpCenterContent";
import { COMMON_PROBLEMS_ES, FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { SupportTopicField } from "@/pages/info/support/SupportFormParts";
import { GUARANTEE_RULES } from "@/lib/guarantee/rules";
import { CommunityContent, fixTimelineText } from "@/pages/info/legal/CommunitySection";
import { APPROVAL_WINDOW_HOURS, REVISION_AND_DISPUTE_WINDOW_HOURS, STANDARD_PAYOUT_PHRASE } from "../../../supabase/functions/_shared/escrowTiming";
import { identityCheckOn, setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { setHelpIdOn } from "@/pages/info/helpCenter/helpIdViewer";
import FaqRow from "@/components/marketing/FaqRow";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { HAD_SESSION_KEY } from "@/lib/hadSession";

vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/useOnboardingFee", async (orig) => ({ ...(await orig<typeof import("@/hooks/useOnboardingFee")>()), useOnboardingFeeCents: () => 200 }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) } },
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
// V-640: who is looking at /help. Default: a guest whose auth has answered.
const auth = vi.hoisted(() => ({ user: null as { id: string } | null, isReady: true }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => auth }));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.history.replaceState({}, "", "/help");
  auth.user = null;
  auth.isReady = true;
  window.localStorage.removeItem(HAD_SESSION_KEY);
});

const renderHelp = () => render(<MemoryRouter initialEntries={["/help"]}><HelpCenter /></MemoryRouter>);
const gettingStartedPanel = (c: HTMLElement) => c.querySelector("#faq-panel-getting-started");

const section = (topic: string) => FAQ_SECTIONS.find((s) => s.topic === topic)!;
const questions = (topic: string) => section(topic).items.map((i) => i.q);
const answer = (q: string) => FAQ_SECTIONS.flatMap((s) => s.items).find((i) => i.q === q)?.a ?? "";
const allItems = FAQ_SECTIONS.flatMap((s) => s.items);

describe("Q3-10 Help center", () => {
  it("reads a real inventory", () => {
    expect(allItems.length).toBeGreaterThan(30);
    expect(COMMON_PROBLEMS.length).toBeGreaterThan(4);
  });

  it("V-640 FTU-0919: the page says what Louisiana Helpr is, then Getting started, before the problem shortcuts", () => {
    const { container } = render(<MemoryRouter initialEntries={["/help"]}><HelpCenter /></MemoryRouter>);
    const intro = container.querySelector("[data-help-intro]");
    expect(intro?.textContent).toBe(HELP_INTRO);
    expect(HELP_INTRO).toMatch(/^Louisiana Helpr lets you hire a local person for odd jobs/);
    const gettingStarted = container.querySelector("#faq-getting-started");
    const problems = container.querySelector("[data-help-common-problems]");
    expect(gettingStarted).not.toBeNull();
    expect(problems).not.toBeNull();
    // DOCUMENT_POSITION_FOLLOWING (4): the problems come after the intro and after Getting started.
    expect(intro!.compareDocumentPosition(gettingStarted!) & 4).toBe(4);
    expect(gettingStarted!.compareDocumentPosition(problems!) & 4).toBe(4);
    expect(screen.getAllByText(/New to Louisiana Helpr\? Start here\./).length).toBeGreaterThan(0);
  });

  it("V-640: a guest sees Getting started open with no tap; a member's stays closed", () => {
    const guest = renderHelp();
    const panel = gettingStartedPanel(guest.container);
    expect(panel).not.toBeNull();
    expect(panel!.textContent).toContain("What is Louisiana Helpr?");
    const toggle = guest.container.querySelector('[aria-controls="faq-panel-getting-started"]')!;
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    // Only Getting started: every other topic still starts closed.
    expect(guest.container.querySelectorAll('[aria-expanded="true"][aria-controls^="faq-panel-"]').length).toBe(1);
    // A tap still closes it.
    fireEvent.click(toggle);
    expect(gettingStartedPanel(guest.container)).toBeNull();
    guest.unmount();

    auth.user = { id: "member-1" };
    const member = renderHelp();
    expect(member.container.querySelector("#faq-getting-started")).not.toBeNull();
    expect(gettingStartedPanel(member.container)).toBeNull();
    member.unmount();

    // A browser that has held a session waits for auth before opening it, so a member never sees it flash open.
    auth.user = null;
    auth.isReady = false;
    window.localStorage.setItem(HAD_SESSION_KEY, "1");
    const restoring = renderHelp();
    expect(gettingStartedPanel(restoring.container)).toBeNull();
  });

  it("FTU-1529 FTU-0919: Getting started opens with the basics; giveaways and trades live under Declutter", () => {
    const gs = questions("Getting Started");
    expect(gs.slice(0, 5)).toEqual(["What is Louisiana Helpr?", "What's a Helpr?", "How does hiring work?", "How do I find work?", "What is Declutter?"]);
    expect(answer("What is Louisiana Helpr?")).toMatch(/Louisiana-only app .* hire each other .* buy and sell used household things on Declutter/);
    expect(answer("What's a Helpr?")).toMatch(/person who posted it/);
    expect(answer("What is Declutter?")).toMatch(/garage-sale prices/);
    expect(gs).not.toContain("Can I give things away on Declutter?");
    expect(gs).not.toContain("Can I trade on Declutter?");
    expect(questions("Declutter")).toEqual(expect.arrayContaining(["Can I give things away on Declutter?", "Can I trade on Declutter?"]));
    expect(TOPICS.find((t) => t.label === "Declutter")?.desc).toBe("Buy and sell used household things with neighbors: pickup, delivery and refunds.");
    // The Spanish twin moved the same way (same shape is checked by helpCenterContentEs.test.ts).
    expect(FAQ_SECTIONS_ES[0].items[0].q).toBe("¿Qué es Louisiana Helpr?");
  });

  it("FTU-1529: Getting started says how to find work, in the app's real steps (EN + ES)", () => {
    const a = answer("How do I find work?");
    expect(a).toMatch(/^Sign up free, then open Jobs to see jobs near you\./);
    // Owner 11-27 (noAfterFeesAnywhere1127): the pay a job shows is the take-home, never worded "after fees".
    expect(a).toContain("shows the pay you take home, so you know what you get before you apply");
    expect(a).not.toMatch(/after fees/i);
    expect(a).toContain("Tap Apply");
    expect(a).toContain(`you're paid ${STANDARD_PAYOUT_PHRASE}`);
    const es = FAQ_SECTIONS_ES[0].items.find((i) => i.q === "¿Cómo encuentro trabajo?")!.a;
    expect(es).toContain("abra Trabajos");
    expect(es).toContain("Toque Postularme");
    expect(es).toContain("días después de que se aprueba el trabajo");
  });

  it("FTU-0919: Getting started answers Is it safe? (ID clause only while the ID check is on) and the giveaway arrival", () => {
    const was = identityCheckOn();
    try {
      setIdentityCheckOn(false); setHelpIdOn(false);
      const off = answer("Is it safe?");
      expect(off).toMatch(/^Your money is held until you approve the work/);
      expect(off).toContain("report or block anyone");
      expect(off).toContain("louisianahelpr.com/safety");
      expect(off).not.toMatch(/\bID\b/);
      setIdentityCheckOn(true); setHelpIdOn(true);
      expect(answer("Is it safe?")).toContain("We check each person's ID once");
      const esSafe = FAQ_SECTIONS_ES[0].items.find((i) => i.q === "¿Es seguro?")!.a;
      expect(esSafe).toContain("identificación");
      setIdentityCheckOn(false); setHelpIdOn(false);
      expect(FAQ_SECTIONS_ES[0].items.find((i) => i.q === "¿Es seguro?")!.a).not.toContain("identificación");
    } finally {
      setIdentityCheckOn(was); setHelpIdOn(was);
    }
    expect(questions("Getting Started")).toContain("Is it safe?");
    const g = answer("I came from a Facebook giveaway post. What is this site?");
    expect(questions("Getting Started")).toContain("I came from a Facebook giveaway post. What is this site?");
    expect(g).toContain("25 Days of Louisiana Giveaways");
    // NEW-13 (audit 12-25): it ended December 25, so the answer says so and invites nobody to enter.
    expect(g).toContain("The giveaways ended December 25, 2026");
    expect(g).toContain("louisianahelpr.com/25days");
    // Owner 12-01: no rules and no random draw on the website.
    expect(g).not.toMatch(/\brules\b|at random|drawing/i);
    // The written address is a tap to the page.
    const { container } = render(<MemoryRouter><FaqRow q="Is it safe?" a={answer("Is it safe?")} defaultOpen /></MemoryRouter>);
    const link = container.querySelector('a[href="/safety"]');
    expect(link?.textContent).toBe("louisianahelpr.com/safety");
  });

  it("FTU-1533: Help's 'not happy with the work' steps tell the Rules' clocks from the same constants (EN + ES)", () => {
    const r = REVISION_AND_DISPUTE_WINDOW_HOURS;
    expect(r).toBe(72);
    const work = COMMON_PROBLEMS.find((p) => p.id === "dont-like-the-work")!;
    expect(work.steps[1]).toContain(`You have ${APPROVAL_WINDOW_HOURS} hours after the work is marked done to approve it or ask for a change`);
    expect(work.steps[1]).toContain(`Ask for a change and the Helpr has ${r} hours to fix it, then you have ${r} hours to accept the fix or open a dispute.`);
    // The same words the Rules short version uses.
    expect(fixTimelineText(APPROVAL_WINDOW_HOURS, r, GUARANTEE_RULES.claimWindowHours)).toContain(`Ask for a change and the Helpr has ${r} hours to fix it, then you have ${r} hours to accept the fix or open a dispute.`);
    expect(work.steps.join(" ")).not.toContain("gets time to fix it");
    const es = COMMON_PROBLEMS_ES.find((p) => p.id === "dont-like-the-work")!;
    expect(es.steps[1]).toContain(`el Helpr tiene ${r} horas para arreglarlo, y luego usted tiene ${r} horas para aceptar el arreglo o abrir una disputa`);
  });

  it("FTU-0922 FTU-1528 FTU-1533: approval ends the dispute, not the one-Helpr Guarantee, and Help explains the Guarantee", () => {
    const h = GUARANTEE_RULES.claimWindowHours;
    expect(DONE_IS_FINAL).toContain("can't be disputed");
    expect(DONE_IS_FINAL).toContain(`one-Helpr job is still covered by the Helpr Guarantee for ${h} hours`);
    expect(answer("What if there's a dispute?")).toContain(DONE_IS_FINAL);
    expect(allItems.filter((i) => /it's final and can't be disputed/.test(i.a))).toEqual([]);
    const g = answer("What is the Helpr Guarantee?");
    expect(questions("Trust & Safety")).toContain("What is the Helpr Guarantee?");
    expect(g).toContain(`tap Not done right within ${h} hours`);
    expect(g).toContain(`up to ${GUARANTEE_RULES.maxPhotos} photos`);
    expect(g).toContain(`within ${GUARANTEE_RULES.fixWithinDays} days`);
    expect(g).toContain("one-Helpr job");
    expect(g).toContain("once per job");
    const work = COMMON_PROBLEMS.find((p) => p.id === "dont-like-the-work")!;
    expect(work.steps[2]).toContain(`Already approved it? A one-Helpr job is covered by the Helpr Guarantee for ${h} hours`);
    expect(work.steps[2]).toContain("tap Not done right");
    const workEs = COMMON_PROBLEMS_ES.find((p) => p.id === "dont-like-the-work")!;
    expect(workEs.steps[2]).toContain("Garantía Helpr");
    expect(workEs.steps[2]).toContain("No quedó bien");
  });

  it("V-642: the problem shortcuts use plain words", () => {
    const titles = COMMON_PROBLEMS.map((p) => p.title);
    expect(titles).toEqual(expect.arrayContaining(["The person I hired didn't show up", "I'm not happy with the work", "Something I bought never arrived"]));
    expect(titles).not.toContain("My Helpr did not show up");
    expect(titles).not.toContain("My item never came");
    expect(TOPICS[0].desc).toBe("New to Louisiana Helpr? Start here.");
  });

  it("FTU-0946: Account & settings answers the first-day problems, and Can't log in links to the password reset", () => {
    const acc = questions("Account & Settings");
    expect(acc).toEqual(expect.arrayContaining(["I didn't get my confirmation email", "I forgot my password"]));
    expect(answer("I didn't get my confirmation email")).toMatch(/Spam and Promotions.*tap Resend.*Can't log in/);
    expect(answer("I forgot my password")).toContain("tap Forgot password?");
    const { container, rerender } = render(<MemoryRouter><SupportTopicField value="login" onChange={() => {}} /></MemoryRouter>);
    const link = container.querySelector("[data-support-forgot-link] a");
    expect(link?.getAttribute("href")).toBe("/forgot-password");
    expect(link?.textContent).toBe("Forgot your password? Reset it here");
    rerender(<MemoryRouter><SupportTopicField value="payments" onChange={() => {}} /></MemoryRouter>);
    expect(container.querySelector("[data-support-forgot-link]")).toBeNull();
  });

  it("FTU-1547: Help calls the company Louisiana Helpr, never bare Helpr", () => {
    const companyAsHelpr = /(?<!Louisiana )\bHelpr (charge|holds|support|available|is a marketplace)\b/;
    const hits = [...allItems.flatMap((i) => [i.q, i.a]), ...TOPICS.map((t) => t.desc)].filter((t) => companyAsHelpr.test(t) || /New to Helpr\b/.test(t));
    expect(hits).toEqual([]);
    expect(questions("Payments & how your money is held")).toContain("What does Louisiana Helpr charge?");
    expect(questions("Getting Started")).toContain("Is Louisiana Helpr available everywhere in Louisiana?");
  });

  it("FTU-1549: Payments says how to use a gift card", () => {
    const a = answer("How do I use a gift card?");
    expect(questions("Payments & how your money is held")).toContain("How do I use a gift card?");
    expect(a).toMatch(/link in the gift card email/);
    expect(a).toMatch(/never expires/);
    expect(a).toMatch(/comes back as gift card credit/);
  });
});

describe("Q3-10 Rules short version", () => {
  it("FTU-0922 FTU-1533: the Rules state the one timeline: approval window, fix, dispute, then the one-Helpr Guarantee", async () => {
    const { container, unmount } = render(<MemoryRouter><CommunityContent /></MemoryRouter>);
    const line = container.querySelector("[data-rules-fix-timeline]");
    expect(line).not.toBeNull();
    const text = line!.textContent!.replace(/\s+/g, " ").trim();
    expect(text).toBe(fixTimelineText(APPROVAL_WINDOW_HOURS, 72, GUARANTEE_RULES.claimWindowHours));
    expect(text).toContain(`you have ${APPROVAL_WINDOW_HOURS} hours after the Helpr marks it done`);
    expect(text).toContain("the Helpr has 72 hours to fix it, then you have 72 hours to accept the fix or open a dispute");
    expect(text).toContain(`a one-Helpr job is covered by the Helpr Guarantee for ${GUARANTEE_RULES.claimWindowHours} hours`);
    expect(text).toContain("Tap Not done right");
    expect(text).toContain("our team decides, and the money stays held until then");
    const card = line!.closest("li")!.parentElement!;
    expect(card.textContent).not.toMatch(/→|Each step has a/);
    unmount();

    // Q3-10 review: a Spanish reader sees the card in one language, English like every other Rules line.
    try {
      setLang("es");
      await ensureLangLoaded();
      const es = render(<MemoryRouter><CommunityContent /></MemoryRouter>);
      const esLine = es.container.querySelector("[data-rules-fix-timeline]");
      expect(esLine?.textContent?.replace(/\s+/g, " ").trim()).toBe(fixTimelineText(APPROVAL_WINDOW_HOURS, 72, GUARANTEE_RULES.claimWindowHours));
      expect(es.container.textContent).not.toContain("Antes de aprobar");
      expect(es.container.textContent).not.toContain("Garantía Helpr");
    } finally {
      __resetLangForTests();
    }
  });
});

describe("Q3-10 Rules short version in plain words", () => {
  it("V-609: the short version is grouped by who it is for, in plain words, with the same facts", () => {
    const { container, unmount } = render(<MemoryRouter><CommunityContent /></MemoryRouter>);
    const card = container.querySelector("[data-tldr-heading]")!.closest("div.rounded-\\[20px\\]") as HTMLElement;
    const items = [...card.querySelectorAll("li")].map((li) => (li.textContent ?? "").replace(/\s+/g, " ").trim());
    // V-610 (audit 12-16): a fifth group, for Declutter buyers and sellers.
    expect(items.length).toBe(5);
    const labels = [...card.querySelectorAll("li")].map((li) => li.querySelector("strong")?.textContent);
    expect(labels).toEqual(["If you hire someone:", "If you do the work:", "If something goes wrong:", "For everyone:", "If you buy or sell on Declutter:"]);
    const all = items.join(" ");
    for (const insider of [/Inside 24h/, /ladder/i, /off-platform/i, /\badmin\b/i, /Strikes/, /federal thresholds/, /Helpr support/])
      expect(all).not.toMatch(insider);
    expect(items[0]).toContain("Cancel for free up to 24 hours before the job starts, less the small card processing cost.");
    expect(items[0]).toContain("you see how much before you confirm");
    expect(items[0]).toContain(`If you haven’t answered ${APPROVAL_WINDOW_HOURS} hours after it’s marked done, our team steps in.`);
    expect(items[1]).toContain("independent contractor");
    expect(items[1]).toContain("Our payment partner Stripe sends you a 1099-K tax form if you earn enough to need one.");
    expect(items[1]).toContain("A second one, from a different person, pauses your account for 7 days");
    expect(items[3]).toContain("No one is ever banned automatically.");
    expect(items[3]).toContain("paying outside the app");
    expect(all).not.toMatch(/—/);
    unmount();
  });
});
