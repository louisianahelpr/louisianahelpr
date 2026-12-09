/** Types for scripts/check-shops-ai-live.mjs (SHO-114 / Q1959: the shop-item AI path run for real, fail closed). */
export interface SeedItem {
  id: string;
  owner_id: string;
  status: string;
  admin_approved_at: string | null;
}
export interface SeedPrivate {
  item_id: string;
  ai_checked_at: string | null;
  ai_flag_reason?: string | null;
}
export interface SeedPhoto {
  item_id: string;
  storage_path?: string;
  position?: number;
}
export function gradeDraft(label: string, status: number, body: unknown): string | null;
export function gradeCheck(status: number, body: unknown): string | null;
export function gradeRecorded(row: { ai_checked_at: string | null; ai_flag_reason: string | null } | null, startedAtMs: number): string | null;
export function gradeFlagProbe(status: number, body: unknown): string | null;
export function pickItems(items: SeedItem[], privates: SeedPrivate[], photos: SeedPhoto[]): { draft: SeedItem | null; judgeable: SeedItem | null };
