/**
 * The profile-edit photo row: the caption that tells a member what happened to
 * their upload, and the public-visibility notice beside the camera control.
 *
 * The notice is the guard added on 2026-08-31 after a member uploaded a
 * photograph of their driver's licence as their avatar and it sat anonymously
 * fetchable in the public `avatars` bucket — no login, no token, no Helpr
 * account. It is asserted here rather than left to review because it is a
 * single line of copy that is trivially "tidied away" by anyone shortening
 * this block, and its absence is invisible: nothing breaks, nothing warns, and
 * the next member to publish their ID finds out the same way the first one
 * did.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PhotoNameSection, avatarCaption } from "./PhotoNameSection";
import type { Profile } from "./types";

const profile = {
  user_id: "u-1",
  avatar_url: null,
} as unknown as Profile;

function renderRow(p: Profile = profile) {
  return render(
    <PhotoNameSection
      profile={p}
      firstName="Lexi"
      lastName="Lombas"
      initials="LL"
      avatarUploading={false}
      onAvatarUpload={vi.fn()}
    />,
  );
}

describe("avatarCaption", () => {
  it("prompts for a first upload when there is no photo", () => {
    expect(avatarCaption("no-photo")).toBe("Add a photo so neighbors know who they're dealing with.");
  });

  it.each(["blank-bitmap", "placeholder-url"] as const)(
    "tells the member their upload came through blank (%s)",
    (reason) => {
      // The distinction this whole callback exists for: a member looking at a
      // coloured square must be told the upload did not take, not invited to
      // "change" a photo they believe is fine.
      expect(avatarCaption(reason, true)).toBe("That photo came through blank. Tap to pick another.");
    },
  );

  // Q2655 (account audit 1102d row 15, p-profile-375.png): the poster's STORED photo renders blank, and the
  // upload-error line stood there on every visit with nothing uploaded.
  it.each(["blank-bitmap", "placeholder-url"] as const)(
    "a stored photo that renders blank gets the first-photo hint, not an upload error (%s)",
    (reason) => {
      expect(avatarCaption(reason)).toBe("Add a photo so neighbors know who they're dealing with.");
      expect(avatarCaption(reason, false)).not.toMatch(/came through blank/);
    },
  );

  it("does not blame the member for a load failure they cannot fix", () => {
    const copy = avatarCaption("load-error");
    expect(copy).toBe("We couldn't load your photo. Tap to try another.");
    expect(copy).not.toMatch(/blank/i);
  });

  it("falls back to the neutral caption when a photo is showing", () => {
    expect(avatarCaption(null)).toBe("Tap your photo to change it. A clear photo of your face works best.");
  });
});

describe("PhotoNameSection", () => {
  it("always warns that the photo is public and must not be an ID", () => {
    renderRow();
    const notice = screen.getByText(/Anyone can see this photo/i);
    expect(notice).toBeInTheDocument();
    // Both halves matter: that it is public, AND what specifically not to
    // upload. "Your photo is public" alone did not stop this happening.
    expect(notice.textContent).toMatch(/never use a photo of an ID, license or document/i);
  });

  it("shows the notice before any photo exists — that is when it is read", () => {
    // Rendered with `avatar_url: null`, i.e. a member who has not uploaded
    // yet. A notice that only appears once a photo is present is useless.
    renderRow();
    expect(screen.getByText(/Anyone can see this photo/i)).toBeInTheDocument();
  });

  it("announces the caption politely — the verdict arrives after decode", () => {
    const { container } = renderRow();
    const live = container.querySelector('[aria-live="polite"]');
    expect(live).toBeTruthy();
    // With no avatar_url, `<UserAvatar>` reports "no-photo" synchronously.
    expect(live).toHaveTextContent("Add a photo so neighbors know who they're dealing with.");
  });

  it("opening the form with a stored placeholder photo shows no upload error; picking a file does (Q2655)", () => {
    const stored = { user_id: "u-1", avatar_url: "https://api.dicebear.com/7.x/initials/svg?seed=LL" } as unknown as Profile;
    const { container } = renderRow(stored);
    const live = container.querySelector('[aria-live="polite"]');
    expect(live).toHaveTextContent("Add a photo so neighbors know who they're dealing with.");
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [] } });
    expect(live).toHaveTextContent("That photo came through blank. Tap to pick another.");
  });

  it("keeps the file input reachable and named", () => {
    const { container } = renderRow();
    expect(screen.getByText("Change profile photo")).toBeInTheDocument();
    expect(container.querySelector('input[type="file"]')).toHaveAttribute("accept", "image/*");
  });
});

// The second half of the notice is the whole point of it: "Your photo is
// public" alone did not stop a member publishing their driver's licence.
// @mutate src/components/profile/profileEditForm/PhotoNameSection.tsx |       if (!uploadedThisVisit) return wordInLang("profile.photo.addCaption", NO_PHOTO_CAPTION); |       if (!uploadedThisVisit) {}
// @mutate src/components/profile/profileEditForm/PhotoNameSection.tsx | {avatarCaption(photoRejection, uploadedThisVisit)} | {avatarCaption(photoRejection, true)}
// @mutate src/components/profile/profileEditForm/PhotoNameSection.tsx |     setUploadedThisVisit(true);\n    onAvatarUpload(e); |     onAvatarUpload(e);
// @mutate src/components/profile/profileEditForm/PhotoNameSection.tsx | Anyone can see this photo. Never use a photo of an ID, license or document. | Anyone can see this photo.
