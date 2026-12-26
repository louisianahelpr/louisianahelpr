export type MintTransport = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: unknown; timeoutMs: number },
) => Promise<{ status: number; text: string }>;

export type MintedSession = {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in?: number;
  token_type?: string;
  user: { id: string; email?: string; [k: string]: unknown };
};

export const PUBLIC_ANON_KEY: string;
export const SHARED_TEST_EMAILS: readonly string[];
export function mintRefusal(email: string | null | undefined): string | null;
export function mintEligibility(opts: { email: string; serviceKey: string; base: string; timeoutMs?: number }): Promise<string | null>;
export const DEFAULT_SUPABASE_URL: string;
export function resolveServiceKey(opts?: { env?: Record<string, string | undefined>; cwd?: string }): string | null;
export function fetchTransport(...args: Parameters<MintTransport>): ReturnType<MintTransport>;
export function countSignIn(api: unknown): (url: string) => void;
export function mintAdminSession(opts: {
  email: string;
  serviceKey: string | null | undefined;
  supabaseUrl?: string;
  anonKey?: string;
  onVerify?: ((url: string) => void) | null;
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  lockDir?: string;
  sessionsDir?: string | null;
}): Promise<MintedSession>;
export function defaultMintLockDir(): string;
export function withMintLock<T>(
  email: string,
  fn: () => Promise<T>,
  opts?: { dir?: string; staleMs?: number; waitMs?: number; pollMs?: number },
): Promise<T>;
