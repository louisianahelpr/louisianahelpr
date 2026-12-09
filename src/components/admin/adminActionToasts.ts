/**
 * FTU-1639 / FTU-1673: what an admin account action actually did, read from
 * the server's answer, so the dialog never closes in silence. Each server
 * branch reports whether the member's email queued (email_sent /
 * notice_email_sent); a false there means the admin has to tell them.
 */

export interface AdminEmailResult {
  email_sent?: boolean;
}

export interface FormalWarningResult extends AdminEmailResult {
  strike_number?: number;
  action_taken?: string;
}

export interface EmailChangeResult {
  notice_email_sent?: boolean;
  new_address_email_sent?: boolean;
}

const EMAIL_DIDNT_GO = "The email didn't go out, so tell them directly.";

function emailTail(r: AdminEmailResult | null | undefined): string {
  return r?.email_sent === false ? EMAIL_DIDNT_GO : "Email sent.";
}

export function formalWarningToast(r: FormalWarningResult | null | undefined): string {
  const n = r?.strike_number;
  let head: string;
  switch (r?.action_taken) {
    case "note":
      head = "Warning sent with no strike added.";
      break;
    case "final_warning":
      head = `Strike ${n ?? 2} recorded: the final warning banner is on.`;
      break;
    case "suspension":
      head = `Strike ${n ?? 3}: suspended for 7 days.`;
      break;
    default:
      head = n ? `Strike ${n} recorded.` : "Warning recorded.";
  }
  return `${head} ${emailTail(r)}`;
}

export function manualVerifyToast(r: AdminEmailResult | null | undefined): string {
  return `ID marked verified. ${emailTail(r)}`;
}

export function resetPasswordToast(r: AdminEmailResult | null | undefined, email: string | null | undefined): string {
  if (r?.email_sent === false) return "Reset link made, but the email didn't go out, so tell them directly.";
  return email ? `Reset link emailed to ${email}.` : "Reset link emailed.";
}

export function emailChangeToast(r: EmailChangeResult | null | undefined): string {
  const told = r?.notice_email_sent === false
    ? "The old address couldn't be told, so tell them directly."
    : "The old address was told.";
  const fresh = r?.new_address_email_sent === false ? " The new address didn't get its notice." : "";
  return `Sign-in email changed. ${told}${fresh}`;
}

export function banLiftedToast(name: string | null | undefined, notified: boolean): string {
  const who = name?.trim() || "The member";
  return notified
    ? `Ban lifted. ${who} was told.`
    : `Ban lifted, but ${name?.trim() || "the member"} couldn't be notified. Tell them directly.`;
}
