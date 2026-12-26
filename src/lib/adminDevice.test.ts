/**
 * FTU-1141 (audit 12-25): any signed-in member who opened /admin (or a preview, or /admin/sponsors) started downloading the
 * admin console before AdminRoute turned them away. Now only /admin itself starts it early, and only on a device where the
 * role lookup has said "admin".
 *
 * @mutate src/lib/adminDevice.ts |   if (pathname.replace(/\/+$/, "") !== "/admin") return false; |   void pathname;
 * @mutate src/lib/adminDevice.ts |     return localStorage.getItem(ADMIN_DEVICE_KEY) === "1"; |     return true;
 * @mutate src/App.tsx | lazy(() => (startsAdminPage(window.location.pathname) && Admin.preload(), | lazy(() => (Admin.preload(),
 * @mutate src/components/AdminRoute.tsx |     if (!isLoading && adminStatus !== "unknown") rememberAdminDevice(adminStatus === "admin"); |     void rememberAdminDevice;
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "@/test/helpers/blankNonCode";
import { ADMIN_DEVICE_KEY, rememberAdminDevice, startsAdminPage } from "./adminDevice";

const src = (f: string) => blankComments(readFileSync(f, "utf8"));
afterEach(() => localStorage.clear());

describe("the admin console is downloaded early only for an admin (FTU-1141)", () => {
  it("a member's device starts nothing; an admin's starts it on /admin only", () => {
    expect(startsAdminPage("/admin")).toBe(false);
    rememberAdminDevice(true);
    expect(startsAdminPage("/admin")).toBe(true);
    expect(startsAdminPage("/admin/")).toBe(true);
    for (const p of ["/admin/sponsors", "/admin/preview/job", "/home"]) expect(startsAdminPage(p), p).toBe(false);
  });

  it("a confirmed non-admin clears it", () => {
    rememberAdminDevice(true);
    rememberAdminDevice(false);
    expect(startsAdminPage("/admin")).toBe(false);
  });

  it("App.tsx and the /admin boot chunk both ask it, and only AdminRoute's confirmed answer sets it", () => {
    expect(src("src/App.tsx")).toContain("startsAdminPage(window.location.pathname) && Admin.preload()");
    expect(src("src/App.tsx").match(/Admin\.preload\(\)/g)).toHaveLength(1);
    expect(src("src/boot/profileRoute.ts")).toContain(`localStorage.getItem("${ADMIN_DEVICE_KEY}") === "1"`);
    expect(src("src/components/AdminRoute.tsx")).toContain('if (!isLoading && adminStatus !== "unknown") rememberAdminDevice(adminStatus === "admin");');
  });
});
