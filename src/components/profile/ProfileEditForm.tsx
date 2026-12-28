import { FieldError } from "@/components/ui/FieldError";
import { Button } from "@/components/ui/button";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { contactLeakFieldError } from "@/lib/contactLeakField";
import { displayUsPhone } from "@/lib/smsConsent";
import { profilePhoneComplete, profilePhoneError } from "@/lib/profilePhone";
import { useEffect, useRef, useState } from "react";
import { useKeyboardInset } from "@/hooks/useKeyboardInset";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Check, Lock, MapPin } from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";
import { useParishForZip, UNKNOWN_ZIP_MESSAGE } from "@/hooks/useParishForZip";
import { t, useLanguage } from "@/lib/i18n/language";
import { SKILL_GROUPS } from "@/lib/jobCategoryGroups";
import { CategoryIcon } from "@/components/job/CategoryIcon";
import { TextAlertsNumberNote } from "@/components/profile/TextAlertsNumberNote";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import type { ProfileEditFormProps } from "@/components/profile/profileEditForm/types";
import { usePortfolio } from "@/components/profile/profileEditForm/usePortfolio";
import { PhotoNameSection } from "@/components/profile/profileEditForm/PhotoNameSection";
import { RecentWorkSection } from "@/components/profile/profileEditForm/RecentWorkSection";
import { TrustMarksCard } from "@/components/profile/profileEditForm/TrustMarksCard";
import { useNavigate, useSearchParams } from "react-router-dom";
import { SaveBar } from "@/components/profile/profileEditForm/SaveBar";
import { isProfileEditDirty, savedName } from "@/components/profile/profileEditForm/isProfileEditDirty";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { TAB_TITLES } from "@/pages/profile/types";
import { memberProfilePath } from "@/lib/profileLink/memberProfilePath";
import { skillWords } from "@/lib/jobCategories";
import { useInAppLinkGuard } from "@/hooks/useInAppLinkGuard";

export type { ProfileEditFormProps } from "@/components/profile/profileEditForm/types";

// Preset skill chips — the canonical job categories, grouped under Post a
// job's own groups (SKILL_GROUPS, src/lib/jobCategoryGroups.ts; owner
// 2026-10-27), minus "Other" (that's the free-text field under "Something
// else", not a chip itself). "Moving" and "Events" get a small wording nudge
// ("Moving help" / "Event help", skillChipLabel) since these describe a
// *skill offered*, not a job category being posted; those words are what is
// saved, unchanged.
const SKILL_PRESETS = SKILL_GROUPS.flatMap((g) => g.skills);

/** A phone number's field: wide enough for "(504) 555-0199" and its tick, never the whole column. */
export const SHORT_FIELD_MEASURE = "max-w-[22rem]";
/** Area + ZIP side by side: a city name and five digits. */
export const AREA_FIELD_MEASURE = "max-w-[36rem]";

/** Audit 11-10 F457: the words under a ZIP left with 1-4 digits. */
const zipFieldError = () => wordInLang("pef.zipError", "ZIP is 5 digits.");

/**
 * FTU-0594 / FTU-1409 (fix queue 12-3 Q4-09): the About-you counter. It said "At least 20 characters (20 to go)",
 * a minimum nothing enforces (submit checks only phone and ZIP, profiles.bio has no CHECK), so a short bio saved
 * anyway and the rule was false. Now a hint while the box is empty and a plain count once there is text; the
 * "Looks good" tick past 20 stays.
 */
export function bioCounterText(bio: string): string {
  const n = bio.trim().length;
  if (n === 0) return wordInLang("pef.bioHint", "A sentence or two works best");
  return wordInLang("pef.bioCount", `${n} characters`, { n });
}

export function ProfileEditForm({
  profile,
  firstName,
  lastName, setFirstName, setLastName,
  phone,
  setPhone,
  location,
  setLocation,
  zipCode,
  setZipCode,
  bio,
  setBio,
  skills,
  setSkills,
  initials,
  avatarUploading,
  saving,
  justSaved,
  onSave,
  onAvatarUpload,
  onBack,
  onPortfolioChange,
}: ProfileEditFormProps) {
  useLanguage(); // FTU-0595 (Q3-28): the form's words follow a language switch
  // Home's "Pick what you do" opens this form at the "I can help with" chips
  // (?focus=skills, SKILLS_FOCUS_PATH), not at the top with the chips below
  // the fold (app audit A3-C11, 2026-10-29). Once per arrival, after the
  // profile has loaded so the card is in place.
  const [searchParams] = useSearchParams();
  const focusSkills = searchParams.get("focus") === "skills";
  const skillsCardRef = useRef<HTMLDivElement>(null);
  const focusedSkillsRef = useRef(false);
  useEffect(() => {
    if (!focusSkills || !profile || focusedSkillsRef.current) return;
    focusedSkillsRef.current = true;
    requestAnimationFrame(() => skillsCardRef.current?.scrollIntoView({ block: "start" }));
  }, [focusSkills, profile]);
  // ID-verification status locals removed with the manual-upload card —
  // Stripe Identity owns that status now (stripe-idv-start / -webhook).
  // Contact details in a bio never save (rejected server-side, 23514);
  // show that inline while typing.
  const bioLeak = contactLeakFieldError(bio, "bio");
  const areaLeak = contactLeakFieldError(location, "area"), skillsLeak = contactLeakFieldError(skills, "what you help with"); // PRO-13: these show on the public page too
  const bioOk = bio.trim().length >= 20 && !bioLeak;
  // The server's own rule (guard_profile_phone): empty, or 10 digits (11 with
  // a leading 1). Q2654: "555" showed nothing until a toast after Save; the
  // words now show under the field once it is left, and Save waits for them.
  const phoneValid = profilePhoneComplete(phone);
  const phoneError = profilePhoneError(phone), phoneErrorText = phoneError ? wordInLang("pef.phoneError", phoneError) : null; // FTU-0595: shown in the member's language
  const [phoneLeft, setPhoneLeft] = useState(false);
  // Enter in a field submits the form too: an invalid phone shows its words
  // instead of a round-trip that counts toward save_my_phone's limit.
  const submit = (e: React.FormEvent) => {
    if (phoneError || zipError) {
      e.preventDefault();
      setPhoneLeft(true);
      setZipLeft(true);
      return;
    }
    onSave(e);
  };
  const locationValid = location.trim().length > 0 && !areaLeak;
  // Skills are stored as ONE comma-separated string (profiles.skills) — the
  // format every consumer already parses. Split here only to count and to
  // preview the pills the public profile will render.
  const skillList = skills.split(",").map((s) => s.trim()).filter(Boolean);

  // Presets vs. custom ("Other") — split skillList by whether each entry
  // case-insensitively matches a preset chip label. Anything left over is
  // custom text a Helpr typed (or a skill saved before this chip picker
  // existed), so it must stay visible and editable, not silently dropped.
  const presetLabelsLower = new Set(SKILL_PRESETS.map((s) => s.label.toLowerCase()));
  const selectedPresets = skillList.filter((s) => presetLabelsLower.has(s.toLowerCase()));
  const customSkills = skillList.filter((s) => !presetLabelsLower.has(s.toLowerCase()));

  function toggleSkillPreset(label: string) {
    const isSelected = skillList.some((s) => s.toLowerCase() === label.toLowerCase());
    const next = isSelected
      ? skillList.filter((s) => s.toLowerCase() !== label.toLowerCase())
      : [...skillList, label];
    setSkills(next.join(", "));
  }

  // Dirty check against the saved profile — see isProfileEditDirty.
  const dirty = isProfileEditDirty({ phone, location, zipCode, bio, skills, ...(setFirstName ? { firstName, lastName } : {}) }, profile);
  // F261a (audit 11-10): leaving with unsaved edits asks first (the save bar shows only once something changed, VN-40).
  // Discard puts the five fields back to the saved profile, so the edits do not wait in the form for the next visit.
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const backOrAsk = () => (dirty ? setConfirmDiscard(true) : onBack());
  // FTU-0593: any other in-app link (the desktop rail, the dock) asks the same question; Discard then goes there.
  // Closing or reloading the tab on the web asks the browser's own question.
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  useInAppLinkGuard(dirty, setLeaveTo);
  // FTU-0593 (fix queue 12-3 Q4-09): Preview went straight to the public profile, which unmounts Profile.tsx where
  // the field state lives, so typed edits were dropped with no word. With unsaved edits it asks first; "Save and
  // preview" saves, then opens the profile only once the save has landed (the saved profile matches the fields).
  const [confirmPreview, setConfirmPreview] = useState(false);
  const [previewAfterSave, setPreviewAfterSave] = useState(false);
  // FTU-1410: the save bar's Discard puts the five fields back and stays on the page.
  const revert = () => {
    setPhone(profile?.phone ?? ""); setLocation(profile?.location ?? ""); setZipCode(profile?.zip_code ?? "");
    setBio(profile?.bio ?? ""); setSkills(profile?.skills ?? "");
    // FTU-1388 (Q3-03 review): the name fields count as edits, so Discard puts them back too.
    if (setFirstName && setLastName) { const saved = savedName(profile); setFirstName(saved.firstName); setLastName(saved.lastName); }
  };
  const discard = () => {
    setConfirmDiscard(false);
    revert();
    if (leaveTo) {
      setLeaveTo(null);
      navigate(leaveTo);
    } else onBack();
  };

  // Resolve parish from ZIP to validate it (the check mark and the unknown-ZIP
  // warning). The parish itself is NOT shown here any more (owner, 2026-09-14,
  // VN-38: "remove parish vermilion from edit profile"); Profile.tsx still
  // looks it up and saves it with the ZIP.
  const { parish: zipParish, unknownZip } = useParishForZip(zipCode, location, setLocation);
  // Recognised, not merely five digits — an unknown ZIP shows its own warning.
  const zipValid = zipCode.length === 5 && !unknownZip && !!zipParish;
  // Audit 11-10 F457: "123" left in ZIP showed nothing (only the tick was gone). Said under the field once left,
  // and Save waits for it like the phone: a 1-4 digit ZIP is one the parish lookup can never resolve.
  const [zipLeft, setZipLeft] = useState(false);
  const zipError = zipCode.length > 0 && zipCode.length < 5 ? zipFieldError() : null;
  const saveBlockedReason = phoneError ? wordInLang("pef.fixPhoneFirst", `Fix the phone first: ${phoneErrorText}`, { why: phoneErrorText ?? "" }) : zipError ? wordInLang("pef.fixZipFirst", `Fix the ZIP first: ${zipError}`, { why: zipError }) : null;

  // "Other" skills free-text — kept as its own local buffer (not derived
  // fresh from `skills` on every render) so typing a comma doesn't
  // instantly re-join/trim the field out from under the cursor. Resynced
  // only when the underlying saved profile's skills change (initial load /
  // navigating back to this tab).
  const [customText, setCustomText] = useState(customSkills.join(", "));
  useEffect(() => {
    const saved = (profile?.skills ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const savedCustom = saved.filter((s) => !presetLabelsLower.has(s.toLowerCase()));
    setCustomText(savedCustom.join(", "));
    // presetLabelsLower is a stable module-derived Set each render; only
    // profile?.skills should re-trigger this resync.
  }, [profile?.skills]);

  function handleCustomTextChange(value: string) {
    setCustomText(value);
    const customList = value.split(",").map((s) => s.trim()).filter(Boolean);
    setSkills([...selectedPresets, ...customList].join(", "));
  }

  // iOS hides the bio textarea (and the ID/portfolio controls below it)
  // behind the keyboard when focused, since they sit low in this scrollable
  // form. When the keyboard rises, scroll the focused control into view —
  // same useKeyboardInset pattern Messages uses to lift its composer.
  const keyboardInset = useKeyboardInset();
  useEffect(() => {
    if (keyboardInset <= 0) return;
    const el = document.activeElement;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      // Defer a frame so layout settles to the keyboard-inset viewport first.
      requestAnimationFrame(() => {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  }, [keyboardInset]);

  // ─── Work portfolio (profiles.portfolio_urls) ──────────────────────
  const {
    portfolioUrls,
    portfolioUploading,
    portfolioInputRef,
    handlePortfolioPick,
    removePortfolioAt,
  } = usePortfolio({ profile, onPortfolioChange });
  const navigate = useNavigate();
  const previewProfile = () => {
    if (!profile?.user_id) return;
    if (dirty) setConfirmPreview(true);
    else navigate(memberProfilePath(profile.user_id));
  };
  // Waits out the save: a save that never started (bad phone or ZIP) or failed leaves the form dirty, so no preview.
  useEffect(() => {
    if (!previewAfterSave || saving) return;
    setPreviewAfterSave(false);
    if (!dirty && profile?.user_id) navigate(memberProfilePath(profile.user_id));
  }, [previewAfterSave, saving, dirty, profile?.user_id, navigate]);

  return (
    // Bottom padding clears the sticky save bar (16+44+16 = 76px) plus a
    // safe-area buffer so the last form field doesn't tuck under the bar.
    // Kept even while the bar is hidden (it only shows once something changed,
    // VN-40), so the page does not jump when it appears.
    // `var(--safe-area-bottom)` for the same reason as SaveBar's own padding:
    // a bare env() reads 0 under <PageTransition>'s promoted ancestor, so the
    // clearance quietly lost the home-indicator allowance.
    <ProfileTabBody bottomClearance="calc(var(--safe-area-bottom, 0px) + 6.5rem)">
      <ProfileTabHeader
        title={wordInLang("settings.editProfile", TAB_TITLES.profile)}
        onBack={backOrAsk}
        // Board 41: "Preview" opens the profile as neighbors see it.
        rightSlot={profile?.user_id ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={previewProfile}
            className="px-2 text-ds-13 font-semibold tracking-normal"
            style={{ color: "hsl(var(--ink-deep))" }}
          >
            {wordInLang("pef.preview", "Preview")}
          </Button>
        ) : undefined}
      />

      <form onSubmit={submit} className="space-y-section">
        {/* V-373 (audit 12-25): how saving works, said once and first (it was fine print at the very bottom, and Recent work
            said the photo half again). One typeface: emphasis is weight and colour only. */}
        <p className="font-sans leading-snug text-ds-14 text-muted-foreground" data-save-note="">
          {/* F099 (owner UI audit 11-09): the two save behaviours in one plain sentence. F261a: the Save changes bar shows only once something changed (VN-40), so it says so. */}
          {wordInLang("pef.saveNoteStart", "Photos save as soon as you add them. Everything else saves when you press")}{" "}
          <span className="font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>{wordInLang("pef.saveChanges", "Save changes")}</span>{wordInLang("pef.saveNoteEnd", ", which shows at the bottom once you change something.")}
        </p>
        {/* Photo + Name section */}
        <PhotoNameSection
          profile={profile}
          firstName={firstName}
          lastName={lastName} setFirstName={setFirstName} setLastName={setLastName}
          initials={initials}
          avatarUploading={avatarUploading}
          onAvatarUpload={onAvatarUpload}
        />

        {/* Contact section */}
        <div className="rounded-2xl liquid-glass p-card space-y-4">
          <div className="space-y-3">
            {/* FIELD MEASURE (app audit A3-L2, 2026-10-29): at 1440 the phone box
                ran 1102px for ten digits. Short fields are sized to what they
                hold; the page column itself stays full width (owner
                2026-10-21, src/lib/pageColumn.ts), so these are unprefixed
                caps on the fields, never a page measure. */}
            <div className={SHORT_FIELD_MEASURE}>
              <Label htmlFor="phone" className="text-ds-11 mb-1.5 block">{wordInLang("pef.phone", "Phone")}</Label>
              <div className="relative">
                <Input id="phone" type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="next" value={displayUsPhone(phone)} onChange={(e) => setPhone(e.target.value)} onBlur={() => setPhoneLeft(true)} aria-invalid={phoneLeft && !!phoneError} aria-describedby={phoneLeft && phoneError ? "phone-error phone-private" : "phone-private"} className={`h-12 ${phoneValid ? "pr-10" : ""}`} />
                {phoneValid && (
                  <Check className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-primary pointer-events-none" aria-hidden />
                )}
              </div>
              {phoneLeft && phoneError && <div className="mt-1"><FieldError id="phone-error">{phoneErrorText}</FieldError></div>}
              {/* FTU-0599 / FTU-1407 / V-374: Area says it is never an address; Phone said nothing about who sees it.
                  The phone is never on the public profile (ProfileHeaderCard dropped it). */}
              <p id="phone-private" data-phone-private="" className="mt-1.5 flex items-start gap-1.5 text-ds-13 leading-snug" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                <Lock className="w-3.5 h-3.5 shrink-0 mt-[2px]" aria-hidden />
                <span className="min-w-0">{wordInLang("pef.phonePrivate", "Never shown to neighbors. We use it to fill in text alerts and Stripe's bank form for you.")}</span>
              </p>
              <TextAlertsNumberNote phone={phone} />
            </div>
            {/* ZIP is a FIXED 6.25rem column, City takes the rest. ZIP now carries
                the same valid ✓ as Phone and City (owner, 2026-09-12). A one-third
                column (~82px at 375) had no room for it — five digits already
                filled it. A 3 : 2 split fixed ZIP and clipped "Baton Rouge, LA" by
                13px instead. Five digits never need more than a fixed width; a
                city name uses whatever is left. Below 360px the two stack, because a
                320px phone clipped the city even before this (29px) and cannot fit both.
                Measured at 320 / 375 / 1440. */}
            <div className={`grid grid-cols-1 min-[360px]:grid-cols-[minmax(0,1fr)_6.25rem] gap-3 ${AREA_FIELD_MEASURE}`}>
              <div>
                {/* Board 41: "Area" (it is shown as an area, never an address). */}
                <Label htmlFor="location" className="text-ds-11 mb-1.5 block">{wordInLang("pef.area", "Area")}</Label>
                <div className="relative">
                  <Input id="location" autoComplete="address-level2" autoCapitalize="words" enterKeyHint="next" value={location} onChange={(e) => setLocation(e.target.value)} aria-invalid={!!areaLeak || undefined} aria-describedby={areaLeak ? "area-contact-leak" : undefined} className={`h-12 px-3 ${locationValid ? "pr-9" : ""}`} />
                  {locationValid && (
                    <Check className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-primary pointer-events-none" aria-hidden />
                  )}
                </div>
                <FieldError id="area-contact-leak">{areaLeak}</FieldError>
              </div>
              <div>
                <Label htmlFor="zipCode" className="text-ds-11 mb-1.5 block">{wordInLang("pef.zip", "ZIP")}</Label>
                <div className="relative">
                  <Input
                    id="zipCode"
                    value={zipCode}
                    onChange={(e) => setZipCode(e.target.value.replace(/\D/g, "").slice(0, 5))}
                    inputMode="numeric"
                    autoComplete="postal-code"
                    maxLength={5}
                    onBlur={() => setZipLeft(true)}
                    aria-invalid={zipLeft && !!zipError}
                    aria-describedby={zipLeft && zipError ? "zip-error" : undefined}
                    // px-3, not the Input default px-4: the last digit of "70808"
                    // once clipped here at 375 (scrollWidth 83 vs clientWidth 80).
                    className={`h-12 px-3 ${zipValid ? "pr-9" : ""}`}
                  />
                  {zipValid && (
                    <Check className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-primary pointer-events-none" aria-hidden />
                  )}
                </div>
                {zipLeft && zipError && <div className="mt-1"><FieldError id="zip-error">{zipError}</FieldError></div>}
              </div>
            </div>
            {/* A ZIP that resolves to nothing must say so — silence used to
                mean both "still typing" and "you are about to be
                unreachable". */}
            <p className="text-ds-11 leading-snug" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {wordInLang("pef.areaNote", "Shown as an area, never your address.")}
            </p>
            {unknownZip && (
              <p role="status" className="flex items-start gap-1 text-ds-11" style={{ color: "hsl(var(--burnt-sienna))" }}>
                <MapPin className="w-3 h-3 shrink-0 mt-0.5" aria-hidden />
                {t(UNKNOWN_ZIP_MESSAGE)}
              </p>
            )}
          </div>
        </div>

        {/* Bio section — ordered before Skills & Services (owner-confirmed
            field order: Phone/City/ZIP, About You, Skills & Services,
            Recent Work). */}
        <div className="rounded-2xl liquid-glass p-card space-y-3">
          {/* A VISIBLE label, like every other field on this form. The bio
              carried its name in `aria-label` only, so a screen reader heard
              "About you" while a sighted user got an unlabelled box between a
              labelled "City / ZIP" row and an unlabelled ID card — the field
              that decides whether somebody hires you, and the one nobody could
              see the name of. `<label htmlFor>` supersedes the aria-label, so
              the two can no longer say different things. */}
          <div className="flex items-baseline justify-between gap-3">
            <Label htmlFor="bio" className="text-ds-11 block">{wordInLang("pef.aboutYou", "About you")}</Label>
            {/* Past 20 characters a "Looks good" tick; below it a plain count (FTU-0594: never a minimum, none is
                enforced). Never "108/20", which reads like an over-limit error. */}
            {/* F098 (owner UI audit 11-09; lead: no new cap): a running count. The bio has no length limit anywhere
                (profiles.bio is text with no CHECK, no validator), so the count is plain, never "n / max". */}
            {bioOk ? (
              <span className="text-ds-11 font-medium text-success inline-flex items-center gap-1" data-bio-count="">
                <Check className="w-3 h-3" /> {wordInLang("pef.looksGood", `Looks good · ${bio.trim().length} characters`, { n: bio.trim().length })}
              </span>
            ) : bio.trim().length < 20 ? (
              <span className="text-ds-11 font-medium text-muted-foreground tabular-nums">
                {/* The old counter ended in "min" and read as minutes (audit 2026-10-29 A3-C5): name the unit.
                    FTU-0594: no minimum is claimed, because none is enforced. */}
                {bioCounterText(bio)}
              </span>
            ) : null}
          </div>
          <Textarea
            id="bio"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder={wordInLang("pef.bioPlaceholder", "What you do, tools you bring, what makes you reliable…")}
            autoCapitalize="sentences"
            className="min-h-[112px] resize-none text-ds-13 leading-relaxed"
            aria-invalid={!!bioLeak || undefined}
            aria-describedby={bioLeak ? "bio-contact-leak" : undefined}
          />
          <FieldError id="bio-contact-leak">{bioLeak}</FieldError>
          <p className="font-sans leading-snug text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {/* Design audit area 09 M10: role-neutral (a member may post, help, buy or sell). */}
            {wordInLang("pef.bioNote", "Neighbors read this on your public profile. The more specific, the better.")}
          </p>
        </div>

        {/* Skills & services — restored 2026-08-27. `profiles.skills` had been
            written on save since April but had no input anywhere in `src/`
            (deleted by an unlabelled bot rewrite), so all 23 live profiles had
            it blank and the public-profile skill pills never rendered.

            STORAGE FORMAT: one comma-separated string, unchanged. Every
            consumer parses it that way — instant-job-match, useDashboardData's
            recommendation scoring, SavedHelperCard, useSavedHelpers' search
            filter and ProfileHeaderCard's pills — so a chip picker or an array
            column would have meant touching all five. A plain text field with
            a live pill preview gives the chip affordance without changing what
            is persisted. */}
        {/* Board 41: "I can help with" (public profile: "Helps with"). V-377 (Q4-09): 16px, was 11px. */}
        <div ref={skillsCardRef} data-skills-card className="rounded-2xl liquid-glass p-card space-y-3 scroll-mt-4">
          <div className="flex items-baseline justify-between gap-3">
            <div>
              <Label htmlFor="skills" data-skills-heading="" className="text-ds-16 font-bold block">{wordInLang("pef.canHelpWith", "I can help with")}</Label>
              {/* F458 (audit 11-10): a poster saw 30 chips with nothing saying they are for Helprs. */}
              <p className="text-ds-11 text-muted-foreground" data-skills-hint="">{wordInLang("pef.onlyIfWork", "Only if you want to work jobs.")}</p>
            </div>
            {skillList.length > 0 && (
              <span className="text-ds-11 font-medium text-success inline-flex items-center gap-1">
                <Check className="w-3 h-3" /> {wordInLang("pef.nListed", `${skillList.length} listed`, { n: skillList.length })}
              </span>
            )}
          </div>
          {/* Preset chips — tap to toggle in/out of the comma-separated
              `skills` string. Same category palette + icon as the job cards
              and the map popup (`categoryColors` + `CategoryIcon`), so a
              skill reads as the same category chip everywhere in the app,
              not a differently-styled one-off here. One scrolling row
              (not wrap) used to keep the card's height fixed — and hid four
              of the eleven presets behind a `scrollbar-hide` overflow. At
              1440 the row was cut mid-word ("Eve…") at the card edge with no
              scrollbar and no fade, and a mouse has no horizontal swipe, so
              those skills were unpickable from the desktop site (state-
              matrix sweep, 2026-09-11). Wrapping shows every preset; the
              card grows by a row or two, which is the honest height of an
              eleven-option picker. */}
          {/* GROUPED UNDER POST A JOB'S CATEGORIES (owner, 2026-10-27: "should be the same top
              categories from the job posting"): one small heading per group, its chips under it,
              the free-text "Other" under "Something else". Guard: src/test/profileSkillsGrouped.test.tsx. */}
          <div className="space-y-3">
            {SKILL_GROUPS.map((g) => (
              <div key={g.id} role="group" aria-label={wordInLang(`postJob.group.${g.id}`, g.label)} data-skill-group={g.id} className="space-y-1.5">
                {/* Design audit 11-17 #9: a sub-label under the "I can help with" field, in sentence case, not a second eyebrow
                    style beside the card headers. */}
                <p data-skill-group-head="" className="text-ds-13 font-medium text-muted-foreground">{wordInLang(`postJob.group.${g.id}`, g.label)}</p>
                {g.skills.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {g.skills.map(({ value, label }) => {
                      const active = skillList.some((s) => s.toLowerCase() === label.toLowerCase());
                      return (
                        <ToggleChip
                          key={value}
                          pressed={active}
                          onClick={() => toggleSkillPreset(label)}
                          /* Board 41 / spec v2 §1.1: one chip style, olive when selected, never a
                             per-category colour (a rust "Handyman" chip read as money). The shared
                             ToggleChip (Q2709, 11-05): 44px, its firm unselected edge, the olive
                             primary when on; filled-vs-outline carries the state, never opacity. */
                        >
                          {active ? (
                            <Check className="w-3 h-3 shrink-0" />
                          ) : (
                            <CategoryIcon category={value} aria-hidden className="w-3 h-3 shrink-0" />
                          )}
                          <span className="font-sans whitespace-nowrap">{wordInLang(`jc.${value}`, skillWords(label))}</span>
                        </ToggleChip>
                      );
                    })}
                  </div>
                  ) : (
                  <div>
                    {/* Polish audit 11-27 #74: the group heading above already says "Something else"; a second visible
                        "Other (not listed above)" said it again. The field keeps its name for screen readers. */}
                    <Label htmlFor="skillsOther" className="sr-only">
                      {wordInLang("pef.somethingElseLabel", "Something else you help with")}
                    </Label>
                    <Input
                      id="skillsOther"
                      value={customText}
                      onChange={(e) => handleCustomTextChange(e.target.value)}
                      placeholder={wordInLang("pef.somethingElsePh", "Anything else you offer…")}
                      autoCapitalize="words"
                      enterKeyHint="done"
                      aria-invalid={!!skillsLeak || undefined} aria-describedby={skillsLeak ? "skills-contact-leak" : undefined}
                      className="h-10"
                    />
                    <FieldError id="skills-contact-leak">{skillsLeak}</FieldError>
                  </div>
                )}
              </div>
            ))}
          </div>
          <p className="font-sans leading-snug text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {wordInLang("pef.skillsNote", "Tap what applies, or type your own. These show as tags on your public profile and decide which jobs get matched to you.")}
          </p>
        </div>

        {/* ID verification card REMOVED (owner, 2026-08-30: "remove done by
            stripe"). This was a manual government-ID upload into the `avatars`
            bucket that set `idv_status: "pending"` for a human to review.
            Identity verification is Stripe Identity's job — see the
            `stripe-idv-start` / `stripe-idv-webhook` edge functions, which own
            the session and write the real status back. Two parallel ID paths
            meant a helpr could upload a document here that Stripe never saw,
            and sit "pending" behind a queue that no longer decides anything. */}

        {/* Work portfolio — photos of previous work shown on the public
            profile when applicants are deciding who to hire. Up to 6 images,
            5MB each, JPG/PNG/WEBP. Uses the public `avatars` bucket path-
            scoped to the user's id. The user explicitly asked for this in
            their Edit-profile screenshot review. */}
        {/* Board 41: TRUST MARKS (phone, photo ID, payout bank), each with its next step. */}
        <TrustMarksCard profile={profile} phone={profile?.phone ?? ""} />

        <RecentWorkSection
          anchorId="work-portfolio-card"
          portfolioUrls={portfolioUrls}
          portfolioUploading={portfolioUploading}
          portfolioInputRef={portfolioInputRef}
          handlePortfolioPick={handlePortfolioPick}
          removePortfolioAt={removePortfolioAt}
        />

        {/* No "Preview my public profile" here. It used to sit above the
            autosave note, but the Profile landing already carries the same
            entry point, and the landing is where Back from this tab lands
            (owner: "should we remove since its on the profile page now" —
            the button is right there in the profile). One preview affordance,
            one place. */}
      </form>

      {/* Sticky save bar — keeps the primary action one-tap-away whether
          the user is at the top of the form or scrolled to the ID upload
          section at the bottom. Frosted glass surface so content behind
          softly blurs through. */}
      <SaveBar
        dirty={dirty}
        blocked={!!phoneError || !!zipError}
        reason={saveBlockedReason}
        saving={saving}
        justSaved={justSaved}
        onDiscard={revert}
        onSave={submit}
      />
      <BrandConfirmDialog
        open={confirmDiscard || leaveTo !== null}
        onOpenChange={(open) => { if (!open) { setConfirmDiscard(false); setLeaveTo(null); } }}
        title={wordInLang("pef.discardTitle", "Discard your changes?")}
        description={wordInLang("pef.discardBody", "Your edits haven't been saved. Discarding keeps your profile as it was.")}
        primaryLabel={wordInLang("pef.saveBar.discard", "Discard")}
        primaryTone="bark"
        primaryHaptic="warning"
        onPrimary={discard}
        secondaryLabel={wordInLang("pef.keepEditing", "Keep editing")}
      />
      <BrandConfirmDialog
        open={confirmPreview}
        onOpenChange={(open) => { if (!open) setConfirmPreview(false); }}
        title={wordInLang("pef.previewTitle", "Save before you preview?")}
        description={wordInLang("pef.previewBody", "Preview shows your saved profile. Your new edits aren't saved yet.")}
        primaryLabel={wordInLang("pef.saveAndPreview", "Save and preview")}
        onPrimary={(e) => {
          setConfirmPreview(false);
          setPreviewAfterSave(true);
          submit(e);
        }}
        secondaryLabel={wordInLang("pef.keepEditing", "Keep editing")}
      />
    </ProfileTabBody>
  );
}
