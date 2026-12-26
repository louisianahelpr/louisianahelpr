export const GUIDE_SHELL_ID: "lh-guide-shell";
export const GUIDE_SHELL_ROWS: number;
export const GUIDE_SHELL_PRELOADS: number;
export const MAX_GUIDE_SHELL_GZ: number;
export interface GuideShellPreload { href: string; srcset: string; sizes: string }
/** The hub greeting's words after its last day (Louisiana, YYYY-MM-DD). */
export interface HubGreetAfter { lastDay: string; title: string; line: string }
export interface GuideShell { html: string; preloads: GuideShellPreload[]; css?: string; greetAfter?: HubGreetAfter }
export function trimGuideMarkup(doc: Document, themeRow?: string | null): GuideShell | null;
export function guideShellOverlay(markup: string, css: string): string;
export function withGuideShell(html: string, shell: GuideShell | null | undefined, css: string | null | undefined, now?: number): string;
export function withoutEndedCards(markup: string, now: number): string;
export const HUB_SHELL_KEY: "_hub";
export const HUB_SHELL_ROWS: number;
export const HUB_SHELL_PRELOADS: number;
export function trimDealsMarkup(doc: Document): GuideShell | null;
export function trimHubMarkup(doc: Document, greetAfter?: HubGreetAfter | null): GuideShell | null;
export function hubShellOn(shell: GuideShell, today: string): GuideShell;
