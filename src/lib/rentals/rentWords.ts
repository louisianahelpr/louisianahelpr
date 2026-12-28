/**
 * The rent record's fixed choices and their English. Apart from rent.ts, which talks to the database: the dictionary
 * (src/lib/i18n/enHomesTables.ts) reads these words and must not bring the database client with it.
 */
export type RentFrequency = "weekly" | "biweekly" | "monthly";
export type PayMethod = "zelle" | "venmo" | "cashapp" | "cash" | "check" | "money_order";
export type PaymentMethod = PayMethod | "other";

export const RENT_FREQUENCIES: ReadonlyArray<{ value: RentFrequency; label: string }> = [
  { value: "monthly", label: "Every month" },
  { value: "biweekly", label: "Every 2 weeks" },
  { value: "weekly", label: "Every week" },
];

export const PAY_METHOD_LABEL: Record<PaymentMethod, string> = {
  zelle: "Zelle",
  venmo: "Venmo",
  cashapp: "Cash App",
  cash: "Cash",
  check: "Check",
  money_order: "Money order",
  other: "Other",
};

export const PAYMENT_STATUS_LABEL: Record<"reported" | "confirmed" | "declined" | "reversed", string> = {
  reported: "Waiting for the landlord",
  confirmed: "Received",
  declined: "Not received",
  reversed: "Taken back by the landlord",
};
