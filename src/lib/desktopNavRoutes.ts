// Route constants for the desktop sidebar rail.
// Kept in a zero-dep file so useAppShellViewport can import isDesktopRailRoute
// without pulling the full DesktopSidebarNav component (and its transitive
// lucide + framer-motion deps) onto the initial critical path.

// Routes where the signed-in app chrome (and therefore the rail) should show.
// /jobs is the Jobs tab, and /jobs/<id> is a signed-in member's job page
// (board 168, 2026-10-20). A guest on /jobs/<id> gets the public preview: every
// caller gates the rail on a signed-in user, so the guest page is unchanged.
const AUTH_PREFIXES = [
  // Admin. Removing it from NO_NAV_PREFIXES only stopped the nav being
  // suppressed — `isDesktopRailRoute` is an ALLOW-list, so it also has to be
  // named here or the nav still never renders. Both halves are required; this
  // is the pair that actually turns it on.
  "/admin",
  "/home", "/posts", "/jobs", "/post-job", "/profile",
  // Explore: the bottom bar's sections tab (owner-approved mock-up, 2026-10-20).
  "/explore",
  "/messages", "/user",
  // One search across the sections (board 89).
  "/search",
  // Declutter (hidden switch; each page is the 404 while it is off).
  "/declutter",
  // Quotes on jobs (hidden switch 'quotes'; each page is the 404 while off).
  "/quotes",
  // Board 181: the Helpr's tip moment.
  "/tips",
  // Shops (hidden switch; each page is the 404 while it is off).
  "/shops",
  // Rentals (hidden switch 'rentals'; each page is the 404 while it is off).
  "/rentals",
  "/browse",
  // Strictly-authed (ProtectedRoute) app pages with no public sibling that
  // shares their prefix. They belong to the signed-in app chrome, so the
  // desktop left rail must own their navigation too — otherwise the page
  // renders with no rail and the #root inset never applies, floating the
  // content full-bleed instead of to the right of the rail.
  // "/benefits" was removed from this list 2026-08-31 along with the page and
  // its route; an allow-list entry for a path that now renders NotFound would
  // dress the 404 in the signed-in rail.
  // "/pets" left 2026-09-02 and "/gift-card", "/activity", "/earnings",
  // "/schedule", "/availability", "/saved-helprs", "/saved-helpers" left
  // 2026-09-23 (Q194) with their routes; an allow-list entry for a path that
  // renders NotFound would dress the 404 in the signed-in rail.
  // /analytics — Advanced Analytics. Strictly authed, document-scroll, reached
  // from the Earnings tab. Absent from this allow-list it would render with no
  // rail and no top bar, and the `#root` inset keyed off it would never apply —
  // the exact failure the /auto-tip and /wrapped entries below were added for.
  // /auto-tip was the one strictly-authed settings page missing from this
  // list — the 2026-08-24 visual audit caught it rendering with no rail and
  // no top bar at desktop widths (the exact failure mode the comment above
  // describes), while every sibling linked from the same profile rows has it.
  // /wrapped — same failure mode as /auto-tip above: strictly-authed
  // document-scroll page linked from the app, but absent here meant it
  // rendered with no rail and no top bar (caught by the 2026-08-24 B-lane
  // overnight audit at 1440).
  // ── The dual-surface pages ────────────────────────────────────────────
  // /help, /legal and /support are reachable BOTH logged out (marketing
  // Footer destinations) and from inside the app (Profile → Legal & Policies /
  // Help Center).
  //
  // They used to be deliberately EXCLUDED here, because PublicLayout gave
  // everyone the marketing Navbar and the rail would have stacked a second
  // navigation system on top of it. That reasoning died with the layout:
  // PublicLayout now picks its chrome by AUTH (owner, 2026-08-30 — "there
  // should be a public and signed in version of help and legal ... there
  // should not be any redirection back to public pages once they are signed
  // in"), so a signed-in visitor gets the app shell and NO marketing Navbar.
  //
  // Leaving them out at that point produced a page with no navigation AT ALL
  // for signed-in users — no marketing nav (correctly gone), no rail, and the
  // `#root` rail inset never applying. `isDesktopRailRoute` is an ALLOW-list,
  // so they have to be named here for the rail to own their nav. Logged-out
  // visitors are unaffected: the rail is additionally gated on `!!user` in
  // useAppShellViewport, so it still never shows on the public surface.
  "/help", "/legal", "/support",
  "/sms-opt-in", // the text-alerts opt-in page (Twilio A2P review, 2026-10-23), same PublicLayout as /help
  "/fees", "/safety", "/declutter/how-it-works", // VD2 item 5 (owner 12-12) as /fees. F255 (owner 2026-11-11): same PublicHeaderPage as /sms-opt-in
  "/gift-guides", // the Holiday gift guides (owner 2026-11-16), same PublicHeaderPage
  "/holidays", // the Louisiana Holiday Hub (owner-approved 2026-11-20) and its three pages, same PublicHeaderPage
  "/25days", "/sponsor", // FTU-1088 / FTU-1468 (audit 12-03): the giveaway reminder lands here; a member keeps the rail
  "/hire/", // the town + service pages (OPS-4, /hire/<service>/<town>), same PublicHeaderPage as /help
  // /u/<handle>, the shareable profile (owner request 11-05): a signed-in member keeps the rail and the top bar there,
  // as on every other app page; a guest's page is unchanged (the rail and bar need a user).
  "/u/",
  // V-005 (first-time audit 12-03): the "This Helpr isn't available" booking page (/book/<id>) showed a member no rail,
  // logo or menu at 1440, so it felt like leaving the site. A guest's page is unchanged (the rail needs a user).
  "/book/",
  // /terms, /privacy and /rules render the SAME Legal page through the same
  // PublicLayout (real routes since 8570fdbef, 2026-09-11) but were never
  // named here, so signed in they got the app shell with NO rail, top bar or
  // dock (Q179, measured at 1440 and 375). Guard:
  // src/test/dualSurfaceRoutesGetAppChrome.test.ts derives the list from
  // App.tsx, so the next PublicLayout route cannot be missed the same way.
  "/terms", "/privacy", "/rules",
  // The six standalone settings sub-pages that used to be listed here left
  // with their routes on 2026-09-02 — they are Profile tabs now
  // (?tab=work_record, home_history, str_settings, auto_tip, wrapped,
  // analytics), and "/profile" above already covers every one of them.
  // These entries are PREFIX matches against a pathname, so a
  // "/profile?tab=x" entry would never match anything and an entry for a
  // deleted path would only dress the 404 screen in signed-in chrome —
  // the "/benefits" lesson recorded above.
];

// Path prefixes that MUST NOT get the rail even though they'd otherwise
// match an AUTH_PREFIXES entry.
// Empty since 2026-10-20: /jobs/<id> was excluded while a signed-in visitor
// was redirected off it; it is now their job page (JobPage, board 168).
const AUTH_PREFIX_EXCLUSIONS: string[] = [];
// ...except the app screens that live under it: Jobs settings (2026-10-19) is a signed-in page.
const APP_SCREENS_UNDER_EXCLUSIONS: string[] = ["/jobs/settings"];

// `/admin` is NOT here any more. It was, back when the admin console rendered
// its own top bar and its own left rail — a self-contained shell that did not
// want the app's chrome on top of it. Both of those are gone: Admin now lives
// as a section in the shared side panel, and its top bar is phone-only. The
// result was a desktop admin screen with NO top bar at all and therefore no way
// out of it (owner: "if i click on something in admin panel there is no way
// back — top nav should always be there on webpage").
//
// The auth screens stay: those are deliberately focused flows with nothing to
// navigate to, which is a different situation from a console you need to leave.
const NO_NAV_PREFIXES = ["/login", "/signup", "/forgot-password", "/reset-password"];

/**
 * True when the desktop sidebar rail owns navigation for `pathname` — i.e. a
 * route the rail covers and isn't explicitly excluded. The marketing Navbar
 * uses this to step aside on those routes so the two navs never stack.
 */
export function isDesktopRailRoute(pathname: string) {
  if (NO_NAV_PREFIXES.some((p) => pathname.startsWith(p))) return false;
  if (APP_SCREENS_UNDER_EXCLUSIONS.includes(pathname)) return true;
  if (AUTH_PREFIX_EXCLUSIONS.some((p) => pathname.startsWith(p))) return false;
  return AUTH_PREFIXES.some((p) => pathname.startsWith(p));
}

/**
 * V-005 (first-time audit 12-03): a signed-in member on the 404 at 1440 had no rail, top bar or logo, so the only way
 * out was the page's own button. The phone already keeps the dock there (L8, routeHasDock); this is the desktop half.
 * `notFound` is the pathname the catch-all reports (useNotFoundPathname / getNotFoundPathname).
 */
export function railShowsOn(pathname: string, notFound: string | null): boolean {
  return notFound === pathname || isDesktopRailRoute(pathname);
}
