import { safeStorage } from "@/lib/safeStorage";

// The admin rail's "seen" timestamps, one per section (moved unchanged out of Admin.tsx, 2026-12-03, to keep that page
// under the 600-line component threshold). The admin_seen_ prefix is mirrored to native prefs (src/lib/safeStorage.ts).
const SEEN_KEY_PREFIX = "admin_seen_";
export const getSeenTimestamp = (section: string): string | null => safeStorage.getItem(`${SEEN_KEY_PREFIX}${section}`);
export const markSeen = (section: string) => safeStorage.setItem(`${SEEN_KEY_PREFIX}${section}`, new Date().toISOString());
