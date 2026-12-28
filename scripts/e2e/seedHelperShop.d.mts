export const SHOP: Readonly<Record<string, unknown>>;
export const HOURS: ReadonlyArray<{ weekday: number; opens: string; closes: string }>;
export const ADDRESS: Readonly<Record<string, string | null>>;
export const ITEM: Readonly<{ p_title: string; p_description: string; p_kind: string; p_subtype: string } & Record<string, unknown>>;
export const STATEMENTS: readonly string[];
export const PHOTOS_NEEDED: number;
export function seedHelperShop(o: {
  base: string;
  anonKey: string;
  token: string;
  userId: string;
  apply?: boolean;
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
}): Promise<string[]>;
