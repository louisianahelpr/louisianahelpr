import type { ReactNode } from "react";

/** One label / value row of the item page's details list (moved out of DeclutterItemView, componentSizeRatchet). */
export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="text-ds-13 text-muted-foreground shrink-0">{label}</dt>
      <dd className="text-ds-13 text-right min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}
