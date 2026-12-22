/**
 * Fix queue 1203, packet Q3-39 (front door: ban screen, You page, Jobs settings, Money, guest Declutter, consent step).
 *
 * @mutate src/pages/auth/AccountBanned.tsx | const banReason = ban?.reason?.trim() \|\| (violations?.[0] ? violationNote(violations[0]) : null); | const banReason = ban?.reason?.trim() \|\| null;
 * @mutate src/pages/auth/AccountBanned.tsx | const subline = !isPermanent && (reviewOpen \|\| isPendingBanReview(violations)) | const subline = false
 * @mutate src/pages/auth/AccountBanned.tsx | {violations && <BanHistoryList rows={violations} lang={lang} />} | {null}
 * @mutate src/components/profile/profileLanding/YouMenu.tsx |   { key: "support", label: "Contact support" }, |   { key: "support", label: "Talk to a real person" },
 * @mutate src/lib/i18n/enYourPage.ts | "yp.you.cap.support": "Messages to our team", | "yp.you.cap.support": "Help",
 * @mutate src/components/profile/PaymentMethods.tsx | <Link to={REMOVE_CARD_HELP} className="link-standard" data-remove-card-help="">{t("acct.paymentMethodsRemoveLink")}</Link> | {t("acct.paymentMethodsRemoveLink")}
 * @mutate src/components/profile/profileLanding/YourActivity.tsx | onClick={() => navigate(openShop ? "/shops/mine" : next ? next.to : t.to)} | onClick={() => navigate(openShop ? "/shops/mine" : t.to)}
 * @mutate src/components/profile/profileLanding/YourActivity.tsx | (next ? `${tr("yp.you.count.none")} · ${tr(next.key)}` : tr("yp.you.count.none")) | tr("yp.you.count.none")
 * @mutate src/lib/i18n/enJobsSettings.ts | "jset.group.post": "When you hire help", | "jset.group.post": "When you post",
 * @mutate src/lib/i18n/enJobsSettings.ts | "jset.availability.desc": "Your weekly hours and 'Available right now'", | "jset.availability.desc": "Weekly hours & the available-now signal",
 * @mutate src/components/profile/earningsTab/MoneyRecordRows.tsx |     { key: "gift_card", title: t("mny.giftCards"), sub: t("mny.giftCardsSub") }, |
 * @mutate src/lib/i18n/enPublic.ts | "pub.how.sellSide": "Buy or sell on Declutter", | "pub.how.sellSide": "Declutter",
 * @mutate src/pages/auth/completeProfile/consentMoreToCome.ts |   return isFullProfileRoute(next) && !isAppleAccount(user) && !(profile?.full_name ?? "").trim(); |   return true;
 * @mutate src/pages/auth/completeProfile/consentMoreToCome.ts | declutter\/(?:sell\|move) | declutter\/(?:sell\|move\|wanted\/new)
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";

type Row = Record<string, unknown>;
const tables: { user_bans: Row | null; user_violations: Row[] } = { user_bans: null, user_violations: [] };

vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    const result = () => (table === "user_violations" ? { data: tables.user_violations, error: null } : { data: tables.user_bans, error: null });
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "in", "neq", "gte", "is"]) b[m] = () => b;
    b.maybeSingle = async () => result();
    b.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, bad);
    return b;
  };
  return {
    supabase: {
      auth: {
        getSession: async () => ({ data: { session: null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
      functions: { invoke: async () => ({ data: null, error: null }) },
      rpc: async () => ({ data: null, error: null }),
      from: (t: string) => builder(t),
    },
  };
});

const currentUser = {
  user: { id: "u1", email: "x@example.com", identities: [{ provider: "email" }] },
  profile: { ban_status: "temp_banned", auto_suspended_until: null as string | null },
  isLoading: false,
};
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => currentUser }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

const read = (p: string) => readFileSync(p, "utf8");
const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (node: ReactNode, path = "/") => (
  <QueryClientProvider client={qc()}><MemoryRouter initialEntries={[path]}>{node}</MemoryRouter></QueryClientProvider>
);

beforeAll(() => {
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
});
afterEach(() => {
  cleanup();
  tables.user_bans = null;
  tables.user_violations = [];
});

describe("Q3-39", () => {
  it("FTU-1632: a lockout with no user_bans row shows the newest strike's reason, the review line and what happened", async () => {
    const { default: AccountBanned } = await import("@/pages/auth/AccountBanned");
    tables.user_violations = [
      { violation_type: "no_show", description: "[no_show] Missed two booked jobs in a row (bypass: previous strike forgiven)", action_taken: "pending_ban_review", created_at: "2026-12-05T15:00:00Z" },
      { violation_type: "no_show", description: "Did not show up for a yard job", action_taken: "warning", created_at: "2026-11-20T15:00:00Z" },
      { violation_type: "low_ratings", description: "team note: avg 2.1 over 5 jobs", action_taken: "none", created_at: "2026-11-01T15:00:00Z" },
    ];
    currentUser.profile = { ban_status: "temp_banned", auto_suspended_until: "2026-12-12T18:00:00Z" };
    render(wrap(<AccountBanned />, "/account-banned"));
    await screen.findByText("Missed two booked jobs in a row", { selector: "p" });
    const text = document.body.textContent ?? "";
    expect(text).toContain("Reason");
    expect(text).toMatch(/Our team is reviewing your account and will decide by .*Dec.*12.*This can end in a permanent ban\./);
    expect(text).not.toContain("You’ll regain access once the suspension period ends.");
    const history = document.querySelector("[data-ban-history]");
    expect(history?.textContent).toContain("What happened");
    expect(history?.textContent).toContain("Did not show up for a yard job");
    // a low-ratings row's stored text is a note to our team, never shown to the member
    expect(text).not.toContain("team note");
    expect(text).not.toContain("bypass");
  });

  it("FTU-1632: a plain suspension (no review) keeps the time-limited line; the user_bans reason still wins", async () => {
    const { default: AccountBanned } = await import("@/pages/auth/AccountBanned");
    tables.user_bans = { ban_type: "temporary", reason: "Fraud report confirmed", expires_at: null };
    tables.user_violations = [{ violation_type: "admin_action", description: "Some other note", action_taken: "suspension", created_at: "2026-12-05T15:00:00Z" }];
    currentUser.profile = { ban_status: "temp_banned", auto_suspended_until: null };
    render(wrap(<AccountBanned />, "/account-banned"));
    await screen.findByText("Fraud report confirmed");
    expect(document.body.textContent).toContain("You’ll regain access once the suspension period ends.");
    expect(screen.queryByText("Some other note")).toBeNull();
    const { esFrontDoor } = await import("@/lib/i18n/esFrontDoor");
    const es = esFrontDoor as Record<string, string>;
    for (const k of ["fd.banHist.reviewBy", "fd.banHist.reviewNoDate", "fd.banHist.title"]) expect(es[k], k).toBeTruthy();
    expect(es["fd.banHist.reviewBy"]).toContain("{date}");
  });

  it("FTU-0603 FTU-1414: the You row carries the screen's title, Contact support, with a line naming what is there; Spanish too", async () => {
    const { YouMenuList, youStaticCaptions, YOU_ROWS } = await import("@/components/profile/profileLanding/YouMenu");
    const { TAB_TITLES } = await import("@/pages/profile/types");
    expect(YOU_ROWS.find((r) => r.key === "support")?.label).toBe(TAB_TITLES.support);
    render(<YouMenuList captions={youStaticCaptions()} onSelect={() => {}} />);
    const row = document.querySelector('[data-you-row="support"]') as HTMLElement;
    expect(row.querySelector("[data-you-label]")?.textContent).toBe("Contact support");
    expect(row.querySelector("[data-you-caption]")?.textContent).toBe("Messages to our team");
    const { esYourPage } = await import("@/lib/i18n/esYourPage");
    expect(esYourPage["yp.you.row.support"]).toBe("Contactar a soporte");
    expect(esYourPage["yp.you.cap.support"]).toBe("Mensajes a nuestro equipo");
    expect(read("src/components/profile/SupportInline.tsx")).not.toContain('the title already says "Talk to a real person"');
  });

  it("FTU-1417: Settings' saved-card line links 'message us from Help' to Help on the payments topic, in both languages", async () => {
    const src = read("src/components/profile/PaymentMethods.tsx");
    expect(src).toContain('const REMOVE_CARD_HELP = "/profile?tab=support&topic=payments";');
    expect(src).toMatch(/<Link to=\{REMOVE_CARD_HELP\}[^>]*>\{t\("acct\.paymentMethodsRemoveLink"\)\}<\/Link>/);
    const { enAccount } = await import("@/lib/i18n/enAccount");
    const { esAccount } = await import("@/lib/i18n/esAccount");
    expect(enAccount["acct.paymentMethodsRemoveLink"]).toBe("Trouble removing a card? Message us from Help.");
    expect(`${enAccount["acct.paymentMethodsKept"]} ${enAccount["acct.paymentMethodsRemoveLink"]}`).toBe(enAccount["acct.paymentMethodsBodyJob"]);
    expect(`${esAccount["acct.paymentMethodsKept"]} ${esAccount["acct.paymentMethodsRemoveLink"]}`).toBe(esAccount["acct.paymentMethodsBodyJob"]);
  });

  it("FTU-0602 FTU-1431: a 0 activity tile says 'None yet' and the next step, and opens that place", async () => {
    vi.resetModules();
    vi.doMock("@/pages/home/homeDashboard/useHomeSummary", () => ({
      useHomeSummary: () => ({ counts: { posted: 0, selling: 0, buying: 0, shopOrders: 0 }, countsKnown: { posted: true, working: true, selling: true, buying: true, shopOrders: true } }),
    }));
    vi.doMock("@/hooks/useActivityData", () => ({ useActivityData: () => ({ appliedApps: [] }) }));
    vi.doMock("@/components/profile/profileLanding/openActivitySections", () => ({
      useOpenActivitySections: () => ({ open: [{ key: "jobs", path: "/jobs", label: "Jobs" }, { key: "declutter", path: "/declutter", label: "Declutter" }], closed: [] }),
    }));
    const { YourActivity } = await import("@/components/profile/profileLanding/YourActivity");
    let at = "";
    const Where = () => { at = useLocation().pathname + useLocation().search; return null; };
    render(wrap(<><YourActivity /><Where /></>, "/profile"));
    const tiles = screen.getAllByRole("button").map((b) => b.textContent);
    expect(tiles).toEqual([
      // Fix queue 1203 V-301 (Q3-21): the tiles read "I posted", "I'm doing", "I'm buying", "I'm selling".
      "Jobs I posted · None yet · Post a job", "Jobs I'm doing · None yet · Find work",
      "Declutter I'm buying · None yet · Browse deals", "Declutter I'm selling · None yet · Sell something",
    ]);
    fireEvent.click(screen.getAllByRole("button")[0]);
    await waitFor(() => expect(at).toBe("/post-job"));
    fireEvent.click(screen.getAllByRole("button")[3]);
    await waitFor(() => expect(at).toBe("/declutter/sell"));
    const { esYourPage } = await import("@/lib/i18n/esYourPage");
    for (const k of ["posted", "working", "buying", "selling"] as const) expect(esYourPage[`yp.you.next.${k}`], k).toBeTruthy();
    vi.doUnmock("@/pages/home/homeDashboard/useHomeSummary");
    vi.doUnmock("@/hooks/useActivityData");
    vi.doUnmock("@/components/profile/profileLanding/openActivitySections");
  });

  it("V-145: the Jobs settings heads say hire help / do jobs for others, in both languages", async () => {
    const { JOBS_SETTINGS_GROUPS } = await import("@/components/profile/profileLanding/jobsSettingsGroups");
    const { enJobsSettings } = await import("@/lib/i18n/enJobsSettings");
    const { esJobsSettings } = await import("@/lib/i18n/esJobsSettings");
    expect(JOBS_SETTINGS_GROUPS.map((g) => g.title)).toEqual(["All your jobs", "When you hire help", "When you do jobs for others"]);
    expect(enJobsSettings["jset.group.post"]).toBe("When you hire help");
    expect(enJobsSettings["jset.group.work"]).toBe("When you do jobs for others");
    expect(esJobsSettings["jset.group.post"]).toBe("Cuando contrata ayuda");
    expect(esJobsSettings["jset.group.work"]).toBe("Cuando hace trabajos para otros");
  });

  it("V-147: the Availability line names weekly hours and 'Available right now', no 'available-now signal', in both languages", async () => {
    const { JOBS_SETTINGS_GROUPS } = await import("@/components/profile/profileLanding/jobsSettingsGroups");
    const { enJobsSettings } = await import("@/lib/i18n/enJobsSettings");
    const { esJobsSettings } = await import("@/lib/i18n/esJobsSettings");
    const row = JOBS_SETTINGS_GROUPS.flatMap((g) => g.items).find((i) => i.key === "availability");
    expect(row).toBeTruthy();
    for (const line of [row?.desc ?? "", enJobsSettings["jset.availability.desc"]]) {
      expect(line).toBe("Your weekly hours and 'Available right now'");
      expect(line).not.toMatch(/signal|available-now/i);
    }
    expect(esJobsSettings["jset.availability.desc"]).toBe("Su horario semanal y 'Disponible ahora'");
  });

  it("FTU-0681: Money links Gift cards on both halves and Referrals on the Earned half", async () => {
    const { MoneyRecordRows } = await import("@/components/profile/earningsTab/MoneyRecordRows");
    const titles = () => [...document.querySelectorAll("[data-money-record-rows] button")].map((b) => b.textContent);
    render(wrap(<MoneyRecordRows showPayouts={false} />));
    expect(titles()).toEqual(["ReceiptsWhat you paid and your tax forms", "Gift cardsSend one, or use one sent to you"]);
    cleanup();
    render(wrap(<MoneyRecordRows showPayouts earned />));
    expect(titles()).toEqual([
      "Payout historyEach bank payout and what it carried", "ReceiptsWhat you paid and your tax forms",
      "Gift cardsSend one, or use one sent to you", "ReferralsYour code and $5 cash bonuses",
    ]);
    expect(read("src/components/profile/EarningsTab.tsx")).toContain("<MoneyRecordRows showPayouts={!!stripeData?.connected || stripeBones} earned />");
    const { esMoneyPages } = await import("@/lib/i18n/esMoneyPages");
    for (const k of ["mny.giftCards", "mny.giftCardsSub", "mny.referrals", "mny.referralsSub"] as const) expect(esMoneyPages[k], k).toBeTruthy();
  });

  // Owner 12-21 (quiet list): the empty Jobs page has one button, so its Declutter link is gone;
  // the How it works sheet is where a guest reads what Declutter is.
  it("FTU-0154: a guest is told what Declutter is, in both languages, and the empty page has no second link", async () => {
    const { enPublic } = await import("@/lib/i18n/enPublic");
    const { esPublic } = await import("@/lib/i18n/esPublic");
    expect((enPublic as Record<string, string>)["pub.how.sellSide"]).toBe("Buy or sell on Declutter");
    expect((esPublic as Record<string, string>)["pub.how.sellSide"]).toMatch(/Declutter/);
    expect(read("src/components/sections/GuestHowItWorks.tsx")).toContain("pub.how.sellSide");
    expect(read("src/components/dashboard/GuestEmptyStateActions.tsx")).not.toContain("declutterWhileYouWait");
    expect(read("src/lib/browseShellCards.mjs")).not.toContain("Browse used items for sale");
  });

  it("FTU-0109 FTU-0134: 'Two quick steps' only when the gate shows the details form next; the step says what Helpr is", async () => {
    const { consentMoreToCome, isFullProfileRoute } = await import("@/pages/auth/completeProfile/consentMoreToCome");
    const google = { app_metadata: { provider: "google" } };
    const apple = { app_metadata: { provider: "apple" } };
    expect(consentMoreToCome({ full_name: "" }, google, "/post-job")).toBe(true);
    expect(consentMoreToCome({ full_name: "Ann Lee" }, google, "/post-job")).toBe(false); // Google gave a name
    expect(consentMoreToCome({ full_name: null }, apple, "/post-job")).toBe(false); // Apple is never asked for one
    expect(consentMoreToCome({ full_name: null }, google, "/book/abc")).toBe(false); // no fullProfile gate
    expect(consentMoreToCome({ full_name: null }, google, "/declutter/wanted/new")).toBe(false);
    expect(consentMoreToCome({ full_name: null }, google, "/declutter/sell?draft=1")).toBe(true);
    // Every App.tsx route that passes fullProfile, and no other, is a full-profile route.
    const app = read("src/App.tsx");
    const gated = [...app.matchAll(/<Route path="([^"]+)"[^\n]*<ProtectedRoute[^>]*\bfullProfile\b/g)].map((m) => m[1]);
    expect(gated.length).toBeGreaterThan(6);
    // FTU-0886 (Q4-51): the shop pages ask the same name step from inside ShopsGate (FullProfileGate), so a closed Shops
    // shows Coming soon first. The step still comes next on them, so they are full-profile routes too.
    for (const [path, file] of [["/shops/mine", "src/pages/shops/ShopEditPage.tsx"], ["/shops/dashboard", "src/pages/shops/ShopDashboardPage.tsx"]]) {
      expect(read(file), file).toMatch(/<FullProfileGate>/);
      expect(app).toMatch(new RegExp(`<Route path="${path}" element=`));
      gated.push(path);
    }
    for (const p of gated) expect(isFullProfileRoute(p.replace(/:[^/]+/g, "x1")), p).toBe(true);
    const ungated = [...app.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]).filter((p) => !gated.includes(p));
    expect(ungated.length).toBeGreaterThan(20);
    for (const p of ungated) expect(isFullProfileRoute(p.replace(/:[^/]+/g, "x1")), p).toBe(false);
    expect(read("src/pages/auth/CompleteProfile.tsx")).toContain("moreToCome={consentMoreToCome(profile, user, nextDestination)}");
    const { enScreens } = await import("@/lib/i18n/enScreens");
    const { es } = await import("@/lib/i18n/es");
    expect(enScreens["profileGate.consentIntro"]).toBe("One account to hire help, find work, and buy or sell nearby. Agree to the rules and confirm your age, then you’re in.");
    expect(es["profileGate.consentIntro"]).toMatch(/^Una cuenta para contratar ayuda/);
  });
});
