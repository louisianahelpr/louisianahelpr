// A-002: the model's tool-call output is untrusted. The tool schema's enum and
// additionalProperties are a request to the model, not a constraint it honours,
// and the client applies the result with a bare cast (useJobEntry). Rebuild the
// object from the declared fields only, each type-checked and bounded.

const JOB_CATEGORIES = [
  "cleaning", "yard_work", "moving", "errands", "handyman", "painting",
  "delivery", "pet_care", "assembly", "storm_prep", "events",
  "electrical", "plumbing", "hvac", "roofing", "welding", "carpentry", "auto_repair",
  "appliance_repair", "flooring", "concrete_masonry", "fencing", "pressure_washing", "declutter_help", "other",
] as const;

// The post-job form's own bounds (Q782, owner 2026-09-27): the output is poured
// into that form verbatim, and the DB CHECKs jobs_title_length (32) and
// jobs_description_length (1000) refuse anything longer. Budget [10, 1000] is
// _shared/jobBudgetLimits.ts; helpers [2, 10] and requirements 500 are
// LogisticsSection. src/test/aiJobBuilderBoundsParity.test.ts keeps them equal.
const TITLE_MAX = 32;
const DESCRIPTION_MAX = 1000;
const REQUIREMENTS_MAX = 500;
const MAX_HOURS = 200;
const MAX_BUDGET = 1000;
const MAX_HELPERS = 10;

function str(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  // Cut at max UTF-16 units (the form counts .length, and that is never less
  // than Postgres char_length), but never inside a code point: slice() alone
  // can halve an emoji and leave a lone surrogate.
  let out = "";
  for (const ch of v) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out.trimEnd();
}

function num(v: unknown, lo: number, hi: number): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined;
}

export function sanitizeJob(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const title = str(r.title, TITLE_MAX);
  const description = str(r.description, DESCRIPTION_MAX);
  if (!title || !description) return null;
  const out: Record<string, unknown> = {
    title,
    description,
    category: (JOB_CATEGORIES as readonly unknown[]).includes(r.category) ? r.category : "other",
  };
  const hours = num(r.estimated_hours, 0, MAX_HOURS);
  if (hours !== undefined) out.estimated_hours = hours;
  let min = num(r.budget_min, 10, MAX_BUDGET);
  let max = num(r.budget_max, 10, MAX_BUDGET);
  if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min];
  if (min !== undefined) out.budget_min = min;
  if (max !== undefined) out.budget_max = max;
  const reqs = str(r.special_requirements, REQUIREMENTS_MAX);
  if (reqs !== undefined) out.special_requirements = reqs;
  if (typeof r.is_group_job === "boolean") out.is_group_job = r.is_group_job;
  const helpers = num(r.helpers_needed, 2, MAX_HELPERS);
  if (helpers !== undefined) out.helpers_needed = Math.round(helpers);
  return out;
}

/**
 * A2-C25 (app audit 2026-10-28): the builder turned a stated "$40" into $60 on
 * a second run and ignored "Saturday morning around 9". What the poster SAID
 * wins over what the model wrote, so these read the poster's own words.
 */
export const JOB_DAYS = ["today", "tomorrow", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
type JobDay = (typeof JOB_DAYS)[number];

/** The one price the poster named ("$40", "40 dollars", "40 bucks"), or null if none or several. */
export function statedPrice(text: string): number | null {
  const found = new Set<number>();
  for (const m of text.matchAll(/\$\s?(\d{1,4}(?:\.\d{1,2})?)(?!\d)|\b(\d{1,4}(?:\.\d{1,2})?)\s?(?:dollars|bucks|usd)\b/gi)) {
    const n = Number(m[1] ?? m[2]);
    if (Number.isFinite(n)) found.add(n);
  }
  if (found.size !== 1) return null;
  const [n] = found;
  return n >= 10 && n <= MAX_BUDGET ? Math.round(n) : null;
}

/** The one day the poster named (a weekday, today or tomorrow), or null if none or several. */
export function statedDay(text: string): JobDay | null {
  const lower = text.toLowerCase();
  const hits = JOB_DAYS.filter((d) => new RegExp(`\\b${d}s?\\b`).test(lower) || (d === "today" && /\btonight\b/.test(lower)));
  return hits.length === 1 ? hits[0] : null;
}

/**
 * The start time the poster named, as "HH:MM" (24 h), or null. Only when the
 * words make the half of the day plain: "9am", "9:30 pm", or an hour with
 * "morning" / "afternoon" / "evening" / "tonight" ("Saturday morning around 9").
 */
export function statedTime(text: string): string | null {
  const lower = text.toLowerCase();
  const hhmm = (h: number, m: number) => (h >= 0 && h < 24 && m >= 0 && m < 60 ? `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}` : null);
  const explicit = [...lower.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s?(a\.?m\.?|p\.?m\.?)(?![a-z])/g)];
  if (explicit.length === 1) {
    const [, h, m, ap] = explicit[0];
    const hour = Number(h) % 12 + (ap.startsWith("p") ? 12 : 0);
    return Number(h) >= 1 && Number(h) <= 12 ? hhmm(hour, Number(m ?? 0)) : null;
  }
  if (explicit.length > 1) return null;
  const bare = [...lower.matchAll(/\b(?:at|around|about|by|from|after)\s+(\d{1,2})(?::(\d{2}))?(?!\s?(?:\d|%|hours?|hrs?|minutes?|mins?|dollars|bucks|days?|weeks?))\b/g)];
  if (bare.length !== 1) return null;
  const morning = /\bmorning\b/.test(lower);
  const later = /\b(afternoon|evening|tonight)\b/.test(lower);
  if (morning === later) return null;
  const h = Number(bare[0][1]);
  if (h < 1 || h > 12) return null;
  return hhmm(morning ? h % 12 : (h % 12) + 12, Number(bare[0][2] ?? 0));
}

/** The weekdays a job can repeat on, 0 = Sunday, as jobs.recurrence_days and the form hold them. */
export const REPEAT_DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
/** The form's own cap (src/lib/recurringSchedule.ts MAX_RECURRENCE_WEEKS). */
const MAX_REPEAT_WEEKS = 52;
const NUMBER_WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const NUMBER_WORDS_ES = ["una", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce"];
/** Sunday first, as REPEAT_DAYS. */
const DAYS_ES = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];

/** Lower case, no accents, plain apostrophes. */
const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u2019/g, "'");

/** Schedules the app does not have: every other week, every 2 weeks, monthly. Never turned into a weekly one. */
const NOT_WEEKLY = /\b(every other|each other|every (two|2|three|3|four|4) weeks|bi-?weekly|fortnight|monthly|every month|once a month|cada (dos|2|tres|3|cuatro|4) semanas|cada quince dias|cada 15 dias|quincenal|cada mes|mensual|todos los meses|una vez al mes|semanas? (?:de )?por medio)\b/;

/**
 * JPO-26 (audit 12-27): "Mow my lawn every Tuesday for 6 weeks" came back as one visit, with nothing said. The days and
 * number of weeks the poster plainly asked for, or null.
 * Review F2: Repeats multiplies the price by the visits, so only "every week" or "every <weekday>" (in Spanish, "cada
 * semana", "todos los martes") counts here, with the days listed right after it. "My daily driver", "weekdays after 5" and
 * "I work Saturdays" are not a schedule, nor is a day the poster says they are off, home or at work. Anything looser
 * ("twice a week", "Tuesdays and Thursdays") is a repeat only when the model read it as one too (modelRepeat).
 * Review N5: `ofTheJob` is true only when the schedule is said of the work itself ("clean my house every Monday", "I need
 * the pool cleaned every Saturday"). "The trash truck comes every Monday" or "my husband works every Saturday" is about
 * something else, so it counts only when the model agrees.
 */
export function statedRepeat(text: string): { days: number[]; weeks: number | null; ofTheJob: boolean } | null {
  const said = plain(text);
  if (NOT_WEEKLY.test(said)) return null;
  const en = `(?:${REPEAT_DAYS.join("|")})`;
  const es = `(?:${DAYS_ES.map((d) => (d.endsWith("s") ? d : `${d}s?`)).join("|")})`;
  const and = "(?:\\s*,\\s*(?:and |y )?|\\s*&\\s*|\\s+(?:and|y|e)\\s+)";
  const enDays = `${en}(?:${and}(?:(?:every|each) )?${en})*`;
  const esDays = `${es}(?:${and}(?:(?:cada|todos los|los) )?${es})*`;
  const asked = new RegExp(`\\b(?:(?:every|each) (?:${enDays}|(?:single )?week(?: on ${enDays})?)|(?:cada|todos los) ${esDays}|(?:cada semana|todas las semanas)(?:,? (?:el|los) ${esDays})?)\\b`, "g");
  // "I'm off every Saturday", "trabajo todos los lunes": the poster's own week, not the job's.
  const theirs = /\b(?:(?:i|we)(?:'m|'re| am| are) (?:\w+ )?(?:off|home|free|available|busy|gone|out|away|here|working)|(?:i|we) (?:\w+ )?work|trabajo|trabajamos|(?:estoy|estamos)(?: \w+)? ?(?:libres?|en casa|ocupad[oa]s?|fuera)?|descanso)\b[^.,;!?]*$/;
  const hits = [...said.matchAll(asked)].filter((m) => !theirs.test(said.slice(0, m.index)));
  if (hits.length === 0) return null;
  const words = hits.map((m) => m[0]).join(" ");
  const days = REPEAT_DAYS.flatMap((d, i) => (new RegExp(`\\b(?:${d}|${DAYS_ES[i]}s?)\\b`).test(words) ? [i] : []));
  const w = new RegExp(`\\b(?:for (?:the next |about )?|(?:por|durante) (?:las proximas )?)(\\d{1,2}|${[...NUMBER_WORDS, ...NUMBER_WORDS_ES].join("|")}) (?:weeks?|semanas?)\\b`).exec(said)?.[1];
  const word = w === undefined ? -1 : Math.max(NUMBER_WORDS.indexOf(w), NUMBER_WORDS_ES.indexOf(w));
  const weeks = w === undefined ? null : word >= 0 ? word + 1 : Number(w);
  const ofTheJob = hits.some((m) => saidOfTheJob(said.slice(0, m.index), said.slice(m.index + m[0].length)));
  return { days, weeks: weeks !== null && weeks >= 1 && weeks <= MAX_REPEAT_WEEKS ? weeks : null, ofTheJob };
}

const WORK = "(?:clean|mow|cut|walk|feed|wash|rake|trim|edge|water|sweep|vacuum|mop|dust|weed|pick|drop|drive|take|bring|deliver|cook|babysit|watch|sit|tutor|teach|help|check|empty|scoop|groom|bathe|do|fold|iron|care|look after|visit|shop|run|train|collect|prune|blow|limpi(?:ar|e)|cort(?:ar|e)|pase(?:ar|e)|lav(?:ar|e)|cuid(?:ar|e)|reg(?:ar|ue)|barr(?:er|a)|trape(?:ar|e)|recog(?:er)?|recoja|llev(?:ar|e)|tra(?:er|iga)|cocin(?:ar|e)|pod(?:ar|e)|ayud(?:ar|e)|plan(?:char|che))";
/** "Fix", "paint", "haul", "move" and the like are left out: one-off work, weekly only when the model says so too. */
/** A clause that asks for work: it opens with the work, or says it is needed. */
const ASKS = new RegExp(`^(?:(?:please|por favor|hi|hello|hola|can you|could you|someone to|alguien (?:que|para)|to|para) )*${WORK}\\b|\\b(?:need|needs|want|wants|looking for|searching for|would like|'d like|hire|hiring|necesit\\w+|quier\\w+|busc\\w+)\\b|^(?:[a-z]+ ){0,2}(?:cleaning|mowing|walking|sitting|raking|washing|tutoring|cooking|gardening|weeding|feeding|limpieza|jardineria|paseo)\\b`);
/** Something else's own schedule inside it: a truck that comes, a husband who works. */
const SOMEONE_ELSES = /^\S+ (?:leaks?|runs?|drips?|floods?|sits?|needs|breaks?|stops?|piles?|collects?|backs?|shows?)\b|\b(?:comes?|works?|leaves?|goes|gets|runs by|is|are|when|while|because|since|if|who|viene|vienen|trabajan?|pasan?|sale|esta|estan|tiene|cuando|porque|si|quien)\b/;
/**
 * Review N8: the schedule describes a thing, not the work: "fix the mower I use every week", "the hall we rent every Sunday",
 * "the grill used every Friday", "el carro que uso". Read after the opening words, whose own "I" is the poster asking.
 */
const OPENING = /^(?:(?:please|por favor|hi|hello|hola) )*(?:i'm |im |i am |we're |we are |i |we |i'd |we'd )?(?:need|want|looking for|searching for|would like|like|hiring|necesit\w+|quier\w+|busc\w+)?\s*(?:to )?(?:someone to|somebody to|someone who can|a helpr to|alguien (?:que|para))?\s*/;
const OF_A_THING = /\b(?:i|we|he|she|they|you|it|that|which|que|used|rented|held|hosted|played|opened|taught|served|ridden|driven|worn)\b|\b(?:my|our|his|her|their|the) (?:neighbors?|husband|wife|son|daughter|mom|mother|dad|father|kids?|children|family|boss|church|team|band|class|school|tenants?|guests?) (?!to\b)\w+s?$/;
function saidOfTheJob(before: string, after: string): boolean {
  const clause = (before.split(/[.;!?,\n]|\b(?:and|but|so|y|pero)\b/).pop() ?? "").trim();
  // "Every Monday, clean my house": the work comes after.
  const work = clause || (after.replace(/^[\s,]+/, "").split(/[.;!?\n]/)[0] ?? "").trim();
  return ASKS.test(work) && !SOMEONE_ELSES.test(work) && !OF_A_THING.test(work.replace(OPENING, ""));
}

/** The model's own reading of the schedule (words statedRepeat does not take on its own), checked the same way. */
function modelRepeat(r: Record<string, unknown>): { days: number[]; weeks: number | null } | null {
  const days = Array.isArray(r.repeat_days) ? REPEAT_DAYS.flatMap((d, i) => ((r.repeat_days as unknown[]).includes(d) ? [i] : [])) : [];
  if (days.length === 0) return null;
  const weeks = num(r.repeat_weeks, 1, MAX_REPEAT_WEEKS);
  return { days, weeks: weeks === undefined ? null : Math.round(weeks) };
}

/**
 * The model's day and time, checked (a JOB_DAYS value; "HH:MM"), then
 * overridden by what the poster stated; the stated price sets both ends of the
 * budget. `userText` is the poster's own turns only.
 */
export function keepStatedFacts(job: Record<string, unknown>, raw: unknown, userText: string): Record<string, unknown> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const out = { ...job };
  const price = statedPrice(userText);
  if (price !== null) {
    out.budget_min = price;
    out.budget_max = price;
    // JOB-064: the client fills the price only from this; the model's own range stays a guess.
    out.price_stated = true;
  }
  const day = statedDay(userText) ?? ((JOB_DAYS as readonly unknown[]).includes(r.preferred_day) ? (r.preferred_day as JobDay) : null);
  if (day) out.preferred_day = day;
  const modelTime = typeof r.start_time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.start_time) ? r.start_time : null;
  const time = statedTime(userText) ?? modelTime;
  if (time) out.start_time = time;
  // JPO-26: Repeats, by the poster's words first. A series is one Helpr's, so it is never a crew job too.
  const said = statedRepeat(userText);
  const model = NOT_WEEKLY.test(plain(userText)) ? null : modelRepeat(r);
  const repeat = said && (said.ofTheJob || model) ? { days: said.days.length > 0 ? said.days : model?.days ?? [], weeks: said.weeks ?? model?.weeks ?? null } : model;
  if (repeat) {
    out.repeats = true;
    out.repeat_days = repeat.days;
    if (repeat.weeks !== null) out.repeat_weeks = repeat.weeks;
    delete out.is_group_job;
    delete out.helpers_needed;
  }
  return out;
}
