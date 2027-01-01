/**
 * Fix queue 12-3, packet Q3-03 (You, profiles, settings: WarningsTab, PhotoNameSection, SupportInline, licenses,
 * two-step). One test per finding, each named with its id and the repeats merged into it.
 *
 * @mutate src/components/profile/accountStanding.ts | const NOT_A_LADDER = new Set(["low_ratings"]); | const NOT_A_LADDER = new Set<string>([]);
 * @mutate src/components/profile/accountStanding.ts |   if (profile ? status === "permanently_banned" : violations.some((v) => v.action_taken === "permanent_ban")) return { kind: "banned" }; |   if (status === "permanently_banned" \|\| violations.some((v) => v.action_taken === "permanent_ban")) return { kind: "banned" };
 * @mutate src/components/profile/WarningsTab.tsx |   if (ACTION_LABEL[action]) return t(ACTION_LABEL[action]); |   if (false) return t(ACTION_LABEL[action]);
 * @mutate src/components/profile/WarningsTab.tsx |       {loadFailed ? ( |       {false ? (
 * @mutate src/components/profile/WarningsTab.tsx | t("acct.goodBodyDeclutter") : t("acct.goodBody"), false); | t("acct.goodBodyDeclutter") : t("acct.goodBody"), true);
 * @mutate src/components/profile/WarningsTab.tsx | <Link to="/profile?tab=support&topic=other" | <Link to="/profile?tab=support"
 * @mutate src/components/profile/profileEditForm/PhotoNameSection.tsx |           {setFirstName && setLastName && ( |           {false && setFirstName && setLastName && (
 * @mutate src/components/profile/profileEditForm/PhotoNameSection.tsx |               locked={hasIdBadge(profile?.idv_status)} |               locked={false}
 * @mutate src/components/profile/ReviewsTab.tsx |       {sectionError ? null : loading ? (reviewCount === 0 ? ( |       {loading ? (reviewCount === 0 ? (
 * @mutate src/components/profile/credentialsTab/CredentialCard.tsx |           {on && !draft && url && state === "review" |           {false && state === "review"
 * @mutate src/components/profile/CredentialsTab.tsx | : <CredentialsLoading onBack={onBack} />; | : null;
 * @mutate src/components/profile/credentialsTab/credentialKinds.ts |   insurance: "insurance",\n}; |   insurance: "COI",\n};
 * @mutate src/components/profile/ProfileEditForm.tsx |     if (setFirstName && setLastName) { const saved = savedName(profile); |     if (false) { const saved = savedName(profile);
 * @mutate src/components/profile/accountStanding.ts |   if (status === "final_warning" && !placed.some((p) => p.idx >= p.ladder.finalIdx)) { |   if (false) {
 * @mutate src/components/profile/accountStanding.ts |   rungKeys: ["acct.rungPosterCancel1b", "acct.rungPosterCancel2", "acct.rungTopPause"], |   rungKeys: ["acct.rungPosterCancel1", "acct.rungPosterCancel2", "acct.rungPosterCancel3"],
 * @mutate src/components/profile/WarningsTab.tsx |             {t("acct.strikesNoExpiry")} |             {null}
 * @mutate src/components/profile/WarningsTab.tsx | violations.length > 0 && declutterStrikeEnds.length === 0 ? t("acct.goodBodyHasHistory") | false ? t("acct.goodBodyHasHistory")
 * @mutate src/components/profile/credentialsTab/ExpiringSoonNotice.tsx |   return ms > 0 && ms <= SOON_MS; |   return ms > 0;
 * @mutate src/components/profile/accountStanding.ts |     if (!suspendedNow && ONLY_WHILE_SUSPENDED.has(v.violation_type)) continue; |     if (false) continue;
 */
import { describe, expect, it, vi, afterEach, onTestFinished } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { useState, type ReactNode } from "react";
import { blankComments } from "../helpers/blankNonCode";
import { __resetLangForTests } from "@/lib/i18n/language";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enYourPage } from "@/lib/i18n/enYourPage";
import { esYourPage } from "@/lib/i18n/esYourPage";

const profileBox = vi.hoisted(() => ({ value: null as { ban_status?: string | null; auto_suspended_until?: string | null } | null }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: profileBox.value }) }));
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/useParishForZip", () => ({ useParishForZip: () => ({ parish: null, unknownZip: false }), UNKNOWN_ZIP_MESSAGE: "x" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/declutter/strikes", () => ({
  fetchMyActiveStrikeEnds: vi.fn(async () => []),
  fetchMyActiveStrikes: vi.fn(async () => 0),
}));

import { WarningsTab, memberNote } from "@/components/profile/WarningsTab";
import { accountStanding } from "@/components/profile/accountStanding";
import { ReviewsTab } from "@/components/profile/ReviewsTab";
import { PhotoNameSection } from "@/components/profile/profileEditForm/PhotoNameSection";
import { ProfileEditForm } from "@/components/profile/ProfileEditForm";
import { isProfileEditDirty } from "@/components/profile/profileEditForm/isProfileEditDirty";
import { YouCard } from "@/components/profile/profileLanding/YouCard";
import { CredentialCard } from "@/components/profile/credentialsTab/CredentialCard";
import { CredentialsLoading } from "@/components/profile/credentialsTab/CredentialsLoadFailed";
import { KIND_NOUN, KIND_NOUN_TITLE } from "@/components/profile/credentialsTab/credentialKinds";
import { ExpiringSoonNotice } from "@/components/profile/credentialsTab/ExpiringSoonNotice";
import { formatShortDate } from "@/lib/format";
import type { Profile } from "@/pages/profile/types";

const ROOT = resolve(__dirname, "../../..");
const code = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

afterEach(() => {
  cleanup();
  profileBox.value = null;
  __resetLangForTests();
});

function wrap(ui: ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

type Row = { id: string; violation_type: string; description: string | null; action_taken: string; created_at: string | null; job_id: string | null };
const row = (over: Partial<Row>): Row => ({ id: Math.random().toString(36).slice(2), violation_type: "job_denial", description: null, action_taken: "none", created_at: "2026-11-20T12:00:00Z", job_id: null, ...over });

/** The credential line says the year only outside the current one: fix the clock the year before these expire. */
const clockIn2026 = () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T18:00:00Z"));
  onTestFinished(() => void vi.useRealTimers());
};

describe("Q3-03 You, profiles, settings", () => {
  it("FTU-0587 / FTU-1389 / FTU-1630 / FTU-1391: the standing page follows ban_status, speaks plainly, and has a way to ask", async () => {
    // (FTU-0587, built by JOB-411) a backed-out job's 1st strike is stored 'none': never "Good standing".
    profileBox.value = { ban_status: "active", auto_suspended_until: null };
    wrap(<WarningsTab violations={[row({})]} loading={false} onBack={() => {}} />);
    expect(await screen.findByText(/Strike 1 of 4/)).toBeTruthy();
    expect(screen.queryByText("Good standing")).toBeNull();
    // FTU-1391: the chip reads "Recorded", not the raw "None".
    expect(screen.getByText("Recorded")).toBeTruthy();
    expect(screen.queryByText("None")).toBeNull();
    // FTU-1389: a strike has "Think this is a mistake?" linking to Support's Other topic.
    const appeal = screen.getByRole("link", { name: "Tell us what happened" });
    expect(appeal.getAttribute("href")).toBe("/profile?tab=support&topic=other");
    // FTU-0610 / FTU-1391: what counts as a strike, with the community rules one tap away.
    expect(screen.getByText(/What counts as a strike: backing out of a job you accepted/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Community rules" }).getAttribute("href")).toBe("/rules");
    cleanup();

    // FTU-1630 (b): a lifted permanent ban (ban_status active) no longer reads "Account banned" from its old row.
    expect(accountStanding([row({ action_taken: "permanent_ban", violation_type: "admin_action" })], { ban_status: "active" }).kind).not.toBe("banned");
    expect(accountStanding([row({ action_taken: "permanent_ban", violation_type: "admin_action" })], null).kind).toBe("banned");
    expect(accountStanding([], { ban_status: "permanently_banned" }).kind).toBe("banned");

    // FTU-1391: a member in good standing gets no "0 of 3 strikes" meter and no appeal line.
    profileBox.value = { ban_status: "active" };
    const good = wrap(<WarningsTab violations={[]} loading={false} onBack={() => {}} />);
    expect(await screen.findByText("Good standing")).toBeTruthy();
    expect(good.container.querySelector("[data-strikes-line]")).toBeNull();
    expect(good.container.querySelector("[data-warnings-appeal]")).toBeNull();
  });

  it("FTU-0589 / FTU-1631: history shows plain words, member-facing notes only, and low ratings are not a strike", async () => {
    const lowRatings = row({ violation_type: "low_ratings", action_taken: "warning", description: "User auto-flagged: 3 ratings of 2 stars or lower in 30 days" });
    // Low ratings: no "Strike 1 of 3", and the member reads a plain sentence, not the admin note.
    expect(accountStanding([lowRatings], { ban_status: "active" }).kind).toBe("good");
    expect(memberNote(lowRatings)).toBe(enAccount["acct.lowRatingsBody"]);
    // An admin strike's stored "[slug] note (bypass: …)" shows only the note.
    expect(memberNote(row({ violation_type: "admin_warning", description: "[harassment] Please keep messages kind. (bypass: previous strike forgiven)" }))).toBe("Please keep messages kind.");
    // A case our team closed counts for nothing.
    expect(accountStanding([row({ violation_type: "admin_action", action_taken: "review_dismissed" })], { ban_status: "active" }).kind).toBe("good");

    profileBox.value = { ban_status: "temp_banned", auto_suspended_until: "2099-01-01T00:00:00Z" };
    const view = wrap(
      <WarningsTab
        violations={[
          row({ id: "a", action_taken: "pending_ban_review", created_at: "2026-11-21T12:00:00Z" }),
          row({ id: "b", violation_type: "admin_warning", action_taken: "warning", description: "[spam] Stop posting the same ad." }),
          row({ id: "c", violation_type: "admin_action", action_taken: "review_dismissed" }),
          lowRatings,
        ]}
        loading={false}
        onBack={() => {}}
      />,
    );
    expect(await screen.findByText("Restricted while we review")).toBeTruthy();
    expect(screen.getAllByText("From our team").length).toBe(2);
    expect(screen.getByText("Closed, no action")).toBeTruthy();
    expect(screen.getByText("Low ratings")).toBeTruthy();
    expect(screen.getByText("Stop posting the same ad.")).toBeTruthy();
    const text = view.container.textContent ?? "";
    for (const raw of ["Pending ban review", "Temp ban", "admin warning", "admin action", "low ratings", "Review dismissed", "[spam]", "auto-flagged"]) {
      expect(text, raw).not.toContain(raw);
    }
  });

  it("FTU-0590 / FTU-1390 / FTU-0610 / FTU-1393: a failed load shows only the error, under the tab's title", async () => {
    profileBox.value = { ban_status: "active" };
    const retry = vi.fn();
    const view = wrap(<WarningsTab violations={[]} loading={false} loadFailed onRetry={retry} onBack={() => {}} />);
    expect(await screen.findByText(enAccount["acct.loadErrorTitle"])).toBeTruthy();
    expect(screen.queryByText("Good standing")).toBeNull();
    expect(screen.queryByText(/strikes/)).toBeNull();
    // Under the title, not above it.
    const html = view.container.innerHTML;
    expect(html.indexOf(enAccount["acct.warningsTitle"])).toBeGreaterThan(-1);
    expect(html.indexOf(enAccount["acct.warningsTitle"])).toBeLessThan(html.indexOf(enAccount["acct.loadErrorTitle"]));
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(retry).toHaveBeenCalled();
    cleanup();

    // Reviews: the error replaces "No reviews yet" and sits under the title.
    const reviews = wrap(<ReviewsTab reviews={[]} loading={false} avgRating={null} reviewCount={0} onBack={() => {}} sectionError={<p role="alert">Couldn't load your reviews.</p>} />);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(reviews.container.textContent).not.toMatch(/No reviews yet/);

    // The panels hand each error to its tab instead of drawing it above the tab's header.
    const panels = code("src/pages/profile/ProfileTabPanels.tsx");
    expect(panels).toContain("loadFailed={violationsQuery.isError}");
    expect(panels).toMatch(/sectionError=\{reviewsQuery\.isError \? <ProfileSectionError/);
    expect(panels).toMatch(/sectionError=\{earningsQuery\.isError \? <ProfileSectionError/);
    expect(panels).not.toMatch(/\{(violations|reviews|earnings)Query\.isError && \(/);
    expect(code("src/components/profile/EarningsTab.tsx")).toMatch(/<\/ProfileTabHeader>|\/>\s*\{sectionError\}/);
  });

  it("FTU-1388 / FTU-0598: the name can be added or fixed, locks only once verified, and the You card never shows the email", () => {
    const setFirst = vi.fn();
    const setLast = vi.fn();
    const base = { user_id: "u1", avatar_url: null, idv_status: null } as unknown as Profile;
    render(
      <MemoryRouter>
        <PhotoNameSection profile={base} firstName="" lastName="" setFirstName={setFirst} setLastName={setLast} initials="" avatarUploading={false} onAvatarUpload={vi.fn()} />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Annette" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Prejean" } });
    expect(setFirst).toHaveBeenCalledWith("Annette");
    expect(setLast).toHaveBeenCalledWith("Prejean");
    expect((screen.getByLabelText("First name") as HTMLInputElement).readOnly).toBe(false);
    cleanup();

    // Verified by the ID check: read-only, with how to change it.
    render(
      <MemoryRouter>
        <PhotoNameSection profile={{ ...base, idv_status: "verified" } as Profile} firstName="Eli" lastName="Hebert" setFirstName={setFirst} setLastName={setLast} initials="EH" avatarUploading={false} onAvatarUpload={vi.fn()} />
      </MemoryRouter>,
    );
    expect((screen.getByLabelText("First name") as HTMLInputElement).readOnly).toBe(true);
    expect(screen.getByRole("link", { name: enAccount["pef.nameLocked"] }).getAttribute("href")).toBe("/profile?tab=support&topic=message&subject=Change%20my%20verified%20name");
    cleanup();

    // The Save bar wakes for a name edit, and not for the same name.
    const saved = { phone: null, location: null, zip_code: null, bio: null, skills: null, full_name: "Eli Hebert" } as unknown as Profile;
    const same = { phone: "", location: "", zipCode: "", bio: "", skills: "" };
    expect(isProfileEditDirty({ ...same, firstName: "Eli", lastName: "Hebert" }, saved)).toBe(false);
    expect(isProfileEditDirty({ ...same, firstName: "Ely", lastName: "Hebert" }, saved)).toBe(true);
    // Every layer passes the setters down to the fields.
    expect(code("src/pages/profile/Profile.tsx")).toMatch(/setFirstName=\{setFirstName\} setLastName=\{setLastName\}/);
    expect(code("src/pages/profile/ProfileTabPanels.tsx")).toMatch(/setFirstName=\{setFirstName\}\s+setLastName=\{setLastName\}/);
    expect(code("src/components/profile/ProfileEditForm.tsx")).toMatch(/<PhotoNameSection[\s\S]{0,200}setFirstName=\{setFirstName\} setLastName=\{setLastName\}/);
    // No name: the You card says "Add your name", never the email's first half.
    expect(code("src/pages/profile/Profile.tsx")).not.toMatch(/email\.split\("@"\)/);
    render(
      <MemoryRouter>
        <YouCard profile={{ ...base, bio: "Hi", avatar_url: "x" } as Profile} userId="u1" displayName="" avgRating={null} reviewCount={0} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("you-card-add-name").textContent).toBe("Add your name");
    expect(enYourPage["yp.you.addName"]).toBe("Add your name");
    expect(esYourPage["yp.you.addName"]).toBe("Agregue su nombre");
  });

  it("FTU-0168: the tour row says 'Take a quick tour' and Help's panel opens it too", () => {
    expect(enAccount["acct.help.tour"]).toBe("Take a quick tour");
    expect(esAccount["acct.help.tour"]).toBe("Ver un recorrido rápido");
    expect(code("src/components/profile/SupportInline.tsx")).not.toContain("Take the tour again");
    const panel = code("src/components/help/HelpEntryPanel.tsx");
    expect(panel).toMatch(/to="\/home\?tour=1"[\s\S]{0,300}onClick=\{onClose\}[\s\S]{0,400}wordInLang\("acct\.help\.tour"/);
  });

  it("FTU-0657 / FTU-0659: a sent license says in review or verified until a date, and loading never shows Add license", () => {
    clockIn2026();
    const props = {
      kind: "license" as const,
      url: "u1/license.pdf",
      reason: null,
      draft: undefined,
      on: true,
      removing: false,
      addInputRefs: { current: {} },
      attachDoc: () => true,
      setIntent: () => {},
      discardDraft: () => {},
      openDoc: () => {},
      setPullBack: () => {},
    };
    const review = render(<CredentialCard {...props} state="review" />);
    expect(review.container.textContent).toMatch(/Sent\. In review\. We usually check it within one business day\./);
    expect(review.container.textContent).not.toMatch(/Attach your professional license, then send it/);
    cleanup();
    const verified = render(<CredentialCard {...props} state="verified" expiresAt="2027-03-01T12:00:00Z" />);
    expect(verified.container.textContent).toMatch(/Verified\. It counts for licensed jobs until Mar 1, 2027\./);
    cleanup();

    const loading = render(<MemoryRouter><CredentialsLoading onBack={() => {}} /></MemoryRouter>);
    expect(loading.container.querySelector("[data-credentials-loading]")).not.toBeNull();
    expect(loading.container.textContent).not.toMatch(/Add license|Add insurance/);
    const tab = code("src/components/profile/CredentialsTab.tsx");
    expect(tab).toContain("if (!fetched) return loadFailed ? <CredentialsLoadFailed");
    expect(tab).toContain(": <CredentialsLoading onBack={onBack} />;");
    expect(tab).toContain("license_expires_at,insurance_expires_at");
  });

  it("FTU-0658 / FTU-1403: the license page says what a license opens, that insurance alone opens nothing, and drops 'COI'", () => {
    const why = enAccount["cred.whyItMatters"];
    expect(why).toContain('"Licensed pros only"');
    expect(why).toContain('"Licensed & insured only"');
    expect(why).toContain("Insurance alone doesn't open either.");
    // FTU-0658 (review 3): nothing removes the badge at expiry; get_user_credential_tier stops counting it for jobs.
    expect(why).toMatch(/Each one counts for these jobs until the expiry date on it\.$/);
    expect(why).not.toMatch(/badge/i);
    expect(esAccount["cred.whyItMatters"]).toMatch(/Cada uno cuenta para estos trabajos hasta la fecha de vencimiento que tiene\.$/);
    expect(esAccount["cred.whyItMatters"]).not.toMatch(/insignia/i);
    expect(code("src/components/profile/credentialsTab/CredentialsNotices.tsx")).toContain("Each one counts for these jobs until the expiry date on it.");
    expect(esAccount["cred.whyItMatters"]).toContain("Solo profesionales con licencia");
    expect(code("src/components/profile/credentialsTab/CredentialsNotices.tsx")).toContain('wordInLang("cred.whyItMatters"');
    expect(code("src/components/profile/credentialsTab/CredentialsNotices.tsx")).not.toContain("Proof of license and insurance earns verified badges");
    expect(KIND_NOUN.insurance).toBe("insurance");
    expect(KIND_NOUN_TITLE.insurance).toBe("Insurance");
  });

  it("FTU-0608 / FTU-1423: two-step names the authenticator app, says it's optional, and warns about a lost phone", () => {
    const card = code("src/components/profile/TwoFactorCard.tsx");
    expect(card).toContain('t("sec.tfaNeedApp")');
    expect(card).toContain('t("sec.tfaLostPhone")');
    expect(card).toContain("a 6-digit code from an authenticator app when you");
    expect(card).not.toContain("Support can remove it");
    expect(card).not.toMatch(/uppercase tracking-\[0\.06em\]/);
    expect(enAccount["sec.tfaNeedApp"]).toMatch(/Google Authenticator/);
    expect(enAccount["sec.tfaNeedApp"]).toMatch(/optional/);
    expect(enAccount["sec.tfaLostPhone"]).toMatch(/lose your phone/);
    expect(enAccount["sec.2faRequired"]).not.toMatch(/Support can remove/);
    expect(esAccount["sec.2faRequired"]).not.toMatch(/Soporte puede quitarla/);
  });
  it("FTU-1388 / FTU-0598 (review): Discard puts a changed name back and the save bar goes away", () => {
    const saved = { user_id: "u-1", avatar_url: null, idv_status: null, stripe_payouts_enabled: false, phone: null, location: "Delcambre", zip_code: "70528", bio: "I mow lawns.", skills: "", full_name: "Eli Hebert" } as unknown as Profile;
    function Harness({ onBack }: { onBack: () => void }) {
      const [firstName, setFirstName] = useState("Eli");
      const [lastName, setLastName] = useState("Hebert");
      return (
        <MemoryRouter initialEntries={["/profile?tab=profile"]}>
          <ProfileEditForm
            profile={saved}
            firstName={firstName} lastName={lastName} setFirstName={setFirstName} setLastName={setLastName}
            phone="" setPhone={vi.fn()}
            location="Delcambre" setLocation={vi.fn()} zipCode="70528" setZipCode={vi.fn()}
            bio="I mow lawns." setBio={vi.fn()} skills="" setSkills={vi.fn()} initials="EH"
            avatarUploading={false} saving={false} justSaved={false}
            onSave={(e) => e.preventDefault()} onAvatarUpload={vi.fn()} onBack={onBack}
          />
          <output data-testid="name">{firstName}|{lastName}</output>
        </MemoryRouter>
      );
    }
    const onBack = vi.fn();
    render(<Harness onBack={onBack} />);
    const first = () => screen.getByLabelText("First name") as HTMLInputElement;
    expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
    fireEvent.change(first(), { target: { value: "Ely" } });
    expect(first().value).toBe("Ely");
    // The save bar's Discard: the saved name is back and the bar is gone.
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(first().value).toBe("Eli");
    expect(screen.getByTestId("name").textContent).toBe("Eli|Hebert");
    expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
    expect(onBack).not.toHaveBeenCalled();

    // Leaving with Discard puts it back too, so the next visit does not open dirty with the thrown-away name.
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Broussard" } });
    fireEvent.click(screen.getAllByRole("button", { name: /back/i })[0]);
    expect(screen.getByText("Discard your changes?")).toBeTruthy();
    const discards = screen.getAllByRole("button", { name: "Discard" });
    fireEvent.click(discards[discards.length - 1]);
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("name").textContent).toBe("Eli|Hebert");
  });

  it("FTU-0587 / FTU-1630 (review): ban_status final_warning reads Final warning, with or without a row, as StrikeBanner does", async () => {
    // No row (an admin warning that recorded none).
    expect(accountStanding([], { ban_status: "final_warning" })).toEqual({ kind: "final" });
    // One admin 'Warning' row: admin_apply_ban stores action 'warning' and sets ban_status final_warning.
    const adminWarn = row({ violation_type: "admin_warning", action_taken: "warning", description: "[spam] Stop posting the same ad." });
    expect(accountStanding([adminWarn], { ban_status: "final_warning" }))
      .toMatchObject({ kind: "strike", type: "admin_warning", n: 2, of: 3, nowKey: "acct.rungPosterCancel2", nextKey: "acct.rungJobDenial3", finalWarning: true });
    // Without final_warning the same row is the 1st rung, plainly worded.
    expect(accountStanding([adminWarn], { ban_status: "active" })).toMatchObject({ kind: "strike", n: 1, nowKey: "acct.rungPosterCancel1b" });
    // A ladder already on its final-warning rung is left as JOB-411 built it.
    expect(accountStanding([row({ action_taken: "warning" })], { ban_status: "final_warning" })).toMatchObject({ n: 2, of: 4 });
    expect((accountStanding([row({ action_taken: "warning" })], { ban_status: "final_warning" }) as { finalWarning?: boolean }).finalWarning).toBeUndefined();

    profileBox.value = { ban_status: "final_warning" };
    wrap(<WarningsTab violations={[]} loading={false} onBack={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Final warning" })).toBeTruthy();
    expect(screen.getByText(enAccount["acct.finalBody"])).toBeTruthy();
    expect(screen.queryByText("Good standing")).toBeNull();
    expect(document.querySelector("[data-warnings-appeal]")).not.toBeNull();
    cleanup();

    profileBox.value = { ban_status: "final_warning" };
    wrap(<WarningsTab violations={[adminWarn]} loading={false} onBack={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Final warning" })).toBeTruthy();
    expect(screen.getByText("From our team: final warning. The next one: 7-day suspension.")).toBeTruthy();
    expect(screen.queryByText(/Strike 1 of 3/)).toBeNull();
    expect(enAccount["acct.finalBody"]).toBe("One more strike means a 7-day suspension.");
    expect(esAccount["acct.finalBody"]).toBe("Una falta más significa una suspensión de 7 días.");
  });

  it("FTU-1391 / FTU-1630 (review): the hero speaks plainly and says strikes don't expire", async () => {
    profileBox.value = { ban_status: "active" };
    const view = wrap(<WarningsTab violations={[row({ violation_type: "cancel_with_helper", action_taken: "warning" })]} loading={false} onBack={() => {}} />);
    expect(await screen.findByText("Cancels on your posts: a warning. The next one: final warning.")).toBeTruthy();
    expect(screen.getByText(enAccount["acct.strikesNoExpiry"])).toBeTruthy();
    const text = view.container.textContent ?? "";
    expect(text).not.toMatch(/admins notified|written warning recorded|admin reviews/);
    cleanup();
    // The top rung, on either ladder.
    profileBox.value = { ban_status: "active" };
    wrap(<WarningsTab violations={[row({ violation_type: "cancel_with_helper", action_taken: "final_warning" })]} loading={false} onBack={() => {}} />);
    expect(await screen.findByText(`Cancels on your posts: final warning. The next one: ${enAccount["acct.rungTopPause"]}.`)).toBeTruthy();
    expect(enAccount["acct.rungTopPause"]).toBe("7-day pause while we decide whether to close your account for good");
    expect(enAccount["acct.strikesNoExpiry"]).toMatch(/^Account strikes don't expire\./);
    for (const k of ["acct.rungPosterCancel1b", "acct.rungTopPause", "acct.finalBody", "acct.strikesNoExpiry"] as const) {
      expect(esAccount[k], k).toBeTruthy();
      expect(`${enAccount[k]} ${esAccount[k]}`, k).not.toMatch(/—|admin/);
    }
  });

  it("FTU-0587 (review 2): Good standing over a history row never says no warnings or violations on record", async () => {
    // ban_status is back to active, but a low-ratings row is on record: the hero is good, the history row shows.
    profileBox.value = { ban_status: "active" };
    const view = wrap(<WarningsTab violations={[row({ violation_type: "low_ratings", action_taken: "warning" })]} loading={false} onBack={() => {}} />);
    expect(await screen.findByText("Good standing")).toBeTruthy();
    expect(view.container.textContent).not.toMatch(/No warnings or violations on record/);
    expect(screen.getByText(enAccount["acct.goodBodyHasHistory"])).toBeTruthy();
    expect(screen.getByText("Low ratings")).toBeTruthy();
    cleanup();
    // A dismissed case reads the same way.
    profileBox.value = { ban_status: "active" };
    const dismissed = wrap(<WarningsTab violations={[row({ violation_type: "admin_action", action_taken: "review_dismissed" })]} loading={false} onBack={() => {}} />);
    expect(await screen.findByText("Good standing")).toBeTruthy();
    expect(dismissed.container.textContent).not.toMatch(/No warnings or violations on record/);
    cleanup();
    // Zero rows keeps the plain sentence.
    profileBox.value = { ban_status: "active" };
    wrap(<WarningsTab violations={[]} loading={false} onBack={() => {}} />);
    expect(await screen.findByText(enAccount["acct.goodBody"])).toBeTruthy();
    expect(enAccount["acct.goodBodyHasHistory"]).toBe("No penalty right now. Your past record is below.");
    expect(esAccount["acct.goodBodyHasHistory"]).toBe("Sin sanción por ahora. Su historial está abajo.");
  });

  it("FTU-0658 (review 2): 30 days before a verified license or insurance expires, the page says to send the new one", () => {
    const day = 24 * 60 * 60 * 1000;
    const in10 = new Date(Date.now() + 10 * day).toISOString();
    const in60 = new Date(Date.now() + 60 * day).toISOString();
    const past = new Date(Date.now() - 2 * day).toISOString();
    // License 10 days out shows; insurance 60 days out does not.
    const soon = render(<ExpiringSoonNotice licenseExpiresAt={in10} insuranceExpiresAt={in60} licVerified insVerified />);
    expect(soon.container.textContent).toContain(`Your license expires ${formatShortDate(in10)}. It counts until then. That day, send the new one here so you can keep applying to licensed jobs.`);
    expect(soon.container.textContent).not.toMatch(/Your insurance expires/);
    cleanup();
    // Insurance 10 days out shows; a license 60 days out does not.
    const ins = render(<ExpiringSoonNotice licenseExpiresAt={in60} insuranceExpiresAt={in10} licVerified insVerified />);
    expect(ins.container.textContent).toContain(`Your insurance expires ${formatShortDate(in10)}. It counts until then. That day, send the new one here so you can keep applying to licensed and insured jobs.`);
    expect(ins.container.textContent).not.toMatch(/Your license expires/);
    cleanup();
    // 60 days out, already past, no date, or not verified: nothing.
    for (const props of [
      { licenseExpiresAt: in60, insuranceExpiresAt: in60, licVerified: true, insVerified: true },
      { licenseExpiresAt: past, insuranceExpiresAt: null, licVerified: true, insVerified: false },
      { licenseExpiresAt: in10, insuranceExpiresAt: in10, licVerified: false, insVerified: false },
    ]) {
      const none = render(<ExpiringSoonNotice {...props} />);
      expect(none.container.querySelector("[data-credential-expiring]")).toBeNull();
      cleanup();
    }
    // The tab passes the row's expiry dates and verified flags.
    const tab = code("src/components/profile/CredentialsTab.tsx");
    expect(tab).toContain("<ExpiringSoonNotice licenseExpiresAt={data.license_expires_at ?? null} insuranceExpiresAt={data.insurance_expires_at ?? null} licVerified={licVerified} insVerified={insVerified} />");
    for (const k of ["cred.expiresSoonLicense", "cred.expiresSoonInsurance"] as const) {
      expect(esAccount[k], k).toContain("{date}");
      expect(`${enAccount[k]} ${esAccount[k]}`, k).not.toMatch(/—/);
      // FTU-0658 (review 3): the badge is not what lapses; the licensed jobs are.
      expect(`${enAccount[k]} ${esAccount[k]}`, k).not.toMatch(/badge|insignia/i);
    }
  });

  it("FTU-0657 (review 3): the verified line promises licensed jobs until the date, not a badge that comes off", () => {
    expect(enAccount["cred.verifiedUntil"]).toBe("Verified. It counts for licensed jobs until {date}.");
    expect(esAccount["cred.verifiedUntil"]).toBe("Verificado. Cuenta para trabajos con licencia hasta el {date}.");
    expect(code("src/components/profile/credentialsTab/CredentialCard.tsx")).toContain("`Verified. It counts for licensed jobs until ${formatShortDate(expiresAt)}.`");
  });

  it("FTU-0657 (review 4): verified insurance says it counts only with the license", () => {
    clockIn2026();
    expect(enAccount["cred.verifiedUntilInsurance"]).toBe("Verified. With your license, it counts for licensed and insured jobs until {date}.");
    expect(esAccount["cred.verifiedUntilInsurance"]).toBe("Verificado. Con su licencia, cuenta para trabajos con licencia y seguro hasta el {date}.");
    const props = {
      kind: "insurance" as const,
      url: "u1/insurance.pdf",
      reason: null,
      draft: undefined,
      on: true,
      removing: false,
      addInputRefs: { current: {} },
      attachDoc: () => true,
      setIntent: () => {},
      discardDraft: () => {},
      openDoc: () => {},
      setPullBack: () => {},
    };
    const ins = render(<CredentialCard {...props} state="verified" expiresAt="2027-03-01T12:00:00Z" />);
    expect(ins.container.textContent).toMatch(/Verified\. With your license, it counts for licensed and insured jobs until Mar 1, 2027\./);
    expect(ins.container.textContent).not.toMatch(/It counts for licensed jobs until/);
    cleanup();
    const lic = render(<CredentialCard {...props} kind="license" url="u1/license.pdf" state="verified" expiresAt="2027-03-01T12:00:00Z" />);
    expect(lic.container.textContent).toMatch(/Verified\. It counts for licensed jobs until Mar 1, 2027\./);
    cleanup();
  });

  it("FTU-1630 (review 3): a BanDialog ban that has ended is history, not 'Strike 3 of 3' and a 7-day pause", async () => {
    const ban = { violation_type: "admin_action", action_taken: "temp_ban", created_at: "2026-10-01T00:00:00Z" };
    const over = accountStanding([ban], { ban_status: "active" });
    expect(over.kind).toBe("good");
    expect("nowKey" in over ? over.nowKey : null).not.toBe("acct.rungTopPause");
    // Still on: suspended, on the team's own rung, never the cancel ladder's 7-day review.
    const later = new Date(Date.now() + 20 * 86_400_000).toISOString();
    const on = accountStanding([ban], { ban_status: "temp_banned", auto_suspended_until: later });
    expect(on).toMatchObject({ kind: "suspended", type: "admin_action", n: 1, of: 1, nowKey: "acct.rungAdminSuspension", nextKey: null });
    expect(enAccount["acct.rungAdminSuspension"]).toBe("a suspension");
    expect(esAccount["acct.rungAdminSuspension"]).toBe("una suspensión");
    // Another ladder's strike still leads when the ban is over.
    const withStrike = accountStanding([ban, { violation_type: "cancel_with_helper", action_taken: "warning", created_at: "2026-09-01T00:00:00Z" }], { ban_status: "active" });
    expect(withStrike).toMatchObject({ kind: "strike", type: "cancel_with_helper", n: 1 });
    // The page: good standing, with the row in the history below, no pause and no "Strike 3 of 3".
    profileBox.value = { ban_status: "active" };
    wrap(<WarningsTab violations={[row({ violation_type: "admin_action", action_taken: "temp_ban", created_at: "2026-10-01T00:00:00Z" })]} loading={false} onBack={() => {}} />);
    expect(await screen.findByText(enAccount["acct.goodBodyHasHistory"])).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Strike 3 of 3|7-day pause/);
    cleanup();

    // Review 4: a ban still running reads "From our team: a suspension." with no "1 of 1 strikes" meter.
    profileBox.value = { ban_status: "temp_banned", auto_suspended_until: later };
    const running = wrap(<WarningsTab violations={[row({ violation_type: "admin_action", action_taken: "temp_ban", created_at: "2026-10-01T00:00:00Z" })]} loading={false} onBack={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Suspended" })).toBeTruthy();
    expect(screen.getByText(/From our team: a suspension\./)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/suspension from our team|1 of 1/);
    expect(running.container.querySelector("[data-strikes-line]")).toBeNull();
  });

  it("FTU-1403 (review nit): the business name hint says insurance, not COI", () => {
    const tab = code("src/components/profile/CredentialsTab.tsx");
    expect(tab).toContain("If your license or insurance is issued to a company, add the name exactly as it appears on the document.");
    expect(tab).not.toContain("If your license or COI is issued");
  });
});
