import { isNativeIos, isNativePlatform } from "@/lib/nativeInit";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * The way to this app's own page in the iPhone's Settings (IPH-12, audit 2026-12-27). iOS asks about alerts, location,
 * camera and photos ONCE; after a no, only Settings can turn them on, and our messages left the member to find it.
 *
 * `app-settings:` is Apple's address for it (UIApplication.openSettingsURLString). Capacitor hands any address that is
 * not ours to iOS (WebViewDelegationHandler, decidePolicyFor), so this needs no plugin and no new App Store build.
 */
export const canOpenIphoneSettings = (): boolean => isNativePlatform && isNativeIos;

export function openIphoneSettings(): void {
  window.location.href = "app-settings:";
}

/** The same button on a message ("... turn it on in Settings"); nothing where Settings cannot be opened from here. */
export function settingsToastAction(): { action: { label: string; onClick: () => void } } | undefined {
  if (!canOpenIphoneSettings()) return undefined;
  return { action: { label: wordInLang("core.openSettings", "Open Settings"), onClick: openIphoneSettings } };
}
