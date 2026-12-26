// Types for scripts/perf/pageLists.mjs (vite.config.ts's page-lists plugin).
import type MagicString from "magic-string";
export declare function pageImportsIn(appSource: string): Array<{ name: string; specifier: string; start: number; end: number }>;
export declare function onlyInsideAGate(appSource: string, name: string, lazyNames: string[]): boolean;
export declare function movedPages(appSource: string, direct: Set<string>, started: Set<string>): Set<string>;
export declare function movedPagesOf(root: string): Set<string>;
export declare function rewritePageImports(appSource: string, moved: Set<string>, magicString: typeof MagicString): { code: string; map: ReturnType<MagicString["generateMap"]> };
export declare function pageListsModule(moved: Set<string>): string;
