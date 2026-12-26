// Types for scripts/perf/trimReactRouter.mjs (vite.config.ts's react-router-without-framework plugin).
import type MagicString from "magic-string";
export declare function isReactRouterCore(id: string, code: string): boolean;
export declare function trimReactRouter(code: string, magicString: typeof MagicString): { code: string; map: ReturnType<MagicString["generateMap"]> };
