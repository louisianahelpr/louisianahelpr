/**
 * The cache key of a member's saved searches, alone in its own file: Search and the saved searches tab need the key, and
 * taking it from SaveSearchSheet brought the whole sheet with it (37 KB gz on /search, SPQ-02, 2026-12-29).
 */
export const SAVED_SEARCHES_KEY = ["saved-searches"] as const;
