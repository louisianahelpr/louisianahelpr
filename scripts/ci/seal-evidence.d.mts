export type SealSummary = { name: string; sealed: boolean; why: string; files: number; bytes: number; byKind: Record<string, number> };
export const MIN_PASSPHRASE: number;
export function collect(paths: string[]): string[];
export function summarize(files: string[], opts: { name: string; sealed: boolean; why: string }): SealSummary;
export function encryptFile(from: string, to: string, passphrase: string): Promise<void>;
export function decryptFile(from: string, to: string, passphrase: string): Promise<void>;
export function seal(opts: { paths: string[]; outDir: string; name: string; passphrase: string | undefined }): Promise<SealSummary>;
export function open(opts: { file: string; into: string; passphrase: string }): Promise<void>;
