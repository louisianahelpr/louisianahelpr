import { statValueSize } from "@/lib/statValueSize";
import { wordInLang } from "@/lib/i18n/inLang";

// One stat tile of the Profile "Wrapped" tab, moved out of HelprWrapped.tsx
// unchanged (Q806, god-component ratchet).

export interface StatCardProps {
  label: string;
  value: string;
  /** A dollar figure: rust (spec v2 §1.1). */
  money?: boolean;
}

// Spec v2 rebuild (audit 2026-10-21): a plain tile on the ground colour with a
// sentence-case muted label, not a frosted box with an uppercase tracked one.
// UI-15 (audit 12-25): four figures with cents ("$5,071.35") are wider than half a phone's row, and the last digits
// were cut at the tile's edge. Such an amount takes the whole row.
export const StatCard = ({ label, value, money = false }: StatCardProps) => (
  <div data-wide={money && value.length > 7 ? "" : undefined} className="data-[wide]:col-span-2 rounded-[20px] bg-muted p-4 text-center space-y-1 flex flex-col items-center justify-center">
    <p
      className={`${statValueSize(value)} font-sans font-bold leading-none max-w-full tabular-nums`}
      style={{ color: money ? "hsl(var(--accent-ink))" : "hsl(var(--ink-deep))" }}
    >
      {value}
    </p>
    <p className="text-ds-12 font-sans leading-tight text-muted-foreground">
      {label}
    </p>
  </div>
);

/** Fix queue 1203 V-434: the empty year's grayed preview, the same words the stat cards use (moved out of
 *  HelprWrapped.tsx, god-component ratchet). The zeros are true: there is no activity this year yet. */
const WRAPPED_PREVIEW: ReadonlyArray<readonly [string, string]> = [
  ["acct.wrapped.jobsDone", "jobs done"],
  ["acct.wrapped.people", "people worked with"],
  ["acct.wrapped.earned", "earned"],
];

export const WrappedPreviewTiles = () => (
  <>
    {WRAPPED_PREVIEW.map(([key, english]) => (
      <div key={key} className="rounded-ds-md border border-dashed border-border px-2 py-3 text-center">
        <p className="text-ds-18 font-bold tabular-nums text-muted-foreground">0</p>
        <p className="text-ds-12 text-muted-foreground">{wordInLang(key, english)}</p>
      </div>
    ))}
  </>
);
