/**
 * V-162: Edit profile gently suggests a clear photo of the member's face beside a photo that shows. It is a hint only;
 * no photo is ever refused for it, and the other three captions still say what happened to the photo.
 *
 * @mutate src/components/profile/profileEditForm/PhotoNameSection.tsx | "Tap your photo to change it. A clear photo of your face works best." | "Tap your photo to change it."
 */
import { describe, expect, it } from "vitest";
import { avatarCaption } from "@/components/profile/profileEditForm/PhotoNameSection";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

describe("V-162: the face photo hint", () => {
  it("shows with a photo that displays, in English and Spanish", () => {
    expect(avatarCaption(null)).toMatch(/clear photo of your face/);
    expect(enAccount["pef.photoTap"]).toBe(avatarCaption(null));
    expect(esAccount["pef.photoTap"]).toMatch(/foto clara de su cara/);
  });

  it("does not replace the captions for a missing, blank or unloadable photo", () => {
    for (const r of ["no-photo", "blank-bitmap", "load-error"] as const) expect(avatarCaption(r, true)).not.toMatch(/face/);
  });
});
