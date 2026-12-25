/**
 * Fix queue 1203, packets Q5-124 + Q5-132 + Q5-121 (Low/polish findings, audit 12-3). One test per finding, named by id;
 * copy-only findings that share a file share one test.
 *
 * @mutate src/pages/info/giftGuides/fun/SecretSanta.tsx | {W.santaKeepUntil(drawnOn(done.expiresAt))} | {W.santaKeepNote}
 * @mutate src/content/giftGuideFun1120.ts | yours too if you're playing. | and that's it.
 * @mutate src/components/sponsor/ClaimSection.tsx |         const started = closedGiveawayDays(res.fullDays, Date.now()); |         const started: number[] = [];
 * @mutate src/components/sponsor/ClaimSection.tsx |         setBanner(E.fixField); |         setBanner(E.generic);
 * @mutate src/components/sponsor/ClaimSection.tsx | <><strong>{C.thankYou.shipTo}</strong> {C.thankYou.shipInEmail}</> | <><strong>{C.thankYou.shipTo}</strong> {F.shipAddress}</>
 * @mutate supabase/functions/sponsor-25days/index.ts |   if (!confirmed) await logConfirmationNotSent(admin, 'send_failed', s.brandName) |   void 0
 * @mutate src/pages/sponsor/sponsor.css |   padding-top: var(--safe-area-top, 0px); |   padding-top: 0;
 * @mutate src/pages/auth/ResetPassword.tsx |         ) : !ready \|\| linkError ? ( |         ) : !ready ? (
 * @mutate src/pages/auth/Unsubscribe.tsx |             {(stage === "ask" \|\| stage === "resubscribed") && ( |             {stage === "ask" && (
 * @mutate src/pages/auth/completeProfile/StillNeededList.tsx | {checklist.filter((c) => !c.done).length > 1 && <ProfileNextStep | {checklist.length > 0 && <ProfileNextStep
 * @mutate src/pages/auth/completeProfile/StillNeededList.tsx | {checklist.filter((c) => !c.done).length > 1 && <ProfileNextStep checklist={checklist} t={t} />} | {null}
 * @mutate src/pages/auth/loginNotice.ts |   if (redirect && reason && DECLUTTER_ITEM_REASON_LINES[reason] && | if (false &&
 */
import { freezeSponsorSeason } from "@/test/helpers/sponsorSeason";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "../helpers/blankNonCode";

const session = vi.hoisted(() => ({ value: null as null | { user: { email: string } } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: session.value }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      updateUser: vi.fn(),
      signOut: vi.fn(),
    },
  },
}));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: {} }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/giftGuideFunApi", () => ({
  createSecretSanta: vi.fn(),
  cancelSecretSanta: vi.fn(),
  SantaSaveError: class extends Error {},
}));
vi.mock("@/lib/sponsor/api", async (orig) => {
  const real = await orig<typeof import("@/lib/sponsor/api")>();
  const backend = {
    publicState: async () => ({ on: false, greetingBrand: null, dayCounts: {}, maxPerDay: null, wall: [], testimonials: [], stats: {}, hasFounderPhoto: false }),
    logVisit: async () => undefined,
    submit: async () => { throw new Error("no submit here"); },
    logoUrl: () => "",
    founderPhotoUrl: () => "",
    entryUrl: async () => null,
  };
  return { ...real, sponsorBackend: async () => backend };
});

import { FUN_WORDS } from "@/content/giftGuideFun1120";
import { giftGuides as GIFT_GUIDE_WORDS } from "@/content/giftGuides";
import { giftGuidesEs as GIFT_GUIDE_WORDS_ES } from "@/content/giftGuidesEs";
import SecretSanta from "@/pages/info/giftGuides/fun/SecretSanta";
import { saveSantaLast } from "@/pages/info/giftGuides/fun/santaLastDraw";
import { sponsorPage as C } from "@/content/sponsorPage";
import { ClaimSection } from "@/components/sponsor/ClaimSection";
import type { SponsorPublicState, SponsorSubmitResult } from "@/lib/sponsor/types";
import SponsorPage from "@/pages/sponsor/SponsorPage";
import { DESIGN_SETS } from "@/content/printables";
import { PRINTABLES_WORDS as PRINTABLE_WORDS } from "@/content/printablesMaker";
import ResetPassword from "@/pages/auth/ResetPassword";
import Unsubscribe from "@/pages/auth/Unsubscribe";
import { ReferralCodeField } from "@/pages/auth/signup/ReferralCodeField";
import { StillNeededList } from "@/pages/auth/completeProfile/StillNeededList";
import { t } from "@/lib/i18n/language";
import { gatedPageNotice } from "@/pages/auth/loginNotice";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { esFrontDoor } from "@/lib/i18n/esFrontDoor";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { enScreens } from "@/lib/i18n/enScreens";
import { es } from "@/lib/i18n/es";

const code = (f: string) => blankComments(readFileSync(f, "utf8"));

afterEach(() => cleanup());

freezeSponsorSeason();

describe("Q5-124 gift guides + 25 Days", () => {
  beforeEach(() => localStorage.clear());

  it("FTU-1041 FTU-1516 FTU-1042: Secret Santa says to include yourself, and the done screen names the real link end date", () => {
    expect(FUN_WORDS.santaLead).toContain("yours too if you're playing");
    expect(FUN_WORDS.santaKeepNote).toContain("or a month after your exchange day if that's later");
    // A Jan 20 exchange keeps its links until Feb 20 (santaExpiry): the done screen says that date, not "Jan 15".
    saveSantaLast({ code: "abcdef0123", names: ["Ann", "Ben", "Cal"], tokens: ["a", "b", "c"].map((c) => c.repeat(64)), createdAt: "2026-12-04T15:00:00Z", expiresAt: "2027-02-20T18:00:00Z", sent: [] });
    const { container } = render(<MemoryRouter><SecretSanta /></MemoryRouter>);
    expect(container.querySelector("[data-santa-keep-until]")?.textContent).toBe("Links stop working on Feb 20. We don't save emails or phone numbers.");
    expect(container.textContent).not.toContain("Jan 15");
    expect(container.querySelector("[data-santa-playing-too]")?.textContent).toBe(FUN_WORDS.santaPlayingToo);
  });

  it("FTU-0914 FTU-1521: the Top 10 heading says it is for her; an old price reads 'See price at store' (en + es)", () => {
    expect(GIFT_GUIDE_WORDS.top10Title).toBe("Top 10 gifts for her");
    expect(GIFT_GUIDE_WORDS_ES.top10Title).toBe("Los 10 mejores regalos para ella");
    expect(GIFT_GUIDE_WORDS.priceSection["price-soon"]).toBe("See price at store");
    expect(GIFT_GUIDE_WORDS_ES.priceSection?.["price-soon"]).toBe("Ver precio en la tienda");
  });

  const ST: SponsorPublicState = { on: true, greetingBrand: null, dayCounts: {}, maxPerDay: null, wall: [], testimonials: [], stats: {}, hasFounderPhoto: false };
  function fillValid() {
    fireEvent.change(screen.getByLabelText(C.claim.form.brandName), { target: { value: "Bayou Candles" } });
    fireEvent.change(screen.getByLabelText(C.claim.form.contactName), { target: { value: "Ann Test" } });
    fireEvent.change(screen.getByLabelText(C.claim.form.email), { target: { value: "ann@example.com" } });
    fireEvent.change(screen.getByLabelText(C.claim.form.prizeDescription), { target: { value: "A candle set" } });
    fireEvent.click(screen.getByRole("checkbox", { name: C.claim.anyDay }));
    fireEvent.click(document.getElementById("lh25-agree")!);
  }
  async function submitWith(result: SponsorSubmitResult) {
    render(<ClaimSection state={ST} greetingBrand={null} refCode={null} onSubmit={async () => result} />);
    fillValid();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: C.claim.form.submit })); });
  }

  describe("the /sponsor form on Dec 10, 2026", () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-10T18:00:00Z")); });
    afterEach(() => vi.useRealTimers());

    it("FTU-1104: a day that started while the form was open is 'already started' and its tile reads Done, not Full", async () => {
      await submitWith({ ok: false, kind: "full", fullDays: [4, 20] });
      const banner = screen.getByRole("alert").textContent ?? "";
      expect(banner).toContain("December 4's giveaway has already started");
      expect(banner).toContain("Sorry, December 20 just filled up.");
      expect(banner).not.toContain("December 4 just filled up");
      expect(screen.getByRole("button", { name: /^December 4, / }).getAttribute("aria-label")).toBe(`December 4, ${C.claim.done}`);
      expect(screen.getByRole("button", { name: /^December 20, / }).getAttribute("aria-label")).toBe(`December 20, ${C.claim.full}`);
    });

    it("FTU-1105: a field the server refused says what to fix and takes focus there, with no 'Something went wrong'", async () => {
      await submitWith({ ok: false, kind: "invalid", errors: { email: "email" } });
      const alerts = screen.getAllByRole("alert").map((a) => a.textContent).join(" | ");
      expect(alerts).toContain(C.claim.errors.fixField);
      expect(alerts).not.toContain(C.claim.errors.generic);
      expect(document.activeElement).toBe(screen.getByLabelText(C.claim.form.email));
    });

    it("FTU-1107 FTU-1491: the thank-you says the email just went to that address, where the address is, and who to ask if it never comes", async () => {
      await submitWith({ ok: true, days: [], anyDay: true });
      expect(screen.getByTestId("sponsor-thanks-emailed").textContent).toBe("We just emailed ann@example.com a copy with the next steps. Not in your inbox within an hour? Check spam, or email admin@louisianahelpr.com.");
      expect(screen.getByTestId("sponsor-thanks-ship").textContent).toBe(`${C.thankYou.shipTo} ${C.thankYou.shipInEmail}`);
    });
  });

  it("FTU-1491: an unsent sponsor confirmation is logged once (no email) and the admin email says so", () => {
    const fn = code("supabase/functions/sponsor-25days/index.ts");
    const send = fn.slice(fn.indexOf("async function sendEmails("), fn.indexOf("async function sendConfirmation("));
    expect(send).toMatch(/if \(!key\) \{[\s\S]*?await logConfirmationNotSent\(admin, 'resend_key_missing', s\.brandName\)[\s\S]*?return/);
    expect(send).toContain("if (!confirmed) await logConfirmationNotSent(admin, 'send_failed', s.brandName)");
    const log = fn.slice(fn.indexOf("async function logConfirmationNotSent("), fn.indexOf("async function sendEmails("));
    expect(log).toContain("reason: 'sponsor_confirmation_not_sent'");
    expect(log).toContain("context: { why, brand }");
    expect(log).not.toMatch(/email/);
    const conf = fn.slice(fn.indexOf("async function sendConfirmation("), fn.indexOf("async function sendAdminNotice("));
    expect(conf).toMatch(/catch \(e\) \{[\s\S]*?return false/);
    expect(fn).toContain("${confirmed ? '' : '[Confirmation NOT sent] '}New 25 Days sponsor");
  });
});

describe("Q5-132 printables + 25 Days pages", () => {
  it("V-538: the gift-tag set says it is a set of looks, and the mix box says what it does", () => {
    expect(DESIGN_SETS["vintage-scallop"]).toBe("Vintage scallops (set of 9)");
    expect(PRINTABLE_WORDS.mixDesigns("tag")).toBe("Mix it up: each tag on the page gets a different design");
    expect(PRINTABLE_WORDS.mixDesigns("page")).toBe("Mix it up: each page gets a different design");
    const maker = code("src/pages/info/giftGuides/printables/NameMaker.tsx");
    expect(maker).toContain("{W.mixDesigns(product.unit)}");
    expect(maker).toContain('{product.designs.some((d) => d.set) && <p className="pr-hint" data-printable-set-hint="">{W.designSetHint}</p>}');
  });

  it("FTU-1143: with the 25 Days switch off, /25days and /sponsor say the giveaways aren't on, link the winners and home, never 'Page not found'", async () => {
    for (const path of ["/25days", "/sponsor"]) {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { unmount } = render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/25days" element={<SponsorPage />} />
              <Route path="/sponsor" element={<SponsorPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      await waitFor(() => expect(screen.getByTestId("sponsor-ended")).toBeTruthy());
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(C.ended.title);
      expect(screen.getByRole("link", { name: C.ended.facebook }).getAttribute("href")).toBe(C.links.facebookPage);
      expect(screen.getByRole("link", { name: C.ended.home }).getAttribute("href")).toBe("/");
      expect(document.body.textContent).not.toMatch(/not found|doesn.t exist|random/i);
      unmount();
    }
  });

  it("FTU-1114: the 25 Days page sits below the iOS status bar, using the insets resolved at :root", () => {
    const css = readFileSync("src/pages/sponsor/sponsor.css", "utf8");
    const root = css.slice(css.indexOf(".lh25 {"), css.indexOf("}", css.indexOf(".lh25 {")));
    expect(root).toContain("padding-top: var(--safe-area-top, 0px);");
    expect(root).toContain("padding-bottom: var(--safe-area-bottom, 0px);");
    expect(root).not.toContain("env(safe-area-inset");
  });
});

describe("Q5-121 front door", () => {
  beforeEach(() => { session.value = null; window.location.hash = ""; });

  it("FTU-0026: a dead reset link in a signed-in browser shows the expired panel and who is signed in, never the form; 'Passwords match' is 13px", async () => {
    session.value = { user: { email: "tablet@example.com" } };
    window.location.hash = "#error=access_denied&error_description=Email+link+is+invalid+or+has+expired";
    const { container } = render(<MemoryRouter initialEntries={["/reset-password"]}><ResetPassword /></MemoryRouter>);
    await waitFor(() => expect(container.querySelector("[data-reset-signed-in-as]")).not.toBeNull());
    expect(container.querySelector("[data-reset-signed-in-as]")?.textContent).toBe("You’re logged in as tablet@example.com. To change this account’s password, use You › Settings › Account and security.");
    expect(container.querySelector("form")).toBeNull();
    expect(screen.getByRole("heading").textContent).toBe("Reset your password");
    expect(code("src/pages/auth/ResetPassword.tsx")).toMatch(/className="inline-flex items-center gap-1 text-ds-13"\s+style=\{\{ color: "hsl\(var\(--primary\)\)" \}\}/);
  });

  it("FTU-0029: helper sign-ups get their line, Log in keeps the typed email, the reset form names the account, and 'Use a different account' is 13px", async () => {
    const signup = code("src/pages/auth/Signup.tsx");
    expect(signup).toContain('(searchParams.get("intent") === "helper" ? t("signup.helperSubtitle") : undefined)');
    expect(enScreens["signup.helperSubtitle"]).toBe("Sign up to find paid work near you.");
    expect(es["signup.helperSubtitle"]).toBeTruthy();
    expect(signup).toContain('navigate("/login", { state: { email: email.trim() } });');
    expect(code("src/pages/auth/Login.tsx")).toMatch(/data-login-different-account=""\s+className="w-full text-center text-ds-13/);
    session.value = { user: { email: "me@example.com" } };
    const { container } = render(<MemoryRouter initialEntries={["/reset-password"]}><ResetPassword /></MemoryRouter>);
    await waitFor(() => expect(container.querySelector("[data-reset-username]")).not.toBeNull());
    const u = container.querySelector<HTMLInputElement>("[data-reset-username]")!;
    expect(u.getAttribute("autocomplete")).toBe("username");
    expect(u.value).toBe("me@example.com");
  });

  it("V-070: 'Have a referral code?' is 14px in the link colour, on a 44px row", () => {
    const { getByTestId } = render(<MemoryRouter><ReferralCodeField referralCode="" setReferralCode={() => {}} inputCls="" labelCls="" /></MemoryRouter>);
    const cls = getByTestId("referral-code-toggle").className.split(/\s+/);
    expect(cls).toEqual(expect.arrayContaining(["text-ds-14", "text-primary", "min-h-11"]));
    expect(cls).not.toContain("text-ds-12");
  });

  it("V-073 V-074: the while-you-wait links are small buttons in one row; step 2 has its own Log in link", () => {
    const pend = code("src/pages/auth/SignupPending.tsx");
    const row = pend.slice(pend.indexOf('data-pending-while-row=""'), pend.indexOf("</nav>", pend.indexOf('data-pending-while-row=""')));
    expect(row.match(/<Button asChild variant="outline" size="sm">/g)?.length).toBe(3);
    expect(row).not.toContain("w-full");
    expect(pend).toMatch(/wl\("fd\.pend\.step2OtherLead", "Opened it in another browser or app\?"\)\}\{" "\}\s+<Link to="\/login"/);
    expect(pend).not.toContain("Log in below");
  });

  it("V-658 V-659 FTU-0576 FTU-0577: unsubscribe names Louisiana Helpr, tells the truth about job emails, can be redone, and its footnote is 14px for people with or without an account", async () => {
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) =>
      new Response(JSON.stringify({ status: String(init.body).startsWith("action=resubscribe") ? "resubscribed" : "unsubscribed", list: "promotions" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const E = "bWVtYmVyQGV4YW1wbGUuY29t";
      window.history.replaceState(null, "", "/unsubscribe");
      const bad = render(<MemoryRouter initialEntries={[`/unsubscribe?e=${E}`]}><Unsubscribe /></MemoryRouter>);
      expect(screen.getByRole("heading", { name: "Stop emails from Louisiana Helpr" })).toBeTruthy();
      expect(bad.container.textContent).toContain("This unsubscribe link isn’t working, but you can still stop emails below.");
      const foot = bad.container.querySelector("[data-unsub-profile-link]")!.parentElement!;
      expect(foot.className.split(/\s+/)).toContain("text-ds-14");
      expect(foot.textContent).toBe("Have an account? Pick which emails you get in You › Notifications.");
      bad.unmount();

      const jobs = render(<MemoryRouter initialEntries={[`/unsubscribe?e=${E}&sig=s1&list=job_matches`]}><Unsubscribe /></MemoryRouter>);
      expect(jobs.container.textContent).toContain("about new jobs near you (at most one email a day), including jobs from your saved searches");
      expect(jobs.container.textContent).not.toContain("each time a new job is posted");
      jobs.unmount();

      render(<MemoryRouter initialEntries={[`/unsubscribe?e=${E}&sig=s1`]}><Unsubscribe /></MemoryRouter>);
      fireEvent.click(screen.getByRole("button", { name: "Unsubscribe" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Resubscribe" })).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Resubscribe" }));
      await waitFor(() => expect(screen.getByRole("heading", { name: "You’re resubscribed" })).toBeTruthy());
      expect(screen.getByText("member@example.com will get the same emails it got before.")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Unsubscribe" }), "a mis-tap can be undone on the page").toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("FTU-0161: Log in from an open Declutter item names buying (or asking), not seeing", () => {
    expect(gatedPageNotice("/declutter/item/abc", "buy")).toBe("Log in to buy this item or make an offer.");
    expect(gatedPageNotice("/declutter/item/abc", "buy_only")).toBe("Log in to buy this item.");
    expect(gatedPageNotice("/declutter/item/abc", "ask")).toBe("Log in to ask for this item.");
    expect(gatedPageNotice("/declutter/item/abc", null)).toBe("Log in to see this item.");
    expect(code("src/components/declutter/DeclutterGuest.tsx")).toContain('&reason=${free ? "ask" : offers ? "buy" : "buy_only"}');
  });

  it("FTU-0125: with one thing left, the box names it once (no 'Next:' over the list); with two it keeps 'Next:'", () => {
    const one = render(<StillNeededList allComplete={false} t={t} checklist={[{ label: "Full name", step: "name", done: false }, { label: "City", step: "city", done: true }]} />);
    expect(one.container.textContent).not.toMatch(/Next:/);
    expect(one.container.textContent).toContain("Full name");
    one.unmount();
    const two = render(<StillNeededList allComplete={false} t={t} checklist={[{ label: "Full name", step: "name", done: false }, { label: "City", step: "city", done: false }]} />);
    expect(two.container.textContent).toMatch(/Next:/);
  });

  it("FTU-0135: the photo line names the formats and the wrong-type note says what to try (en + es)", () => {
    expect(enScreens["profileGate.photoTapAdd"]).toBe("Profile photo (optional) · tap to add · JPG, PNG or WebP");
    expect(enScreens["profileGate.fileType"]).toBe("{label}: that file type isn't supported. Try a JPG or PNG.");
    expect(es["profileGate.photoTapAdd"]).toContain("JPG, PNG o WebP");
    expect(es["profileGate.fileType"]).toContain("Pruebe con JPG o PNG.");
  });

  it("every new front-door and notice key has its Spanish twin", () => {
    for (const k of ["fd.reset.signedInAs", "fd.unsub.manageLink", "fd.pend.step2OtherLead", "fd.pend.step2OtherLink"] as const) {
      expect(enFrontDoor[k], k).toBeTruthy();
      expect((esFrontDoor as Record<string, string>)[k], k).toBeTruthy();
    }
    for (const k of ["ln.d.buy", "ln.d.buyOnly", "ln.d.ask"] as const) {
      expect(enPublic[k], k).toBeTruthy();
      expect((esPublic as Record<string, string>)[k], k).toBeTruthy();
    }
  });
});
