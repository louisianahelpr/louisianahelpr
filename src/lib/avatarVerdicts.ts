import { useSyncExternalStore } from "react";
import { isPlaceholderAvatarUrl, type AvatarPhotoRejection } from "@/lib/avatarImage";

/**
 * V-087 (fix queue 12-03): Get started ticked "Add a profile photo" whenever avatar_url was set, while the avatar beside
 * it showed initials (a blank upload, a monogram generator URL or a photo that would not load: UserAvatar's verdict).
 * UserAvatar records its verdict here per raw src, so a step can tick only once a real photo is on screen.
 */
const verdicts = new Map<string, AvatarPhotoRejection | null>();
const listeners = new Set<() => void>();

export function recordAvatarVerdict(src: string | null | undefined, rejection: AvatarPhotoRejection | null): void {
  if (!src || verdicts.get(src) === rejection) return;
  verdicts.set(src, rejection);
  listeners.forEach((l) => l());
}

/** False for no src, a generator URL, or a photo an avatar on screen judged blank or broken; true otherwise. */
export function avatarShowsPhoto(src: string | null | undefined): boolean {
  if (!src || isPlaceholderAvatarUrl(src)) return false;
  const v = verdicts.get(src);
  return v === undefined || v === null;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useAvatarShowsPhoto(src: string | null | undefined): boolean {
  return useSyncExternalStore(subscribe, () => avatarShowsPhoto(src), () => avatarShowsPhoto(src));
}
