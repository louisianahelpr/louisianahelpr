/**
 * The shop owner's settings share one look and one save (Area 07 M5, design audit 11-18: radio cards in two pickers,
 * filled/outline pill pairs in another, a separate "Save delivery", two success toasts and two silent saves).
 * Every choice is a radio card that saves on tap; each section says "Saved. New orders use it." under itself once
 * its save lands. Only typed values (the delivery price and miles) keep a button, since a tap can't finish them.
 */
import { useState, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/**
 * SHO-087 (Q1816's pattern, ShopCancelPolicyPicker): a setting's loading placeholder IS its list, invisible under one
 * bone, so it holds the list's height at every width and the sections below never move when the answer lands.
 */
export function SettingListBone({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className="relative" data-setting-loading="" data-testid={testId}>
      <div className="invisible" aria-hidden>{children}</div>
      <Skeleton className="absolute inset-0 rounded-2xl" />
    </div>
  );
}

/**
 * SHO-089: a radio-card setting shows the card the owner tapped at once (not the old one until the refetch lands),
 * stays busy while it saves, goes back to the server's value on an error, and says "Saved" only once the server's
 * value is the one picked.
 */
export function useSettingPick<T extends string>(server: T | undefined | null) {
  const [picked, setPicked] = useState<T | null>(null);
  const shown: T | "" = picked ?? server ?? "";
  return {
    shown,
    pick: (v: T) => setPicked(v),
    reset: () => setPicked(null),
    landed: picked !== null && server === picked,
  };
}

/** SHO-089: the list wrapper while a save is in flight: busy for assistive tech, taps held off (no dimming: a bare opacity drops the text under WCAG AA). */
export function SettingBusy({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <div aria-busy={busy || undefined} className={busy ? "pointer-events-none cursor-progress" : undefined}>
      {children}
    </div>
  );
}

/** The one "saved" line every shop setting shows after its save lands (replaces the mixed toasts / silence). */
// SHO-100: `text` lets a setting name what its change touches (custom orders: "New requests use it."), since a buyer's
// request freezes the choice when it is sent, not each order.
export function ShopSettingSaved({ show, text }: { show: boolean; text?: string }) {
  const { t } = useLanguage();
  // Always mounted, so a screen reader hears the words when they arrive (aria-live on an empty region); out of the
  // flow (sr-only) while empty, so the section's spacing never holds a blank line.
  return (
    <p className={show ? "text-ds-11 font-semibold text-primary" : "sr-only"} role="status" aria-live="polite" data-shop-setting-saved="">
      {show ? text ?? t("shb.set.saved") : null}
    </p>
  );
}

/** A dashboard section head (Area 07 M4): one style for every group, sentence case, the count after a dot. */
export function ShopSectionHead({ id, label, count }: { id: string; label: string; count?: number }) {
  const { t } = useLanguage();
  return (
    <h2 id={id} className="text-ds-15 font-semibold" data-shop-section-head="">
      {count === undefined ? label : t("shb.dash.head", { label, n: count })}
    </h2>
  );
}
