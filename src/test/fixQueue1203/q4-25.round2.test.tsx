/**
 * Fix queue 1203, packets Q4-25 + Q4-135, second round: the rest of the inbox, the no-show notice and the welcome
 * email's headings.
 *
 * V-258: chat titles were cut to about 15 letters in a 400px list ("SEED Trim two cr…"). The title's basis is 12rem, so
 * the status chip drops under it instead of eating it, and the list is 480px from 1400px.
 * FTU-0457: Archived was both the last inbox chip and an item in the filter menu. The chip stays; the menu says
 * "Select conversations" (it picks conversations) and Pinned.
 * FTU-0545: a Helpr's no-show warning said only that a warning exists. It says who reported it, what it means and
 * where to write, in the server's notice and the template alike (proof: src/test/pglite/noShowWarningWords.pglite.mjs).
 * FTU-0120: with no saved place the welcome email listed statewide jobs and the newest items under "near you"
 * headings, though sign-up step 2 had the member's ZIP. claim_welcome_emails now returns zip_code and parish
 * (20261204064055, proof: src/test/pglite/welcomeEmailsZipParish.pglite.mjs) and welcome-emails ranks both lists from
 * the centroid of the ZIP's parish (louisiana_zip_parishes), else the profile parish, never writing it back. Only a
 * member with no place at all gets "Just listed" / "Open jobs in Louisiana", and the empty line drops "near you".
 *
 * @mutate src/components/messages/ConversationRow.tsx | basis-[12rem] grow text-ds-15 | basis-[7.5rem] grow text-ds-15
 * @mutate src/pages/messages/useTwoPane.ts | "w-[360px] min-[1300px]:w-[420px] min-[1400px]:w-[480px]" | "w-[360px] min-[1300px]:w-[420px]"
 * @mutate src/components/messages/InboxMenus.tsx |           {wordInLang("msg.selectConversations", "Select conversations")} |           {wordInLang("msg.selectMessages", "Select messages")}
 * @mutate supabase/functions/_shared/notification-templates.ts | `The poster reported you didn't show up for "${jobTitle(f)}". | `You received a no-show warning for "${jobTitle(f)}".
 * @mutate supabase/functions/_shared/email-templates/welcome.tsx | heading={itemsNear ? copy.itemsHeading : copy.itemsHeadingFar} | heading={copy.itemsHeading}
 * @mutate supabase/functions/welcome-emails/index.ts |               itemsNear: at != null, | 
 * @mutate supabase/functions/welcome-emails/index.ts |               itemsNear: at != null, |               itemsNear: m.latitude != null && m.longitude != null,
 * @mutate supabase/functions/welcome-emails/index.ts |   return getParishCentroid(z ? zipParish.get(z) : null) ?? getParishCentroid(m.parish); |   return null;
 * @mutate supabase/functions/welcome-emails/index.ts |   return getParishCentroid(z ? zipParish.get(z) : null) ?? getParishCentroid(m.parish); |   return getParishCentroid(m.parish);
 * @mutate supabase/functions/welcome-emails/index.ts |           ...(at ? { p_lat: at.lat, p_lng: at.lng } : {}), |           ...(m.latitude != null ? { p_lat: m.latitude, p_lng: m.longitude } : {}),
 * @mutate supabase/functions/welcome-emails/index.ts |         if (zipErr) defects.push( |         if (false) defects.push(
 * @mutate supabase/functions/_shared/email-templates/welcome.tsx | {itemsNear ? copy.nothingNear : copy.nothingNearFar} | {copy.nothingNear}
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { ConversationRow } from "@/components/messages/ConversationRow";
import { MessageThreadSkeleton } from "@/components/ui/skeletons/MessageThreadSkeleton";
import type { Conversation } from "@/components/messages/types";
import { InboxOptionsMenu } from "@/components/messages/InboxMenus";
import { MESSAGES_LIST_PANE_CLASS } from "@/pages/messages/useTwoPane";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { NOTIFICATION_TEMPLATES } from "../../../supabase/functions/_shared/notification-templates";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";
import { WELCOME_COPY } from "../../../supabase/functions/_shared/welcomeEmail";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { emailRenders, resetEmailMocks } from "../edge/mocks/email";
import { PARISH_CENTROIDS } from "../../../supabase/functions/_shared/parishCentroids";
import { getParishCentroid } from "@/lib/parishCentroids";

afterEach(cleanup);

const src = (rel: string) => blankComments(readFileSync(resolve(__dirname, "../../..", rel), "utf8"));
const basisRem = (el: Element) => Number(/\bbasis-\[(\d+(?:\.\d+)?)rem\]/.exec(el.className.toString())?.[1] ?? 0);

describe("V-258: chat titles are not cut to 15 letters", () => {
  it("V-258: the title's basis holds about 24 letters, so the status chip drops under it, and the skeleton matches", () => {
    render(
      <ConversationRow
        convo={{
          otherUserId: "u-1",
          otherUserName: "Hallie H.",
          jobId: "j-1",
          jobTitle: "Trim two crepe myrtles in the front yard",
          jobStatus: "completed",
          lastMessage: "Thanks again",
          lastAt: "2026-10-28T15:00:00Z",
          unread: 0,
        } as unknown as Conversation}
        currentUserId="me"
        openConvo={() => {}}
      />,
    );
    const title = screen.getByTestId("row-title");
    // ~8px a letter at ds-15: 24 letters need about 192px (12rem); the old 7.5rem held about 15.
    expect(basisRem(title) * 16).toBeGreaterThanOrEqual(192);
    expect(screen.getByTestId("row-status-chip").parentElement).toBe(title.parentElement);
    cleanup();
    render(<MessageThreadSkeleton />);
    expect(basisRem(screen.getByTestId("skeleton-name"))).toBe(12);
  });

  it("V-258: the desktop list is 480px from 1400px (about 900px of chat sat empty beside a 400px list at 1440)", () => {
    expect(MESSAGES_LIST_PANE_CLASS.split(/\s+/)).toContain("min-[1400px]:w-[480px]");
  });
});

describe("FTU-0457: the inbox filter menu does not repeat the Archived chip", () => {
  it("FTU-0457: the menu holds Select conversations and Pinned, and no Archived", () => {
    render(<InboxOptionsMenu canSelect onSelect={() => {}} onPinned={() => {}} triggerClassName="" iconClassName="" />);
    const trigger = screen.getByRole("button");
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    const items = screen.getAllByRole("menuitem").map((e) => (e.textContent ?? "").trim());
    expect(items).toEqual(["Select conversations", "Pinned"]);
    expect(items).not.toContain("Archived");
  });

  it("FTU-0457: the new words are in both languages, and the Archived chip is still the inbox's last chip", () => {
    expect(enMessages["msg.selectConversations"]).toBe("Select conversations");
    expect(esMessages["msg.selectConversations"]).toBe("Seleccionar conversaciones");
    const sections = src("src/pages/messages/useMessageSections.tsx");
    expect(sections).toContain('{ value: "archived", label: t("msg.filterArchived") },');
  });
});

describe("FTU-0545: the no-show warning says what it means and how to answer", () => {
  const built = NOTIFICATION_TEMPLATES.no_show_reported.build({
    job: { id: "J", title: "Mow two lawns", status: "open" },
    senderRole: "poster",
    noShowAction: "warning",
  } as unknown as Parameters<typeof NOTIFICATION_TEMPLATES.no_show_reported.build>[0]);

  it("FTU-0545: the warning names the report, the next step on the ladder and the email", () => {
    expect(built?.message).toBe(
      'The poster reported you didn\'t show up for "Mow two lawns". This is a warning on your record. If a different poster reports a no-show too, your account is restricted for 7 days. If you were there, email admin@louisianahelpr.com and tell us what happened.',
    );
    expect(built?.type).toBe("job_updates");
    expect(built?.link).toBe("/profile?tab=warnings");
  });

  it("FTU-0545: the server's own notice (the newest report_helper_no_show) writes the same words", () => {
    const def = effectiveDefs("supabase/migrations").get("report_helper_no_show");
    expect(def?.file).toBe("20261204001500_no_show_warning_says_what_it_means.sql");
    const body = blankSqlComments(def?.stmt ?? "").replace(/\s+/g, " ");
    const [before, after] = built!.message.split("Mow two lawns");
    const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
    expect(body).toContain(`ELSE ${q(before)} || COALESCE(NULLIF(btrim(v_job_title), ''), 'your job') || ${q(after)} END`);
  });

  it("FTU-0545: the warning reads in Spanish too", () => {
    const es = noticeInSpanish(built!.message);
    expect(es).toContain('reportó que usted no llegó a "Mow two lawns"');
    expect(es).toContain("admin@louisianahelpr.com");
  });
});

describe("FTU-0120: the welcome email does not call statewide items near", () => {
  it("FTU-0120: with no place at all the items are headed Just listed and the empty line drops near you, in both languages", () => {
    for (const step of [1, 3] as const) {
      expect(WELCOME_COPY.en[step].itemsHeadingFar).toBe("Just listed");
      expect(WELCOME_COPY.es[step].itemsHeadingFar).toBe("Recién publicado");
      expect(WELCOME_COPY.en[step].itemsHeadingFar).not.toMatch(/near/i);
      expect(WELCOME_COPY.en[step].nothingNearFar).toBe("Nothing is listed yet. Post a job or list something, and neighbors will see it first.");
      expect(WELCOME_COPY.es[step].nothingNearFar).toBe("Todavía no hay nada publicado. Publica un trabajo o algo para vender, y tus vecinos lo verán primero.");
      expect(WELCOME_COPY.en[step].nothingNearFar).not.toMatch(/near/i);
      expect(WELCOME_COPY.es[step].nothingNearFar).not.toMatch(/cerca/i);
    }
    const tpl = src("supabase/functions/_shared/email-templates/welcome.tsx");
    expect(tpl).toContain("heading={itemsNear ? copy.itemsHeading : copy.itemsHeadingFar}");
    expect(tpl).toContain("{itemsNear ? copy.nothingNear : copy.nothingNearFar}");
  });

  it("FTU-0120: the app and the edge function read one parish centroid table", () => {
    expect(Object.keys(PARISH_CENTROIDS)).toHaveLength(64);
    expect(getParishCentroid("Orleans Parish")).toEqual(PARISH_CENTROIDS.Orleans);
  });

  it("FTU-0120: the newest claim_welcome_emails returns the sign-up zip_code and parish", () => {
    const def = effectiveDefs("supabase/migrations").get("claim_welcome_emails");
    expect(def?.file).toBe("20261204064055_welcome_emails_claim_returns_zip_parish.sql");
    const body = blankSqlComments(def?.stmt ?? "").replace(/\s+/g, " ");
    expect(body).toContain("latitude double precision, longitude double precision, zip_code text, parish text)");
    expect(body).toContain("SELECT due.uid, due.addr, due.name, due.lang, due.lat, due.lng, due.zip, due.par");
  });
});

describe("FTU-0120: welcome-emails ranks a ZIP-only member's lists from their parish", () => {
  const CRON = "cron-secret";
  type Render = { type: { name: string }; props: Record<string, unknown> };
  const ORLEANS = PARISH_CENTROIDS.Orleans;
  const LAFAYETTE = PARISH_CENTROIDS.Lafayette;
  // Newest first, as read: a Shreveport item, then a Lafayette one, then a New Orleans one.
  const ITEMS = [
    { id: "i-shv", seller_id: "s-1", title: "Shreveport desk", current_price_cents: 5000, area_label: "Shreveport", area_lat: 32.5, area_lng: -93.75 },
    { id: "i-laf", seller_id: "s-2", title: "Lafayette bike", current_price_cents: 1250, area_label: "Lafayette", area_lat: 30.22, area_lng: -92.02 },
    { id: "i-nola", seller_id: "s-3", title: "Mid-City rocker", current_price_cents: 4000, area_label: "Mid-City", area_lat: 29.97, area_lng: -90.09 },
  ];
  const JOBS = [{ id: "j-1", title: "Rake leaves", location: "New Orleans", parish: "Orleans", distance_band: "Under 5 mi" }];
  let members: Record<string, unknown>[] = [];

  async function run() {
    const fn = await loadEdgeFunction("welcome-emails");
    return fn.fetch(fn.request({ url: "https://edge.test/welcome-emails", headers: { Authorization: `Bearer ${CRON}` }, body: {} }));
  }
  const jobsCalls = () => (scenario.rpcCalls ?? []).filter((c) => c.name === "get_ranked_open_jobs").map((c) => c.args as Record<string, unknown>);
  const welcome = () => (emailRenders as Render[]).filter((e) => e.type.name === "WelcomeEmail").map((e) => e.props);
  const titles = (p: Record<string, unknown>) => (p.items as { title: string }[]).map((i) => i.title);

  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetEmailMocks();
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET: CRON });
    scenario.rpc.claim_welcome_emails = (a?: unknown) => ((a as { p_step: number }).p_step === 1 ? members : []);
    scenario.rpc.get_ranked_open_jobs = JOBS;
    scenario.rpc.enqueue_email = 1;
    scenario.reads.declutter_items = { rows: ITEMS };
    scenario.reads.test_accounts = { rows: [] };
    scenario.reads.jobs = { rows: [{ id: "j-1", customer_id: "p-1" }] };
    scenario.reads.louisiana_zip_parishes = { rows: [{ zip_code: "70119", parish: "Orleans" }] };
    scenario.writeSelectRows.welcome_email_sends = [{ user_id: "x" }];
    scenario.writeSelectRows.profiles = [{ user_id: "x" }];
  });
  afterEach(() => resetEnv());

  it("FTU-0120: a member with only a sign-up ZIP gets jobs and items ranked from the ZIP's parish, under the near headings", async () => {
    members = [{ user_id: "u-z", email: "nola@gmail.com", full_name: "Nia Batiste", language: "en", latitude: null, longitude: null, zip_code: "70119-1234", parish: null }];
    const res = await run();
    expect(res.status).toBe(200);
    const zipRead = scenario.readQueries.find((q) => q.table === "louisiana_zip_parishes");
    expect(zipRead?.filters).toContainEqual(expect.objectContaining({ op: "in", column: "zip_code", value: ["70119"] }));
    expect(jobsCalls()).toEqual([{ p_limit: 12, p_offset: 0, p_include_seed: false, p_lat: ORLEANS.lat, p_lng: ORLEANS.lng }]);
    const [p] = welcome();
    expect(titles(p)).toEqual(["Mid-City rocker", "Lafayette bike", "Shreveport desk"]);
    expect(p.itemsNear).toBe(true);
    expect(p.jobsNear).toBe(true);
    // Never written back: the only profile write is the last_drip_at stamp.
    expect(scenario.writes.filter((w) => w.table === "profiles").map((w) => Object.keys(w.payload as Record<string, unknown>))).toEqual([["last_drip_at"]]);
  });

  it("FTU-0120: a member with no ZIP but a profile parish is ranked from that parish", async () => {
    members = [{ user_id: "u-p", email: "acadiana@gmail.com", full_name: "Remy Guidry", language: "es", latitude: null, longitude: null, zip_code: null, parish: "Lafayette" }];
    await run();
    expect(scenario.readQueries.some((q) => q.table === "louisiana_zip_parishes")).toBe(false);
    expect(jobsCalls()[0]).toMatchObject({ p_lat: LAFAYETTE.lat, p_lng: LAFAYETTE.lng });
    const [p] = welcome();
    expect(titles(p)[0]).toBe("Lafayette bike");
    expect(p.itemsNear).toBe(true);
  });

  it("FTU-0120: a member with no place, no ZIP and no parish gets the far headings and the newest items", async () => {
    members = [{ user_id: "u-n", email: "nowhere@gmail.com", full_name: "Pat Doe", language: "en", latitude: null, longitude: null, zip_code: null, parish: null }];
    await run();
    expect(jobsCalls()).toEqual([{ p_limit: 12, p_offset: 0, p_include_seed: false }]);
    const [p] = welcome();
    expect(titles(p)).toEqual(["Shreveport desk", "Lafayette bike", "Mid-City rocker"]);
    expect(p.itemsNear).toBe(false);
    expect(p.jobsNear).toBe(false);
  });

  it("FTU-0120: a failed ZIP read is a defect, and the member falls back to their profile parish", async () => {
    members = [{ user_id: "u-z", email: "nola@gmail.com", full_name: "Nia Batiste", language: "en", latitude: null, longitude: null, zip_code: "70119", parish: "Lafayette" }];
    scenario.reads.louisiana_zip_parishes = { error: { message: "boom" } };
    const res = await run();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).toContain("ZIP parish read failed");
    expect(jobsCalls()[0]).toMatchObject({ p_lat: LAFAYETTE.lat, p_lng: LAFAYETTE.lng });
  });
});
