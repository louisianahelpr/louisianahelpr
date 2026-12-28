/**
 * SET-06, SET-07, SET-08, SET-12, SET-14, SET-15 (settings audit 12-27): a notification switch does what it says on every
 * channel. What is really sent is proved in PGlite (src/test/pglite/set08NoticeSwitchesAgree.pglite.mjs;
 * NEW_MIGRATION=skip shows it red). This guard holds the newest definitions and the page's words to it.
 *
 * @mutate supabase/migrations/20261228053333_notice_switches_agree.sql |     pref_col := public.notification_pref_column(NEW.type, NEW.title); |     pref_col := NULL;
 * @mutate supabase/migrations/20261228053333_notice_switches_agree.sql |         v_pref_col := public.notification_pref_column(n.type, n.title); |         v_pref_col := NULL;
 * @mutate supabase/migrations/20261228053333_notice_switches_agree.sql |       'Your crew comes tomorrow') THEN 'job_updates' |       'Nobody gets this') THEN 'job_updates'
 * @mutate supabase/migrations/20261228053333_notice_switches_agree.sql |     ('payout_money', 'Add your bank to get paid'), |     ('payout_money', 'Finish payout setup to get paid'),
 * @mutate supabase/migrations/20261228053333_notice_switches_agree.sql | add your bank', 'Right after | set up payouts', 'Right after
 * @mutate supabase/migrations/20261228053333_notice_switches_agree.sql |          'Dispute decided', 'job_updates', |          'Dispute decided', 'system_alerts',
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { noticeEmailBranches, sqlLits } from "@/test/helpers/noticeEmailList";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";
import { rows } from "@/components/notificationPreferences/constants";
import { payoutSetupReminderCopy } from "../../supabase/functions/_shared/payoutSetupReminder";
import { NOTIFICATION_TYPE_MAP } from "../../supabase/functions/_shared/notificationTypes";

const DIR = "supabase/migrations";
const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
const defs = effectiveDefs(DIR);
const body = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const words = enNotifPrefs as Record<string, string>;

/** job_reminder_types as the migrations leave it: every seeded row, then every later UPDATE of its words. */
function reminderRows() {
  const out = new Map<string, { label: string; description: string; alwaysOn: boolean; type: string; title: string; like: string | null }>();
  for (const f of files) {
    const sql = blankSqlComments(readFileSync(`${DIR}/${f}`, "utf8"));
    if (!sql.includes("job_reminder_types")) continue;
    for (const ins of sql.matchAll(/INSERT INTO public\.job_reminder_types(?:\s+AS t)?\s*\(([^)]*)\)\s*VALUES([\s\S]*?)(?:ON CONFLICT|;\s*\n)/gi)) {
      const cols = ins[1].split(",").map((c) => c.trim());
      for (const row of ins[2].matchAll(/\(\s*((?:'(?:[^']|'')*'|true|false|NULL|\d+)(?:\s*,\s*(?:'(?:[^']|'')*'|true|false|NULL|\d+))*)\s*\)/gi)) {
        const vals = [...row[1].matchAll(/'((?:[^']|'')*)'|true|false|NULL|\d+/gi)].map((v) => (v[1] !== undefined ? v[1].replace(/''/g, "'") : v[0]));
        const at = (c: string) => vals[cols.indexOf(c)];
        out.set(at("kind"), { label: at("label"), description: at("description"), alwaysOn: /true/i.test(at("always_on")), type: at("match_type"), title: at("match_title"), like: /^null$/i.test(at("match_message_like") ?? "null") ? null : at("match_message_like") });
      }
    }
    for (const up of sql.matchAll(/UPDATE public\.job_reminder_types\s+SET (description|match_type) = '((?:[^']|'')*)'\s+WHERE kind = '(\w+)'/gi)) {
      const cur = out.get(up[3]);
      if (cur) out.set(up[3], { ...cur, [up[1] === "description" ? "description" : "type"]: up[2].replace(/''/g, "'") });
    }
    for (const up of sql.matchAll(/UPDATE public\.job_reminder_types t\s+SET match_title = v\.match_title\s+FROM \(VALUES([\s\S]*?)\)\s*AS v\(kind, match_title\)/gi)) {
      const pairs = sqlLits(up[1]);
      for (let i = 0; i < pairs.length; i += 2) {
        const cur = out.get(pairs[i]);
        if (cur) out.set(pairs[i], { ...cur, title: pairs[i + 1] });
      }
    }
    for (const up of sql.matchAll(/UPDATE public\.job_reminder_types t[\s\S]*?VALUES([\s\S]*?)\)\s*AS v\(kind, label, description\)/gi)) {
      for (const row of up[1].matchAll(/\('((?:[^']|'')*)',\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)'\)/g)) {
        const [kind, label, description] = row.slice(1).map((v) => v.replace(/''/g, "'"));
        const cur = out.get(kind);
        if (cur) out.set(kind, { ...cur, label, description });
      }
    }
  }
  return out;
}

describe("one answer to 'which switch is this notice under?'", () => {
  it("push and texts both ask notification_pref_column, by title", () => {
    expect(body("fan_out_push_on_notification")).toContain("pref_col := public.notification_pref_column(NEW.type, NEW.title);");
    expect(body("sms_claim_due")).toContain("v_pref_col := public.notification_pref_column(n.type, n.title);");
  });

  it("a title filed under another push switch is emailed under that switch's email twin", () => {
    const sql = blankSqlComments(readFileSync(`${DIR}/20261228053333_notice_switches_agree.sql`, "utf8"));
    const branches = noticeEmailBranches(defs);
    const matcher = blankSqlComments(defs.get("jobs_notice_email_type")?.stmt ?? "");
    let checked = 0;
    for (const up of sql.matchAll(/jsonb_build_object\(([\s\S]*?)\)\s*WHERE type/g)) {
      const pairs = sqlLits(up[1]);
      for (let i = 0; i < pairs.length; i += 2) {
        const [title, col] = [pairs[i], pairs[i + 1]];
        if (col === "saved_helper_availability") continue; // never emailed
        const sample = title.replace(/%/g, "Sam");
        expect(branches.some((b) => b.titles.includes(sample) || b.likes.some((re) => re.test(sample))), title).toBe(true);
        const then = new RegExp(`${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/'/g, "''")}'[\\s\\S]*?THEN ([\\s\\S]*?)\\n`).exec(matcher)?.[1] ?? "";
        expect(then, title).toContain(`'${col}'`);
        expect(NOTIFICATION_TYPE_MAP[col].prefCol).toBe(`email_${col}`);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(6);
  });
});

describe("job reminders: the table, the page and the emails", () => {
  const reminders = reminderRows();
  it("SET-12: every row's words are the page's words, so the Spanish shows", () => {
    expect(reminders.size).toBeGreaterThan(15);
    for (const [kind, r] of reminders) {
      expect(r.label, kind).toBe(words[`np.jr.l.${kind}`]);
      expect(r.description, kind).toBe(words[`np.jr.d.${kind}`]);
      expect((esNotifPrefs as Record<string, string>)[`np.jr.l.${kind}`], kind).toBeTruthy();
      expect((esNotifPrefs as Record<string, string>)[`np.jr.d.${kind}`], kind).toBeTruthy();
    }
  });

  it("SET-07: every always-on reminder is emailed: from the list, or by the function that writes it", () => {
    const branches = noticeEmailBranches(defs);
    const always = [...reminders.values()].filter((r) => r.alwaysOn);
    expect(always.length).toBeGreaterThan(10);
    const payout = always.filter((r) => r.type === "financial_alerts");
    expect(payout.length).toBe(2);
    for (const r of always) {
      // These two functions write "We've asked support to step in" and email it themselves (set07OneEmailPerNotice).
      if (r.type === "financial_alerts" || r.title === "We've asked support to step in") continue;
      expect(branches.some((b) => b.types.includes(r.type) && b.titles.includes(r.title)), r.title).toBe(true);
    }
    expect(readFileSync("supabase/functions/payout-setup-reminders/index.ts", "utf8")).toContain("/functions/v1/send-notification-email");
  });
});

describe("SET-07: the payout reminders are matched by the words really sent", () => {
  it.each([["payout_hired", "hired"], ["payout_money", "money"], ["payout_followups", "day1"], ["payout_followups", "day3"], ["payout_followups", "day7"]] as const)("%s matches the %s notice", (kind, stage) => {
    const row = reminderRows().get(kind);
    const sent = payoutSetupReminderCopy(stage, "Mow my yard");
    expect(row?.title).toBe(sent.title);
    expect(row?.type).toBe("financial_alerts");
    if (row?.like) expect(sent.message.startsWith(row.like.replace(/%$/, "")), row.like).toBe(true);
  });
});

describe("SET-15: one answer about disputes", () => {
  const desc = (key: string) => rows.find((r) => r.key === key)?.description ?? "";
  it("they are under Changes to my jobs, and Account and safety alerts no longer claims them", () => {
    expect(desc("job_updates")).toMatch(/disputes/);
    expect(desc("system_alerts")).not.toMatch(/dispute/i);
    expect(words["np.d.system_alerts"]).not.toMatch(/dispute/i);
    expect((esNotifPrefs as Record<string, string>)["np.d.system_alerts"]).not.toMatch(/disputa/i);
    expect(words["np.footer.safety"]).toMatch(/Dispute.*Changes to my jobs/);
  });
});
