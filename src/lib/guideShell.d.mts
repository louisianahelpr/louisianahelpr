export const GUIDE_SHELL_ID: "lh-guide-shell";
export const GUIDE_SHELL_ROWS: number;
export const GUIDE_SHELL_PRELOADS: number;
export const MAX_GUIDE_SHELL_GZ: number;
export interface GuideShellPreload { href: string; srcset: string; sizes: string }
export interface GuideShell { html: string; preloads: GuideShellPreload[] }
export function trimGuideMarkup(doc: Document, themeRow?: string | null): GuideShell | null;
export function guideShellOverlay(markup: string, css: string): string;
export function withGuideShell(html: string, shell: GuideShell | null | undefined, css: string | null | undefined): string;
export function seoBodyHeadingAsH2(html: string): string;
