/**
 * F260q (owner 11-11 "Spanish everything"; lead 11-11: server-written notices in Spanish, rendered on the client by
 * notice shape). noticeEs.ts re-writes each known English notice shape (titles and messages, picked from 60 days of
 * prod notices, most-seen first) in Spanish, carrying names, quoted titles, places and amounts over and re-writing
 * dates. The bell panel shows that Spanish when the reader chose Spanish, and the stored English otherwise.
 *
 * @mutate src/components/NotificationPanelView.tsx |   const say = (text: string, isMessage = false) => (lang === "es" ? noticeInSpanish(text, isMessage) : plainNoticeWords(text)); |   const say = (text: string, isMessage = false) => (void [lang, isMessage], text);
 * @mutate src/components/NotificationPanelView.tsx | {t("notif.unreadDot")}, </span>}\n                          {sayTitle(n)} | {t("notif.unreadDot")}, </span>}\n                          {n.title}
 * @mutate src/components/NotificationPanelView.tsx | <NotificationMessage text={say(n.message, sendersOwnWords(n.type === "message", n.title))} | <NotificationMessage text={n.message}
 * @mutate supabase/functions/_shared/noticeEs.ts |       vals[tok] = tok === "date" ? dateInSpanish(m[i + 1]) : m[i + 1]; |       vals[tok] = m[i + 1];
 * @mutate supabase/functions/_shared/noticeEs.ts |     return { re: new RegExp(`^${body}$`), tokens, spanish }; |     return { re: new RegExp(body), tokens, spanish };
 * @mutate src/lib/nativePush.ts |           toast(say(notification.title) \|\| t("notif.toastNew"), { |           toast(notification.title \|\| t("notif.toastNew"), {
 * @mutate supabase/functions/_shared/noticeEs.ts |       const word = (tok === "name" \|\| tok === "name2") ? NAME_WORDS[v.toLowerCase()] : undefined; |       const word = undefined as string \| undefined;
 * @mutate supabase/functions/_shared/noticeEs.ts |   ['{name} said no to your {amount} price on "{q}".', | ['{name} said NO to your {amount} price on "{q}".',
 * @mutate supabase/functions/_shared/noticeEs.ts |   "the seller": "el vendedor", |   "the sellers": "el vendedor",
 * @mutate supabase/functions/_shared/noticeEs.ts |   ['You accepted {name}\'s {amount} price for "{q}". | ['You accepted {name}\'s {amount} offer for "{q}".
 * @mutate supabase/functions/_shared/noticeEs.ts |       if (tok === "wd") vals[tok] = DAYS[m[i + 1]] ?? m[i + 1]; |       if (tok === "wd") vals[tok] = m[i + 1];
 * @mutate supabase/functions/_shared/noticeEs.ts |   "your helpr": "su Helpr", |   "your helprs": "su Helpr",
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { NOTICE_SHAPES, noticeInSpanish } from "@/lib/i18n/noticeEs";

const SAMPLE: Record<string, string> = {
  name: "Ana P.", name2: "Luc B.", q: "Mow the lawn", q2: "Rake leaves", place: "New Iberia", any: "Tue 10:00 PM",
  cat: "yard_work", amount: "$20.00", amount2: "$45", amount3: "$18.00", amount4: "$17.50", date: "Fri, Nov 6", time: "10:00 PM", n: "2",
  day: "December 10", // SHO-191: a Shops ready date, to_char(d, 'FMMonth FMDD')
  day2: "December 17", // SHO-348: a second such day (when a custom-order price ends)
  what: '"Pecan pralines" and 2 more', // SHO-489: what a Shops order is of
  fee: ", including the one-time $2.99 account setup fee (charged once per account)",
  next: "The shop brings it to you. Open Shops > Orders for the details.",
  fulltime: "Tuesday, December 10 at 9:00 AM",
  fulltime2: "Monday, December 9 at 12:00 AM", // SHO-273: when a free cancel ends
  ref: "1a2b3c4d", // Q1-06 review (DEC-160): an order's short id in an admin notice
  wd: "Thu", time2: "8:00 PM", // Q4-08 review: a deadline, to_char(.., 'FMDy FMHH12:MI AM')
  longdate: "Saturday, Dec 12", // Q5-31 review: the listing-rounds sweep day, to_char(d, 'FMDay, Mon FMDD')
  win: "Sat 12/5, 3–5 PM", // Q3-22 review (FTU-0813): a porch window as declutter_pickup_when writes it
  sday: "Feb 3, 2027", // HOM-33: a rent or deposit day
  longday: "Mar 3, 2027", // HOM-13: a second day in one notice (when a deposit is due back)
  lines: "\n- Carpet cleaning: $120.00", // HOM-33: what a landlord kept of a deposit
};
const fill = (tpl: string, vals: Record<string, string>) => tpl.replace(/\{([a-z0-9]+)\}/g, (_, k: string) => vals[k]);

describe("F260q: server-written notices in Spanish", () => {
  it("covers the most-seen notices (exact real shapes)", () => {
    expect(noticeInSpanish("New job posted")).toBe("Nuevo trabajo publicado");
    expect(noticeInSpanish('"Mow the lawn" was just posted in New Iberia.')).toBe('Se acaba de publicar "Mow the lawn" en New Iberia.');
    expect(noticeInSpanish("Your card is on hold for $85.00. You're only charged when you hire someone."))
      .toBe("Su tarjeta tiene una retención de $85.00. Solo se le cobra cuando contrata a alguien.");
    expect(noticeInSpanish('Thanks for approving "Deep clean". Your Helpr is paid Fri, Nov 6.'))
      .toBe('Gracias por aprobar "Deep clean". A su Helpr se le paga el vie 6 nov.');
    expect(noticeInSpanish("Hallie H. accepted your offer")).toBe("Hallie H. aceptó su oferta");
    // JOB-127: the released-hold notice's new words read in Spanish too.
    expect(noticeInSpanish('Nobody was hired for "Mow", so we released the hold on your card. You weren\'t charged. Your bank may show it as pending for a few days before it drops off.'))
      .toBe('No se contrató a nadie para "Mow", así que liberamos la retención de su tarjeta. No se le cobró. Su banco puede mostrarla como pendiente unos días antes de que desaparezca.');
    expect(noticeInSpanish('Hallie H. applied to "Rake". Next: review and pick a Helpr before it starts Mon, Nov 9 at 3:00 PM.'))
      .toBe('Hallie H. se postuló a "Rake". Siguiente: revise y elija un Helpr antes de que empiece el lun 9 nov a las 3:00 PM.');
  });

  it("every shape is reachable (no earlier shape swallows it) and leaves no token behind", () => {
    expect(NOTICE_SHAPES.length).toBeGreaterThan(150);
    for (const [english, spanish] of NOTICE_SHAPES) {
      const want = fill(spanish, { ...SAMPLE, date: "vie 6 nov", day: "10 de diciembre", day2: "17 de diciembre", wd: "jue", longdate: "sábado 12 dic", win: "sáb 12/5, 3–5 PM", sday: "3 feb 2027", longday: "3 mar 2027",
        what: '"Pecan pralines" y 2 más', fee: ", incluida la tarifa única de configuración de la cuenta de $2.99 (se cobra una sola vez por cuenta)",
        next: "La tienda se lo lleva. Abra Tiendas > Pedidos para ver los detalles.", fulltime: "martes 10 de diciembre a las 9:00 AM", fulltime2: "lunes 9 de diciembre a las 12:00 AM" });
      expect(noticeInSpanish(fill(english, SAMPLE)), english).toBe(want);
      expect(want, english).not.toMatch(/\{[a-z0-9]+\}/);
    }
  });

  it("the reserved notice says who accepted, and a departed member reads as un exmiembro (Builder 1, 2de8d159fe / 4c82c8a040)", () => {
    const tail = " Check out by Wed, Nov 11 at 2:00 PM to keep it: choose pickup or delivery, pick a day and time, and pay. Your card is not charged until you check out. If you miss it, the item goes back up for sale and that counts as a strike.";
    const tailEs = " Pague antes del mié 11 nov a las 2:00 PM para quedárselo: elija recogida o entrega, escoja un día y una hora, y pague. No se le cobra a su tarjeta hasta que pague. Si no lo hace, el artículo vuelve a estar a la venta y eso cuenta como una falta.";
    expect(noticeInSpanish("Reserved for you: check out in 24 hours")).toBe("Reservado para usted: pague en las próximas 24 horas");
    expect(noticeInSpanish(`Sam S. accepted your $35.00 offer for "Lamp".${tail}`)).toBe(`Sam S. aceptó su oferta de $35.00 por "Lamp".${tailEs}`);
    expect(noticeInSpanish(`The seller accepted your $35.00 offer for "Mirror".${tail}`)).toBe(`El vendedor aceptó su oferta de $35.00 por "Mirror".${tailEs}`);
    expect(noticeInSpanish(`You accepted Sam S.'s $35.00 price for "Rug".${tail}`)).toBe(`Usted aceptó el precio de $35.00 de Sam S. por "Rug".${tailEs}`);
    expect(noticeInSpanish(`You accepted the seller's $35.00 price for "Chair".${tail}`)).toBe(`Usted aceptó el precio de $35.00 del vendedor por "Chair".${tailEs}`);
    expect(noticeInSpanish('Cal C. accepted your $35.00 price for "Desk". They have 24 hours to check out and pay. We\'ll tell you when they pay.'))
      .toBe('Cal C. aceptó su precio de $35.00 por "Desk". Tiene 24 horas para pagar. Le avisaremos cuando pague.');
    expect(noticeInSpanish('The buyer accepted your $35.00 price for "Rug". They have 24 hours to check out and pay. We\'ll tell you when they pay.'))
      .toBe('El comprador aceptó su precio de $35.00 por "Rug". Tiene 24 horas para pagar. Le avisaremos cuando pague.');
    expect(noticeInSpanish('You earned $4.00 from a former member\'s sale of "Lamp". It is on its way to your payout account.'))
      .toBe('Ganó $4.00 de la venta de "Lamp" de un exmiembro. Va en camino a su cuenta de pagos.');
    expect(noticeInSpanish('The handover of "Lamp" is done. $40.00 sale · $4.00 to a former member (10%) · $36.00 to you. We send your $36.00 once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.'))
      .toBe('La entrega de "Lamp" está hecha. Venta de $40.00 · $4.00 para un exmiembro (10 %) · $36.00 para usted. Le enviamos sus $36.00 cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso.');
  });

  it("b1d's seller notices name the buyer, or a fallback word that is re-written too (lead 11-11)", () => {
    expect(noticeInSpanish('Ann S. offered $40.00 on "Oak lamp". Accept, decline or send a different price within 48 hours.'))
      .toBe('Ann S. ofreció $40.00 por "Oak lamp". Acepte, rechace o envíe otro precio en menos de 48 horas.');
    expect(noticeInSpanish('The buyer said no to your $40.00 price on "Oak lamp".')).toBe('El comprador rechazó su precio de $40.00 por "Oak lamp".');
    expect(noticeInSpanish('the buyer said no to your $40.00 price on "Oak lamp". Your listing is still up.'))
      .toBe('El comprador rechazó su precio de $40.00 por "Oak lamp". Su anuncio sigue publicado.');
    expect(noticeInSpanish('A buyer wants 3 of your items ($60.00 in all). Accept all or pick some within 48 hours.'))
      .toBe('Un comprador quiere 3 de sus artículos ($60.00 en total). Acepte todos o elija algunos en menos de 48 horas.');
    expect(noticeInSpanish('"Oak lamp" is held for the buyer at $40.00. They have 24 hours to check out and pay. We\'ll tell you when they pay.'))
      .toBe('"Oak lamp" está reservado para el comprador por $40.00. Tiene 24 horas para pagar. Le avisaremos cuando pague.');
    expect(noticeInSpanish('You did not answer the buyer\'s offer on "Oak lamp" within 48 hours, so it closed.'))
      .toBe('Usted no respondió a la oferta del comprador por "Oak lamp" en 48 horas, así que se cerró.');
    expect(noticeInSpanish('A former member took back their offer on "Oak lamp".')).toBe('Un exmiembro retiró su oferta por "Oak lamp".');
    // The literal shapes written before b1d still win over the {name} ones.
    expect(noticeInSpanish('The buyer took back their offer on "Oak lamp".')).toBe('El comprador retiró su oferta por "Oak lamp".');
    // The old wording stays a fallback.
    expect(noticeInSpanish('You got a $40.00 offer on "Oak lamp". Accept, decline or counter within 48 hours.'))
      .toBe('Recibió una oferta de $40.00 por "Oak lamp". Acepte, rechace o haga una contraoferta en menos de 48 horas.');
  });

  it("Q4-08 review (JOB-612/613/614/616, JOB-239): the confirm, repost and start notices as the server now writes them", () => {
    const es = noticeInSpanish;
    // JOB-612: Still on for tomorrow? to the Helpr, with and without a start time (sweep_dayof_confirm_reminders).
    expect(es('"Rake leaves" starts Fri, Nov 6 at 9:00 AM. Tap to confirm you\'ll be there by Fri 7:00 AM, or the job is reposted to other Helprs.'))
      .toBe('"Rake leaves" empieza el vie 6 nov a las 9:00 AM. Toque para confirmar que va a ir antes del vie a las 7:00 AM, o el trabajo se vuelve a ofrecer a otros Helprs.');
    expect(es('"Rake leaves" starts Fri, Nov 6. Tap to confirm you\'ll be there by Thu 10:00 PM, or the job is reposted to other Helprs.'))
      .toBe('"Rake leaves" empieza el vie 6 nov. Toque para confirmar que va a ir antes del jue a las 10:00 PM, o el trabajo se vuelve a ofrecer a otros Helprs.');
    // JOB-613: Still on for tomorrow? to the poster; the no-name fallback reads su Helpr.
    expect(es('"Rake leaves" starts Fri, Nov 6 at 9:00 AM. Tap to confirm it\'s still on so Lexi knows it\'s a go.'))
      .toBe('"Rake leaves" empieza el vie 6 nov a las 9:00 AM. Toque para confirmar que sigue en pie y que Lexi sepa que va.');
    expect(es('"Rake leaves" starts Fri, Nov 6. Tap to confirm it\'s still on so your Helpr knows it\'s a go.'))
      .toBe('"Rake leaves" empieza el vie 6 nov. Toque para confirmar que sigue en pie y que su Helpr sepa que va.');
    // JOB-613 + JOB-616: the poster's T-12h alert, with a start time and "any time".
    expect(es('"Rake leaves" starts Fri, Nov 6 at 9:00 AM and Lexi hasn\'t confirmed yet. Message Lexi from the job. If Lexi doesn\'t confirm by Fri 7:00 AM, we\'ll repost your job so other Helprs can apply. No need to cancel.'))
      .toBe('"Rake leaves" empieza el vie 6 nov a las 9:00 AM y Lexi todavía no ha confirmado. Escríbale a Lexi desde el trabajo. Si Lexi no confirma antes del vie a las 7:00 AM, volveremos a publicar su trabajo para que otros Helprs se postulen. No hace falta cancelar.');
    expect(es('"Rake leaves" is tomorrow (any time) and your Helpr hasn\'t confirmed yet. Message your Helpr from the job. If your Helpr doesn\'t confirm by Thu 10:00 PM, we\'ll repost your job so other Helprs can apply. No need to cancel.'))
      .toBe('"Rake leaves" es mañana (a cualquier hora) y su Helpr todavía no ha confirmado. Escríbale a su Helpr desde el trabajo. Si su Helpr no confirma antes del jue a las 10:00 PM, volveremos a publicar su trabajo para que otros Helprs se postulen. No hace falta cancelar.');
    // JOB-612 (3) + JOB-614: nudge_confirm, to the Helpr and to the poster, named and "They".
    expect(es('Sam asked you to confirm you\'ll be at "Rake leaves". Confirm by Fri 7:00 AM, or the job is reposted to other Helprs.'))
      .toBe('Sam le pidió que confirme que va a ir a "Rake leaves". Confirme antes del vie a las 7:00 AM, o el trabajo se vuelve a ofrecer a otros Helprs.');
    expect(es('They asked you to confirm you\'ll be at "Rake leaves". Confirm by Fri 7:00 AM, or the job is reposted to other Helprs.'))
      .toBe('Le pidieron que confirme que va a ir a "Rake leaves". Confirme antes del vie a las 7:00 AM, o el trabajo se vuelve a ofrecer a otros Helprs.');
    expect(es('Lexi asked you to confirm "Rake leaves" is still on. Next: tap Confirm so Lexi knows to come.'))
      .toBe('Lexi le pidió que confirme que "Rake leaves" sigue en pie. Siguiente: toque Confirmar para que Lexi sepa que debe ir.');
    expect(es('They asked you to confirm "Rake leaves" is still on. Next: tap Confirm so your Helpr knows to come.'))
      .toBe('Le pidieron que confirme que "Rake leaves" sigue en pie. Siguiente: toque Confirmar para que su Helpr sepa que debe ir.');
    // Q4-08 review: a job with no date has no deadline to name; the nudge says the rule in words.
    expect(es('Sam asked you to confirm you\'ll be at "Rake leaves". If you don\'t confirm 2 hours before the start, it\'s reposted to other Helprs.'))
      .toBe('Sam le pidió que confirme que va a ir a "Rake leaves". Si no confirma 2 horas antes de la hora de inicio, se vuelve a ofrecer a otros Helprs.');
    expect(es('They asked you to confirm you\'ll be at "Rake leaves". If you don\'t confirm 2 hours before the start, it\'s reposted to other Helprs.'))
      .toBe('Le pidieron que confirme que va a ir a "Rake leaves". Si no confirma 2 horas antes de la hora de inicio, se vuelve a ofrecer a otros Helprs.');
    // JOB-612 (2)(5): the 3-hourly reminder and the repost, to the Helpr.
    expect(es('Open "Rake leaves" and tap Confirm by Fri 7:00 AM, or the job is reposted to other Helprs.'))
      .toBe('Abra "Rake leaves" y toque Confirmar antes del vie a las 7:00 AM, o el trabajo se vuelve a ofrecer a otros Helprs.');
    expect(es("Job reposted")).toBe("Trabajo ofrecido de nuevo");
    // JOB-612 (review): the body that ships (20261205180016) ends "This isn't a strike."; the old "No strike." shape
    // was dead and its Spanish ("Sin falta" = "without fail") said the opposite, so it is gone.
    expect(es('You didn\'t confirm "Rake leaves" by Fri 7:00 AM, so it was reposted to other Helprs. Don\'t go. This isn\'t a strike.'))
      .toBe('No confirmó "Rake leaves" antes del vie a las 7:00 AM, así que se volvió a ofrecer a otros Helprs. No vaya. Esto no cuenta como una falta.');
    expect(es('You didn\'t confirm "Rake leaves" by Fri 7:00 AM, so it was reposted to other Helprs. Don\'t go. No strike.'))
      .not.toMatch(/Sin falta/);
    // JOB-239: the poster's bell row at the repost, named and with the Your Helpr fallback.
    expect(es("Your Helpr didn't confirm")).toBe("Su Helpr no confirmó");
    expect(es('Lexi didn\'t confirm "Rake leaves", so we reposted it to other Helprs. Your payment stays held for whoever you hire next. If nobody is hired before the start, it comes back to you.'))
      .toBe('Lexi no confirmó "Rake leaves", así que lo volvimos a ofrecer a otros Helprs. Su pago sigue retenido para la persona que contrate después. Si no contrata a nadie antes de la hora de inicio, se le devuelve.');
    expect(es('Your Helpr didn\'t confirm "Rake leaves", so we reposted it to other Helprs. Your payment stays held for whoever you hire next. If nobody is hired before the start, it comes back to you.'))
      .toBe('Su Helpr no confirmó "Rake leaves", así que lo volvimos a ofrecer a otros Helprs. Su pago sigue retenido para la persona que contrate después. Si no contrata a nadie antes de la hora de inicio, se le devuelve.');
    // JOB-612 (4)(7): sweep_helpr_start_reminders.
    expect(es('You have a job today at 9:00 AM: "Rake leaves". Confirm you\'ll be there by 7:00 AM, or the job is reposted to other Helprs.'))
      .toBe('Tiene un trabajo hoy a las 9:00 AM: "Rake leaves". Confirme que va a ir antes de las 7:00 AM, o el trabajo se vuelve a ofrecer a otros Helprs.');
    expect(es('You have a job today at 9:00 AM: "Rake leaves".')).toBe('Tiene un trabajo hoy a las 9:00 AM: "Rake leaves".');
    expect(es("Time to head out")).toBe("Hora de salir");
    expect(es('"Rake leaves" starts in about 45 minutes. Head out now and tap I\'m on my way.'))
      .toBe('"Rake leaves" empieza en unos 45 minutos. Salga ahora y toque Voy en camino.');
  });

  it("an unknown notice, or one with extra words, stays as written", () => {
    expect(noticeInSpanish("Something we never wrote before")).toBe("Something we never wrote before");
    expect(noticeInSpanish("New job posted today")).toBe("New job posted today");
    expect(noticeInSpanish("")).toBe("");
  });

  it("the bell panel shows the Spanish only to Spanish readers, for both title and message", () => {
    const view = blankComments(readFileSync("src/components/NotificationPanelView.tsx", "utf8"));
    expect(view).toContain('(lang === "es" ? noticeInSpanish(text, isMessage) : plainNoticeWords(text))'); // Q3-46 V-282: English gets everyday words
    // Q3-46 V-282 review: the English title is read with its message ("Checkout closed" means two things).
    expect(view).toContain('const sayTitle = (n: Notification) => (lang === "es" ? noticeInSpanish(n.title) : plainNoticeTitle(n.title, n.message));');
    // The words on the row and the name of the button that opens it.
    expect(view).toMatch(/<\/span>\}\s*\{sayTitle\(n\)\}/);
    expect(view).toContain("title={sayTitle(n)}");
    expect(view).toContain('<NotificationMessage text={say(n.message, sendersOwnWords(n.type === "message", n.title))} ');
  });

  it("the foreground push toast and the web's background notification follow the language too", () => {
    const push = blankComments(readFileSync("src/lib/nativePush.ts", "utf8"));
    expect(push).toContain("const theirs = sendersOwnWords(fromPerson, notification.title);"); // run for real in nativePush.bootRegister.test.tsx
    expect(push).toContain('const say = (text: string | undefined) => (text && getLang() === "es" ? noticeInSpanish(text, theirs) : text);');
    expect(push).toContain('toast(say(notification.title) || t("notif.toastNew"), {');
    expect(push).toContain("description: say(notification.body) || undefined,");
    // JOB-607 (Q4-61): the website's background notification is the server's web push alone (the page's own local
    // pop-up is gone), and the push sender writes it in the reader's language (pushInRecipientLanguage.test.ts).
    const web = blankComments(readFileSync("src/hooks/useRealtimePush.ts", "utf8"));
    expect(web).not.toContain("showLocalNotification");
    expect(blankComments(readFileSync("supabase/functions/send-push-notification/index.ts", "utf8"))).toContain("pushTextInLanguage(");
  });
});

describe("JOB-115 / JOB-120 (20261217110410): the poster's charged and bank-arrived notices read in Spanish", () => {
  it("titles and every message shape the trigger writes", () => {
    expect(noticeInSpanish("Your card was charged")).toBe("Se cobró a su tarjeta");
    expect(noticeInSpanish("Your bank payment arrived")).toBe("Llegó su pago bancario");
    expect(noticeInSpanish('Hallie H. accepted "Paint", so your card was charged $52.00, including the one-time $2.00 setup fee. We hold it until you approve the work.'))
      .toBe('Hallie H. aceptó "Paint", así que se cobró $52.00 a su tarjeta, incluida la tarifa única de configuración de $2.00. Lo retenemos hasta que usted apruebe el trabajo.');
    expect(noticeInSpanish('Hallie H. accepted "Mow", so your card was charged $40.00. We hold it until you approve the work.'))
      .toBe('Hallie H. aceptó "Mow", así que se cobró $40.00 a su tarjeta. Lo retenemos hasta que usted apruebe el trabajo.');
    expect(noticeInSpanish('Your bank payment for "Rake" arrived, so your job is posted. Nearby Helprs can see it now.'))
      .toBe('Llegó su pago bancario por "Rake", así que su trabajo está publicado. Los Helprs cercanos ya lo pueden ver.');
    expect(noticeInSpanish('Your bank payment for "Haul" arrived. We hold it until you approve the work.'))
      .toBe('Llegó su pago bancario por "Haul". Lo retenemos hasta que usted apruebe el trabajo.');
  });
});
