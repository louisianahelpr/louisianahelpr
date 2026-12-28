/**
 * Messages audit 2026-12-27, review N1: the person who was blocked reads the same closed-chat words, so those words may
 * never say there is a block. "Blocked." alone is for the person who tapped Block.
 *
 * @mutate src/lib/i18n/enChatParts.ts | "cp.ts.shut": "This chat is closed. | "cp.ts.shut": "This chat is closed because of a block.
 */
import { describe, expect, it } from "vitest";
import { enChatParts } from "@/lib/i18n/enChatParts";
import { esChatParts } from "@/lib/i18n/esChatParts";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";

const SEEN_BY_BOTH = ["cp.ts.shut", "cp.ot.shutBooked", "msg.blocked.other", "msg.shop.closedRead", "msg.notSentClosed"];

describe("a closed chat never tells the other person they were blocked", () => {
  it.each([["English", { ...enMessages, ...enChatParts }], ["Spanish", { ...esMessages, ...esChatParts }]])("%s", (_lang, words) => {
    for (const key of SEEN_BY_BOTH) {
      const said = (words as Record<string, string>)[key];
      expect(said, key).toBeTruthy();
      expect(said, key).not.toMatch(/block|bloque/i);
    }
  });
});
