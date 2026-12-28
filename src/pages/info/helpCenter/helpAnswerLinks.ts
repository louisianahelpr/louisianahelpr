import { useAuthReady } from "@/hooks/useAuthReady";
import { questionAnchor } from "@/lib/helpSuggestions";
import { FAQ_SECTIONS } from "./helpCenterContent";

/**
 * FTU-0939 (Q3-17 review): Help answers that name a page ("our Fees page", the community rules, "You › Settings") were
 * plain text, a dead end for someone who just read them. Each one here gets a tappable link under the answer
 * (FaqRow `links`). Keyed by the question's anchor (faq-<topic>-q<n>), which is the same in English and Spanish, so a
 * Spanish reader gets the same links. Settings links are for members only: a guest has no Settings to open.
 */
export interface HelpAnswerLink {
  to: string;
  /** i18n key (enFrontDoor / esFrontDoor) and its English. */
  key: string;
  en: string;
  membersOnly?: boolean;
}

const FEES: HelpAnswerLink = { to: "/fees", key: "fd.help.ans.fees", en: "See every fee" };
const SETTINGS: HelpAnswerLink = { to: "/profile?tab=settings", key: "fd.help.ans.settings", en: "Open Settings", membersOnly: true };

/** Which English question gets which links. A question that is renamed or removed fails helpAnswerLinks' test. */
export const HELP_ANSWER_LINK_QUESTIONS: ReadonlyArray<{ topic: string; q: string; links: readonly HelpAnswerLink[] }> = [
  { topic: "Getting Started", q: "What does it cost?", links: [FEES] },
  { topic: "Declutter", q: "What can't I sell?", links: [{ to: "/rules", key: "fd.help.ans.rules", en: "Read the community rules" }] },
  { topic: "Payments & how your money is held", q: "What does Louisiana Helpr charge?", links: [FEES] },
  { topic: "Account & Settings", q: "How do I change my email or password?", links: [{ to: "/profile?tab=security", key: "fd.help.ans.security", en: "Open Account and security", membersOnly: true }] },
  { topic: "Account & Settings", q: "Can I delete my account?", links: [SETTINGS] },
  { topic: "Account & Settings", q: "How do I change my name or phone number?", links: [SETTINGS] },
  { topic: "Account & Settings", q: "How do I make the text and buttons bigger?", links: [SETTINGS] },
];

/** anchor id -> links, resolved against the English questions once. */
export const HELP_ANSWER_LINKS: ReadonlyMap<string, readonly HelpAnswerLink[]> = new Map(
  HELP_ANSWER_LINK_QUESTIONS.flatMap(({ topic, q, links }) => {
    const items = FAQ_SECTIONS.find((s) => s.topic === topic)?.items ?? [];
    const n = items.findIndex((i) => i.q === q);
    return n >= 0 ? [[questionAnchor(topic, items, n), links] as const] : [];
  }),
);

/**
 * FTU-1548: an answer that names a screen ("Go to You › Settings › Account and security", "contact support below")
 * gets a link to that screen under it, so the reader does not have to back out and hunt for it. Read off the answer's
 * own words (English or Spanish), so every answer that names one is covered, not only the listed questions.
 */
const NAMED_SCREENS: ReadonlyArray<{ re: RegExp; link: HelpAnswerLink }> = [
  { re: /Account and security|Cuenta y seguridad/, link: { to: "/profile?tab=security", key: "fd.help.linkSecurity", en: "Account and security", membersOnly: true } },
  { re: /Money › Receipts|Dinero › Recibos/, link: { to: "/profile?tab=receipts", key: "fd.help.linkReceipts", en: "Receipts", membersOnly: true } },
  { re: /contact support|comuníquese con soporte/i, link: { to: "/support", key: "fd.help.linkSupport", en: "Contact support" } },
];

/** FTU-1548: the screens one answer names, by its own words. */
export function helpAnswerTextLinks(answer: string): HelpAnswerLink[] {
  return NAMED_SCREENS.filter((s) => s.re.test(answer)).map((s) => s.link);
}

/**
 * The links to draw under one answer: the listed ones by its anchor id, then any screen its words name (one link per
 * page); members-only links left out for a guest.
 */
export function useHelpAnswerLinks(): (anchor: string, answer?: string) => readonly HelpAnswerLink[] | undefined {
  const { user } = useAuthReady();
  return (anchor, answer) => {
    const all = [...(HELP_ANSWER_LINKS.get(anchor) ?? []), ...(answer ? helpAnswerTextLinks(answer) : [])];
    const links = all.filter((l, i) => (!l.membersOnly || !!user) && all.findIndex((x) => x.to === l.to) === i);
    return links.length > 0 ? links : undefined;
  };
}
