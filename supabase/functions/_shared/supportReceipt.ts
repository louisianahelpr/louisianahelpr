/**
 * FTU-0585: the receipt a person gets after writing to support from /support. Fixed words only: nothing they typed
 * (name, subject, message) is ever echoed, so the public form cannot be used to send our mail with arbitrary text to
 * an arbitrary address. A guest is answered by email; a signed-in member in the app (owner 10-30).
 *
 * ZERO imports, so the edge harness and the app's tests read the real module.
 */
export interface SupportReceiptCopy {
  subject: string;
  preheader: string;
  heading: string;
  body: string[];
  footer: string;
}

export function supportReceiptCopy(signedIn: boolean): SupportReceiptCopy {
  return {
    subject: "We got your message",
    preheader: "Your message reached the Louisiana Helpr team.",
    heading: "We got your message",
    body: [
      "Thanks for writing to Louisiana Helpr. Your message reached our team, and a real person will read it.",
      signedIn
        ? "We'll answer in your Messages on Louisiana Helpr, and you'll get a notice when we do."
        : "We'll answer by email, to this address, from admin@louisianahelpr.com.",
      "You don't need to send it again.",
    ],
    footer: "If you didn't write to us, you can ignore this email.",
  };
}

/** email_send_log.template_name for the receipt. */
export const SUPPORT_RECEIPT_TEMPLATE = "support_receipt";
