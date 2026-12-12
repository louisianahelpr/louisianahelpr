/**
 * Fix queue 12-3 Q3-28: You, profiles, settings (referrals, schedule, licenses, edit profile, own profile).
 *
 * @mutate src/components/ReferralSection.tsx | {wordInLang("ref.cashOutTitle2", "Cash out to your bank")} | {wordInLang("ref.cashOutTitle", "Cash out credits")}
 * @mutate src/components/profile/ScheduleTab.tsx |   { value: "working", label: "Working" }, |   { value: "applied", label: "Applied" },
 * @mutate src/components/profile/profileEditForm/TrustMarksCard.tsx |   const bankLabel = wordInLang("pef.trustBank", "Bank for getting paid"); |   const bankLabel = "Payout bank";
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enReferral } from "@/lib/i18n/enReferral";
import { esReferral } from "@/lib/i18n/esReferral";
import { enScreens } from "@/lib/i18n/enScreens";
import { es } from "@/lib/i18n/es";

const h = vi.hoisted(() => ({
  referral: {} as Record<string, unknown>,
  shared: [] as { text?: string; url?: string }[],
}));

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/hooks/useReferralData", () => ({
  useReferralData: () => ({ data: h.referral, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/lib/nativeShare", () => ({
  shareNative: vi.fn(async (o: { text?: string; url?: string }) => { h.shared.push(o); return "shared"; }),
  copyToClipboard: vi.fn(async () => true),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    // A member who joined an hour ago: the "Referral code" card shows (7-day window).
    auth: { getSession: async () => ({ data: { session: { user: { created_at: new Date(Date.now() - 3_600_000).toISOString() } } } }) },
    rpc: vi.fn(async () => ({ data: null, error: null })),
    functions: { invoke: vi.fn(async () => ({ data: null, error: null })) },
  },
}));
vi.mock("@/hooks/useIdentityCheckOn", () => ({ useIdentityCheckOn: () => true, useIdentityCheckStatus: () => ({ on: true, settled: true }) }));

import ReferralSection from "@/components/ReferralSection";
import { CredentialCard } from "@/components/profile/credentialsTab/CredentialCard";
import { CredentialsSummaryCard } from "@/components/profile/credentialsTab/CredentialsNotices";
import { TrustMarksCard } from "@/components/profile/profileEditForm/TrustMarksCard";
import type { Profile } from "@/components/profile/profileEditForm/types";
import { OwnProfileActions } from "@/pages/user/BookMeShareButton";

const ROOT = resolve(__dirname, "../../..");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

const wrap = (ui: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );

const CREDIT = { id: "c1", amount: 5, redeemed: false, source: "referrer_bonus", created_at: "2026-12-01T00:00:00Z" };

beforeEach(() => {
  h.referral = { referralCode: "FUHNW3", credits: [CREDIT], referralCount: 1, hasStripeAccount: true };
  h.shared.length = 0;
});

describe("Referrals (Q3-28)", () => {
  it("V-384 FTU-1361: the reward is money paid to your bank, never 'credits' or 'Stripe payout account'", async () => {
    wrap(<ReferralSection userId="u1" />);
    const rule = await waitFor(() => document.querySelector("[data-referral-rule]")!);
    expect(rule.textContent).toContain("Up to $25 total. It goes to your bank once you've sold something or been hired.");
    expect(rule.textContent).not.toMatch(/credits/i);
    expect(screen.getByText("Cash out to your bank")).toBeTruthy();
    const line = document.querySelector("[data-referral-cash-out-line]")!;
    expect(line.textContent).toBe("$5 to your bank, through your payout account");
    expect(line.className).not.toContain("truncate");
    const page = document.body.textContent ?? "";
    expect(page).not.toMatch(/Stripe/);
    expect(page).not.toMatch(/Cash out credits|referral credits/);
    // Spanish says the same thing.
    expect(esAccount["ref.ruleC"]).toContain("Va a su banco");
    expect(esAccount["ref.ruleC"]).not.toMatch(/créditos/);
    expect(esAccount["ref.toBank"]).toContain("banco");
    expect(esAccount["ref.cashOutTitle2"]).toBe("Cobrar a su banco");
  });

  it("FTU-0685 FTU-1361: your own code and How it works come before the friend's-code box, and the $5 rule is said once", async () => {
    wrap(<ReferralSection userId="u1" />);
    const card = await screen.findByTestId("enter-referral-code-card");
    const how = screen.getByTestId("referral-how-it-works");
    const rule = document.querySelector("[data-referral-rule]")!;
    // DOCUMENT_POSITION_FOLLOWING (4): the card comes after both.
    expect(how.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rule.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.textContent).toContain("Got a code from a friend? Add it in the next 7 days.");
    expect(card.textContent).toContain("Referral code"); // owner 10-25 title kept
    const page = (document.body.textContent ?? "").replace(/\s+/g, " ");
    expect(page.match(/once you have both finished/g)?.length).toBe(1);
    expect(page).toContain("When you have both finished a job, or a sale or purchase that was picked up or delivered, you each get $5. Free items don't count.");
    expect(esReferral["referral.bodyMany"]).toContain("{n}");
    expect(enReferral["referral.bodyOne"]).toBe("Got a code from a friend? Add it in the next {n} day.");
  });

  it("FTU-1368: the shared message says what Helpr is, and a referral sign-up link says a friend invited them", async () => {
    wrap(<ReferralSection userId="u1" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Share$/ }));
    await waitFor(() => expect(h.shared.length).toBe(1));
    expect(h.shared[0].text).toBe(
      "Join me on Louisiana Helpr: hire help, find work, or buy and sell locally. Use my code FUHNW3 and we each get $5 once we have both done a job or a Declutter sale or purchase.",
    );
    expect(h.shared[0].text).not.toMatch(/job marketplace|—/);
    expect(esAccount["ref.shareText"]).toContain("{code}");
    // Sign-up: ?ref= draws the friend-invited subtitle, in both languages.
    const signup = code("src/pages/auth/Signup.tsx");
    expect(signup).toMatch(/searchParams\.get\("ref"\)\?\.trim\(\) \? t\("signup\.refSubtitle"\)/);
    expect(enScreens["signup.refSubtitle"]).toMatch(/^A friend invited you\. Louisiana Helpr is where Louisiana neighbors hire help, find work, and buy and sell\./);
    expect((es as Record<string, string>)["signup.refSubtitle"]).toMatch(/^Un amigo lo invitó\./);
  });
});

describe("Schedule (Q3-28)", () => {
  it("FTU-0651 FTU-1396: the upcoming filter says Working for jobs you're booked on, as the Jobs tabs do", () => {
    const src = code("src/components/profile/ScheduleTab.tsx");
    const block = src.slice(src.indexOf("const UPCOMING_FILTERS"), src.indexOf("];", src.indexOf("const UPCOMING_FILTERS")));
    expect(block).toContain('{ value: "working", label: "Working" }');
    expect(block).not.toMatch(/Applied|"applied"/);
    expect(src).toContain('upcomingFilter === "working" ? assignedJobs');
  });
});

describe("Licenses & insurance (Q3-28)", () => {
  const card = (kind: "license" | "insurance") =>
    render(
      <CredentialCard
        kind={kind} url={null} reason={null} state="off" draft={undefined} on={false} removing={false}
        addInputRefs={{ current: {} }} attachDoc={() => true} setIntent={() => {}} discardDraft={() => {}}
        openDoc={() => {}} setPullBack={() => {}}
      />,
    );

  it("V-342: says it's optional, free, how long the check takes, which license and which insurance, and that a photo or PDF works", () => {
    render(<CredentialsSummaryCard anyVerified={false} licVerified={false} insVerified={false} businessName={null} />);
    expect(document.querySelector("[data-credentials-optional]")!.textContent).toBe("Optional and free. We usually check it within one business day.");
    const lic = card("license");
    const licLine = lic.container.querySelector("[data-credential-state-line]")!.textContent!;
    expect(licLine).toMatch(/electrical, plumbing, HVAC, roofing or contracting/);
    expect(licLine).toMatch(/driver's license doesn't count/);
    expect(licLine).toMatch(/photo or PDF/);
    lic.unmount();
    const ins = card("insurance");
    const insLine = ins.container.querySelector("[data-credential-state-line]")!.textContent!;
    expect(insLine).toMatch(/^General liability insurance: the one-page certificate your insurance agent can email you\./);
    expect(insLine).not.toMatch(/COI/);
    for (const k of ["cred.optionalFree", "cred.licenseIntro", "cred.insuranceIntro", "cred.licenseAttach", "cred.insuranceAttach"] as const) {
      expect(esAccount[k], k).toBeTruthy();
      expect(esAccount[k], k).not.toBe(enAccount[k]);
    }
  });
});

describe("Edit profile (Q3-28)", () => {
  const P = (over: Partial<Profile> = {}) => ({ idv_status: null, stripe_payouts_enabled: true, ...over }) as unknown as Profile;

  it("V-375: the card is named in plain words, in the same style as Recent work, says what shows as a badge, and names the bank plainly", () => {
    // FTUD-279: the badge line is for members who work jobs (skills set); Declutter-only sellers read another line.
    render(<MemoryRouter><TrustMarksCard profile={P({ skills: "Yard work" } as Partial<Profile>)} phone="(337) 555-0142" /></MemoryRouter>);
    const heading = document.querySelector("[data-trust-heading]")!;
    expect(heading.tagName).toBe("H2");
    expect(heading.textContent?.trim()).toBe("Checks on your account");
    expect(heading.className).not.toMatch(/uppercase|tracking-/);
    expect(heading.className.split(" ")).toEqual(expect.arrayContaining(["text-ds-13", "font-semibold"]));
    expect(document.querySelector("[data-trust-badges]")!.textContent).toBe(
      "A checked ID, license or insurance shows as a badge on your profile, so neighbors know you're real.",
    );
    const text = (document.body.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("Bank for getting paid");
    expect(text).not.toMatch(/Trust marks|Payout bank/);
    expect(esAccount["pef.trustHeading"]).toBeTruthy();
    expect(esAccount["pef.trustBank"]).toBe("Banco para recibir pagos");
  });
});

describe("Own public profile (Q3-28)", () => {
  it("V-195: on a phone, Share and Edit carry words, not bare icons", () => {
    render(<MemoryRouter><OwnProfileActions userId="u1" displayName="Eli B." /></MemoryRouter>);
    const share = screen.getByTestId("own-profile-book-me");
    const short = share.querySelector("[data-own-share-short]")!;
    expect(short.textContent).toBe("Share");
    expect(short.className).toBe("sm:hidden");
    const edit = screen.getByTestId("own-profile-edit");
    expect(edit.textContent?.trim()).toBe("Edit");
    expect(edit.querySelector("span")!.className).not.toContain("hidden");
    expect(edit.getAttribute("aria-label")).toBe("Edit profile");
  });
});
