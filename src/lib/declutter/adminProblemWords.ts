import { decideByWords } from "@/lib/declutter/decideBy";

/**
 * DEC-596: one way to write a time on the admin Problems card, its case view, the chat and the refund block: Louisiana
 * time, no seconds, the same shape as "Decide by Tue 12/3, 4 PM" ("Thu 12/3, 4:05 PM"). It used to be the device's own
 * toLocaleString, with seconds and the admin's time zone. FTUD-294: it ends in "CT" so an admin away from Louisiana
 * knows which clock it is.
 */
export function problemWhen(iso: string | null | undefined): string | null {
  return iso ? `${decideByWords(iso)} CT` : null;
}

/** DEC-596: the order as members see a case, "HLP-3F2A9C1D" (the first 8 letters and numbers of its id, upper case). */
export function orderCode(orderId: string): string {
  return `HLP-${orderId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}
