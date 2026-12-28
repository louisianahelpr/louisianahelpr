/**
 * SEQ-02 (security audit 12-27): which address gets which email-change link.
 *
 * Supabase's Send Email Hook names these fields the wrong way round, "due to backward compatibility" (its own guide,
 * "Email change behavior and token hash mapping"):
 *   token_hash      belongs to the NEW address (user.new_email)
 *   token_hash_new  belongs to the CURRENT address (user.email); present only while Secure Email Change is on
 * The hook used to mail token_hash to user.email, so the new address never got a link, and a tap in the old mailbox
 * confirmed an address nobody had proved.
 *
 * Zero imports: the hook (Deno) and a vitest both load it. Guard: src/test/emailChangeLinks.test.ts.
 */
interface EmailChangeSend {
  to: string;
  /** The one-time token this address, and only this one, may use. */
  tokenHash: string;
}

/**
 * What one hook call owes.
 *   send     mail each link to its own address
 *   refuse   the member has an address and Supabase made no link for it: "Secure Email Change" is off. The link for the
 *            new address would then finish the change alone, so a mistyped address would sign a stranger in as the
 *            member. No link goes out; the current address is told, and so are we.
 *   invalid  the payload names no new address, or has no link for it
 */
export type EmailChangePlan = { kind: "send"; sends: EmailChangeSend[] } | { kind: "refuse" } | { kind: "invalid" };

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Every kind of email_action_type that is an email change. */
export const isEmailChange = (type: string): boolean => /^email_change(_current|_new)?$/.test(type);

/** A login with no address of its own (Apple or Google with none shared, or phone only) has nobody else to ask. */
export function planEmailChange(
  user: { email?: unknown; new_email?: unknown },
  data: { token_hash?: unknown; token_hash_new?: unknown; new_email?: unknown },
): EmailChangePlan {
  const current = text(user.email);
  const next = text(user.new_email) || text(data.new_email);
  const forNew = text(data.token_hash);
  const forCurrent = text(data.token_hash_new);
  if (!next || !forNew || next.toLowerCase() === current.toLowerCase()) return { kind: "invalid" };
  if (!current) return { kind: "send", sends: [{ to: next, tokenHash: forNew }] };
  if (!forCurrent) return { kind: "refuse" };
  return { kind: "send", sends: [{ to: next, tokenHash: forNew }, { to: current, tokenHash: forCurrent }] };
}
