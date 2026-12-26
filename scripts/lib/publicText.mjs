/**
 * Text that is safe to print in a job log or a plain artifact of this PUBLIC
 * repo (SEC-01): what a screen showed, and what a page's markup said, is taken
 * out. Quoted strings, elements with the text inside them, email addresses,
 * phone numbers and account ids go; the words the harness itself wrote stay, so
 * the line still says what went wrong. The full text is in the run's encrypted
 * evidence.
 */

const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
/** Playwright's own words after an element it quotes. Only these end an element that was cut off. */
const AFTER_ELEMENT =
  /\s(?:subtree\s+)?intercepts pointer events|\s-\s+(?:waiting (?:for|\d+ms)|attempting |scrolling |done scrolling|element (?:is|was) |retrying |locator resolved )/gi;

/** Where the element opening at `at` ends: after its own closing tag, else at Playwright's next words, else at the end. */
function elementEnd(t, at, name) {
  if (VOID.test(name)) {
    const tag = /<(?:[^>"]|"[^"]*")*>/y;
    tag.lastIndex = at;
    if (tag.test(t)) return tag.lastIndex;
  } else {
    const same = new RegExp(`<(/?)${name}(?![\\w-])(?:\\s*>)?`, "gi");
    same.lastIndex = at;
    let depth = 0;
    for (let m; (m = same.exec(t)); ) {
      if (!m[1]) depth++;
      else if (m[0].endsWith(">") && --depth === 0) return same.lastIndex;
    }
  }
  AFTER_ELEMENT.lastIndex = at;
  return AFTER_ELEMENT.exec(t)?.index ?? t.length;
}

/**
 * Every element goes with the text inside it: Playwright quotes the element it
 * could not click, or that covered it, as `<p class="…">Jane Doe</p>`, and
 * neither the text nor an attribute is escaped. Callers cut these messages to
 * a length, so an element may have lost its closing tag (its text runs to the
 * end) or its opening one (whatever stands before the closing tag goes too).
 */
function dropElements(t) {
  let out = "";
  let at = 0;
  const open = /<([a-z][\w-]*)/gi;
  for (let m; (m = open.exec(t)); ) {
    out += `${t.slice(at, m.index)}<…>`;
    at = open.lastIndex = elementEnd(t, m.index, m[1]);
  }
  return (out + t.slice(at))
    .replace(/(^|<…>)(?:(?!<…>)[^])*?<\/[a-z][^>]*(?:>|$)/gi, "$1<…>")
    .replace(/<[^>]*(?:>|$)/g, "<…>");
}

export function publicText(text) {
  return dropElements(String(text ?? ""))
    // A quoted text may hold quotes of its own ('Remove "Jane"'), unescaped:
    // from the first quote to the last, up to the `"; ` between two reasons.
    .split(/(?<=")(?=; )/)
    .map((part) => part.replace(/"[^]*"/g, '"…"').replace(/^([^"]*)"(?!…")[^]*$/, '$1"…"'))
    .join("")
    .replace(/“[^”]*(?:”|$)/g, "“…”")
    .replace(/(^|[\s(=:[])'(?:\\.|[^'\\])*(?:'|$)/g, "$1'…'")
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[a-z]{2,}/gi, "…@…")
    // Whole, or cut off at the end of the text. Before the phone rule, which would split one.
    .replace(/[0-9a-f]{8}-(?:(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|[0-9a-f-]{0,26}$)/gi, "…")
    .replace(/\+?\(?\d{3}\)?[-. ]?\d{3}[-. ]?\d{4}\b/g, "…");
}
