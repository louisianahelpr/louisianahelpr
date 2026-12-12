/**
 * The "Ask for it" sheet's words in English (F260q): FreeAskSheet.tsx, loaded only when the button is pressed, so its
 * words ride in its own chunk, never on the item page's first load (Q178). Importing this file registers them with t()
 * (enRegistry.ts). Spanish: esFreeAsk.ts.
 */
import { addEnglish } from "./enRegistry";

export const enFreeAsk = {
  "fask.today": "Today",
  "fask.tomorrow": "Tomorrow",
  "fask.todayAt": "Today {time}",
  "fask.tomorrowAt": "Tomorrow {time}",
  "fask.changed": "Time changed. The giver sees your new time.",
  "fask.asked": "Asked. {name} picks who gets it, and we'll tell you.",
  "fask.changeTitle": "Change your pickup time",
  "fask.title": "Ask for it",
  "fask.free": "Free",
  "fask.when": "When can you pick it up?",
  "fask.fromGiver": "From the giver's pickup times. Pickup is in {where}.",
  "fask.fromName": "From {name}'s pickup times. Pickup is in {where}.",
  "fask.or": " or ",
  "fask.loadFailed": "We couldn't load the pickup times.",
  "fask.loading": "Loading the pickup times…",
  "fask.noTimes": "{name} has no pickup times in the next week. Save it and check back, or ask {name} a question.",
  "fask.dayAria": "Pickup day",
  "fask.timeAria": "Pickup time on {day}",
  "fask.noteLead": "{name} picks who gets it. If it's you, ",
  "fask.theTimeYouPick": "the time you pick",
  "fask.noteTail": " is already set, and you'll get the address.",
  "fask.changeTo": "Change to {time}",
  "fask.askAt": "Ask for it · {time}",
  "fask.pickNew": "Pick a new time",
  "fask.pickToAsk": "Pick a time to ask",
  "fask.upTo3": "You can ask for up to 3 free items at a time. If you're picked and miss the pickup, you get one new time. Miss again and free asks pause for 30 days.",
  // Fix queue 1203 Q4-33 (DEC-394).
  "fask.askQuestion": "Ask {name} a question",
  "fask.askQuestionGiver": "Ask the giver a question",
  // FTU-0714.
  "fask.saveIt": "Save it",
  "fask.savedIt": "Saved",
  // FTU-1301 (audit 12-03): the ask ends if the giver hasn't picked by the asker's time.
  "fask.noteIfNot": "If {name} hasn't picked by then, your ask ends.",
} as const;

addEnglish(enFreeAsk);
