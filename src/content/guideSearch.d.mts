export declare const GUIDE_TITLE_SUFFIX: string;
/** Our own seasonal words said for any day once the holidays are over (guideSeason.mjs); never a product's name. */
export declare function everydayWords(text: string): string;
export declare function withEverydayWords<T extends object>(words: T, keys: (keyof T)[]): T;
export declare const GUIDE_SEARCH: Record<"her" | "him" | "kids", { title: string; who: string; intro: string }>;
export declare const DEAL_DAY_SEARCH_TITLES: Record<string, string>;
export declare const GUIDE_CROSS_LINKS: readonly (readonly [string, string])[];
export declare const MAX_DESCRIPTION: number;
export declare function guideSearchDescription(slug: string, count: number, leadName?: string | null): string | null;
