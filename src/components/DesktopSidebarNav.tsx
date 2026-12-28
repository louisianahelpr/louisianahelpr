import { ListRow, ListRowLink } from "@/components/ui/ListRow";
import { formatUnreadBadge } from "@/lib/format";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useSectionPrefs } from "@/components/sections/useSectionPrefs";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { Link, useLocation } from "react-router-dom";
import {
  ShieldAlert,
  ChevronDown,
  Plus,
  Inbox,
  Gift,
  type LucideIcon,
} from "lucide-react";
import HelprMark from "@/components/HelprMark";
import { useDockSheetsLoader } from "@/components/mobileNav/useDockSheets";
import { leftItems, rightItems, exploreItem, youItem, sectionItems } from "@/components/mobileNav/mobileNavHelpers";
import { useShopTalksInBadge } from "@/components/mobileNav/useShopTalksInBadge";
import { useOrderTalksInBadge } from "@/components/mobileNav/useOrderTalksInBadge";
import { useHomeTalksInBadge } from "@/components/mobileNav/useHomeTalksInBadge";
import { useSectionTabs, sayComingSoon } from "@/components/mobileNav/useSectionTabs";
import type { DockItem } from "@/components/mobileNav/dockItems";
import { announceTabReselect } from "@/components/mobileNav/tabReselect";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { adminNavGroups } from "@/components/admin/adminNavGroups";
import { useAdminBadges } from "@/components/admin/adminBadgeStore";
import { ADMIN_QUEUE_IDS, adminBadgeFor, adminPendingTotal, useAdminPendingCounts } from "@/components/admin/adminRailBadges";
import { safeStorage } from "@/lib/safeStorage";
import { useSidePanel } from "@/components/sidePanelOpen";
import { useNavUnreadCount } from "@/components/mobileNav/useNavUnreadCount";
import { useNeedsYouCounts } from "@/lib/needsYouStore";
import { prefetchRoute } from "@/lib/routePrefetch";
import { railShowsOn } from "@/lib/desktopNavRoutes";
import { useNotFoundPathname } from "@/lib/notFoundPath";
import { SoonPill } from "@/components/sections/SoonPill";
import { PreviewPill } from "@/components/sections/PreviewPill";
import { useLanguage } from "@/lib/i18n/language";
import { navKey } from "@/lib/i18n/navLabels";
import { useInboxCounts } from "@/components/inbox/useInboxCounts";
import { inboxPath, lastInboxTab } from "@/components/inbox/inboxTab";

/**
 * DesktopSidebarNav — the persistent LEFT sidebar (owner 2026-10-19: left and
 * always open; board 11, HELPR-DESIGN-SPEC v2 §4.4) shown ONLY on the
 * wide desktop *website* (web-desktop). It is the desktop counterpart to the
 * floating bottom {@link MobileNav} dock; the two are mutually exclusive:
 *
 *   - Native iOS/Android app  → MobileNav (this component renders null).
 *   - Phone / tablet browser  → MobileNav.
 *   - Wide browser (≥900px)  → DesktopSidebarNav (MobileNav is CSS-hidden via
 *                               `html.web-desktop .mobile-nav-frame { display:none }`).
 *
 * The gate here is identical to the one in useAppShellViewport that sets the
 * `web-desktop` class, so the rail can never appear in the native app:
 *   !isNativePlatform && matchMedia('(min-width: 900px)')
 *
 * Top to bottom (board 11): the logo, an olive "Create" pill that opens the
 * same create sheet as the phone's center +, Home, Explore with the member's
 * sections nested under it (Customize order; a closed section reads "Soon"),
 * Messages, You. No hamburger: it never closes. It reuses the same badge sources MobileNav uses so the
 * unread/activity counts stay consistent across the two navs.
 */

/** This device's remembered open/closed choice for the Admin group ("0" = the admin collapsed it). */
const ADMIN_NAV_OPEN_KEY = "helpr_admin_nav_open";

type NavRow = { path: string; to?: string; icon: LucideIcon; label: string; badgeKey?: DockItem["badgeKey"]; comingSoon?: boolean; preview?: boolean; nested?: boolean };

/**
 * Admin — the SAME five destinations for everyone, plus one expandable group
 * for the accounts that have it (owner: "the side panel should be identical to
 * a non-admin user, just add the admin sections under the Admin in the
 * sidebar").
 *
 * Nested rather than flat because admin is not a sixth peer of Home/Posts/Jobs
 * — it is a console with twenty-odd sections of its own. OPEN by default for an
 * admin (owner, 2026-10-27: "Maybe for the admin stuff leave it open on the
 * left panel", after a waiting report and six tickets went unnoticed), and the
 * admin's own collapse choice is remembered on this device (ADMIN_NAV_OPEN_KEY).
 * Each queue row carries its open count in red, and the Admin row carries the
 * total, the way Explore carries its sections' total, so it shows collapsed too.
 *
 * Sections come from `adminNavGroups`, the one list /admin itself renders, so
 * the two can't drift. Each links to `/admin?view=<id>`, a deep link the page
 * already handles.
 */

/* One query, one place: the rail reads src/hooks/useIsWebDesktop.ts like every other consumer (an older copy here used
   1024px while the rest had moved to 900; owner: "you need to fix this its currently 3 different things"). Its old
   re-export is gone (B51): importing the hook through this file put the whole rail on /jobs' boot. */

const DesktopSidebarNav = () => {
  // Render nothing unless we're on the wide desktop website. This is the same
  // gate as the `web-desktop` <html> class, so the rail and the CSS that
  // insets the shell turn on/off together. It sits in front of every hook the
  // rail calls: below 900px the rail can never show, and its reads (the
  // feature_enabled_for RPC of each hidden-switch destination above all) went
  // out on every phone page load for nothing (a11y-webkit-prod 38911703338,
  // nightly-red #2375: x386 at 375 with one switch; 39167774119 read
  // feature_enabled_for x1503 over 448 tests with three). Guard:
  // src/test/desktopRailReadsOnlyOnDesktop.test.tsx.
  const isWebDesktop = useIsWebDesktop();
  if (!isWebDesktop) return null;
  return <DesktopSidebarRail />;
};

const DesktopSidebarRail = () => {
  // Spanish option (2026-10-29): the rail's words come from the dictionary.
  const { t: tr } = useLanguage();
  const { open: sidePanelOpen } = useSidePanel();
  const location = useLocation();
  const notFoundPath = useNotFoundPathname(); // V-005: a member's 404 keeps the rail
  const { user, isAdmin } = useCurrentUser();
  // Declutter (docs/specs/declutter-auctions.md row 1: its own tab) joins the
  // destinations after Messages only while the hidden switch is on for this
  // member; for everyone else the panel is unchanged.
  // Shops (docs/specs/local-shops-prep.md L1-L2) follows it, and Homes (the
  // 'rentals' switch; owner 2026-10-18: the nav says Homes) follows Shops:
  // the dock's section tabs, read from the same hook so the two cannot drift.
  const sectionTabs = useSectionTabs();
  // Customize (owner, 2026-10-19): a section the member hid leaves the rail too.
  const { visible: shownSections } = useSectionPrefs();
  // The rail is web-only today (isNativePlatform never shows it), but if it ever renders in the iPhone app a
  // section not open to everyone is left out there (owner 10-31, src/lib/hideUnopenedInApp.ts).
  const visibleSections = shownSections.filter((sec) => sectionTabs.find((x) => x.path === sec.path)?.listed !== false);
  // ONE PLACE FOR EACH THING (Q2220, dashboards build run 4): the rail is the
  // dock's own list (Home, the member's shown sections in their order, with
  // Posts living inside Jobs, then Messages) plus Profile. No separate Posts row
  // and no "Post a Job" button: Jobs' "+" is in its top bar. A section switched
  // off for this viewer is listed greyed and says "coming soon".
  const [createOpen, setCreateOpen] = useState(false);
  // The create sheet loads after the page settles or on the tap that opens it, as the phone dock's does (B85).
  const dockSheets = useDockSheetsLoader(!user, createOpen);
  // BADGE = TO-DO (owner, 2026-10-20): the counts NeedsYouBridge publishes from Home's list.
  const todo = useNeedsYouCounts(user?.id);
  // The SAME shared store MobileNav reads (Q103): one unread query and one
  // realtime channel per user, however many navs are mounted.
  useNavUnreadCount(user);
  useShopTalksInBadge(user); // S2-016: unread shop chats join the badge
  useOrderTalksInBadge(user); // DEC-464: unread Declutter order chats join the badge
  useHomeTalksInBadge(user); // HOM-22: unread Homes chats join it, for a member with Homes on
  // THE INBOX ROW (owner 11-15, "Polish, then launch"): the rail's "Messages" row is "Inbox". It opens the tab the member
  // last viewed (Messages by default), as the top-bar icon does, and wears the icon's combined badge (unread threads +
  // unread notifications, read from the same two shared stores). Guard: src/test/inboxOneIconTwoTabs.test.tsx.
  const inbox = useInboxCounts(user?.id);
  const messages = rightItems.find((i) => i.path === "/messages")!;
  const sectionRows: NavRow[] = visibleSections.map((sec) => {
    const t = sectionTabs.find((x) => x.path === sec.path);
    // Jobs, Shops and Declutter (A3-81) carry their share of the To-do count (Explore's badge is the total); Homes has no to-dos yet.
    const badgeKey = sec.key === "jobs" ? ("todoJobs" as const) : sec.key === "shops" ? ("todoShops" as const) : sec.key === "declutter" ? ("todoDeclutter" as const) : undefined;
    return { path: sec.path, icon: sec.icon, label: sec.label, nested: true, comingSoon: t ? !t.on : false, preview: t ? t.preview : false, badgeKey };
  });
  // Owner 11-19 ("make sure the guides can be easily viewed and accessed when signed in or out") gave the guides a row;
  // it goes right after the last of Jobs and Declutter shown (first under Explore when neither is).
  const giftAt = visibleSections.reduce((at, sec, i) => (sec.key === "jobs" || sec.key === "declutter" ? i + 1 : at), 0);
  const navItems: NavRow[] = [
    leftItems[0],
    exploreItem,
    ...sectionRows.slice(0, giftAt),
    // Owner 2026-11-21 night ("Side menu: move Gift Guides under Explore, right after Jobs and Declutter"): the Holiday
    // Gift Guides row sits under Explore, indented like a section, right after Jobs and Declutter (any later section
    // follows it). Guard: src/test/giftGuidesSignedIn1119.test.tsx.
    // V-037: the row SHOWS "Gift guides" (nav.giftGuides), so it fits on one line in the 248px rail ("Holiday gift
    // guides" wrapped). The config label stays the feature's English id.
    { path: "/gift-guides", icon: Gift, label: "Holiday gift guides", nested: true },
    ...sectionRows.slice(giftAt),
    { path: messages.path, to: inboxPath(lastInboxTab()), icon: Inbox, label: "Inbox", badgeKey: "messages" },
    youItem,
  ];

  if (!railShowsOn(location.pathname, notFoundPath)) return null;
  // The rail is authed app chrome — its destinations are ProtectedRoutes. On a
  // guest-reachable rail route (e.g. /browse, which redirects authed users to
  // /home, so its visitor is ALWAYS logged out) rendering the rail would
  // stack a second nav over the marketing Navbar and offer links that bounce to
  // /login. Gate on `!!user`, matching Navbar's `railOwnsNav` and the
  // `desktop-rail` inset gate in useAppShellViewport so all three move together.
  if (!user) return null;
  // THE HAMBURGER'S JOB. The bar's Menu button toggles this flag; without it
  // the panel rendered unconditionally and the button did nothing visible — it
  // only released the rail's reserved width, which is not what "open and close
  // the side panel" means (owner).
  //
  // It is NOT `return null` any more. Unmounting is instantaneous, so the panel
  // vanished and reappeared with no motion at all — "should move in and out
  // smoother" (owner). It stays mounted and slides on `transform` instead, and
  // `visibility` is what actually removes it from the tab order and the
  // accessibility tree once it is off screen (a plain translate leaves a
  // focusable, announced panel sitting just outside the viewport).
  //
  // transform + visibility are both GPU-cheap and both transition, so the slide
  // stays at 60fps and nothing reflows while it moves — which is the other half
  // of "smoother". `aria-hidden` and `inert` keep it out of reach mid-flight.

  const badgeFor = (key?: DockItem["badgeKey"]) => {
    if (key === "messages") return inbox.total;
    if (key === "todo") return todo.total;
    if (key === "todoJobs") return todo.jobs;
    if (key === "todoShops") return todo.shops;
    if (key === "todoDeclutter") return todo.declutter;
    return 0;
  };

  // Jobs is active on /jobs and on /posts (which forwards to Jobs > Posted).
  const inSection = (path: string) => location.pathname === path || location.pathname.startsWith(`${path}/`) || (path === "/jobs" && location.pathname.startsWith("/posts"));
  // V-037: exactly one row is current. Explore is current on /explore itself, not also inside a section (two rows looked
  // selected). Find a Helpr (/helprs) is part of hiring, so Jobs is current there. A section page with no row of its own
  // (Shops or Homes not listed for this member) falls back to Explore, where the sections live, so the rail never shows
  // nothing selected.
  const rowFor = (path: string) => inSection(path) || (path === "/jobs" && inSection("/helprs"));
  const currentPath =
    navItems.find((i) => !i.comingSoon && i.path !== exploreItem.path && rowFor(i.path))?.path ??
    (location.pathname === exploreItem.path || [...sectionItems.map((s) => s.path), "/helprs"].some(inSection) ? exploreItem.path : undefined);
  const isActive = (path: string) => path === currentPath;

  return (
    <nav
      aria-label={tr("nav.primary")}
      aria-hidden={!sidePanelOpen}
      // @ts-expect-error — `inert` is valid HTML; React's types lag it.
      inert={!sidePanelOpen ? "" : undefined}
      data-desktop-sidebar="left"
      className={`fixed left-0 top-0 bottom-0 z-40 hidden lg:flex lg:flex-col ${sidePanelOpen ? "visible" : "invisible"}`}
      style={{
        width: "var(--desktop-sidebar-w, 248px)",
        paddingTop: "var(--safe-area-top, 0px)",
        background: "hsl(var(--card))",
        borderRight: "1px solid hsl(var(--border))",
      }}
    >
      {/* The logo sits 20px down (a 44px box, middle at 42px) and the top bar's row is centred on that same 42px
          (src/lib/desktopBar.ts), so the page title reads level with the H (owner 2026-10-28: "move the job title
          down so it's even with the H logo"; the title moves, not the logo). Create's middle (104px) is the section
          tabs row's. Guard: src/test/desktopHeadLevelWithRail.test.ts. */}
      {/* Design audit r2 #39: helpr-emblem-disc puts the H on a cream disc in dark mode (index.css). */}
      <div className="helpr-emblem-disc px-5 pt-5 pb-4 shrink-0">
        <HelprMark to="/home" size="md" emblemOnly lockup />
      </div>
      <div className="px-3 pb-3 shrink-0">
        <Button
          type="button"
          variant="primary"
          size="md"
          data-testid="sidebar-create"
          aria-haspopup="dialog"
          aria-expanded={createOpen}
          onClick={() => setCreateOpen(true)}
          className="w-full"
        >
          <Plus className="h-5 w-5" aria-hidden />
          {tr("nav.create")}
        </Button>
      </div>

      <ul className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-1 px-3 py-2">
        {navItems.map((item) => {
          const { path, icon: Icon, label } = item;
          const shownKey = navKey(path, label);
          const shown = shownKey ? tr(shownKey) : label;
          const badgeKey = "badgeKey" in item ? item.badgeKey : undefined;
          const soon = "comingSoon" in item && !!item.comingSoon;
          const preview = !soon && "preview" in item && !!item.preview;
          const active = !soon && isActive(path);
          // Owner 2026-12-12 (pop-up, V-004): Declutter keeps its name and the rail says what it is in one small line
          // under it. Guard: src/test/declutterOwnerDecisions1212.test.tsx.
          const sub = path === "/declutter" && !soon ? tr("nav.declutterSub") : null;
          // Design audit 11-17 #22: Explore's badge is the total of the section rows listed under it, so while they are
          // listed it showed every to-do twice (Explore 9+, Jobs 9+, Declutter 4). Only the rows carry it then.
          const count = soon || (path === exploreItem.path && visibleSections.length > 0) ? 0 : badgeFor(badgeKey);
          if (path === exploreItem.path) {
            // V-037: Explore is the small grey heading over the sections, not a row of its own (green with a compass, it
            // looked selected beside the real page). It stays a link so /explore is still one click away, and it turns
            // olive only when it is the current page.
            return (
              <li key={path}>
                <Link
                  to={path}
                  aria-current={active ? "page" : undefined}
                  data-sidebar-item={path}
                  data-sidebar-heading
                  onClick={() => { if (location.pathname === path) announceTabReselect(path); }}
                  onMouseEnter={() => prefetchRoute(path)}
                  className="mt-2 flex min-h-8 w-full items-center gap-2 px-3 pt-2 pb-1 text-left font-sans text-ds-12 font-semibold uppercase tracking-[0.08em] transition-colors link-standard focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                  style={{ color: active ? "hsl(var(--bark))" : "hsl(var(--muted-foreground))" }}
                >
                  {shown}
                  {count > 0 && (
                    <span
                      data-sidebar-badge
                      className="ml-auto flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 text-ds-12 font-bold normal-case tracking-normal"
                      style={{ background: "hsl(var(--alert))", color: "#fff" }}
                    >
                      {formatUnreadBadge(count)}
                    </span>
                  )}
                </Link>
              </li>
            );
          }
          return (
            <li key={path}>
              {(() => {
              // F084 (owner UI audit 11-09): a row that goes somewhere is a real link (new tab, middle-click, the
              // address on hover); a "Coming soon" row only explains, so it stays a button.
              const rowProps = {
                "aria-current": active ? ("page" as const) : undefined,
                // FTU-0182: a to-do count says so to a screen reader ("Jobs 3 to do"), never "3 new jobs". The name
                // starts with the row's visible words, the label then the count (WCAG 2.5.3).
                "aria-label": count > 0 && badgeKey?.startsWith("todo") ? `${shown}${sub ? ` ${sub}` : ""} ${formatUnreadBadge(count)} ${tr("nav.toDo")}` : undefined,
                "data-sidebar-item": path,
                className: `min-h-11 group relative flex w-full items-center gap-3 rounded-full ${item.nested ? "pl-9 pr-3 py-2" : "px-3 py-2.5"} text-left transition-colors${soon ? " cursor-not-allowed" : ""}`,
                style: {
                  // Only the current page gets the pill.
                  background: active ? "hsl(var(--bark) / 0.10)" : "transparent",
                  color: active ? "hsl(var(--bark))" : soon ? "hsl(var(--muted-foreground))" : "hsl(var(--ink-deep))",
                },
              };
              const inner = (<>
                <span className="relative inline-flex">
                  <Icon
                    className="h-5 w-5"
                    fill={active ? "hsl(var(--bark) / 0.16)" : "none"}
                  />
                </span>
                <span
                  // SELL-16: min-w-0, so a long second line wraps inside the pill instead of sticking out past it.
                  className="min-w-0 font-sans text-ds-15"
                  style={{ fontWeight: active ? 700 : 500 }}
                >
                  {shown}
                  {/* Audit #42: a closed section says "Coming soon" under its name, as the phone chips do. */}
                  {/* The space keeps "Declutter" and "Coming soon" two words for axe's label-content-name-mismatch (Q1816). */}
                  {soon && " "}
                  {soon && <SoonPill variant="rail" aria-hidden="true" />}
                  {/* A2-L17: a tester's open section says "Coming soon" too (olive), as the phone's chips do. */}
                  {preview && <PreviewPill variant="rail" />}
                  {sub && " "}
                  {sub && (
                    <span data-nav-sub="" className="block text-ds-12 leading-tight" style={{ fontWeight: 400, color: "hsl(var(--muted-foreground))" }}>
                      {sub}
                    </span>
                  )}
                </span>
                {/* The space keeps the label and the count two words ("Jobs 5"), so the visible text sits inside the
                    "Jobs 5 to do" name for axe's label-content-name-mismatch (WCAG 2.5.3, as Q1816 above). A flex row
                    draws no whitespace-only text, so nothing moves. */}
                {count > 0 && " "}
                {count > 0 && (
                  <span
                    data-sidebar-badge
                    // V-033 (visual audit 12-03): a bare red number said nothing on hover; it says what it counts
                    // ("12 to do", "Inbox, 16 unread"). The row's own name already does for a screen reader.
                    title={badgeKey?.startsWith("todo") ? `${formatUnreadBadge(count)} ${tr("nav.toDo")}` : tr("inbox.unread", { name: shown, n: formatUnreadBadge(count) })}
                    // Owner polish 11-20: the count sits at the right end of the row, off the icon (design audit 11-17
                    // #22 had put it on the icon's corner). Guard: src/test/desktopLeftSidebar.test.tsx.
                    className="ml-auto flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 text-ds-12 font-bold"
                    style={{
                      // Count badges are --alert, never rust (spec v2 §1.1).
                      background: "hsl(var(--alert))",
                      color: "#fff",
                    }}
                  >
                    {/* Design audit area 02 #16 (11-18): the header said 99+ while this said 9+; one cap, the shared one. */}
                    {formatUnreadBadge(count)}
                  </span>
                )}
              </>);
              return soon ? (
                <ListRow variant="flush" {...rowProps} onClick={() => sayComingSoon(label)} aria-disabled aria-label={tr("nav.comingSoon", { label: shown })}>
                  {inner}
                </ListRow>
              ) : (
                <ListRowLink variant="flush" {...rowProps} to={item.to ?? path}
                  onClick={() => { if (location.pathname === path) announceTabReselect(path); }}
                  onMouseEnter={() => prefetchRoute(path)}>
                  {inner}
                </ListRowLink>
              );
              })()}
            </li>
          );
        })}

        {/* ADMIN — one row for admins, its sections nested under it. Its own
            component, so only an admin's nav mounts the queue-count reads. */}
        {isAdmin && <AdminNavGroup />}
      </ul>

      {/* Mounted only once asked for: the sheet reads whether the member has a shop, and a page load should not. */}
      {createOpen && dockSheets && <dockSheets.CreateSheet open={createOpen} onOpenChange={setCreateOpen} />}
    </nav>
  );
};

/** The Admin row and its sections (admins only). */
const AdminNavGroup = () => {
  const location = useLocation();
  // Admin's own sections: open unless this admin collapsed them on this device.
  const adminActive = location.pathname === "/admin";
  const currentAdminView = new URLSearchParams(location.search).get("view") || "home";
  const [adminOpen, setAdminOpenState] = useState(() => safeStorage.getItem(ADMIN_NAV_OPEN_KEY) !== "0");
  const toggleAdminOpen = () => {
    const next = !adminOpen;
    safeStorage.setItem(ADMIN_NAV_OPEN_KEY, next ? "1" : "0");
    setAdminOpenState(next);
  };
  // Every queue's open count, read here on EVERY page (an admin sees a waiting
  // ticket from Home), from the same hook as the Dashboard's Priority Alerts.
  // AM-011: /admin also publishes its "new since you looked" numbers (Jobs,
  // Referrals, Subscriptions), which adminBadgeFor uses for the other rows.
  const adminBadges = useAdminBadges();
  const pending = useAdminPendingCounts(true);
  const adminTotal = adminPendingTotal(pending.data);
  const adminRowBadge = (id: string) => adminBadgeFor(id, adminBadges, pending.data);

  return (
    <li className="mt-1">
      <ListRow variant="flush"
        onClick={toggleAdminOpen}
        aria-expanded={adminOpen}
        aria-controls="side-panel-admin-sections"
        // FTU-0185: same row shape and tint as the member rows above it.
        className="min-h-11 group relative flex w-full items-center gap-3 rounded-full px-3 py-2.5 text-left transition-colors"
        style={{
          background: adminActive ? "hsl(var(--bark) / 0.10)" : "transparent",
          color: adminActive ? "hsl(var(--bark))" : "hsl(var(--ink-deep))",
        }}
      >
        <span className="relative inline-flex">
          <ShieldAlert className="h-5 w-5" />
        </span>
        <span className="flex-1 font-sans text-ds-15" style={{ fontWeight: adminActive ? 700 : 500 }}>Admin</span>
        {/* FTU-0185 / FTU-1664: the total sits at the row end with the shared 99+ cap, like the member rows. */}
        {adminTotal > 0 && (
          <span
            data-admin-total-badge={adminTotal}
            aria-hidden="true"
            className="ml-auto flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 text-ds-12 font-bold"
            style={{ background: "hsl(var(--alert))", color: "#fff" }}
          >
            {formatUnreadBadge(adminTotal)}
          </span>
        )}
        {adminTotal > 0 && <span className="sr-only">{`${adminTotal} waiting`}</span>}
        <ChevronDown
          className={`h-4 w-4 shrink-0 transition-transform duration-200 ${adminOpen ? "rotate-180" : ""}`}
          aria-hidden
        />
      </ListRow>

      {adminOpen && (
        <ul id="side-panel-admin-sections" className="mt-1 space-y-2 pb-1">
          {adminNavGroups.map((group) => (
            <li key={group.title}>
              <p
                className="px-3 pt-1 pb-0.5 text-ds-10 font-semibold uppercase tracking-[0.08em]"
                style={{
                  // 0.70, not 0.65. These four section headers repeat on
                  // every admin screen, so a single 0.03 miss became 96
                  // of the failures the five-leg sweep found — the
                  // largest cluster in the app by node count and one of
                  // the smallest by cause. 0.65 measured 4.47:1 against
                  // 4.5 required at 10px; 0.70 measures 5.18:1.
                  color: "hsl(var(--olivewood) / 0.7)",
                }}
              >
                {group.title}
              </p>
              <ul>
                {group.items.map(({ id, label, icon: ItemIcon }) => {
                  const on = adminActive && currentAdminView === id;
                  return (
                    <li key={id}>
                      <ListRowLink variant="flush"
                        to={`/admin?view=${id}`}
                        aria-current={on ? "page" : undefined}
                        // Indented to the parent's icon column, so the
                        // nesting reads structurally rather than needing
                        // a rule or a box.
                        className="min-h-11 flex w-full items-center gap-2.5 rounded-ds-md py-1.5 pl-11 pr-3 text-left text-ds-13 ctl-tint"
                        style={{
                          background: on ? "hsl(var(--bark) / 0.08)" : "transparent",
                          color: on ? "hsl(var(--bark))" : "hsl(var(--ink-deep) / 0.78)",
                          fontWeight: on ? 700 : 500,
                        }}
                      >
                        <ItemIcon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{label}</span>
                        {(() => {
                          const n = adminRowBadge(id);
                          if (!n) return null;
                          // FTU-1664: work waiting on a person is red; a "new since you looked" count keeps the
                          // quieter primary, as the phone rail does (Admin.tsx getBadgeColor).
                          const queue = (ADMIN_QUEUE_IDS as readonly string[]).includes(id);
                          return (
                            <>
                              <span
                                data-admin-badge={id}
                                data-admin-badge-tone={queue ? "alert" : "primary"}
                                className={`ml-auto flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full px-1 text-ds-10 font-bold${queue ? "" : " bg-primary text-primary-foreground"}`}
                                style={queue ? { background: "hsl(var(--alert))", color: "#fff" } : undefined}
                                aria-hidden="true"
                              >
                                {formatUnreadBadge(n)}
                              </span>
                              <span className="sr-only">{`${n} ${queue ? "waiting" : "new"}`}</span>
                            </>
                          );
                        })()}
                      </ListRowLink>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
};

export default DesktopSidebarNav;
