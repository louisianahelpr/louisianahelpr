/**
 * The shop owner's settings share one look and one save (Area 07 M5, design audit 11-18: radio cards in two pickers,
 * filled/outline pill pairs in another, a separate "Save delivery", two success toasts and two silent saves).
 * Every choice is a radio card that saves on tap; each section says "Saved. New orders use it." under itself once
 * its save lands. Only typed values (the delivery price and miles) keep a button, since a tap can't finish them.
 */
import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/**
 * SHO-089 (Shops deep audit 12-03): one radio-card setting that saves on tap. The tapped card is shown as picked at
 * once (`picked`, reset on error), the list is busy while the save runs (a second tap is never silently dropped:
 * the list says it is busy), and "Saved" shows only once the refetched server value equals the pick, so the old card
 * is never still highlighted under "Saved. New orders use it."
 */
export function useShopSetting<T extends string>(
  queryKey: readonly unknown[],
  server: T | null | undefined,
  write: (v: T) => Promise<unknown>,
  /** Returns true when the caller shows this refusal itself (no toast). */
  handled?: (err: unknown) => boolean,
) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<T | null>(null);
  const save = useMutation({
    mutationFn: (v: T) => write(v),
    onMutate: (v: T) => setPicked(v),
    onSuccess: () => qc.invalidateQueries({ queryKey }),
    onError: (err) => {
      setPicked(null);
      if (!handled?.(err)) toast.error(shopsErrorMessage(err));
    },
  });
  const value = (picked ?? server ?? "") as T | "";
  return {
    value,
    busy: save.isPending,
    /** A save has been started on this screen (the list stays up while later reads land). */
    touched: !save.isIdle,
    saved: save.isSuccess && picked !== null && server === picked,
    pick: (v: T) => {
      if (v !== value && !save.isPending) save.mutate(v);
    },
  };
}

/** The list wrapper while its save runs: aria-busy, and taps wait (SHO-089). */
export function SettingBusy({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <div aria-busy={busy || undefined} className={busy ? "pointer-events-none cursor-progress" : undefined} data-setting-busy={busy ? "" : undefined}>
      {children}
    </div>
  );
}

/**
 * SHO-086/087: a setting's loading placeholder IS its real markup, invisible under one bone (Q1816, the cancel rule's
 * fix), so the section is its loaded height at every width and nothing under it moves when the answer lands.
 */
export function SettingLoading({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className="relative" data-setting-loading="" data-testid={testId}>
      <div className="invisible" aria-hidden>
        {children}
      </div>
      <Skeleton className="absolute inset-0 rounded-2xl" />
    </div>
  );
}

/** The one "saved" line every shop setting shows after its save lands (replaces the mixed toasts / silence). */
export function ShopSettingSaved({ show }: { show: boolean }) {
  const { t } = useLanguage();
  // Always mounted, so a screen reader hears the words when they arrive (aria-live on an empty region); out of the
  // flow (sr-only) while empty, so the section's spacing never holds a blank line.
  return (
    <p className={show ? "text-ds-11 font-semibold text-primary" : "sr-only"} role="status" aria-live="polite" data-shop-setting-saved="">
      {show ? t("shb.set.saved") : null}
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
