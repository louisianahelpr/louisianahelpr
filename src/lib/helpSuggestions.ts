/**
 * F046 (owner UI audit 11-09; owner decision 11-09: "guests see 2-3 suggested Help articles on /support too"): a
 * signed-out visitor on /support got no help before writing in (the AI answer is for members). As they type a subject,
 * up to three Help center questions that share its words show above the message box, each linking to its topic.
 * Static FAQ data, no network. Guard: src/test/supportGuestSuggestions.test.tsx.
 */

import { helpTopicSlug } from "./helpTopicSlug";

/** SELL-10: `anchor` names a question for good, so a link to it survives questions being added or shown above it. */
type FaqItem = { q: string; anchor?: string };
type FaqSection = { topic: string; items: ReadonlyArray<FaqItem & { a: string }> };

export interface HelpSuggestion {
  q: string;
  topic: string;
  /** /help#faq-<topic>-q<n>: the Help center opens that topic AND that question (FTU-0957). */
  href: string;
}

/** The anchor of the n-th (0-based) question in a topic: faq-<topic>-q<n+1>. HelpCenter gives each FaqRow this id. */
export function helpQuestionAnchor(topic: string, index: number): string {
  return `faq-${helpTopicSlug(topic)}-q${index + 1}`;
}

/**
 * SELL-10: the anchor of the i-th question AS SHOWN. A named question keeps its name (faq-<topic>-<name>) wherever it
 * sits; the others are numbered among the unnamed ones, so the shipping questions (named, shown only where shipping is
 * on) never move the numbers after them. "How strikes work" opened "Do I need an ID?" that way for every tester.
 */
export function questionAnchor(topic: string, items: readonly FaqItem[], i: number): string {
  const name = items[i]?.anchor;
  if (name) return `faq-${helpTopicSlug(topic)}-${name}`;
  return helpQuestionAnchor(topic, items.slice(0, i).filter((x) => !x.anchor).length);
}

/**
 * FTU-0510 (fix queue 12-03 Q3-23 review): the confirmed card's "How the day works" opens the answer itself, not only
 * its topic. "Your first job: how the day works" is the 2nd Finding Work question in both languages (q3-23.test.tsx checks it).
 */
export const FIRST_JOB_DAY_HELP_HREF = `/help#${helpQuestionAnchor("Finding Work", 1)}`;

/** Which question (0-based, as shown) of the section with anchor `sectionId` the hash targets, or null for none. */
export function targetedQuestionIndex(hash: string | null, sectionId: string, items: readonly FaqItem[] = []): number | null {
  if (!hash || !hash.startsWith(`${sectionId}-`)) return null;
  const rest = hash.slice(sectionId.length + 1);
  const named = items.findIndex((x) => x.anchor === rest);
  if (named >= 0) return named;
  const n = /^q\d+$/.test(rest) ? Number(rest.slice(1)) : 0;
  if (n < 1) return null;
  // The n-th unnamed question. Past the last one (or with no list given) the number is its plain place, so an old link
  // to a question that has a name now (faq-declutter-q10, sent before SELL-10) still opens a question.
  const numbered = items.map((x, i) => (x.anchor ? -1 : i)).filter((i) => i >= 0);
  return numbered[n - 1] ?? n - 1;
}

/** Lower case with accents dropped, so "artículo" stays one word and matches "articulo" (FTU-1558). */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
}

const STOP = new Set(["what", "when", "where", "which", "with", "your", "have", "this", "that", "from", "they", "them",
  "there", "their", "about", "help", "need", "does", "doesn", "will", "would", "could", "should", "just", "into", "been",
  "were", "here", "some", "like", "want", "please", "thanks", "hello"]);

function words(text: string): string[] {
  return [...new Set(fold(text).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4 && !STOP.has(w)))];
}

/** Up to `max` questions sharing the most words with `text` (question words count double); none for no shared word. */
export function suggestHelp(text: string, sections: readonly FaqSection[], max = 3): HelpSuggestion[] {
  const ws = words(text);
  if (ws.length === 0) return [];
  const scored: { s: HelpSuggestion; score: number; order: number }[] = [];
  let order = 0;
  for (const sec of sections) {
    for (const [i, item] of sec.items.entries()) {
      const q = fold(item.q);
      const a = fold(item.a);
      let score = 0;
      for (const w of ws) score += (q.includes(w) ? 2 : 0) + (a.includes(w) ? 1 : 0);
      if (score > 0) scored.push({ s: { q: item.q, topic: sec.topic, href: `/help#${questionAnchor(sec.topic, sec.items, i)}` }, score, order: order++ });
    }
  }
  return scored.sort((x, y) => y.score - x.score || x.order - y.order).slice(0, max).map((x) => x.s);
}
