export type MintedRecord = {
  email: string;
  supabaseUrl: string;
  anonKey: string;
  access_token: string;
  refresh_token: string;
  mintedAt?: string;
};
export type EndAllFor = (rec: Pick<MintedRecord, "email" | "supabaseUrl" | "anonKey">) => Promise<{ access_token: string }>;

export function mintedSessionsDir(): string;
export function recordMintedSession(
  opts: { email: string; supabaseUrl: string; anonKey: string; session: { access_token: string; refresh_token: string } },
  dir?: string,
): string;
export function endSession(rec: MintedRecord, opts?: { endAllFor?: EndAllFor | null }): Promise<string>;
export function endEverySession(account: Pick<MintedRecord, "email" | "supabaseUrl" | "anonKey">, mint: EndAllFor): Promise<string>;
export function endMintedSessions(opts?: {
  dir?: string;
  endAllFor?: EndAllFor | null;
  log?: (line: string) => void;
}): Promise<{ ended: number; failed: string[] }>;
