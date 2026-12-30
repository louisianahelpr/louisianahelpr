/**
 * MNO-14 (messages audit 12-27): notices reached Spanish readers in English, because a new notice could ship with no
 * Spanish. Every piece of English a notice producer writes to a member must be part of a shape in noticeEs.ts or
 * noticeEsSentences.ts, and a notice built from known sentences reads in Spanish whole, never half and half.
 *
 * If "each piece of English" fails: add the title, or each sentence of the message, to SENTENCE_SHAPES
 * (supabase/functions/_shared/noticeEsSentences.ts) with its Spanish.
 *
 * @mutate supabase/functions/_shared/noticeEsSentences.ts |   [`Work confirmed`, `Trabajo confirmado`], |
 * @mutate supabase/functions/_shared/noticeEsSentences.ts |   [`Payment for a cancelled job`, `Pago por un trabajo cancelado`], |
 * @mutate supabase/functions/_shared/noticeEs.ts |   if (said.every((s) => s !== null)) return said.join(" "); |   if (said.some((s) => s !== null)) return said.join(" ");
 * @mutate supabase/functions/_shared/noticeEs.ts |       if (tok === "when") vals[tok] = whenInSpanish(m[i + 1]); |
 * @mutate supabase/functions/_shared/noticeEs.ts |   if (chat !== null \|\| isMessage) return chat ?? text; |   if (chat !== null) return chat;
 * @mutate supabase/functions/_shared/noticeEs.ts |     [sentencesOf, [shopCompiled, sentences, compile()]],\n |
 * @mutate supabase/functions/_shared/noticeEs.ts | "Quitamos un enlace de su tienda" | "Quitamos un enlace de tu tienda"
 * @mutate supabase/functions/_shared/messageAlert.ts | "Job update", "Unread message" | "Job update"
 * @mutate src/lib/i18n/language.ts |   return esNotice ? esNotice(text, isMessage) : text; |   return esNotice ? esNotice(text) : text;
 * @mutate src/test/helpers/noticeWords.ts |     for (const m of code.matchAll(INSERT)) { |     for (const m of [...code.matchAll(INSERT)].slice(9)) {
 *
 * MNO-13 and MNO-14, the rest (12-29).
 * @mutate supabase/functions/_shared/noticeEsSentences.ts |   [`▶ Work started: "{q}"`, `▶ Trabajo iniciado: "{q}"`], |
 * @mutate supabase/functions/_shared/noticeEs.ts |   if (text.endsWith(` ${STOP_REMINDERS}`)) { |   if (false) {
 * @mutate supabase/functions/_shared/noticeEs.ts |   "helpr support": "el equipo de ayuda de Helpr", |
 * @mutate supabase/migrations/20261230001504_fix_reminder_names_the_button.sql | $new$Tap Mark fix done by | $new$Tap Mark fixed by
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { NOTICE_SHAPES, noticeInSpanish } from "@/lib/i18n/noticeEs";
import { MESSAGE_SHAPES, PARTS, PHRASES, SENTENCE_SHAPES, TITLE_WORDS } from "../../supabase/functions/_shared/noticeEsSentences";
import { SHOP_NOTICE_SHAPES, SHOP_TOKEN_RE } from "../../supabase/functions/_shared/noticeEsShops";
import { ensureLangLoaded, setLang, spanishNotice } from "@/lib/i18n/language";
import { sendersOwnWords } from "../../supabase/functions/_shared/messageAlert";
import { pushTextInLanguage } from "../../supabase/functions/send-push-notification/pushLanguage";
import { noticePieces } from "./helpers/noticeWords";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { es } from "@/lib/i18n/es";

const ROOT = resolve(__dirname, "../..");
// A price token stands for "$12.00", and a producer's own "$" is part of the piece before it.
const flat = (s: string) => s.replace(/\$\d[\d,.]*\d|\$\d/g, "$\u0000").replace(/\{amount\d?\}/g, "$\u0000").replace(/\{[a-z0-9]+\}/g, "\u0000").replace(/\s+/g, " ");
const known = [...NOTICE_SHAPES, ...MESSAGE_SHAPES, ...SENTENCE_SHAPES, ...SHOP_NOTICE_SHAPES].map(([english]) => flat(english)).join("\u0001");
const stand = new Set([...Object.keys(PHRASES), ...Object.keys(TITLE_WORDS)].map((w) => w.toLowerCase()));
/** The words a producer writes in a person's place (NAME_WORDS in noticeEs.ts). */
const PERSON = /^(a former member|a helpr you picked|a crew member|the helpr doing it|your friend|a neighbor|the person who posted it)$/i;

/** Read by our own team only, or never shown: a strike's record, a job's stop reason, an error's code. */
const NOT_A_MEMBERS_WORDS: readonly RegExp[] = [
  /^(Job waiting on approval|Approved before the Helpr marked it done|Identity verification needs review|Dispute escalated)$/,
  /the person who posted it (hasn't answered|approved it, but)|delivered a requested fix 72 hours ago|^": the Helpr$/,
  /^(failed automated verification|needs manual review|\. Tap to review\.|A user)$/,
  /dispute has been escalated and needs an admin decision|has been disputed\. Payment is on hold pending review/,
  /^(No-show for (crew )?job:|Repeated no-show violations)$|restricted for 7 days pending your decision/,
  /^(unrecognised outcome|matched no crew_fanout dispute|no member outcomes recorded)$/,
  /^SELECT |^in Jobs\$$/,
];
/** Written in Spanish by the server itself, for a member who reads Spanish (referral_unsettle_for, sweep_credential_expiry, jobs_new_photo_asks_again). */
const ALREADY_SPANISH = /[áéíóúñ¿¡]|^su (?:amigo|trabajo)$|^Su Helpr$|^El (?:pedido de Declutter|documento de)|^documento de licencia$|^vence el$|^Ya le pedimos|^Estamos revisando|^Si lo necesita|^Hay una foto/;

/** A piece can end one sentence, hold whole ones and start the next: each is looked for on its own. */
const isKnown = (piece: string): boolean => {
  const words = flat(piece);
  return known.includes(words) || PARTS.some(([re]) => new RegExp(`^(?:${re.source})$`).test(words)) || stand.has(words.toLowerCase().replace(/\.$/, "")) || PERSON.test(words)
  || Object.values(SHOP_TOKEN_RE).some((re) => new RegExp(`^${re}$`).test(piece.trim()))
  || (/[.?!] /.test(words) && words.split(/(?<=[.?!]) (?=["$A-Z0-9])/).every((s) => known.includes(s) || stand.has(s.replace(/\.$/, "").toLowerCase())));
};

const found = noticePieces(ROOT);

describe("MNO-14: every stored notice has Spanish", () => {
  it("reads the producers (floor)", () => {
    expect(new Set(found.map((p) => p.producer)).size).toBeGreaterThan(200);
    expect(found.length).toBeGreaterThan(1500);
  });

  it("each piece of English is part of a known shape", () => {
    const missing = found
      .filter(({ words }) => !ALREADY_SPANISH.test(words) && !NOT_A_MEMBERS_WORDS.some((re) => re.test(words)) && !isKnown(words))
      .map((p) => `${p.producer}: ${p.words}`);
    expect([...new Set(missing)].sort()).toEqual([]);
  });

  it("each exemption still names words a producer writes", () => {
    for (const re of NOT_A_MEMBERS_WORDS) expect(found.some((p) => re.test(p.words)), String(re)).toBe(true);
  });

  it("every sentence shape is in Spanish, uses only its own tokens, and has no dash", () => {
    const tokens = (s: string) => new Set(s.match(/\{[a-z0-9]+\}/g) ?? []);
    for (const [english, spanish] of SENTENCE_SHAPES) {
      expect(spanish, english).not.toBe(english);
      expect([...tokens(spanish)].sort(), english).toEqual([...tokens(english)].sort());
      expect(spanish, english).not.toMatch(/[\u2013\u2014]/);
    }
  });

  it("a notice made of known sentences reads in Spanish, dates and stand-in words included", () => {
    for (const [english, spanish] of [
      ['Ana P. said yes: see "Mow. Rake" on Fri 11/6 at 3 PM. The address is on the job page.',
        'Ana P. dijo que sí: vea "Mow. Rake" el vie 6/11 a las 3 PM. La dirección está en la página del trabajo.'],
      ['Nobody marked "Mow" done, so our team looked at it and approved it. Your Helpr is paid Fri, Nov 6.',
        'Nadie marcó "Mow" como terminado, así que nuestro equipo lo revisó y lo aprobó. A su Helpr se le paga el vie 6 nov.'],
      ['The person who posted "Mow" changed the date and time and the place. Check it still works for you.',
        'La persona que publicó "Mow" cambió la fecha y la hora y el lugar. Revise si todavía le conviene.'],
      ["Thanks for your report about a message (case 1A2B3C4D). We looked into it and took action.",
        "Gracias por su reporte sobre un mensaje (caso 1A2B3C4D). Lo revisamos y tomamos medidas."],
      ['Your refund request on "Mow" closed because the job was cancelled or ended. Nothing was refunded through it.',
        'Su solicitud de reembolso de "Mow" se cerró porque el trabajo se canceló o terminó. No se devolvió nada con ella.'],
      ["Your professional license has been verified. The Licensed badge is live on your profile until December 10, 2026.",
        "Verificamos su licencia profesional. La insignia de licencia aparece en su perfil hasta el 10 de diciembre de 2026."],
      ['"Mow" was finished by fewer Helprs than you paid for, so for the unfilled spots $40 is being refunded to your card and $12.50 is back on your gift card balance, including that share of the tax.',
        'Terminaron "Mow" menos Helprs de los que pagó, así que por los lugares vacíos le devolvemos $40 a su tarjeta y $12.50 volvieron al saldo de su tarjeta de regalo, incluida esa parte del impuesto.'],
      ['"your job" was cancelled by our team.', 'Nuestro equipo canceló "su trabajo".'],
    ]) expect(noticeInSpanish(english)).toBe(spanish);
  });

  it("a message alert never re-writes the sender's own words; the app's words for a photo or a late line are Spanish", () => {
    for (const s of ["Thanks!", "Don't go.", "Did you get your item?"]) expect(noticeInSpanish(s, true)).toBe(s);
    expect(noticeInSpanish("Photo", true)).toBe("Foto");
    expect(noticeInSpanish("Running about 10 minutes late. Sorry for the wait.", true)).toBe("Voy unos 10 minutos tarde. Perdone la espera.");
    expect(pushTextInLanguage("es", "Ana P.", "Thanks!", true)).toEqual({ title: "Ana P.", body: "Thanks!" });
    // A member's alert is titled with their name; the app's own lines of that type still read in Spanish.
    expect(pushTextInLanguage("es", 'Ana P. · "Mow"', "Did you get your item?", true)).toEqual({ title: 'Ana P. · "Mow"', body: "Did you get your item?" });
    expect(pushTextInLanguage("es", "Unread message", 'Ana P. is waiting on your reply about "Mow". Next: open the message and reply.', true))
      .toEqual({ title: "Mensaje sin leer", body: 'Ana P. espera su respuesta sobre "Mow". Siguiente: abra el mensaje y responda.' });
    expect(pushTextInLanguage("es", "Job update", "Sent you a message.", true)).toEqual({ title: "Novedad del trabajo", body: "Le envió un mensaje." });
    const src = (f: string) => readFileSync(resolve(ROOT, f), "utf8");
    expect(src("supabase/functions/send-push-notification/index.ts")).toContain("payload.body, payload.thread_id === 'message')");
    expect(src("src/components/notificationPanel/arrivalAlert.ts")).toContain('noticeInSpanish(text, sendersOwnWords(n.type === "message", n.title))');
    expect(src("src/components/NotificationPanelView.tsx")).toContain('say(n.message, sendersOwnWords(n.type === "message", n.title))');
    // The two titles the app gives its own lines are the ones the database writes.
    const alerts = src("supabase/migrations/20261228084052_every_message_gets_its_alert.sql");
    for (const title of ["Job update", "Unread message"]) {
      expect(alerts).toContain(`'${title}'`);
      expect(sendersOwnWords(true, title)).toBe(false);
    }
  });

  it("the bell passes the message flag on: the sender's words stay theirs there too", async () => {
    setLang("es");
    await ensureLangLoaded();
    try {
      expect(spanishNotice("Thanks for the quick work.", true)).toBe("Thanks for the quick work.");
      expect(spanishNotice("Do not make it.", true)).toBe("Do not make it.");
      expect(spanishNotice("Do not make it.")).toBe("No lo prepare.");
      expect(spanishNotice("Photo", true)).toBe("Foto");
    } finally {
      setLang("en");
    }
  });

  it("notices of every side in one place: chat, jobs, Shops, and one that uses sentences of two sides", () => {
    for (const [english, spanish] of [
      // Chat words come first, even when a Shops or a job sentence says the same.
      ["Running about 10 minutes late. Sorry for the wait.", "Voy unos 10 minutos tarde. Perdone la espera."],
      // Shops: a shop's name that ends in a period, "2 × ...", a date with a year's words. My split never cuts it.
      ['Marie\'s Bakery Inc.: your order of 2 × "Lemon pie" and 1 more is for tomorrow, Thursday, December 31. Pick it up at the shop between 9:00 AM and 5:00 PM. The address is on your order.',
        'Marie\'s Bakery Inc.: su pedido de 2 × "Lemon pie" y 1 más es para mañana, jueves 31 de diciembre. Recójalo en la tienda entre las 9:00 AM y las 5:00 PM. La dirección está en su pedido.'],
      ["We took a link off your shop", "Quitamos un enlace de su tienda"],
      // Jobs: a title with a period inside. The Shops split never cuts it.
      ['Ana P. said yes: see "Mow. Rake" on Fri 11/6 at 3 PM. The address is on the job page.',
        'Ana P. dijo que sí: vea "Mow. Rake" el vie 6/11 a las 3 PM. La dirección está en la página del trabajo.'],
      // Releases 5 and 6: an edit that says the new day, a direct offer nobody took, a refund by our team, a new photo, a
      // license that ran out.
      ['The person who posted "Mow" changed the date and time and the place. It\'s now any day from Fri, Jan 1 to Sun, Jan 3 at 3 PM. Check it still works for you. Changed at 4:05 PM.',
        'La persona que publicó "Mow" cambió la fecha y la hora y el lugar. Ahora es cualquier día del vie 1 ene al dom 3 ene a las 3 PM. Revise si todavía le conviene. Cambió a las 4:05 PM.'],
      ['The person who posted "Mow" changed the date and time. It\'s now Fri, Jan 1 at 3 PM. Check it still works for you.',
        'La persona que publicó "Mow" cambió la fecha y la hora. Ahora es el vie 1 ene a las 3 PM. Revise si todavía le conviene.'],
      ['The Helpr you offered "Mow" to can\'t take it. Every spot still free is open to all Helprs.',
        'El Helpr a quien le ofreció "Mow" no puede tomarlo. Cada lugar que sigue libre está abierto para todos los Helprs.'],
      ['Our team refunded the person who posted "Mow", so you won\'t be paid for it. Questions? Contact support.',
        'Nuestro equipo le devolvió el dinero a la persona que publicó "Mow", así que a usted no se le pagará por él. ¿Preguntas? Escriba al equipo de ayuda.'],
      ['A photo was added to "Mow" after you said yes, so none of them show now. Have a look and choose again.',
        'Se agregó una foto a "Mow" después de que usted dijo que sí. Ninguna foto se muestra ahora. Mírelas y elija otra vez.'],
      ['Ana P.\'s license ran out January 5. We\'ve asked for the new one. If you need it for "Mow", check with them before the job.',
        'El documento de licencia de Ana P. venció el 5 de enero. Ya le pedimos el nuevo. Si lo necesita para "Mow", pregúntele antes del trabajo.'],
      ["It ran out January 5, so the badge is off your page. Send the new one and it goes back up once we've checked it.",
        "Venció el 5 de enero, así que la insignia ya no aparece en su página. Envíe la nueva y la pondremos de vuelta cuando la revisemos."],
      // One sentence of Shops and one of the rest of the app.
      ["Do not make it. You were not charged and this adds no strike.", "No lo prepare. No se le cobró y esto no agrega penalización."],
    ]) expect(noticeInSpanish(english)).toBe(spanish);
  });

  it("every Spanish notice says usted, on every side", () => {
    const tu = /(?<![\p{L}])(?:tú|tu|tus|ti|tuyo|tuya|puedes|tienes|quieres|necesitas|eres|estás)(?![\p{L}])/iu;
    const all = [...NOTICE_SHAPES, ...MESSAGE_SHAPES, ...SENTENCE_SHAPES, ...SHOP_NOTICE_SHAPES];
    expect(all.length).toBeGreaterThan(1000);
    expect(all.filter(([, spanish]) => tu.test(spanish)).map(([english]) => english)).toEqual([]);
  });

  it("one sentence nobody knows and the whole notice stays as written", () => {
    for (const s of ["Your payment stays held. A sentence nobody translated.", "A sentence nobody translated. Your payment stays held."]) {
      expect(noticeInSpanish(s)).toBe(s);
    }
  });

  const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
  const sql = (fn: string) => defs.get(fn)?.stmt ?? "";

  it("every status row the job writes in the chat reads in Spanish in the bell, with the job's title and without", () => {
    const rows = [...new Set([...sql("insert_job_status_system_message").matchAll(/'([✓▶✕⚠] [^']+)'/gu)].map((m) => m[1]))];
    expect(rows.length).toBeGreaterThanOrEqual(6);
    for (const row of rows) for (const s of [row, `${row}: "Mow. Rake"`]) {
      expect(noticeInSpanish(s), s).not.toBe(s);
      expect(noticeInSpanish(s), s).not.toMatch(/Work|Job|Hired|Dispute|open\b/);
    }
    expect(noticeInSpanish('▶ Work started: "Mow"')).toBe('▶ Trabajo iniciado: "Mow"');
  });

  it("every back-out notice reads in Spanish, first told and reminded, and never half of it", () => {
    const who = ["Ana P.", "Helpr support", "The person who posted it", "Your Helpr"];
    const late = "It's too late to hire someone else for that time. Pick a new date to keep it.";
    const unpaid = "Your payment for it didn't go through, so nobody can be hired yet. Open the job to pay again.";
    const visit = 'the Fri, Jan 1 visit of "Mow"';
    const texts = [
      'Your offer for "Mow" expired without an answer. It\'s open to everyone again.',
      `Your offer for ${visit} expired without an answer. Offer that date to someone new.`,
      'Your Helpr didn\'t answer in time for "Mow", and it\'s too late to hire someone else for that time. Pick a new date to keep it.',
      ...who.flatMap((w) => [
        ...["It's open to everyone again.", late, unpaid].flatMap((end) => [`${w} declined your offer for "Mow". ${end}`, `${w} cancelled "Mow" and won't be coming. ${end}`]),
        `${w} didn't confirm "Mow", so we reposted it to other Helprs. Your payment stays held for whoever you hire next. If nobody is hired before the start, it comes back to you.`,
        `${w} didn't confirm "Mow", and it's too late to hire someone else for that time. Pick a new date to keep it.`,
        `${w} cancelled "Mow". Don't go.`, `${w} cancelled ${visit}. Don't go that day.`,
        ...["Offer that date to someone new.", "It's too late to find someone else for that day."].flatMap((end) =>
          [`${w} declined ${visit}. ${end}`, `${w} cancelled ${visit} and won't be coming. ${end}`, `${w} didn't confirm ${visit}. ${end}`]),
      ]),
    ];
    const stop = "Tap Got it on the job to stop these reminders.";
    expect(sql("sweep_backout_notice_reminders")).toContain(stop);
    // Our words above are the database's: each distinctive piece is in one of the two functions that write them.
    const written = `${sql("backout_notice_text")} ${sql("backout_notice_text_now")}`.replace(/''/g, "'");
    for (const piece of ["too late to hire someone else for that time", "nobody can be hired yet"]) expect(written).toContain(piece);
    const english = /\b(cancelled|declined|didn|offer|payment|Don't|too late|Offer|support|person|Your|Tap|visit)\b/;
    const left = texts.flatMap((t) => [t, `${t} ${stop}`]).filter((t) => english.test(noticeInSpanish(t)));
    expect(left).toEqual([]);
    expect(noticeInSpanish(`Helpr support cancelled "Mow". Don't go. ${stop}`))
      .toBe('El equipo de ayuda de Helpr canceló "Mow". No vaya. Toque Entendido en el trabajo para dejar de recibir estos recordatorios.');
    // Unknown words before it: the whole notice stays as written.
    expect(noticeInSpanish(`A sentence nobody translated. ${stop}`)).toBe(`A sentence nobody translated. ${stop}`);
  });

  it("MNO-13: a reminder names the button that is on its step, in both languages", () => {
    const sweep = sql("sweep_jobs_needs_you_reminders");
    expect(sweep).toContain("Tap Mark fix done by %s, or our team steps in and decides your pay.");
    expect(sweep).not.toContain("Tap Mark fixed by %s");
    expect(readFileSync(resolve(ROOT, "src/pages/jobs/appliedJobCard/steps/RevisionStep.tsx"), "utf8")).toContain('"Mark fix done"');
    const words = es as Record<string, string>;
    const said = (s: string) => noticeInSpanish(s);
    expect(said('Ana P. asked you to fix something on "Mow". Tap Mark fix done by 5:00 PM today, or our team steps in and decides your pay.')).toContain(`Toque ${words["jh.face.fixDone"]} hoy`);
    expect(said('You said you\'d go back and fix "Mow" today. Tap Mark fixed when it\'s done.')).toContain(`Toque ${words["gu.h.markFixed"]} cuando`);
    expect(said('Ana P. says "Mow" wasn\'t done right. Tap Accept fix or Can\'t fix by 5:00 PM today, or our team decides.')).toContain(`Toque ${words["gu.h.acceptFix"]} o ${words["gu.h.cantFix"]} hoy`);
    expect(said('Ana P. says "Mow" is fixed. Tap It\'s fixed or Still not right by 5:00 PM today. No answer counts as fixed.')).toContain(`Toque ${words["gu.p.itsFixed"]} o ${words["gu.p.stillNotRight"]} hoy`);
    for (const k of ["cl.h.guarantee_fix", "cl.gu.fixOn"]) expect(words[k]).toContain(words["gu.h.markFixed"]);
  });
});
