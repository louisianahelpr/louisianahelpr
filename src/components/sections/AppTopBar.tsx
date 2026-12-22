import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Plus, Settings } from "lucide-react";
import { DOCK_COUNTED_SECTIONS, mineToDoCount, type SectionMineMenu } from "./sectionMine";
import { useLocation, useNavigate } from "react-router-dom";
import HelprMark from "@/components/HelprMark";
import { UserAvatar } from "@/components/UserAvatar";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAgeGate } from "@/hooks/useAgeGate";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { Button } from "@/components/ui/button";
import { PageTitleBar } from "@/components/header/PageTitleBar";
import BackButton from "@/components/BackButton";
import { sectionByKey, type SectionAdd, type SectionKey } from "./sectionsConfig";
import { SECTION_ADD_CLS } from "./SectionAddLink";
import { guestHomePath } from "@/lib/guestHomePath";
import { writeLastSection } from "./lastSection";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import { avatarButtonLabel } from "@/lib/avatarImage";
import { COMPACT_TOP_ROW, TITLE_TOP_ROW } from "@/components/sections/browseHeaderSpacing";
import { loadModule } from "@/lib/loadModule";
import { report } from "@/lib/errorLogger";
import { hasPersistedAuthToken } from "@/lib/persistedAuthToken";
import { useGuestPublicFrame } from "@/hooks/useGuestPublicFrame";
import { GuestAuthActions } from "@/pages/home/GuestAuthActions";
import { signupUrlFor } from "@/lib/jobIntent";

// "My Declutter" (etc.) loads on the photo's first tap, never on the first screen.
const MySectionSheet = lazy(() => import("./MySectionSheet"));

/**
 * THE INBOX ICON LOADS ON ITS OWN (Q2705, 2026-11-14, then the bell; the Inbox since owner 11-15). A guest (Declutter
 * Browse is open to them) never sees it (AUD31-74), so its code (the icon, the notification feed's prefetch, the arrival
 * chime) stays out of every guest /declutter's first round, beside the HTML-drawn first photos that are the LCP. A
 * visitor with a stored session starts it the moment this file runs, and a 44px square holds its place until it
 * draws, so the bar never moves. Guard: src/boot/declutterGuestSkipsMemberCode.test.ts.
 */
type InboxIcon = typeof import("@/components/inbox/InboxButton").default;
let inboxLoaded: InboxIcon | null = null;
const loadInbox = () => loadModule(() => import("@/components/inbox/InboxButton")).then((m) => (m ? (inboxLoaded = m.default) : null));
if (hasPersistedAuthToken()) void loadInbox().catch(() => {
  // A failed warm-up is not an error: the icon's own load tries again, and reports, when the bar draws it.
});

function TopBarInbox() {
  // NEVER SUSPENDS (Builder 2, 11-15, kept for the Inbox icon). Drawn through lazy() + Suspense, a page that mounted
  // this bar before the icon's chunk was in hand had its whole first commit held until the chunk came: signed-in /jobs
  // (cwv-lab, Slow 4G + 4x, 375) rendered its cards at 4.37 s with every read answered and committed them at 4.84 s, the
  // moment the bell's chunks finished. The square holds the icon's place until it draws.
  // Guard: src/test/topBarBellNeverSuspends.test.tsx.
  const [Impl, setImpl] = useState<InboxIcon | null>(() => inboxLoaded);
  useEffect(() => {
    if (Impl) return;
    let live = true;
    loadInbox().then(
      (b) => { if (live && b) setImpl(() => b); },
      (err: unknown) => report(err, { severity: "warning", tags: { area: "chunk", op: "topBarInbox" } }),
    );
    return () => { live = false; };
  }, [Impl]);
  return Impl ? <Impl /> : <span aria-hidden className="inline-block h-11 w-11" data-inbox-placeholder="" />;
}

/** The tabs row's icon controls (search, filters, map, gear): 40px ghost squares with a 20px glyph, centred on the 44px tabs. */
const TABS_ROW_ICON_CLASS = "h-10 w-10 shrink-0 self-center btn-press text-muted-foreground hover:text-foreground hover:!bg-[hsl(var(--bark)/0.06)] focus-visible:ring-2 focus-visible:ring-[hsl(var(--ring))] [&>svg]:w-5 [&>svg]:h-5";

/** FTUD-192: a section's "add one" words in the reader's language when they have a key and it is loaded, else the English. */
export function addLabel(add: SectionAdd | undefined, tr: (key: MsgKey) => string): string {
  if (!add) return "";
  if (!add.labelKey) return add.label;
  const w = tr(add.labelKey as MsgKey);
  return w && w !== add.labelKey ? w : add.label;
}

/** The section's soft "+ Post a job" (etc.) for the DESKTOP bar; the /jobs loading frame draws the same one so the bar
 *  does not change when the page settles (src/test/sectionLoadingHeaderIsSettled.test.tsx). */
export function SectionAddButton({ section, add: own }: { section: SectionKey; add?: SectionAdd }) {
  const navigate = useNavigate();
  const gate = useAgeGate();
  // DESKTOP WEBSITE ONLY: the section's own "+ Post a job" (etc.) beside the bell, in the LIGHTER green, a soft
  // olive tint, clearly second to the rail's solid "+ Create" (owner 2026-10-28: "add the post a job and post an
  // item or whatever buttons back on the top nav maybe just make it the lighter green"). A phone keeps the
  // bottom bar's center "+" and no "+" here. Guard: src/test/topBarAddMatchesBell.test.tsx.
  const add = own ?? sectionByKey(section).add;
  const { t: tr } = useLanguage();
  const label = addLabel(add, tr);
  const isPost = add?.path === "/post-job";
  const go = () => add && navigate(add.path);
  if (!add) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-label={label}
      data-testid="section-add"
      onClick={isPost ? gate.gate("post", go) : go}
      {...(isPost ? gate.gatedProps("post") : {})}
      className={SECTION_ADD_CLS}
    >
      <Plus aria-hidden />
      {add.cta ?? label}
    </Button>
  );
}

/**
 * The phone top bar, ONE pattern on every signed-in page (owner UI audit F148, 2026-11-09): the page title on the left
 * (the logo on Dashboard), the INBOX (messages + notifications in one, owner 11-15) and the PROFILE avatar (You) on
 * the right. Creating is the floating pill (SectionCreateFab), so the bar has no "+".
 * Help is inside You, not on the bar. Guard: src/test/centerCreateNav.test.tsx.
 *
 * The desktop website's section bar carries the section's soft "+ Post a job" / "+ Sell an
 * item" / "+ Open a shop" / "+ Add a property" beside the bell (owner 2026-10-28,
 * reversing the same morning's removal). Guard: src/test/topBarAddMatchesBell.test.tsx.
 *
 * ON THE DESKTOP WEBSITE the app's own header already carries the logo and the
 * bell, and the rail carries Profile, so the bar keeps only the section title;
 * on Home (no title) it draws nothing (Q2221: two logos and two bells at 1440).
 * A section's settings gear is never here: it ends the section's tabs row on
 * every width (SectionSettingsButton; owner 2026-10-28, desktop: "move gear down
 * with the other icons"). Guard: src/test/desktopTopBarNoDuplicates.test.tsx.
 */
export function AppTopBar({
  title: sectionTitle,
  explore = false,
  section,
  showProfile = true,
  desktopGap = true,
  search,
  mine,
  showAdd = true,
  add,
  backHome = false,
  subtitle,
}: {
  /** Omit on Dashboard: the logo shows instead. */
  title?: string;
  /**
   * Marks one of the four section screens. Since the nav redesign (owner 2026-11-06) it changes nothing on its own:
   * the phone bar shows the section's own title (the bottom bar switches sections, so the Explore chips row left).
   */
  explore?: boolean;
  /** The section this bar heads: on the desktop website it draws the section's soft "+ Post a job" (etc.). */
  section?: SectionKey;
  /** False on You itself (board 18): the bar keeps only the bell, since you are already on your profile. */
  showProfile?: boolean;
  /** False inside PageScaffold's title card (Jobs, Messages), which pads itself. */
  desktopGap?: boolean;
  /**
   * The section's search (F148, 11-09): on a phone, a full-width row UNDER the bar (it was the bar itself, owner
   * 11-08). `null` (Dashboard) or omitted: no search row. Guard: src/test/centerCreateNav.test.tsx.
   */
  search?: ReactNode;
  /** The section's "My …" menu, opened from the photo (which wears a dot while any row has a to-do). */
  mine?: SectionMineMenu;
  /** False while the section is closed to this member (SectionScreen's showAdd): no "+ Open a shop" on the desktop bar. */
  showAdd?: boolean;
  /** This member's own add action when it differs from the section's (SectionCreateFab's `add`). */
  add?: SectionAdd;
  /**
   * Owner 11-21 ("move the back button to the left of declutter"): the shared back arrow FIRST on the title's own row,
   * always to Home, named "Go to Home". A guest's public Declutter passes it (SectionScreen `homeBack`); it replaced
   * the small "<- Home" link that sat on its own line above the title. Guard: src/test/declutterGuestHomeLinks1120.test.tsx.
   */
  backHome?: boolean;
  /** FTU-0167: a line under the title row saying what the section is (SectionNewcomerSubtitle). Omitted: nothing. */
  subtitle?: ReactNode;
}) {
  const navigate = useNavigate();
  // FTU-0146: the guest bar's Join comes back to the page the guest was reading.
  const routeAt = useLocation();
  const { user, profile } = useCurrentUser();
  // Audit 11-21 (P8): every section screen remembers itself for /explore (members per account, guests per device).
  useEffect(() => { if (section) writeLastSection(user?.id, section); }, [user?.id, section]);
  const isWebDesktop = useIsWebDesktop();
  // Design audit 11-17 #1 (High): under the public header (a guest on /declutter, /helprs, /search on the web) the
  // header already carries Log in / Join free, so this bar draws no second pair.
  const publicFrame = useGuestPublicFrame();
  const [mineOpen, setMineOpen] = useState(false);
  const [mineAsked, setMineAsked] = useState(false);
  const mineToDo = mineToDoCount(mine);
  // #117: the dock tab of this section already shows the count; the photo draws its dot only where nothing else does.
  const mineDot = mineToDo > 0 && !(section && DOCK_COUNTED_SECTIONS.has(section));
  const { t: tr } = useLanguage();
  // Nav redesign (owner 2026-11-06): the phone's section bars name their section; the Explore chips row left with
  // Explore (the bottom bar switches sections now). `explore` and `section` stay for the desktop bar.
  void explore;
  const title = sectionTitle;
  if (isWebDesktop && !title) return null;
  const back = backHome ? { onBack: () => navigate("/"), label: tr("nav.goHome") } : undefined;
  // The visible title, drawn once: alone, or after the back arrow on the same row (owner 11-21).
  const titleEl = title ? <h1 className="min-w-0 truncate text-page-title text-foreground" title={title}>{title}</h1> : null;
  // The signed-out phone bar (the app; on the web a guest wears the public header instead). Owner 11-25: it carries the
  // gift icon and one "Join / Log in" pill, and leads with the logo as the web phone bar does (owner 11-22: "logo ·
  // Jobs · Declutter · gift icon · Join / Log in"); the page's name stays the screen reader's h1 and the Jobs | Declutter
  // switch under the bar shows which one this is. At 375 "Declutter" was already cut to "Declut..." beside Log in and
  // Join free. Guard: src/test/phoneCompactBrowse1125.test.tsx.
  const guestBar = !user && !hasPersistedAuthToken() && !isWebDesktop && !publicFrame;
  // FTU-0137 / FTU-1687 (audit 12-03): a signed-out visitor's H never leads to the "Log in to see your Home" wall, on
  // every row shape (the guest-title row below picks "/" or "/browse" itself). "/" is the landing on the web, and
  // NativeRedirect sends an app guest from "/" to /browse. A member (or a stored session still loading) keeps /home.
  const logoTo = !user && !hasPersistedAuthToken() ? "/" : "/home";
  // Design rule 4 (review 12-03): on a guest's bar the back arrow hides while search is OPEN (words in it or focus, the
  // field's own data-search-open), as Join and the gift, so the field keeps its width at 320. Visual check 2 (12-03):
  // focus-only hiding brought Join and the arrow back on the X's pointerdown (the blur), the X jumped x249 -> x144 and
  // the tap missed; a ?q= arrival had ~37px to type in. Guard: src/test/firstLaunchPolish1203.test.tsx.
  const backEl = back && (
    <div className={`shrink-0${guestBar ? " group-has-[[data-search-open]]/top:hidden" : ""}`} data-top-bar-back="">
      <BackButton onClick={back.onBack} label={back.label} />
    </div>
  );
  const actions = isWebDesktop && showAdd && section && sectionByKey(section).add ? <SectionAddButton section={section} add={add} /> : undefined;
  // The phone bar's right side: the Inbox (owner 11-15), then You. Help is INTO You (You > Help, one tap).
  const personal = (
    <>
      {/* The INBOX (owner 11-15: "Merge messages and notifications into one, like Vinted does"): one icon, one badge,
          in place of the Messages button and the bell. AUD31-74: a guest has no inbox: no icon, as no photo. */}
      {user && !isWebDesktop && <TopBarInbox />}
      {/* M13 (owner 11-16: guests get the same search as members in one consistent header): a guest's right side is
          Log in and Join free where a member's Inbox and photo sit. Only when no session is stored, so a member's cold
          start never flashes them. */}
      {guestBar && (
        <div className="flex items-center" data-testid="top-bar-guest">
          <GuestAuthActions to={signupUrlFor(routeAt.pathname + routeAt.search)} />
        </div>
      )}
      {user && !isWebDesktop && showProfile && (
        <Button
          type="button"
          variant="ghost"
          size="iconCompact"
          // The initials the photo shows when it has no picture are part of the name (axe label-content-name-mismatch, WCAG 2.5.3).
          aria-label={avatarButtonLabel(mine ? (mineToDo > 0 ? `${mine.title}, ${mineToDo} to do` : mine.title) : tr("nav.you"), profile?.full_name)}
          {...(mine ? { "aria-haspopup": "dialog" as const, "aria-expanded": mineOpen } : {})}
          data-testid="top-bar-profile"
          onClick={() => { if (mine) { setMineAsked(true); setMineOpen(true); } else navigate("/profile"); }}
          className="relative"
        >
          <UserAvatar userId={user.id} src={profile?.avatar_url} name={profile?.full_name} pixelSize={72} alt="" className="w-9 h-9" />
          {mineDot && <span data-top-bar-badge="mine" aria-hidden className="absolute top-0.5 right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-background" style={{ background: "hsl(var(--alert))" }} />}
        </Button>
      )}
    </>
  );
  const mineSheet = mine && mineAsked && (
    <Suspense fallback={null}><MySectionSheet menu={mine} open={mineOpen} onOpenChange={setMineOpen} /></Suspense>
  );
  // ONE header row (owner 2026-10-21): on the desktop website the title goes into
  // the global top bar beside the bell and photo.
  // THE COMPACT TOP (owner 11-14, Depop / Vinted iPhone screenshots: "make our top part more like theirs so we can
  // have more space"): on a phone a page with a search draws ONE row, the search (flex-1) with the bell and the photo
  // inline on its right, 8px under the safe area; the page's name stays as a visually hidden h1 (the bottom bar already
  // says which tab you are on). A page with no search (You, a closed section) keeps its visible title row, 56px.
  // Guard: src/test/compactTopRow.test.tsx.
  return (
    <>
    <PageTitleBar
      title={title ?? ""}
      back={back}
      actions={actions}
      desktopGap={desktopGap}
      phone={
        search ? (
          <header className={`${COMPACT_TOP_ROW} group/top`} data-testid="app-top-bar" data-compact-top="">
            {backEl}
            {/* JUST THE ICON (owner 11-21): the search starts as a magnifier, so the row shows the page's name again (the
                logo on Home); an opened field (`data-search-open`) takes the row and the name steps back to the screen
                reader's h1. Guard: src/test/searchIsAnIconEverywhere1121.test.tsx. */}
            {title && guestBar ? (
              <>
                <h1 data-top-bar-title="" className="sr-only">{title}</h1>
                <div className="flex min-w-0 flex-1 items-center group-has-[[data-search-open]]/top:hidden" data-top-bar-guest-logo="">
                  {/* First launch 12-03: a signed-out visitor's H never leads to the "Log in to see your Home" wall.
                      Phone web (backHome) has a landing page, so "/"; the app goes to the guest home (owner 12-12: Declutter unless
                      Jobs was picked, guestHomePath). Guard:
                      src/test/firstLaunchPolish1203.test.tsx. */}
                  {/* Visual check 12-03 (problem 2): with the back arrow, a 320 row has no room for the H; it hides below
                      360px (design rule 4: the logo shrinks first, by hiding, never squashed to ~10px wide). */}
                  <HelprMark size="sm" emblemOnly lockup to={backHome ? "/" : guestHomePath()} className={`[&_img]:shrink-0 [&_img]:object-contain${backHome ? " max-[359px]:hidden" : ""}`} />
                </div>
              </>
            ) : title ? (
              <h1 data-top-bar-title="" className="min-w-0 flex-1 truncate text-page-title text-foreground group-has-[[data-search-open]]/top:!sr-only" title={title}>{title}</h1>
            ) : (
              <div className="flex min-w-0 flex-1 items-center group-has-[[data-search-open]]/top:hidden"><HelprMark size="sm" emblemOnly lockup to={logoTo} /></div>
            )}
            <div data-testid="app-top-bar-search" className="flex min-w-0 shrink-0 justify-end has-[[data-search-open]]:flex-1">{search}</div>
            <div className="flex items-center shrink-0">
              {personal}
            </div>
            {mineSheet}
          </header>
        ) : title && guestBar ? (
          /* Owner 12-21 (quiet list, D-002): a signed-out list's header is the logo with its name and "Join / Log in",
             nothing else. Search and filter are on the tab row under it (GuestSectionSwitch `end`), and a top-level list
             has no back arrow: the logo leads to the landing page. The name stays at 320, where nothing crowds it now.
             Guard: src/test/quietJobRows1221.test.tsx. */
          <header className={TITLE_TOP_ROW} data-testid="app-top-bar" data-guest-quiet-top="">
            <h1 data-top-bar-title="" className="sr-only">{title}</h1>
            <HelprMark size="sm" emblemOnly lockup to={backHome ? "/" : guestHomePath()} className="[&_img]:shrink-0 [&_img]:object-contain [&_.helpr-lockup-sm]:!flex" />
            {personal}
            {mineSheet}
          </header>
        ) : (
          <header className={TITLE_TOP_ROW} data-testid="app-top-bar">
            {titleEl && backEl ? (
              <div className="flex min-w-0 items-center gap-3">
                {backEl}
                {titleEl}
              </div>
            ) : titleEl ?? (
              <HelprMark size="sm" emblemOnly lockup to={logoTo} />
            )}
            <div className="flex items-center shrink-0 gap-1">
              {personal}
            </div>
            {mineSheet}
          </header>
        )
      }
    />
    {subtitle}
    </>
  );
}

/**
 * The section's settings GEAR (owner, 2026-10-21: Jobs settings moved from a card at the foot of Posted / Working into
 * the header): the LAST control at the right end of the section's tabs row, on every tab and every width (phone, owner
 * 2026-10-22: the chips row has no room; desktop, owner 2026-10-28: "move gear down with the other icons"), so it
 * never jumps between tabs. The same 40px ghost square as the row's search, filters and map.
 * Guard: src/test/profileIsAccountMoneyHelp.test.tsx.
 */
export function SectionSettingsButton({ settings }: { settings: { label: string; labelKey?: MsgKey; path: string } }) {
  const navigate = useNavigate();
  const { t: tr } = useLanguage();
  // V-034 (fix queue 1203): at desktop web width the gear also says what it is, like Help and Inbox in the top bar.
  // useIsWebDesktop, not an lg: class, so the native WebView on a wide iPad keeps the bare 40px gear.
  const isWebDesktop = useIsWebDesktop();
  const label = settings.labelKey ? tr(settings.labelKey) : settings.label;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      data-testid="section-settings"
      onClick={() => navigate(settings.path, { replace: false })}
      className={isWebDesktop ? `${TABS_ROW_ICON_CLASS} !w-auto gap-1.5 px-3` : TABS_ROW_ICON_CLASS}
    >
      <Settings aria-hidden />
      {isWebDesktop && <span data-top-bar-word="settings" className="text-ds-14 font-semibold">{label}</span>}
    </Button>
  );
}
