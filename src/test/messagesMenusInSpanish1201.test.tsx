/**
 * Audit 12-1 Medium #53: in Spanish, the chat's blocked-message dialog ("Kept private for now", "Phone number
 * detected", the explanation, "Edit message"), the mute picker ("For 1 hour" … "Until I turn it back on"), the chat
 * menu's "Mute notifications…" / "Block user", and the inbox menu ("Any status", "Active", "Select messages",
 * "Pinned") were English. Each reads the dictionary now (enMessages/esMessages "msg.mt.*", "msg.vd.*", "msg.tab.*").
 * Not in this change: the Block dialog itself (BlockUserDialog, shared with #52's profile) and the Edit dialog's
 * Cancel.
 *
 * @mutate src/components/richMessageInput/ViolationDialog.tsx |   if (types.some((t) => t === "phone_number" \|\| t === "email")) return wordInLang("msg.vd.titleOn", "Let's keep it on Helpr"); |   if (types.some((t) => t === "phone_number" \|\| t === "email")) return "Let's keep it on Helpr";
 * @mutate src/components/messages/MuteSheet.tsx |                 {wordInLang(`msg.mt.${preset.id}`, preset.label)} |                 {preset.label}
 * @mutate src/lib/threadMutes.ts |   if (hours < 24) return wordInLang("msg.mt.forH", `Muted for ${hours}h`, { n: hours }); |   if (hours < 24) return `Muted for ${hours}h`;
 * FTU-0457 (12-09): the inbox menu's one filter is "Hired & working" ("msg.tab.hiredWorking"); "Any status" / "Active"
 * are not drawn any more.
 * @mutate src/components/messages/InboxMenus.tsx |             {wordInLang("msg.tab.hiredWorking", INBOX_TAB_LABEL.active)} |             {INBOX_TAB_LABEL.active}
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { ViolationDialog } from "@/components/richMessageInput/ViolationDialog";
import { MuteSheet } from "@/components/messages/MuteSheet";
import { snoozeRemainingLabel, SNOOZE_PRESETS } from "@/lib/threadMutes";
import { scanMessage } from "@/lib/messageScanner";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import type { Conversation } from "@/components/messages/types";

const src = (f: string) => blankComments(readFileSync(resolve(__dirname, "..", "..", f), "utf8"));
const ph = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
const convo = { isMuted: false, muteUntil: null } as unknown as Conversation;

describe("audit 12-1 #53: chat and inbox menus in Spanish", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
  });

  it("every new word has a Spanish twin with the same blanks", () => {
    const keys = Object.keys(enMessages).filter((k) => /^msg\.(mt|vd|tab)\.|^msg\.(blockUser|selectMessages|selectConversations|pinned)$/.test(k));
    expect(keys.length).toBeGreaterThan(30);
    for (const k of keys) {
      const w = (esMessages as Record<string, string>)[k];
      expect((es as Record<string, string>)[k], k).toBe(w);
      expect(w, `${k} still English`).not.toBe((enMessages as Record<string, string>)[k]);
      expect(ph(w), k).toEqual(ph((enMessages as Record<string, string>)[k]));
    }
    // Every preset and every scanner label has its key.
    for (const p of SNOOZE_PRESETS) expect(enMessages, p.id).toHaveProperty(`msg.mt.${p.id}`, p.label);
  });

  it("English: the blocked-message dialog reads the old words", () => {
    render(<ViolationDialog violations={scanMessage("call me at 337-555-0199")} onOpenChange={() => {}} />);
    expect(screen.getByText("Let's keep it on Helpr")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit message" })).toBeTruthy();
  });

  it("Spanish: the blocked-message dialog has no English left", async () => {
    setLang("es");
    await ensureLangLoaded();
    const found = scanMessage("text me 337-555-0199");
    expect(found.length).toBeGreaterThan(0);
    render(<ViolationDialog violations={found} onOpenChange={() => {}} />);
    expect(screen.getByText("Mantengámoslo en Helpr")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Editar el mensaje" })).toBeTruthy();
    const text = document.body.textContent ?? "";
    for (const w of ["detected", "wasn't sent", "Remove or reword", "Edit message", "can't be sent"]) expect(text, w).not.toContain(w);
  });

  it("Spanish: the mute picker and the remaining time", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<MuteSheet open onOpenChange={() => {}} convo={convo} onSnoozeMute={() => {}} onUnmute={() => {}} />);
    for (const w of ["Por 1 hora", "Por 8 horas", "Hasta mañana a las 8 a. m.", "Hasta que lo vuelva a activar"]) expect(screen.getByText(w)).toBeTruthy();
    expect(snoozeRemainingLabel(new Date(Date.now() + 3 * 3_600_000).toISOString())).toBe("Silenciado por 3 h");
  });

  it("the chat and inbox menu items go through the dictionary", () => {
    const header = src("src/components/messages/ChatHeader.tsx");
    expect(header).toContain('wordInLang("msg.mt.muteItem", "Mute notifications…")');
    expect(header).toContain('wordInLang("msg.blockUser", "Block user")');
    const menus = src("src/components/messages/InboxMenus.tsx");
    expect(menus).toContain('wordInLang("msg.selectConversations", "Select conversations")'); // FTU-0457
    expect(menus).toContain('wordInLang("msg.pinned", "Pinned")');
    expect(menus).toContain('wordInLang("msg.tab.hiredWorking", INBOX_TAB_LABEL.active)');
  });
});
