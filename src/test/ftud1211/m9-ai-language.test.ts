/**
 * FTUD-159 (Declutter first-time-user audit 12-11, owner call noted): the AI listing writer and the suggested reply
 * always wrote English. A Spanish seller's draft is now asked for in Spanish (the app sends lang "es"), and the reply
 * is written in the language of the buyer's question. Shipping and shop items are untouched.
 *
 * @mutate supabase/functions/declutter-ai-draft/draftLanguage.ts |   return lang === "es" ? | return lang === "xx" ?
 * @mutate src/lib/declutter/api.ts |   const sent = getLang() === "es" ? { ...body, lang: "es" } : body; |   const sent = body;
 * @mutate supabase/functions/declutter-ai-reply/reply.ts | Write the reply in the language the buyer's question is written in | Write the reply
 * @mutate supabase/functions/declutter-ai-draft/index.ts |     `${ITEM_SYSTEM_PROMPT}${draftLanguageRule(body.lang)}`, |     ITEM_SYSTEM_PROMPT,
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "../helpers/blankNonCode";
import { draftLanguageRule, SPANISH_DRAFT_RULE } from "../../../supabase/functions/declutter-ai-draft/draftLanguage";
import { REPLY_SYSTEM_PROMPT } from "../../../supabase/functions/declutter-ai-reply/reply";

const ROOT = join(__dirname, "../../..");
const src = (p: string) => blankComments(readFileSync(join(ROOT, p), "utf8"));

describe("FTUD-159: AI words in the member's language", () => {
  it("a Spanish seller's draft asks for Spanish, an English one is unchanged", () => {
    expect(draftLanguageRule("es")).toContain("Spanish");
    expect(draftLanguageRule("es")).toContain("usted");
    expect(draftLanguageRule("en")).toBe("");
    expect(draftLanguageRule(undefined)).toBe("");
    expect(SPANISH_DRAFT_RULE).toMatch(/Keep the category, size/);
  });

  it("every seller draft prompt carries the rule; the banned-item check and shop items do not", () => {
    const edge = src("supabase/functions/declutter-ai-draft/index.ts");
    // 3 since DEC-329 (12-12) retired the room-scan prompt: the photo draft, the single-item draft and the many-items sort.
    expect(edge.match(/draftLanguageRule\(body\??\.lang\)/g)?.length).toBe(3);
    expect(edge).toContain('shopItem ? SHOP_ITEM_SYSTEM_PROMPT : mode === "check" ? ITEM_SYSTEM_PROMPT : `${ITEM_SYSTEM_PROMPT}${draftLanguageRule(body?.lang)}`');
    expect(edge).toContain("`${ITEM_SYSTEM_PROMPT}${draftLanguageRule(body.lang)}`,\n    \"Draft the listing for this item.\"");
  });

  it("the app sends its language with every draft call", () => {
    expect(src("src/lib/declutter/api.ts")).toMatch(/const sent = getLang\(\) === "es" \? \{ \.\.\.body, lang: "es" \} : body;\s*const \{ data, error \} = await supabase\.functions\.invoke\("declutter-ai-draft", \{ body: sent/);
  });

  it("the suggested reply answers in the buyer's language", () => {
    expect(REPLY_SYSTEM_PROMPT).toContain("Write the reply in the language the buyer's question is written in");
    expect(REPLY_SYSTEM_PROMPT).toContain("using usted");
  });
});
