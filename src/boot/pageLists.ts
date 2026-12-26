/**
 * App.tsx's lazy pages whose preload lists are kept out of main's chunk, keyed by the path App.tsx imports them from.
 *
 * EMPTY IN SOURCE ON PURPOSE. In a build vite.config.ts's page-lists plugin (scripts/perf/pageLists.mjs) writes one
 * `import()` per page here, worked out from App.tsx itself, so there is no second table to keep in step. Vite then gives
 * this chunk each page's preload list and main's chunk keeps only the bare `import()`s. In dev and in tests nothing
 * reads it: App.tsx imports its pages directly there.
 */
export const PAGE_LISTS: Record<string, () => Promise<unknown>> = {};
