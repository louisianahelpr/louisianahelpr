export declare const MAX_AGE_DAYS: number;
export declare const OLDEST_MAX_DAYS: number;
export declare function priceAgeStatus(
  days: string[],
  unpriced: number,
  today: string,
): { bad: boolean; newest: string | undefined; oldest: string | undefined; age: number; oldestAge: number };
