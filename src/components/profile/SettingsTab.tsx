import { ListRow } from "@/components/ui/ListRow";
import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Check, ChevronRight, Download, Loader2 } from "lucide-react";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { Switch } from "@/components/ui/switch";
import { useDarkMode, type Theme } from "@/hooks/useDarkMode";
import { KEEP_ONE_OPEN_TOAST, useSectionPrefs } from "@/components/sections/useSectionPrefs";
import { useOpenSectionKeys, useSectionTabs } from "@/components/mobileNav/useSectionTabs";
import { SECTIONS, type SectionKey } from "@/components/sections/sectionsConfig";
import { useProfileLandingDerived } from "@/components/profile/profileLanding/useProfileLandingDerived";
import type { MenuItem, Profile } from "@/components/profile/profileLanding/types";
import { TAB_TITLES } from "@/pages/profile/types";
import { useDataExport } from "@/hooks/useDataExport";
import { supabase } from "@/integrations/supabase/client";
import { unwrapMutation, mutationErrorMessage } from "@/lib/mutationResult";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { identityView, type IdentityView } from "@/lib/identityCheck";
import { SHARE_JOB_PHOTOS_LABEL } from "@/lib/jobPhotosConsent";
import { SoonPill } from "@/components/sections/SoonPill";
import { PreviewPill } from "@/components/sections/PreviewPill";
import { ShowInSearchSwitch } from "@/components/profile/ShowInSearchSwitch";
import { useSavedJobAddress } from "@/pages/post-job/useSavedJobAddress";
import { composeLocationString } from "@/pages/post-job/postJobFormHelpers";
import "@/lib/i18n/enAccount";
import { LanguageToggle } from "@/components/LanguageToggle";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { enSettings } from "@/lib/i18n/enSettings";
import type { MsgKey } from "@/lib/i18n/en";
import { ProfileLinkRow } from "@/components/profile/ProfileLinkRow";
import { ShakeToReportCard } from "@/components/profile/ShakeToReportCard";

/** Both sides of each section, the spec v2 §11 wording. */
export const SECTION_BLURB: Record<SectionKey, string> = {
  jobs: "Hire help or find work",
  // Fix queue 1203 V-323: says what Declutter is (the word is not explained anywhere else on this page).
  declutter: "Buy and sell used stuff with neighbors",
  shops: "Shop local or open a shop",
  homes: "Find a place or list one",
};

const SECTIONS_NOTE = "Off hides a section from your tabs and Home. Nothing is deleted. Turn it back on here.";

const COLOR_MODE_LABEL: Record<Theme, string> = { light: "Light", dark: "Dark", system: "Match device" };

/** Rows that moved here off the You tab when it became board 18's four rows. */
const MORE_KEYS = ["subscription", "referral", "gift-card", "report_bug", "legal", "admin"] as const;

/** Sentence case for a row label that is Title Case at its source ("Gift Card" -> "Gift card"). */
function sentenceCase(label: string): string {
  return label.split(" ").map((w, i) => (i === 0 || w === "Helpr" || w === "Helprs" ? w : w.toLowerCase())).join(" ");
}

/** F410c (audit 11-10 High): the English words this screen draws, mapped to their dictionary key. */
const SETTINGS_KEY_BY_ENGLISH: ReadonlyMap<string, MsgKey> = new Map(
  (Object.entries(enSettings) as [MsgKey, string][]).map(([k, v]) => [v, k]),
);

/**
 * The screen's words in the member's language: each row, heading and line is looked up by the English it already
 * draws (enSettings.ts), so the English sources (TAB_TITLES...) stay the one place they are
 * written. Words that are not listed (an email, a membership plan line) stay as they are.
 */
function useSettingsWord(): (english: string) => string {
  const { t } = useLanguage();
  return (english) => {
    const key = SETTINGS_KEY_BY_ENGLISH.get(english);
    return key ? t(key) : english;
  };
}

function Group({ title: english, note, noteId, children }: { title: string; note?: string; noteId?: string; children: ReactNode }) {
  const word = useSettingsWord();
  const title = word(english);
  return (
    <section className="liquid-glass overflow-hidden" aria-label={title}>
      <h2 className="px-4 pt-3.5 pb-1 text-ds-12 font-semibold uppercase tracking-[0.08em] text-muted-foreground">{title}</h2>
      {note && <p id={noteId} className="px-4 pb-2 text-ds-13 text-muted-foreground">{word(note)}</p>}
      <div className="flex flex-col [&>*+*]:border-t [&>*+*]:border-[hsl(var(--sand))]">{children}</div>
    </section>
  );
}

/** One settings row: label, a muted line under it, and either a chevron (it opens something) or a control. */
/** Design audit area 09 L7: the same facts as two lines, the email on its own truncated line (it wrapped mid-word). */
export function accountLines(email: string | null | undefined, identities: { provider: string }[] | null | undefined): string[] | null {
  // Design audit r2 #37: "Password" in the reader's language (Google and Apple are names).
  // V-328 (audit 12-16): the methods line was a bare "Password", like a label missing its value; it now reads as a
  // sentence ("Log in with password, Google").
  const NAMES: Record<string, string> = { email: wordInLang("settings.passwordMethod", "password"), google: "Google", apple: "Apple" };
  const methods = [...new Set((identities ?? []).map((i) => NAMES[i.provider]).filter(Boolean))];
  const list = methods.join(", ");
  const methodLine = methods.length ? wordInLang("settings.logInWith", `Log in with ${list}`, { list }) : null;
  const lines = [email || null, methodLine].filter((l): l is string => !!l);
  return lines.length ? lines : null;
}

function Row({ label: englishLabel, badge, sub: englishSub, subLines, onClick, right, testId, danger = false, busy = false }: { label: string; badge?: ReactNode; sub?: string; subLines?: string[] | null; onClick?: () => void; right?: ReactNode; testId?: string; danger?: boolean; busy?: boolean }) {
  const word = useSettingsWord();
  const label = word(englishLabel);
  const sub = englishSub === undefined ? undefined : word(englishSub);
  const name = (
    <span className={`block text-ds-15 font-semibold leading-tight ${danger ? "" : "text-foreground"}`} style={danger ? { color: "hsl(var(--alert-ink))" } : undefined}>{label}</span>
  );
  const body = (
    <>
      <span className="flex-1 min-w-0">
        {badge ? <span className="flex items-center gap-2">{name}{badge}</span> : name}
        {subLines
          ? subLines.map((l, i) => <span key={i} data-sub-line="" className="block text-ds-13 text-muted-foreground mt-0.5 truncate" title={l}>{l}</span>)
          : sub && <span className="block text-ds-13 text-muted-foreground mt-0.5">{sub}</span>}
      </span>
      {right ?? (onClick && <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden />)}
    </>
  );
  const cls = "w-full min-h-[56px] flex items-center gap-3 px-4 py-3 text-left";
  return onClick ? (
    <ListRow variant="flush" data-settings-row={testId} onClick={onClick} aria-busy={busy || undefined} className={`glass-press ${cls} transition-colors`}>
      {body}
    </ListRow>
  ) : (
    <div data-settings-row={testId} className={cls}>{body}</div>
  );
}

/**
 * "Let Helpr share my job photos": profiles.share_job_photos (default on; the
 * member's own row). A job's photos are used only when the poster AND every
 * Helpr on it leave this on (job_photos_shareable, 20261021001940). The write is
 * checked (`.select` + unwrapMutation); a refused write puts the switch back.
 */
function ShareJobPhotosRow({ profile }: { profile: Profile | null }) {
  const { refresh } = useCurrentUser();
  const word = useSettingsWord();
  const [on, setOn] = useState<boolean>(profile?.share_job_photos ?? true);
  const [saving, setSaving] = useState(false);
  // The profile can arrive (or refresh) after first paint: follow it unless a write is in flight.
  const stored = profile?.share_job_photos;
  useEffect(() => { if (!saving && typeof stored === "boolean") setOn(stored); }, [stored, saving]);
  if (!profile) return null;
  const change = async (next: boolean) => {
    setOn(next);
    setSaving(true);
    try {
      unwrapMutation(
        await supabase.from("profiles").update({ share_job_photos: next }).eq("user_id", profile.user_id).select("user_id"),
        { action: next ? "let Helpr share your job photos" : "stop Helpr sharing your job photos", context: { userId: profile.user_id } },
      );
      void refresh();
    } catch (err) {
      setOn(!next);
      toast.error(mutationErrorMessage(err, "Couldn't save that setting. Please try again."));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Row
      testId="share-job-photos"
      label={SHARE_JOB_PHOTOS_LABEL}
      // Fix queue 1203 V-321: says where the photos go (the Terms "Photos from jobs" clause: website, social media, ads).
      // The label stays SHARE_JOB_PHOTOS_LABEL: the Terms and Privacy policy name the switch by it.
      sub="We may show them on our website, social media and ads to show off good work. We always hide faces, house numbers and street names."
      right={<Switch checked={on} disabled={saving} onCheckedChange={(v) => void change(v)} aria-label={word(SHARE_JOB_PHOTOS_LABEL)} />}
    />
  );
}

/**
 * YOU › SETTINGS (board 52, spec v2 §9.17): Look (color mode, bigger text and
 * buttons), Your sections (a switch per open section, "Soon" for a closed one),
 * Alerts (notifications, and saved searches since Q2275, board 91), Your
 * account, More, and Log out. Text messages join Alerts when they exist
 * (board 88); nothing here is a placeholder.
 */
export function SettingsTab({
  profile,
  onSelectTab,
  onRequestLogout,
  onRequestDelete,
  onBack,
  pageHidden = false,
}: {
  profile: Profile | null;
  onSelectTab: (key: string) => void;
  onRequestLogout: () => void;
  /** Fix queue 1203 V-320: Delete account is the last row on the page, below Log out (its dialog does the warning). */
  onRequestDelete?: () => void;
  onBack: () => void;
  /** V-007 (fix queue 12-3 Q3-04): your /u page is hidden (useMyPageHidden), so no "Book me on Helpr" row. */
  pageHidden?: boolean;
}) {
  const idOn = useIdentityCheckOnStore();
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const dataExport = useDataExport(user?.id);
  const { theme } = useDarkMode();
  const { prefs, setHidden } = useSectionPrefs();
  const live = useSectionTabs();
  const openKeys = useOpenSectionKeys();
  const { menuGroups } = useProfileLandingDerived({ profile, pageHidden });
  const byKey = new Map<string, MenuItem>(menuGroups.flatMap((g) => g.items).map((i) => [i.key, i]));
  const open = (item: MenuItem) => (item.href ? navigate(item.href) : onSelectTab(item.key));
  const more = MORE_KEYS.map((k) => byKey.get(k)).filter((i): i is MenuItem => !!i);
  const { t } = useLanguage();
  const word = useSettingsWord();

  return (
    <ProfileTabBody>
      <ProfileTabHeader title={word("Settings")} onBack={onBack} />

      <Group title="Look and language">
        <Row testId="color-mode" label="Color and text" sub={COLOR_MODE_LABEL[theme]} onClick={() => onSelectTab("accessibility")} />
        {/* Polish audit 11-27 #134: "Bigger text and buttons" lives only on the Color and text screen this row opens (it
            was a second switch here). Guard: src/test/biggerTextOnePlace1127.test.tsx. */}
        {/* Spanish language option (2026-10-29): the ONE shared switch, remembered on this device. Guard: src/test/settingsLanguageSwitch.test.tsx. */}
        <Row testId="language" label={t("lang.label")} right={<LanguageToggle variant="segmented" />} />
      </Group>

      {/* FTU-0605 (fix queue 1203): says what Off does (it hides the section from the tabs and Home, useSectionPrefs). */}
      <Group title="Your sections" note={SECTIONS_NOTE} noteId="settings-sections-note">
        {/* In the iPhone app a section not open to everyone is not listed (owner 10-31, hideUnopenedInApp). */}
        {SECTIONS.filter((s) => live.find((t) => t.path === s.path)?.listed !== false).map((s) => {
          const tab = live.find((t) => t.path === s.path);
          const on = s.feature === null || !!tab?.on;
          const preview = s.feature !== null && !!tab?.preview;
          return (
            <Row
              key={s.key}
              testId={`section-${s.key}`}
              label={s.label}
              // Beside the name, not the switch: there it squeezed the blurb onto two lines at 375 (looked, 2026-10-21).
              badge={preview ? <PreviewPill data-section-preview={s.key} /> : undefined}
              sub={on ? SECTION_BLURB[s.key] : "Coming soon"}
              right={
                on ? (
                  <Switch
                    checked={!prefs.hidden.includes(s.key)}
                    aria-label={wordInLang("acct.showSection", `Show ${s.label}`, { label: s.label })}
                    aria-describedby="settings-sections-note"
                    onCheckedChange={(next) => {
                      if (!setHidden(s.key, !next, openKeys)) toast(KEEP_ONE_OPEN_TOAST, { id: "customize-last" });
                    }}
                  />
                ) : (
                  <SoonPill variant="short" />
                )
              }
            />
          );
        })}
        {/* FTU-1398 (fix queue 1203): a way to Jobs settings from here, last in Your sections so it sits just above
            Alerts (board 52's group order stays). It was only behind the gear in Jobs. A link only: the rows stay in Jobs. */}
        <Row testId="jobs-settings" label="Jobs settings" sub="Hours, licenses, saved Helprs, pets" onClick={() => navigate("/jobs/settings")} />
      </Group>

      <Group title="Alerts">
        <Row testId="notifications" label={TAB_TITLES.notifications} sub="What we tell you, and how" onClick={() => onSelectTab("notifications")} />
        <Row testId="saved-searches" label={TAB_TITLES.saved_searches} sub="Get a heads-up when something new matches a search you saved" onClick={() => onSelectTab("saved_searches")} />
      </Group>

      <Group title="Your account">
        {/* Only what Edit profile can change (app audit A3-C4: the name is shown there, not editable). Guard: src/test/settingsProfileHintMatchesForm.test.ts. */}
        <Row testId="profile" label={TAB_TITLES.profile} sub="Photo, about you, what you help with" onClick={() => onSelectTab("profile")} />
        {/* Fix queue 1203 V-318: where earnings go (bank account, payout setup and history live on Money). */}
        <Row testId="getting-paid" label="Getting paid" sub="Where your earnings go. Bank account and payout history." onClick={() => onSelectTab("earnings")} />
        {/* LEAD-PROFILE-LINK (owner 2026-10-31): the one shareable link; fetched only when opened. */}
        {profile && <ProfileLinkRow name={profile.full_name?.trim().split(/\s+/)[0] ?? null} changedOnce={!!profile.handle_changed_at} pageHidden={pageHidden} />}
        {/* Board 120: the row shows what is true now (your email and how you
            sign in) instead of a list of what is inside; each part only when known. */}
        <Row testId="security" label={TAB_TITLES.security} subLines={accountLines(user?.email, user?.identities)} sub="Email, password, sign-in" onClick={() => onSelectTab("security")} />
        {/* Stripe Identity: the row says where a check stands, only once there is one to report. READ-ONLY: Settings
            never starts or reopens the ID check (owner 2026-10-30, repeated 11-20: the check is asked only when sending
            a first offer, when hired or before a first delivery; FTU-0766). A test account has no check.
            Guard: src/test/noProactiveIdEntryPoints.test.ts. */}
        {idOn && profile && profile.is_seed !== true && ["verified", "checking", "with_team"].includes(identityView(profile.idv_status)) && (
          <Row testId="id" label="ID check" sub={ID_ROW_SUB[identityView(profile.idv_status)]} right={identityView(profile.idv_status) === "verified" ? <Check className="w-4 h-4 shrink-0 text-primary" aria-hidden /> : undefined} />
        )}
        {/* Fix queue 1203 V-319: "Account standing" (TAB_TITLES), a calm name for a new member; strikes are named only on the page it opens.
            The subtitle is true for every member: Settings does not load warnings or strikes (that query runs only on the
            standing page), so it never claims "no warnings" to a member who has one. */}
        <Row testId="warnings" label={TAB_TITLES.warnings} sub="See any warnings on your account" onClick={() => onSelectTab("warnings")} />
        {/* FTU-0613: an address and cards are account details, so they sit here, not under Privacy. */}
        <SavedAddressRow />
        <PaymentMethodsRow />
      </Group>

      {/* Design audit area 09 M5: one Privacy group (the search-engine switch was hidden in the profile link panel,
          job photos and Download my data sat in Your account, and ?tab=privacy opened Settings with no Privacy here). */}
      <Group title="Privacy">
        {profile && (
          <div className="px-4 py-3" data-settings-row="show-in-search">
            <ShowInSearchSwitch userId={profile.user_id} initial={profile.show_in_search === true} />
          </div>
        )}
        <ShareJobPhotosRow profile={profile} />
        {/* A3-C16: unblock without having to find the person's profile first. */}
        <Row testId="blocked" label={TAB_TITLES.blocked} sub="See or unblock people you've blocked" onClick={() => onSelectTab("blocked")} />
        {/* A3-I4: downloads here, through the same export as the Privacy policy's card (useDataExport), instead of opening the whole policy. */}
        <Row
          testId="download-data"
          label="Download my data"
          sub={dataExport.exporting ? "Preparing your file…" : "A file (JSON) with everything Louisiana Helpr holds about you. Opens on a computer."}
          busy={dataExport.exporting}
          onClick={() => void dataExport.startExport()}
          right={dataExport.exporting
            ? <Loader2 className="w-4 h-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />
            : <Download className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden />}
        />
      </Group>

      {more.length > 0 && (
        <Group title="More">
          {more.map((item) => (
            <Fragment key={item.key}>
              <Row testId={item.key} label={sentenceCase(item.label)} sub={item.desc} onClick={() => open(item)} />
              {/* FTU-0611 / FTU-1424 (fix queue 1203): Shake to report sits right after Report a bug (app only; nothing on the website). */}
              {item.key === "report_bug" && <ShakeToReportCard />}
            </Fragment>
          ))}
          {!more.some((i) => i.key === "report_bug") && <ShakeToReportCard />}
        </Group>
      )}

      <section className="liquid-glass overflow-hidden">
        <Row testId="logout" label="Log out" onClick={onRequestLogout} right={<span />} />
      </section>
      {/* Fix queue 1203 V-320: Delete account is the last thing on the page, set apart below Log out with no card. */}
      {onRequestDelete && (
        <div className="pt-4" data-settings-delete-foot="">
          <Row testId="delete-account" label="Delete account" sub="Permanent" danger onClick={onRequestDelete} />
        </div>
      )}
      <AppVersionLine />
    </ProfileTabBody>
  );
}

/** "Nov 26, 2:15 AM" (Central) from an OTA bundle number (UTC yyyymmddHHMMSS), or null when it is not one. */
export function bundleTimeLabel(stamp: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(stamp);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * OTA live updates (docs/OTA_UPDATES.md): the app's version, build and the time its web bundle was built, so the owner
 * and support can see which update a phone runs. "Updated" changes when an OTA bundle is applied; the store version and
 * build do not. Native app only: the website has no store build (App.getInfo is unimplemented there).
 */
export function AppVersionLine() {
  const [native, setNative] = useState<string | null>(null);
  useEffect(() => {
    // Same check as src/lib/nativeInit.ts, inlined so this chunk does not pull in its status bar / splash plugins.
    if ((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() !== true) return;
    let live = true;
    // Load the plugin alone, then read (dynamicImportThenDoesNoWork): a prevented preload resolves undefined, which
    // throws into the catch and leaves the line hidden.
    const readInfo = async () => {
      try {
        const { App } = await import("@capacitor/app");
        const info = await App.getInfo();
        if (live) setNative(`${info.version} (${info.build})`);
      } catch {
        // No version line: nothing else depends on it.
      }
    };
    void readInfo();
    return () => { live = false; };
  }, []);
  if (!native) return null;
  const updated = typeof __OTA_BUNDLE__ === "string" ? bundleTimeLabel(__OTA_BUNDLE__) : null;
  return (
    <p data-settings-version="" className="px-4 pb-2 text-center text-ds-11 text-muted-foreground">
      {wordInLang("acct.appVersion", `Version ${native}`, { v: native })}{updated ? wordInLang("acct.appUpdated", ` · Updated ${updated}`, { when: updated }) : ""}
    </p>
  );
}

/**
 * Design audit area 09 M14: "Saved address", the street address Post a job offers first (useSavedJobAddress: the
 * newest whole Louisiana address on the member's own jobs; nothing new is stored). View only: it is read from the
 * jobs themselves, so there is no saved copy to clear.
 */
function SavedAddressRow() {
  const { t } = useLanguage();
  const { savedAddress } = useSavedJobAddress();
  const line = savedAddress
    ? composeLocationString(savedAddress)
    : t("acct.savedAddressNone");
  return (
    <div data-settings-row="saved-address" className="w-full min-h-[56px] flex items-center gap-3 px-4 py-3 text-left">
      <span className="flex-1 min-w-0">
        <span className="block text-ds-15 font-semibold leading-tight text-foreground">{t("acct.savedAddress")}</span>
        <span className="block text-ds-13 text-muted-foreground mt-0.5 break-words">{line}</span>
      </span>
    </div>
  );
}

/**
 * Design audit area 09 M14: "Payment methods". There is no in-app card list: a card used at checkout is saved by
 * Stripe on the member's Stripe customer (create-payment, savedCardLimit.ts), and the app has no action that removes
 * one, so the row says where cards live and how to have one removed.
 */
const REMOVE_CARD_HELP = "/profile?tab=support&topic=payments";
function PaymentMethodsRow() {
  const { t } = useLanguage();
  return (
    <div data-settings-row="payment-methods" className="w-full min-h-[56px] flex items-center gap-3 px-4 py-3 text-left">
      <span className="flex-1 min-w-0">
        <span className="block text-ds-15 font-semibold leading-tight text-foreground">{t("acct.paymentMethods")}</span>
        {/* FTU-1417 (Q3-39): "message us from Help" is a link that opens Help on the payments topic. */}
        <span className="block text-ds-13 text-muted-foreground mt-0.5">{t("acct.paymentMethodsKept")}{" "}<Link to={REMOVE_CARD_HELP} className="link-standard" data-remove-card-help="">{t("acct.paymentMethodsRemoveLink")}</Link></span>
      </span>
    </div>
  );
}

/** The ID row's status line, from the same states as the ID sheet. FTU-0620/0763: one name ("ID check") and a time frame. */
const ID_ROW_SUB: Record<IdentityView, string> = {
  start: "Not verified yet",
  continue: "Not finished",
  checking: "Stripe is checking, usually a few minutes",
  with_team: "With our team, usually within 24 hours",
  failed: "Couldn't verify",
  verified: "Verified",
};
