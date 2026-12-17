/**
 * Audit 12-1 Medium #47: in Spanish, the inbox's grouped notifications said "6 more on this job (6 unread)", the
 * image-preview toast said "Couldn't load image previews — your messages are intact." and the two-step dialogs
 * ("Turn on two-step?", "Verify and turn on", "Turn off two-step?", "Keep it on") were English, inside a Security
 * page round 1 marked translated. Each now reads the dictionary; English members read the old words.
 *
 * @mutate src/components/notificationPanel/JobFoldToggle.tsx |       ? t("notif.fold.moreUnread", { n: more.length, unread }) |       ? `${more.length} more on this job (${unread} unread)`
 * @mutate src/components/profile/TwoFactorCard.tsx |           title={t("sec.2fa.onTitle")} |           title="Turn on two-step?"
 * @mutate src/components/profile/TwoFactorCard.tsx |           title={t("sec.2fa.offTitle")} |           title="Turn off two-step?"
 * @mutate src/pages/messages/messagesData/loadConversations.ts |       toast.warning(wordInLang("cp.thumbsFailed", "Couldn't load image previews — your messages are intact.")); |       toast.warning("Couldn't load image previews — your messages are intact.");
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const mfa = vi.hoisted(() => ({
  verified: false,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: async () => ({
        data: { user: { id: "u1", factors: mfa.verified ? [{ id: "f1", status: "verified", factor_type: "totp" }] : [], identities: [] } },
        error: null,
      }),
      mfa: {
        listFactors: async () => ({
          data: { totp: mfa.verified ? [{ id: "f1", status: "verified", factor_type: "totp" }] : [], all: [] },
          error: null,
        }),
        enroll: async () => ({ data: { id: "f2", totp: { secret: "ABCDEF" } }, error: null }),
        unenroll: async () => ({ data: null, error: null }),
        challengeAndVerify: async () => ({ data: null, error: { message: "bad" } }),
      },
    },
  },
}));

import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enNotifications } from "@/lib/i18n/enNotifications";
import { esNotifications } from "@/lib/i18n/esNotifications";
import { enChatParts } from "@/lib/i18n/enChatParts";
import { esChatParts } from "@/lib/i18n/esChatParts";
import { JobFoldToggle } from "@/components/notificationPanel/JobFoldToggle";
import type { Notification } from "@/components/notificationPanel/types";
import { TwoFactorCard } from "@/components/profile/TwoFactorCard";
import { blankComments } from "@/test/helpers/blankNonCode";

const ROOT = resolve(__dirname, "..", "..");
const src = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));
const placeholders = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
const note = (read: boolean) => ({ id: Math.random().toString(), read }) as unknown as Notification;

const withQuery = (ui: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
);

describe("audit 12-1 #47: inbox fold, preview toast and two-step dialogs in Spanish", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
    mfa.verified = false;
  });

  const pairs: [string, Record<string, string>, Record<string, string>, RegExp, number][] = [
    ["two-step dialogs", enAccount, esAccount, /^sec\.2fa\./, 14],
    ["notification fold", enNotifications, esNotifications, /^notif\.fold\./, 2],
    ["preview toast", enChatParts, esChatParts, /^cp\.thumbsFailed$/, 0],
  ];
  for (const [name, en, esDict, prefix, floor] of pairs) {
    it(`${name}: every word has a Spanish twin with the same blanks`, () => {
      const keys = Object.keys(en).filter((k) => prefix.test(k));
      expect(keys.length).toBeGreaterThan(floor);
      for (const k of keys) {
        expect((es as Record<string, string>)[k], k).toBe(esDict[k]);
        expect(esDict[k], `${k} still English`).not.toBe(en[k]);
        expect(placeholders(esDict[k]), k).toEqual(placeholders(en[k]));
      }
    });
  }

  it("English: the fold line reads the old words", () => {
    render(<JobFoldToggle more={[note(false), note(true)]} open={false} onToggle={() => {}} />);
    expect(screen.getByText("Show 2 earlier updates (1 unread)")).toBeTruthy(); // V-286
  });

  it("Spanish: the fold line counts in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<JobFoldToggle more={[note(false), note(false), note(true)]} open={false} onToggle={() => {}} />);
    expect(screen.getByText("Ver 3 novedades anteriores (2 sin leer)")).toBeTruthy();
    cleanup();
    render(<JobFoldToggle more={[note(true)]} open={false} onToggle={() => {}} />);
    expect(screen.getByText("Ver 1 novedad anterior")).toBeTruthy();
  });

  it("Spanish: the turn-on dialog has no English left", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(withQuery(<TwoFactorCard />));
    fireEvent.click(await screen.findByRole("button", { name: esAccount["sec.turnOnAria"] }));
    expect(await screen.findByText(esAccount["sec.2fa.onTitle"])).toBeTruthy();
    expect(await screen.findByText(esAccount["sec.2fa.setupKeyHint"])).toBeTruthy();
    expect(screen.getByText(esAccount["sec.2fa.codeLabel"])).toBeTruthy();
    expect(screen.getByRole("button", { name: esAccount["sec.2fa.verifyOn"] })).toBeTruthy();
    expect(screen.getByRole("button", { name: esAccount["sec.2fa.cancel"] })).toBeTruthy();
    const text = document.body.textContent ?? "";
    for (const w of ["Turn on two-step?", "Verify and turn on", "6-digit code"]) expect(text).not.toContain(w);
    expect(text).not.toMatch(/\bCancel\b/);
  });

  it("Spanish: the turn-off dialog has no English left", async () => {
    mfa.verified = true;
    setLang("es");
    await ensureLangLoaded();
    render(withQuery(<TwoFactorCard />));
    fireEvent.click(await screen.findByRole("button", { name: esAccount["sec.turnOffAria"] }));
    expect(await screen.findByText(esAccount["sec.2fa.offTitle"])).toBeTruthy();
    expect(screen.getByText(esAccount["sec.2fa.enterCode"])).toBeTruthy();
    expect(screen.getByRole("button", { name: esAccount["sec.2fa.keepOn"] })).toBeTruthy();
    const text = document.body.textContent ?? "";
    for (const w of ["Turn off two-step?", "Keep it on", "Enter the code"]) expect(text).not.toContain(w);
  });

  it("the image-preview toast goes through the dictionary", () => {
    const load = src("src/pages/messages/messagesData/loadConversations.ts");
    expect(load).toContain('toast.warning(wordInLang("cp.thumbsFailed"');
    expect(load).not.toMatch(/toast\.warning\("Couldn't load image previews/);
  });
});
