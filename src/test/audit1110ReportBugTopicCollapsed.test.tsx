/**
 * Whole-app audit 11-10, Builder 2, F464 Settings > Report a bug: the page was titled Report a bug but opened on the
 * full support form with a seven-topic dropdown. Opened with ?topic=report the topic is now one line
 * ("Topic: Something's not working") with a "Not a bug? Change topic" button that brings the dropdown back; opened
 * any other way (no topic, another topic) the dropdown shows as before.
 *
 * @mutate src/components/support/SupportForm.tsx | useState(() => inTab && initialTopic === "report") | useState(false)
 * @mutate src/pages/info/support/SupportFormParts.tsx | onClick={onExpand} data-support-change-topic="" | data-support-change-topic=""
 * @mutate src/pages/info/support/SupportFormParts.tsx | <span aria-hidden className="text-muted-foreground"> · </span> |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";

describe("F464: Report a bug hides the topic dropdown behind Change", () => {
  it("collapses only for ?topic=report, shows the chosen topic, and the button restores the dropdown", () => {
    const form = blankComments(readFileSync("src/components/support/SupportForm.tsx", "utf8"));
    expect(form).toContain('const [topicCollapsed, setTopicCollapsed] = useState(() => inTab && initialTopic === "report");');
    expect(form).toContain("onExpand={() => setTopicCollapsed(false)}");
    const src = blankComments(readFileSync("src/pages/info/support/SupportFormParts.tsx", "utf8"));
    const start = src.indexOf("if (collapsed && selectedTopic) {");
    expect(start).toBeGreaterThan(0);
    const collapsed = src.slice(start, src.indexOf("</p>", start));
    expect(collapsed).toContain('data-support-topic-collapsed=""');
    expect(collapsed).toContain('{topicWords(selectedTopic, "label")}');
    // Design audit area 09 M6: "Topic: … · Change", Change a text link on the same line.
    expect(collapsed).toMatch(/onClick=\{onExpand\} data-support-change-topic="">\s*\{wordInLang\("acct\.help\.change", "Change"\)\}\s*<\/(?:button|InlineTextButton)>/);
    expect(collapsed).toContain('<span aria-hidden className="text-muted-foreground"> · </span>');
    // Otherwise the dropdown is drawn, not gone.
    expect(src.slice(start)).toMatch(/<SelectTrigger\s+id="support-topic"/);
  });
});
