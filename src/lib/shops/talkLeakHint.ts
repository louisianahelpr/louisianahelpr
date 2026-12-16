/**
 * SHO-394: the shop chat's live "this won't send" line. messageScanner's English labels are keys here (never shown);
 * the words come from msg.shop.leak*, the same lines shopsErrorMessage gives for the server's refusal after Send.
 */
import { scanMessage } from "@/lib/messageScanner";
import type { MsgKey } from "@/lib/i18n/en";
import { t as tr } from "@/lib/i18n/language";

/**
 * What the contact filter will refuse, said under the box while typing (messageScanner's label), in the same
 * words the refusal uses after Send (shopsErrorMessage maps the server's reason). The server stays the authority.
 */
const LEAK_KEYS: Readonly<Record<string, MsgKey>> = {
  "Phone number detected": "msg.shop.leakPhone",
  "Asking to call": "msg.shop.leakPhone",
  "Email address detected": "msg.shop.leakEmail",
  "Payment app mentioned": "msg.shop.leakPay",
  "Asking to pay outside Helpr": "msg.shop.leakPay",
  "Looks like contact info": "msg.shop.leakContact",
};
export function shopTalkLeakHint(draft: string): string | null {
  if (!draft.trim()) return null;
  const hit = scanMessage(draft)[0];
  if (!hit) return null;
  return tr(LEAK_KEYS[hit.label] ?? "msg.shop.leakContact");
}

