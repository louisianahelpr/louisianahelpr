/**
 * What a refused message INSERT means, read from the error the server raised
 * (Q998).
 *
 * Before this, every refusal not explained by the thread-state checks in
 * sendHandlers fell into one bucket: "Message didn't go through — tap it to try
 * again" and a "Not Sent — Tap to Retry" bubble. For the send limit
 * (public.enforce_message_rate: 30 of the sender's own messages in one conversation, or 120 across all chats, in
 * a rolling hour; JOB-561, 20261217110750) that said nothing about why, and an immediate retry hits the same
 * limit. For the block, ban and unconfirmed-email triggers a retry can never
 * work at all.
 *
 * Each pattern below is the EXACT text a trigger on public.messages raises;
 * src/test/messageSendRefusalsClassified.test.ts reads every raising INSERT
 * trigger the migrations leave on messages and fails when one is neither
 * classified here nor explained as unreachable from the composer.
 */

import { t } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enMessages";

export type SendRefusalKind = "rate_limited" | "blocked" | "account_restricted" | "email_unconfirmed" | "fake_special";

export interface SendRefusal {
  kind: SendRefusalKind;
  /** True when the same send can succeed later (the bubble keeps tap-to-retry). */
  retryable: boolean;
  /** The toast shown when the send is refused (read with t() when classified). */
  toast: string;
}

/** Raised by public.enforce_message_rate (P0001). */
const RATE_LIMIT_RAISE = /You are sending messages too quickly/i;

const RULES: { kind: SendRefusalKind; match: (msg: string) => boolean; retryable: boolean; toastKey: MsgKey }[] = [
  { kind: "rate_limited", match: (m) => RATE_LIMIT_RAISE.test(m), retryable: true, toastKey: "msg.refuse.rate.toast" },
  // public.enforce_block_on_message_insert (42501).
  {
    kind: "blocked",
    match: (m) => /You can'?t message this user/i.test(m),
    retryable: false,
    toastKey: "msg.refuse.blocked.toast",
  },
  // public.enforce_ban_gate (42501, HINT names /account-banned).
  {
    kind: "account_restricted",
    match: (m) => /^\s*account_restricted\b/.test(m),
    retryable: false,
    toastKey: "msg.refuse.restricted.toast",
  },
  // public.refuse_unconfirmed_email_write (42501).
  {
    kind: "email_unconfirmed",
    match: (m) => /^\s*email_unconfirmed\b/.test(m),
    retryable: false,
    toastKey: "msg.refuse.email.toast",
  },
  // public.refuse_fake_special_message (P0001, SEQ-04): text that starts like the app's own place or photo message.
  {
    kind: "fake_special",
    match: (m) => /To share a place or a photo, use the buttons/i.test(m),
    retryable: false,
    toastKey: "msg.refuse.special.toast",
  },
];

/** The bubble's "Not sent" line for a classified refusal. Getters, so each read uses the language the member has on now. */
export const REFUSAL_BUBBLE_LABEL: Record<SendRefusalKind, string> = {
  get rate_limited() { return t("msg.refuse.rate.bubble"); },
  get blocked() { return t("msg.refuse.blocked.bubble"); },
  get account_restricted() { return t("msg.refuse.restricted.bubble"); },
  get email_unconfirmed() { return t("msg.refuse.email.bubble"); },
  get fake_special() { return t("msg.refuse.special.bubble"); },
};

export function classifySendRefusal(error: { code?: string; message?: string } | null | undefined): SendRefusal | null {
  const msg = error?.message ?? "";
  if (!msg) return null;
  for (const r of RULES) {
    if (r.match(msg)) return { kind: r.kind, retryable: r.retryable, toast: t(r.toastKey) };
  }
  return null;
}
