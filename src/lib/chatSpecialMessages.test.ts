/**
 * SEQ-04 (security audit 12-27): a chat message can no longer look like the app's own map link or photo and open, or
 * load, a site its sender chose.
 *
 * @mutate src/lib/chatSpecialMessages.ts |   if (!m \|\| Math.abs(Number(m[1])) > 90 \|\| Math.abs(Number(m[2])) > 180) return null; |   if (!m) return content.replace("📍 Location: ", "");
 * @mutate src/lib/chatSpecialMessages.ts |     if (url.origin !== new URL(storageOrigin).origin \|\| !url.pathname.startsWith("/storage/v1/object/")) return null; |
 * @mutate src/components/messages/MessageBubble.tsx |   const map = locationMapUrl(content); |   const map = content.startsWith("📍 Location: ") ? content.slice(13) : null;
 */
import { createElement as h } from "react";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { chatPhoto, locationMapUrl } from "./chatSpecialMessages";
import { MessageBubble } from "@/components/messages/MessageBubble";
import type { Conversation, Message } from "@/components/messages/types";

const OURS = new URL(import.meta.env.VITE_SUPABASE_URL as string).origin;
const FAKE = [
  "📍 Location: https://helpr-pay-login.example.net/verify",
  "📍 Location: https://maps.google.com.example.net/?q=30.1,-91.8",
  "📍 Location: https://maps.google.com/?q=30.1,-91.8&redirect=https://example.net",
  "📍 Location: javascript:alert(1)",
  "📍 Location: 30.1,-91.8 https://example.net",
  "📍 Location: 95.123456,-91.812345",
  "📷 https://example.net/x.png",
  "📷 http://example.net/x.png\nlook",
  `📷 ${OURS}.example.net/storage/v1/object/public/a.png`,
  `📷 ${OURS}/functions/v1/x`,
];
const bubble = (content: string) => render(h(MemoryRouter, null, h(MessageBubble, {
  m: { id: "m1", job_id: "j1", sender_id: "them", receiver_id: "me", read: true, created_at: "2026-12-28T12:00:00Z", content, attachment_url: null, attachment_mime: null, attachment_size: null, attachment_duration: null, reply_to_id: null } as unknown as Message,
  mine: false, showReadReceipt: false, activeConvo: {} as Conversation, retryMessage: vi.fn(), setLightboxPhoto: vi.fn(), onLongPress: vi.fn(),
} as unknown as Parameters<typeof MessageBubble>[0]))).container;

describe("only the app's own place and photo messages are drawn specially", () => {
  it.each(FAKE)("plain text: %s", (content) => {
    expect(locationMapUrl(content)).toBeNull();
    expect(chatPhoto(content)).toBeNull();
    const c = bubble(content);
    expect(c.querySelector("a[href], img[src*='example']")).toBeNull();
    expect(c.textContent).toContain(content.split("\n")[0]);
  });
  it("a real location opens the map at its two numbers, the older form too", () => {
    for (const content of ["📍 Location: 30.123456,-91.812345", "📍 Location: https://maps.google.com/?q=30.123456,-91.812345"]) {
      expect(bubble(content).querySelector("a")?.getAttribute("href")).toBe("https://maps.google.com/?q=30.123456,-91.812345");
    }
  });
  it("a photo from our own storage is drawn, with its caption", () => {
    const url = `${OURS}/storage/v1/object/public/chat/a.png`;
    expect(chatPhoto(`📷 ${url}\nBefore`)).toEqual({ url, caption: "Before" });
    expect(bubble(`📷 ${url}\nBefore`).querySelector("img")?.getAttribute("src")).toBe(url);
  });
  it("the server's patterns are these ones (PGlite proof: src/test/pglite/audit1227Security.pglite.mjs)", () => {
    const sql = readFileSync("supabase/migrations/20261228061000_refuse_fake_special_messages.sql", "utf8");
    const src = readFileSync("src/lib/chatSpecialMessages.ts", "utf8");
    expect(sql.length, "the real migration was read").toBeGreaterThan(1_000);
    const ts = /const LOCATION = \/(.*)\/u;/.exec(src)![1].replace(/\(\?:/g, "(").replace(/\\\//g, "/").replace(/\((-\?[^)]*)\)/g, "$1");
    expect(sql).toContain(`'${ts}'`);
    expect(sql).toContain("^📷 https://fncmgoasalhdgfwzhsqa\\.supabase\\.co/storage/v1/object/");
  });
});
