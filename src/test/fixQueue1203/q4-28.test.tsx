/**
 * Fix queue 12-03, packet Q4-28 (route error card, strike banner, skeletons, ID line, legal rows, error words, Help
 * answers). FTU-0175 (Create sheet and the Wanted switch) is proved in src/test/centerCreateNav.test.tsx, beside the
 * sheet's other cases; FTU-0746 / FTU-1458 in q4-28-idsheet.test.tsx and q4-28-idv.edge.test.ts.
 *
 * @mutate src/components/RouteErrorBoundary.tsx |   const target = signedIn ? "/home" : "/"; |   const target = "/";
 * @mutate src/components/RouteErrorBoundary.tsx |   const onGoHome = () => (location.pathname === target ? window.location.assign(target) : navigate(target)); |   const onGoHome = () => navigate(target);
 * @mutate src/components/RouteErrorBoundary.tsx |     if (!this.props.guest) return card; |     return card;
 * @mutate src/components/RouteErrorBoundary.tsx |     if (this.state.reloadInstead) { |     if (false) {
 * @mutate src/components/ui/ErrorState.tsx | const DEFAULT_BODY = "Try again. If it keeps happening, it’s on our end."; | const DEFAULT_BODY = "Tap Try again. If it sticks, our end is having a hiccup — not yours.";
 * @mutate src/components/marketing/FaqRow.tsx |             {a.split(/\n{2,}/).map((part) => ( |             {[a].map((part) => (
 * @mutate src/pages/info/HelpCenter.tsx | defaultOpen={n === targetedQuestion \|\| searching} | defaultOpen={n === targetedQuestion}
 * @mutate src/components/policy/CollapsedPolicy.tsx | px-3 pt-2 pb-3 text-ds-13 | px-3 pt-2 pb-3 text-ds-11
 * @mutate src/components/SkeletonLoaders.tsx |         <JobCardSkeleton key={i} /> |         <div key={i} className="rounded-2xl h-[104px]" />
 * @mutate src/components/StrikeBanner.tsx |             <Link to="/account-banned" className= |             <Link to="/profile?tab=warnings" className=
 * @mutate src/components/identity/IdentityPromptCard.tsx |         title: wl("idv.card.startTitle", "Verify your ID with Stripe"), |         title: "Verify your ID with Stripe",
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const session = vi.hoisted(() => ({ signedIn: false }));
const who = vi.hoisted(() => ({ profile: null as Record<string, unknown> | null }));
vi.mock("@/hooks/useStoredSessionHint", () => ({ useStoredSessionHint: () => session.signedIn }));
vi.mock("@/lib/errorLogger", async (orig) => ({ ...(await orig<object>()), report: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: who.profile }) }));
vi.mock("@/lib/identityCheckSwitch", async (orig) => ({ ...(await orig<object>()), useIdentityCheckOnStore: () => true }));

import RouteErrorBoundary from "@/components/RouteErrorBoundary";
import { DashboardSkeleton } from "@/components/SkeletonLoaders";
import StrikeBanner from "@/components/StrikeBanner";
import { IdentityPromptCard } from "@/components/identity/IdentityPromptCard";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { ErrorState } from "@/components/ui/ErrorState";
import ErrorBoundary from "@/components/ErrorBoundary";
import FaqRow from "@/components/marketing/FaqRow";
import { helpAnswerLinks } from "@/pages/info/helpCenter/helpAnswerLinks";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { enCore } from "@/lib/i18n/enCore";
import { enScreens } from "@/lib/i18n/enScreens";
import { es } from "@/lib/i18n/es";

const Boom = () => {
  throw new Error("kaboom");
};

const realLocation = window.location;
let assign: ReturnType<typeof vi.fn>;
let reload: ReturnType<typeof vi.fn>;

beforeEach(() => {
  assign = vi.fn();
  reload = vi.fn();
  Object.defineProperty(window, "location", { configurable: true, value: { ...realLocation, pathname: realLocation.pathname, assign, reload } });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
  vi.restoreAllMocks();
  session.signedIn = false;
  who.profile = null;
  __resetLangForTests();
});

function crashAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={path} element={<RouteErrorBoundary><Boom /></RouteErrorBoundary>} />
        <Route path="/home" element={<p>HOME PAGE</p>} />
        <Route path="/support" element={<p>SUPPORT PAGE</p>} />
        {path !== "/" && <Route path="/" element={<p>LANDING PAGE</p>} />}
      </Routes>
    </MemoryRouter>,
  );
}

describe("Q4-28: the route error card", () => {
  it("FTU-1607: Go home on the landing page's own error card loads / fresh (a navigate to the same path did nothing)", () => {
    crashAt("/");
    fireEvent.click(screen.getByRole("button", { name: /Go home/ }));
    expect(assign).toHaveBeenCalledWith("/");
  });

  it("FTU-1607: a signed-in member's Go home goes straight to /home, no hop through /", () => {
    session.signedIn = true;
    crashAt("/jobs");
    fireEvent.click(screen.getByRole("button", { name: /Go home/ }));
    expect(screen.getByText("HOME PAGE")).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });

  it("FTU-1608 / FTU-1124: signed out, the card carries the site's mark and name, linking home; the heading is an h1", () => {
    crashAt("/gift-guides/kids");
    const bar = document.querySelector("[data-route-error-guest-bar]");
    expect(bar).not.toBeNull();
    const home = screen.getByRole("link", { name: /Louisiana Helpr/ });
    expect(home).toHaveAttribute("href", "/");
    expect(home.querySelector("img")?.getAttribute("src")).toBe("/helpr-logo-transparent-192.png");
    expect(screen.getByRole("heading", { level: 1, name: "We couldn’t load this page." })).toBeInTheDocument();
  });

  it("FTU-1608: signed in, the app's own chrome stays up, so no second bar", () => {
    session.signedIn = true;
    crashAt("/jobs");
    expect(document.querySelector("[data-route-error-guest-bar]")).toBeNull();
  });

  it("FTU-1606: Try again that crashes again turns into Reload page, which reloads for real", () => {
    crashAt("/browse");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    // Same page, same crash: the button now reloads.
    const again = screen.getByRole("button", { name: "Reload page" });
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(again);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("FTU-1606: Still stuck? opens Support's report form", () => {
    crashAt("/browse");
    fireEvent.click(screen.getByRole("button", { name: "Still stuck? Tell us what happened" }));
    expect(screen.getByText("SUPPORT PAGE")).toBeInTheDocument();
  });
});

describe("Q4-28: loading, banners, the ID line and legal rows", () => {
  it("FTU-1614: members' Browse loading draws the feed's flat row bones, not four rounded boxes", () => {
    const { container } = render(<DashboardSkeleton />);
    expect(container.querySelectorAll("[data-feed-row-skeleton]").length).toBe(4);
    expect(container.querySelector(".h-\\[104px\\]")).toBeNull();
  });

  it("FTU-1651: the suspended banner says the whole account is locked, and Details goes to the suspension page", () => {
    window.history.replaceState(null, "", "/help");
    Object.defineProperty(window, "location", { configurable: true, value: { ...realLocation, pathname: "/help", assign, reload } });
    who.profile = { ban_status: "temp_banned", auto_suspended_until: new Date(Date.now() + 3 * 86_400_000).toISOString() };
    render(<MemoryRouter initialEntries={["/help"]}><StrikeBanner /></MemoryRouter>);
    expect(screen.getByText(/You can’t use your account until then\./)).toBeInTheDocument();
    expect(screen.queryByText(/You cannot post or accept jobs/)).toBeNull();
    expect(screen.getByRole("link", { name: "Details" })).toHaveAttribute("href", "/account-banned");
  });

  it("FTU-0759: a Spanish Helpr's ID line on the job card, and the can't-open toast, are in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<IdentityPromptCard idvStatus={null} compact />);
    expect(screen.getByText("Verifique su identidad con Stripe")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Verificar mi identidad" })).toBeInTheDocument();
    expect(wordInLang("idv.err.unavailable", "x")).toMatch(/^No pudimos abrir la verificación de identidad/);
  });

  it("FTU-0759: English stays the same words", () => {
    render(<IdentityPromptCard idvStatus="requires_input" />);
    expect(screen.getByRole("region", { name: "Verify your ID" })).toBeInTheDocument();
  });

  it("FTU-0936: Terms, Rules and Privacy accordion clauses read at 13px, not 11px", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../../components/policy/CollapsedPolicy.tsx"), "utf8"));
    const rows = src.split("\n").filter((l) => l.includes("data-policy-row-body"));
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) {
      expect(row).toContain("text-ds-13");
      expect(row).not.toContain("text-ds-11");
    }
  });

  it("FTU-1609: the failed-load words are one plain voice: no em dash, no Tap, no joke, curly apostrophes", () => {
    render(<ErrorState onRetry={() => undefined} />);
    expect(screen.getByText("Try again. If it keeps happening, it’s on our end.")).toBeInTheDocument();
    cleanup();
    render(<ErrorBoundary resetKey="/x"><Boom /></ErrorBoundary>);
    expect(screen.getByText("Try again. We’ve logged it.")).toBeInTheDocument();
    for (const words of [enCore["core.errStateBody"], enScreens["crash.routedBody"]]) {
      expect(words).not.toMatch(/—|\bTap\b|hiccup|sideways|'/);
    }
    expect(es["core.errStateBody"]).toBe("Intente de nuevo. Si sigue pasando, el problema es nuestro.");
    expect(es["crash.routedBody"]).not.toMatch(/Toque/);
  });
});

describe("Q4-28: Help answers", () => {
  it("FTU-1548: a long answer draws as short paragraphs, with links to the screens it names", () => {
    const a = FAQ_SECTIONS.flatMap((s) => s.items).find((i) => i.q === "What does Louisiana Helpr charge?")!.a;
    expect(a.split(/\n{2,}/).length).toBe(4);
    const dispute = FAQ_SECTIONS.flatMap((s) => s.items).find((i) => i.q === "What if there's a dispute?")!.a;
    expect(dispute.split(/\n{2,}/).length).toBe(3);
    render(<MemoryRouter><FaqRow q="Q" a={"One.\n\nTwo."} defaultOpen links={helpAnswerLinks("Go to You › Settings › Account and security. Or contact support below.")} /></MemoryRouter>);
    expect(document.querySelectorAll("[data-faq-answer] p").length).toBe(2);
    expect(screen.getByRole("link", { name: "Account and security" })).toHaveAttribute("href", "/profile?tab=security");
    expect(screen.getByRole("link", { name: "Contact support" })).toHaveAttribute("href", "/support");
  });

  it("FTU-1548: the Spanish answers split the same way and get the same links", () => {
    const fees = FAQ_SECTIONS_ES.flatMap((s) => s.items).find((i) => i.q === "¿Qué cobra Louisiana Helpr?")!.a;
    expect(fees.split(/\n{2,}/).length).toBe(4);
    expect(helpAnswerLinks("Vaya a Perfil › Ajustes › Cuenta y seguridad.").map((l) => l.to)).toEqual(["/profile?tab=security"]);
    expect(helpAnswerLinks("Abra Perfil › Dinero › Recibos y busque el cargo.").map((l) => l.to)).toEqual(["/profile?tab=receipts"]);
    expect(helpAnswerLinks("No screen here.")).toEqual([]);
  });

  it("FTU-1548: while a search is on, the matching answers open (one tap less)", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../../pages/info/HelpCenter.tsx"), "utf8"));
    expect(src).toContain("defaultOpen={n === targetedQuestion || searching}");
    expect(src).toContain("links={helpAnswerLinks(item.a)}");
  });
});
