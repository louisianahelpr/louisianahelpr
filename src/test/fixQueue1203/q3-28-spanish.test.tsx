/**
 * Fix queue 12-3 Q3-28, FTU-0595 / FTU-1411: Edit profile, its parts (photo and name, checks card, recent work, save
 * bar), the photo crop dialog and Settings' version line were English for a member who picked Español. They now read
 * their words from enAccount/esAccount through wordInLang, and follow a language switch. The phone field's error and
 * the save bar's "fix the phone first" line read pef.phoneError. FTU-1411 is only partly covered here (its Edit profile
 * part); Schedule, Work record, Home history, Wrapped, Pets and Host automation are a follow-up packet.
 *
 * @mutate src/components/profile/ProfileEditForm.tsx | mb-1.5 block">{wordInLang("pef.phone", "Phone")}</Label> | mb-1.5 block">Phone</Label>
 * @mutate src/components/profile/ProfileEditForm.tsx | className="text-ds-11 block">{wordInLang("pef.aboutYou", "About you")}</Label> | className="text-ds-11 block">About you</Label>
 * @mutate src/components/profile/profileEditForm/SaveBar.tsx | : wordInLang("pef.saveChanges", "Save changes")} | : "Save changes"}
 * @mutate src/components/profile/profileEditForm/RecentWorkSection.tsx | {wordInLang("pef.recentWork", "Recent work")} | Recent work
 * @mutate src/components/profile/profileEditForm/TrustMarksCard.tsx |   const phoneLabel = wordInLang("pef.trustPhone", "Phone"); |   const phoneLabel = "Phone";
 * @mutate src/components/profile/AvatarCropDialogView.tsx | <DialogHero title={wordInLang("pef.cropTitle", "Position your photo")} /> | <DialogHero title="Position your photo" />
 * @mutate src/components/profile/profileEditForm/PhotoNameSection.tsx | {wordInLang("pef.photoPublic", "Anyone can see this photo. Never use a photo of an ID, license or document.")} | Anyone can see this photo. Never use a photo of an ID, license or document.
 * @mutate src/components/profile/ProfileEditForm.tsx | <FieldError id="phone-error">{phoneErrorText}</FieldError> | <FieldError id="phone-error">{phoneError}</FieldError>
 * @mutate src/components/profile/ProfileEditForm.tsx | `Fix the phone first: ${phoneErrorText}`, { why: phoneErrorText ?? "" }) | `Fix the phone first: ${phoneError}`, { why: phoneError ?? "" })
 * @mutate src/components/profile/ProfileEditForm.tsx |   useLanguage(); // FTU-0595 (Q3-28): the form's words follow a language switch |
 * @mutate src/components/profile/ProfileEditForm.tsx | text-muted-foreground">{wordInLang(`postJob.group.${g.id}`, g.label)}</p> | text-muted-foreground">{g.label}</p>
 * @mutate src/components/profile/ProfileEditForm.tsx | aria-label={wordInLang(`postJob.group.${g.id}`, g.label)} data-skill-group | aria-label={g.label} data-skill-group
 * @mutate src/components/profile/ProfileEditForm.tsx | whitespace-nowrap">{wordInLang(`jc.${value}`, skillWords(label))}</span> | whitespace-nowrap">{label}</span>
 * @mutate src/components/profile/ProfileEditForm.tsx | onClick={() => toggleSkillPreset(label)} | onClick={() => toggleSkillPreset(wordInLang(`jc.${value}`, label))}
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { es } from "@/lib/i18n/es";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/hooks/useParishForZip", () => ({ useParishForZip: () => ({ parish: null, unknownZip: false }), UNKNOWN_ZIP_MESSAGE: "x" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("react-easy-crop", () => ({ default: () => null }));
vi.mock("@/hooks/useIdentityCheckOn", () => ({ useIdentityCheckOn: () => true, useIdentityCheckStatus: () => ({ on: true, settled: true }) }));

import { ProfileEditForm } from "@/components/profile/ProfileEditForm";
import { SaveBar } from "@/components/profile/profileEditForm/SaveBar";
import { TrustMarksCard } from "@/components/profile/profileEditForm/TrustMarksCard";
import AvatarCropDialogView from "@/components/profile/AvatarCropDialogView";
import type { Profile } from "@/components/profile/profileEditForm/types";

const P = (o: Partial<Profile> = {}) =>
  ({ user_id: "u-1", avatar_url: null, idv_status: "verified", stripe_payouts_enabled: false, ...o }) as unknown as Profile;
const props = {
  profile: P(),
  firstName: "Lexi", lastName: "Lombas",
  phone: "(337) 555-0142", setPhone: vi.fn(), location: "Delcambre", setLocation: vi.fn(), zipCode: "70528", setZipCode: vi.fn(),
  bio: "I cut grass and haul off brush around Delcambre.", setBio: vi.fn(), skills: "", setSkills: vi.fn(), initials: "LL",
  avatarUploading: false, saving: false, justSaved: false, onSave: vi.fn(), onAvatarUpload: vi.fn(), onBack: vi.fn(),
};
const crop = {
  src: "blob:x", crop: { x: 0, y: 0 }, zoom: 1, area: null, saving: false, error: null,
  onCropChange: vi.fn(), onZoomChange: vi.fn(), onArea: vi.fn(), onCancel: vi.fn(), onSave: vi.fn(),
};

/** Everything a member reads or hears: text, placeholders, aria-labels and alt text. */
function words(): string {
  const parts = [document.body.textContent ?? ""];
  document.querySelectorAll("[placeholder],[aria-label],[alt]").forEach((el) => {
    for (const a of ["placeholder", "aria-label", "alt"]) parts.push(el.getAttribute(a) ?? "");
  });
  return parts.join(" | ").replace(/\s+/g, " ");
}

function screens(ui: ReactNode = null) {
  return render(
    <MemoryRouter>
      <ProfileEditForm {...props} />
      <SaveBar dirty blocked={false} reason={null} saving={false} justSaved={false} onDiscard={vi.fn()} onSave={vi.fn()} />
      <TrustMarksCard profile={P({ stripe_payouts_enabled: false })} phone="" />
      <AvatarCropDialogView {...crop} />
      {ui}
    </MemoryRouter>,
  );
}

/** The English FTU-0595 quotes, plus the rest of the form's words this packet moved. */
const ENGLISH = [
  "Phone", "Area", "ZIP", "About you", "I can help with", "Recent work", "Save changes", "Preview",
  "Position your photo", "Use photo", "Shown as an area, never your address.", "Only if you want to work jobs.",
  "Neighbors read this on your public profile.", "Anyone can see this photo", "Your full name stays private.",
  "Photos save automatically.", "Looks good", "Tap what applies", "Drag to move", "Set up", "Remove this photo",
];

beforeEach(() => { __resetLangForTests(); window.localStorage.clear(); });
afterEach(() => { cleanup(); __resetLangForTests(); });

describe("FTU-0595 FTU-1411: Edit profile and its parts in Spanish (Q3-28)", () => {
  it("FTU-0595 FTU-1411: in English the listed words show (the check below is not vacuous)", () => {
    screens();
    const w = words();
    for (const e of ENGLISH.filter((x) => x !== "Remove this photo")) expect(w, e).toContain(e);
  });

  it("FTU-0595 FTU-1411: with Español picked, none of the listed English words show", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    screens();
    const w = words();
    for (const e of ENGLISH) expect(w, e).not.toContain(e);
    for (const k of ["pef.phone", "pef.aboutYou", "pef.canHelpWith", "pef.saveChanges", "pef.cropTitle", "pef.recentWork", "pef.trustSetUp"] as const) {
      expect(w, k).toContain(esAccount[k]);
    }
    expect(w).toContain("Los vecinos ven “Lexi L.”");
  });

  it("FTU-0595 FTU-1411: the form follows a switch to Español while it is open", async () => {
    screens();
    expect(words()).toContain("About you");
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    expect(words()).not.toContain("About you");
    expect(words()).toContain(esAccount["pef.aboutYou"]);
  });

  it("FTU-0595: a short phone shows its error in Spanish, under the field and in the save sentence", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    render(<MemoryRouter><ProfileEditForm {...props} phone="555" /></MemoryRouter>);
    fireEvent.blur(document.getElementById("phone") as HTMLElement);
    const err = document.getElementById("phone-error");
    expect(err?.textContent).toBe(esAccount["pef.phoneError"]);
    const w = words();
    expect(w).not.toContain("Enter a 10-digit");
    expect(w).toContain(esAccount["pef.phoneError"]);
    const why = document.querySelector("[data-save-reason]")?.textContent;
    expect(why).toBe(esAccount["pef.fixPhoneFirst"].replace("{why}", esAccount["pef.phoneError"]));
  });

  it("FTU-0595: the I can help with group headings and skill chips read Spanish, and a tap still saves the English skill", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    const setSkills = vi.fn();
    render(<MemoryRouter><ProfileEditForm {...props} setSkills={setSkills} /></MemoryRouter>);
    const heads = [...document.querySelectorAll("[data-skill-group-head]")].map((el) => el.textContent?.trim());
    expect(heads.length).toBeGreaterThan(3);
    for (const e of ["Something else", "Home", "Yard", "Moving & errands"]) expect(heads, e).not.toContain(e);
    expect(heads).toContain(es["postJob.group.home"]);
    expect(heads).toContain(es["postJob.group.other"]);
    const groupNames = [...document.querySelectorAll("[data-skill-group]")].map((el) => el.getAttribute("aria-label"));
    expect(groupNames).not.toContain("Home");
    expect(groupNames).toContain(es["postJob.group.home"]);
    const chips = [...document.querySelectorAll("[data-skill-group] button")].map((el) => el.textContent?.trim());
    for (const e of ["Cleaning", "Yard work", "Handyman"]) expect(chips, e).not.toContain(e);
    expect(chips).toContain(es["jc.cleaning"]);
    expect(chips).toContain(es["jc.yard_work"]);
    const cleaning = [...document.querySelectorAll("[data-skill-group] button")].find((el) => el.textContent?.trim() === es["jc.cleaning"]);
    fireEvent.click(cleaning as HTMLElement);
    expect(setSkills).toHaveBeenCalledWith("Cleaning");
  });

  it("FTU-0595: in English the group headings and chips keep their English words", () => {
    render(<MemoryRouter><ProfileEditForm {...props} /></MemoryRouter>);
    const heads = [...document.querySelectorAll("[data-skill-group-head]")].map((el) => el.textContent?.trim());
    expect(heads).toContain("Home");
    expect(heads).toContain("Something else");
    const chips = [...document.querySelectorAll("[data-skill-group] button")].map((el) => el.textContent?.trim());
    expect(chips).toContain("Cleaning");
    expect(chips).toContain("Yard work");
  });

  it("FTU-0595: in English the short-phone error still reads the same words", () => {
    render(<MemoryRouter><ProfileEditForm {...props} phone="555" /></MemoryRouter>);
    fireEvent.blur(document.getElementById("phone") as HTMLElement);
    expect(document.getElementById("phone-error")?.textContent).toBe("Enter a 10-digit phone number.");
  });

  it("FTU-0595 FTU-1411: every new key has Spanish of its own, with no em dash and the same {placeholders}", () => {
    const keys = (Object.keys(enAccount) as (keyof typeof enAccount)[]).filter((k) =>
      /^pef\.(preview|phone|phoneError|area|zip|zipError|fixPhoneFirst|fixZipFirst|areaNote|aboutYou|looksGood|bioPlaceholder|bioNote|canHelpWith|onlyIfWork|nListed|somethingElse\w*|skillsNote|saveNote\w*|saveChanges|saving|saved|discard\w*|photo\w*|changePhoto|yourName|publicName|trust(Phone|PhotoId|Added|Add|Verified|Checking|SetUp|Later)|recentWork\w*|workSample|removePhotoAria|crop\w*)$|^acct\.(showSection|appVersion|appUpdated)$/.test(k),
    );
    expect(keys.length).toBeGreaterThan(45);
    for (const k of keys) {
      const es = esAccount[k];
      expect(es, k).toBeTruthy();
      expect(es, k).not.toMatch(/—/);
      expect(enAccount[k], k).not.toMatch(/—/);
      const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
      expect(holes(es), k).toBe(holes(enAccount[k]));
    }
  });
});
