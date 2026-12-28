// @mutate src/data/templatesEs.ts |   const es = lang === "es" ? TEMPLATES_ES[template.id] : undefined; |   const es = undefined as { title: string } \| undefined;
// @mutate src/data/descriptionTipsEs.ts |   return lang === "es" ? DESCRIPTION_TIPS_ES[category] ?? english : english; |   return english;
/**
 * JPO-07 (audit 12-27): with Español on, every "Use a template" card and the "Tip:" under the description stayed in
 * English, and a template filled the form in English. Every template and every category's tips have Spanish now.
 */
import { describe, expect, it } from "vitest";
import { sampleJobs } from "@/data/sampleJobs";
import { seasonalJobs } from "@/data/seasonalJobs";
import { templateInLang } from "@/data/templatesEs";
import { DESCRIPTION_TIPS_ES, descriptionTips } from "@/data/descriptionTipsEs";
import { categoryTemplates } from "@/lib/postingTemplates";
import { TITLE_MAX } from "@/components/postjob/detailsSection/detailsSectionConstants";

const ALL = [...sampleJobs, ...seasonalJobs];

describe("JPO-07: job templates and tips in Spanish", () => {
  it("every template has its own Spanish title and description, and the title fits the field", () => {
    expect(ALL.length).toBeGreaterThan(15);
    for (const job of ALL) {
      const es = templateInLang(job, "es");
      expect(es.title, job.id).not.toBe(job.title);
      expect(es.description, job.id).not.toBe(job.description);
      expect(es.title.length, `${job.id}: ${es.title}`).toBeLessThanOrEqual(TITLE_MAX);
      expect(`${es.title} ${es.description}`, job.id).not.toMatch(/\$|precio|tarifa|—/i);
      expect(es.category).toBe(job.category);
      expect(templateInLang(job, "en")).toBe(job);
    }
  });

  it("every category's tips have a Spanish list of the same length", () => {
    const categories = Object.keys(categoryTemplates);
    expect(Object.keys(DESCRIPTION_TIPS_ES).sort()).toEqual([...categories].sort());
    for (const c of categories) {
      const english = categoryTemplates[c].checklist;
      expect(descriptionTips(c, english, "es"), c).toHaveLength(english.length);
      expect(descriptionTips(c, english, "es")[0], c).not.toBe(english[0]);
      expect(descriptionTips(c, english, "en")).toBe(english);
    }
  });
});
