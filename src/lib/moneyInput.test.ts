/**
 * DSE-15: one shared reading of a typed price, comma or point, wherever money is typed.
 * @mutate src/lib/moneyInput.ts |   const m = /^([\d.,]*)([.,])(\d{1,2})$/.exec(s); |   const m = /^([\d.,]*)([.])(\d{1,2})$/.exec(s);
 * @mutate src/lib/moneyInput.ts |   return n === null ? "" : String(Math.trunc(Number(n))); |   return n === null ? "" : n.replace(/\D/g, "");
 * @mutate src/lib/moneyInput.ts |   if (/^[1-9]\d{0,2}(,\d{3})+$/.test(s)) return |   if (/^\d{1,3}(,\d{3})+$/.test(s)) return
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { trackedFiles } from "@/test/helpers/trackedFiles";
import { cleanAmount, plainAmount, typedCents, wholeDollarsBox, wholeDollarsShown, wholeDollarsTyped } from "./moneyInput";
import { dollarsInputToCents, dollarsToCents } from "./declutter/money";
import { dollarsToCents as wantedCents } from "./declutter/wanted";
import { offerCentsFromInput } from "./declutter/refundRequests";
import { dollarsToCents as rentCents } from "./rentals/copy";
import { quoteCents } from "@/components/shops/ShopCustomQuoteForm";

const SAME: [string, number | null][] = [
  ["8,50", 850], ["8.50", 850], ["8,5", 850], ["8", 800], ["$12.50", 1250], ["1,000", 100_000], ["1,000.50", 100_050], ["1.000,50", 100_050],
  ["12.", 1200], [",50", 50], ["250000,50", 25_000_050], ["0,125", null], ["0.125", null], ["0,50", 50], ["1.2.5", null], ["12.505", null], ["12,5000", null], ["abc", null], ["", null], ["-5", null],
];

describe("DSE-15: a typed price", () => {
  it.each(SAME)("%s", (typed, cents) => {
    expect(typedCents(typed)).toBe(cents);
  });

  it("every money box reads it the same way", () => {
    for (const read of [dollarsToCents, dollarsInputToCents, offerCentsFromInput, rentCents, quoteCents, wantedCents]) {
      expect(read("8,50"), read.name).toBe(850);
      expect(read("8.50"), read.name).toBe(850);
      expect(read("1,000"), read.name).toBe(100_000);
      expect(read("12.505"), read.name).toBeNull();
    }
  });

  it("a whole-dollar box leaves the cents off", () => {
    expect([wholeDollarsTyped("12.50"), wholeDollarsTyped("12,50"), wholeDollarsTyped("1,250"), wholeDollarsTyped("$40"), wholeDollarsTyped("0,125"), wholeDollarsTyped("")]).toEqual(["12", "12", "1250", "40", "", ""]);
    expect([wholeDollarsBox("12345678"), wholeDollarsBox("12.5"), wholeDollarsBox("1234", 3), wholeDollarsBox("$1,250.50")]).toEqual(["12345", "12.5", "123", "1,250.50"]);
    expect([wholeDollarsShown("12.50"), wholeDollarsShown("1.2.5")]).toEqual(["12", "1.2.5"]);
    expect(cleanAmount("$8,50 abc")).toBe("8,50");
    expect(plainAmount("8,50")).toBe("8.50");
  });

  // A box that throws the comma (or the point) away joins the cents to the dollars. New ones use cleanAmount or wholeDollarsTyped.
  it("no price box drops the comma or the point on its own", () => {
    const files = trackedFiles("src/components/declutter").filter((f: string) => /\.tsx$/.test(f) && !/\.test\./.test(f));
    expect(files.length).toBeGreaterThan(200);
    const bad = files.flatMap((f) => readFileSync(f, "utf8").split("\n").filter((l: string) => /set(Price|Floor|Rate|FreeOver|Dollars)?\w*\(.*e\.target\.value\.replace\(\/\[\^(0-9\.|0-9|\\d)\]\/g/.test(l)).map((l: string) => `${f}: ${l.trim().slice(0, 120)}`));
    expect(bad).toEqual([]);
  });
});
