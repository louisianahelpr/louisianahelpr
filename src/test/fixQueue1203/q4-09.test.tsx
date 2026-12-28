/**
 * Fix queue 12-3 Q4-09 (You, profiles, settings). One test per finding, named by its id.
 *
 * @mutate src/components/profile/ProfileEditForm.tsx | {wordInLang("pef.phonePrivate", "Never shown to neighbors. We use it to fill in text alerts and Stripe's bank form for you.")} | {null}
 * @mutate src/components/profile/ProfileEditForm.tsx |     if (dirty) setConfirmPreview(true);\n    else navigate | navigate
 * @mutate src/components/profile/ProfileEditForm.tsx |     if (!dirty && profile?.user_id) navigate(memberProfilePath(profile.user_id)); |     if (profile?.user_id) navigate(memberProfilePath(profile.user_id));
 * @mutate src/components/profile/ProfileEditForm.tsx |   if (n === 0) return wordInLang("pef.bioHint", "A sentence or two works best"); |   if (n < 20) return `At least 20 characters (${20 - n} to go)`;
 * @mutate src/components/profile/CredentialsTab.tsx |   if (!fetched) return loadFailed ? |   if (!fetched) return false ?
 * @mutate src/components/profile/credentialsTab/CredentialsLoadFailed.tsx | export const credentialsTitle = () => wordInLang("jset.credentials.label", TAB_TITLES.credentials); | export const credentialsTitle = () => "Licensed & Insured";
 * @mutate src/components/profile/LegalTab.tsx |         title={wordInLang("settings.legal", TAB_TITLES.legal)} |         title="Legal &amp; policies"
 * @mutate src/components/profile/AvailabilityTab.tsx |         if (!data) {\n          setTodaysHours({ kind: "unsaved" }); |         if (false) {\n          setTodaysHours({ kind: "unsaved" });
 * @mutate src/components/HelperAvailability.tsx |     setNeverSaved(!data \|\| data.length === 0); |     setNeverSaved(false);
 * @mutate src/components/profile/PasswordResetCard.tsx |   return ids.length > 0 && !ids.some((i) => i.provider === "email"); |   return false;
 * @mutate src/components/profile/SignInMethodsCard.tsx | hasEmail ? "on" : "unsure"} /> | hasEmail ? "on" : "off"} />
 * @mutate src/components/profile/profileEditForm/TrustMarksCard.tsx |     credsRow,\n  ]; |   ];
 * @mutate src/components/profile/profileEditForm/TrustMarksCard.tsx |           onClick: () => navigate("/profile?tab=credentials"), |           onClick: () => navigate("/profile?tab=earnings"),
 * @mutate src/components/profile/profileEditForm/TrustMarksCard.tsx |   const licVerified = !!profile?.is_licensed && credentialLive(profile.license_status, profile.license_expires_at); |   const licVerified = !!profile?.is_licensed;
 * @mutate src/components/profile/profileEditForm/TrustMarksCard.tsx | {wordInLang("pef.trustPrivate", "Only the Louisiana Helpr team sees your phone and payout bank. They're never on your public profile.")} | {null}
 * @mutate src/components/profile/profileEditForm/PhotoNameSection.tsx | <div data-photo-name-row="" className="flex flex-col items-center text-center gap-4 sm:flex-row sm:text-left"> | <div data-photo-name-row="" className="flex items-center gap-4">
 * @mutate src/components/profile/profileEditForm/RecentWorkSection.tsx | className="grid grid-cols-3 sm:grid-cols-[repeat(6,minmax(0,8.75rem))] gap-2" | className="grid grid-cols-3 gap-2"
 * @mutate src/components/ReferralSection.tsx | <p data-referral-rule="" className="font-sans leading-snug text-ds-16" | <p data-referral-rule="" className="font-sans leading-snug text-ds-12"
 * @mutate src/hooks/useInAppLinkGuard.ts |       e.preventDefault();\n      e.stopPropagation();\n      onBlocked(to); |       onBlocked(to);
 * @mutate src/components/profile/ProfileEditForm.tsx |     if (leaveTo) {\n      setLeaveTo(null);\n      navigate(leaveTo);\n    } else onBack(); |     onBack();
 * @mutate src/components/ReferralSection.tsx |           {wordInLang("ref.howItWorks", "How it works")} |           {null}
 * @mutate src/components/profile/ProfileEditForm.tsx | data-skills-heading="" className="text-ds-16 font-bold block" | data-skills-heading="" className="text-ds-11 block"
 * @mutate src/lib/i18n/enAccount.ts | "sec.pwAria": "Change password: email me a link" | "sec.pwAria": "Email me a password reset link"
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { forwardRef, useState, type FormEvent } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

// ── Supabase: one programmable mock for every screen in this file ──────────
const db = vi.hoisted(() => ({
  credentials: { data: null as unknown, error: null as unknown },
  todayRow: { data: null as unknown, error: null as unknown },
  week: { data: [] as unknown[], error: null as unknown },
}));
vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    const self = () => q;
    for (const m of ["select", "eq", "is", "update", "insert", "delete"]) q[m] = vi.fn(self);
    q.order = vi.fn(() => Promise.resolve(table === "helper_availability" ? db.week : { data: [], error: null }));
    q.maybeSingle = vi.fn(() => Promise.resolve(table === "profiles" ? db.credentials : db.todayRow));
    q.single = vi.fn(() => Promise.resolve({ data: { available_until: null, show_near_you: false }, error: null }));
    return q;
  };
  return {
    supabase: {
      from: vi.fn((t: string) => chain(t)),
      rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
      auth: { getUser: vi.fn(() => new Promise(() => {})), resetPasswordForEmail: vi.fn() },
      storage: { from: vi.fn() },
    },
  };
});
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/useParishForZip", () => ({ useParishForZip: () => ({ parish: null, unknownZip: false }), UNKNOWN_ZIP_MESSAGE: "x" }));
vi.mock("@/components/auth/TurnstileField", () => ({ TurnstileField: forwardRef(() => null) }));
vi.mock("@/hooks/useCaptcha", () => ({ useCaptcha: () => ({ ref: { current: null }, run: vi.fn() }) }));
vi.mock("@/components/referral/EnterReferralCodeCard", () => ({ EnterReferralCodeCard: () => null }));
vi.mock("@/hooks/useReferralData", () => ({
  useReferralData: () => ({
    data: { referralCode: "ABC123", credits: [], referralCount: 0, hasStripeAccount: false },
    isLoading: false, isError: false, refetch: vi.fn(),
  }),
}));

import { ProfileEditForm, bioCounterText } from "@/components/profile/ProfileEditForm";
import type { Profile } from "@/components/profile/profileEditForm/types";
import { PhotoNameSection } from "@/components/profile/profileEditForm/PhotoNameSection";
import { RecentWorkSection } from "@/components/profile/profileEditForm/RecentWorkSection";
import { CredentialsTab } from "@/components/profile/CredentialsTab";
import { AvailabilityTab } from "@/components/profile/AvailabilityTab";
import { PasswordResetCard } from "@/components/profile/PasswordResetCard";
import { SignInMethodsCard } from "@/components/profile/SignInMethodsCard";
import { TrustMarksCard } from "@/components/profile/profileEditForm/TrustMarksCard";
import { SECURITY_AUTH_USER_KEY } from "@/components/profile/securityAuthUser";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import ReferralSection from "@/components/ReferralSection";

const ROOT = resolve(__dirname, "..", "..", "..");
const code = (rel: string) => blankComments(readFileSync(resolve(ROOT, rel), "utf8"));

beforeEach(() => {
  db.credentials = { data: null, error: null };
  db.todayRow = { data: null, error: null };
  db.week = { data: [], error: null };
});

// ── Edit profile harness: real field state, a save that lands (or fails) a tick later ──
const SAVED = { user_id: "u-1", avatar_url: null, idv_status: null, stripe_payouts_enabled: false, phone: null, location: "Delcambre", zip_code: "70528", bio: "I mow lawns and trim hedges.", skills: "" } as unknown as Profile;

function PublicPage() {
  const loc = useLocation();
  return <p data-testid="public">{loc.pathname}</p>;
}

function EditHarness({ saveFails = false, onSaveSpy = vi.fn() }: { saveFails?: boolean; onSaveSpy?: (e: FormEvent) => void }) {
  const [profile, setProfile] = useState<Profile>(SAVED);
  const [bio, setBio] = useState(SAVED.bio ?? "");
  const [saving, setSaving] = useState(false);
  const onSave = (e: FormEvent) => {
    e.preventDefault();
    onSaveSpy(e);
    setSaving(true);
    setTimeout(() => {
      setSaving(false);
      if (!saveFails) setProfile((p) => ({ ...p, bio }));
    }, 0);
  };
  return (
    <ProfileEditForm
      profile={profile}
      firstName="Lexi" lastName="Lombas"
      phone="" setPhone={vi.fn()}
      location="Delcambre" setLocation={vi.fn()} zipCode="70528" setZipCode={vi.fn()}
      bio={bio} setBio={setBio} skills="" setSkills={vi.fn()} initials="LL"
      avatarUploading={false} saving={saving} justSaved={false}
      onSave={onSave} onAvatarUpload={vi.fn()} onBack={vi.fn()}
    />
  );
}

function renderEdit(props: Parameters<typeof EditHarness>[0] = {}) {
  return render(
    <MemoryRouter initialEntries={["/profile?tab=profile"]}>
      <Routes>
        <Route path="/profile" element={<EditHarness {...props} />} />
        <Route path="*" element={<PublicPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderEditWithRail() {
  return render(
    <MemoryRouter initialEntries={["/profile?tab=profile"]}>
      <nav><Link to="/jobs">Jobs</Link></nav>
      <Routes>
        <Route path="/profile" element={<EditHarness />} />
        <Route path="*" element={<PublicPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const bioBox = () => document.getElementById("bio") as HTMLTextAreaElement;

describe("fix queue 12-3 Q4-09", () => {
  it("FTU-0599 FTU-1407 V-374: Phone says neighbors never see it and what it is used for, in both languages", () => {
    renderEdit();
    const line = document.querySelector("[data-phone-private]")!;
    expect(line.textContent).toBe("Never shown to neighbors. We use it to fill in text alerts and Stripe's bank form for you.");
    expect(line.className).toContain("text-ds-13");
    expect(document.getElementById("phone")!.getAttribute("aria-describedby")).toContain("phone-private");
    expect(esAccount["pef.phonePrivate"]).toMatch(/^Nunca se muestra a los vecinos/);
  });

  it("FTU-0594 FTU-1409: About you claims no 20-character minimum, and a short bio still saves", () => {
    expect(bioCounterText("")).toBe("A sentence or two works best");
    expect(bioCounterText("Retired nurse")).toBe("13 characters");
    const onSaveSpy = vi.fn();
    renderEdit({ onSaveSpy });
    fireEvent.change(bioBox(), { target: { value: "Retired nurse" } });
    expect(document.body.textContent).toContain("13 characters");
    expect(document.body.textContent).not.toMatch(/At least 20|to go\)/);
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    expect(onSaveSpy).toHaveBeenCalledTimes(1);
    fireEvent.change(bioBox(), { target: { value: "" } });
    expect(document.body.textContent).toContain("A sentence or two works best");
  });

  it("FTU-0593: Preview with unsaved edits asks first; Save and preview saves, then opens the profile", async () => {
    const onSaveSpy = vi.fn();
    renderEdit({ onSaveSpy });
    fireEvent.change(bioBox(), { target: { value: "I mow lawns and trim hedges. Also gutters." } });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.queryByTestId("public")).toBeNull();
    expect(screen.getByText("Save before you preview?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByTestId("public")).toBeNull();
    expect(bioBox().value).toContain("Also gutters.");

    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    fireEvent.click(screen.getByRole("button", { name: "Save and preview" }));
    expect(onSaveSpy).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId("public")).toHaveTextContent("/user/u-1");
  });

  it("FTU-0593: a failed save never opens the preview; a clean form previews at once; the web asks before unload", async () => {
    renderEdit({ saveFails: true });
    fireEvent.change(bioBox(), { target: { value: "Changed bio here, long enough." } });
    const ev = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    fireEvent.click(screen.getByRole("button", { name: "Save and preview" }));
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    expect(screen.queryByTestId("public")).toBeNull();
    expect(bioBox().value).toBe("Changed bio here, long enough.");
  });

  it("FTU-0593: with nothing changed, Preview opens the profile straight away and nothing blocks unload", () => {
    renderEdit();
    const ev = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByTestId("public")).toHaveTextContent("/user/u-1");
  });

  it("FTU-0593: a rail link with unsaved edits asks first; Keep editing stays, Discard goes there", () => {
    renderEditWithRail();
    fireEvent.change(bioBox(), { target: { value: "I mow lawns and trim hedges. Also gutters." } });
    fireEvent.click(screen.getByRole("link", { name: "Jobs" }));
    expect(screen.queryByTestId("public")).toBeNull();
    expect(screen.getByText("Discard your changes?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByTestId("public")).toBeNull();
    expect(bioBox().value).toContain("Also gutters.");
    fireEvent.click(screen.getByRole("link", { name: "Jobs" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.getByTestId("public")).toHaveTextContent("/jobs");
  });

  it("FTU-0593: with nothing changed, a rail link goes straight there", () => {
    renderEditWithRail();
    fireEvent.click(screen.getByRole("link", { name: "Jobs" }));
    expect(screen.getByTestId("public")).toHaveTextContent("/jobs");
  });

  it("V-376: the name and photo notes are 13px, and on a phone the avatar sits above them", () => {
    render(<PhotoNameSection profile={SAVED} firstName="Eli" lastName="Hebert" initials="EH" avatarUploading={false} onAvatarUpload={vi.fn()} />);
    const row = document.querySelector("[data-photo-name-row]")!;
    expect(row.className.split(" ")).toEqual(expect.arrayContaining(["flex-col", "items-center", "text-center", "sm:flex-row"]));
    const notes = [document.querySelector("[data-public-name]")!, document.querySelector("[aria-live='polite']")!, document.querySelector("[data-photo-public]")!];
    for (const n of notes) {
      expect(n.className).toContain("text-ds-13");
      expect(n.className).not.toMatch(/text-ds-1[012]\b/);
    }
  });

  it("V-378: Recent work is a row of six tiles of at most 140px on a computer, with a clear Add photo and 'Up to 6 photos'", () => {
    render(<RecentWorkSection portfolioUrls={[]} portfolioUploading={false} portfolioInputRef={{ current: null }} handlePortfolioPick={vi.fn()} removePortfolioAt={vi.fn()} />);
    const grid = document.querySelector("[data-portfolio-grid]")!;
    expect(grid.className).toContain("grid-cols-3");
    expect(grid.className).toContain("sm:grid-cols-[repeat(6,minmax(0,8.75rem))]");
    expect(document.querySelector("[data-portfolio-limit]")!.textContent).toBe("Up to 6 photos");
    expect(document.body.textContent).not.toContain("0/6");
    const add = document.querySelector("[data-portfolio-add]")!;
    expect(add.textContent).toBe("Add photo");
    expect(add.className).toContain("text-ds-13");
    expect(add.className).not.toContain("text-ds-10");
  });

  it("FTU-1404 FTU-0656: a failed credentials read says so with Try again, never 'Add license'; the title matches the row", async () => {
    db.credentials = { data: null, error: { message: "boom" } };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <CredentialsTab userId="u-1" onBack={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("We couldn't load your documents.")).toBeInTheDocument();
    expect(screen.getByText("Anything you sent is still on file.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
    expect(screen.queryByText(/Add license|Add insurance/)).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Licenses & insurance");
    expect(screen.queryByText("Licensed & Insured")).toBeNull();
  });

  it("FTU-0656 FTU-1406: Licenses and Legal headers draw the TAB_TITLES title (Spanish through the dictionary)", () => {
    const cred = code("src/components/profile/CredentialsTab.tsx");
    expect(cred).toContain("<ProfileTabHeader title={credentialsTitle()} onBack={onBack} />");
    expect(cred).not.toContain("Licensed &amp; Insured");
    expect(code("src/components/profile/credentialsTab/CredentialsLoadFailed.tsx")).toContain('wordInLang("jset.credentials.label", TAB_TITLES.credentials)');
    expect(cred).not.toContain("Couldn't load credentials.");
    const legal = code("src/components/profile/LegalTab.tsx");
    expect(legal).toContain('title={wordInLang("settings.legal", TAB_TITLES.legal)}');
    expect(legal).not.toContain("Legal &amp; policies");
  });

  it("FTU-1739: a Helpr who never saved hours is told to save them; the 9-5 grid is labelled suggested", async () => {
    db.todayRow = { data: null, error: null };
    db.week = { data: [], error: null };
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><AvailabilityTab userId="u-1" onBack={vi.fn()} /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText("Save your hours below to show when you're available. Or turn on for 2 hours now.")).toBeInTheDocument();
    expect(await screen.findByText("These are suggested hours. Tap Save availability to use them.")).toBeInTheDocument();
    expect(screen.queryByText(/Your hours today start at|show you're free until/)).toBeNull();
    expect(enJobsHelpr["jh.a.unsaved"]).toContain("{n}");
    expect(esJobsHelpr["jh.a.suggested"]).toContain("Guardar disponibilidad");
    expect(esJobsHelpr["jh.a.save"]).toBe("Guardar disponibilidad");
  });

  it("FTU-1739: a Helpr with saved hours sees no suggested-hours note and today's real hours", async () => {
    db.todayRow = { data: { is_available: true, start_time: "00:00", end_time: "23:59" }, error: null };
    db.week = { data: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ id: `r${d}`, day_of_week: d, is_available: true, start_time: "00:00", end_time: "23:59" })), error: null };
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><AvailabilityTab userId="u-1" onBack={vi.fn()} /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText(/show you're free until 11:59 PM/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Save availability" })).toBeInTheDocument());
    expect(document.querySelector("[data-suggested-hours]")).toBeNull();
  });

  // FTU-0607 / FTU-1422: identities alone can't prove "no password". GoTrue's recovery-link updateUser({ password })
  // sets encrypted_password on the user and is not known to add an "email" identity, so a Google-only member who
  // already set a password still has identities [google]. The copy for that member must be true either way.
  it("FTU-0607 FTU-1422: a Google-only member gets copy true with or without a password, and no 'Not connected'", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(SECURITY_AUTH_USER_KEY, { id: "u-1", identities: [{ provider: "google", id: "g" }] });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <PasswordResetCard email="eli@example.com" />
          <SignInMethodsCard />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByRole("heading", { name: "Password" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Add a password" })).toBeNull();
    expect(screen.getByText("No password yet? We'll email a link to set or reset one.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Email me a link to set or reset a password" })).toHaveTextContent("Email me a link");
    expect(screen.queryByText("We'll email you a secure link to set a new one.")).toBeNull();
    const pwRow = screen.getByText("Email and password").closest("li")!;
    expect(pwRow.textContent).not.toContain("Not connected");
    expect(pwRow.textContent).toContain("Set or reset it on the Password card");
    expect(pwRow.querySelector("button")).toBeNull();
    expect(screen.queryByRole("button", { name: /set up/i })).toBeNull();
    for (const k of ["sec.pwBodySocial", "sec.emailLink", "sec.emailLinkAria", "sim.pwOnCard"] as const) {
      expect(esAccount[k]).toBeTruthy();
      expect(esAccount[k]).not.toBe(enAccount[k]);
    }
  });

  it("FTU-0607 FTU-1422: a member with an email identity keeps Password / Reset and the row says Connected", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(SECURITY_AUTH_USER_KEY, { id: "u-1", identities: [{ provider: "email", id: "e" }, { provider: "google", id: "g" }] });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <PasswordResetCard email="eli@example.com" />
          <SignInMethodsCard />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByRole("heading", { name: "Password" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change password: email me a link" })).toHaveTextContent("Change password"); // V-402 (Q4-07): the pill says what it does.
    // Nightly #4733: the spoken name contains the words on the button, in both languages and both states.
    for (const [en, aria] of [["sec.changePassword", "sec.pwAria"], ["sec.emailLink", "sec.emailLinkAria"]] as const) {
      expect(enAccount[aria]).toContain(enAccount[en]);
      expect(esAccount[aria]).toContain(esAccount[en]);
    }
    expect(screen.getByText("We'll email you a secure link to set a new one.")).toBeInTheDocument();
    const pwRow = screen.getByText("Email and password").closest("li")!;
    expect(pwRow.textContent).toContain("Connected");
    expect(pwRow.textContent).not.toContain("Password card");
  });

  it("FTU-1407: Trust marks says the Louisiana Helpr team alone sees the phone and payout bank, never the public profile, in both languages", () => {
    render(
      <MemoryRouter>
        <TrustMarksCard profile={SAVED} phone="" />
      </MemoryRouter>,
    );
    const card = document.querySelector("[data-trust-marks]")!;
    expect(card.textContent).toContain("Checks on your account"); // V-375 (fix queue 12-3 Q3-28): was "Trust marks"
    const line = card.querySelector("[data-trust-private]")!;
    expect(line.textContent).toBe("Only the Louisiana Helpr team sees your phone and payout bank. They're never on your public profile.");
    // It sits right under the heading, before the rows.
    expect(line.previousElementSibling?.textContent).toBe("Checks on your account");
    expect(esAccount["pef.trustPrivate"]).toBeTruthy();
    expect(esAccount["pef.trustPrivate"]).not.toBe(enAccount["pef.trustPrivate"]);
  });

  it("FTU-1407: Trust marks has a Licensed / Insured row: Add opens Licenses & insurance, a check under way says Checking, verified says so", () => {
    const go: string[] = [];
    function Where() {
      const loc = useLocation();
      go.push(loc.pathname + loc.search);
      return null;
    }
    const row = () => {
      const label = screen.getByText("Licensed / Insured");
      return label.closest("li")!;
    };
    const { unmount } = render(
      <MemoryRouter initialEntries={["/profile?tab=profile"]}>
        {/* FTUD-279: the Licensed / Insured row is for a member who works jobs (skills set). */}
        <TrustMarksCard profile={{ ...SAVED, skills: "lawn_care" } as Profile} phone="(337) 555-0142" />
        <Where />
      </MemoryRouter>,
    );
    // The phone's own Add is gone (phone saved), so this Add is the credentials one, named for screen readers.
    fireEvent.click(screen.getByRole("button", { name: "Add a license or insurance" }));
    expect(row().textContent).toContain("Add");
    expect(go[go.length - 1]).toBe("/profile?tab=credentials");
    unmount();

    const P = (extra: Record<string, unknown>) => ({ ...SAVED, ...extra }) as unknown as Profile;
    const { unmount: u2 } = render(
      <MemoryRouter><TrustMarksCard profile={P({ is_licensed: true, license_status: "pending", insurance_status: "none" })} phone="" /></MemoryRouter>,
    );
    expect(row().textContent).toContain("Checking");
    expect(screen.queryByRole("button", { name: "Add a license or insurance" })).toBeNull();
    u2();

    const { unmount: u3 } = render(
      <MemoryRouter><TrustMarksCard profile={P({ is_licensed: true, license_status: "verified", is_insured: false, insurance_status: "none" })} phone="" /></MemoryRouter>,
    );
    expect(row().textContent).toBe("Licensed / InsuredLicensed");
    u3();

    // A license marked verified but switched off (is_licensed false) is not a public badge, same as CredentialBadge.
    const { unmount: u4 } = render(
      <MemoryRouter><TrustMarksCard profile={P({ is_licensed: false, license_status: "verified", insurance_status: "none" })} phone="" /></MemoryRouter>,
    );
    expect(row().textContent).toContain("Add");
    u4();

    render(
      <MemoryRouter><TrustMarksCard profile={P({ is_licensed: true, license_status: "verified", is_insured: true, insurance_status: "verified" })} phone="" /></MemoryRouter>,
    );
    expect(row().textContent).toBe("Licensed / InsuredVerified");
    for (const k of ["pef.trustCreds", "pef.trustCredsBoth", "pef.trustCredsLicensed", "pef.trustCredsInsured", "pef.trustCredsChecking", "pef.trustCredsAdd", "pef.trustCredsAddAria"] as const) {
      expect(esAccount[k]).toBeTruthy();
      expect(esAccount[k]).not.toBe(enAccount[k]);
    }
  });

  it("V-385: Referrals says the rule twice at most (headline and step 3), $0 only on the two tiles, steps under How it works", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReferralSection userId="u-1" />
      </QueryClientProvider>,
    );
    const text = document.body.textContent ?? "";
    // FTU-0685 (fix queue 12-3 Q3-28): now once, in the headline (step 3 says it in short words).
    expect(text.split("once you have both finished a job or a Declutter sale or purchase").length - 1).toBe(1);
    expect(text.match(/\$0(?![.\d])/g) ?? []).toHaveLength(2);
    expect(text).not.toContain("Referral rewards");
    expect(text).not.toContain("from referrals");
    expect(screen.getByRole("heading", { level: 2, name: "How it works" })).toBeInTheDocument();
    expect(esAccount["ref.howItWorks"]).toBe("Cómo funciona");
  });

  it("V-377 (heading part): I can help with is a 16px bold heading, bigger than the group names under it", () => {
    renderEdit();
    const h = document.querySelector("[data-skills-heading]")!;
    expect(h.textContent).toBe("I can help with");
    expect(h.className.split(" ")).toEqual(expect.arrayContaining(["text-ds-16", "font-bold"]));
  });

  it("V-386: the referral explainer is 16px ink with the $5 at 20px bold, no longer the smallest text on the page", () => {
    const src = code("src/components/ReferralSection.tsx");
    const rule = src.slice(src.indexOf("data-referral-rule"), src.indexOf('wordInLang("ref.ruleC"'));
    expect(rule).toContain('className="font-sans leading-snug text-ds-16"');
    expect(rule).toContain('color: "hsl(var(--ink-deep))"');
    expect(rule).not.toMatch(/text-ds-1[012]\b/);
    expect(rule).toMatch(/className="font-bold not-italic text-ds-20"[^>]*>\{wordInLang\("ref\.ruleB", "you each get \$5"\)\}/);
  });
});
