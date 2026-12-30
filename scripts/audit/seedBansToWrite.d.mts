export const RENEW_DAYS: number;
export interface SeedBan {
  id: string;
  user_id: string;
  ban_type: string;
  reason: string;
  banned_by: string;
  is_active: boolean;
  expires_at?: string | null;
}
export function seedBansToWrite(wanted: SeedBan[], stored: SeedBan[], now?: number): SeedBan[];
