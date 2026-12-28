// @mutate src/pages/post-job/postJobFormHelpers.ts |     city: hasTown ? before[before.length - 1] : "", |     city: before[1] ?? "",
/**
 * JPO-03: an apartment written with a comma survives the draft, a repost and Edit job. The address was read from the
 * left, so "Apt 12" became the city and the job could post with the unit gone.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { composeLocationString, parseLocationIntoFields } from "@/pages/post-job/postJobFormHelpers";
import { addressFieldsOf } from "@/pages/posts/editJobParts";
import { savedAddressesFrom } from "@/pages/post-job/useSavedJobAddress";

vi.mock("@/components/postjob/AppleMapPreview", () => ({ AppleMapPreview: () => null }));
vi.mock("@/hooks/useMapKitJs", async (o) => ({ ...(await o<object>()), useMapKitJs: () => "ready" }));

const F = (streetAddress: string, city: string, zipCode = "70808") => ({ streetAddress, city, addrState: "LA", zipCode });

describe("JPO-03: every address the form can write comes back as it was typed", () => {
  const cases = [
    F("955 Lee Dr, Apt 12", "Baton Rouge"), F("200 Oak St, Unit B, Rear door", "Broussard", "70518"), F("12 Main St", "New Iberia", "70560"),
    F("955 Lee Dr", "Baton Rouge", ""), F("", "Delcambre", ""), F("955 Lee Dr, Apt 12", ""), F("955 Lee Dr", ""), F("Bayou Rd, Lot 4", "St. Martinville", "70582"),
  ];
  it.each(cases)("%j", (f) => {
    expect(parseLocationIntoFields(composeLocationString(f))).toEqual(f);
    expect(composeLocationString(addressFieldsOf(composeLocationString(f)))).toBe(composeLocationString(f));
  });

  it("reads the older shapes too", () => {
    expect(parseLocationIntoFields("123 Main St, Lafayette, Louisiana 70501")).toEqual(F("123 Main St", "Lafayette", "70501"));
    expect(parseLocationIntoFields("123 Main St, Lafayette, LA, 70501, USA")).toEqual(F("123 Main St", "Lafayette", "70501"));
    expect(parseLocationIntoFields("somewhere, near the store").city).toBeUndefined();
  });

  it("a saved place keeps its apartment", () => {
    expect(savedAddressesFrom(["955 Lee Dr, Apt 12, Baton Rouge, LA 70808"])[0]).toMatchObject(F("955 Lee Dr, Apt 12", "Baton Rouge"));
  });
});

describe("JPO-03: the picked address asks for the unit", () => {
  it("adds, changes and clears it after the street", async () => {
    const { AddressBlock } = await import("@/components/postjob/AddressBlock");
    let street = "";
    const Host = () => {
      const [s, setS] = useState("955 Lee Dr");
      street = s;
      const noop = () => {};
      return <AddressBlock {...({ streetAddress: s, setStreetAddress: setS, city: "Baton Rouge", setCity: noop, addrState: "LA", setAddrState: noop, zipCode: "70808", setZipCode: noop, privacyLine: false } as unknown as React.ComponentProps<typeof AddressBlock>)} />;
    };
    render(<Host />);
    const box = screen.getByLabelText("Apt or unit (optional)");
    fireEvent.change(box, { target: { value: "Apt 12," } });
    expect(street).toBe("955 Lee Dr, Apt 12");
    expect(box).toHaveValue("Apt 12");
    fireEvent.change(box, { target: { value: "" } });
    expect(street).toBe("955 Lee Dr");
  });
});
