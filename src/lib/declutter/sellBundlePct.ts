/**
 * VD-7 (owner 12-11): the signed-in seller's bundle discount percent for the sell form's price field (null = off,
 * loading, failed or not deployed). Its own module so src/test/setup.ts can answer null for every test not ABOUT it
 * (the sell screen renders in many test files); src/test/vintedVsDeclutter1211.test.tsx uses the real one.
 */
import { useBundleRule } from "@/components/declutter/BundleDiscountCard";

export function useSellBundlePct(): number | null {
  const rule = useBundleRule();
  return rule.data ?? null;
}
