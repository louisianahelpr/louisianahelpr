/**
 * Fix queue 12-03, packet Q3-41: sign-up and email-change emails name Louisiana Helpr and say what it is for
 * (FTU-0564, FTU-0559), the link is printed as text under the button (FTU-0027), the empty Coming up offers
 * Declutter too (FTU-0100), and a new member's Home explains hiring and paying (FTU-1715, already on the train).
 *
 * @mutate supabase/functions/_shared/email-templates/authEmailWords.ts |     email_change: 'Confirm your new email for Louisiana Helpr', |     email_change: 'Confirm your new email',
 * @mutate supabase/functions/_shared/email-templates/authEmailWords.ts |     body: 'Thanks for joining Louisiana Helpr, where neighbors hire help, find work, and buy and sell. Tap |     body: 'Tap
 * @mutate supabase/functions/_shared/email-templates/signup.tsx |       <Text className="e-text" style={text}>{w.canDoSell}</Text> | {null}
 * @mutate supabase/functions/_shared/email-templates/recovery.tsx | >{w.backup} {confirmationUrl}</Text> | >{w.backup}</Text>
 * @mutate src/pages/home/homeDashboard/ComingUpCta.tsx |       {sell && ( |       {false && (
 * @mutate src/pages/home/HomeDashboard.tsx | <extras.ComingUpCta sell={sellOpen} jobs={jobsOpen} /> | <extras.ComingUpCta jobs={jobsOpen} />
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |   if (opts.emails) out.push("emails"); |
 * @mutate src/pages/home/homeDashboard/emailsOptIn.ts | .update({ marketing_consent: true }) | .update({})
 * @mutate src/pages/home/HomeDashboard.tsx | emailsOff={!!profile && profile.marketing_consent !== true} |
 * @mutate src/pages/home/homeDashboard/emailsOptIn.ts | export const EMAILS_ON_PATCH = { email_promotions: true, email_enabled: true } as const; | export const EMAILS_ON_PATCH = {} as const;
 * @mutate src/pages/home/homeDashboard/emailsOptIn.ts |   if (!prefs.data \|\| prefs.data.length === 0) throw new Error("emails_opt_in_prefs_not_saved"); |
 * @mutate src/components/dashboard/applyConfirmDialog/ApplyBody.tsx |     setApplyMessage(saved \|\| template \|\| ""); |     if (!applyMessage) setApplyMessage(saved \|\| template \|\| "");
 *
 * FTU-0107: Get started offers "Email me jobs and items near me" to a member who never opted in (Apple/Google sign-ups
 * never see sign-up's box); one tap sets profiles.marketing_consent and records the opt-in.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";
import { enHome } from "@/lib/i18n/enHome";
import { esHome } from "@/lib/i18n/esHome";
import {
  AUTH_EMAIL_SUBJECTS,
  RECOVERY_WORDS,
  SIGNUP_WORDS,
} from "../../../supabase/functions/_shared/email-templates/authEmailWords";

vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({
    underAge: false,
    explain: vi.fn(),
    gate: (_kind: string, go: () => void) => () => go(),
    gatedProps: () => ({}),
  }),
}));

// FTU-0107: a Supabase stand-in that records every write.
const db = vi.hoisted(() => ({
  writes: [] as Array<{ table: string; op: string; value: unknown }>,
  legalRows: [] as Array<{ terms_version: string; privacy_version: string }>,
  profileUpdateRows: [{ user_id: "u1" }] as unknown[],
  prefsUpsertRows: [{ user_id: "u1" }] as unknown[],
}));
vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string): Record<string, unknown> => {
    let op = "select";
    const c: Record<string, unknown> = {};
    for (const k of ["eq", "neq", "in", "order", "limit", "or", "is", "not"]) c[k] = () => c;
    c.select = () => c;
    c.update = (value: unknown) => { op = "update"; db.writes.push({ table, op, value }); return c; };
    c.upsert = (value: unknown) => { op = "upsert"; db.writes.push({ table, op, value }); return c; };
    c.insert = (value: unknown) => { op = "insert"; db.writes.push({ table, op, value }); return Promise.resolve({ data: null, error: null }); };
    c.maybeSingle = () => Promise.resolve({ data: table === "legal_acceptances" ? db.legalRows[0] ?? null : null, error: null });
    c.then = (ok: (v: unknown) => unknown) =>
      Promise.resolve(
        op === "update" ? { data: db.profileUpdateRows, error: null }
        : op === "upsert" ? { data: db.prefsUpsertRows, error: null }
        : { data: [], count: 0, error: null, status: 200 },
      ).then(ok);
    return c;
  };
  return { supabase: { from: (t: string) => chain(t), rpc: () => Promise.resolve({ data: [], error: null }) } };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/errorLogger", async (orig) => ({ ...(await orig<Record<string, unknown>>()), report: vi.fn() }));

import { ComingUpCta } from "@/pages/home/homeDashboard/ComingUpCta";
import { GetStartedGuide, guideSteps } from "@/pages/home/homeDashboard/GetStartedGuide";
import { optInToEmails } from "@/pages/home/homeDashboard/emailsOptIn";
import { enNewMember } from "@/lib/i18n/enNewMember";
import { esNewMember } from "@/lib/i18n/esNewMember";

const ROOT = resolve(__dirname, "..", "..", "..");
const code = (rel: string) => blankComments(readFileSync(resolve(ROOT, rel), "utf8"));
const TPL = "supabase/functions/_shared/email-templates/";

describe("Q3-41 account emails", () => {
  it("FTU-0564: the email-change subjects name Louisiana Helpr, English and Spanish", () => {
    for (const lang of ["en", "es"] as const) {
      for (const type of ["signup", "email_change", "email_change_new", "email_change_current"]) {
        expect(AUTH_EMAIL_SUBJECTS[lang][type], `${lang} ${type}`).toContain("Louisiana Helpr");
      }
    }
    expect(AUTH_EMAIL_SUBJECTS.en.email_change).toBe("Confirm your new email for Louisiana Helpr");
    expect(AUTH_EMAIL_SUBJECTS.en.email_change_current).toBe("Louisiana Helpr: email change requested");
    expect(AUTH_EMAIL_SUBJECTS.es.email_change_new).toBe("Confirme su nuevo correo de Louisiana Helpr");
  });

  it("FTU-0564: the sign-up email says what Louisiana Helpr is before the tap", () => {
    expect(SIGNUP_WORDS.en.body).toMatch(/^Thanks for joining Louisiana Helpr, where neighbors hire help, find work, and buy and sell\. Tap/);
    expect(SIGNUP_WORDS.es.body).toMatch(/^Gracias por unirse a Louisiana Helpr, donde los vecinos contratan ayuda/);
  });

  it("FTU-0559: every sign-up email lists what you can do first: hire, work, sell", () => {
    expect(SIGNUP_WORDS.en.canDoTitle).toBe("What you can do");
    expect(SIGNUP_WORDS.en.canDoHire).toMatch(/^Need a hand\? Post a job/);
    expect(SIGNUP_WORDS.en.canDoWork).toMatch(/^Want work\? Browse jobs near you and apply/);
    expect(SIGNUP_WORDS.en.canDoSell).toMatch(/^Got stuff to sell\? List it on Declutter/);
    for (const k of ["canDoTitle", "canDoHire", "canDoWork", "canDoSell"] as const) {
      expect(SIGNUP_WORDS.es[k].length, k).toBeGreaterThan(10);
      expect(SIGNUP_WORDS.es[k], `${k} in Spanish`).not.toBe(SIGNUP_WORDS.en[k]);
      // Copy rules: no em dashes.
      expect(SIGNUP_WORDS.en[k]).not.toContain("—");
    }
    const src = code(TPL + "signup.tsx");
    const button = src.indexOf("<BrandButton href={confirmationUrl}");
    const list = ["{w.canDoTitle}", "{w.canDoHire}", "{w.canDoWork}", "{w.canDoSell}"].map((s) => src.indexOf(s));
    expect(button, "inventory floor: found the button").toBeGreaterThan(100);
    for (const at of list) expect(at).toBeGreaterThan(button);
    expect(list).toEqual([...list].sort((a, b) => a - b));
    expect(list[3]).toBeLessThan(src.indexOf("{w.idNote}"));
  });

  it("FTU-0027: the sign-up and reset emails print the link as text under the button", () => {
    expect(SIGNUP_WORDS.en.backup).toBe("Button not working? Copy this link into your browser:");
    expect(RECOVERY_WORDS.en.backup).toBe(SIGNUP_WORDS.en.backup);
    expect(SIGNUP_WORDS.es.backup).toMatch(/^¿El botón no funciona\?/);
    for (const file of ["signup.tsx", "recovery.tsx"]) {
      const src = code(TPL + file);
      const button = src.indexOf("<BrandButton href={confirmationUrl}");
      const backup = src.indexOf(">{w.backup} {confirmationUrl}</Text>");
      expect(button, file).toBeGreaterThan(100);
      expect(backup, file).toBeGreaterThan(button);
    }
  });
});

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}
const draw = (sell?: boolean) =>
  render(
    <MemoryRouter initialEntries={["/home"]}>
      <Routes><Route path="*" element={<><ComingUpCta sell={sell} /><Where /></>} /></Routes>
    </MemoryRouter>,
  );

describe("Q3-41 Home", () => {
  afterEach(cleanup);

  it("FTU-0100: the empty Coming up says scheduled, and offers Sell an item when Declutter is open", () => {
    expect(enHome["home.nothingYet"]).toBe("Nothing scheduled yet.");
    expect(esHome["home.nothingYet"]).toBe("Todavía no hay nada programado.");
    expect(esHome["home.cu.sellItem"]).toBe("Vender algo");
    draw(true);
    const labels = [...document.querySelectorAll("[data-coming-up-cta] button")].map((b) => b.textContent);
    expect(labels).toEqual(["Post a job", "Find work", "Sell an item"]);
    fireEvent.click(screen.getByText("Sell an item"));
    expect(screen.getByTestId("where").textContent).toBe("/declutter/sell");
    cleanup();
    // Declutter closed: only the job buttons.
    draw(false);
    expect([...document.querySelectorAll("[data-coming-up-cta] button")].map((b) => b.textContent)).toEqual(["Post a job", "Find work"]);
    // Home passes whether Declutter is open.
    expect(code("src/pages/home/HomeDashboard.tsx")).toContain("<extras.ComingUpCta sell={sellOpen} jobs={jobsOpen} />");
  });

  it("FTU-1715: a new member's Home explains hiring and paying in place of the empty cards (already on the train)", () => {
    const home = code("src/pages/home/HomeDashboard.tsx");
    // A new member with nothing to do gets NewMemberHome (Get started) where "You're all caught up" would be.
    expect(home).toMatch(/\{welcome \? <NewMemberHome [^>]*\/> : \(/);
    expect(home).toContain("welcome && summary.upcoming.length === 0 ? null :");
    // ...and the How paying works card, for both sides.
    const first = code("src/pages/home/homeDashboard/FirstJobHome.tsx");
    expect(first).toContain('{tr("home.fj.howPays")}');
    expect(first).toContain('{tr("home.fj.hireBody")}');
    expect(enHome["home.fj.hireBody"]).toMatch(/only charged when you hire/);
    expect(enHome["home.fj.hireBody"]).toMatch(/held until you approve the work/);
  });
});

function wrapGuide(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/home"]}>
        <Routes><Route path="*" element={<>{children}<Where /></>} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("Q3-41 email opt-in on Get started", () => {
  beforeEach(() => {
    db.writes = [];
    db.legalRows = [{ terms_version: "Sep 2026", privacy_version: "Sep 2026" }];
    db.profileUpdateRows = [{ user_id: "u1" }];
    localStorage.clear();
  });
  afterEach(cleanup);

  it("FTU-0107: a member who never opted in gets the email row; one tap turns consent on and the step ticks", async () => {
    expect(guideSteps([], true, false, false, { emails: true })).toContain("emails");
    expect(guideSteps([], true, false, false)).not.toContain("emails");
    expect(enNewMember["home.gs.emails"]).toBe("Email me jobs and items near me");
    expect(esNewMember["home.gs.emails"]).toBe("Envíenme por correo trabajos y cosas cerca de mí");
    for (const k of ["home.gs.emails", "home.gs.emailsSub", "home.gs.emailsOn", "home.gs.emailsFailed"] as const) {
      expect(enNewMember[k], k).not.toMatch(/—|!/);
      expect(esNewMember[k], k).not.toBe(enNewMember[k]);
    }
    render(wrapGuide(<GetStartedGuide userId="u1" fresh declutterOpen hasPhoto={false} alertsOff={false} emailsOff />));
    const card = await screen.findByTestId("get-started");
    const row = card.querySelector('[data-checklist-step="emails"]')!;
    expect(row, "the email row shows").toBeTruthy();
    expect(row.textContent).toContain("Email me jobs and items near me");
    expect(row.textContent).toContain("You can turn these off any time in Settings.");
    expect(row.hasAttribute("data-done")).toBe(false);
    await act(async () => { fireEvent.click(row); });
    await waitFor(() => expect(card.querySelector('[data-checklist-step="emails"]')!.hasAttribute("data-done")).toBe(true));
    expect(db.writes).toContainEqual({ table: "profiles", op: "update", value: { marketing_consent: true } });
    // Q3-41 review: the claims skip email_promotions false / email_enabled false, so the tap turns both on.
    expect(db.writes).toContainEqual({
      table: "notification_preferences",
      op: "upsert",
      value: { user_id: "u1", email_promotions: true, email_enabled: true },
    });
    // The opt-in is recorded with the member's OWN accepted versions, never the latest ones.
    expect(db.writes).toContainEqual({
      table: "legal_acceptances",
      op: "insert",
      value: { user_id: "u1", terms_version: "Sep 2026", privacy_version: "Sep 2026", marketing_opted_in: true },
    });
    // Home passes it from the profile.
    expect(code("src/pages/home/HomeDashboard.tsx")).toContain("emailsOff={!!profile && profile.marketing_consent !== true}");
  });

  it("FTU-0107: a member who already opted in has no email row; a refused write is an error, not a tick", async () => {
    render(wrapGuide(<GetStartedGuide userId="u1" fresh declutterOpen hasPhoto={false} alertsOff={false} />));
    const card = await screen.findByTestId("get-started");
    expect(card.querySelector('[data-checklist-step="emails"]')).toBeNull();
    // Zero rows updated (RLS refused it): throws, and no consent record is written.
    db.profileUpdateRows = [];
    await expect(optInToEmails("u1")).rejects.toThrow("emails_opt_in_not_saved");
    expect(db.writes.filter((w) => w.table === "legal_acceptances")).toEqual([]);
    // No earlier consent row: only the profile is written (nothing true to copy).
    db.profileUpdateRows = [{ user_id: "u1" }];
    db.legalRows = [];
    db.writes = [];
    await optInToEmails("u1");
    expect(db.writes.map((w) => w.table)).toEqual(["notification_preferences", "profiles"]);
  });

  it("FTU-0107: a member an unsubscribe link turned off (email_promotions false) is really turned back on by the tap", async () => {
    // An unsubscribe link sets marketing_consent AND email_promotions false, so Home still shows the row
    // (marketing_consent is not true). The tap must write Promotions and the Email master on, or
    // "You're on the list" would be false: the welcome and come-back claims skip an explicit false.
    db.writes = [];
    db.legalRows = [];
    await optInToEmails("u1");
    const prefs = db.writes.find((w) => w.table === "notification_preferences");
    expect(prefs, "the preferences write happens").toEqual({
      table: "notification_preferences",
      op: "upsert",
      value: { user_id: "u1", email_promotions: true, email_enabled: true },
    });
    // The preferences row refused (zero rows): an error, not a tick, and the profile is not touched.
    db.writes = [];
    db.prefsUpsertRows = [];
    await expect(optInToEmails("u1")).rejects.toThrow("emails_opt_in_prefs_not_saved");
    expect(db.writes.map((w) => w.table)).toEqual(["notification_preferences"]);
    db.prefsUpsertRows = [{ user_id: "u1" }];
    // The proof that both claims now read Promotions on as consent, with the explicit-off guards kept.
    for (const f of ["20261209141741_welcome_claim_promotions_on_is_consent.sql", "20261209141742_come_back_claim_promotions_on_is_consent.sql"]) {
      const sql = code(`supabase/migrations/${f}`);
      expect(sql, f).toMatch(/AND \(p\.marketing_consent IS TRUE\s+OR EXISTS \(SELECT 1 FROM public\.notification_preferences np_on\s+WHERE np_on\.user_id = p\.user_id AND np_on\.email_promotions IS TRUE\)\)/);
      expect(sql, f).toContain("AND (np.email_promotions IS FALSE OR np.email_enabled IS FALSE))");
    }
  });
});

describe("Q3-41 apply note per job", () => {
  it("FTU-0348: each job's apply form loads its own note, never the last job's (fixed by JOB-130; behaviour test in q1-15)", () => {
    const body = code("src/components/dashboard/applyConfirmDialog/ApplyBody.tsx");
    const at = body.indexOf('setApplyMessage(saved || template || "");');
    expect(at, "inventory floor: the per-job restore").toBeGreaterThan(100);
    // Replaced every time the job changes: no "keep what is already typed" guard in front of it.
    expect(body.slice(Math.max(0, at - 40), at)).not.toMatch(/if \(!?applyMessage/);
    expect(body).toMatch(/\}, \[open, draftKey, templateKey\]\);/);
  });
});
