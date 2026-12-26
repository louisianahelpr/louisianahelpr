export const BUILD_INFO_FILE: string;
export function termsRank(v: unknown): number | null;
export function readAppVersions(root: string): { termsVersion: string; compatEpoch: number };
export function termsVersionInScript(code: string): string | null;
export function bundleDate(bundle: number | string): Date | null;
export function liveUpdateProblems(input: {
  bundle: number | string;
  info: { termsVersion: string | null; compatEpoch: number | null };
  db: { terms: string; floor: number };
  waiting?: string[];
  now?: number;
  maxDaysWaiting?: number;
}): string[];
