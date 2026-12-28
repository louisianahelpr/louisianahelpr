/**
 * DSE-15 (2026-12-28): Browse's price filter, typed one key at a time. The box rewrote itself at each key, so the point was
 * gone before the cents came and 12.50 filtered at $1,250. It keeps what is typed now, and the dollars are read from it.
 *
 * @mutate src/components/declutter/DeclutterFilterPanel.tsx | const kept = wholeDollarsBox(e.target.value); | const kept = wholeDollarsTyped(e.target.value);
 * @mutate src/components/declutter/DeclutterFilterPanel.tsx | setText((now) => (dollarsIn(now) === value ? now : boxText(value))) | setText(boxText(value))
 * @mutate src/components/declutter/DeclutterFilterPanel.tsx | setText((now) => (dollarsIn(now) === value ? now : boxText(value))) | setText((now) => now)
 */
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { declutterFilterSections } from "@/components/declutter/DeclutterFilterPanel";
import { NO_FILTERS, type DeclutterFilters } from "@/lib/declutter/browseFilters";

let now: DeclutterFilters = NO_FILTERS;
function Price() {
  const [filters, setFilters] = useState(NO_FILTERS);
  now = filters;
  const ask = { origin: { status: "none" as const, zipOnFile: false }, asked: false, asking: false, canAskAgain: false, deviceNote: null, askDevice: () => undefined };
  const sections = declutterFilterSections({ filters, onChange: setFilters, maxMiles: null, onMaxMiles: () => undefined, ask, showDrops: false });
  return <>{sections.find((s) => s.key === "price")!.content}<button onClick={() => setFilters(NO_FILTERS)}>Clear</button></>;
}
/** One key at a time: each key is added to what the box shows now, as a keyboard does. */
function typeKeys(input: HTMLInputElement, keys: string) {
  for (const k of keys) fireEvent.change(input, { target: { value: input.value + k } });
}

beforeEach(() => { now = NO_FILTERS; });

describe.each([["Lowest price", "minDollars"], ["Highest price", "maxDollars"]] as const)("%s", (label, key) => {
  it.each([["12.50", 12], ["12,50", 12], ["1,250", 1250], ["1,250.75", 1250], ["40", 40]])("typing %s filters at $%i", (keys, dollars) => {
    render(<Price />);
    const box = screen.getByLabelText<HTMLInputElement>(label);
    typeKeys(box, keys);
    expect(box).toHaveValue(keys); // what they typed stays while they type
    expect(now[key]).toBe(dollars);
    fireEvent.blur(box);
    expect(box).toHaveValue(String(dollars));
    expect(now[key]).toBe(dollars);
  });

  it("a pasted $5 is 5, and Clear empties the box", () => {
    render(<Price />);
    const box = screen.getByLabelText<HTMLInputElement>(label);
    fireEvent.change(box, { target: { value: "$5" } });
    expect([box.value, now[key]]).toEqual(["5", 5]);
    typeKeys(box, ".25");
    fireEvent.click(screen.getByText("Clear"));
    expect([box.value, now[key]]).toEqual(["", null]);
  });
});
