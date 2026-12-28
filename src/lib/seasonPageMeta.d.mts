/** Types for src/lib/seasonPageMeta.mjs. */
export interface SeasonPageMeta { title?: string; description: string; ogTitle?: string; ogDescription: string }
export function seasonPageMetaFor(path: string, when?: { nowMs?: number; hubOver?: boolean; helpSeason?: "before" | "after" | "any"; guidesOver?: boolean }): SeasonPageMeta | null;
