/**
 * The checkout summary's (i) tip (DeclutterCheckoutSummary's InfoTip), in its own chunk. Radix's popover and its popper
 * (floating-ui, ~12 KB gz) were on Buying's first screen only for these tips: /declutter?tab=buying 576 KB gz against a
 * 575 KB ceiling on land #5202 (Q178 critical-path budget, CI 47993641640). The summary fetches this file when it mounts,
 * as DeclutterResultsBar does its sort menu. Guard: src/test/declutterCheckoutSummary.test.tsx.
 */
import type { ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";

export default function SummaryInfoPopover({ label, children, defaultOpen, trigger }: {
  label: string;
  children: ReactNode;
  /** Tapped before this chunk arrived: open as soon as it is drawn. */
  defaultOpen: boolean;
  /** The (i) button itself; the stand-in drawn while this chunk loads is the same button. */
  trigger: ReactNode;
}) {
  return (
    <Popover defaultOpen={defaultOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" aria-label={t("dbuy.sum.about", { label })} className="w-72 text-ds-13 leading-relaxed text-muted-foreground">
        {children}
      </PopoverContent>
    </Popover>
  );
}
