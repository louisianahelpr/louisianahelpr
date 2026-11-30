/** Types for scripts/check-bundle-console-log.mjs (Q2842: no console.log from src/ in a built bundle). */
export type Verdict = "vendor" | "app" | "unattributed";
export function lineCol(text: string, offset: number): { line: number; column: number };
export function isAppSource(source: string | null | undefined): boolean;
export function attribute(code: string, map: object | null): { offset: number; source: string | null; verdict: Verdict }[];
export function urlImportedPackageFiles(srcDir?: string, nodeModules?: string): Map<string, string>;
export function checkDir(dir: string, copied?: Map<string, string>): { errors: string[]; scanned: number };
