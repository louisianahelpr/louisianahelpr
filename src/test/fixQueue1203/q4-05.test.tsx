/**
 * Fix queue 12-3, Q4-05 (help, legal and info pages: Support, HireTownPage, NotFound, Legal, Help center, SMS opt-in).
 * One test per finding, named by its id (First-time user audit 1203).
 *
 * @mutate src/components/support/SupportForm.tsx | ? wl("fd.sup.replyInApp", REPLY_LINE_MEMBER_EN) | ? wl("fd.sup.replyByEmail", REPLY_LINE_EN)
 * @mutate src/components/support/SupportForm.tsx | : wl("fd.sup.sentBodyGuest", `We’ll reply to ${draft.email.trim()}. Wrong address? Tap Send another.`, { email: draft.email.trim() })} | : wl("fd.sup.sentBodyGuest", "We'll reply by email.")}
 * @mutate src/components/support/SupportForm.tsx | && !skipsAiCheck(draft.topic, initialSubject)) { | ) {
 * @mutate src/pages/info/SupportAi.tsx |   return raceVisibleDeadline(askSupportAi(subject, message), ms, "support AI answer late").catch(() => null); |   return askSupportAi(subject, message);
 * @mutate src/components/support/SupportForm.tsx | {wl("fd.sup.orEmail", "Or email us at")} | {""}
 * @mutate src/pages/info/HelpCenter.tsx |       headerWrapperClassName={NARROW_HEADER_COLUMN}\n |
 * @mutate src/pages/info/Legal.tsx |           reserveBottomNav={!!user} |           reserveBottomNav={false}
 * @mutate src/pages/info/HireTownPage.tsx |   if (category) return <Navigate replace to={helprsFor(category, townSlug)} />; |   if (category) return <Navigate replace to={`/browse?cat=${category}`} />;
 * @mutate src/pages/info/HireTownPage.tsx |             {wordInLang("pub.town.free", TOWN_FREE_LINE)} |
 * @mutate src/pages/info/HireTownPage.tsx |             {wordInLang("pub.town.trust", TOWN_TRUST_LINE)}{" "} |
 * @mutate src/lib/notFoundSuggest.ts |   if (ALIASES[word]) return ALIASES[word]; |
 * @mutate src/pages/info/NotFound.tsx |                 navigate(user ? to.signedIn : to.signedOut); |
 * @mutate src/pages/info/SmsOptInBody.tsx |         <ExampleTag />\n        <img\n          loading="lazy"\n          src="/sms-opt-in-form.png" |         <img\n          loading="lazy"\n          src="/sms-opt-in-form.png"
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts |     id: "wheres-my-pay", |     id: "wheres-my-pay-off",
 */
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";

const state = vi.hoisted(() => ({
  user: null as null | { id: string },
  profile: null as null | { full_name: string; email: string },
  aiOn: false,
  aiHangs: false,
  invokes: [] as Array<{ name: string; body: Record<string, unknown> }>,
}));

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (key: string) => key === "ai_support_answers" && state.aiOn }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: state.user, isReady: true }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: state.profile, isLoading: false }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({ underAge: false, explain: () => {}, gate: () => () => {}, gatedProps: () => ({}) }),
}));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
vi.mock("@/components/marketing/PublicLayout", () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/support/BugReportAttachments", () => ({ BugReportAttachments: () => null, useBugReportContext: () => null }));
vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    // V-154 (fix queue Q3-17 review): the town page's lazy Helprs block reads find_helprs; no Helprs here.
    rpc: () => Promise.resolve({ data: [], error: null }),
    functions: {
      invoke: (name: string, opts: { body: Record<string, unknown> }) => {
        state.invokes.push({ name, body: opts.body });
        if (name === "support-ai-answer") {
          if (state.aiHangs) return new Promise(() => {});
          return Promise.resolve({ data: { answered: true, answer: "From the Help center." }, error: null });
        }
        return Promise.resolve({ data: { success: true }, error: null });
      },
    },
  },
}));

import Support from "@/pages/info/Support";
import { SUPPORT_EMAIL } from "@/components/support/supportDraft";
import { askSupportAiWithin, skipsAiCheck } from "@/pages/info/SupportAi";
import HireTownPage from "@/pages/info/HireTownPage";
import NotFound from "@/pages/info/NotFound";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { suggestFor } from "@/lib/notFoundSuggest";
import { SmsOptInBody } from "@/pages/info/SmsOptInBody";
import { COMMON_PROBLEMS } from "@/pages/info/helpCenter/helpCenterContent";
import { COMMON_PROBLEMS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { HIRE_STEPS } from "@/components/landing/hireSteps";
import { HIRE_STEP_WORDS, hireBody } from "@/lib/seoBodies.mjs";
import { TOWN_PAGE_SERVICES, TOWN_PAGE_TOWNS } from "@/lib/townPages.mjs";
import { TOWN_FREE_LINE, TOWN_TRUST_LINE } from "@/lib/townPageWords.mjs";
import { FORM_HEADER_COLUMN, NARROW_HEADER_COLUMN } from "@/lib/publicContainer";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { esFrontDoor } from "@/lib/i18n/esFrontDoor";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";

const code = (p: string) => blankComments(readFileSync(p, "utf8"));
const names = () => state.invokes.map((i) => i.name);

function Where() {
  const { pathname, search } = useLocation();
  return <p>AT {pathname}{decodeURIComponent(search)}</p>;
}

function mountSupport(path = "/support?topic=other") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/support" element={<Support />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

function fillAndSend(subject = "Payout timing") {
  fireEvent.change(screen.getByLabelText(/subject/i), { target: { value: subject } });
  fireEvent.change(screen.getByLabelText(/message/i), { target: { value: "When do I get paid for a job I finished?" } });
  fireEvent.click(screen.getByRole("button", { name: /send/i }));
}

beforeEach(() => {
  state.user = null;
  state.profile = null;
  state.aiOn = false;
  state.aiHangs = false;
  state.invokes = [];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Q4-05: Support", () => {
  it("FTU-0929 FTU-1537: a member is told replies come in Messages and by email, before and after sending", async () => {
    state.user = { id: "u-1" };
    state.profile = { full_name: "Lucy Malveaux", email: "lucy@bayoumail.net" };
    mountSupport();
    expect(screen.getByText("We reply in Messages (Louisiana Helpr Team) and by email. We usually answer within a few hours.")).toBeTruthy();
    expect(screen.queryByText(/^We reply by email\./)).toBeNull();
    fillAndSend();
    expect(await screen.findByText("Message sent")).toBeTruthy();
    expect(screen.getByText(/answer in Messages \(Louisiana Helpr Team\) and by email/)).toBeTruthy();
  });

  it("FTU-0929 FTU-1537: a guest sees the address the reply goes to, before and after sending", async () => {
    mountSupport();
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Remy Broussard" } });
    fireEvent.change(screen.getByLabelText(/your email/i), { target: { value: "remy@cajunmail.com" } });
    expect(screen.getByText("We reply by email to remy@cajunmail.com. We usually answer within a few hours.")).toBeTruthy();
    fillAndSend();
    expect(await screen.findByText("We’ll reply to remy@cajunmail.com. Wrong address? Tap Send another.")).toBeTruthy();
  });

  it("FTU-0948: a report about someone, a lockout or a prefilled subject skips the AI; a slow AI gives way after 6 s", async () => {
    expect(skipsAiCheck("report_someone", "")).toBe(true);
    expect(skipsAiCheck("login", "")).toBe(true);
    expect(skipsAiCheck("other", "Account suspension appeal")).toBe(true);
    // FTU-1531 (Q3-17 review): "Something else" goes to the team too; a payments question still gets the AI check.
    expect(skipsAiCheck("other", "")).toBe(true);
    expect(skipsAiCheck("payments", "")).toBe(false);

    state.aiOn = true;
    state.user = { id: "u-1" };
    state.profile = { full_name: "Lucy Malveaux", email: "lucy@bayoumail.net" };
    mountSupport("/support?topic=other&subject=Account%20suspension%20appeal");
    fireEvent.change(screen.getByLabelText(/message/i), { target: { value: "Please look at my account again." } });
    fireEvent.click(screen.getByRole("button", { name: /send/i }));
    expect(await screen.findByText("Message sent")).toBeTruthy();
    expect(names()).toEqual(["contact-support"]);

    state.invokes = [];
    state.aiHangs = true;
    const started = Date.now();
    expect(await askSupportAiWithin("Payout", "When do I get paid?", 30)).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
    expect(names()).toEqual(["support-ai-answer"]);
    expect(code("src/pages/info/SupportAi.tsx")).toContain("const SUPPORT_AI_WAIT_MS = 6000;");
  });

  it("V-646: the contact page links to quick answers and names the support inbox", () => {
    mountSupport();
    const link = screen.getByRole("link", { name: "Quick answers to common questions" });
    expect(link.getAttribute("href")).toBe("/help");
    expect(SUPPORT_EMAIL).toBe("admin@louisianahelpr.com");
    expect(screen.getByText(SUPPORT_EMAIL)).toBeTruthy();
    expect(screen.getByText(/Or email us at/)).toBeTruthy();
  });

  it("FTU-0938: Help center and Contact support titles share their column's left edge", () => {
    expect(code("src/pages/info/HelpCenter.tsx")).toMatch(/headerWrapperClassName=\{NARROW_HEADER_COLUMN/);
    expect(code("src/pages/info/HelpCenter.tsx")).toContain("max-w-[760px]");
    expect(NARROW_HEADER_COLUMN).toContain("760px");
    expect(code("src/pages/info/Support.tsx")).toContain("headerWrapperClassName={FORM_HEADER_COLUMN}");
    expect(code("src/pages/info/Support.tsx")).toContain("max-w-[640px]");
    expect(FORM_HEADER_COLUMN).toBe("mx-auto max-w-[calc(640px+2.5rem)] sm:max-w-[calc(640px+4rem)] lg:max-w-[calc(640px+6rem)]");
  });
});

describe("Q4-05: Legal, Help center, SMS opt-in", () => {
  it("FTU-0937: signed in on a phone, the Legal page reserves the dock's space", () => {
    const legal = code("src/pages/info/Legal.tsx");
    expect(legal).toContain("reserveBottomNav={!!user}");
    expect(legal).not.toContain("reserveBottomNav={false}");
  });

  it("FTU-1536: Common problems has a Where's my pay? tile, in Spanish too, and the grid stays even", () => {
    const tile = COMMON_PROBLEMS.find((p) => p.id === "wheres-my-pay");
    expect(tile?.title).toBe("Where's my pay?");
    expect(tile?.steps[0]).toContain("Set up payouts");
    expect(tile?.steps.join(" ")).not.toMatch(/Finish payout setup/);
    expect(COMMON_PROBLEMS_ES.find((p) => p.id === "wheres-my-pay")?.steps[0]).toContain("Configurar pagos");
    expect(tile?.steps.join(" ")).toMatch(/days after the person who posted the job approves it/);
    expect(COMMON_PROBLEMS_ES.find((p) => p.id === "wheres-my-pay")?.title).toBe("¿Dónde está mi pago?");
    expect(COMMON_PROBLEMS.length % 2).toBe(0);
    expect(COMMON_PROBLEMS.length).toBeGreaterThan(5);
  });

  it("FTU-1539 (partial, copy only; the two forms are not merged yet): Charged too much asks for the receipt's date and amount, since /support takes no file", () => {
    const step = COMMON_PROBLEMS.find((p) => p.id === "charged-too-much")?.steps[2] ?? "";
    expect(step).toContain("tell us the receipt's date and amount");
    expect(step).not.toContain("with the receipt.");
    expect(COMMON_PROBLEMS_ES.find((p) => p.id === "charged-too-much")?.steps[2]).toContain("la fecha y el monto del recibo");
  });

  it("V-652: both SMS screenshots are labelled as examples and can't be clicked", () => {
    const { container } = render(<MemoryRouter><SmsOptInBody /></MemoryRouter>);
    expect(screen.getByText("Example: the box before you check it")).toBeTruthy();
    expect(screen.getByText("Example: after you check the box, the “Turn on text alerts” button can be tapped")).toBeTruthy();
    const frames = container.querySelectorAll("[data-sms-example]");
    expect(frames.length).toBe(2);
    frames.forEach((f) => {
      expect(f.className).toContain("pointer-events-none");
      expect(f.querySelector("[data-sms-example-tag]")?.textContent).toBe("Example");
      expect(f.querySelector("img")).toBeTruthy();
    });
  });
});

describe("Q4-05: Hire town pages", () => {
  const atHire = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/hire/:service/:town" element={<HireTownPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );

  it("FTU-0049: a service with no town page sends someone hiring to the Helprs directory, not open jobs", () => {
    atHire("/hire/plumbing/natchitoches");
    expect(screen.getByText("AT /helprs?skill=Plumbing&town=Natchitoches")).toBeTruthy();
    cleanup();
    atHire("/hire/moving/houston");
    expect(screen.getByText("AT /helprs?skill=Moving help")).toBeTruthy();
    expect(screen.queryByText(/\/browse/)).toBeNull();
  });

  it("FTU-0050: the town page says posting is free, and the pre-JS page says the same words", () => {
    const service = TOWN_PAGE_SERVICES[0];
    const town = TOWN_PAGE_TOWNS[0];
    atHire(`/hire/${service.slug}/${town.slug}`);
    expect(screen.getByText(TOWN_FREE_LINE)).toBeTruthy();
    expect(TOWN_FREE_LINE).toMatch(/^Posting is free/);
    expect(enPublic["pub.town.free"]).toBe(TOWN_FREE_LINE);
    expect(esPublic["pub.town.free"]).toMatch(/gratis/);
    const html = hireBody(service, town);
    expect(html).toContain(TOWN_FREE_LINE);
    expect(html).not.toContain("See open jobs near you");
    expect(HIRE_STEP_WORDS).toEqual(HIRE_STEPS.map((s) => [s.title, s.desc]));
    for (const s of HIRE_STEPS) expect(html).toContain(s.desc);
  });

  it("V-157: the town page says who holds the money and links to Safety", () => {
    const service = TOWN_PAGE_SERVICES[0];
    const town = TOWN_PAGE_TOWNS[0];
    atHire(`/hire/${service.slug}/${town.slug}`);
    expect(screen.getByText(/Payments go through Stripe, our payment company/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "How we keep it safe" }).getAttribute("href")).toBe("/safety");
    expect(TOWN_TRUST_LINE).toMatch(/paid only after you approve the work/);
    expect(esPublic["pub.town.trust"]).toMatch(/Stripe/);
    expect(hireBody(service, town)).toContain('<a href="/safety">');
  });
});

describe("Q4-05: 404", () => {
  const at404 = (path: string) =>
    render(
      // The 404's lazy top bar reads the session through React Query; on a slow runner it mounts before the test ends.
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/search" element={<Where />} />
            <Route path="/browse" element={<Where />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

  it("FTU-1123: mistyped and cut-off addresses get a Did you mean link; nonsense gets none", () => {
    const table: Array<[string, string | null]> = [
      ["/gift-", "/gift-guides"],
      ["/gift-guid", "/gift-guides"],
      ["/sponor", "/sponsor"],
      ["/spons=", "/sponsor"],
      ["/sponser", "/sponsor"],
      ["/dashboard", "/home"],
      ["/inbox", "/messages"],
      ["/you", "/profile"],
      ["/settings", "/profile?tab=settings"],
      ["/settings/alerts", "/profile?tab=settings"],
      ["/helpr", "/helprs"],
      ["/xutsxtw", null],
      ["/", null],
    ];
    for (const [path, want] of table) expect(suggestFor(path), path).toBe(want);

    at404("/sponor");
    const link = screen.getByRole("link", { name: "louisianahelpr.com/sponsor" });
    expect(link.getAttribute("href")).toBe("/sponsor");
    expect(screen.getByText(/Did you mean/)).toBeTruthy();
    cleanup();
    at404("/xutsxtw");
    expect(screen.queryByText(/Did you mean/)).toBeNull();
  });

  it("FTU-1617: the 404 has the landing's search box, empty, opening /search", () => {
    at404("/old-link-here");
    const box = screen.getByRole("searchbox", { name: "Search jobs and Declutter" }) as HTMLInputElement;
    expect(box.value).toBe("");
    fireEvent.change(box, { target: { value: "lawn mower" } });
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(screen.getByText("AT /search?q=lawn+mower")).toBeTruthy();
  });
});

describe("Q4-05: new words are in English and Spanish", () => {
  it("FTU-0929 V-646 FTU-0050 V-157 V-652: every new key has both", () => {
    const front = ["fd.sup.replyInApp", "fd.sup.replyToEmail", "fd.sup.sentBodyMember", "fd.sup.sentBodyGuest", "fd.sup.quickAnswers", "fd.sup.orEmail"] as const;
    for (const k of front) {
      expect(enFrontDoor[k], k).toBeTruthy();
      expect(esFrontDoor[k as keyof typeof esFrontDoor], k).toBeTruthy();
    }
    const pub = ["pub.town.free", "pub.town.trust", "pub.town.safetyLink", "pub.sms.exampleTag", "pub.sms.exampleBefore", "pub.sms.exampleAfter"] as const;
    for (const k of pub) {
      expect(enPublic[k], k).toBeTruthy();
      expect(esPublic[k as keyof typeof esPublic], k).toBeTruthy();
    }
    const all = [...front.map((k) => enFrontDoor[k]), ...pub.map((k) => enPublic[k])].join(" ");
    expect(all).not.toMatch(/—|seamless|effortless|unlock|empower|journey/i);
  });
});
