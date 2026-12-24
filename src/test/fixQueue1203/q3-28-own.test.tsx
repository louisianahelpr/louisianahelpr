/**
 * Fix queue 12-3 Q3-28 (own public page): V-194, the page says it is what other members see,
 * and while the photo, intro or skills are empty it says where to add them.
 *
 * @mutate src/pages/user/OwnProfilePreviewNote.tsx | {missing && <> {t("yp.own.fillIn")}</>} | {null}
 * @mutate src/pages/user/UserProfile.tsx | {isOwnProfile && profile && <OwnProfilePreviewNote | {false && profile && <OwnProfilePreviewNote
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react";
import { OwnProfilePreviewNote } from "@/pages/user/OwnProfilePreviewNote";
import { enYourPage } from "@/lib/i18n/enYourPage";
import { esYourPage } from "@/lib/i18n/esYourPage";

const note = () => document.querySelector("[data-own-profile-note]")?.textContent ?? null;

describe("V-194: own public page says what it is and how to fill it in (Q3-28)", () => {
  it("V-194: a new member with no photo, intro or skills is told this is what others see and to tap Edit to add them", () => {
    render(<OwnProfilePreviewNote avatarUrl={null} bio="  " skills="" />);
    expect(note()).toBe("This is what other members see. Tap Edit to add a photo, a short intro and what you can help with.");
  });

  it("V-194: a filled-in profile keeps only the first sentence", () => {
    render(<OwnProfilePreviewNote avatarUrl="https://x/a.jpg" bio="I mow lawns." skills="Lawn care, Moving" />);
    expect(note()).toBe("This is what other members see.");
  });

  it("V-194: one empty part (skills) still shows the Edit line", () => {
    render(<OwnProfilePreviewNote avatarUrl="https://x/a.jpg" bio="I mow lawns." skills=" , " />);
    expect(note()).toContain("Tap Edit to add");
  });

  it("V-194: the note sits only on your own page, and both lines have Spanish with no em dash", () => {
    const src = readFileSync(join(__dirname, "../../pages/user/UserProfile.tsx"), "utf8");
    expect(src.length).toBeGreaterThan(20000);
    expect(src).toContain("{isOwnProfile && profile && <OwnProfilePreviewNote");
    for (const k of ["yp.own.previewNote", "yp.own.fillIn"] as const) {
      expect(esYourPage[k]).toBeTruthy();
      expect(esYourPage[k]).not.toBe(enYourPage[k]);
      expect(`${enYourPage[k]} ${esYourPage[k]}`).not.toMatch(/—/);
    }
    // The button the line names is the one on the page.
    expect(enYourPage["yp.you.edit"]).toBe("Edit");
    expect(esYourPage["yp.own.fillIn"]).toContain(esYourPage["yp.you.edit"]);
  });
});
