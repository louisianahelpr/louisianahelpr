/**
 * VD-7 (owner 12-11): the signed-in seller's bundle discount percent for the sell form's price field (null = off,
 * loading, failed or not deployed). Its own module so src/test/setup.ts can answer null for every test not ABOUT it
 * (the sell screen renders in many test files); src/test/vintedVsDeclutter1211.test.tsx uses the real one.
 *
 * Q178 (12-12): it reads the rule itself instead of importing useBundleRule from BundleDiscountCard. Imported by both
 * the sell form and Settings, BundleDiscountCard became a chunk of its own: one more hashed name in main's preload
 * maps, which every page downloads, and /admin?kpi-sparkline went over its budget (154 KB gz vs 146 +5%).
 * sellBundleRuleKey must stay equal to BundleDiscountCard's bundleRuleKey (one cache entry, so a save in Settings
 * shows here); src/test/sellBundlePctKey.test.ts holds them equal.
 */
import { useQuery } from "@tanstack/react-query";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useFeature } from "@/hooks/useFeature";
import { fetchBundleRule } from "@/lib/declutter/bundle";

export const sellBundleRuleKey = (userId: string) => ["declutter", "bundle-rule", userId] as const;

export function useSellBundlePct(): number | null {
  const on = useFeature("declutter");
  const { user } = useCurrentUser();
  const rule = useQuery({ queryKey: sellBundleRuleKey(user?.id ?? ""), queryFn: () => fetchBundleRule(user!.id), enabled: on && !!user });
  return rule.data ?? null;
}
