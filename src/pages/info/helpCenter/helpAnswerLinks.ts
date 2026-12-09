import { useAuthReady } from "@/hooks/useAuthReady";
import { helpQuestionAnchor } from "@/lib/helpSuggestions";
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
  { topic: "Account & Settings", q: "How do I make the text and buttons bigger?", links: [SETTINGS] },
];

/** anchor id -> links, resolved against the English questions once. */
export const HELP_ANSWER_LINKS: ReadonlyMap<string, readonly HelpAnswerLink[]> = new Map(
  HELP_ANSWER_LINK_QUESTIONS.flatMap(({ topic, q, links }) => {
    const n = FAQ_SECTIONS.find((s) => s.topic === topic)?.items.findIndex((i) => i.q === q) ?? -1;
    return n >= 0 ? [[helpQuestionAnchor(topic, n), links] as const] : [];
  }),
);

/** The links to draw under one answer, by its anchor id; members-only links left out for a guest. */
export function useHelpAnswerLinks(): (anchor: string) => readonly HelpAnswerLink[] | undefined {
  const { user } = useAuthReady();
  return (anchor) => {
    const links = HELP_ANSWER_LINKS.get(anchor)?.filter((l) => !l.membersOnly || !!user);
    return links && links.length > 0 ? links : undefined;
  };
}
