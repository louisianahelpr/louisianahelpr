/**
 * SHO-358 (12-03): may this screen sell a shop's digital download, and how?
 *
 * Website: always, through the billing step and the Stripe page ("web").
 * iPhone app: only as a link out to the website, and Apple allows that link only in the United States storefront
 * (App Review Guideline 3.1.1(a): the entitlements "are not required for developers to include buttons, external
 * links, or other calls to action in their United States storefront apps"; 3.1.3 likewise names "apps on the United
 * States storefront"). So the app reads the App Store storefront from StoreKit (SKPaymentQueue.storefront, through
 * the InAppPurchase Cordova plugin the app already ships for memberships) and links out only when it is the USA
 * ("app"). Any other storefront, an unreadable one, or no plugin at all sells nothing in the app ("none"); "pending"
 * while StoreKit answers. Nothing here is the protection: shop-checkout still refuses a download page the app asks for.
 */
import { useQuery } from "@tanstack/react-query";
import { isNativePlatform } from "@/lib/nativeInit";
import { raceVisibleDeadline } from "@/lib/visibleDeadline";

export type DownloadBuyMode = "web" | "app" | "none" | "pending";

type CordovaExec = (ok: (value: unknown) => void, fail: (err: unknown) => void, service: string, action: string, args: unknown[]) => void;

/**
 * The App Store storefront's country code (StoreKit gives "USA"; upper-cased), or null when it can't be read.
 * The cap counts only VISIBLE time (raceVisibleDeadline): the answer is cached for the session (staleTime Infinity),
 * so a wall-clock timer firing on return from a frozen, backgrounded page would have kept "none" until relaunch.
 */
export function readAppStoreCountry(timeoutMs = 4000): Promise<string | null> {
  const exec = (window as unknown as { cordova?: { exec?: CordovaExec } }).cordova?.exec;
  if (typeof exec !== "function") return Promise.resolve(null);
  const answer = new Promise<string | null>((resolve) => {
    try {
      exec((v) => resolve(typeof v === "string" && v.trim() ? v.trim().toUpperCase() : null), () => resolve(null), "InAppPurchase", "getStorefront", []);
    } catch {
      // No InAppPurchase plugin in this build: the storefront is unknown, so the app sells no download.
      resolve(null);
    }
  });
  return raceVisibleDeadline(answer, timeoutMs, "app store storefront read timed out").catch(() => null);
}

/** StoreKit 1 gives ISO alpha-3 ("USA"); some builds give alpha-2 ("US"). */
export function isUsStorefront(code: string | null | undefined): boolean {
  return code === "USA" || code === "US";
}

export function useDownloadBuyMode(): DownloadBuyMode {
  const country = useQuery({
    queryKey: ["app-store-storefront"],
    queryFn: async () => (await readAppStoreCountry()) ?? "",
    enabled: isNativePlatform,
    staleTime: Infinity,
    retry: false,
  });
  if (!isNativePlatform) return "web";
  if (country.isPending) return "pending";
  return isUsStorefront(country.data) ? "app" : "none";
}
