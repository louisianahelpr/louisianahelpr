/**
 * Fix queue 1203, packet Q3-10 (Help, legal, info pages). Each test names its finding ids.
 *
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |         q: "What is Louisiana Helpr?", |         q: "What is this?",
 * @mutate src/pages/info/HelpCenter.tsx |           {!searching && sections.slice(0, 1).map(renderTopic)} |           {null}
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | it can't be disputed, but a one-Helpr job is still covered by the Helpr Guarantee | it's final and can't be disputed, and nothing covers it
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |         q: "What is the Helpr Guarantee?", |         q: "What is the promise?",
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | title: "Something I bought never arrived", | title: "My item never came",
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |         q: "I forgot my password", |         q: "Password",
 * @mutate src/pages/info/support/SupportFormParts.tsx | {selectedTopic?.key === "login" && ( | {false && (
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | q: "What does Louisiana Helpr charge?", | q: "What fees does Helpr charge?",
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |         q: "How do I use a gift card?", |         q: "Gift?",
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import HelpCenter, { HELP_INTRO } from "@/pages/info/HelpCenter";
import { COMMON_PROBLEMS, DONE_IS_FINAL, FAQ_SECTIONS, TOPICS } from "@/pages/info/helpCenter/helpCenterContent";
import { COMMON_PROBLEMS_ES, FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { SupportTopicField } from "@/pages/info/support/SupportFormParts";
import { GUARANTEE_RULES } from "@/lib/guarantee/rules";

vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/useOnboardingFee", async (orig) => ({ ...(await orig<typeof import("@/hooks/useOnboardingFee")>()), useOnboardingFeeCents: () => 200 }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) } },
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.history.replaceState({}, "", "/help");
});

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

  it("FTU-1529 FTU-0919: Getting started opens with the basics; giveaways and trades live under Declutter", () => {
    const gs = questions("Getting Started");
    expect(gs.slice(0, 4)).toEqual(["What is Louisiana Helpr?", "What's a Helpr?", "How does hiring work?", "What is Declutter?"]);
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
