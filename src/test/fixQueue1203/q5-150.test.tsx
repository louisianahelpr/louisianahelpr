/**
 * Fix queue 1203, packet Q5-150 (everything else: public, push ask and screens copy, and /explore's cold load).
 * One test per finding, named by its id. Copy findings read the source files, so a change to the words is caught
 * whichever chunk loads them.
 *
 * @mutate src/pages/explore/Explore.tsx |   if (user && !switchesSettled) return null; |
 * @mutate src/components/RouteSuspenseFallback.tsx |     <RouteSuspenseFallback heading={heading} /> |
 * @mutate src/App.tsx | <RedirectWait heading={wordInLang("nav.explore", "Explore")}><ExploreRedirect /></RedirectWait> | <ExploreRedirect />
 * @mutate src/components/RouteSuspenseFallback.tsx |     {heading && <h1 className="sr-only">{heading}</h1>} |
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { render, cleanup } from "@testing-library/react";
import { RedirectWait } from "@/components/RouteSuspenseFallback";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const read = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");

const sw = vi.hoisted(() => ({ settled: true, on: new Set<string>() }));
vi.mock("@/hooks/useFeature", () => ({
  useFeature: (key: string) => sw.settled && sw.on.has(key),
  useFeatureStatus: (key: string) => ({ on: sw.settled && sw.on.has(key), settled: sw.settled, lastAnswer: null, failed: false, tryAgain: () => {} }),
}));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "u-q5150" }, profile: null, isLoading: false, isAdmin: false }),
}));
vi.mock("@/components/sections/useSectionPrefs", async () => {
  const { SECTIONS } = await import("@/components/sections/sectionsConfig");
  return { useSectionPrefs: () => ({ visible: SECTIONS }) };
});
// The section switches as useSectionTabs reads them: false while the switch read is out (useFeature's rule).
vi.mock("@/components/sections/ExploreSwitcher", () => ({
  useSectionIsOn: () => (s: { feature: string | null }) => s.feature === null || (sw.settled && sw.on.has(s.feature)),
  useSectionIsListed: () => () => true,
}));

import Explore from "@/pages/explore/Explore";
import { gatedPageNotice } from "@/pages/auth/loginNotice";

function Where() {
  const loc = useLocation();
  return <span data-testid="where">{loc.pathname}</span>;
}
function renderExplore() {
  return render(
    <MemoryRouter initialEntries={["/explore"]}>
      <Routes>
        <Route path="/explore" element={<RedirectWait heading="Explore"><Explore /></RedirectWait>} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Q5-150 copy", () => {
  const enPublic = read("src/lib/i18n/enPublic.ts");
  const esPublic = read("src/lib/i18n/esPublic.ts");

  it("FTU-0434: the tip link's login line is for the Helpr receiving the tip", () => {
    expect(enPublic).toContain(`"ln.r.tips": "Log in to see your tip."`);
    expect(esPublic).toContain(`"ln.r.tips": "Inicie sesión para ver su propina."`);
    // The login wall's own English line (loginNotice.ts picks it, then ln.r.tips translates it).
    expect(gatedPageNotice("/tips/abc")).toBe("Log in to see your tip.");
  });

  it("FTU-0959: Safety's Declutter line matches the 24-hour refund rule in Help", () => {
    expect(enPublic).toContain(`"safety.declutter": "On Declutter you pay in the app. After pickup you have 24 hours to ask the seller for a refund, and you can report a problem until the sale is final. Buying and selling on Declutter never needs an ID."`);
    expect(esPublic).not.toContain("24 horas después de la entrega para reportar");
    expect(esPublic).toMatch(/"safety.declutter": "En Declutter usted paga en la app\. [^"]*24 horas para pedirle un reembolso al vendedor[^"]*hasta que la venta sea final\.[^"]*"/);
  });

  it("FTU-0128: push asks say 'someone', and the general sheet covers offers and reads 'working on'", () => {
    expect(read("src/lib/i18n/enPushAsk.ts")).toContain(`"pushAsk.posted.body": "We'll let you know the moment someone applies to your job or messages you. We'll also send a few reminders about local giveaways. Turn any of it off in Settings."` /* FTU-1574 (Q4-112) added the giveaway consent sentence */);
    expect(read("src/lib/i18n/esPushAsk.ts")).toContain(`"pushAsk.posted.body": "Le avisaremos en cuanto alguien aplique a su trabajo o le escriba.`);
    const rationale = read("src/hooks/permissionRationaleCopy.ts");
    expect(rationale).toContain(`body: "Get notified about messages, new jobs near you, offers on your items, and updates on jobs you've posted or are working on. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",`);
  });

  it("FTU-0022: auth lines say 'log in' like the buttons, and /signup is titled Create account", () => {
    const en = read("src/lib/i18n/enScreens.ts") + read("src/lib/i18n/enFrontDoor.ts") + read("src/lib/authErrors.ts") + read("src/pages/auth/signup/completeSignupError.ts");
    expect(en).toContain("confirm your email, then log in to finish.");
    expect(en).toContain(`"Your account is already set up. Your password is still the one you picked the first time."`);
    expect(en).toContain("Try logging in instead.");
    expect(en).toContain("Couldn’t log you in. Give it another try.");
    expect(en).toContain("to finish logging in.");
    for (const gone of ["then sign in to finish.", "then sign in.\"", "Try signing in instead.", "Couldn’t sign you in.", "to finish signing in."]) expect(en).not.toContain(gone);
    const meta = read("src/lib/publicPageMeta.mjs");
    const signup = meta.slice(meta.indexOf(`"/signup": {`), meta.indexOf(`"/forgot-password": {`));
    expect(signup).toContain(`title: "Create account — Helpr"`);
    expect(signup).toContain(`ogTitle: "Create account — Helpr"`);
  });

  it("FTU-0222 FTU-1430 FTU-1756 FTU-1794: a hidden page never says 'under review' or names test accounts", () => {
    const en = read("src/lib/i18n/enYourPage.ts");
    expect(en).toContain(`"yp.hiddenOther": "Neighbors can't open it right now. Ask us and we'll sort it out."`);
    expect(en).not.toMatch(/test account|under review/i);
    const es = read("src/lib/i18n/esYourPage.ts");
    expect(es).toContain(`"yp.hiddenOther": "Los vecinos no pueden abrirlo ahora mismo. Pregúntenos y lo resolvemos."`);
    expect(es).not.toMatch(/cuenta de prueba|revisamos su cuenta/i);
  });

  it("FTU-0892: the Spanish login line for /shops says Tiendas", () => {
    expect(esPublic).toContain(`"ln.g.shops": "Inicie sesión para ver Tiendas."`);
    expect(esPublic).not.toContain("para ver Shops");
  });
});

describe("Q5-150 /explore", () => {
  beforeEach(() => { localStorage.clear(); localStorage.setItem("helpr_explore_last:u-q5150", "declutter"); });
  afterEach(() => { cleanup(); sw.settled = true; sw.on = new Set(); });

  it("FTU-0188: a cold load waits for the switches instead of sending a Declutter member to Jobs", () => {
    sw.settled = false;
    sw.on = new Set(["declutter"]);
    const { queryByTestId, getByTestId, getByRole, rerender, container } = renderExplore();
    expect(queryByTestId("where")).toBeNull();
    // Nothing is drawn, but the wait is announced: the page's name and "Loading…" (nightly #4733: no h1, blank main).
    expect(getByRole("status").textContent).toBe("ExploreLoading…");
    expect(getByRole("heading", { level: 1 }).className).toBe("sr-only");
    expect([...container.querySelectorAll("h1, span")].every((el) => el.className === "sr-only")).toBe(true);
    // The real route draws that wait beside the forward.
    expect(readFileSync(path.resolve(process.cwd(), "src/App.tsx"), "utf8")).toContain(
      '<RedirectWait heading={wordInLang("nav.explore", "Explore")}><ExploreRedirect /></RedirectWait>',
    );
    // The switch answers: Explore opens Declutter, never Jobs.
    sw.settled = true;
    rerender(
      <MemoryRouter initialEntries={["/explore"]}>
        <Routes>
          <Route path="/explore" element={<RedirectWait heading="Explore"><Explore /></RedirectWait>} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(getByTestId("where").textContent).toBe("/declutter");
  });

  it("FTU-0188: once settled, a closed remembered section still falls back to Jobs", () => {
    sw.settled = true;
    sw.on = new Set();
    const { getByTestId } = renderExplore();
    expect(getByTestId("where").textContent).toBe("/jobs");
  });
});
