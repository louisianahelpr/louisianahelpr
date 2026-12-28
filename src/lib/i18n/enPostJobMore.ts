import { addEnglish } from "./enRegistry";

/**
 * Post a job, the parts that stayed English for a Spanish reader (audit 12-27 JPO-07): the Repeats panel, Review's rows,
 * materials, the location button, the description hints; and the plainer words of JPO-06, 08, 12, 14, 15 and 27.
 * Spanish: esPostJobMore.ts.
 */
export const enPostJobMore = {
  // The Repeats panel (RecurringSchedulePicker) and Review's Repeats row.
  "pjm.rep.whichDays": "Which days?",
  "pjm.rep.daysAria": "Days of the week",
  "pjm.rep.howLong": "For how many weeks?",
  "pjm.rep.weekFewer": "One week fewer",
  "pjm.rep.weekMore": "One week more",
  "pjm.rep.week": "1 week",
  "pjm.rep.weeks": "{n} weeks",
  "pjm.rep.who": "Who does the visits?",
  "pjm.rep.one": "One Helpr for every visit",
  "pjm.rep.split": "OK to split the days",
  "pjm.rep.oneHelp": "The Helpr you hire does every visit. If they give up a date, you can offer it to someone else.",
  "pjm.rep.splitHelp": "The first Helpr you hire picks the dates they want, and you offer the rest to the next Helpr you choose.",
  "pjm.rep.pickDay": "Pick at least one day to see the schedule.",
  "pjm.rep.visit": "1 visit",
  "pjm.rep.visits": "{n} visits",
  "pjm.rep.inLabor": "in labor",
  "pjm.rep.onlyVisit": "One visit, {date}",
  "pjm.rep.firstLast": "First visit {first} · last {last}",
  "pjm.rep.notADay": "({date} isn't one of the days)",
  // JPO-12: true at every price. Under $300 the saved card is charged; at $300 and up we ask them to tap Pay.
  "pjm.rep.perVisit": "${amount} per visit. You pay for each later visit a few days before it, not all at once.",
  "pjm.rep.perVisitTax": "${amount} per visit, plus sales tax. You pay for each later visit a few days before it, not all at once.",
  "pjm.rep.through": "{visits} through {date}",
  "pjm.saveCardByHand": "A repeating job saves your card. Visits this size aren't charged on their own: we'll ask you to tap Pay a few days before each one. It's also used for automatic tips if you turn those on.",
  // Review's rows.
  "pjm.photos": "Photos",
  "pjm.video": "Video",
  "pjm.materials": "Materials",
  "pjm.accessPrivate": "Access and parking (only your Helpr sees this)",
  "pjm.workInParish": "work in {parish} Parish.",
  // Materials.
  "pjm.mat.toggle": "I'll provide materials",
  "pjm.mat.label": "Materials I'll provide",
  "pjm.mat.ph": "For example: 1 gallon of white paint, rollers and a drop cloth. Everything is by the door.",
  "pjm.mat.help": "Listed on the job so applicants know what they don't need to bring.",
  // The location button.
  "pjm.loc.use": "Use my location",
  "pjm.loc.aria": "Use my current location",
  "pjm.loc.finding": "Locating…",
  "pjm.loc.unsupported": "Location isn't supported on this device.",
  "pjm.loc.off": "Location access is off. Turn it on in Settings, or type the address instead.",
  "pjm.loc.failed": "Couldn't get your location. Try again or type it in.",
  "pjm.loc.noAddress": "Couldn't find your address. Try typing it instead.",
  "pjm.loc.laOnly": "Louisiana Helpr is available in Louisiana only.",
  // The description's fill-in hints.
  "pjm.desc.refused": "Replace the [bracketed] placeholders with your own details. They can't be posted as they are.",
  "pjm.desc.fill": "Fill in the [bracketed] parts with your own details.",
  // JPO-26: the AI builder turned Repeats on.
  "pjm.aiRepeats": "We set this to repeat every {days} for {weeks}, and your price is for each visit. You can change it on the next step, under More options.",
  "pjm.aiRepeatsNoDay": "We set this to repeat every week, and your price is for each visit. Pick the days on the next step, under More options.",
  "pjm.useTemplate": "Use template: {title}",
  // The urgent bonus.
  "pjm.urgent.other": "Other",
  "pjm.urgent.max": "The most an urgent bonus can be is {max}.",
  "pjm.urgent.crewHelp": "Add a bonus on top of your price to get a faster yes. The bonus is split between your Helprs. You'll see your total on the next screen before you pay.",
  "pjm.urgent.reposted": "Your ${amount} urgent bonus was copied too. You can change it or turn it off with the price.",
  // JPO-15: the day itself has gone by.
  "pjm.dayPassed": "{date} has passed. Pick a new day.",
  "pjm.pickNewDay": "Pick a new day to continue",
} as const;

addEnglish(enPostJobMore);
