/**
 * Land #5223 (12-09, Q178): two first screens stop downloading code that only someone else draws.
 *
 * 1. A member's Declutter tabs. DeclutterPage reaches DeclutterGuestHome statically for everyone (DeclutterHomeEntry
 *    picks guest or member at render), and DeclutterGuestHome draws GuestSectionSwitch. In vite.config.ts's
 *    browse-guest-screen group that switch put the group's chunk on every member's Selling and Buying first screen, and
 *    with it (GuestBrowseSkeleton's JobCardSkeleton) the whole guest-browse chunk, browse-first-screen, and the parish
 *    tables: /declutter?tab=selling measured 514 KB gz against 487 + 5%. The switch rides outside both groups
 *    (BROWSE_GROUP_SKIPS), as GuestIntro does for the item page.
 * 2. A member's You screen. YouMenu imported adminRailBadges (every admin queue's count read) for the Admin row's
 *    waiting total, which only an admin draws, so every member's /profile carried it (~4.2 KB gz). The count loads
 *    from its own chunk (YouAdminCount.tsx), for an admin only.
 *
 * @mutate vite.config.ts | \|components[\\/]sections[\\/]GuestSectionSwitch\.tsx)$/; | )$/;
 * @mutate vite.config.ts | (GuestFootRow\.tsx\|guestJobsCount\.ts) | (guestJobsCount\.ts)
 * @mutate vite.config.ts | (GuestFootRow\.tsx\|guestJobsCount\.ts) | (GuestFootRow\.tsx)
 * @mutate src/components/profile/profileLanding/YouMenu.tsx | import { optionalLazy } from "@/lib/optionalLazy"; | import { optionalLazy } from "@/lib/optionalLazy";\nimport "@/components/admin/adminRailBadges";
 * @mutate src/components/profile/profileLanding/YouMenu.tsx | const YouAdminCountLazy = optionalLazy(() => import("./YouAdminCount"), "YouAdminCount"); | import YouAdminCountLazy from "./YouAdminCount";
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";

const code = (p: string) => blankComments(readFileSync(p, "utf8"));

describe("a member's Declutter tabs skip the guest-browse chunks (Q178)", () => {
  it("BROWSE_GROUP_SKIPS names GuestSectionSwitch, so neither guest-browse group takes it", () => {
    const vite = readFileSync("vite.config.ts", "utf8");
    const skips = /const BROWSE_GROUP_SKIPS = (\/.*\/);/.exec(vite)?.[1];
    expect(skips).toBeTruthy();
    const skip = new Function(`return ${skips}`)() as RegExp;
    expect(skip.test("/r/src/components/sections/GuestSectionSwitch.tsx")).toBe(true);
    // Land train 12-22: the foot row DeclutterGuestHome draws, and the count the switch reads, had the same cost (506 -> 536 KB).
    expect(skip.test("/r/src/components/sections/GuestFootRow.tsx")).toBe(true);
    expect(skip.test("/r/src/components/sections/guestJobsCount.ts")).toBe(true);
    expect(skip.test("/r/src/components/sections/GuestSectionSwitches.tsx")).toBe(false);
    // Both groups read the skips: browse-guest-screen (where the switch sat) and browse-first-screen.
    const config = blankComments(vite);
    const group = (name: string) => config.match(new RegExp(`name: "${name}",\\s*test: \\(id: string\\) => [^\\n]*`))?.[0] ?? "";
    expect(group("browse-guest-screen")).toContain("!BROWSE_GROUP_SKIPS.test(id)");
    expect(group("browse-first-screen")).toContain("!BROWSE_GROUP_SKIPS.test(id)");
  });

  it("DeclutterGuestHome still draws the switch (the reason it is pinned here)", () => {
    expect(code("src/components/declutter/DeclutterGuestHome.tsx")).toMatch(/import \{ GuestSectionSwitch \} from "@\/components\/sections\/GuestSectionSwitch";/);
    expect(code("src/components/declutter/DeclutterGuestHome.tsx")).toMatch(/import \{ GuestFootRow \} from "@\/components\/sections\/GuestFootRow";/);
  });
});

describe("a member's You screen skips the admin queue counts (Q178)", () => {
  it("YouMenu loads the Admin row's count lazily and imports nothing of adminRailBadges", () => {
    const you = code("src/components/profile/profileLanding/YouMenu.tsx");
    expect(you).not.toMatch(/(?:^|\n)\s*import\b[^;]*["']@\/components\/admin\/adminRailBadges["']/);
    expect(you).not.toMatch(/(?:^|\n)\s*import\b[^;]*["']\.\/YouAdminCount["']/);
    expect(you).toContain('const YouAdminCountLazy = optionalLazy(() => import("./YouAdminCount"), "YouAdminCount");');
    expect(you).toContain("adminBadge={isAdmin ? <YouAdminCount /> : null}");
    expect(code("src/components/profile/profileLanding/YouAdminCount.tsx")).toContain("useAdminPendingCounts(true)");
  });
});
