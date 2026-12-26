/**
 * FTU-1141 (audit 12-25): has a CONFIRMED admin opened the console on this device? Only a hint for what to download
 * early: the admin console is about 280 KB, and every signed-in member who opened /admin started downloading it before
 * AdminRoute turned them away. It grants nothing. AdminRoute still reads the role, and the server's own checks guard the
 * data. An admin's first visit on a device waits one extra network round for the page; the next ones start it at once
 * (B90). Import-free: App.tsx carries it on every page's boot. src/boot/profileRoute.ts holds a copy of the key.
 */
export const ADMIN_DEVICE_KEY = "helpr_admin_here";

/** AdminRoute, once the role lookup has said "admin" or "not_admin". */
export function rememberAdminDevice(isAdmin: boolean): void {
  try {
    if (isAdmin) localStorage.setItem(ADMIN_DEVICE_KEY, "1");
    else localStorage.removeItem(ADMIN_DEVICE_KEY);
  } catch {
    // Silent by design: storage blocked. Nothing is remembered, so the next visit's page starts after its gate.
  }
}

/** Start the admin page beside its gate? Only on /admin itself (the previews and /admin/sponsors draw other pages). */
export function startsAdminPage(pathname: string): boolean {
  if (pathname.replace(/\/+$/, "") !== "/admin") return false;
  try {
    return localStorage.getItem(ADMIN_DEVICE_KEY) === "1";
  } catch {
    // Silent by design: storage blocked (a private window). No hint means no early download; the page starts after its gate.
    return false;
  }
}
