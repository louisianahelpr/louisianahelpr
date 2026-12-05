/** Types for src/lib/browseShellCards.mjs (api/share.ts, scripts/perf/cwv-lab.mjs and its test). */
export interface ShellJobRow {
  title?: string | null;
  category?: string | null;
  budget?: number | string | null;
  location?: string | null;
  status?: string | null;
  expires_at?: string | null;
  boost_expires_at?: string | null;
  boosted_at?: string | null;
  created_at?: string | null;
  is_urgent?: boolean | null;
  urgent_fee?: number | null;
  is_group_job?: boolean | null;
  helpers_needed?: number | null;
  helper_fee_flat_cents?: number | string | null;
  helper_fee_percent?: number | string | null;
  is_seed?: boolean | null;
}

export const SHELL_GUEST_FEE_PERCENT: number;
export const SHELL_CARD_COUNT: number;
export const SHELL_CATEGORY_LABELS: Readonly<Record<string, string>>;
export const SHELL_JOB_COLUMNS: string;
export const SHELL_CARD_CLASSES: Readonly<Record<
  "root" | "inner" | "badgeLine" | "catLabel" | "body" | "titleRow" | "title" | "chip" | "amount" | "metaWrap" | "metaRow" | "mediaRow" | "mediaPad" | "media" | "textCol" | "chevron" | "face",
  string
>>;
export const BROWSE_SHELL_ID: string;
export const SHELL_GUEST_TABS_HTML: string;
export const SHELL_GUEST_TABS_EMPTY_HTML: string;
export const SHELL_GUEST_DESK_ROWS_HTML: string;
export const SHELL_PUBLIC_CONTAINER: string;
export function browseShellRowsUrl(supabaseUrl: string): string;
export function shellIsGiveaway(job: ShellJobRow): boolean;
export function shellTakeHomeDollars(job: ShellJobRow): number | null;
export function shellTown(location: string | null | undefined): string;
export function shellTitleProblem(title: string | null | undefined): string | null;
export function selectShellJobs(rows: unknown, now?: number): ShellJobRow[];
export function escapeShellText(value: unknown): string;
export function browseShellHtml(rows: unknown, now?: number, emblem?: { src: string; srcset: string } | null): string;
export function withBrowseShell(html: string, rows: unknown, now?: number, criticalCss?: string | null): string;
export const BROWSE_SHELL_SHOW_RULE: string;
export function withBrowseShellCss(page: string, criticalCss: string | null | undefined): string;
export function browseShellSeedsHiddenUrl(supabaseUrl: string): string;
export function shellRowsWhenSeedsHidden(rows: unknown[] | null, seedsHidden: unknown): unknown[] | null;
export const SHELL_FOOTER_HTML: string;
export const SHELL_FOOTER_25DAYS_HTML: string;
export const SHELL_LAYOUT_CLASS: string;
export const SHELL_EMPTY_HTML: string;
export function shellFeedIsEmpty(rows: unknown, now?: number): boolean;
export function shellFooterHtml(emblem: { src: string; srcset: string }, now?: number): string;
export function shellSmartScore(job: Record<string, unknown>, now?: number): number;
export function shellDayLabel(job: Record<string, unknown>): string;
export function shellTimeLabel(startTime: unknown, isFlexible: unknown): string | null;
export function shellWhenHtml(job: Record<string, unknown>): string;
