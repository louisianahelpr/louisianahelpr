/**
 * FTU-0935 (link half): the Privacy Deletion row's "Profile settings" link opens the Settings tab, where Delete account
 * lives, not the profile's first tab. The wording of the summary line is the owner's call (legal wording).
 * @mutate src/pages/info/legal/PrivacySection.tsx | yourself from <Link to="/profile?tab=settings" | yourself from <Link to="/profile"
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("FTU-0935: the Deletion row links to Settings", () => {
  it("links Profile settings to /profile?tab=settings", () => {
    const src = readFileSync(resolve(__dirname, "../../pages/info/legal/PrivacySection.tsx"), "utf8");
    const row = src.slice(src.indexOf("Deletion:</strong>"), src.indexOf("Profile settings</Link>"));
    expect(row).toContain('<Link to="/profile?tab=settings"');
  });
});
