/**
 * SQL comments blanked, string bodies preserved, every offset and line kept.
 * The one copy: the repo's guards read it through src/test/helpers/blankNonCode.ts
 * (which says why SQL needs its own scanner), and the nightly
 * scripts/audit/function-body-drift.mjs, plain node, reads it here.
 * @param {string} src
 * @returns {string}
 */
export function blankSqlComments(src) {
  const out = src.split("");
  const n = src.length;
  const blank = (from, to) => {
    for (let k = from; k < to && k < n; k++) if (out[k] !== "\n") out[k] = " ";
  };
  let i = 0;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "-" && d === "-") {
      let j = i;
      while (j < n && src[j] !== "\n") j++;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === "/" && d === "*") {
      let depth = 1;
      let j = i + 2;
      while (j < n && depth > 0) {
        if (src[j] === "/" && src[j + 1] === "*") { depth++; j += 2; continue; }
        if (src[j] === "*" && src[j + 1] === "/") { depth--; j += 2; continue; }
        j++;
      }
      blank(i, Math.min(j, n));
      i = j;
      continue;
    }
    if (c === "$") {
      const tag = /^\$[A-Za-z_][\w]*\$|^\$\$/.exec(src.slice(i, i + 64))?.[0];
      if (tag) {
        const end = src.indexOf(tag, i + tag.length);
        const bodyEnd = end < 0 ? n : end;
        // The body is SQL: scan it too, so comments inside a function body are
        // blanked like any other. The tags themselves stay.
        const inner = blankSqlComments(src.slice(i + tag.length, bodyEnd));
        for (let k = 0; k < inner.length; k++) out[i + tag.length + k] = inner[k];
        i = end < 0 ? n : end + tag.length;
        continue;
      }
    }
    if (c === "'") {
      let j = i + 1;
      while (j < n) {
        if (src[j] === "'") {
          if (src[j + 1] === "'") { j += 2; continue; } // '' escape
          break;
        }
        j++;
      }
      i = j + 1;
      continue;
    }
    i++;
  }
  return out.join("");
}
