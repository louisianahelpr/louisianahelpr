/**
 * Board 45 (Post a job, screen 6 of 7, "When and where?"): the old calendar,
 * address search and time wheel became the board's controls, on the SAME
 * form fields and the same jobs columns.
 *
 *   WHEN   two questions, Day then Time (FTU-0284)
 *          a day strip of the next days      -> dateNeeded (jobs.date_needed), Louisiana days
 *          "More dates"                      -> the existing inline calendar, same field
 *          "Any time that day"               -> isFlexibleSchedule (jobs.is_flexible_schedule), no start time
 *          time chips + "Other time"         -> startTime (jobs.start_time); Other opens the existing wheel
 *   WHERE  saved address / "Somewhere else"  -> streetAddress, city, addrState, zipCode
 *
 * The board's "Any day this week works" toggle, is built on jobs.date_window_end (Q2408, owner: BUILD,
 * migration 20261104073000): shown only where the form can hold the window (the Host below passes it only
 * with `week`), so a form that cannot store it never offers it. Its tests: "Any day this week works" below.
 *
 * The Louisiana-day half of the strip is proven in every device zone by
 * postJobDayStrip.tz.test.tsx.
 *
 * @mutate src/components/postjob/LogisticsSection.tsx |     setStartTime("");\n    answerTime(true); |     setStartTime("");\n    answerTime(false);
 * @mutate src/components/postjob/LogisticsSection.tsx |     setStartTime(v);\n    answerTime(false); |     setStartTime(v);
 * @mutate src/components/postjob/LogisticsSection.tsx | onClick={() => pickTime(t.value)} | onClick={() => pickTime("")}
 * @mutate src/components/postjob/LogisticsSection.tsx | onClick={() => pickDay(d.iso)} | onClick={() => pickDay(strip[0].iso)}
 * @mutate src/components/postjob/LogisticsSection.tsx | if (!streetAddress.trim() && !zipCode.trim() && !(aiTown && !sameTown(aiTown, savedAddress.city))) {\n      applySaved(savedAddress); | if (!streetAddress.trim() && !zipCode.trim() && !(aiTown && !sameTown(aiTown, savedAddress.city))) {\n      void 0;
 * @mutate src/components/postjob/LogisticsSection.tsx | if (!streetAddress.trim() && !zipCode.trim() && !(aiTown && !sameTown(aiTown, savedAddress.city))) { | if (true) {
 * @mutate src/components/postjob/LogisticsSection.tsx |       setStreetAddress("");\n      setZipCode(""); |       void 0;
 * @mutate src/pages/post-job/useSavedJobAddress.ts |     if (!f.streetAddress.trim() \|\| !f.city?.trim() \|\| !f.zipCode?.trim()) continue; |     if (!f.city?.trim()) continue;
 * @mutate src/pages/post-job/useSavedJobAddress.ts |     if ((f.addrState ?? "").toUpperCase() !== "LA") continue; |
 * @mutate src/pages/post-job/FormStep.tsx |             savedAddress={form.savedAddress} |             savedAddress={null}
 * GROW-4 (repeat posters): the poster's other places are more WHERE cards; a rebook at one of them shows it chosen.
 * @mutate src/components/postjob/LogisticsSection.tsx |               ...places.map((p, i) => ({ value: i === 0 ? "saved" : `saved-${i}`, label: p.streetAddress, sub: p.fromSettings ? tr("postJob.w.fromSettings", { city: p.city }) : p === savedAddress ? tr("postJob.w.fromLast", { city: p.city }) : tr("postJob.w.fromEarlier", { city: p.city }) })), |               ...places.slice(0, 1).map((p, i) => ({ value: i === 0 ? "saved" : `saved-${i}`, label: p.streetAddress, sub: p.fromSettings ? tr("postJob.w.fromSettings", { city: p.city }) : p === savedAddress ? tr("postJob.w.fromLast", { city: p.city }) : tr("postJob.w.fromEarlier", { city: p.city }) })),
 * @mutate src/components/postjob/LogisticsSection.tsx |     const picked = v === "saved" ? places[0] : /^saved-\d+$/.test(v) ? places[Number(v.slice(6))] : undefined; |     const picked = v === "saved" ? places[0] : undefined;
 * @mutate src/components/postjob/LogisticsSection.tsx |   const places = savedAddress ? [savedAddress, ...otherSavedAddresses] : otherSavedAddresses; |   const places = savedAddress ? [savedAddress] : otherSavedAddresses;
 * @mutate src/pages/post-job/useSavedJobAddress.ts |     if (out.some((p) => samePlace(p, place))) continue; |
 * @mutate src/pages/post-job/useSavedJobAddress.ts |     return { savedAddress: places[0] ?? null, otherSavedAddresses: places.slice(1) }; |     return { savedAddress: places[0] ?? null, otherSavedAddresses: [] };
 * JA-44 (audit 11-01): with today picked, the chips offer only the starts today allows.
 * @mutate src/components/postjob/whenChoices.ts |   if (dateIso !== todayIso) return TIME_CHIPS; |   return TIME_CHIPS;
 * Q2408 Any day this week works:
 * @mutate src/components/postjob/LogisticsSection.tsx |     setIsFlexibleSchedule(true);\n    setDateWindowEnd(weekWindowEnd(firstDay)); |     setIsFlexibleSchedule(false);\n    setDateWindowEnd(weekWindowEnd(firstDay));
 * Walk 12-1 JP3-2 (the chip did nothing with no day picked):
 * @mutate src/components/postjob/LogisticsSection.tsx |     const firstDay = dateNeeded \|\| strip[1]?.iso; |     const firstDay = dateNeeded;
 * @mutate src/components/postjob/LogisticsSection.tsx |     if (!dateNeeded) pickDay(firstDay); |
 * @mutate src/components/postjob/LogisticsSection.tsx |   const dateLabel = isRecurring \|\| weekWindow ? | const dateLabel = isRecurring ?
 * @mutate src/components/postjob/LogisticsSection.tsx |     if (weekWindow) {\n      // Off again | if (false) {\n      // Off again
 * @mutate src/components/postjob/useWeekWindowFollowsDay.ts |     if (dateWindowEnd && dateNeeded && dateWindowEnd !== weekWindowEnd(dateNeeded)) setDateWindowEnd?.(weekWindowEnd(dateNeeded)); |
 * @mutate src/pages/post-job/jobSubmitHelpers.ts | dateWindowEnd && !isRecurring && !(GROUP_JOBS_ENABLED && isGroupJob) && firstVisit | dateWindowEnd && !(GROUP_JOBS_ENABLED && isGroupJob) && firstVisit
 * @mutate src/components/postjob/LogisticsSection.tsx | const windowOk = !isRecurring && windowAllowed && | const windowOk = !isRecurring && true &&
 * @mutate src/pages/post-job/FormStep.tsx | windowAllowed={!askingQuotes} | windowAllowed={true}
 * @mutate src/components/postjob/whenChoices.ts |   const later = TIME_CHIPS.filter((t) => t.value > earliest); |   const later = TIME_CHIPS;
 * @mutate src/components/postjob/LogisticsSection.tsx |   const timeChips = timeChipsFor(dateNeeded, today, sameDayStart); |   const timeChips = timeChipsFor("", today, sameDayStart);
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderHook, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/hooks/useMapKitJs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useMapKitJs")>()),
  useMapKitJs: () => "missing-token" as const,
}));
vi.mock("@/components/postjob/CurrentLocationPill", () => ({ CurrentLocationPill: () => null }));
vi.mock("@/components/postjob/AppleMapPreview", () => ({ AppleMapPreview: () => null }));
vi.mock("@/components/postjob/CityAutocomplete", () => ({
  CityAutocomplete: (p: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="City" value={p.value} onChange={(e) => p.onChange(e.target.value)} />
  ),
}));

import { LogisticsSection } from "@/components/postjob/LogisticsSection";
import { useWeekWindowFollowsDay } from "@/components/postjob/useWeekWindowFollowsDay";
import { dayStrip, DAY_STRIP_LENGTH, TIME_CHIPS, timeChipsFor } from "@/components/postjob/whenChoices";
import { savedAddressFrom, savedAddressesFrom, SAVED_PLACES_MAX, type SavedAddress } from "@/pages/post-job/useSavedJobAddress";
import { todayYmd } from "@/lib/jobDate";
import { SCHEDULE_TOO_SOON_COPY } from "@/lib/jobScheduleCopy";
import { weekWindowEnd } from "@/lib/jobDateWindow";
import { buildJobInsertPayload, type BuildJobInsertPayloadInput } from "@/pages/post-job/jobSubmitHelpers";

const REPO = join(__dirname, "../..");
const read = (p: string) => blankComments(readFileSync(join(REPO, p), "utf8"));

const HOME: SavedAddress = { streetAddress: "12 Bayou Rd", city: "Delcambre", addrState: "LA", zipCode: "70528" };

let seen: Record<string, unknown> = {};

function Host(props: {
  saved?: SavedAddress | null;
  others?: SavedAddress[];
  start?: Partial<{ street: string; city: string; zip: string; date: string; time: string; flexible: boolean; recurring: boolean }>;
  scheduleInPast?: boolean;
  /** Q2408: hold the "Any day this week works" window, as Post a job's form does. */
  week?: boolean;
  /** Q2408 (lead review 11-04): the job asks for quotes, so no window (FormStep passes windowAllowed={!askingQuotes}). */
  quotes?: boolean;
  /** JOB-092: the town an AI-built job named. */
  aiTown?: string | null;
}) {
  const s = props.start ?? {};
  const [streetAddress, setStreetAddress] = useState(s.street ?? "");
  const [city, setCity] = useState(s.city ?? "");
  const [addrState, setAddrState] = useState("LA");
  const [zipCode, setZipCode] = useState(s.zip ?? "");
  const [dateNeeded, setDateNeeded] = useState(s.date ?? "");
  const [startTime, setStartTime] = useState(s.time ?? "");
  const [isFlexibleSchedule, setIsFlexibleSchedule] = useState(s.flexible ?? false);
  const [isRecurring, setIsRecurring] = useState(s.recurring ?? false);
  const [isGroupJob, setIsGroupJob] = useState(false);
  const [notes, setNotes] = useState("");
  const [dateWindowEnd, setDateWindowEnd] = useState<string | null>(null);
  seen = { streetAddress, city, addrState, zipCode, dateNeeded, startTime, isFlexibleSchedule, isRecurring, dateWindowEnd };
  const noop = () => {};
  return (
    <LogisticsSection
      stepNumber={2}
      streetAddress={streetAddress} setStreetAddress={setStreetAddress}
      city={city} setCity={setCity}
      addrState={addrState} setAddrState={setAddrState}
      zipCode={zipCode} setZipCode={setZipCode}
      dateNeeded={dateNeeded} setDateNeeded={setDateNeeded}
      startTime={startTime} setStartTime={setStartTime}
      scheduleInPast={props.scheduleInPast}
      isFlexibleSchedule={isFlexibleSchedule} setIsFlexibleSchedule={setIsFlexibleSchedule}
      {...(props.week ? { dateWindowEnd, setDateWindowEnd } : {})}
      windowAllowed={!props.quotes}
      specialRequirements={notes} setSpecialRequirements={setNotes}
      isRecurring={isRecurring} setIsRecurring={setIsRecurring}
      recurrenceDays={[]} setRecurrenceDays={noop}
      recurrenceWeeks={4} setRecurrenceWeeks={noop}
      seriesSplitOk={false} setSeriesSplitOk={noop}
      isGroupJob={isGroupJob} setIsGroupJob={setIsGroupJob}
      helpersNeeded="2" setHelpersNeeded={noop}
      budgetNum={60}
      logisticsComplete={false}
      category="painting"
      includeMaterials={false} setIncludeMaterials={noop}
      materialsNote="" setMaterialsNote={noop}
      savedAddress={props.saved}
      otherSavedAddresses={props.others}
      aiTown={props.aiTown}
    />
  );
}

const radio = (group: string, name: string | RegExp) =>
  within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", { name });
/** "Any day this week works": a toggle under the day strip (FTU-0284). */
const week = () => screen.getByRole("button", { name: "Any day this week works" });
const pressed = (el: HTMLElement) => el.getAttribute("aria-pressed") === "true";
const checked = (el: HTMLElement) => el.getAttribute("aria-checked") === "true";

beforeAll(() => {
  // TimePickerWheel scrolls its columns on mount; jsdom has no scrolling.
  if (!Element.prototype.scrollTo) Element.prototype.scrollTo = function scrollTo() {};
});
afterEach(cleanup);

describe("board 45 WHEN: the chips write the existing schedule fields", () => {
  it("FTU-0284: two questions, Day then Time; no third row of When pills", () => {
    render(<Host week />);
    expect(screen.getAllByRole("radiogroup").slice(0, 2).map((g) => g.getAttribute("aria-labelledby"))).toEqual(["date-label", "start-time-label"]);
    expect(screen.queryByRole("radio", { name: "A set time" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "Flexible" })).toBeNull();
    // The week toggle answers Day: after the strip, before the Time choices.
    const follows = (a: HTMLElement, b: HTMLElement) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(screen.getByRole("radiogroup", { name: "Day" }), week())).toBe(true);
    expect(follows(week(), screen.getByRole("radiogroup", { name: "Time" }))).toBe(true);
  });

  it("'Any time that day' writes isFlexibleSchedule with no start; a start or 'Other time' takes it back", () => {
    render(<Host start={{ time: "09:00" }} />);
    fireEvent.click(radio("Time", "Any time that day"));
    expect(seen).toMatchObject({ isFlexibleSchedule: true, startTime: "" });
    expect(checked(radio("Time", "Any time that day"))).toBe(true);
    fireEvent.click(radio("Time", "10:00 AM"));
    expect(seen).toMatchObject({ isFlexibleSchedule: false, startTime: "10:00" });
    expect(checked(radio("Time", "Any time that day"))).toBe(false);
    fireEvent.click(radio("Time", "Any time that day"));
    fireEvent.click(radio("Time", "Other time"));
    expect(seen.isFlexibleSchedule).toBe(false);
    expect(checked(radio("Time", "Any time that day"))).toBe(false);
  });

  it("a time chip writes its 24-hour start_time; 'Other time' opens the existing wheel without picking", () => {
    render(<Host />);
    expect(TIME_CHIPS.length).toBeGreaterThanOrEqual(4);
    for (const t of TIME_CHIPS) {
      fireEvent.click(radio("Time", t.label));
      expect(seen.startTime).toBe(t.value);
      expect(checked(radio("Time", t.label))).toBe(true);
    }
    expect(TIME_CHIPS.map((t) => t.value)).toEqual(["08:00", "09:00", "10:00", "13:00"]);
    expect(screen.queryByRole("listbox", { name: "Hour" })).toBeNull();
    fireEvent.click(radio("Time", "Other time"));
    expect(screen.getByRole("listbox", { name: "Hour" })).toBeTruthy();
    expect(seen.startTime).toBe("13:00");
  });

  it("a stored time no chip names shows as 'Other time' with the wheel open", () => {
    render(<Host start={{ time: "15:30" }} />);
    expect(checked(radio("Time", "Other time"))).toBe(true);
    expect(screen.getByRole("listbox", { name: "Hour" })).toBeTruthy();
  });

  it("the day strip offers the next Louisiana days and a tap writes that day", () => {
    render(<Host />);
    const strip = dayStrip(todayYmd());
    expect(strip).toHaveLength(DAY_STRIP_LENGTH);
    const cards = within(screen.getByRole("radiogroup", { name: "Day" })).getAllByRole("radio");
    expect(cards).toHaveLength(DAY_STRIP_LENGTH);
    fireEvent.click(cards[2]);
    expect(seen.dateNeeded).toBe(strip[2].iso);
    expect(checked(cards[2])).toBe(true);
    expect(cards[2].textContent).toBe(`${strip[2].weekday}${strip[2].day}`);
  });

  it("'More dates' opens the existing inline calendar on the same field; a later date keeps it open", () => {
    render(<Host />);
    expect(screen.queryByRole("group", { name: "Day" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More dates" }));
    expect(screen.getByRole("group", { name: "Day" })).toBeTruthy();
    cleanup();
    const later = dayStrip(todayYmd(), 20)[19].iso;
    render(<Host start={{ date: later }} />);
    expect(screen.getByRole("group", { name: "Day" })).toBeTruthy();
    const cards = within(screen.getByRole("radiogroup", { name: "Day" })).getAllByRole("radio");
    expect(cards.filter(checked)).toHaveLength(0);
  });

  it("dayStrip counts real calendar days across a month end and a DST change", () => {
    expect(dayStrip("2026-10-30", 5).map((d) => d.iso)).toEqual(["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03"]);
    expect(dayStrip("2026-10-30", 3).map((d) => d.weekday)).toEqual(["Fri", "Sat", "Sun"]);
    expect(dayStrip("2026-12-31", 2).map((d) => [d.iso, d.day])).toEqual([["2026-12-31", 31], ["2027-01-01", 1]]);
  });
});

describe("board 45 WHERE: the saved address radio fills the address fields", () => {
  it("with a saved address and an empty form, it is chosen and fills all four fields", () => {
    render(<Host saved={HOME} />);
    expect(seen).toMatchObject({ streetAddress: "12 Bayou Rd", city: "Delcambre", addrState: "LA", zipCode: "70528" });
    expect(checked(radio("Where", /12 Bayou Rd/))).toBe(true);
    expect(screen.queryByLabelText("Street address")).toBeNull();
  });

  it("'Somewhere else' clears the saved address and opens the address entry; the saved radio refills it", () => {
    render(<Host saved={HOME} />);
    fireEvent.click(radio("Where", /Somewhere else/));
    expect(seen).toMatchObject({ streetAddress: "", zipCode: "" });
    expect(checked(radio("Where", /Somewhere else/))).toBe(true);
    expect(screen.getByLabelText("Street address")).toBeTruthy();
    fireEvent.click(radio("Where", /12 Bayou Rd/));
    expect(seen).toMatchObject({ streetAddress: "12 Bayou Rd", city: "Delcambre", zipCode: "70528" });
  });

  it("never overwrites an address the form already holds (draft, rebook)", () => {
    render(<Host saved={HOME} start={{ street: "9 Oak St", city: "Houma", zip: "70360" }} />);
    expect(seen).toMatchObject({ streetAddress: "9 Oak St", city: "Houma", zipCode: "70360" });
    expect(checked(radio("Where", /Somewhere else/))).toBe(true);
  });

  it("with no saved address there is no radio, only the address entry", () => {
    render(<Host saved={null} />);
    expect(screen.queryByRole("radiogroup", { name: "Where" })).toBeNull();
    expect(screen.getByLabelText("Street address")).toBeTruthy();
  });

  it("the privacy line names the town only, never the street", () => {
    render(<Host saved={HOME} />);
    const line = screen.getByText(/and the distance\./).closest("p");
    expect(line?.textContent).toBe("Helprs see Delcambre and the distance. Your street address goes only to the Helpr who accepts your offer.");
    expect(line?.textContent).not.toContain("Bayou");
  });

  it("savedAddressFrom takes the newest full Louisiana address and skips the rest", () => {
    expect(savedAddressFrom([null, "Delcambre, LA", "1 Elm St, Austin, TX 78701", "12 Bayou Rd, Delcambre, LA 70528", "5 Old Rd, Houma, LA 70360"]))
      .toEqual(HOME);
    expect(savedAddressFrom(["Baton Rouge, LA 70801", "", null])).toBeNull();
    expect(savedAddressFrom([])).toBeNull();
  });
});

const RENTAL: SavedAddress = { streetAddress: "40 Levee St", city: "Houma", addrState: "LA", zipCode: "70360" };
const CAMP: SavedAddress = { streetAddress: "7 Marsh Ln", city: "Abbeville", addrState: "LA", zipCode: "70510" };

describe("GROW-4: a repeat poster's places are one tap each", () => {
  it("every other place is its own WHERE card, and choosing one fills all four fields", () => {
    render(<Host saved={HOME} others={[RENTAL, CAMP]} />);
    expect(checked(radio("Where", /12 Bayou Rd/))).toBe(true);
    expect(radio("Where", /40 Levee St/).textContent).toContain("Houma · from an earlier job");
    fireEvent.click(radio("Where", /7 Marsh Ln/));
    expect(seen).toMatchObject({ streetAddress: "7 Marsh Ln", city: "Abbeville", addrState: "LA", zipCode: "70510" });
    expect(checked(radio("Where", /7 Marsh Ln/))).toBe(true);
    expect(checked(radio("Where", /12 Bayou Rd/))).toBe(false);
    expect(screen.queryByLabelText("Street address")).toBeNull();
    // From another place, "Somewhere else" still clears it and opens the entry.
    fireEvent.click(radio("Where", /Somewhere else/));
    expect(seen).toMatchObject({ streetAddress: "", zipCode: "" });
    expect(screen.getByLabelText("Street address")).toBeTruthy();
  });

  it("other places are still offered when the main address is missing, and none is filled in unasked", () => {
    render(<Host saved={null} others={[RENTAL, CAMP]} />);
    expect(radio("Where", /40 Levee St/)).toBeTruthy();
    expect(checked(radio("Where", /Somewhere else/))).toBe(true);
    expect((screen.getByLabelText("Street address") as HTMLInputElement).value).toBe("");
    fireEvent.click(radio("Where", /7 Marsh Ln/));
    expect(seen).toMatchObject({ streetAddress: "7 Marsh Ln", city: "Abbeville", addrState: "LA", zipCode: "70510" });
    expect(checked(radio("Where", /7 Marsh Ln/))).toBe(true);
    expect(screen.queryByLabelText("Street address")).toBeNull();
  });

  it("Post again for a job at another property opens with that property chosen, the rest one tap away", () => {
    render(<Host saved={HOME} others={[RENTAL]} start={{ street: "40 Levee St", city: "Houma", zip: "70360" }} />);
    expect(seen).toMatchObject({ streetAddress: "40 Levee St", city: "Houma" });
    expect(checked(radio("Where", /40 Levee St/))).toBe(true);
    fireEvent.click(radio("Where", /12 Bayou Rd/));
    expect(seen).toMatchObject({ streetAddress: "12 Bayou Rd", city: "Delcambre", zipCode: "70528" });
  });

  it("savedAddressesFrom keeps each different whole Louisiana address once, newest first, at most SAVED_PLACES_MAX", () => {
    const rows = [
      "12 Bayou Rd, Delcambre, LA 70528", "12 bayou rd, Delcambre, LA 70528-1234", "Delcambre, LA", null,
      "40 Levee St, Houma, LA 70360", "1 Elm St, Austin, TX 78701", "7 Marsh Ln, Abbeville, LA 70510",
      "3 Pine St, Lafayette, LA 70501", "9 Oak St, Houma, LA 70364",
    ];
    const places = savedAddressesFrom(rows);
    expect(places.map((p) => p.streetAddress)).toEqual(["12 Bayou Rd", "40 Levee St", "7 Marsh Ln", "3 Pine St"]);
    expect(SAVED_PLACES_MAX).toBe(4);
    expect(savedAddressFrom(rows)?.streetAddress).toBe("12 Bayou Rd");
  });

  it("the form hands the hook's other places to the section (source)", () => {
    const hook = read("src/pages/post-job/useSavedJobAddress.ts");
    expect(hook).toContain("return { savedAddress: places[0] ?? null, otherSavedAddresses: places.slice(1) };");
    expect(read("src/pages/post-job/usePostJobForm.ts")).toContain("const { savedAddress, otherSavedAddresses } = useSavedJobAddress();");
  });
});

describe("board 45 keeps everything the screen already did", () => {
  it("job type (One-time / Repeats / Group), Repeats' picker, the past-time error, notes and materials still render", () => {
    render(<Host start={{ recurring: true }} scheduleInPast />);
    const jobType = screen.getByRole("radiogroup", { name: "Job type" });
    expect(within(jobType).getByRole("radio", { name: "One-time" })).toBeTruthy();
    expect(within(jobType).getByRole("radio", { name: "Repeats" })).toBeTruthy();
    expect(screen.getByText("One Helpr for every visit")).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Start date" })).toBeTruthy();
    expect(screen.getByText(SCHEDULE_TOO_SOON_COPY)).toBeTruthy();
    expect(screen.getByLabelText("Access & parking notes")).toBeTruthy();
    expect(screen.getByText("I'll provide materials")).toBeTruthy();
  });

  it("FormStep hands LogisticsSection every prop it declares, from the form (inventory from source)", () => {
    const logistics = read("src/components/postjob/LogisticsSection.tsx");
    const iface = logistics.slice(logistics.indexOf("interface LogisticsSectionProps"), logistics.indexOf("\n}", logistics.indexOf("interface LogisticsSectionProps")));
    const props = [...iface.matchAll(/^\s{2}(\w+)\??:/gm)].map((m) => m[1]);
    expect(props.length).toBeGreaterThan(39); // 41 on 2026-10-27
    const form = read("src/pages/post-job/FormStep.tsx");
    const call = form.slice(form.indexOf("<LogisticsSection"), form.indexOf("/>", form.indexOf("<LogisticsSection")));
    // A prop counts only when it comes FROM the form (`x={form.y}`): `savedAddress={null}`
    // passes a prop and still turns the WHERE radio off for everyone.
    const fromForm = new Set([...call.matchAll(/\b(\w+)=\{form\.\w+\}/g)].map((m) => m[1]));
    // stepNumber is the one literal: the section's own number on this screen. windowAllowed is derived: no
    // "Any day this week works" on a job that asks for quotes (Q2408, lead review 11-04).
    expect(props.filter((p) => p !== "stepNumber" && p !== "windowAllowed" && !fromForm.has(p))).toEqual([]);
    expect(call).toMatch(/\bstepNumber=\{\d+\}/);
    expect(call).toMatch(/\bwindowAllowed=\{!askingQuotes\}/);
  });
});

describe("JA-44 (audit 11-01): today offers only the start times it allows", () => {
  afterEach(() => vi.useRealTimers());

  it("today at 9:47 AM in Louisiana: 12:00 PM first, then 1:00 PM; no 8, 9 or 10 AM chip; another day keeps the board's chips", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-02T15:47:00Z")); // 9:47 AM CST
    const today = todayYmd();
    expect(today).toBe("2026-11-02");
    render(<Host start={{ date: today }} />);
    const labels = within(screen.getByRole("radiogroup", { name: "Time" })).getAllByRole("radio").map((r) => r.textContent);
    expect(labels.length).toBeGreaterThan(2);
    expect(labels).toEqual(["12:00 PM", "1:00 PM", "Any time that day", "Other time"]);
    fireEvent.click(radio("Time", "12:00 PM"));
    expect(seen.startTime).toBe("12:00");
    expect(checked(radio("Time", "12:00 PM"))).toBe(true);
    // Another day on the strip: the board's four chips again.
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Day" })).getAllByRole("radio")[1]);
    const next = within(screen.getByRole("radiogroup", { name: "Time" })).getAllByRole("radio").map((r) => r.textContent);
    expect(next).toEqual([...TIME_CHIPS.map((t) => t.label), "Any time that day", "Other time"]);
  });

  it("timeChipsFor: closed today offers none, an earliest that is a chip is not repeated, other days unchanged", () => {
    expect(timeChipsFor("2026-11-02", "2026-11-02", null)).toEqual([]);
    expect(timeChipsFor("2026-11-02", "2026-11-02", "09:00").map((t) => t.label)).toEqual(["9:00 AM", "10:00 AM", "1:00 PM"]);
    expect(timeChipsFor("2026-11-02", "2026-11-02", "08:00").map((t) => t.value)).toEqual(["08:00", "09:00", "10:00", "13:00"]);
    expect(timeChipsFor("2026-11-02", "2026-11-02", "17:30").map((t) => t.label)).toEqual(["5:30 PM"]);
    expect(timeChipsFor("2026-11-03", "2026-11-02", "17:30")).toBe(TIME_CHIPS);
  });
});

describe("Q2408 Any day this week works", () => {
  const strip = () => dayStrip(todayYmd());
  it("the chip sets a 7-day window from the picked day; any time of day; a second tap clears it", () => {
    const day = strip()[2].iso;
    render(<Host week start={{ date: day }} />);
    expect(pressed(week())).toBe(false);
    fireEvent.click(week());
    expect(seen.dateWindowEnd).toBe(weekWindowEnd(day));
    expect(seen.isFlexibleSchedule).toBe(true);
    expect(pressed(week())).toBe(true);
    expect(screen.getByTestId("week-window-note").textContent).toMatch(/^Any day from .+ through .+\./);
    fireEvent.click(week());
    expect(seen.dateWindowEnd).toBeNull();
    expect(seen.isFlexibleSchedule).toBe(false);
    // A start inside the week keeps the window; turning the week off leaves that start on the one day.
    fireEvent.click(week());
    fireEvent.click(radio("Time", "9:00 AM"));
    expect(seen).toMatchObject({ dateWindowEnd: weekWindowEnd(day), isFlexibleSchedule: true, startTime: "09:00" });
    fireEvent.click(week());
    expect(seen).toMatchObject({ dateWindowEnd: null, isFlexibleSchedule: false, startTime: "09:00" });
  });

  // Walk 12-1 JP3-2: the toggle can be the first tap. It used to do nothing.
  it("with no day picked yet, the chip starts the week tomorrow instead of doing nothing", () => {
    render(<Host week />);
    expect(seen.dateNeeded).toBe("");
    expect(screen.getByText("Day")).toBeTruthy();
    fireEvent.click(week());
    const tomorrow = strip()[1].iso;
    expect(seen.dateNeeded).toBe(tomorrow);
    expect(seen.dateWindowEnd).toBe(weekWindowEnd(tomorrow));
    expect(seen.isFlexibleSchedule).toBe(true);
    expect(pressed(week())).toBe(true);
    expect(screen.getByTestId("week-window-note").textContent).toMatch(/^Any day from .+ through .+\./);
    // The strip now picks the window's first day, so it no longer reads "Day".
    expect(screen.queryByText("Day")).toBeNull();
    expect(screen.getByText("Start date")).toBeTruthy();
    // Leaving the window puts the one-day label back.
    fireEvent.click(week());
    expect(screen.getByText("Day")).toBeTruthy();
  });

  it("picking another day moves the whole window with it", () => {
    render(<Host week start={{ date: strip()[1].iso }} />);
    fireEvent.click(week());
    const later = strip()[3];
    fireEvent.click(within(screen.getByRole("radiogroup", { name: /date|day|starts/i })).getByRole("radio", { name: later.long }));
    expect(seen.dateNeeded).toBe(later.iso);
    expect(seen.dateWindowEnd).toBe(weekWindowEnd(later.iso));
  });

  // @mutate src/components/postjob/useWeekWindowFollowsDay.ts |       putAside.current = true;\n |
  it("W-ANYDAY: Repeats (or a crew) puts the week aside and One-time brings it back, with the day picked by then", () => {
    let end: string | null = weekWindowEnd("2037-10-20");
    const set = (v: string | null) => { end = v; };
    const { rerender } = renderHook((p: { day: string; ok: boolean; flexible: boolean }) => useWeekWindowFollowsDay(p.day, end, p.ok, set, false, p.flexible),
      { initialProps: { day: "2037-10-20", ok: true, flexible: true } });
    const go = (day: string, ok: boolean, flexible = true) => { rerender({ day, ok, flexible }); rerender({ day, ok, flexible }); return end; };
    expect(go("2037-10-20", false)).toBeNull();
    expect(go("2037-10-20", true)).toBe(weekWindowEnd("2037-10-20"));
    go("2037-10-20", false);
    expect(go("2037-10-22", true)).toBe(weekWindowEnd("2037-10-22"));
    // A set time chosen while it repeats is one day's answer.
    go("2037-10-22", false);
    expect(go("2037-10-22", true, false)).toBeNull();
    // Turned off by hand, it stays off.
    expect(go("2037-10-22", true)).toBeNull();
  });

  it("a repeating job never offers it", () => {
    render(<Host week start={{ recurring: true }} />);
    expect(screen.queryByRole("button", { name: "Any day this week works" })).toBeNull();
  });

  // JPO-11 (audit 12-27): the week was dropped here with no word, so a quote went out for the first day alone. It is kept
  // until the poster picks the one day (on the strip, or on the quote step: src/components/quotes/postJobQuoteChoice.test.tsx).
  it("a quote job never offers it; a window already picked is kept until one day is picked", () => {
    const day = strip()[2].iso;
    const { rerender } = render(<Host week start={{ date: day }} />);
    fireEvent.click(week());
    expect(seen.dateWindowEnd).toBe(weekWindowEnd(day));
    rerender(<Host week quotes start={{ date: day }} />);
    expect(screen.queryByRole("button", { name: "Any day this week works" })).toBeNull();
    expect(seen.dateWindowEnd).toBe(weekWindowEnd(day));
    const later = strip()[3];
    fireEvent.click(within(screen.getByRole("radiogroup", { name: /date|day|starts/i })).getByRole("radio", { name: later.long }));
    expect(seen.dateNeeded).toBe(later.iso);
    expect(seen.dateWindowEnd).toBeNull();
  });

  it("the saved job carries date_window_end only for a real window inside a week, never on a series", () => {
    const base: BuildJobInsertPayloadInput = {
      userId: "u1", businessId: null, title: "Rake leaves", description: "Front yard",
      category: "yard_work", streetAddress: "1 Main", city: "Houma", addrState: "LA",
      zipCode: "70360", parish: "Terrebonne",
      dateNeeded: "2026-11-10", startTime: "", isFlexibleSchedule: true,
      estimatedHours: "2", budget: "40", materialsNote: null,
      isRecurring: false, recurrenceInterval: "weekly", recurrenceEndDate: "",
      isGroupJob: false, helpersNeeded: "2", isUrgent: false, urgentFee: "5",
      salesTaxRate: 0, offerToHelperId: null,
    };
    const row = (extra: Partial<BuildJobInsertPayloadInput>) => buildJobInsertPayload({ ...base, ...extra }) as Record<string, unknown>;
    expect(row({ dateWindowEnd: "2026-11-16" }).date_window_end).toBe("2026-11-16");
    expect(row({ dateWindowEnd: "2026-11-16" }).date_needed).toBe("2026-11-10");
    expect("date_window_end" in row({})).toBe(false);
    expect("date_window_end" in row({ dateWindowEnd: "2026-11-17" })).toBe(false); // past the week
    expect("date_window_end" in row({ dateWindowEnd: "2026-11-10" })).toBe(false); // not a window
    expect("date_window_end" in row({ dateWindowEnd: "2026-11-16", isRecurring: true, recurrenceDays: [2], recurrenceWeeks: 2 })).toBe(false);
  });
});

describe("JOB-092: the AI builder's town beats the last job's address in another town", () => {
  afterEach(cleanup);
  it("a town named in the job's words starts on Somewhere else with that town", () => {
    render(<Host saved={HOME} aiTown="Broussard" />);
    expect(seen.streetAddress, "the other town's street was pre-selected").toBe("");
    expect(seen.city).toBe("Broussard");
  });
  it("the same town keeps the saved address", () => {
    render(<Host saved={HOME} aiTown="Delcambre" />);
    expect(seen.streetAddress).toBe("12 Bayou Rd");
  });
  it("only a place phrase with the name capitalised reads as a town", async () => {
    const { townNamedIn } = await import("@/lib/louisianaCities");
    expect(townNamedIn("Pressure wash my driveway this Saturday morning in Broussard.")).toBe("Broussard");
    expect(townNamedIn("Clean out my shed near New Iberia")).toBe("New Iberia");
    expect(townNamedIn("in many ways it is a big job")).toBeNull();
    expect(townNamedIn("")).toBeNull();
  });
});
