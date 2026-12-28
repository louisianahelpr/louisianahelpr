/**
 * Starts /profile's page and every chunk it needs (and /admin's and /messages', see accountPageChunksFor), for routePreload.ts.
 *
 * Its own tiny chunk because a dynamic import's preload list lives in the file
 * that holds the import: in the entry, Profile's list (12 files) costs every
 * visitor entry bytes on every page load. Here only a signed-in /profile load
 * fetches it, at the price of one network round before the page's chunks start.
 *
 * Same rules as routePreload.ts: no static imports. The links it adds are this
 * page's own, so they carry the mark index.html's boot watchdog skips (the
 * attribute is PAGE_PRELOAD_ATTR there; copied, as an import would be a cycle
 * with the entry). App.tsx's lazy import of the same module owns any failure.
 */
const before = new Set(document.querySelectorAll('link[rel="modulepreload"]'));
for (const load of accountPageChunksFor(location.pathname, location.search)) load().catch(() => {
  /* App.tsx's (or ProfileTabPanels') lazy import of the same module owns the failure */
});
for (const link of document.querySelectorAll('link[rel="modulepreload"]')) {
  if (!before.has(link)) link.setAttribute("data-lh-page-preload", "");
}

/**
 * What a cold load of `pathname` starts (exported for its test). /profile: the page, and its first tab's panel (B90,
 * 2026-11-01: each panel is its own chunk in ProfileTabPanels, so the URL's tab starts here, beside the page, instead
 * of a round later when Profile has run; lab, Slow 4G x4 CPU: Money and Notifications waited on that extra round).
 *
 * /admin (B90): App.tsx renders `<AdminRoute><Admin /></AdminRoute>`, both lazy, so Admin's chunk was requested only
 * once AdminRoute's chunk and its closure had arrived and run (lab: ~3.0 s). Here both start together. Only a public
 * static file is fetched early; AdminRoute still decides whether it renders, and the server's role checks guard the
 * data. /admin shares this boot chunk instead of its own: a second boot chunk's row cost the entry ~40 B gz, over
 * its 5.0 KB band.
 */
export function accountPageChunksFor(pathname: string, search: string): Array<() => Promise<unknown>> {
  const path = pathname.replace(/\/+$/, "");
  if (path === "/admin") {
    // FTU-1141 (audit 12-25): the console itself only on a device a confirmed admin has used (ADMIN_DEVICE_KEY in
    // src/lib/adminDevice.ts; copied, since this chunk has no static imports). Any other member gets the gate alone.
    let adminHere = false;
    try {
      adminHere = localStorage.getItem("helpr_admin_here") === "1";
    } catch {
      /* storage blocked: the page starts after its gate */
    }
    return adminHere ? [() => import("@/components/AdminRoute"), () => import("@/pages/admin/Admin")] : [() => import("@/components/AdminRoute")];
  }
  // /messages (11-10): its 103-file preload list left the entry for this chunk (routePreload.ts), the same trade as /admin.
  if (path === "/messages") return [() => import("@/pages/messages/Messages")];
  // SPQ-14 (2026-12-28): Home's bottom tabs were asked for only once the app had run (4.6 s on a slow phone) and drew at
  // 8.1 to 8.6 s, behind the page's other files, with no way to Jobs or Declutter meanwhile. The same file, sooner; a
  // screen wide enough for the side rail has no bottom tabs.
  if (path === "/home") return window.matchMedia("(min-width: 900px)").matches ? [] : [() => import("@/components/MobileNav")];
  // The You landing's hand-over from the entry's reads (src/boot/profilePrefetch.ts): it loads only on this route now
  // (src/lib/profileBootTake.ts, lead 11-14), so it starts here beside the page and the landing waits no extra round.
  const landing = new URLSearchParams(search).get("tab") ? [] : [() => import("@/lib/profileBootPrefetch")];
  return [() => import("@/pages/profile/Profile"), ...landing, ...profileTabChunksFor(search)];
}

/** The chunks a /profile URL's first tab draws with (exported for its test). Same specifiers as ProfileTabPanels. */
export function profileTabChunksFor(search: string): Array<() => Promise<unknown>> {
  const tab = new URLSearchParams(search).get("tab");
  // PaymentTab: EarningsTab's lazy bank-connect card, drawn on the first screen until a payout account exists.
  if (tab === "earnings") return [() => import("@/components/profile/EarningsTab"), () => import("@/components/PaymentTab")];
  if (tab === "notifications") {
    return [() => import("@/components/NotificationPreferences"), () => import("@/components/notificationPreferences/SmsAlertsCard")];
  }
  // SPQ-13 (2026-12-28): these drew empty grey boxes for one to three seconds more, their code asked for only once the
  // whole You page had arrived (Settings, a fixed list of words: title 8.1 s, rows 9.6 to 10 s on a slow phone).
  if (tab === "settings") return [() => import("@/components/profile/SettingsTab")];
  if (tab === "security") return [() => import("@/components/profile/SecurityTab")];
  if (tab === "profile") return [() => import("@/components/profile/ProfileEditForm")];
  if (tab === "accessibility") return [() => import("@/components/profile/AccessibilityTab")];
  if (tab === "schedule") return [() => import("@/components/profile/ScheduleTab")];
  return [];
}
