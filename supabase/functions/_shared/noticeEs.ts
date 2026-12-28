/**
 * Server-written notices in Spanish, for the app and the push sender (F260q, owner 11-11 "Spanish everything"; lead 11-11: render
 * notices in Spanish by type on the client). A notifications row holds only type / title / message, written in English
 * by Postgres and edge functions, with no template variables. So each known English shape below is matched whole and
 * re-written in Spanish, carrying over the parts that are the member's own words: names, quoted titles ("…"), places,
 * amounts. Dates and times are re-written too ("Fri, Nov 6" -> "vie 6 nov"). A row that matches no shape stays English
 * (nothing is guessed).
 *
 * Which shapes: read-only prod SQL (11-11), the 60 days' notices grouped by title and by message, most-seen first.
 * Tokens: {name} {name2} a person's name; {q} {q2} a quoted title (inside "…"); {amount} {amount2} "$12.34";
 * {date} "Fri, Nov 6" / "Mon Nov 9"; {time} "10:00 PM"; {place} a place or address; {n} a number; {cat} a job type.
 * {ref} an order's short id (the first 8 hex digits of its uuid, for admin notices).
 * Guard: src/test/noticesInSpanish.test.ts.
 */

import { MESSAGE_SHAPES, SENTENCE_SHAPES, sentencesOf, TITLE_WORDS, whenInSpanish } from "./noticeEsSentences.ts";
import { SHOP_NOTICE_SHAPES, SHOP_TOKEN_RE, shopSentences, shopTokenInSpanish } from "./noticeEsShops.ts";

type Shape = readonly [english: string, spanish: string];

// Titles first, then messages. Kept as one list: a template either matches the whole text or it doesn't.
export const NOTICE_SHAPES: readonly Shape[] = [
  // Round 4: a released card hold; its message is composed (refundNoticeInSpanish).
  ["Payment hold released: {amount}", "Retención liberada: {amount}"],
  // JOB-503 (20261222200207): a poster takes a Helpr off a crew, free or as a late cancel.
  ["Crew spot closed", "Lugar del equipo cerrado"],
  ["You took a crew member off \"{q}\" close to the start. {amount} of that spot's {amount2} share is for their time, and the spot stays closed. The rest of that share comes back to you when the job is done.", "Usted quitó a alguien del equipo de \"{q}\" poco antes del inicio. {amount} de los {amount2} de ese lugar son por su tiempo, y el lugar queda cerrado. El resto vuelve a usted cuando termine el trabajo."],
  ["You're no longer on this group job", "Ya no está en este trabajo en equipo"],
  ["{name} is still putting the crew together for \"{q}\" and took you off it close to the start, so you still get paid part of your share for your time. We send it when the job is settled.", "{name} todavía está armando el equipo para \"{q}\" y lo quitó poco antes del inicio, así que igual se le paga una porción de su parte por su tiempo. Se la enviamos cuando se cierre el trabajo."],
  ["{name} is still putting the crew together for \"{q}\" and took you off it. You haven't been charged and nothing is owed.", "{name} todavía está armando el equipo para \"{q}\" y lo quitó de él. No se le cobró nada y no debe nada."],
  ["Cancellation warning (1 of 2)", "Advertencia por cancelación (1 de 2)"],
  ["A Helpr who had committed to your job was taken off it. This is a warning; a second one is a final warning.", "Usted quitó a un Helpr que ya se había comprometido con su trabajo. Esta es una advertencia; la segunda será la última."],
  ["Final warning", "Última advertencia"],
  ["That is your second cancellation after a Helpr committed. One more and your account is restricted for 7 days while an admin reviews it.", "Es su segunda cancelación después de que un Helpr se comprometió. Una más y su cuenta quedará restringida por 7 días mientras un administrador la revisa."],
  ["Account restricted for 7 days", "Cuenta restringida por 7 días"],
  ["Third cancellation after a Helpr committed. Your account is restricted for 7 days and an admin is reviewing it. If you think this is wrong, email admin@louisianahelpr.com.", "Tercera cancelación después de que un Helpr se comprometió. Su cuenta queda restringida por 7 días y un administrador la está revisando. Si cree que es un error, escriba a admin@louisianahelpr.com."],
  ["No spots left on your job", "No quedan lugares en su trabajo"],
  ["Every spot on \"{q}\" is closed, so nobody can take it now. Cancel the job to get the rest of your money back.", "Todos los lugares de \"{q}\" están cerrados, así que nadie puede tomarlo ahora. Cancele el trabajo para recuperar el resto de su dinero."],
  // JOB-508 (20261222200206): a crew member who finished early, approved on their own after 24 hours.
  ['{name} finished their part', '{name} terminó su parte'],
  ['{name}\'s part was approved', 'Se aprobó la parte de {name}'],
  ['Your work was approved', 'Se aprobó su trabajo'],
  ['{name} finished their part of "{q}". Next: confirm their work by {date} at {time}. If you don\'t, it\'s approved on its own. If something is wrong, report a problem before then.', '{name} terminó su parte de "{q}". Siguiente: confirme su trabajo antes del {date} a las {time}. Si no lo hace, se aprueba solo. Si algo está mal, reporte un problema antes.'],
  ['{name} finished their part of "{q}". Next: confirm their work.', '{name} terminó su parte de "{q}". Siguiente: confirme su trabajo.'],
  ['Your part of "{q}" was approved on its own after 24 hours. You\'ll be paid on {date}.', 'Su parte de "{q}" se aprobó sola después de 24 horas. Se le paga el {date}.'],
  ['{name}\'s part of "{q}" was approved on its own after 24 hours. They\'re paid on {date}.', 'La parte de {name} en "{q}" se aprobó sola después de 24 horas. Se le paga el {date}.'],
  // JOB-417, JOB-505, FTU-0555 (20261222200201 to 20261222200204): backing out, a no-show and a crew that starts short.
  ['Your crew is starting', 'Su equipo está por empezar'],
  ['Your crew job is going ahead', 'Su trabajo en equipo sigue adelante'],
  ['Pick a new date', 'Elija una nueva fecha'],
  ['Your Helpr cancelled', 'Su Helpr canceló'],
  ['Your Helpr couldn\'t finish', 'Su Helpr no pudo terminar'],
  ['A Helpr left your crew', 'Un Helpr dejó su equipo'],
  ['"{q}" starts soon with the {n} of {any} Helprs who accepted. You can still hire for an open spot until 15 minutes before the start. You only pay for the Helprs who work it. Most of an empty spot\'s share comes back to your card after the job.', '"{q}" empieza pronto con {n} de {any} Helprs que aceptaron. Todavía puede contratar para un lugar libre hasta 15 minutos antes del inicio. Solo paga por los Helprs que lo trabajen. La mayor parte de un lugar vacío vuelve a su tarjeta después del trabajo.'],
  ['"{q}" is starting with the {n} of {any} Helprs who accepted. You only pay for the Helprs who work it. Most of an empty spot\'s share comes back to your card after the job.', '"{q}" empieza con {n} de {any} Helprs que aceptaron. Solo paga por los Helprs que lo trabajen. La mayor parte de un lugar vacío vuelve a su tarjeta después del trabajo.'],
  ['"{q}" is going ahead with {n} of {any} Helprs. Your pay doesn\'t change. Tap I\'m on my way when you head out.', '"{q}" sigue adelante con {n} de {any} Helprs. Su pago no cambia. Toque Voy en camino cuando salga.'],
  ['You reported a no-show on "{q}". Pick a new date by {date} at {time}, or the job is cancelled and you get every cent back, fees included.', 'Reportó que su Helpr no llegó a "{q}". Elija una nueva fecha antes del {date} a las {time}, o el trabajo se cancela y le devolvemos todo, cargos incluidos.'],
  ['Your Helpr can\'t make "{q}", and the start time has passed. Pick a new date by {date} at {time}, or the job is cancelled and you get every cent back, fees included.', 'Su Helpr no puede ir a "{q}" y la hora de inicio ya pasó. Elija una nueva fecha antes del {date} a las {time}, o el trabajo se cancela y le devolvemos todo, cargos incluidos.'],
  ['Your Helpr can\'t make "{q}". It\'s open to everyone again. Your payment stays protected for whoever you pick next.', 'Su Helpr no puede ir a "{q}". Está abierto para todos de nuevo. Su pago sigue protegido para la persona que elija.'],
  ['Your Helpr had to drop "{q}": {any} They never started, and the start time has passed. Pick a new date by {date} at {time}, or the job is cancelled and you get every cent back, fees included.', 'Su Helpr tuvo que dejar "{q}": {any} Nunca empezó y la hora de inicio ya pasó. Elija una nueva fecha antes del {date} a las {time}, o el trabajo se cancela y le devolvemos todo, cargos incluidos.'],
  ['Your Helpr had to drop "{q}": {any} They never started, and the start time has passed. If you don\'t hire someone else, the job is cancelled and you get every cent back, fees included.', 'Su Helpr tuvo que dejar "{q}": {any} Nunca empezó y la hora de inicio ya pasó. Si no contrata a otra persona, el trabajo se cancela y le devolvemos todo, cargos incluidos.'],
  ['Your Helpr had to drop "{q}": {any} They never started, so nothing was charged. The job is open to everyone again and your payment stays protected for whoever you pick next.', 'Su Helpr tuvo que dejar "{q}": {any} Nunca empezó, así que no se cobró nada. El trabajo está abierto para todos de nuevo y su pago sigue protegido para la persona que elija.'],
  ['Your Helpr had to stop work on "{q}": {any} Because work had already started, we\'re reviewing it. Your payment stays on hold until a decision is made, and you don\'t need to do anything.', 'Su Helpr tuvo que parar el trabajo en "{q}": {any} Como el trabajo ya había empezado, lo estamos revisando. Su pago queda retenido hasta que se decida, y usted no tiene que hacer nada.'],
  ['One of your Helprs can\'t make "{q}". The rest of your crew is still on. You can hire someone from your applicants for the open spot before it starts; if it stays empty, that spot\'s share is refunded to you once the job is done.', 'Uno de sus Helprs no puede ir a "{q}". El resto de su equipo sigue. Puede contratar a alguien de sus solicitantes para el lugar libre antes de que empiece; si queda vacío, esa parte se le reembolsa cuando termine el trabajo.'],
  ['One of your Helprs can\'t make "{q}". The rest of your crew is still on. If the spot stays empty, that spot\'s share is refunded to you once the job is done.', 'Uno de sus Helprs no puede ir a "{q}". El resto de su equipo sigue. Si el lugar queda vacío, esa parte se le reembolsa cuando termine el trabajo.'],
  ['One of your Helprs can\'t make "{q}". Their spot is open to everyone again.', 'Uno de sus Helprs no puede ir a "{q}". Su lugar está abierto para todos de nuevo.'],
  // MSG-14 (audit 12-25): payment, card, dispute and suspension notices that reached a Spanish-speaking member in
  // English, and the notices reworded with them (MSG-01, MSG-06, MSG-11). Guard: src/test/mustActNoticesAreEmailed.test.ts.
  ["Payment failed", "El pago no se pudo hacer"],
  ["Your payout wasn't approved", "Su pago no fue aprobado"],
  ["Your visit payment couldn't be refunded", "No se pudo reembolsar el pago de su visita"],
  ["Your visit charge couldn't be refunded", "No se pudo reembolsar el cobro de su visita"],
  ["Booking didn't go through", "La reservación no se completó"],
  ["Your booking didn't go through", "Su reservación no se completó"],
  ["Dispute closed by the card holder's bank", "El banco del titular cerró la disputa"],
  ["The payment for \"{q}\" didn't go through, so you aren't booked. Nothing is owed and no strike.", "El pago por \"{q}\" no se pudo hacer, así que no quedó reservado. No se debe nada y no cuenta como falta."],
  ["Your card didn't go through, so {name} isn't booked for \"{q}\". Nothing was charged. Update your payment to open the job again.", "Su tarjeta no pasó, así que {name} no quedó reservado para \"{q}\". No se le cobró nada. Actualice su pago para abrir el trabajo de nuevo."],
  ["Your bank payment failed", "Su pago bancario no se pudo hacer"],
  ["Bank payment failed, job cancelled", "Falló el pago bancario, trabajo cancelado"],
  ["Job payment failed", "Falló el pago del trabajo"],
  ["A refund didn't go through", "Un reembolso no se completó"],
  ["Payout account needs attention", "Su cuenta de pagos necesita atención"],
  ["Your payout didn't go through", "Su pago no se completó"],
  ["We couldn't send your payout", "No pudimos enviarle su pago"],
  ["Payout sent", "Pago enviado"],
  ["We couldn't charge for your next visit", "No pudimos cobrar su próxima visita"],
  ["Tap to pay for your next visit", "Toque para pagar su próxima visita"],
  ["Your next visit isn't booked", "Su próxima visita no está reservada"],
  ["Your next visit isn't booked yet", "Su próxima visita todavía no está reservada"],
  ["Crew offer expired: payment needed", "La oferta del equipo venció: falta el pago"],
  ["Offer expired: payment needed", "La oferta venció: falta el pago"],
  ["Offer expired: job reopened", "La oferta venció: el trabajo se abrió de nuevo"],
  ["Offer expired: spot reopened", "La oferta venció: el lugar se abrió de nuevo"],
  ["Offer declined: job reopened", "Oferta rechazada: el trabajo se abrió de nuevo"],
  ["Offer declined: payment needed", "Oferta rechazada: falta el pago"],
  ["Offer declined: pick a new date", "Oferta rechazada: elija una nueva fecha"],
  ["Job cancelled: you're paid for your time", "Trabajo cancelado: se le paga por su tiempo"],
  ["Job cancelled — you'll be compensated", "Trabajo cancelado: se le paga por su tiempo"],
  ["A date opened up: pick it up", "Se abrió una fecha: tómela"],
  ["A date opened up — pick it up", "Se abrió una fecha: tómela"],
  ["Warning: keep it on Helpr", "Advertencia: manténgalo en Helpr"],
  ["Your account is paused for 7 days", "Su cuenta está en pausa por 7 días"],
  ["Account suspended for 7 days", "Cuenta suspendida por 7 días"],
  ["Account suspended for 30 days", "Cuenta suspendida por 30 días"],
  ["⛔ Account restricted for 7 days", "⛔ Cuenta restringida por 7 días"],
  ["Our team will decide this dispute", "Nuestro equipo decidirá esta disputa"],
  ["Dispute resolved: payment released", "Disputa resuelta: pago enviado"],
  ["Dispute settled: your share was sent", "Disputa resuelta: su parte va en camino"],
  ["Dispute settled: your gift is back", "Disputa resuelta: su regalo está de vuelta"],
  ["Settled as agreed: your share was sent", "Resuelto como acordaron: su parte va en camino"],
  ["Settled as agreed: your gift is back", "Resuelto como acordaron: su regalo está de vuelta"],
  ["Dispute closed by your bank", "Su banco cerró la disputa"],
  ["Dispute closed: the payment was refunded", "Disputa cerrada: se reembolsó el pago"],
  ["Your card hold didn't go through", "No se pudo retener el pago en su tarjeta"],
  ["Your payment didn't go through", "Su pago no se pudo hacer"],
  ["Confirm your card", "Confirme su tarjeta"],
  ["Confirm your card to keep your job listed", "Confirme su tarjeta para mantener su trabajo publicado"],
  ["Waiting on payment", "Esperando el pago"],
  ["You can accept now", "Ya puede aceptar"],
  ["We couldn't hold your card for \"{q}\", so nobody can be hired yet. Open the job and tap Pay to post to use another card.", "No pudimos retener el pago en su tarjeta para \"{q}\", así que todavía no se puede contratar a nadie. Abra el trabajo y toque Pagar para publicar para usar otra tarjeta."],
  ["We couldn't charge your card for \"{q}\", so the hire didn't go through. Your card was not charged and the hold is released. Open the job and tap Pay to post to pay again.", "No pudimos cobrar a su tarjeta por \"{q}\", así que la contratación no se completó. No se le cobró a su tarjeta y la retención se liberó. Abra el trabajo y toque Pagar para publicar para pagar de nuevo."],
  ["Your bank needs you to confirm your card for \"{q}\" before you can hire. Open the job and tap Pay to post to pay with your card again.", "Su banco necesita que confirme su tarjeta para \"{q}\" antes de contratar. Abra el trabajo y toque Pagar para publicar para pagar con su tarjeta de nuevo."],
  ["The hold on your card for \"{q}\" ends in about 2 days. Open the job and tap Confirm your card to hold the same amount again. The old hold is released and you're only charged when you hire someone.", "La retención en su tarjeta para \"{q}\" termina en unos 2 días. Abra el trabajo y toque Confirmar su tarjeta para retener la misma cantidad otra vez. La retención anterior se libera y solo se le cobra cuando contrata a alguien."],
  ["Your payment for \"{q}\" didn't go through, so the job isn't posted. Tap to try again with another card; your details are filled in.", "Su pago por \"{q}\" no se pudo hacer, así que el trabajo no está publicado. Toque para intentarlo con otra tarjeta; sus datos ya están llenos."],
  ["Your bank payment for \"{q}\" didn't go through, so this job isn't paid for. You haven't been charged. We've let your crew know.", "Su pago bancario por \"{q}\" no se pudo hacer, así que este trabajo no está pagado. No se le cobró. Ya le avisamos a su equipo."],
  ["Your bank payment for \"{q}\" didn't go through, so this job isn't paid for. You haven't been charged. We've let your Helpr know.", "Su pago bancario por \"{q}\" no se pudo hacer, así que este trabajo no está pagado. No se le cobró. Ya le avisamos a su Helpr."],
  ["Your bank payment for \"{q}\" didn't go through, so this job isn't paid for and Helprs can't see it or be hired for it. You haven't been charged. Tap to post it again with a card; your details are filled in.", "Su pago bancario por \"{q}\" no se pudo hacer, así que este trabajo no está pagado y los Helprs no pueden verlo ni ser contratados. No se le cobró. Toque para publicarlo de nuevo con una tarjeta; sus datos ya están llenos."],
  ["Your bank payment for \"{q}\" didn't go through, so the job has been cancelled. You haven't been charged anything. Tap here to post it again with the details filled in.", "Su pago bancario por \"{q}\" no se pudo hacer, así que el trabajo se canceló. No se le cobró nada. Toque aquí para publicarlo de nuevo con los datos ya llenos."],
  ["Your bank payment for \"{q}\" didn't go through, so the job has been cancelled. You haven't been charged anything. We've let your Helpr know. Tap here to post it again with the details filled in.", "Su pago bancario por \"{q}\" no se pudo hacer, así que el trabajo se canceló. No se le cobró nada. Ya le avisamos a su Helpr. Toque aquí para publicarlo de nuevo con los datos ya llenos."],
  ["Your bank payment for \"{q}\" didn't go through, so the job has been cancelled. You haven't been charged anything. We've let your Helprs know. Tap here to post it again with the details filled in.", "Su pago bancario por \"{q}\" no se pudo hacer, así que el trabajo se canceló. No se le cobró nada. Ya les avisamos a sus Helprs. Toque aquí para publicarlo de nuevo con los datos ya llenos."],
  ["Your bank payment for \"{q}\" didn't go through, so the job has been cancelled. You haven't been charged anything. Your gift card is back in your account. Tap here to post it again with the details filled in.", "Su pago bancario por \"{q}\" no se pudo hacer, así que el trabajo se canceló. No se le cobró nada. Su tarjeta de regalo está de vuelta en su cuenta. Toque aquí para publicarlo de nuevo con los datos ya llenos."],
  ["Your bank payment for \"{q}\" didn't go through, so the job has been cancelled. You haven't been charged anything. Your gift card is back in your account. We've let your Helpr know. Tap here to post it again with the details filled in.", "Su pago bancario por \"{q}\" no se pudo hacer, así que el trabajo se canceló. No se le cobró nada. Su tarjeta de regalo está de vuelta en su cuenta. Ya le avisamos a su Helpr. Toque aquí para publicarlo de nuevo con los datos ya llenos."],
  ["Your bank payment for \"{q}\" didn't go through, so the job has been cancelled. You haven't been charged anything. Your gift card is back in your account. We've let your Helprs know. Tap here to post it again with the details filled in.", "Su pago bancario por \"{q}\" no se pudo hacer, así que el trabajo se canceló. No se le cobró nada. Su tarjeta de regalo está de vuelta en su cuenta. Ya les avisamos a sus Helprs. Toque aquí para publicarlo de nuevo con los datos ya llenos."],
  ["The payment for \"{q}\" didn't go through, so the payout for it is on hold. We'll let you know what happens next.", "El pago por \"{q}\" no se pudo hacer, así que lo que le corresponde está retenido. Le avisaremos qué sigue."],
  ["The payment for \"{q}\" didn't go through, so the job isn't paid for. Please stop work on it for now; we'll let you know if it's paid again.", "El pago por \"{q}\" no se pudo hacer, así que el trabajo no está pagado. Por favor deje de trabajar en él por ahora; le avisaremos si lo pagan de nuevo."],
  ["The payment for \"{q}\" didn't go through, so the job isn't paid for. Please don't start work on it; we'll let you know if it's paid again.", "El pago por \"{q}\" no se pudo hacer, así que el trabajo no está pagado. Por favor no empiece; le avisaremos si lo pagan de nuevo."],
  ["The {amount} refund for \"{q}\" was not completed by the bank, so the money has not reached you yet. Our team has been alerted and will send it to you again; you don't need to do anything.", "El banco no completó el reembolso de {amount} por \"{q}\", así que el dinero todavía no le llega. Nuestro equipo ya lo sabe y se lo enviará otra vez; no tiene que hacer nada."],
  ["\"{q}\" on {date} wasn't booked because the payment didn't go through. Update your card so your next visits can be booked.", "\"{q}\" del {date} no se reservó porque el pago no se pudo hacer. Actualice su tarjeta para que se puedan reservar sus próximas visitas."],
  ["\"{q}\" on {date} wasn't booked because the payment on your card ending in {n} didn't go through. Update your card so your next visits can be booked.", "\"{q}\" del {date} no se reservó porque el pago con su tarjeta que termina en {n} no se pudo hacer. Actualice su tarjeta para que se puedan reservar sus próximas visitas."],
  ["\"{q}\" on {date} is {amount}. Payments this size need you to confirm them, so tap to pay and we'll book the visit.", "\"{q}\" del {date} cuesta {amount}. Los pagos de este tamaño necesitan su confirmación: toque para pagar y reservamos la visita."],
  ["\"{q}\" on {date} couldn't be set up, so it's not on your schedule. Please don't head out for it. We'll let you know if it gets booked.", "\"{q}\" del {date} no se pudo organizar, así que no está en su agenda. Por favor no salga. Le avisaremos si se reserva."],
  ["{amount} for \"{q}\" is on its way to your bank.", "{amount} por \"{q}\" va en camino a su banco."],
  ["Your payment for \"{q}\" didn't go through before the offer ran out, so nobody was hired. Open the job to pay again.", "Su pago por \"{q}\" no se pudo hacer antes de que venciera la oferta, así que no se contrató a nadie. Abra el trabajo para pagar de nuevo."],
  ["Your Helpr didn't answer in time for \"{q}\", and it's too late to hire someone else for that time. Pick a new date to keep it.", "Su Helpr no respondió a tiempo para \"{q}\", y ya es tarde para contratar a otra persona a esa hora. Elija una nueva fecha para conservarlo."],
  ["Your Helpr turned down \"{q}\". It's open to everyone again, so you can pick somebody else.", "Su Helpr rechazó \"{q}\". Está abierto para todos de nuevo, así que puede elegir a otra persona."],
  ["Your Helpr turned down \"{q}\". It's too late to hire someone else for that time. Pick a new date to keep it.", "Su Helpr rechazó \"{q}\". Ya es tarde para contratar a otra persona a esa hora. Elija una nueva fecha para conservarlo."],
  ["Your Helpr turned down \"{q}\". Your payment for it didn't go through, so nobody can be hired yet. Open the job to pay again.", "Su Helpr rechazó \"{q}\". Su pago no se pudo hacer, así que todavía no se puede contratar a nadie. Abra el trabajo para pagar de nuevo."],
  ["{name} declined your offer for \"{q}\". It's open to everyone again.", "{name} rechazó su oferta para \"{q}\". Está abierto para todos de nuevo."],
  ["{name} cancelled \"{q}\" and won't be coming. It's open to everyone again.", "{name} canceló \"{q}\" y no va a ir. Está abierto para todos de nuevo."],
  ["{name} declined your offer for \"{q}\". It's too late to hire someone else for that time. Pick a new date to keep it.", "{name} rechazó su oferta para \"{q}\". Ya es tarde para contratar a otra persona a esa hora. Elija una nueva fecha para conservarlo."],
  ["{name} cancelled \"{q}\" and won't be coming. It's too late to hire someone else for that time. Pick a new date to keep it.", "{name} canceló \"{q}\" y no va a ir. Ya es tarde para contratar a otra persona a esa hora. Elija una nueva fecha para conservarlo."],
  ["{name} declined your offer for \"{q}\". Your payment for it didn't go through, so nobody can be hired yet. Open the job to pay again.", "{name} rechazó su oferta para \"{q}\". Su pago no se pudo hacer, así que todavía no se puede contratar a nadie. Abra el trabajo para pagar de nuevo."],
  ["{name} cancelled \"{q}\" and won't be coming. Your payment for it didn't go through, so nobody can be hired yet. Open the job to pay again.", "{name} canceló \"{q}\" y no va a ir. Su pago no se pudo hacer, así que todavía no se puede contratar a nadie. Abra el trabajo para pagar de nuevo."],
  ["{name} cancelled the {date} visit of \"{q}\" and won't be coming. Offer that date to someone new.", "{name} canceló la visita del {date} de \"{q}\" y no va a ir. Ofrezca esa fecha a otra persona."],
  ["{name} declined the {date} visit of \"{q}\". Offer that date to someone new.", "{name} rechazó la visita del {date} de \"{q}\". Ofrezca esa fecha a otra persona."],
  ["Your offer for the {date} visit of \"{q}\" expired without an answer. Offer that date to someone new.", "Su oferta para la visita del {date} de \"{q}\" venció sin respuesta. Ofrezca esa fecha a otra persona."],
  ["{name} cancelled the {date} visit of \"{q}\" and won't be coming. It's too late to find someone else for that day.", "{name} canceló la visita del {date} de \"{q}\" y no va a ir. Ya es tarde para encontrar a otra persona para ese día."],
  ["{name} declined the {date} visit of \"{q}\". It's too late to find someone else for that day.", "{name} rechazó la visita del {date} de \"{q}\". Ya es tarde para encontrar a otra persona para ese día."],
  ["Your offer for the {date} visit of \"{q}\" expired without an answer. It's too late to find someone else for that day.", "Su oferta para la visita del {date} de \"{q}\" venció sin respuesta. Ya es tarde para encontrar a otra persona para ese día."],
  ["\"{q}\" was cancelled by the person who posted it. Don't go. You'll receive about {amount} for the time you set aside, on its way within the hour.", "La persona que publicó \"{q}\" lo canceló. No vaya. Recibirá unos {amount} por el tiempo que apartó, y va en camino dentro de una hora."],
  ["\"{q}\" was cancelled by the person who posted it. Don't go. Your part for the time you set aside comes to under $1, so there is no payment for it.", "La persona que publicó \"{q}\" lo canceló. No vaya. Su parte por el tiempo que apartó es menos de $1, así que no hay pago."],
  ["\"{q}\" was cancelled by the person who posted it. Don't go. Your account is on hold, so there is no payment for it.", "La persona que publicó \"{q}\" lo canceló. No vaya. Su cuenta está en pausa, así que no hay pago."],
  ["\"{q}\" was cancelled by the person who posted it. Don't go. It was more than 24 hours out, so there is no payment for it.", "La persona que publicó \"{q}\" lo canceló. No vaya. Faltaban más de 24 horas, así que no hay pago."],
  ["\"{q}\" was cancelled by the person who posted it before your ID was verified, so there is no payment for it. Don't go.", "La persona que publicó \"{q}\" lo canceló antes de que se verificara su identificación, así que no hay pago. No vaya."],
  ["Your direct offer for \"{q}\" was declined. It's too late to hire someone else for that time. Pick a new date to keep it.", "Rechazaron su oferta directa para \"{q}\". Ya es tarde para contratar a otra persona a esa hora. Elija una nueva fecha para conservarlo."],
  ["\"{q}\" was cancelled by the person who posted it before you accepted it, so there is no payment for it.", "La persona que publicó \"{q}\" lo canceló antes de que usted lo aceptara, así que no hay pago."],
  ["\"{q}\" was cancelled by the person who posted it before you confirmed your spot, so there is no payment for it.", "La persona que publicó \"{q}\" lo canceló antes de que usted confirmara su lugar, así que no hay pago."],
  ["\"{q}\" was cancelled. Don't go. Because it was cancelled late, you'll be paid for your time; it settles within the hour, and the amount shows in your Earnings.", "\"{q}\" se canceló. No vaya. Como se canceló tarde, se le paga por su tiempo; se procesa dentro de una hora y la cantidad aparece en sus Ganancias."],
  ["\"{q}\" was cancelled because the other person on it can no longer use Louisiana Helpr. Don't go. It was cancelled late, so you'll receive about {amount} for your time, on its way within the hour.", "\"{q}\" se canceló porque la otra persona ya no puede usar Louisiana Helpr. No vaya. Se canceló tarde, así que recibirá unos {amount} por su tiempo, y va en camino dentro de una hora."],
  ["\"{q}\" was cancelled because the other person on it can no longer use Louisiana Helpr. Don't go. It was cancelled late, but your part for your time comes to under $1, so there is no payment for it.", "\"{q}\" se canceló porque la otra persona ya no puede usar Louisiana Helpr. No vaya. Se canceló tarde, pero su parte por su tiempo es menos de $1, así que no hay pago."],
  ["\"{q}\" was cancelled because the other person on it can no longer use Louisiana Helpr. Don't go.", "\"{q}\" se canceló porque la otra persona ya no puede usar Louisiana Helpr. No vaya."],
  ["\"{q}\" was cancelled because the payment for it didn't go through. Please don't start work on it. This doesn't count against you.", "\"{q}\" se canceló porque el pago no se pudo hacer. Por favor, no empiece el trabajo. Esto no cuenta en su contra."],
  ["\"{q}\" was cancelled because the payment for it didn't go through. Please stop work on it. This doesn't count against you.", "\"{q}\" se canceló porque el pago no se pudo hacer. Por favor, deje de trabajar en él. Esto no cuenta en su contra."],
  ["Your {amount} payout didn't go through. We'll try again automatically. If it keeps failing, check your payout account in You → Money.", "Su pago de {amount} no se completó. Lo intentaremos de nuevo automáticamente. Si sigue fallando, revise su cuenta de pagos en Perfil › Dinero."],
  ["Your {amount} payout didn't go through. We're looking into it and will contact you.", "Su pago de {amount} no se completó. Lo estamos revisando y nos comunicaremos con usted."],
  ["Your payout of {amount} didn't go through. Update your bank account in You → Money.", "Su pago de {amount} no se completó. Actualice su cuenta de banco en Perfil › Dinero."],
  ["This is your second reliability strike. If you back out of one more job you accepted, your account is suspended for 7 days.", "Es su segunda falta de confiabilidad. Si se retira de un trabajo más que aceptó, su cuenta se suspende por 7 días."],
  ["Third reliability strike. Your account is suspended for 7 days. A fourth strike restricts your account again while an admin decides whether to ban it permanently. If you think this is wrong, email admin@louisianahelpr.com.", "Tercera falta de confiabilidad. Su cuenta está suspendida por 7 días. Una cuarta falta restringe su cuenta otra vez mientras un administrador decide si la cierra para siempre. Si cree que es un error, escriba a admin@louisianahelpr.com."],
  ["Fourth reliability strike. Your account is restricted for 7 days and an admin is reviewing it for a permanent ban. If you think this is wrong, email admin@louisianahelpr.com.", "Cuarta falta de confiabilidad. Su cuenta está restringida por 7 días y un administrador revisa si se cierra para siempre. Si cree que es un error, escriba a admin@louisianahelpr.com."],
  ["Third blocked message. Your account is restricted for 7 days and an admin is reviewing it. If you think the filter got this wrong, email admin@louisianahelpr.com.", "Tercer mensaje bloqueado. Su cuenta está restringida por 7 días y un administrador la está revisando. Si cree que el filtro se equivocó, escriba a admin@louisianahelpr.com."],
  ["Your message was hidden from the other person. That is your third flagged message, so your account is restricted for 7 days and an admin is reviewing it. If you think the filter got this wrong, email admin@louisianahelpr.com.", "Su mensaje se ocultó a la otra persona. Es su tercer mensaje marcado, así que su cuenta está restringida por 7 días y un administrador la está revisando. Si cree que el filtro se equivocó, escriba a admin@louisianahelpr.com."],
  ["A second no-show was reported against you. Your account is restricted for 7 days while an admin reviews it. If you think this is wrong, email admin@louisianahelpr.com.", "Se reportó por segunda vez que usted no llegó. Su cuenta está restringida por 7 días mientras un administrador la revisa. Si cree que es un error, escriba a admin@louisianahelpr.com."],
  ["The dispute on \"{q}\" was escalated. Our team will decide it. The payment stays on hold until then.", "La disputa sobre \"{q}\" pasó a nuestro equipo, que la decidirá. El pago sigue retenido hasta entonces."],
  ["The dispute on \"{q}\" was not settled within 72 hours, so our team will decide it. The payment stays on hold until then.", "La disputa sobre \"{q}\" no se resolvió en 72 horas, así que la decidirá nuestro equipo. El pago sigue retenido hasta entonces."],
  ["A dispute was opened on \"{q}\". The payment is on hold while it is reviewed. Add your side so our team hears from you both.", "Se abrió una disputa sobre \"{q}\". El pago está retenido mientras se revisa. Agregue su versión para que nuestro equipo los escuche a los dos."],
  ["\"{q}\": you still haven't marked it done, so you haven't been paid. Tap Mark it done, or report a problem if you couldn't finish.", "\"{q}\": todavía no lo ha marcado como terminado, así que no se le ha pagado. Toque Marcar como terminado, o reporte un problema si no pudo terminar."],
  ["\"{q}\": its scheduled time has passed. Tap Mark it done so your payment can be released.", "\"{q}\": ya pasó la hora programada. Toque Marcar como terminado para que se libere su pago."],
  ["\"{q}\": nobody marked this job done, so our team is reviewing it. The payment stays on hold until a person decides; nothing has been released or refunded.", "\"{q}\": nadie marcó este trabajo como terminado, así que nuestro equipo lo está revisando. El pago sigue retenido hasta que una persona decida; no se ha enviado ni reembolsado nada."],
  ["\"{q}\": they checked in {any} ft from the map pin. If they're there, tap Confirm they've arrived, or report a problem.", "\"{q}\": marcó su llegada a {any} pies del punto en el mapa. Si está ahí, toque Confirmar que llegó, o reporte un problema."],
  ["Someone you referred upgraded to {any}, so you earned $10.", "Alguien que usted refirió subió a {any}, así que ganó $10."],
  ["\"{q}\": the person who posted this job hasn't confirmed your arrival, so our team is reviewing it.", "\"{q}\": la persona que publicó este trabajo no ha confirmado su llegada, así que nuestro equipo lo está revisando."],
  // ── Titles ──
  // DEC-473 (fix queue Q4-99, 20261211190000): chat alerts name who wrote and which item. Two-item and "more items" forms first,
  // so the single-item shape's greedy {q} never swallows them.
  // FTUD-149 (20261212015807): the one unread-chat reminder, in softer words. Same item forms, two-item and "more" first.
  ['{name} wrote to you about "{q}" and "{q2}". Reply when you get a chance.', '{name} le escribió sobre "{q}" y "{q2}". Responda cuando pueda.'],
  ['{name} wrote to you about "{q}" and {n} more items. Reply when you get a chance.', '{name} le escribió sobre "{q}" y {n} artículos más. Responda cuando pueda.'],
  ['{name} wrote to you about "{q}". Reply when you get a chance.', '{name} le escribió sobre "{q}". Responda cuando pueda.'],
  ['{name} wrote to you about your item. Reply when you get a chance.', '{name} le escribió sobre su artículo. Responda cuando pueda.'],
  ['{name} wrote to you about your Declutter item. Reply when you get a chance.', '{name} le escribió sobre su artículo de Declutter. Responda cuando pueda.'],
  ['{name} is waiting on your reply about "{q}" and "{q2}". Open the chat to answer.', '{name} espera su respuesta sobre "{q}" y "{q2}". Abra el chat para responder.'],
  ['{name} is waiting on your reply about "{q}" and {n} more items. Open the chat to answer.', '{name} espera su respuesta sobre "{q}" y {n} artículos más. Abra el chat para responder.'],
  ['{name} is waiting on your reply about "{q}". Open the chat to answer.', '{name} espera su respuesta sobre "{q}". Abra el chat para responder.'],
  ['{name} is waiting on your reply about your item. Open the chat to answer.', '{name} espera su respuesta sobre su artículo. Abra el chat para responder.'],
  ['{name} is waiting on your reply about your Declutter item. Open the chat to answer.', '{name} espera su respuesta sobre su artículo de Declutter. Abra el chat para responder.'],
  ['{name} is still waiting on your reply about "{q}" and "{q2}". Open the chat to answer.', '{name} todavía espera su respuesta sobre "{q}" y "{q2}". Abra el chat para responder.'],
  ['{name} is still waiting on your reply about "{q}" and {n} more items. Open the chat to answer.', '{name} todavía espera su respuesta sobre "{q}" y {n} artículos más. Abra el chat para responder.'],
  ['{name} is still waiting on your reply about "{q}". Open the chat to answer.', '{name} todavía espera su respuesta sobre "{q}". Abra el chat para responder.'],
  ['{name} is still waiting on your reply about your item. Open the chat to answer.', '{name} todavía espera su respuesta sobre su artículo. Abra el chat para responder.'],
  ['{name} is still waiting on your reply about your Declutter item. Open the chat to answer.', '{name} todavía espera su respuesta sobre su artículo de Declutter. Abra el chat para responder.'],
  ['{name} sent you a message about "{q}" and "{q2}".', '{name} le envió un mensaje sobre "{q}" y "{q2}".'],
  ['{name} sent you a message about "{q}" and {n} more items.', '{name} le envió un mensaje sobre "{q}" y {n} artículos más.'],
  ['{name} sent you a message about "{q}".', '{name} le envió un mensaje sobre "{q}".'],
  ['{name} sent you a message about your item.', '{name} le envió un mensaje sobre su artículo.'],
  ['{name} sent you a message about your Declutter item.', '{name} le envió un mensaje sobre su artículo de Declutter.'],
  ['{name} sent you a photo about "{q}" and "{q2}".', '{name} le envió una foto sobre "{q}" y "{q2}".'],
  ['{name} sent you a photo about "{q}" and {n} more items.', '{name} le envió una foto sobre "{q}" y {n} artículos más.'],
  ['{name} sent you a photo about "{q}".', '{name} le envió una foto sobre "{q}".'],
  ['{name} sent you a photo about your item.', '{name} le envió una foto sobre su artículo.'],
  ['{name} sent you a photo about your Declutter item.', '{name} le envió una foto sobre su artículo de Declutter.'],
  ['{name} sent you a message about picking up "{q}" and "{q2}".', '{name} le envió un mensaje sobre la recogida de "{q}" y "{q2}".'],
  ['{name} sent you a message about picking up "{q}" and {n} more items.', '{name} le envió un mensaje sobre la recogida de "{q}" y {n} artículos más.'],
  ['{name} sent you a message about picking up "{q}".', '{name} le envió un mensaje sobre la recogida de "{q}".'],
  ['{name} sent you a message about picking up your item.', '{name} le envió un mensaje sobre la recogida de su artículo.'],
  ['{name} sent you a message about picking up your Declutter item.', '{name} le envió un mensaje sobre la recogida de su artículo de Declutter.'],
  ["Answer the offer", "Responda la oferta"],
  ["Offer closes soon", "La oferta cierra pronto"],
  ["Answer the refund request", "Responda la solicitud de reembolso"],
  ["Refund offer closes soon", "La oferta de reembolso cierra pronto"],
  ["Price dropped", "Bajó el precio"],
  ["Referral bonus earned!", "¡Ganó su bono de referido!"],
  ["New item matches your saved search", "Un artículo nuevo coincide con su búsqueda guardada"],
  ["Porch pickup day booked", "Día de recogida en el porche reservado"],
  ["Porch pickup day changed", "Cambió el día de recogida en el porche"],
  ["Porch pickup in 1 hour", "Recogida en el porche en 1 hora"],
  ["Pickup in 1 hour", "Recogida en 1 hora"],
  ["Choose a pickup within 24 hours", "Elija una recogida en 24 horas"],
  ["2 hours left to choose a pickup", "Quedan 2 horas para elegir una recogida"],
  ["New message about a handover", "Nuevo mensaje sobre una entrega"],
  ['"{q}" dropped to {amount}.', '"{q}" bajó a {amount}.'],
  ['"{q}" is now free.', '"{q}" ahora es gratis.'],
  // DEC-467 (fix queue Q4-99): the Declutter titles declutter_notice_type files (20261209120008) that stayed English,
  // and the sweep titles written beside them. Guard: src/test/fixQueue1203/q4-99.test.tsx.
  ["Shops strike", "Falta en Tiendas"],
  ["Your listing needs a change", "Su anuncio necesita un cambio"],
  ["Your item is now free", "Su artículo ahora es gratis"],
  ["Haul-away not booked", "Retiro no reservado"],
  ["Haul-away refunded", "Retiro reembolsado"],
  ["Donation receipt", "Recibo de donación"],
  ["Your listing goes back up soon", "Su anuncio vuelve a publicarse pronto"],
  ["Your listing renews soon", "Su anuncio se renueva pronto"],
  ["Your listings renew soon", "Sus anuncios se renuevan pronto"],
  ["Your listing comes down soon", "Su anuncio se retira pronto"],
  ["Back up for another 30 days", "Publicado otros 30 días"],
  ["Your listing came down", "Su anuncio se retiró"],
  ["Someone wants your free item", "Alguien quiere su artículo gratis"],
  ["Item no longer available", "El artículo ya no está disponible"],
  ["Item paused", "Artículo en pausa"],
  ["Item taken down", "Artículo retirado"],
  ["Item off sale", "Artículo fuera de venta"],
  ["Now free", "Ahora es gratis"],
  ["Item came down", "El artículo se retiró"],
  ["Offer accepted automatically", "Oferta aceptada automáticamente"],
  ["Offer answered automatically", "Oferta respondida automáticamente"],
  ["Bundle request", "Solicitud de paquete"],
  ["Bundle request declined", "Solicitud de paquete rechazada"],
  ["Bundle request closed", "Solicitud de paquete cerrada"],
  ["Bundle request expired", "La solicitud de paquete venció"],
  ["Offer accepted for you", "Oferta aceptada por usted"],
  ["Offer declined for you", "Oferta rechazada por usted"],
  ["It's yours", "Es suyo"],
  ["It's yours: pick a pickup within 48 hours", "Es suyo: elija una recogida en 48 horas"],
  ["It's yours: pick a pickup time", "Es suyo: elija una hora de recogida"],
  ["Free item claimed", "Artículo gratis reclamado"],
  ["Reserved: check out within 30 minutes", "Reservado: pague en menos de 30 minutos"],
  ["Bundle accepted: waiting on payment", "Paquete aceptado: falta el pago"],
  ["Bundle accepted: pay within 24 hours", "Paquete aceptado: pague en 24 horas"],
  ["Save a card to get your bundle", "Guarde una tarjeta para recibir su paquete"],
  ["Someone claimed your free item", "Alguien reclamó su artículo gratis"],
  ["Check out within 24 hours", "Pague en 24 horas"],
  ["2 hours left to check out", "Quedan 2 horas para pagar"],
  ["The seller cancelled", "El vendedor canceló"],
  ["This sale was cancelled", "Esta venta se canceló"],
  ["Sale cancelled", "Venta cancelada"],
  ["Free pickup cancelled", "Recogida gratis cancelada"],
  ["Amount owed", "Monto pendiente"],
  ["Amount owed added", "Monto pendiente agregado"],
  ["An amount owed comes out of your next payout", "Un monto pendiente se descuenta de su próximo pago"],
  ["Setup fee coming back", "Le devolvemos el cargo de configuración"],
  ["Delivery pay raised", "Subió el pago de la entrega"],
  ["Your raise is coming back", "Le devolvemos su aumento"],
  ["Order cancelled: no charge", "Pedido cancelado: sin cargo"],
  ["Shipping label added to what you owe", "La etiqueta de envío se sumó a lo que debe"],
  ["Don't ship it", "No lo envíe"],
  ["Your payout was sent", "Su pago fue enviado"],
  ["Pickup booked", "Recogida reservada"],
  ["Pickup time changed", "Cambió la hora de recogida"],
  ["Pickup time cancelled", "Hora de recogida cancelada"],
  ["Your buyer is at the meeting spot", "Su comprador está en el lugar de encuentro"],
  ["The seller is at the meeting spot", "El vendedor está en el lugar de encuentro"],
  ["Your item is on the porch", "Su artículo está en el porche"],
  ["Your item was picked up", "Recogieron su artículo"],
  ["Picked up", "Recogido"],
  ["Delivered", "Entregado"],
  ["Delivery booked", "Entrega reservada"],
  ["Delivery changed", "Cambió la entrega"],
  ["Delivery time kept", "Se mantuvo la hora de entrega"],
  ["Delivery time changed", "Cambió la hora de entrega"],
  ["New delivery time asked", "Pidieron otra hora de entrega"],
  ["Pick a new delivery time", "Elija otra hora de entrega"],
  ["Buyer is picking a delivery time", "El comprador está eligiendo la hora de entrega"],
  ["Your items were delivered", "Sus artículos fueron entregados"],
  ["Your item is on its way", "Su artículo va en camino"],
  ["A Helpr took your delivery", "Un Helpr tomó su entrega"],
  ["A Helpr will pick it up", "Un Helpr lo va a recoger"],
  ["Helpr pickup booked", "Recogida con un Helpr reservada"],
  ["Finding another Helpr", "Buscando otro Helpr"],
  ["The Helpr couldn't pick up", "El Helpr no pudo recogerlo"],
  ["Your delivery is on hold", "Su entrega está en espera"],
  ["Your delivery fell through", "Su entrega no se pudo hacer"],
  ["No Helpr took your delivery", "Ningún Helpr tomó su entrega"],
  ["The buyer will pick it up", "El comprador lo va a recoger"],
  ["Refund request", "Solicitud de reembolso"],
  ["Refund request withdrawn", "Solicitud de reembolso retirada"],
  ["Your refund request goes to our team", "Su solicitud de reembolso pasa a nuestro equipo"],
  ["Your refund is waiting on our team", "Su reembolso está esperando a nuestro equipo"],
  ["Refund on its way", "Reembolso en camino"],
  ["Buyer refunded", "Comprador reembolsado"],
  ["Your refund did not go through", "Su reembolso no se pudo hacer"],
  ["Your refund is being sent by hand", "Su reembolso se envía a mano"],
  ["The seller agreed to a full refund", "El vendedor aceptó un reembolso completo"],
  ["Full refund agreed", "Reembolso completo acordado"],
  ["The seller offered a part refund", "El vendedor ofreció un reembolso parcial"],
  ["The seller said no", "El vendedor dijo que no"],
  ["Louisiana Helpr will decide", "Louisiana Helpr va a decidir"],
  ["Louisiana Helpr decided", "Louisiana Helpr decidió"],
  ["Sale is final", "La venta es definitiva"],
  ["The free handover stands", "La entrega gratis sigue en pie"],
  ["Free pickup cancelled by our team", "Nuestro equipo canceló la recogida gratis"],
  ["Part refund on your Declutter order", "Reembolso parcial de su pedido de Declutter"],
  ["Refund on your Declutter order", "Reembolso de su pedido de Declutter"],
  ["We reviewed your delivery problem", "Revisamos el problema con su entrega"],
  ["Sale cancelled after delivery problem", "Venta cancelada por un problema con la entrega"],
  ["You got a Declutter strike", "Recibió una falta en Declutter"],
  ["Your strike was removed", "Le quitamos la falta"],
  // Train 12-15: strike appeals and admin tools (DEC-492), strikes kept across deletion (DEC-502), the buyer's answer (DEC-175).
  ["Declutter strike appeal", "Apelación de una falta en Declutter"],
  ["Declutter strike removed", "Se quitó una falta en Declutter"],
  ["Your strike appeal was not accepted", "No se aceptó su apelación de la falta"],
  ["Declutter strikes carried over", "Sus faltas de Declutter se transfirieron"],
  ["The buyer answered your report", "El comprador respondió a su reporte"],
  ["A member appealed a Declutter strike. Keep it or remove it in Admin > Declutter.", "Un miembro apeló una falta de Declutter. Manténgala o quítela en Admin > Declutter."],
  ["A seller said the buyer missed a pickup again, and the buyer answered. The money is held until you decide it.", "Un vendedor dijo que el comprador volvió a faltar a una recogida, y el comprador respondió. El dinero queda retenido hasta que usted decida."],
  ["Your payment is coming back", "Su pago va de regreso"],
  ["You paid just as the hold ended, so every cent is coming back to your card.", "Pagó justo cuando terminó la reserva, así que cada centavo vuelve a su tarjeta."],
  ["You paid just as the hold ended, so we're refunding your payment. You blocked the seller, so the card cost isn't refunded.", "Pagó justo cuando terminó la reserva, así que le reembolsamos el pago. Bloqueó al vendedor, así que el costo de la tarjeta no se reembolsa."],
  ["Shipping refund on its way", "Reembolso del envío en camino"],
  ["A seller has a match", "Un vendedor tiene lo que busca"],
  ["New job posted", "Nuevo trabajo publicado"],
  ["New application", "Nueva postulación"],
  ["Your card is on hold", "Su tarjeta tiene una retención"],
  ["Your card was not charged", "No se le cobró a su tarjeta"],
  ["Job cancelled", "Trabajo cancelado"],
  // JOB-576: the Helpr's notice when support refunds the customer (a denied payout, or a refund by hand).
  ["\"{q}\" was cancelled by support and refunded to the person who posted it.", "Soporte canceló \"{q}\" y le devolvió el dinero a la persona que lo publicó."],
  ["\"{q}\" was cancelled by support and refunded to the person who posted it. Reason: our team checked this job and did not approve the payout", "Soporte canceló \"{q}\" y le devolvió el dinero a la persona que lo publicó. Motivo: nuestro equipo revisó este trabajo y no aprobó el pago"],
  ["\"{q}\" was cancelled by support and refunded to the person who posted it. Reason: {any}", "Soporte canceló \"{q}\" y le devolvió el dinero a la persona que lo publicó. Motivo: {any}"],
  ["Payment secured", "Pago asegurado"],
  ["Payment secured in escrow", "Pago asegurado y retenido"],
  // JOB-115 / JOB-120 (20261217110410): the poster's card charged at the hire, and a bank payment arriving.
  ["Your card was charged", "Se cobró a su tarjeta"],
  ["Your bank payment arrived", "Llegó su pago bancario"],
  // FTU-0755 / FTU-1638 (12-7): admin notices.
  ["Please retake your ID photos", "Vuelva a tomar las fotos de su identificación"],
  ["We couldn't read your last ID photos. Stripe will ask for a new photo of your ID and a selfie.", "No pudimos leer sus últimas fotos de identificación. Stripe le pedirá una foto nueva de su identificación y una selfie."],
  ["A warning from our team (no strike added)", "Una advertencia de nuestro equipo (sin penalización)"],
  ["{name} accepted your offer", "{name} aceptó su oferta"],
  // 20261228084542: the day an "any day this week" direct offer became when it was accepted.
  ["The day is set", "El día quedó fijado"],
  ["The day changed", "El día cambió"],
  ["The day you said yes to for \"{q}\" doesn't work anymore, so you're not booked. The offer is still yours: look at the new day and tap Accept again.", "El día que usted aceptó para \"{q}\" ya no funciona, así que no está reservado. La oferta sigue siendo suya: mire el nuevo día y toque Aceptar otra vez."],
  ["\"{q}\" is booked for {date} at {time}.", "\"{q}\" quedó reservado para el {date} a las {time}."],
  ["\"{q}\" is booked for {date}.", "\"{q}\" quedó reservado para el {date}."],
  ["{name} marked the job complete", "{name} marcó el trabajo como terminado"],
  ["Job complete", "Trabajo terminado"],
  ["Job completed!", "¡Trabajo terminado!"],
  ["How was your experience?", "¿Cómo fue su experiencia?"],
  ["Last reminder — how was your experience?", "Último recordatorio: ¿cómo fue su experiencia?"],
  // FTU-0442 (12-16): the review reminders name the person and the job.
  ['How did your crew do on "{q}"?', '¿Cómo le fue a su equipo en "{q}"?'],
  ['How did your Helpr do on "{q}"?', '¿Cómo le fue a su Helpr en "{q}"?'],
  ['How did {name} do on "{q}"?', '¿Cómo le fue a {name} en "{q}"?'],
  ['How was working on "{q}"?', '¿Cómo le fue trabajando en "{q}"?'],
  ['How was working for {name}?', '¿Cómo le fue trabajando para {name}?'],
  ["{name} has arrived", "{name} llegó"],
  ["{name} is on the way", "{name} va en camino"],
  // FTU-0567: "Trabajo pagado" read as "job paid" (the money had reached them). Old rows keep this title; new ones are
  // "You're booked" (20261207154035).
  ["Job funded", "Ya tiene el trabajo"],
  ["You're booked", "Ya tiene el trabajo"],
  // FTU-0502 (fix queue Q3-16): titles that stayed English.
  ["Application withdrawn", "Postulación retirada"],
  ["Two jobs booked at the same time", "Dos trabajos a la misma hora"],
  ["Job approved!", "¡Trabajo aprobado!"],
  ["Match for you", "Un trabajo para usted"],
  ["🌿 Match for you", "🌿 Un trabajo para usted"],
  ["🧹 Match for you", "🧹 Un trabajo para usted"],
  ["🚗 Match for you", "🚗 Un trabajo para usted"],
  ["🛒 Match for you", "🛒 Un trabajo para usted"],
  ["Warning — keep it on Helpr", "Advertencia: manténgalo en Helpr"],
  ["Your card is saved", "Su tarjeta está guardada"],
  ["Card saved", "Tarjeta guardada"],
  ["Your listing is waiting for a check", "Su anuncio está esperando una revisión"],
  // Q4-48 review (DEC-470): the listing notices that are now emailed to the seller.
  ["Your sale is waiting for a check", "Su venta está esperando una revisión"],
  ["Your listing needs a change", "Su anuncio necesita un cambio"],
  // FTUD-50 (20261212030000): the rejection notice's new title.
  ["Your listing wasn't approved", "Su anuncio no fue aprobado"],
  ["Your listing came down", "Su anuncio se retiró"],
  ["Your listing was taken down", "Su anuncio fue retirado"],
  // SHO-112: a held Shops item (S009 20261112222000, shops_notify_item_held 20261206185508).
  ["Your item is waiting for a check", "Su artículo está esperando una revisión"],
  ["Still on for tomorrow?", "¿Sigue en pie para mañana?"],
  // JOB-250 (20261217110330): the same ask for a job that is today.
  ["Still on for today?", "¿Sigue en pie para hoy?"],
  // JOB-605: the crew's day-before heads-up (20261203154839).
  ["Your crew job is tomorrow", "Su trabajo en equipo es mañana"],
  ["Your crew comes tomorrow", "Su equipo viene mañana"],
  // JOB-610 (fix queue 12-03 Q4-61): the Helpr's Running late, told to the poster (helper_running_late).
  ["Running late", "Va tarde"],
  ['{name} is running about {n} min late on "{q}". They expect to arrive around {time}.', '{name} va unos {n} min tarde a "{q}". Espera llegar como a las {time}.'],
  // JOB-610 review (20261209231600): a job with no start time names no arrival time.
  ['{name} is running about {n} min late on "{q}".', '{name} va unos {n} min tarde a "{q}".'],
  // FTU-1574: the 25 Days giveaway reminder push and bell title (20261203231300).
  ["Today's giveaway", "El sorteo de hoy"],
  ["New message about your order", "Nuevo mensaje sobre su pedido"],
  ["New message from a shop", "Nuevo mensaje de una tienda"],
  // SHO-041: shops_admin_set_hidden always tells the owner (20261206204013).
  ["Your shop is hidden", "Su tienda está oculta"],
  ["Your shop is showing again", "Su tienda se muestra de nuevo"],
  // SHO-480 (lane sho-07 12-16): the Shops titles still English. The shop's order reminders (sweep_needs_you_reminders),
  // the buyer's no-show notices (shops_report_no_show) and the follow alert (shop_items_tell_followers, 20261217022321).
  ["Answer the new order", "Responda el pedido nuevo"],
  ["Order drops soon", "El pedido vence pronto"],
  // JOB-462 / JOB-172 / JOB-296: the Jobs deadline reminders (sweep_jobs_needs_you_reminders).
  ["Answer your job offer", "Responda su oferta de trabajo"],
  ["Job offer closes soon", "La oferta de trabajo vence pronto"],
  ["Answer the job refund request", "Responda la solicitud de reembolso del trabajo"],
  ["Job refund request closes soon", "La solicitud de reembolso del trabajo vence pronto"],
  ["Answer the Helpr Guarantee request", "Responda la solicitud de Garantía Helpr"],
  ["Guarantee answer due soon", "Su respuesta sobre la garantía vence pronto"],
  ["Did your Helpr fix it?", "¿Su Helpr lo arregló?"],
  ["Today is your fix day", "Hoy es su día para arreglarlo"],
  ["Your fix is overdue", "Su arreglo está atrasado"],
  ["Fix still owed", "Todavía debe un arreglo"],
  ["Your fix is due soon", "Su arreglo vence pronto"],
  ["Check the fix", "Revise el arreglo"],
  ["Ready to mark it done?", "¿Listo para marcarlo como terminado?"],
  ['If you\'re finished with "{q}", tap Mark it done so {name} can approve and your pay can go out.', 'Si ya terminó "{q}", toque Marcar como terminado para que {name} pueda aprobar y se envíe su pago.'],
  // (train) "Missed pickup / delivery / appointment" and the missed-appointment message are SHO-299's, further down.
  ["New from a shop you follow", "Novedad de una tienda que sigue"],
  ["New from {name}", "Novedad de {name}"],
  // SHO-036: shops_close_my_shop tells each buyer whose custom order request it closed (20261207103734).
  ["Custom order request closed", "Su pedido personalizado se cerró"],
  ["Louisiana Helpr hid your shop. Why: {any}. You can still fix its details on My shop. Contact support if you think this is a mistake.", "Louisiana Helpr ocultó su tienda. Motivo: {any}. Todavía puede corregir sus datos en Mi tienda. Contacte a soporte si cree que es un error."],
  ["Louisiana Helpr shows your shop again. Buyers can find it and order.", "Louisiana Helpr volvió a mostrar su tienda. Los compradores pueden encontrarla y hacer pedidos."],
  ["New message from {name}", "Nuevo mensaje de {name}"],
  ["Offer expired", "La oferta venció"],
  ["Offer expired — job reopened", "La oferta venció: el trabajo se abrió de nuevo"],
  ["New job offer", "Nueva oferta de trabajo"],
  ["📋 New job offer!", "📋 ¡Nueva oferta de trabajo!"],
  ["Unread message", "Mensaje sin leer"],
  ["You're both confirmed", "Los dos confirmaron"],
  ["New date or time not possible", "No se pudo cambiar la fecha u hora"],
  ["Payout account verified", "Cuenta de pagos verificada"],
  // FTU-1446
  ["Payouts are on", "Los pagos están activos"],
  ["Your bank is added. Pay for jobs, Declutter sales and deliveries goes there.", "Su banco está agregado. Ahí llega el pago de trabajos, ventas de Declutter y entregas."],
  ["Has this job been finished?", "¿Se terminó este trabajo?"],
  ["Did you finish this job?", "¿Terminó este trabajo?"],
  ["Verification Successful", "Verificación exitosa"],
  ["You received a Helpr credit!", "¡Recibió un crédito de Helpr!"],
  ["You received a Louisiana Helpr gift card", "Recibió una tarjeta de regalo de Louisiana Helpr"],
  ["You're booked for two jobs at the same time", "Tiene dos trabajos a la misma hora"],
  ["{name} confirmed the job", "{name} confirmó el trabajo"],
  ["Job auto-cancelled", "Trabajo cancelado automáticamente"],
  ["Your job expired", "Su trabajo venció"],
  ["Arrival confirmed", "Llegada confirmada"],
  ["✅ Arrival confirmed", "✅ Llegada confirmada"],
  ["Your listings are live", "Sus anuncios están publicados"],
  ["Your listing is live", "Su anuncio está publicado"],
  ["{name} started work", "{name} empezó el trabajo"],
  ["You have a new review", "Tiene una reseña nueva"],
  // SHO-419 (20261216121500): a Shops review tells the one it is about (shop_review_tell_reviewee).
  ["You got a review", "Recibió una reseña"],
  ["See it on your order.", "Véala en su pedido."],
  ["Leave yours to see it now.", "Deje la suya para verla ahora."],
  ["Refund issued: {amount}", "Reembolso hecho: {amount}"],
  ["Starting soon", "Empieza pronto"],
  ["Your job starts in 2 hours", "Su trabajo empieza en 2 horas"],
  ["Revision completed — review needed", "Corrección hecha: falta su revisión"],
  ["{name} will fix it", "{name} lo va a arreglar"],
  // JOB-291 (fix queue Q4-67): create-payment resolve_revision's notice, by the Helpr's first name.
  ["{name} sent the fix", "{name} envió la corrección"],
  ["New jobs in {place}", "Nuevos trabajos en {place}"],
  ["Manually verified", "Verificado a mano"],
  ["You lost a job offer", "Perdió una oferta de trabajo"],
  ["Your job expires soon", "Su trabajo vence pronto"],
  ["New offer", "Nueva oferta"],
  ["Your Helpr hasn't confirmed yet", "Su Helpr todavía no ha confirmado"],
  ["Your Helpr hasn't confirmed today", "Su Helpr no ha confirmado hoy"],
  ["Application update", "Novedad sobre su postulación"],
  ["Dispute sent to Helpr support", "Disputa enviada al equipo de ayuda de Helpr"],
  ["Confirm you'll be there", "Confirme que va a ir"],
  ["Confirm you'll be back today", "Confirme que regresa hoy"],
  ["Finish posting your job", "Termine de publicar su trabajo"],
  ["Finish your job post?", "¿Terminar de publicar su trabajo?"],
  ["Listing sent for review", "Anuncio enviado a revisión"],
  ["Listings sent for review", "Anuncios enviados a revisión"],
  ["Sold: waiting for the buyer to pay", "Vendido: esperando que el comprador pague"],
  ["We've asked support to step in", "Le pedimos al equipo de ayuda que intervenga"],
  ["New review from {name}", "Nueva reseña de {name}"],
  // JOB-378: respond_to_review tells the reviewer once (20261217110500).
  ["{name} replied to your review", "{name} respondió a su reseña"],
  // JOB-368: auto-tip-charge tells a Helpr with no payout account yet that a tip waits.
  ["A tip is waiting for you", "Tiene una propina esperándole"],
  ["The person who posted this job has an automatic tip for you. Add your bank so it can be sent to you.", "La persona que publicó este trabajo tiene una propina automática para usted. Agregue su banco para que se la podamos enviar."],
  ["The person who posted this job has an automatic tip for you. Finish payout setup so it can be sent to you.", "La persona que publicó este trabajo tiene una propina automática para usted. Termine de configurar sus pagos para que se la podamos enviar."],
  ["Your Helpr hasn't added their bank, so your automatic tip for this job was not charged. Nothing was taken from your card. You can tip them from the job once they do.", "Su Helpr no ha agregado su banco, así que no se cobró su propina automática por este trabajo. No se le cobró nada a su tarjeta. Puede darle propina desde el trabajo cuando lo haga."],
  ["Your Helpr hasn't finished payout setup, so your automatic tip for this job was not charged. Nothing was taken from your card. You can tip them from the job once they do.", "Su Helpr no ha terminado de configurar sus pagos, así que no se cobró su propina automática por este trabajo. No se le cobró nada a su tarjeta. Puede darle propina desde el trabajo cuando lo haga."],
  ["Helpr support replied", "El equipo de ayuda de Helpr respondió"],
  ["Back on your job in 2 hours", "Regresa a su trabajo en 2 horas"],
  ["Your Helpr is back in 2 hours", "Su Helpr regresa en 2 horas"],
  ["Verify your ID with Stripe", "Verifique su identidad con Stripe"],
  ["New trade offer", "Nueva oferta de intercambio"],
  ["Finish with Stripe to get paid", "Termine con Stripe para cobrar"],
  ["Finish payout setup to get paid", "Termine de configurar sus pagos para cobrar"],
  // FTU-1734 (fix queue 12-03, Q3-38): payout_payee_wait_seen's reminder (newest 20261203231748, DEC-290: "You › Money",
  // no "Earnings tab") had no Spanish, so a Spanish member read it in English.
  ["Add your bank again to get paid", "Agregue su banco otra vez para cobrar"],
  ["Set up payouts again to get paid", "Configure sus pagos otra vez para cobrar"],
  ["Verify your ID to get paid", "Verifique su identidad para cobrar"],
  ["Stripe is reviewing your payout account", "Stripe está revisando su cuenta de pagos"],
  ["Your payout account needs help", "Su cuenta de pagos necesita ayuda"],
  ["Add your bank to get your {amount}", "Agregue su banco para recibir sus {amount}"],
  ["Reserved for you: check out within {n} minutes", "Reservado para usted: pague en menos de {n} minutos"],
  ["Reserved for you: check out within {n} hours", "Reservado para usted: pague en menos de {n} horas"],
  ["A dispute was opened", "Se abrió una disputa"],
  ["The person who posted this job confirmed it!", "¡La persona que publicó este trabajo lo confirmó!"],
  ["Your applicants are waiting", "Sus postulantes están esperando"],
  ["Start time passed", "Ya pasó la hora de inicio"],
  ["Payout released", "Pago liberado"],
  ["Payout sent!", "¡Pago enviado!"],
  ["New counteroffer", "Nueva contraoferta"],
  ["Your Helpr marked the job done", "Su Helpr marcó el trabajo como terminado"],
  ["Helpr confirmed the job!", "¡El Helpr confirmó el trabajo!"],
  ["Haul-away is open", "El retiro de cosas está abierto"],
  ["Your Helpr is at the job", "Su Helpr está en el trabajo"],
  ["Another day confirmed", "Otro día confirmado"],
  ["Buyer did not check out", "El comprador no pagó"],
  ["Work has started", "El trabajo empezó"],
  ["Payment received", "Pago recibido"],
  ["Verification under review", "Verificación en revisión"],
  ["Your ID check is with our team", "Su verificación de identidad está con nuestro equipo"],
  ["ID check done", "Verificación de identidad lista"],
  ["Delivery coming up", "La entrega se acerca"],
  ["Your Helpr needs another day", "Su Helpr necesita otro día"],
  ["Job continues another day", "El trabajo sigue otro día"],
  ["Dispute decided", "Disputa decidida"],
  ["Dispute settled", "Disputa resuelta"],
  ["Dispute auto-resolved", "Disputa resuelta automáticamente"],
  ["Job disputed", "Trabajo en disputa"],
  ["Card dispute closed", "Disputa de tarjeta cerrada"],
  ["New request for your free item", "Nueva solicitud para su artículo gratis"],
  ["Someone asked for your free item", "Alguien pidió su artículo gratis"], // FTU-1309: the title since 20261221204003
  ["Payout account required", "Se necesita una cuenta de pagos"],
  ["Pick someone today", "Elija a alguien hoy"],
  ["Someone's buying your item", "Alguien está comprando su artículo"],
  ["Reserved for you: check out in 24 hours", "Reservado para usted: pague en las próximas 24 horas"],
  ["You earned a share", "Ganó una parte"],
  ["You received a tip!", "¡Recibió una propina!"],
  ["{name} tipped you {amount}", "{name} le dio una propina de {amount}"],
  ["Your tip didn't go through", "Su propina no se pudo cobrar"],
  // FTU-0440 (12-16): the automatic tip's notices say "automatic tip" and name the Helpr and the job.
  ["Your automatic tip didn't go through", "Su propina automática no se pudo cobrar"],
  ["Your automatic tip to {name} was sent", "Su propina automática para {name} se envió"],
  ["Your automatic tip was sent", "Su propina automática se envió"],
  // JOB-389 (12-22): a tip for a Helpr with no bank yet is saved until they add one.
  ["Your automatic tip is saved for your Helpr", "Su propina automática está guardada para su Helpr"],
  ["Your automatic tip is saved for {name}", "Su propina automática está guardada para {name}"],
  // JOB-379 (12-22): the customer's bank took a tip back, or decided it was fair.
  ["Your {amount} tip from {name} was taken back", "Se devolvió su propina de {amount} de {name}"],
  ["The bank took the payment back, so the tip came out of your balance. If the bank decides it was fair, we send it to you again.", "El banco revirtió el pago, así que la propina se descontó de su saldo. Si el banco decide que el pago era correcto, se la enviamos otra vez."],
  ["The bank took the payment back before we sent you the tip, so nothing came out of your balance. If the bank decides it was fair, we send you the tip.", "El banco revirtió el pago antes de que le enviáramos la propina, así que no se descontó nada de su saldo. Si el banco decide que el pago era correcto, le enviamos la propina."],
  ["You get your {amount} tip from {name} back", "Recupera su propina de {amount} de {name}"],
  ["You still get your {amount} tip from {name}", "Todavía recibirá su propina de {amount} de {name}"],
  ["The bank decided the payment was fair, so we will send you the tip.", "El banco decidió que el pago era correcto, así que le enviaremos la propina."],
  ["The bank decided the payment was fair, so we are sending the tip to you again.", "El banco decidió que el pago era correcto, así que le estamos enviando la propina otra vez."],
  ["Your {amount} tip from {name} was sent", "Su propina de {amount} de {name} se envió"],
  ["Buyer paid", "El comprador pagó"],
  ["Your Helpr confirmed", "Su Helpr confirmó"],
  ["Checkout closed", "El pago se cerró"],
  ["Offer declined", "Oferta rechazada"],
  ["Offer withdrawn", "Oferta retirada"],
  ["New order", "Nuevo pedido"],
  ["Order withdrawn", "Pedido retirado"],
  ["Order sent", "Pedido enviado"],
  ["Order accepted", "Pedido aceptado"],
  ["Your ask ended", "Su solicitud terminó"],
  ["Nobody was picked in time", "No se eligió a nadie a tiempo"],
  ["Louisiana Helpr ended a Declutter manager", "Louisiana Helpr terminó el acceso de un administrador de Declutter"],
  ["Louisiana Helpr ended your Declutter access", "Louisiana Helpr terminó su acceso a Declutter"],
  ["An ask ended", "Una solicitud terminó"],
  ["Back on sale", "De nuevo a la venta"],
  ["The seller answered", "El vendedor respondió"],
  ["New question", "Nueva pregunta"],
  ["Your gift is back", "Su regalo regresó"],
  // FTU-1456: the payout step is "Add your bank" everywhere; notices sent before keep their old pair below.
  ["Add your bank to get paid", "Agregue su banco para cobrar"],
  ["The job is yours. Add your bank with Stripe (a few details about you, a few minutes, once) so your pay can reach you. Your pay for this job is held safely until then.", "El trabajo es suyo. Agregue su banco con Stripe (algunos datos sobre usted, unos minutos, una sola vez) para que le llegue su pago. Mientras tanto, guardamos de forma segura el pago de este trabajo."],
  ["You have a job on Helpr. Add your bank with Stripe (a few details about you, a few minutes) so your pay can reach you.", "Tiene un trabajo en Helpr. Agregue su banco con Stripe (algunos datos sobre usted, unos minutos) para que le llegue su pago."],
  ['Your pay from "{q}" is held safely. Add your bank with Stripe (a few details about you, a few minutes) so it can reach you.', 'Su pago de "{q}" está guardado de forma segura. Agregue su banco con Stripe (algunos datos sobre usted, unos minutos) para que le llegue.'],
  ["You're hired. Add your bank to get paid.", "Lo contrataron. Agregue su banco para cobrar."],
  ["You're hired. Set up payouts to get paid.", "Lo contrataron. Configure sus pagos para cobrar."],
  ["Your new time wasn't answered", "No respondieron a su nueva hora"],
  ["Trade set: choose a pickup within 48 hours", "Intercambio acordado: elija una recogida en menos de 48 horas"],
  ["Trade accepted: choose a pickup within 48 hours", "Intercambio aceptado: elija una recogida en menos de 48 horas"],
  ["New date or time accepted", "Nueva fecha u hora aceptada"],
  ["New date or time requested", "Piden una nueva fecha u hora"],
  ["Handover done", "Entrega hecha"],
  ["Please review the work", "Por favor revise el trabajo"],
  ["Porch pickup day booked", "Día de recogida en el porche reservado"],
  ["It's on the porch: pick it up today", "Está en el porche: recójalo hoy"],
  ["Enjoy your item", "Disfrute su artículo"],
  ["You have a job today", "Tiene un trabajo hoy"],
  ["Please confirm", "Por favor confirme"],
  ["Expired", "Vencido"],

  // ── Messages ──
  // JOB-462 / JOB-172 / JOB-296: the Jobs deadline reminders. The time ends "today" or "tomorrow".
  ["You said yes to \"{q}\". Finish your setup by {time} today, or the offer closes.", "Usted dijo que sí a \"{q}\". Termine su configuración hoy antes de las {time}, o la oferta vence."],
  ["You said yes to \"{q}\". Finish your setup by {time} tomorrow, or the offer closes.", "Usted dijo que sí a \"{q}\". Termine su configuración mañana antes de las {time}, o la oferta vence."],
  ["{name} offered you \"{q}\". Accept or decline by {time} today, or the offer closes.", "{name} le ofreció \"{q}\". Acepte o rechace hoy antes de las {time}, o la oferta vence."],
  ["{name} offered you \"{q}\". Accept or decline by {time} tomorrow, or the offer closes.", "{name} le ofreció \"{q}\". Acepte o rechace mañana antes de las {time}, o la oferta vence."],
  ["{name} asked for money back on \"{q}\". Answer by {time} today, or our team decides.", "{name} pidió un reembolso por \"{q}\". Responda hoy antes de las {time}, o nuestro equipo decide."],
  ["{name} asked for money back on \"{q}\". Answer by {time} tomorrow, or our team decides.", "{name} pidió un reembolso por \"{q}\". Responda mañana antes de las {time}, o nuestro equipo decide."],
  ["{name} says \"{q}\" wasn't done right. Tap Accept fix or Can't fix by {time} today, or our team decides.", "{name} dice que \"{q}\" no quedó bien. Toque Accept fix o Can't fix hoy antes de las {time}, o nuestro equipo decide."],
  ["{name} says \"{q}\" wasn't done right. Tap Accept fix or Can't fix by {time} tomorrow, or our team decides.", "{name} dice que \"{q}\" no quedó bien. Toque Accept fix o Can't fix mañana antes de las {time}, o nuestro equipo decide."],
  ["{name} says \"{q}\" is fixed. Tap It's fixed or Still not right by {time} today. No answer counts as fixed.", "{name} dice que \"{q}\" ya está arreglado. Toque It's fixed o Still not right hoy antes de las {time}. Sin respuesta cuenta como arreglado."],
  ["{name} says \"{q}\" is fixed. Tap It's fixed or Still not right by {time} tomorrow. No answer counts as fixed.", "{name} dice que \"{q}\" ya está arreglado. Toque It's fixed o Still not right mañana antes de las {time}. Sin respuesta cuenta como arreglado."],
  ["{name} asked you to fix something on \"{q}\". Tap Mark fixed by {time} today, or our team steps in and decides your pay.", "{name} le pidió arreglar algo en \"{q}\". Toque Mark fixed hoy antes de las {time}, o nuestro equipo interviene y decide su pago."],
  ["{name} asked you to fix something on \"{q}\". Tap Mark fixed by {time} tomorrow, or our team steps in and decides your pay.", "{name} le pidió arreglar algo en \"{q}\". Toque Mark fixed mañana antes de las {time}, o nuestro equipo interviene y decide su pago."],
  ["{name} sent the fix on \"{q}\". Approve it or tap Something's not right by {time} today. Your money stays held until then.", "{name} envió el arreglo de \"{q}\". Apruébelo o toque Algo no está bien hoy antes de las {time}. Su dinero sigue retenido hasta entonces."],
  ["{name} sent the fix on \"{q}\". Approve it or tap Something's not right by {time} tomorrow. Your money stays held until then.", "{name} envió el arreglo de \"{q}\". Apruébelo o toque Algo no está bien mañana antes de las {time}. Su dinero sigue retenido hasta entonces."],
  ["You said you'd go back and fix \"{q}\" today. Tap Mark fixed when it's done.", "Usted dijo que volvería hoy a arreglar \"{q}\". Toque Mark fixed cuando termine."],
  ["You said you'd fix \"{q}\" by yesterday. Tap Mark fixed by the end of today, or our team decides.", "Usted dijo que arreglaría \"{q}\" a más tardar ayer. Toque Mark fixed antes de que termine el día, o nuestro equipo decide."],
  // FTUD-362 / FTUD-363 (20261212001029): the referral bonus notices.
  ["You and the friend who invited you have both finished a job or a Declutter sale or purchase that was picked up or delivered, so you each earned $5 cash!", "Usted y el amigo que lo invitó ya terminaron un trabajo o una venta o compra en Declutter que se recogió o se entregó, así que cada uno ganó $5 en efectivo."],
  ["You and the friend you invited have both finished a job or a Declutter sale or purchase that was picked up or delivered, so you each earned $5 cash!", "Usted y el amigo que invitó ya terminaron un trabajo o una venta o compra en Declutter que se recogió o se entregó, así que cada uno ganó $5 en efectivo."],
  // SHO-036: shops_close_my_shop, to each buyer with an open custom order request (20261207103734).
  ["{name} closed its shop, so your custom order request is closed. Nothing was charged.", "{name} cerró su tienda, así que su pedido personalizado se cerró. No se cobró nada."],
  // SHO-480: the shop's order reminder (sweep_needs_you_reminders; {name} is the shop's name, the time ends "today" or
  // "tomorrow"), the buyer's no-show notices (shops_report_no_show; {day} is "December 12") and the follow alert.
  ["A new order at {name} is waiting on you. Next: accept or decline it by {time} today, or it drops and the buyer's hold is released.", "Hay un pedido nuevo en {name} esperando su respuesta. Siguiente: acéptelo o rechácelo hoy antes de las {time}, o vence y se libera la retención del comprador."],
  ["A new order at {name} is waiting on you. Next: accept or decline it by {time} tomorrow, or it drops and the buyer's hold is released.", "Hay un pedido nuevo en {name} esperando su respuesta. Siguiente: acéptelo o rechácelo mañana antes de las {time}, o vence y se libera la retención del comprador."],
  ["The shop says you did not pick up your order for {day}. A missed pickup counts as a late cancel: nothing is refunded and the shop is paid. If you did pick it up, contact Louisiana Helpr support.", "La tienda dice que usted no recogió su pedido para el {day}. No recogerlo cuenta como una cancelación tardía: no se reembolsa nada y a la tienda se le paga. Si sí lo recogió, contacte a soporte de Louisiana Helpr."],
  ["The shop says you weren't there for the delivery of your order for {day}. A missed delivery counts as a late cancel: nothing is refunded and the shop is paid. If you were there, contact Louisiana Helpr support.", "La tienda dice que usted no estuvo para la entrega de su pedido para el {day}. No estar para la entrega cuenta como una cancelación tardía: no se reembolsa nada y a la tienda se le paga. Si sí estuvo, contacte a soporte de Louisiana Helpr."],
  ["{name} added new items.", "{name} agregó artículos nuevos."],
  // SHO-502: a followed shop's special (shop_specials_tell_followers, 20261221210909); {q} is the shop's own words.
  ["Special at {name}: {q}", "Oferta especial en {name}: {q}"],
  ['"{q}" was just posted in {place}.', 'Se acaba de publicar "{q}" en {place}.'],
  // SHO-112: shops_notify_item_held (20261206185508), one per word-check sentence, then the photo and 30-day reasons.
  ['"{q}" is waiting for a check. Mentions alcohol (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona alcohol (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Mentions CBD, THC or hemp (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona CBD, THC o cáñamo (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Mentions vapes or tobacco (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona vapeadores o tabaco (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Mentions raw or unpasteurized milk (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona leche cruda o sin pasteurizar (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Mentions medicines or supplements (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona medicinas o suplementos (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Mentions live animals (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona animales vivos (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Mentions weapons (not allowed in Shops). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Menciona armas (no se permite en Tiendas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Sounds used. Shops sell new things the maker made; used things go in Declutter. Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Parece usado. Tiendas vende cosas nuevas hechas por quien las vende; las cosas usadas van en Declutter. Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Sounds like a children\'s item (not at launch: federal safety testing). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Parece un artículo para niños (todavía no: necesita pruebas federales de seguridad). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Sounds like a skin product (soap, lotion and balms are not at launch). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Parece un producto para la piel (jabón, loción y bálsamos todavía no se permiten). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Sounds like plants or flowers (not at launch: plant dealer permit). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Parece plantas o flores (todavía no: necesita permiso de vendedor de plantas). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Home-kitchen food cannot contain meat or fish (needs a health permit). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. La comida de cocina casera no puede llevar carne ni pescado (necesita un permiso de salud). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Home-canned vegetables or meat are not allowed (pickles and acidified foods are). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. No se permiten verduras ni carne enlatadas en casa (los encurtidos y alimentos acidificados sí). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Sounds like an inflatable (bounce houses need state inspection paperwork, coming later). Our team will look at it. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Parece un inflable (los brincolines necesitan papeles de inspección del estado; vendrán más adelante). Nuestro equipo lo revisará. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. Our photo check wants a person to look at a photo. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Nuestra revisión de fotos quiere que una persona vea una foto. Los clientes no lo ven hasta entonces.'],
  ['"{q}" is waiting for a check. An item of yours wasn\'t approved lately, so our team checks new items for 30 days. Buyers can\'t see it until then.', '"{q}" está esperando una revisión. Uno de sus artículos no fue aprobado hace poco, así que nuestro equipo revisa los artículos nuevos por 30 días. Los clientes no lo ven hasta entonces.'],
  ['A new {cat} job was just posted in {place}: "{q}"', 'Se acaba de publicar un trabajo nuevo ({cat}) en {place}: "{q}"'],
  ["Your card is on hold for {amount}. You're only charged when you hire someone.", "Su tarjeta tiene una retención de {amount}. Solo se le cobra cuando contrata a alguien."],
  ['Nobody was hired for "{q}", so the hold on your card was released. Your card was not charged.', 'No se contrató a nadie para "{q}", así que se liberó la retención de su tarjeta. No se le cobró a su tarjeta.'],
  // JOB-127: the released notice now says the bank may show the hold as pending for a few days.
  ['Nobody was hired for "{q}", so we released the hold on your card. You weren\'t charged. Your bank may show it as pending for a few days before it drops off.', 'No se contrató a nadie para "{q}", así que liberamos la retención de su tarjeta. No se le cobró. Su banco puede mostrarla como pendiente unos días antes de que desaparezca.'],
  ['{name} cancelled "{q}". Don\'t go.', '{name} canceló "{q}". No vaya.'],
  // JOB-115 / JOB-120 (20261217110410).
  ['{name} accepted "{q}", so your card was charged {amount}, including the one-time {amount2} setup fee. We hold it until you approve the work.', '{name} aceptó "{q}", así que se cobró {amount} a su tarjeta, incluida la tarifa única de configuración de {amount2}. Lo retenemos hasta que usted apruebe el trabajo.'],
  ['{name} accepted "{q}", so your card was charged {amount}. We hold it until you approve the work.', '{name} aceptó "{q}", así que se cobró {amount} a su tarjeta. Lo retenemos hasta que usted apruebe el trabajo.'],
  ['{name} accepted "{q}", so your card was charged. We hold it until you approve the work.', '{name} aceptó "{q}", así que se cobró a su tarjeta. Lo retenemos hasta que usted apruebe el trabajo.'],
  ['Your bank payment for "{q}" arrived, so your job is posted. Nearby Helprs can see it now.', 'Llegó su pago bancario por "{q}", así que su trabajo está publicado. Los Helprs cercanos ya lo pueden ver.'],
  ['Your bank payment for "{q}" arrived. We hold it until you approve the work.', 'Llegó su pago bancario por "{q}". Lo retenemos hasta que usted apruebe el trabajo.'],
  ['Your payment for "{q}" is safely held and will be released after the job is completed.', 'Su pago por "{q}" está retenido de forma segura y se libera cuando se termine el trabajo.'],
  ['Your payment for "{q}" is safely held in escrow and will release after the job is completed.', 'Su pago por "{q}" está retenido de forma segura y se libera cuando se termine el trabajo.'],
  ['{name} accepted "{q}". You\'re all set.', '{name} aceptó "{q}". Todo listo.'],
  ['{name} has arrived for "{q}". Next: nothing for you to do; they mark it done when they finish.', '{name} llegó para "{q}". Siguiente: usted no tiene que hacer nada; lo marcan como terminado al acabar.'],
  // JOB-255 (20261203233936): the poster's arrival notice by whether the location confirmed it.
  ['{name} has arrived for "{q}". Their location confirmed they\'re there. Nothing for you to do; they mark it done when they finish.', '{name} llegó para "{q}". Su ubicación confirmó que está ahí. Usted no tiene que hacer nada; lo marcan como terminado al acabar.'],
  ['{name} checked in for "{q}". Tap Confirm they\'ve arrived on the job so they can start.', '{name} marcó su llegada a "{q}". Toque Confirmar que llegó en el trabajo para que pueda empezar.'],
  ['{name} has arrived for "{q}"', '{name} llegó para "{q}"'],
  ["Your message was hidden from the other person because it looked like contact info or taking the job off-platform. This is a warning; a second one is a final warning.", "Su mensaje se ocultó a la otra persona porque parecía un dato de contacto o un intento de llevar el trabajo fuera de la app. Esta es una advertencia; la segunda es la advertencia final."],
  ['Take 30 seconds to rate your crew for "{q}". Reviews help the next person feel safe choosing. You can review until {date}.', 'Tome 30 segundos para calificar a su equipo por "{q}". Las reseñas ayudan a la próxima persona a elegir con confianza. Puede dejar su reseña hasta el {date}.'],
  ['Take 30 seconds to rate your Helpr for "{q}". Reviews help the next person feel safe choosing. You can review until {date}.', 'Tome 30 segundos para calificar a su Helpr por "{q}". Las reseñas ayudan a la próxima persona a elegir con confianza. Puede dejar su reseña hasta el {date}.'],
  ['Take 30 seconds to rate the person who posted this job for "{q}". Reviews help the next person feel safe choosing. You can review until {date}.', 'Tome 30 segundos para calificar a la persona que publicó "{q}". Las reseñas ayudan a la próxima persona a elegir con confianza. Puede dejar su reseña hasta el {date}.'],
  ['Take 30 seconds to rate {name} for "{q}". Reviews help the next person feel safe choosing. You can review until {date}.', 'Tome 30 segundos para calificar a {name} por "{q}". Las reseñas ayudan a la próxima persona a elegir con confianza. Puede dejar su reseña hasta el {date}.'],
  ['Take 30 seconds to rate the person who posted this job for "{q}". Reviews help the next person feel safe choosing.', 'Tome 30 segundos para calificar a la persona que publicó "{q}". Las reseñas ayudan a la próxima persona a elegir con confianza.'],
  ['Take 30 seconds to rate your Helpr for "{q}". Reviews help the next person feel safe choosing.', 'Tome 30 segundos para calificar a su Helpr por "{q}". Las reseñas ayudan a la próxima persona a elegir con confianza.'],
  ['Thanks for approving "{q}". Your Helpr is paid {date}.', 'Gracias por aprobar "{q}". A su Helpr se le paga el {date}.'],
  ["Your card is saved. We'll hold {amount} about 4 days before the job, and you're only charged when you hire someone.", "Su tarjeta está guardada. Retendremos {amount} unos 4 días antes del trabajo, y solo se le cobra cuando contrata a alguien."],
  // DEC-150 (20261204083605): the "Card saved" notice's words.
  ["We saved this card so your next Declutter buy is quicker. It's only charged when you tap Pay, or for automatic tips or repeating jobs if you turn those on.", "Guardamos esta tarjeta para que su próxima compra en Declutter sea más rápida. Solo se cobra cuando usted toca Pagar, o por propinas automáticas o trabajos que se repiten si usted los activa."],
  ["Your card is saved. It is charged only when you buy, or automatically where you turned on automatic charges.", "Su tarjeta está guardada. Solo se le cobra cuando compra, o automáticamente donde activó los cobros automáticos."],
  ['{name} is heading to your job: "{q}". Next: nothing for you to do until they arrive.', '{name} va camino a su trabajo: "{q}". Siguiente: no tiene que hacer nada hasta que llegue.'],
  ['{name} is heading to your job: "{q}"', '{name} va camino a su trabajo: "{q}"'],
  ['Someone applied to "{q}"', 'Alguien se postuló a "{q}"'],
  ['{name} applied to "{q}". Next: review and pick a Helpr before it starts {date} at {time}.', '{name} se postuló a "{q}". Siguiente: revise y elija un Helpr antes de que empiece el {date} a las {time}.'],
  ['{name} applied to "{q}". Next: review and pick a Helpr before {date}.', '{name} se postuló a "{q}". Siguiente: revise y elija un Helpr antes del {date}.'],
  ['{name} applied to "{q}". Next: review and pick a Helpr by {date} at {time}.', '{name} se postuló a "{q}". Siguiente: revise y elija un Helpr antes del {date} a las {time}.'],
  ['{name} applied to "{q}"', '{name} se postuló a "{q}"'],
  ['"{q}" was approved. {amount} will be sent to your account {date}, after the one-time {amount2} account setup fee.', '"{q}" fue aprobado. Se enviarán {amount} a su cuenta el {date}, después del cargo único de {amount2} por configurar la cuenta.'],
  ['"{q}" was approved. {amount} will be sent to your account {date}.', '"{q}" fue aprobado. Se enviarán {amount} a su cuenta el {date}.'],
  ['Our automatic check flagged "{q}" ({any}). Our team will look at it before you\'re paid.', 'Nuestra revisión automática marcó "{q}" ({any}). Nuestro equipo lo revisará antes de que le paguen.'],
  ['Our automatic check flagged "{q}" ({any}). Our team will look at it. Buyers can\'t see it until then.', 'Nuestra revisión automática marcó "{q}" ({any}). Nuestro equipo lo va a revisar. Los compradores no lo ven hasta entonces.'],
  ['Our automatic check flagged "{q}" ({any}). Someone from Louisiana Helpr will look at it. Buyers can\'t see it until then.', 'Nuestra revisión automática marcó "{q}" ({any}). Alguien de Louisiana Helpr lo va a revisar. Los compradores no lo ven hasta entonces.'],
  // FTUD-50 (20261212030000): the rejection notice now ends with the next step (before the shorter shape, which would swallow it).
  ['"{q}" wasn\'t approved: {any} Open it on your Selling tab and tap Fix and send again.', '"{q}" no fue aprobado: {any} Ábralo en su pestaña Vendiendo y toque Corregir y enviar otra vez.'],
  ['"{q}" wasn\'t approved: {any}', '"{q}" no fue aprobado: {any}'],
  ['"{q}" was taken down: {any}', '"{q}" fue retirado: {any}'],
  ['"{q}" was up four times without a buyer, so it\'s off sale now. Open Selling to have a Helpr take it to donation.', '"{q}" estuvo publicado cuatro veces sin comprador, así que ya no está a la venta. Abra Vendiendo para que un Helpr lo lleve a donación.'],
  ['"{q}" was up four times without a buyer, so it\'s off sale now.', '"{q}" estuvo publicado cuatro veces sin comprador, así que ya no está a la venta.'],
  ["Our automatic check of \"{q}\" didn't finish, so someone from Louisiana Helpr will look at it before you're paid.", 'Nuestra revisión automática de "{q}" no terminó, así que alguien de Louisiana Helpr lo va a revisar antes de que le paguen.'],
  ["Our automatic check of \"{q}\" didn't finish, so someone from Louisiana Helpr will look at it. Buyers can't see it until then.", 'Nuestra revisión automática de "{q}" no terminó, así que alguien de Louisiana Helpr lo va a revisar. Los compradores no lo ven hasta entonces.'],
  ['Your offer for "{q}" expired without an answer. It\'s open to everyone again.', 'Su oferta para "{q}" venció sin respuesta. Está abierto para todos otra vez.'],
  ["{q2} in {place} · {amount}. Tap to review and apply.", "{q2} en {place} · {amount}. Toque para ver y postularse."],
  ["Your payout account is fully set up! You can now receive payments for completed jobs.", "¡Su cuenta de pagos está lista! Ya puede recibir pagos por los trabajos terminados."],
  ["Your identity has been verified! You're cleared to start using Helpr.", "¡Su identidad fue verificada! Ya puede empezar a usar Helpr."],
  ['"{q}" was cancelled by the person who posted it.', 'La persona que publicó "{q}" lo canceló.'],
  ["{name} sent you a {amount} credit to use toward any job. Tap to redeem it.", "{name} le envió un crédito de {amount} para usar en cualquier trabajo. Toque para usarlo."],
  ["Stripe needs a few more details before your pay can be sent. Open Money to finish. It takes a few minutes.", "Stripe necesita unos datos más antes de poder enviarle su pago. Abra Dinero para terminar. Toma unos minutos."],
  // FTU-1734 (Q3-38): payout_payee_wait_seen's messages, "You › Money" as the Spanish app names it ("Perfil › Dinero").
  ["Your old payout account stopped working. Add your bank again in You › Money and we send your {amount} within about an hour.", "Su cuenta de pagos anterior dejó de funcionar. Agregue su banco otra vez en Perfil › Dinero y le enviamos sus {amount} en más o menos una hora."],
  ["Your old payout account stopped working. Set up payouts again in You › Money and we send your {amount} within about an hour.", "Su cuenta de pagos anterior dejó de funcionar. Configure sus pagos otra vez en Perfil › Dinero y le enviamos sus {amount} en más o menos una hora."],
  ["{amount} is waiting for you. Verify your ID once with Stripe and we send it within about an hour.", "Le esperan {amount}. Verifique su identidad una vez con Stripe y se los enviamos en más o menos una hora."],
  ["{amount} is waiting for you. Stripe is reviewing your payout account; we send it as soon as they finish. Nothing to do unless Stripe asks you for something.", "Le esperan {amount}. Stripe está revisando su cuenta de pagos; se los enviamos en cuanto terminen. No tiene que hacer nada a menos que Stripe le pida algo."],
  ["{amount} is waiting for you, but Stripe would not approve your payout account. Contact Louisiana Helpr support and we will help you sort it out.", "Le esperan {amount}, pero Stripe no aprobó su cuenta de pagos. Escríbale al equipo de ayuda de Louisiana Helpr y le ayudamos a resolverlo."],
  ["{amount} is waiting for you, but your payout account can no longer be used. Add your bank again in You › Money.", "Le esperan {amount}, pero su cuenta de pagos ya no se puede usar. Agregue su banco otra vez en Perfil › Dinero."],
  ["{amount} is waiting for you, but your payout account can no longer be used. Set up payouts again in You › Money.", "Le esperan {amount}, pero su cuenta de pagos ya no se puede usar. Configure sus pagos otra vez en Perfil › Dinero."],
  ["{amount} from your sale is waiting for you. Add your bank with Stripe in You › Money (about 5 minutes) and we send it within about an hour.", "Le esperan {amount} de su venta. Agregue su banco con Stripe en Perfil › Dinero (unos 5 minutos) y se los enviamos en más o menos una hora."],
  ["{amount} is waiting for you. Add your bank with Stripe in You › Money (about 5 minutes) and we send it within about an hour.", "Le esperan {amount}. Agregue su banco con Stripe en Perfil › Dinero (unos 5 minutos) y se los enviamos en más o menos una hora."],
  ["{amount} is waiting for you. Finish the last Stripe step in You › Money and we send it within about an hour.", "Le esperan {amount}. Termine el último paso de Stripe en Perfil › Dinero y se los enviamos en más o menos una hora."],
  // Q4-78 review (FTU-0978): helpr_task_confirm's "Delivery done" (newest 20261211060100): the title and its two messages.
  ["Delivery done", "Entrega terminada"],
  ['"{q}" is delivered. Add your bank in You › Money to get your {amount}. We send it as soon as you do.', '"{q}" se entregó. Agregue su banco en Perfil › Dinero para recibir sus {amount}. Se los enviamos en cuanto lo haga.'],
  ['"{q}" is delivered. Set up payouts in You › Money to get your {amount}. We send it as soon as you do.', '"{q}" se entregó. Configure sus pagos en Perfil › Dinero para recibir sus {amount}. Se los enviamos en cuanto lo haga.'],
  ['"{q}" is delivered. {amount} is on its way to your payout account.', '"{q}" se entregó. {amount} van en camino a su cuenta de pagos.'],
  // SHO-071 (12-15): a finished shop order whose payout account is not ready (20261216191600).
  ["Add your bank in You › Money to get your {amount}. We send it as soon as you do.", "Agregue su banco en Perfil › Dinero para recibir sus {amount}. Se los enviamos en cuanto lo haga."],
  ["Set up payouts in You › Money to get your {amount}. We send it as soon as you do.", "Configure sus pagos en Perfil › Dinero para recibir sus {amount}. Se los enviamos en cuanto lo haga."],
  ["{name} sent you a {amount} gift card to use on any job. Tap to claim it.", "{name} le envió una tarjeta de regalo de {amount} para usar en cualquier trabajo. Toque para reclamarla."],
  ["{n} new jobs posted in the last 24 hours — {amount} to {amount2}. Tap to browse.", "{n} trabajos nuevos en las últimas 24 horas: de {amount} a {amount2}. Toque para verlos."],
  ["1 new job posted in the last 24 hours — {amount}. Tap to browse.", "1 trabajo nuevo en las últimas 24 horas: {amount}. Toque para verlo."],
  ['Payment for "{q}" is held.', 'El pago por "{q}" está retenido.'],
  ['Payment for "{q}" is held safely. Get to work!', 'El pago por "{q}" está retenido de forma segura. ¡A trabajar!'],
  ['Payment for "{q}" is now in escrow. Get to work!', 'El pago por "{q}" ya está retenido. ¡A trabajar!'],
  ['Payment for "{q}" is held. Next: confirm you\'ll be there by {date} at {time}.', 'El pago por "{q}" está retenido. Siguiente: confirme que va a ir antes del {date} a las {time}.'],
  ['You\'re both confirmed for "{q}" on {date}.', 'Los dos confirmaron "{q}" para el {date}.'],
  ['"{q}" — its scheduled time has passed and nobody has marked it done. Message your Helpr, or report a problem if something went wrong.', '"{q}": ya pasó la hora programada y nadie lo ha marcado como terminado. Escríbale a su Helpr, o reporte un problema si algo salió mal.'],
  ['"{q}" — its scheduled time has passed. Tap Mark it done so your payment can be released.', '"{q}": ya pasó la hora programada. Toque Marcar como terminado para que se libere su pago.'],
  ['"{q}" — its scheduled time has passed. Tap Mark job complete so your payment can be released.', '"{q}": ya pasó la hora programada. Toque Marcar como terminado para que se libere su pago.'],
  ['"{q}" starts soon — tap to confirm you\'re still on so your Helpr knows it\'s a go.', '"{q}" empieza pronto: toque para confirmar que sigue en pie y su Helpr sepa que va.'],
  ['"{q}" starts soon — tap to confirm you\'re still on. One tap keeps your spot.', '"{q}" empieza pronto: toque para confirmar que sigue en pie. Un toque guarda su lugar.'],
  ['"{q}" starts {date} — tap to confirm you\'re still on. One tap keeps your spot.', '"{q}" empieza el {date}: toque para confirmar que sigue en pie. Un toque guarda su lugar.'],
  ['"{q}" starts {date} at {time}. Nothing to confirm. Just tap I\'m on my way when you leave.', '"{q}" empieza el {date} a las {time}. No hay nada que confirmar. Solo toque Voy en camino cuando salga.'],
  ['"{q}" starts {date}. Nothing to confirm. Just tap I\'m on my way when you leave.', '"{q}" empieza el {date}. No hay nada que confirmar. Solo toque Voy en camino cuando salga.'],
  ['"{q}" starts {date} at {time}. You\'ll see each Helpr on the job as they head out and arrive.', '"{q}" empieza el {date} a las {time}. Verá a cada Helpr en el trabajo cuando salga y cuando llegue.'],
  ['"{q}" starts {date}. You\'ll see each Helpr on the job as they head out and arrive.', '"{q}" empieza el {date}. Verá a cada Helpr en el trabajo cuando salga y cuando llegue.'],
  ['The seller sent you a message about "{q}".', 'El vendedor le envió un mensaje sobre "{q}".'],
  ['The buyer sent you a message about "{q}".', 'El comprador le envió un mensaje sobre "{q}".'],
  ['{name} confirmed "{q}". Next: confirm your side before {date}.', '{name} confirmó "{q}". Siguiente: confirme de su lado antes del {date}.'],
  // JOB-625: the clash notice ("you" to the Helpr who asked, "your Helpr" to a poster who asked).
  ['"{q}" stays on {date} at {time}: you\'re already booked for another job at the new time.', '"{q}" sigue el {date} a las {time}: usted ya tiene otro trabajo a la nueva hora.'],
  ['"{q}" stays on {date}: you\'re already booked for another job at the new time.', '"{q}" sigue el {date}: usted ya tiene otro trabajo a la nueva hora.'],
  ['"{q}" stays on {date} at {time}: your Helpr is already booked at the new time.', '"{q}" sigue el {date} a las {time}: su Helpr ya tiene otro trabajo a la nueva hora.'],
  ['"{q}" stays on {date}: your Helpr is already booked at the new time.', '"{q}" sigue el {date}: su Helpr ya tiene otro trabajo a la nueva hora.'],
  // JOB-628: job_confirmed names the real deadline and the next step, both-confirmed included.
  ['You\'re both confirmed for "{q}" on {date}. Next: tap I\'m on my way when you leave.', 'Los dos confirmaron "{q}" para el {date}. Siguiente: toque Voy en camino cuando salga.'],
  ['You\'re both confirmed for "{q}". Next: tap I\'m on my way when you leave.', 'Los dos confirmaron "{q}". Siguiente: toque Voy en camino cuando salga.'],
  ['You\'re both confirmed for "{q}" on {date}. Next: nothing to do until {name} is on the way.', 'Los dos confirmaron "{q}" para el {date}. Siguiente: nada que hacer hasta que {name} vaya en camino.'],
  ['You\'re both confirmed for "{q}". Next: nothing to do until {name} is on the way.', 'Los dos confirmaron "{q}". Siguiente: nada que hacer hasta que {name} vaya en camino.'],
  ['{name} confirmed "{q}". Next: tap Confirm you\'ll be there by {any}, or the job is reposted to other Helprs.', '{name} confirmó "{q}". Siguiente: toque Confirme que irá antes de {any}, o el trabajo se vuelve a publicar para otros Helprs.'],
  ['{name} confirmed "{q}". Next: tap Confirm you\'ll be there by {any}.', '{name} confirmó "{q}". Siguiente: toque Confirme que irá antes de {any}.'],
  ['{name} confirmed "{q}". Next: tap Confirm you\'ll be there.', '{name} confirmó "{q}". Siguiente: toque Confirme que irá.'],
  ['{name} confirmed they\'ll be at "{q}". Next: tap Confirm it\'s still on before it starts {any}.', '{name} confirmó que irá a "{q}". Siguiente: toque Confirmar que sigue en pie antes de que empiece {any}.'],
  ['{name} confirmed they\'ll be at "{q}". Next: tap Confirm it\'s still on.', '{name} confirmó que irá a "{q}". Siguiente: toque Confirmar que sigue en pie.'],
  ['{name} confirmed you\'ve arrived for "{q}". Next: start the work, and mark it done when you finish.', '{name} confirmó que usted llegó para "{q}". Siguiente: empiece el trabajo y márquelo como terminado al acabar.'],
  ["The seller is waiting on your reply about your order. Next: open the message and reply.", "El vendedor espera su respuesta sobre su pedido. Siguiente: abra el mensaje y responda."],
  ["The seller is still waiting on your reply about your order. Next: open the message and reply.", "El vendedor todavía espera su respuesta sobre su pedido. Siguiente: abra el mensaje y responda."],
  // JOB-545: the job message alert, its email, the unread-reminder rungs (with and without a job title), the preview-off
  // line and the attachment-only preview.
  ["{name} sent you a message on Louisiana Helpr. Open the conversation to read it and reply.", "{name} le envió un mensaje en Louisiana Helpr. Abra la conversación para leerlo y responder."],
  ['{name} is waiting on your reply about "{q}". Next: open the message and reply.', '{name} espera su respuesta sobre "{q}". Siguiente: abra el mensaje y responda.'],
  ['{name} is still waiting on your reply about "{q}". Next: open the message and reply.', '{name} todavía espera su respuesta sobre "{q}". Siguiente: abra el mensaje y responda.'],
  ["{name} is waiting on your reply. Next: open the message and reply.", "{name} espera su respuesta. Siguiente: abra el mensaje y responda."],
  ["{name} is still waiting on your reply. Next: open the message and reply.", "{name} todavía espera su respuesta. Siguiente: abra el mensaje y responda."],
  ["Sent you a message.", "Le envió un mensaje."],
  ["📎 Attachment", "📎 Archivo adjunto"],
  ['{name} started work on "{q}". Next: check it and confirm it\'s done once they mark it done.', '{name} empezó a trabajar en "{q}". Siguiente: revíselo y confirme que está terminado cuando lo marquen.'],
  ['{name} started working on "{q}".', '{name} empezó a trabajar en "{q}".'],
  ['The helpr has fixed the revision for "{q}". You have 72 hours to approve it or open a dispute. If we don\'t hear from you by then, Helpr support will reach out. Your payment stays held until it\'s approved.', 'El Helpr hizo la corrección de "{q}". Tiene 72 horas para aprobarla o abrir una disputa. Si no sabemos de usted para entonces, el equipo de ayuda de Helpr se comunicará. Su pago sigue retenido hasta que lo apruebe.'],
  ['{name} sent the fix for "{q}". Check it, then tap Approve and release, or Something\'s not right if it still isn\'t right. If we don\'t hear from you in 72 hours, our team steps in. Your payment stays held until then.', '{name} envió la corrección de "{q}". Revísela y toque Aprobar y liberar, o Algo no está bien si todavía no está bien. Si no sabemos de usted en 72 horas, nuestro equipo interviene. Su pago sigue retenido hasta entonces.'],
  ['We removed your review of {name} for "{q}". It broke our review rules, so it no longer shows to anyone.', 'Quitamos su reseña de {name} por "{q}". No cumplía nuestras reglas de reseñas, así que ya no la ve nadie.'],
  ['{name} replied to your review for "{q}". Replies show on their profile.', '{name} respondió a su reseña por "{q}". Las respuestas se ven en su perfil.'],
  ['{name} reviewed you for "{q}". It unlocks once you review them too, or in 14 days.', '{name} le dejó una reseña por "{q}". Se muestra cuando usted también le deje una, o en 14 días.'],
  // DEC-496 / FTU-0426 (Q4-34): a Declutter review tells the person it is about (declutter_review_notify_reviewee).
  ['{name} reviewed you for "{q}". It shows once you review them too, or 14 days after the handover.', '{name} le dejó una reseña por "{q}". Se muestra cuando usted también le deje una, o 14 días después de la entrega.'],
  ['{name} reviewed you for "{q}". You both left a review, so both are up now.', '{name} le dejó una reseña por "{q}". Los dos dejaron una reseña, así que las dos ya se ven.'],
  ['{name} saw your fix request on "{q}" and will fix it. Payment stays held until you confirm. Next: confirm it\'s done once it\'s fixed.', '{name} vio su pedido de arreglo en "{q}" y lo va a arreglar. El pago sigue retenido hasta que usted confirme. Siguiente: confirme cuando esté arreglado.'],
  ['"{q}" is live. Buyers can see it now.', '"{q}" está publicado. Los compradores ya lo ven.'],
  ['"{q}" is approved. Buyers can see it now.', '"{q}" está aprobado. Los compradores ya lo ven.'],
  ["{n} listings are live. Buyers can see them now.", "{n} anuncios están publicados. Los compradores ya los ven."],
  ['{name} finished "{q}" and added {n} after photo. Next: review them and approve by {date} at {time}, or Helpr support steps in.', '{name} terminó "{q}" y agregó {n} foto del después. Siguiente: revísela y apruebe antes del {date} a las {time}, o interviene el equipo de ayuda de Helpr.'],
  ['{name} finished "{q}" and added {n} after photos. Next: review them and approve by {date} at {time}, or Helpr support steps in.', '{name} terminó "{q}" y agregó {n} fotos del después. Siguiente: revíselas y apruebe antes del {date} a las {time}, o interviene el equipo de ayuda de Helpr.'],
  ['{name} finished "{q}" and added {n} after photo. Review them and confirm.', '{name} terminó "{q}" y agregó {n} foto del después. Revísela y confirme.'],
  ['{name} has finished "{q}". Please review and confirm.', '{name} terminó "{q}". Por favor revise y confirme.'],
  ['You got a {amount} offer on "{q}". Accept, decline or counter within 48 hours.', 'Recibió una oferta de {amount} por "{q}". Acepte, rechace o haga una contraoferta en menos de 48 horas.'],
  ['You got a {amount} counteroffer on "{q}". Accept, decline or counter within 48 hours.', 'Recibió una contraoferta de {amount} por "{q}". Acepte, rechace o haga una contraoferta en menos de 48 horas.'],
  ["An admin has manually verified your identity. You have full access to Helpr.", "Un administrador verificó su identidad a mano. Tiene acceso completo a Helpr."],
  ['"{q}" starts in under 12 hours and your Helpr hasn\'t confirmed they\'re still on. Message them — or line up a backup while there\'s time.', '"{q}" empieza en menos de 12 horas y su Helpr no ha confirmado que sigue en pie. Escríbale, o busque a otra persona mientras hay tiempo.'],
  // FTU-0242: the paid job's version, and the plain one.
  ['"{q}" expired: the scheduled time passed with no Helpr hired. You can repost anytime. If money is owed back to you, we\'ll send you a separate notice with the amount.', '"{q}" venció: pasó la hora programada sin contratar a un Helpr. Puede volver a publicarlo cuando quiera. Si le corresponde dinero de vuelta, le enviaremos otro aviso con el monto.'],
  ['"{q}" expired: the scheduled time passed with no Helpr hired. You can repost anytime.', '"{q}" venció: pasó la hora programada sin contratar a un Helpr. Puede volver a publicarlo cuando quiera.'],
  ['"{q}" expired: the scheduled time passed with no Helpr hired. You can repost anytime. Your card was not charged.', '"{q}" venció: pasó la hora programada sin contratar a un Helpr. Puede volver a publicarlo cuando quiera. No se le cobró a su tarjeta.'],
  ['"{q}" expires in less than 24 hours with no helpr yet. Boost it to get more visibility!', '"{q}" vence en menos de 24 horas y todavía no tiene Helpr. ¡Destáquelo para que más gente lo vea!'],
  // FTU-0244 (audit 12-03): expiring-jobs-push asks for a share, never a Boost the iPhone app can't sell.
  ['"{q}" expires in less than 24 hours and nobody\'s been picked yet. Share the link so more Helprs see it.', '"{q}" vence en menos de 24 horas y todavía no ha elegido a nadie. Comparta el enlace para que más Helprs lo vean.'],
  ["Your job expires in less than 24 hours and nobody's been picked yet. Share the link so more Helprs see it.", "Su trabajo vence en menos de 24 horas y todavía no ha elegido a nadie. Comparta el enlace para que más Helprs lo vean."],
  // FTU-0568: no applicants yet, so the line says nobody applied (not "nobody's been picked").
  ['Nobody has applied to "{q}" yet, and it closes in less than 24 hours. Share the link so more Helprs see it.', '"{q}" todavía no tiene solicitudes y vence en menos de 24 horas. Comparta el enlace para que más Helprs lo vean.'],
  ["Nobody has applied to your job yet, and it closes in less than 24 hours. Share the link so more Helprs see it.", "Su trabajo todavía no tiene solicitudes y vence en menos de 24 horas. Comparta el enlace para que más Helprs lo vean."],
  ['1 person has applied to "{q}", and it closes in less than 24 hours. Pick someone before it closes.', '1 persona se postuló a "{q}" y vence en menos de 24 horas. Elija a alguien antes de que cierre.'],
  ['{n} people have applied to "{q}", and it closes in less than 24 hours. Pick someone before it closes.', '{n} personas se postularon a "{q}" y vence en menos de 24 horas. Elija a alguien antes de que cierre.'],
  ['The deadline passed on "{q}" when the job started, so it went back to everyone. No strike.', 'El plazo de "{q}" pasó cuando empezó el trabajo, así que volvió a estar abierto para todos. Sin penalización.'],
  // JOB-181 (fix queue 1203 Q4-58, 20261217110110): nothing reopens at the start, so the offer closed.
  ['The deadline passed on "{q}" when the job started, so the offer closed. No strike.', 'El plazo de "{q}" pasó cuando empezó el trabajo, así que la oferta se cerró. Sin penalización.'],
  // JOB-186 (20261217110050): a lapsed direct offer's Helpr.
  ['The direct offer for "{q}" ran out of time before you accepted. No strike.', 'La oferta directa de "{q}" se venció antes de que usted la aceptara. Sin penalización.'],
  ['The deadline passed on "{q}" and it went back to everyone. No strike.', 'El plazo de "{q}" pasó y volvió a estar abierto para todos. Sin penalización.'],
  ['The dispute on "{q}" was not settled within 72 hours, so Helpr support will decide it. The payment stays on hold until then.', 'La disputa sobre "{q}" no se resolvió en 72 horas, así que la decidirá el equipo de ayuda de Helpr. El pago sigue retenido hasta entonces.'],
  ['Your Helpr didn\'t answer in time for "{q}". It\'s open to everyone again, so you can pick somebody else.', 'Su Helpr no respondió a tiempo para "{q}". Está abierto para todos otra vez, así que puede elegir a otra persona.'],
  // FTU-0243 (fix queue Q3-37): the too-late notice says what to do and what happens to the money (20261209120006),
  // and auto-expire-jobs' re-open notice names the Helpr and the next step.
  ['Your Helpr didn\'t answer in time for "{q}", and it\'s too late to hire someone else for that time. Pick a new date to keep it. Otherwise it closes once the start time passes, and your card isn\'t charged.', 'Su Helpr no respondió a tiempo para "{q}", y ya es tarde para contratar a otra persona para esa hora. Elija una fecha nueva para mantenerlo. Si no, se cierra cuando pase la hora de inicio, y no se le cobra a su tarjeta.'],
  ['Your Helpr didn\'t answer in time for "{q}", and it\'s too late to hire someone else for that time. Pick a new date to keep it. Otherwise it closes once the start time passes, and you\'ll get a notice with what comes back to you.', 'Su Helpr no respondió a tiempo para "{q}", y ya es tarde para contratar a otra persona para esa hora. Elija una fecha nueva para mantenerlo. Si no, se cierra cuando pase la hora de inicio, y recibirá un aviso con lo que se le devuelve.'],
  ['Your Helpr didn\'t answer in time for "{q}", and it\'s too late to hire someone else for that time. Pick a new date to keep it. Otherwise it closes once the start time passes.', 'Su Helpr no respondió a tiempo para "{q}", y ya es tarde para contratar a otra persona para esa hora. Elija una fecha nueva para mantenerlo. Si no, se cierra cuando pase la hora de inicio.'],
  ['{name} didn\'t confirm "{q}" in time, so it\'s open again. Pick another applicant or share it.', '{name} no confirmó "{q}" a tiempo, así que está abierto otra vez. Elija a otro solicitante o compártalo.'],
  // JOB-436: the auto-expire step-1 notice (the Helpr never finished accepting).
  ['{name} didn\'t finish accepting "{q}" by the deadline, so it\'s open again. Pick another applicant or share it.', '{name} no terminó de aceptar "{q}" antes del plazo, así que está abierto otra vez. Elija a otro solicitante o compártalo.'],
  ['"{q}" starts in about 30 minutes. Your helpr should be on the way.', '"{q}" empieza en unos 30 minutos. Su Helpr debería ir en camino.'],
  ['"{q}" starts in about 30 minutes. Head out so you arrive on time.', '"{q}" empieza en unos 30 minutos. Salga para llegar a tiempo.'],
  // FTU-0387 (12-16): the stalled reminders point at Mark done and release, not a report control the card lacks.
  ['"{q}": your Helpr still hasn\'t marked it done, so your payment is still on hold. If the work is finished, open the job and tap Mark done and release. If not, message them or contact Helpr support.', '"{q}": su Helpr todavía no lo ha marcado como terminado, así que su pago sigue retenido. Si el trabajo está hecho, abra el trabajo y toque Marcar como hecho y pagar. Si no, escríbale o comuníquese con el soporte de Helpr.'],
  ['"{q}": its scheduled time has passed and nobody has marked it done. Message your Helpr, or open the job and tap Mark done and release if the work is finished.', '"{q}": ya pasó la hora programada y nadie lo ha marcado como terminado. Escríbale a su Helpr, o abra el trabajo y toque Marcar como hecho y pagar si el trabajo está hecho.'],
  // JOB-389 (12-22): tips saved until the Helpr adds a bank.
  ['It is saved for you, for "{q}". Add your bank and we send it.', 'Está guardada para usted, por "{q}". Agregue su banco y se la enviamos.'],
  ['You added your bank, so we sent it. All of it is yours, for "{q}".', 'Usted agregó su banco, así que la enviamos. Es toda suya, por "{q}".'],
  ['Your {amount} tip for "{q}" goes to your Helpr once they add their bank. They get all of it. Your card was charged {amount2} in total. No action needed.', 'Su propina de {amount} por "{q}" será para su Helpr cuando agregue su banco. Recibe todo. A su tarjeta se le cobró {amount2} en total. No tiene que hacer nada.'],
  ['Your {amount} tip for this job goes to your Helpr once they add their bank. They get all of it. Your card was charged {amount2} in total. No action needed.', 'Su propina de {amount} por este trabajo será para su Helpr cuando agregue su banco. Recibe todo. A su tarjeta se le cobró {amount2} en total. No tiene que hacer nada.'],
  ['Your {amount} tip for "{q}" goes to {name} once they add their bank. They get all of it. Your card was charged {amount2} in total. No action needed.', 'Su propina de {amount} por "{q}" será para {name} cuando agregue su banco. Recibe todo. A su tarjeta se le cobró {amount2} en total. No tiene que hacer nada.'],
  ['Your {amount} tip for this job goes to {name} once they add their bank. They get all of it. Your card was charged {amount2} in total. No action needed.', 'Su propina de {amount} por este trabajo será para {name} cuando agregue su banco. Recibe todo. A su tarjeta se le cobró {amount2} en total. No tiene que hacer nada.'],
  // FTU-0440 (12-16): automatic tip messages name the Helpr and the job.
  ['We sent {name} a {amount} tip for "{q}". They get all of it. Your card was charged {amount2} in total. No action needed.', 'Le enviamos a {name} una propina de {amount} por "{q}". Recibe todo. A su tarjeta se le cobró {amount2} en total. No tiene que hacer nada.'],
  ['We sent your Helpr a {amount} tip for "{q}". They get all of it. Your card was charged {amount2} in total. No action needed.', 'Le enviamos a su Helpr una propina de {amount} por "{q}". Recibe todo. A su tarjeta se le cobró {amount2} en total. No tiene que hacer nada.'],
  ['We sent {name} a {amount} tip for this job. They get all of it. Your card was charged {amount2} in total. No action needed.', 'Le enviamos a {name} una propina de {amount} por este trabajo. Recibe todo. A su tarjeta se le cobró {amount2} en total. No tiene que hacer nada.'],
  ['You don\'t have a saved card, so your automatic tip for "{q}" wasn\'t sent. Tap to tip {name} now.', 'No tiene una tarjeta guardada, así que su propina automática por "{q}" no se envió. Toque para darle una propina a {name} ahora.'],
  ['You don\'t have a saved card, so your automatic tip for "{q}" wasn\'t sent. Tap to tip your Helpr now.', 'No tiene una tarjeta guardada, así que su propina automática por "{q}" no se envió. Toque para darle una propina a su Helpr ahora.'],
  ['We couldn\'t charge your automatic tip for "{q}". You can send {name} a tip in a tap.', 'No pudimos cobrar su propina automática por "{q}". Puede enviarle una propina a {name} con un toque.'],
  ['We couldn\'t charge your automatic tip for "{q}". You can send your Helpr a tip in a tap.', 'No pudimos cobrar su propina automática por "{q}". Puede enviarle una propina a su Helpr con un toque.'],
  ['"{q}" — your Helpr still hasn\'t marked it done, so your payment is still on hold. Message them, or report a problem and our team will review it.', '"{q}": su Helpr todavía no lo ha marcado como terminado, así que su pago sigue retenido. Escríbale, o reporte un problema y nuestro equipo lo revisará.'],
  ['Your application for "{q}" was not selected', 'Su postulación para "{q}" no fue elegida'],
  ['You got a {n}-star review for "{q}".', 'Recibió una reseña de {n} estrellas por "{q}".'],
  ['{name} picked you for "{q}". Next: accept by {any}, or the offer expires.', '{name} lo eligió para "{q}". Siguiente: acepte antes de {any}, o la oferta vence.'],
  ['"{q}" starts at {time} at {place}. Tap for directions.', '"{q}" empieza a las {time} en {place}. Toque para ver cómo llegar.'],
  // FTU-0516 (fix queue 12-03 Q3-23): the 2-hour reminder names the real path to Directions (20261207230000).
  ['"{q}" starts at {time} at {place}. Tap to open the job, then More, then Directions.', '"{q}" empieza a las {time} en {place}. Toque para abrir el trabajo, luego Más, luego Cómo llegar.'],
  ['"{q}" starts at {time}. Tap to open the job, then More, then Directions.', '"{q}" empieza a las {time}. Toque para abrir el trabajo, luego Más, luego Cómo llegar.'],
  ['{name} comes back to finish "{q}" today at {time}.', '{name} regresa hoy a las {time} para terminar "{q}".'],
  ['Your payout for "{q}" has been released to your account.', 'Su pago por "{q}" se liberó a su cuenta.'],
  ['Your offer on "{q}" was declined. Nothing was charged.', 'Su oferta por "{q}" fue rechazada. No se cobró nada.'],
  ['You\'ve been selected for "{q}". Respond within 24 hours or the offer expires.', 'Lo eligieron para "{q}". Responda en menos de 24 horas o la oferta vence.'],
  ['You have a job today at {time}: "{q}".', 'Tiene un trabajo hoy a las {time}: "{q}".'],
  ['You didn\'t pay for "{q}" in time, so it went back up for sale. You were not charged and you get no strike.', 'No pagó "{q}" a tiempo, así que volvió a estar a la venta. No se le cobró y no recibe una falta.'],
  ['We\'re checking "{q}" before buyers see it. We\'ll tell you when it\'s live.', 'Estamos revisando "{q}" antes de que lo vean los compradores. Le avisaremos cuando esté publicado.'],
  ["Stripe couldn't confirm it on its own, so a person on our team is checking it, usually within 24 hours. You can also try again with Stripe.", "Stripe no pudo confirmarla por su cuenta, así que una persona de nuestro equipo la está revisando, por lo general en menos de 24 horas. También puede intentarlo de nuevo con Stripe."],
  ["Your ID check is done. Open your posts to send your offer again.", "Su verificación de identidad está lista. Abra sus publicaciones para enviar su oferta de nuevo."],
  ["Your ID check is done. You won't be asked again.", "Su verificación de identidad está lista. No se la volveremos a pedir."],
  ["Your ID is verified. Go back and send your offer.", "Su identidad está verificada. Vuelva y envíe su oferta."],
  ["We couldn't auto-verify your ID. Our team will review it within 24 hours.", "No pudimos verificar su identidad automáticamente. Nuestro equipo la revisará en menos de 24 horas."],
  ['The person who posted this job confirmed you\'ve arrived for "{q}".', 'La persona que publicó este trabajo confirmó que usted llegó para "{q}".'],
  ['The handover of "{q}" is done. If something is wrong with it, you can ask the seller for a refund within 24 hours. Leave the seller a review.', 'La entrega de "{q}" está hecha. Si algo está mal, puede pedirle un reembolso al vendedor en menos de 24 horas. Déjele una reseña al vendedor.'],
  ['The buyer took back their offer on "{q}".', 'El comprador retiró su oferta por "{q}".'],
  ['The buyer paid {amount} for "{q}". You get paid after the handover.', 'El comprador pagó {amount} por "{q}". A usted se le paga después de la entrega.'],
  ['The buyer paid {amount} for "{q}". You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". Le pagamos 24 horas después de la entrega.'],
  // DEC-135 (fix queue 1203 Q4-10, 20261208002317): the seller's "Buyer paid" names one next step per handover.
  ['The buyer paid {amount} for "{q}". {any} Once it\'s out, post a photo of it from Selling. That photo is how you get paid. You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". {any} Cuando lo deje afuera, suba una foto desde Vendiendo. Esa foto es la que le permite cobrar. Le pagamos 24 horas después de la entrega.'],
  ['The buyer paid {amount} for "{q}". They pick a pickup time next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". Ahora elige una hora para recogerlo y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega.'],
  ['The buyer paid {amount} for "{q}". They pick a time to meet next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". Ahora elige una hora para reunirse y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega.'],
  ['The buyer paid {amount} for "{q}". A Helpr picks it up from you and brings it to them. Open Selling to see when. You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". Un Helpr lo recoge en su casa y se lo lleva. Abra Vendiendo para ver cuándo. Le pagamos 24 horas después de la entrega.'],
  ['The buyer paid {amount} for "{q}". You deliver it. Open Selling to see the day and time. You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". Usted lo entrega. Abra Vendiendo para ver el día y la hora. Le pagamos 24 horas después de la entrega.'],
  ['The buyer paid {amount} for "{q}". Ship it as shown in Selling. You\'re paid 24 hours after the handover.', 'El comprador pagó {amount} por "{q}". Envíelo como se indica en Vendiendo. Le pagamos 24 horas después de la entrega.'],
  // DEC-135 review (20261208003100): the buyer is named ({name}; "The buyer" when hidden), and a seller whose payouts are
  // not on reads one more line to add a bank. Specific next steps first; the bare {any} (a booked time alone) last.
  ['{name} paid {amount} for "{q}". {any} Once it\'s out, post a photo of it from Selling. That photo is how you get paid. You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". {any} Cuando lo deje afuera, suba una foto desde Vendiendo. Esa foto es la que le permite cobrar. Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". They pick a pickup time next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". Ahora elige una hora para recogerlo y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". They pick a time to meet next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". Ahora elige una hora para reunirse y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". A Helpr picks it up from you and brings it to them. Open Selling to see when. You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". Un Helpr lo recoge en su casa y se lo lleva. Abra Vendiendo para ver cuándo. Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". You deliver it. Open Selling to see the day and time. You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". Usted lo entrega. Abra Vendiendo para ver el día y la hora. Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". Ship it as shown in Selling. You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". Envíelo como se indica en Vendiendo. Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". {any} You\'re paid 24 hours after the handover.', '{name} pagó {amount} por "{q}". {any} Le pagamos 24 horas después de la entrega.'],
  ['{name} paid {amount} for "{q}". {any} Once it\'s out, post a photo of it from Selling. That photo is how you get paid. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". {any} Cuando lo deje afuera, suba una foto desde Vendiendo. Esa foto es la que le permite cobrar. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". They pick a pickup time next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". Ahora elige una hora para recogerlo y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". They pick a time to meet next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". Ahora elige una hora para reunirse y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". A Helpr picks it up from you and brings it to them. Open Selling to see when. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". Un Helpr lo recoge en su casa y se lo lleva. Abra Vendiendo para ver cuándo. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". You deliver it. Open Selling to see the day and time. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". Usted lo entrega. Abra Vendiendo para ver el día y la hora. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". Ship it as shown in Selling. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". Envíelo como se indica en Vendiendo. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  ['{name} paid {amount} for "{q}". {any} You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.', '{name} pagó {amount} por "{q}". {any} Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que su dinero salga justo después de la entrega.'],
  // DEC-135 second review (20261208003200): the bank line no longer promises the money goes out right after the handover.
  ['{name} paid {amount} for "{q}". {any} Once it\'s out, post a photo of it from Selling. That photo is how you get paid. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". {any} Cuando lo deje afuera, suba una foto desde Vendiendo. Esa foto es la que le permite cobrar. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". They pick a pickup time next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". Ahora elige una hora para recogerlo y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". They pick a time to meet next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". Ahora elige una hora para reunirse y le avisaremos cuando lo haga. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". A Helpr picks it up from you and brings it to them. Open Selling to see when. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". Un Helpr lo recoge en su casa y se lo lleva. Abra Vendiendo para ver cuándo. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". You deliver it. Open Selling to see the day and time. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". Usted lo entrega. Abra Vendiendo para ver el día y la hora. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". Ship it as shown in Selling. You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". Envíelo como se indica en Vendiendo. Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['{name} paid {amount} for "{q}". {any} You\'re paid 24 hours after the handover. Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.', '{name} pagó {amount} por "{q}". {any} Le pagamos 24 horas después de la entrega. Agregue su banco con Stripe ahora (unos 5 minutos) para que nada detenga su pago.'],
  ['The buyer let "{q}" go before checking out. It\'s back on sale.', 'El comprador dejó "{q}" antes de pagar. Está de nuevo a la venta.'],
  ['The buyer did not pay for "{q}" in time, so it is back up for sale.', 'El comprador no pagó "{q}" a tiempo, así que está de nuevo a la venta.'],
  ['"{q}" sold for {amount}. The buyer has {n} hours to check out and pay.', '"{q}" se vendió por {amount}. El comprador tiene {n} horas para pagar.'],
  ['"{q}" sold for {amount}. The buyer has {n} minutes to check out and pay.', '"{q}" se vendió por {amount}. El comprador tiene {n} minutos para pagar.'],
  ['"{q}" is held for you at checkout for {amount}. Pay within 30 minutes or it goes back up for sale. Your card is not charged until you pay.', '"{q}" está reservado para usted por {amount}. Pague en menos de 30 minutos o vuelve a estar a la venta. No se le cobra a su tarjeta hasta que pague.'],
  ['"{q}" is now on {date} at {time}.', '"{q}" ahora es el {date} a las {time}.'],
  ['"{q}" continues today at {time}.', '"{q}" sigue hoy a las {time}.'],
  ['"{q}" is saved. Pick up where you left off whenever you\'re ready.', '"{q}" está guardado. Siga donde lo dejó cuando quiera.'],
  ['"{q}" hasn\'t sold in 2 weeks. You can book a Helpr to take it to donation or the dump from My listings.', '"{q}" no se ha vendido en 2 semanas. Puede contratar a un Helpr para llevarlo a donar o a la basura desde Mis anuncios.'],
  ['"{q}" hasn\'t sold in 2 weeks. You can book a Helpr to take it to donation or the dump from the Selling tab.', '"{q}" no se ha vendido en 2 semanas. Puede contratar a un Helpr para llevarlo a donar o a la basura desde la pestaña Vendiendo.'],
  // Q5-31 review (DEC-399 DEC-410 DEC-486 DEC-566 FTU-1214 FTU-1004): the bodies this packet wrote or reworded.
  ['{name} moved their pickup for "{q}" to {date}, {any}.', '{name} cambió su recogida de "{q}" para el {date} a las {any}.'],
  // FTUD-309 (20261211235500): the picked asker's "It's yours" names porch or door and says Buying.
  ['"{q}" is yours. Porch pickup is {date}, {any}; the address is in Buying. Nothing is charged.', '"{q}" es suyo. La recogida en el porche es el {date}, {any}; la dirección está en Comprando. No se cobra nada.'],
  ['"{q}" is yours. Pickup at their door is {date}, {any}; the address is in Buying. Nothing is charged.', '"{q}" es suyo. La recogida en la puerta de su casa es el {date}, {any}; la dirección está en Comprando. No se cobra nada.'],
  ['"{q}" went to someone else. Thanks for asking. Here are other free things near you.', '"{q}" se lo llevó otra persona. Gracias por preguntar. Aquí hay otras cosas gratis cerca de usted.'],
  ['"{q}" hasn\'t sold yet. On {longdate} it renews for another 30 days on its own ({n} more renewal after this). A lower price can help it sell.', '"{q}" todavía no se ha vendido. El {longdate} se renueva solo por otros 30 días ({n} renovación más después). Un precio más bajo puede ayudar a venderlo.'],
  ['"{q}" hasn\'t sold yet. On {longdate} it renews for another 30 days on its own ({n} more renewals after this). A lower price can help it sell.', '"{q}" todavía no se ha vendido. El {longdate} se renueva solo por otros 30 días ({n} renovaciones más después). Un precio más bajo puede ayudar a venderlo.'],
  ['No one has claimed "{q}" yet. On {longdate} it renews for another 30 days on its own ({n} more renewal after this).', 'Nadie ha pedido "{q}" todavía. El {longdate} se renueva solo por otros 30 días ({n} renovación más después).'],
  ['No one has claimed "{q}" yet. On {longdate} it renews for another 30 days on its own ({n} more renewals after this).', 'Nadie ha pedido "{q}" todavía. El {longdate} se renueva solo por otros 30 días ({n} renovaciones más después).'],
  // DEC-479 (20261213071506): the price nudge's short title, and its message naming the item.
  ["Drop the price?", "¿Bajar el precio?"],
  ["Listings that haven't sold", "Anuncios que no se han vendido"],
  ["Your offer closed", "Su oferta se cerró"],
  ['"{q}" hasn\'t sold yet. Try {amount}, about 15% less. Nothing changes until you save it.', '"{q}" todavía no se ha vendido. Pruebe {amount}, alrededor de un 15% menos. Nada cambia hasta que lo guarde.'],
  ['{n} of your listings haven\'t sold in 2 weeks. Open Selling to drop a price. Nothing changes until you save it.', '{n} de sus anuncios no se han vendido en 2 semanas. Abra Vendiendo para bajar un precio. Nada cambia hasta que lo guarde.'],
  // DEC-108 (20261213071506): a reopened offer, worded by whose turn it is, and the out buyer's close.
  ['"{q}" is back on sale, so your offer is open again. The seller has 48 hours to answer it. Nothing was charged.', '"{q}" vuelve a estar a la venta, así que su oferta está abierta de nuevo. El vendedor tiene 48 horas para responder. No se cobró nada.'],
  ['"{q}" is back on sale, so the seller\'s price is open again. You have 48 hours to answer it. Nothing was charged.', '"{q}" vuelve a estar a la venta, así que el precio del vendedor está abierto de nuevo. Tiene 48 horas para responder. No se cobró nada.'],
  ['"{q}" is back on sale, so an offer the hold closed is open again. You have 48 hours to answer it.', '"{q}" vuelve a estar a la venta, así que una oferta que la reserva cerró está abierta de nuevo. Tiene 48 horas para responder.'],
  ['"{q}" is back on sale, so an offer the hold closed is open again. The buyer has 48 hours to answer your price.', '"{q}" vuelve a estar a la venta, así que una oferta que la reserva cerró está abierta de nuevo. El comprador tiene 48 horas para responder a su precio.'],
  ['"{q}" is back on sale, but your offer could not open again, so it closed. Nothing was charged.', '"{q}" vuelve a estar a la venta, pero su oferta no pudo abrirse de nuevo, así que se cerró. No se cobró nada.'],
  ['{n} of your listings haven\'t sold yet. Each one renews for another 30 days on its own. Open Selling to see them.','{n} de sus anuncios todavía no se han vendido. Cada uno se renueva solo por otros 30 días. Abra Vendiendo para verlos.'],
  ['{n} of your items haven\'t sold in 2 weeks. You can book a Helpr to take them to donation or the dump from the Selling tab.', '{n} de sus artículos no se han vendido en 2 semanas. Puede contratar a un Helpr para llevarlos a donar o a la basura desde la pestaña Vendiendo.'],
  ['Your haul-away job was cancelled and nothing was charged, so "{q}" is back on sale. If it is gone, take it down in the Selling tab.', 'Su trabajo de retiro se canceló y no se cobró nada, así que "{q}" vuelve a estar a la venta. Si ya no lo tiene, retírelo en la pestaña Vendiendo.'],
  ['Your haul-away job was cancelled, so "{q}" is back on sale. If it is gone, take it down in the Selling tab.', 'Su trabajo de retiro se canceló, así que "{q}" vuelve a estar a la venta. Si ya no lo tiene, retírelo en la pestaña Vendiendo.'],
  ['Your haul-away job was refunded in full, so "{q}" is back on sale. If it is gone, take it down in the Selling tab.', 'Su trabajo de retiro se reembolsó por completo, así que "{q}" vuelve a estar a la venta. Si ya no lo tiene, retírelo en la pestaña Vendiendo.'],
  ['Your haul-away for "{q}" didn\'t go ahead, so it is back on sale. If it is gone, take it down in the Selling tab.', 'Su retiro de "{q}" no se hizo, así que vuelve a estar a la venta. Si ya no lo tiene, retírelo en la pestaña Vendiendo.'],
  ['Your Helpr took "{q}" to {place}. Your donation receipt is in the Selling tab.', 'Su Helpr llevó "{q}" a {place}. Su recibo de donación está en la pestaña Vendiendo.'],
  ['Your Helpr took {n} items to {place}. Your donation receipts are in the Selling tab.', 'Su Helpr llevó {n} artículos a {place}. Sus recibos de donación están en la pestaña Vendiendo.'],
  ['{name} tipped you for a completed job. Thanks for the great work!', '{name} le dio una propina por un trabajo terminado. ¡Gracias por el buen trabajo!'],
  // JOB-627 (20261217110650): the start-time notice in the card's words, with the no-show clock time.
  ['{name} hasn\'t tapped I\'m on my way for "{q}" yet. Message them from the job. If they don\'t come, you can report a no-show from {time}.', '{name} todavía no ha tocado Voy en camino para "{q}". Escríbale desde el trabajo. Si no llega, puede reportar que no llegó a partir de las {time}.'],
  ['{name} is on the way to "{q}" but hasn\'t arrived yet. Message them from the job. If they don\'t come, you can report a no-show from {time}.', '{name} va en camino a "{q}" pero todavía no ha llegado. Escríbale desde el trabajo. Si no llega, puede reportar que no llegó a partir de las {time}.'],
  ['{name} didn\'t say they were on the way for "{q}", and its day is over. Open the job to message them or report a no-show.', '{name} no avisó que iba en camino a "{q}", y el día ya terminó. Abra el trabajo para escribirle o reportar que no llegó.'],
  ['{name} hasn\'t checked in for "{q}". Open the job to message them or report a no-show.', '{name} no ha marcado su llegada a "{q}". Abra el trabajo para escribirle o reportar que no llegó.'],
  ['{name} confirmed they\'re committed to "{q}". Tap to confirm your side too.', '{name} confirmó que se compromete con "{q}". Toque para confirmar de su lado también.'],
  ['A dispute was opened on "{q}". The payment is on hold while it is reviewed — add your side so an admin hears both.', 'Se abrió una disputa sobre "{q}". El pago está retenido mientras se revisa: agregue su versión para que un administrador escuche a los dos.'],
  // JOB-477: the bank decided a card dispute for the card holder, nothing clawed back (chargeDisputeClosed.ts).
  ['The bank decided the card dispute on "{q}" for the card holder and returned the payment, so there\'s no payment left to pay you from. Message Helpr support and we\'ll go over what happens next.', 'El banco decidió la disputa de la tarjeta sobre "{q}" a favor del titular y devolvió el pago, así que ya no queda pago con qué pagarle a usted. Escriba a la ayuda de Helpr y le explicamos qué sigue.'],
  // JOB-312: a job payout reversed outside a card dispute (stripe-webhook/handlers/_payoutReversedNotice.ts).
  ['Your pay for "{q}" is on hold', 'Su pago por "{q}" está retenido'],
  ["Your pay for a job is on hold", "Su pago por un trabajo está retenido"],
  ['The {amount} payout for "{q}" was taken back, so our team is checking it. You don\'t need to do anything. We\'ll message you about it.', 'El pago de {amount} por "{q}" fue retirado, así que nuestro equipo lo está revisando. No tiene que hacer nada. Le escribiremos al respecto.'],
  ["The {amount} payout for your job was taken back, so our team is checking it. You don't need to do anything. We'll message you about it.", "El pago de {amount} por su trabajo fue retirado, así que nuestro equipo lo está revisando. No tiene que hacer nada. Le escribiremos al respecto."],
  ["Before your next job, verify your ID with Stripe. It takes about 2 minutes.", "Antes de su próximo trabajo, verifique su identidad con Stripe. Toma unos 2 minutos."],
  ['Tap "{q2}" for "{q}". If you haven\'t confirmed 2 hours before it starts, it\'s reposted to other Helprs.', 'Toque "{q2}" para "{q}". Si no confirma 2 horas antes de que empiece, se vuelve a ofrecer a otros Helprs.'],
  ['"{q}" — nobody marked this job done, so our team is reviewing it. The payment stays on hold until a person decides; nothing has been released or refunded.', '"{q}": nadie marcó este trabajo como terminado, así que nuestro equipo lo está revisando. El pago sigue retenido hasta que una persona decida; no se ha liberado ni reembolsado nada.'],
  ['"{q}" — nobody marked this job done, so our team is reviewing it. The payment stays in escrow until a person decides; nothing has been released or refunded.', '"{q}": nadie marcó este trabajo como terminado, así que nuestro equipo lo está revisando. El pago sigue retenido hasta que una persona decida; no se ha liberado ni reembolsado nada.'],
  // Old wording: kept so rows already saved with it still show in Spanish.
  ['{amount} from "{q}" is ready, but your payout account isn\'t set up yet. Add it in Profile → Payments.', '{amount} de "{q}" ya están listos, pero su cuenta de pagos todavía no está configurada. Agréguela en Perfil → Pagos.'],
  ['{amount} from "{q}" is ready, but your payout account isn\'t set up yet. Tap to add your bank so we can send it.', '{amount} de "{q}" ya están listos, pero su cuenta de pagos todavía no está configurada. Toque aquí para agregar su banco y se lo enviamos.'],
  ['Someone is checking out "{q}" for {amount}. It\'s held for them for 30 minutes. We\'ll tell you when they pay.', 'Alguien está pagando "{q}" por {amount}. Se le reserva por 30 minutos. Le avisaremos cuando pague.'],
  ['"{q}" and "{q2}" overlap on {any}. Please get one of them rescheduled: open either job and tap "{name}".', '"{q}" y "{q2}" coinciden el {any}. Cambie la fecha de uno de ellos: abra cualquiera de los dos y toque "{name}".'],
  // Builder 1's b1d (lead 11-11, HANDOFF-B1.md): the Declutter seller notices name the buyer ("Ann S. offered $40.00
  // on ...") and say "send a different price". After the literal "The buyer ..." / "Someone ..." shapes above, so those
  // stay reachable; the old "counter within 48 hours" shapes stay as fallbacks. The fallback words the server puts in
  // the {name} slot (the buyer, A buyer, Someone, A former member) are re-written by NAME_WORDS below.
  ['{name} offered {amount} on "{q}". Accept, decline or send a different price within 48 hours.', '{name} ofreció {amount} por "{q}". Acepte, rechace o envíe otro precio en menos de 48 horas.'],
  ['You got a {amount} offer on "{q}". Accept, decline or send a different price within 48 hours.', 'Recibió una oferta de {amount} por "{q}". Acepte, rechace o envíe otro precio en menos de 48 horas.'],
  ['{name} sent a {amount} counteroffer on "{q}". Accept, decline or send a different price within 48 hours.', '{name} envió una contraoferta de {amount} por "{q}". Acepte, rechace o envíe otro precio en menos de 48 horas.'],
  ['You got a {amount} counteroffer on "{q}". Accept, decline or send a different price within 48 hours.', 'Recibió una contraoferta de {amount} por "{q}". Acepte, rechace o envíe otro precio en menos de 48 horas.'],
  // FTU-0875 (20261212190000): the same notices in the offer card's button words (Accept / Say no / Answer with a price).
  ['{name} offered {amount} on "{q}". Accept, say no or answer with a price within 48 hours.', '{name} ofreció {amount} por "{q}". Acepte, diga que no o responda con un precio en menos de 48 horas.'],
  ['You got a {amount} offer on "{q}". Accept, say no or answer with a price within 48 hours.', 'Recibió una oferta de {amount} por "{q}". Acepte, diga que no o responda con un precio en menos de 48 horas.'],
  ['{name} sent a {amount} counteroffer on "{q}". Accept, say no or answer with a price within 48 hours.', '{name} envió una contraoferta de {amount} por "{q}". Acepte, diga que no o responda con un precio en menos de 48 horas.'],
  ['You got a {amount} counteroffer on "{q}". Accept, say no or answer with a price within 48 hours.', 'Recibió una contraoferta de {amount} por "{q}". Acepte, diga que no o responda con un precio en menos de 48 horas.'],
  // FTU-1310 (fix queue Q3-37): a seller's answer to a Wanted post is an offer with a 48-hour answer (20261209120008).
  ["Offer on your Wanted post", "Oferta para su Se busca"],
  // DEC-440 (20261213071330): a quick-listed answer held while the listing was in review, sent or not once it is live.
  ["Your Wanted answer was sent", "Se envió su respuesta al Se busca"],
  ["Your Wanted answer was not sent", "No se envió su respuesta al Se busca"],
  ['Your listing "{q}" is live, so we sent your offer of {amount} to the Wanted post. They have 48 hours to accept.', 'Su anuncio "{q}" está publicado, así que enviamos su oferta de {amount} a la publicación de Se busca. Tienen 48 horas para aceptar.'],
  ['We did not send your offer on "{q}" because the Wanted post is closed now. You can answer other posts from Wanted near you.', 'No enviamos su oferta por "{q}" porque la publicación de Se busca ya está cerrada. Puede responder a otras publicaciones desde Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because the post already has enough answers today. You can answer other posts from Wanted near you.', 'No enviamos su oferta por "{q}" porque la publicación ya tiene suficientes respuestas hoy. Puede responder a otras publicaciones desde Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because you already answered that post. You can answer other posts from Wanted near you.', 'No enviamos su oferta por "{q}" porque usted ya respondió a esa publicación. Puede responder a otras publicaciones desde Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because you have answered 10 Wanted posts today. You can answer other posts from Wanted near you.', 'No enviamos su oferta por "{q}" porque usted ya respondió a 10 publicaciones de Se busca hoy. Puede responder a otras publicaciones desde Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because your listing is farther away than the buyer will travel. You can answer other posts from Wanted near you.', 'No enviamos su oferta por "{q}" porque su anuncio está más lejos de lo que el comprador viajará. Puede responder a otras publicaciones desde Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because your listing has an open offer. You can answer other posts from Wanted near you.', 'No enviamos su oferta por "{q}" porque su anuncio tiene una oferta abierta. Puede responder a otras publicaciones desde Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because the offer is now over your listing\'s price or their Wanted price. You can answer other posts from Wanted near you.', 'No enviamos su oferta por "{q}" porque la oferta ahora es mayor que el precio de su anuncio o su precio de Se busca. Puede responder a otras publicaciones desde Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because your account can\'t send offers right now. You can answer other posts from Wanted near you.', 'No enviamos su oferta por "{q}" porque su cuenta no puede enviar ofertas ahora. Puede responder a otras publicaciones desde Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because your listing is still being checked. You can answer other posts from Wanted near you.', 'No enviamos su oferta por "{q}" porque su anuncio todavía se está revisando. Puede responder a otras publicaciones desde Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because your listing is not for sale now. You can answer other posts from Wanted near you.', 'No enviamos su oferta por "{q}" porque su anuncio no está a la venta ahora. Puede responder a otras publicaciones desde Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because something went wrong on our side. You can answer other posts from Wanted near you.', 'No enviamos su oferta por "{q}" porque algo salió mal de nuestro lado. Puede responder a otras publicaciones desde Se busca cerca de usted.'],
  // FTU-1309 (20261221204004): the same notices, saying offer. The older lines stay for notices already sent.
  ["Your Wanted offer was sent", "Se envió su oferta al Se busca"],
  ["Your Wanted offer was not sent", "No se envió su oferta al Se busca"],
  ['We did not send your offer on "{q}" because the Wanted post is closed now. You can send offers on other posts in Wanted near you.', 'No enviamos su oferta por "{q}" porque la publicación de Se busca ya está cerrada. Puede enviar ofertas a otras publicaciones en Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because the post already has enough offers today. You can send offers on other posts in Wanted near you.', 'No enviamos su oferta por "{q}" porque la publicación ya tiene suficientes ofertas hoy. Puede enviar ofertas a otras publicaciones en Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because you already sent an offer on that post. You can send offers on other posts in Wanted near you.', 'No enviamos su oferta por "{q}" porque usted ya envió una oferta a esa publicación. Puede enviar ofertas a otras publicaciones en Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because you have sent offers on 10 Wanted posts today. You can send offers on other posts in Wanted near you.', 'No enviamos su oferta por "{q}" porque usted ya envió ofertas a 10 publicaciones de Se busca hoy. Puede enviar ofertas a otras publicaciones en Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because your listing is farther away than the buyer will travel. You can send offers on other posts in Wanted near you.', 'No enviamos su oferta por "{q}" porque su anuncio está más lejos de lo que el comprador viajará. Puede enviar ofertas a otras publicaciones en Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because your listing has an open offer. You can send offers on other posts in Wanted near you.', 'No enviamos su oferta por "{q}" porque su anuncio tiene una oferta abierta. Puede enviar ofertas a otras publicaciones en Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because the offer is now over your listing\'s price or their Wanted price. You can send offers on other posts in Wanted near you.', 'No enviamos su oferta por "{q}" porque la oferta ahora es mayor que el precio de su anuncio o su precio de Se busca. Puede enviar ofertas a otras publicaciones en Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because your account can\'t send offers right now. You can send offers on other posts in Wanted near you.', 'No enviamos su oferta por "{q}" porque su cuenta no puede enviar ofertas ahora. Puede enviar ofertas a otras publicaciones en Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because your listing is still being checked. You can send offers on other posts in Wanted near you.', 'No enviamos su oferta por "{q}" porque su anuncio todavía se está revisando. Puede enviar ofertas a otras publicaciones en Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because your listing is not for sale now. You can send offers on other posts in Wanted near you.', 'No enviamos su oferta por "{q}" porque su anuncio no está a la venta ahora. Puede enviar ofertas a otras publicaciones en Se busca cerca de usted.'],
  ['We did not send your offer on "{q}" because something went wrong on our side. You can send offers on other posts in Wanted near you.', 'No enviamos su oferta por "{q}" porque algo salió mal de nuestro lado. Puede enviar ofertas a otras publicaciones en Se busca cerca de usted.'],
  ['{name} offers "{q}" for {amount} with the fee. Open Buying to accept, decline or send a different price within 48 hours.', '{name} ofrece "{q}" por {amount} con la tarifa. Abra Comprando para aceptar, rechazar o enviar otro precio en menos de 48 horas.'],
  ['{name} offered {amount} on "{q}". You answered automatically with your lowest price, {amount2}.', '{name} ofreció {amount} por "{q}". Usted respondió automáticamente con su precio más bajo, {amount2}.'],
  ["{name}'s {amount} offer on \"{q}\" was accepted automatically (at or above your lowest price).", 'La oferta de {amount} de {name} por "{q}" se aceptó automáticamente (igual o mayor que su precio más bajo).'],
  ['{name} took back their offer on "{q}".', '{name} retiró su oferta por "{q}".'],
  ['The seller took back their {amount} price on "{q}". Nothing was charged.', 'El vendedor retiró su precio de {amount} por "{q}". No se cobró nada.'],
  ['{name} said no to your {amount} price on "{q}". Your listing is still up.', '{name} rechazó su precio de {amount} por "{q}". Su anuncio sigue publicado.'],
  ['{name} said no to your {amount} price on "{q}".', '{name} rechazó su precio de {amount} por "{q}".'],
  ['{name} wants {n} of your items ({amount} in all). Accept all or pick some within 48 hours.', '{name} quiere {n} de sus artículos ({amount} en total). Acepte todos o elija algunos en menos de 48 horas.'],
  ['{name} did not answer your counteroffer on "{q}" within 48 hours, so it closed.', '{name} no respondió a su contraoferta por "{q}" en 48 horas, así que se cerró.'],
  ["You did not answer {name}'s offer on \"{q}\" within 48 hours, so it closed.", 'Usted no respondió a la oferta de {name} por "{q}" en 48 horas, así que se cerró.'],
  ['{name} claimed "{q}". They have 48 hours to choose a pickup.', '{name} pidió "{q}". Tiene 48 horas para elegir cómo recogerlo.'],
  ['{name} is checking out "{q}" for {amount}. It\'s held for them for 30 minutes. We\'ll tell you when they pay.', '{name} está pagando "{q}" por {amount}. Se le reserva por 30 minutos. Le avisaremos cuando pague.'],
  ['"{q}" is held for {name} at {amount}. They have 24 hours to check out and pay. We\'ll tell you when they pay.', '"{q}" está reservado para {name} por {amount}. Tiene 24 horas para pagar. Le avisaremos cuando pague.'],
  // Builder 1's 2de8d159fe (HANDOFF-B1.md): declutter_take_item says WHO accepted. A seller's accept keeps "{name}
  // accepted your offer"; a buyer's accept (a seller's counter, any Wanted reply) reads "You accepted {name}'s price".
  // The fallbacks The seller / the seller's / The buyer are re-written by NAME_WORDS.
  ['{name} accepted your {amount} offer for "{q}". Check out by {date} at {time} to keep it: choose pickup or delivery, pick a day and time, and pay. Your card is not charged until you check out. If you miss it, the item goes back up for sale and that counts as a strike.', '{name} aceptó su oferta de {amount} por "{q}". Pague antes del {date} a las {time} para quedárselo: elija recogida o entrega, escoja un día y una hora, y pague. No se le cobra a su tarjeta hasta que pague. Si no lo hace, el artículo vuelve a estar a la venta y eso cuenta como una falta.'],
  ['You accepted {name}\'s {amount} price for "{q}". Check out by {date} at {time} to keep it: choose pickup or delivery, pick a day and time, and pay. Your card is not charged until you check out. If you miss it, the item goes back up for sale and that counts as a strike.', 'Usted aceptó el precio de {amount} de {name} por "{q}". Pague antes del {date} a las {time} para quedárselo: elija recogida o entrega, escoja un día y una hora, y pague. No se le cobra a su tarjeta hasta que pague. Si no lo hace, el artículo vuelve a estar a la venta y eso cuenta como una falta.'],
  ['{name} accepted your {amount} price for "{q}". They have 24 hours to check out and pay. We\'ll tell you when they pay.', '{name} aceptó su precio de {amount} por "{q}". Tiene 24 horas para pagar. Le avisaremos cuando pague.'],
  // The manager's share and the seller's handover notices (20261109224952). The departed-member scrub (Builder 1,
  // 4c82c8a040) writes "a former member" into the {name} slot mid-message: NAME_WORDS re-writes it.
  ['You earned {amount} from {name}\'s sale of "{q}". We send it once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.', 'Ganó {amount} de la venta de "{q}" de {name}. Se lo enviamos cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso.'],
  ['You earned {amount} from {name}\'s sale of "{q}". Next: add your bank in Settings to get it. We send it as soon as you do and the sale is final.', 'Ganó {amount} de la venta de "{q}" de {name}. Siguiente: agregue su banco en Ajustes para recibirlo. Se lo enviamos en cuanto lo haga y la venta sea definitiva.'],
  ['You earned {amount} from {name}\'s sale of "{q}". Next: set up payouts in Settings to get it. We send it as soon as you do and the sale is final.', 'Ganó {amount} de la venta de "{q}" de {name}. Siguiente: configure sus pagos en Ajustes para recibirlo. Se lo enviamos en cuanto lo haga y la venta sea definitiva.'],
  ['You earned {amount} from {name}\'s sale of "{q}". It is on its way to your payout account.', 'Ganó {amount} de la venta de "{q}" de {name}. Va en camino a su cuenta de pagos.'],
  ['The handover of "{q}" is done. We send your {amount} once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.', 'La entrega de "{q}" está hecha. Le enviamos sus {amount} cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso.'],
  ['The handover of "{q}" is done. Add your bank in Settings to get your {amount}. We send it once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.', 'La entrega de "{q}" está hecha. Agregue su banco en Ajustes para recibir sus {amount}. Se los enviamos cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso.'],
  ['The handover of "{q}" is done. Set up payouts in Settings to get your {amount}. We send it once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.', 'La entrega de "{q}" está hecha. Configure sus pagos en Ajustes para recibir sus {amount}. Se los enviamos cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso.'],
  ['The handover of "{q}" is done. {amount} is on its way to your payout account.', 'La entrega de "{q}" está hecha. {amount} va en camino a su cuenta de pagos.'],
  ['The handover of "{q}" is done. {amount} sale · {amount2} to {name} ({n}%) · {amount3} to you. We send your {amount4} once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.', 'La entrega de "{q}" está hecha. Venta de {amount} · {amount2} para {name} ({n} %) · {amount3} para usted. Le enviamos sus {amount4} cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso.'],
  ['The handover of "{q}" is done. {amount} sale · {amount2} to {name} · {amount3} to you. We send your {amount4} once the sale is final, 24 hours after the handover, unless the buyer asks for a refund.', 'La entrega de "{q}" está hecha. Venta de {amount} · {amount2} para {name} · {amount3} para usted. Le enviamos sus {amount4} cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso.'],
  // DEC-496 part 2 (fix queue 12-03, Q4-34): the seller's Handover done asks for a review (20261209150000).
  ['The handover of "{q}" is done. We send your {amount} once the sale is final, 24 hours after the handover, unless the buyer asks for a refund. Leave the buyer a review.', 'La entrega de "{q}" está hecha. Le enviamos sus {amount} cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso. Déjele una reseña al comprador.'],
  ['The handover of "{q}" is done. Add your bank in Settings to get your {amount}. We send it once the sale is final, 24 hours after the handover, unless the buyer asks for a refund. Leave the buyer a review.', 'La entrega de "{q}" está hecha. Agregue su banco en Ajustes para recibir sus {amount}. Se los enviamos cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso. Déjele una reseña al comprador.'],
  ['The handover of "{q}" is done. Set up payouts in Settings to get your {amount}. We send it once the sale is final, 24 hours after the handover, unless the buyer asks for a refund. Leave the buyer a review.', 'La entrega de "{q}" está hecha. Configure sus pagos en Ajustes para recibir sus {amount}. Se los enviamos cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso. Déjele una reseña al comprador.'],
  ['The handover of "{q}" is done. {amount} is on its way to your payout account. Leave the buyer a review.', 'La entrega de "{q}" está hecha. {amount} va en camino a su cuenta de pagos. Déjele una reseña al comprador.'],
  ['The handover of "{q}" is done. {amount} sale · {amount2} to {name} ({n}%) · {amount3} to you. We send your {amount4} once the sale is final, 24 hours after the handover, unless the buyer asks for a refund. Leave the buyer a review.', 'La entrega de "{q}" está hecha. Venta de {amount} · {amount2} para {name} ({n} %) · {amount3} para usted. Le enviamos sus {amount4} cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso. Déjele una reseña al comprador.'],
  ['The handover of "{q}" is done. {amount} sale · {amount2} to {name} · {amount3} to you. We send your {amount4} once the sale is final, 24 hours after the handover, unless the buyer asks for a refund. Leave the buyer a review.', 'La entrega de "{q}" está hecha. Venta de {amount} · {amount2} para {name} · {amount3} para usted. Le enviamos sus {amount4} cuando la venta sea definitiva, 24 horas después de la entrega, a menos que el comprador pida un reembolso. Déjele una reseña al comprador.'],
  ['Thank you for giving away "{q}". It has a new home. Leave them a review.', 'Gracias por regalar "{q}". Ya tiene un nuevo hogar. Déjele una reseña.'],
  // DEC-496 part 2: the day-7 review ask (declutter_review_reminders).
  ["How did the handover go?", "¿Cómo le fue con la entrega?"],
  // DEC-496 review: with no name on file the {name} slot holds "the seller" / "the buyer"; NAME_WORDS and the "a el" -> "al"
  // rule read it as "Déjele una reseña al vendedor/comprador por ..." (no literal twin needed).
  ['Leave {name} a review for "{q}". Reviews close 14 days after the handover.', 'Déjele una reseña a {name} por "{q}". Las reseñas se cierran 14 días después de la entrega.'],
  // ── Shops orders (SHO-191, 12-03 review; 20261203155133 shop_mark_order_held + shop_order_sweep). {day} is
  // to_char(ready_date, 'FMMonth FMDD'), "December 10". The literal "The shop" shapes come before their {name} twin. ──
  ["Order could not go through", "El pedido no se pudo hacer"],
  // SHO-356 (20261206212945) and SHO-323 (20261206213618).
  ["Preorder ended", "La preventa terminó"],
  ['Your preorder for "{q}" ended. It\'s a normal item again. Start a new preorder any time.', 'Su preventa de "{q}" terminó. Vuelve a ser un artículo normal. Puede empezar otra preventa cuando quiera.'],
  ["Your custom order has a price", "Su pedido personalizado ya tiene precio"],
  ["{name} sent a price of {amount} for your custom order, ready from {day}. It stands for 7 days.", "{name} le mandó un precio de {amount} por su pedido personalizado, listo desde el {day}. Vale por 7 días."],
  ["{name} sent a price of {amount} for your custom order. It stands for 7 days.", "{name} le mandó un precio de {amount} por su pedido personalizado. Vale por 7 días."],
  // SHO-348 (20261217021244): the price's last day, not "stands for 7 days". {day2} at {time} is when it ends.
  ["{name} sent a price of {amount} for your custom order, ready from {day}. Order it by {day2} at {time} in Shops > Orders.", "{name} le mandó un precio de {amount} por su pedido personalizado, listo desde el {day}. Pídalo antes del {day2} a las {time} en Tiendas > Pedidos."],
  ["{name} sent a price of {amount} for your custom order. Order it by {day2} at {time} in Shops > Orders.", "{name} le mandó un precio de {amount} por su pedido personalizado. Pídalo antes del {day2} a las {time} en Tiendas > Pedidos."],
  // (train) SHO-330's changed price (20261217023142) with SHO-348's order-by words.
  ["{name} changed the price to {amount} for your custom order, ready from {day}. Order it by {day2} at {time} in Shops > Orders.", "{name} cambió el precio a {amount} por su pedido personalizado, listo desde el {day}. Pídalo antes del {day2} a las {time} en Tiendas > Pedidos."],
  ["{name} changed the price to {amount} for your custom order. Order it by {day2} at {time} in Shops > Orders.", "{name} cambió el precio a {amount} por su pedido personalizado. Pídalo antes del {day2} a las {time} en Tiendas > Pedidos."],
  ["Your custom order price is still open", "El precio de su pedido personalizado sigue vigente"],
  ["{name}'s price is still open. Pick another day in Shops > Orders.", "El precio de {name} sigue vigente. Elija otro día en Tiendas > Pedidos."],
  ["Order not answered", "Pedido sin respuesta"],
  ["Order dropped", "El pedido venció"],
  ["Your ready date passed before the shop could answer, so nothing was charged and the hold on your card is released.", "Su fecha de entrega pasó antes de que la tienda pudiera responder, así que no se le cobró nada y se liberó la retención de su tarjeta."],
  // SHO-489 (20261221210904): these name the shop or the buyer and quote the item, {what} = '"Pralines"' or
  // '"Pralines" and 2 more'. {fee} is the optional setup-fee words and {next} the closing what-to-do-now sentence.
  ["{name} ordered {what} for {date} ({amount} for you). Accept or decline by {wd} {time}, or it's cancelled and the buyer isn't charged.", "{name} pidió {what} para el {date} ({amount} para usted). Acéptelo o rechácelo antes del {wd} a las {time}, o se cancela y no se le cobra al comprador."],
  // SHO-301 (20261222200304): part of a shop order given back, and a hand refund after the shop was paid.
  ["Confirm your home-kitchen sales", "Confirme sus ventas de cocina casera"],
  ["It's a new year, so new home-kitchen orders are paused. Open Shop settings and confirm your {n} sales are under the Louisiana limit to take orders again.", "Es un año nuevo, así que los pedidos nuevos de cocina casera están en pausa. Abra los ajustes de su tienda y confirme que sus ventas de {n} están bajo el límite de Luisiana para volver a recibir pedidos."],
  ["Part of your order refunded", "Parte de su pedido reembolsada"],
  ["Part of an order refunded", "Parte de un pedido reembolsada"],
  ["An order was refunded", "Se reembolsó un pedido"],
  ["{name}: you get {amount} back for part of your order of {what}. Card refunds usually show up in 5 to 10 business days.", "{name}: recibe {amount} de vuelta por parte de su pedido de {what}. Los reembolsos a la tarjeta suelen verse en 5 a 10 días hábiles."],
  ["Louisiana Helpr gave the buyer part of the price back for {what}. Your pay for this order is {amount} less.", "Louisiana Helpr le devolvió al comprador parte del precio de {what}. Su pago por este pedido es {amount} menos."],
  ["Louisiana Helpr gave the buyer part of the price back for {what}. {amount} comes out of your next pay.", "Louisiana Helpr le devolvió al comprador parte del precio de {what}. {amount} se descuentan de su próximo pago."],
  ["Louisiana Helpr refunded the buyer for {what} after you were paid. {amount} comes out of your next pay.", "Louisiana Helpr le reembolsó al comprador {what} después de que a usted le pagaron. {amount} se descuentan de su próximo pago."],
  ["{name} accepted your order of {what} for {day}. Your card was charged {amount}{fee}. {next}", "{name} aceptó su pedido de {what} para el {day}. Se cobró {amount} a su tarjeta{fee}. {next}"],
  ["{name} accepted your order of {what} for {day}. Your gift balance paid all {amount}. {next}", "{name} aceptó su pedido de {what} para el {day}. Su saldo de regalo pagó el total de {amount}. {next}"],
  ["{name} accepted your order of {what} for {day}. {amount} came from your gift balance and {amount2} was charged to your card{fee}. {next}", "{name} aceptó su pedido de {what} para el {day}. {amount} salieron de su saldo de regalo y se cobró {amount2} a su tarjeta{fee}. {next}"],
  ['{name}: Your order of {what} for {day} is left out for you. Tap "I got it" when you have it. If it isn\'t there, tap "I didn\'t get it" by {fulltime}; after that the shop is paid.', '{name}: su pedido de {what} para el {day} ya está afuera, listo para usted. Toque "Lo recibí" cuando lo tenga. Si no está ahí, toque "No lo recibí" antes del {fulltime}; después se le paga a la tienda.'],
  ['{name}: Your order of {what} for {day} is left out for you. Tap "I got it" when you have it. If it isn\'t there, tap "I didn\'t get it" by {fulltime}; after that the shop is paid. You can no longer cancel for free.', '{name}: su pedido de {what} para el {day} ya está afuera, listo para usted. Toque "Lo recibí" cuando lo tenga. Si no está ahí, toque "No lo recibí" antes del {fulltime}; después se le paga a la tienda. Ya no puede cancelar gratis.'],
  ['{name}: Your order of {what} for {day} is left out for you. Tap "I got it" when you have it. If it isn\'t there, tap "I didn\'t get it" by {fulltime}; after that the shop is paid. You can still cancel for free until {fulltime2}.', '{name}: su pedido de {what} para el {day} ya está afuera, listo para usted. Toque "Lo recibí" cuando lo tenga. Si no está ahí, toque "No lo recibí" antes del {fulltime}; después se le paga a la tienda. Todavía puede cancelar gratis hasta el {fulltime2}.'],
  ['{name}: The shop is ready for your order of {what} for {day}. Once the work is done, tap "It\'s done". Once the shop marks it done, you have 48 hours to tap "Something\'s wrong" if it isn\'t; after that the shop is paid.', '{name}: la tienda está lista para su pedido de {what} para el {day}. Cuando el trabajo esté hecho, toque "Ya está hecho". Desde que la tienda lo marque como hecho, tiene 48 horas para tocar "Algo está mal" si no lo está; después se le paga a la tienda.'],
  ['{name}: The shop is ready for your order of {what} for {day}. Once the work is done, tap "It\'s done". Once the shop marks it done, you have 48 hours to tap "Something\'s wrong" if it isn\'t; after that the shop is paid. You can no longer cancel for free.', '{name}: la tienda está lista para su pedido de {what} para el {day}. Cuando el trabajo esté hecho, toque "Ya está hecho". Desde que la tienda lo marque como hecho, tiene 48 horas para tocar "Algo está mal" si no lo está; después se le paga a la tienda. Ya no puede cancelar gratis.'],
  ['{name}: The shop is ready for your order of {what} for {day}. Once the work is done, tap "It\'s done". Once the shop marks it done, you have 48 hours to tap "Something\'s wrong" if it isn\'t; after that the shop is paid. You can still cancel for free until {fulltime2}.', '{name}: la tienda está lista para su pedido de {what} para el {day}. Cuando el trabajo esté hecho, toque "Ya está hecho". Desde que la tienda lo marque como hecho, tiene 48 horas para tocar "Algo está mal" si no lo está; después se le paga a la tienda. Todavía puede cancelar gratis hasta el {fulltime2}.'],
  ['{name}: Your order of {what} for {day} is ready, and the shop will deliver it. Tap "I got it" when you have it. Once the shop marks it delivered, you have 48 hours to tap "I didn\'t get it" if you don\'t have it; after that the shop is paid.', '{name}: su pedido de {what} para el {day} está listo y la tienda se lo lleva. Toque "Lo recibí" cuando lo tenga. Desde que la tienda lo marque como entregado, tiene 48 horas para tocar "No lo recibí" si no lo tiene; después se le paga a la tienda.'],
  ['{name}: Your order of {what} for {day} is ready, and the shop will deliver it. Tap "I got it" when you have it. Once the shop marks it delivered, you have 48 hours to tap "I didn\'t get it" if you don\'t have it; after that the shop is paid. You can no longer cancel for free.', '{name}: su pedido de {what} para el {day} está listo y la tienda se lo lleva. Toque "Lo recibí" cuando lo tenga. Desde que la tienda lo marque como entregado, tiene 48 horas para tocar "No lo recibí" si no lo tiene; después se le paga a la tienda. Ya no puede cancelar gratis.'],
  ['{name}: Your order of {what} for {day} is ready, and the shop will deliver it. Tap "I got it" when you have it. Once the shop marks it delivered, you have 48 hours to tap "I didn\'t get it" if you don\'t have it; after that the shop is paid. You can still cancel for free until {fulltime2}.', '{name}: su pedido de {what} para el {day} está listo y la tienda se lo lleva. Toque "Lo recibí" cuando lo tenga. Desde que la tienda lo marque como entregado, tiene 48 horas para tocar "No lo recibí" si no lo tiene; después se le paga a la tienda. Todavía puede cancelar gratis hasta el {fulltime2}.'],
  ["{name}: Your order of {what} for {day} is ready, and a Helpr will deliver it.", "{name}: su pedido de {what} para el {day} está listo y un Helpr se lo lleva."],
  ["{name}: Your order of {what} for {day} is ready, and a Helpr will deliver it. You can no longer cancel for free.", "{name}: su pedido de {what} para el {day} está listo y un Helpr se lo lleva. Ya no puede cancelar gratis."],
  ["{name}: Your order of {what} for {day} is ready, and a Helpr will deliver it. You can still cancel for free until {fulltime2}.", "{name}: su pedido de {what} para el {day} está listo y un Helpr se lo lleva. Todavía puede cancelar gratis hasta el {fulltime2}."],
  ['{name}: Your order of {what} for {day} is ready to pick up at the shop. Tap "I got it" when you have it. Once the shop marks it handed over, you have 48 hours to tap "I didn\'t get it" if you don\'t have it; after that the shop is paid.', '{name}: su pedido de {what} para el {day} está listo para recogerlo en la tienda. Toque "Lo recibí" cuando lo tenga. Desde que la tienda lo marque como entregado, tiene 48 horas para tocar "No lo recibí" si no lo tiene; después se le paga a la tienda.'],
  ['{name}: Your order of {what} for {day} is ready to pick up at the shop. Tap "I got it" when you have it. Once the shop marks it handed over, you have 48 hours to tap "I didn\'t get it" if you don\'t have it; after that the shop is paid. You can no longer cancel for free.', '{name}: su pedido de {what} para el {day} está listo para recogerlo en la tienda. Toque "Lo recibí" cuando lo tenga. Desde que la tienda lo marque como entregado, tiene 48 horas para tocar "No lo recibí" si no lo tiene; después se le paga a la tienda. Ya no puede cancelar gratis.'],
  ['{name}: Your order of {what} for {day} is ready to pick up at the shop. Tap "I got it" when you have it. Once the shop marks it handed over, you have 48 hours to tap "I didn\'t get it" if you don\'t have it; after that the shop is paid. You can still cancel for free until {fulltime2}.', '{name}: su pedido de {what} para el {day} está listo para recogerlo en la tienda. Toque "Lo recibí" cuando lo tenga. Desde que la tienda lo marque como entregado, tiene 48 horas para tocar "No lo recibí" si no lo tiene; después se le paga a la tienda. Todavía puede cancelar gratis hasta el {fulltime2}.'],
  ["{name}: your order of {what} for {day} was never marked ready, so all {amount} is on its way back to your card.", "{name}: su pedido de {what} para el {day} nunca se marcó como listo, así que los {amount} completos van de regreso a su tarjeta."],
  ["{name}: your order of {what} for {day} was cancelled by the shop. All {amount} is on its way back to your card; card refunds usually show up in 5 to 10 business days. Their note: {any}", "{name}: la tienda canceló su pedido de {what} para el {day}. Los {amount} completos van de regreso a su tarjeta; los reembolsos a la tarjeta suelen verse en 5 a 10 días hábiles. Su nota: {any}"],
  ["{name}: your order of {what} for {day} was cancelled by the shop. All {amount} is on its way back to your card; card refunds usually show up in 5 to 10 business days.", "{name}: la tienda canceló su pedido de {what} para el {day}. Los {amount} completos van de regreso a su tarjeta; los reembolsos a la tarjeta suelen verse en 5 a 10 días hábiles."],
  ["{name}: Louisiana Helpr refunded your order of {what} for {day}. {amount} is on its way back to your card. Card refunds usually show up in 5 to 10 business days.", "{name}: Louisiana Helpr reembolsó su pedido de {what} para el {day}. {amount} van de regreso a su tarjeta. Los reembolsos a la tarjeta suelen verse en 5 a 10 días hábiles."],
  ["{name}: Louisiana Helpr refunded your order of {what} for {day}. {amount} is on its way back to your card, less the card cost. Card refunds usually show up in 5 to 10 business days.", "{name}: Louisiana Helpr reembolsó su pedido de {what} para el {day}. {amount} van de regreso a su tarjeta, menos el costo de la tarjeta. Los reembolsos a la tarjeta suelen verse en 5 a 10 días hábiles."],
  ["{name}: Louisiana Helpr refunded your order of {what} for {day}. {amount} is on its way back to your card, less the card cost and the sales tax on it. Card refunds usually show up in 5 to 10 business days.", "{name}: Louisiana Helpr reembolsó su pedido de {what} para el {day}. {amount} van de regreso a su tarjeta, menos el costo de la tarjeta y el impuesto sobre las ventas de ese costo. Los reembolsos a la tarjeta suelen verse en 5 a 10 días hábiles."],
  ["{name}: Louisiana Helpr refunded {amount} of your order of {what}. Card refunds usually show up in 5 to 10 business days.", "{name}: Louisiana Helpr reembolsó {amount} de su pedido de {what}. Los reembolsos a la tarjeta suelen verse en 5 a 10 días hábiles."],
  ["{name}: the preorder of {what} did not reach its goal, so all {amount} is on its way back to your card. Card refunds usually show up in 5 to 10 business days.", "{name}: la preventa de {what} no llegó a su meta, así que los {amount} completos van de regreso a su tarjeta. Los reembolsos a la tarjeta suelen verse en 5 a 10 días hábiles."],
  ["{name}: your preorder of {what} was not ready within 7 days of {day}, so all {amount} is on its way back to your card.", "{name}: su preventa de {what} no estuvo lista en los 7 días después del {day}, así que los {amount} completos van de regreso a su tarjeta."],
  ["{amount} for your order of {what} ({day}) is on its way to your bank. Most banks show it in 2 to 5 business days.", "Los {amount} de su pedido de {what} ({day}) van en camino a su banco. La mayoría de los bancos los muestran en 2 a 5 días hábiles."],
  // SHO-244 (20261216120200): the shop's New order names the item, the shop's amount and the answer-by time; the buyer's
  // Order accepted says where to look next. "and more" first, so the one-line shape's {q} never swallows it.
  ['New order: {n} × "{q}" and more for {day}, {amount} for you. Accept or decline by {wd} {time}, or it\'s cancelled and the buyer isn\'t charged.', 'Pedido nuevo: {n} × "{q}" y más para el {day}, {amount} para usted. Acéptelo o rechácelo antes del {wd} a las {time}, o se cancela y no se le cobra al comprador.'],
  ['New order: {n} × "{q}" for {day}, {amount} for you. Accept or decline by {wd} {time}, or it\'s cancelled and the buyer isn\'t charged.', 'Pedido nuevo: {n} × "{q}" para el {day}, {amount} para usted. Acéptelo o rechácelo antes del {wd} a las {time}, o se cancela y no se le cobra al comprador.'],
  ["The shop accepted your order for {day} and your card was charged {amount}. Open Shops > Orders to see where to pick it up.", "La tienda aceptó su pedido para el {day} y se cobró {amount} a su tarjeta. Abra Tiendas > Pedidos para ver dónde recogerlo."],
  ["The shop accepted your order for {day} and your card was charged {amount}. The shop brings it to you. Open Shops > Orders for the details.", "La tienda aceptó su pedido para el {day} y se cobró {amount} a su tarjeta. La tienda se lo lleva. Abra Tiendas > Pedidos para ver los detalles."],
  ["The shop accepted your order for {day} and your card was charged {amount}. A Helpr brings it to you. Open Shops > Orders to follow it.", "La tienda aceptó su pedido para el {day} y se cobró {amount} a su tarjeta. Un Helpr se lo lleva. Abra Tiendas > Pedidos para seguirlo."],
  ["The shop accepted your order for {day} and your card was charged {amount}. Open Shops > Orders for the details.", "La tienda aceptó su pedido para el {day} y se cobró {amount} a su tarjeta. Abra Tiendas > Pedidos para ver los detalles."],
  ["A new order for {day} is waiting. Accept or decline it by the end of {day}, or it drops.", "Tiene un pedido nuevo para el {day}. Acéptelo o rechácelo antes de que termine el {day}, o vence."],
  ["A new order for {day} is waiting. Accept or decline it within 24 hours, or it drops.", "Tiene un pedido nuevo para el {day}. Acéptelo o rechácelo en menos de 24 horas, o vence."],
  ["Your card is held, not charged. The shop has until the end of {day} to accept; you are charged only if they do.", "Su tarjeta queda retenida, no cobrada. La tienda tiene hasta que termine el {day} para aceptar; solo se le cobra si acepta."],
  ["Your card is held, not charged. {name} has until the end of {day} to accept; you are charged only if they do.", "Su tarjeta queda retenida, no cobrada. {name} tiene hasta que termine el {day} para aceptar; solo se le cobra si acepta."],
  ["Your card is held, not charged. The shop has 24 hours to accept; you are charged only if they do.", "Su tarjeta queda retenida, no cobrada. La tienda tiene 24 horas para aceptar; solo se le cobra si acepta."],
  ["Your card is held, not charged. {name} has 24 hours to accept; you are charged only if they do.", "Su tarjeta queda retenida, no cobrada. {name} tiene 24 horas para aceptar; solo se le cobra si acepta."],
  ["The shop did not answer in time, so the order dropped. Nothing was charged, and the hold on your card is released.", "La tienda no respondió a tiempo, así que el pedido venció. No se le cobró nada y se liberó la retención de su tarjeta."],
  ["You did not answer the order for {day} in time, so it dropped.", "Usted no respondió a tiempo al pedido para el {day}, así que venció."],
  // ── Q5-154 (12-03, 20261203210000_q5_154_notice_wording): plain-word confirm, delivery and payout notices. ──
  ["New delivery near you", "Nueva entrega cerca de usted"],
  ['Open "{q}" and tap Confirm. If you haven\'t confirmed 2 hours before it starts, it\'s reposted to other Helprs.', 'Abra "{q}" y toque Confirmar. Si no confirma 2 horas antes de que empiece, se vuelve a ofrecer a otros Helprs.'],
  ['You didn\'t confirm "{q}" 2 hours before it started, so it was reposted to other Helprs. Don\'t go. This isn\'t a strike.', 'No confirmó "{q}" 2 horas antes de que empezara, así que se volvió a ofrecer a otros Helprs. No vaya. Esto no cuenta como una falta.'],
  ["{amount} for a {any}-mile trip · pickup in {place}", "{amount} por un viaje de {any} millas · recogida en {place}"],
  ['Your {amount} pay for "{q}" is on its way to your bank. It lands on your usual payout schedule.', 'Su pago de {amount} por "{q}" va en camino a su banco. Llega según su calendario de pagos de siempre.'],
  ['Your pay for "{q}" is on its way to your bank. It lands on your usual payout schedule.', 'Su pago por "{q}" va en camino a su banco. Llega según su calendario de pagos de siempre.'],
  // FTU-0567 (20261207154035): the hired Helpr's notice.
  ['You\'re booked for "{q}". Louisiana Helpr holds the pay safely and releases it to you after the job is done.', 'Ya tiene el trabajo "{q}". Louisiana Helpr guarda el pago de forma segura y se lo entrega cuando termine el trabajo.'],
  ['You\'re booked for "{q}". Louisiana Helpr holds the pay safely and releases it to you after the job is done. Next: confirm you\'ll be there by {date} at {time}.', 'Ya tiene el trabajo "{q}". Louisiana Helpr guarda el pago de forma segura y se lo entrega cuando termine el trabajo. Siguiente: confirme que va a ir antes del {date} a las {time}.'],
  // FTU-0502 (fix queue Q3-16): the 25 Days giveaway reminder bodies (public.giveaway_reminders, 20261122012526).
  ["🎄 25 Days of Louisiana Giveaways starts tomorrow! A new giveaway every day. Tap for details.", "🎄 ¡Los 25 Días de Sorteos de Luisiana empiezan mañana! Un sorteo nuevo cada día. Toque para ver los detalles."],
  ["It's here! Enter today's Louisiana giveaway. There's a new one every day through December 25 🎁", "¡Ya llegó! Participe en el sorteo de hoy en Luisiana. Hay uno nuevo cada día hasta el 25 de diciembre 🎁"],
  ["It's not too late! Enter today's 25 Days of Louisiana Giveaways for a chance to win.", "¡Todavía está a tiempo! Participe hoy en los 25 Días de Sorteos de Luisiana para tener la oportunidad de ganar."],
  ["Last chance! Only a few days of giveaways left 🎄", "¡Última oportunidad! Quedan solo unos días de sorteos 🎄"],
  ['The person who posted this job paid for "{q}". We hold the money safely and pay you after the job is approved.', 'La persona que publicó este trabajo pagó por "{q}". Guardamos el dinero de forma segura y le pagamos cuando se apruebe el trabajo.'],
  ['The person who posted this job paid for "{q}". We hold the money safely and pay you after the job is approved. Next: confirm you\'ll be there by {date} at {time}.', 'La persona que publicó este trabajo pagó por "{q}". Guardamos el dinero de forma segura y le pagamos cuando se apruebe el trabajo. Siguiente: confirme que va a ir antes del {date} a las {time}.'],
  // Fix queue 12-03 Q1-06 (20261203175522, 20261203175523): a missed free pickup, the door place, the quiet porch alert.
  ["You missed your free pickup", "No vino a recoger su artículo gratis"],
  // FTU-0850 (20261211171158): a pickup spot the map couldn't find, to confirm from home.
  ["Confirm your pickup spot", "Confirme su lugar de recogida"],
  ['The map couldn\'t find your house, and a buyer is coming for {any}. When you\'re home, open the sale and tap "I\'m at this address".', 'El mapa no encontró su casa y un comprador viene por {any}. Cuando esté en casa, abra la venta y toque "Estoy en esta dirección".'],
  ["The buyer brought the item back", "El comprador trajo el artículo de vuelta"],
  ['The buyer left the item at your pickup address and took a photo. Check it, then tap "I got it back" to send the refund.', 'El comprador dejó el artículo en su dirección de recogida y tomó una foto. Revíselo y luego toque "Ya lo tengo de vuelta" para enviar el reembolso.'],
  ['The buyer says they left the item at your pickup address and took a photo. We couldn\'t check the spot on the map, so look for it first. If it\'s there, tap "I got it back" to send the refund.', 'El comprador dice que dejó el artículo en su dirección de recogida y tomó una foto. No pudimos revisar el lugar en el mapa, así que búsquelo primero. Si está ahí, toque "Ya lo tengo de vuelta" para enviar el reembolso.'],
  ["Porch pickup with no photo", "Recogida en el porche sin foto"],
  // Fix queue 12-03 Q1-06 (20261203191532, DEC-158): an unbooked order whose seller had no pickup time open.
  ["No pickup time was open", "No había ninguna hora de recogida abierta"],
  ["None of the seller's pickup times were open before your pickup deadline, so the order is cancelled. You get no strike.", "Ninguna de las horas de recogida del vendedor estaba abierta antes de su fecha límite de recogida, así que el pedido se canceló. No recibe una falta."],
  ["None of your pickup times were open before the buyer's pickup deadline, so the order is cancelled. Add more pickup times in your selling settings.", "Ninguna de sus horas de recogida estaba abierta antes de la fecha límite de recogida del comprador, así que el pedido se canceló. Agregue más horas de recogida en sus ajustes de venta."],
  ['The giver says you didn\'t come for "{q}". You can pick one new time. Miss again and it goes back up, you get a strike, and you can\'t ask for free items for 30 days.', 'Quien lo regala dice que usted no vino por "{q}". Puede elegir una hora nueva. Si falta otra vez, vuelve a estar disponible, recibe una falta y no puede pedir artículos gratis por 30 días.'],
  ['"{q}": you didn\'t come at your pickup time, so it went back up for others. You can ask for free items again on {day}.', '"{q}": no vino a su hora de recogida, así que volvió a estar disponible para otros. Puede pedir artículos gratis otra vez el {day}.'],
  ["The buyer comes for {any} at {time} today, at {place}. Have it ready at the door.", "El comprador viene por {any} a las {time} hoy, a {place}. Téngalo listo en la puerta."],
  ["The buyer comes for {any} at {time} tomorrow, at {place}. Have it ready at the door.", "El comprador viene por {any} a las {time} mañana, a {place}. Téngalo listo en la puerta."],
  ['A paid porch pickup is 72 hours past its time with no porch photo and no "I got it". The money is held. Check the order.', 'Una recogida pagada en el porche lleva 72 horas pasada su hora sin foto del porche y sin "Lo recibí". El dinero sigue retenido. Revise el pedido.'],
  // Fix queue 12-03 Q1-06 review (20261203201745 DEC-160, 20261203201747 DEC-159): the staff alert names the order; a
  // door pickup's booked notice names the place.
  ['The porch pickup of {any} (order {ref}) is 72 hours past its time with no porch photo and no "I got it". The money is held. See Waiting orders in Admin, Declutter.', 'La recogida en el porche de {any} (pedido {ref}) lleva 72 horas pasada su hora sin foto del porche y sin "Lo recibí". El dinero sigue retenido. Véala en Pedidos en espera, en Admin, Declutter.'],
  ["Pickup is {date} at {time}, at {place}.", "La recogida es el {date} a las {time}, en {place}."],
  ["{any}: Pickup is {date} at {time}, at {place}.", "{any}: la recogida es el {date} a las {time}, en {place}."],
  // Fix queue 12-03 Q3-22 (20261207174354 FTU-0813): a meetup's booked notice says meeting, not pickup.
  ["Meeting booked", "Reunión agendada"],
  ["Meeting time changed", "Cambió la hora de la reunión"],
  ["The meeting is {date} at {time}.", "La reunión es el {date} a las {time}."],
  ["{any}: The meeting is {date} at {time}.", "{any}: la reunión es el {date} a las {time}."],
  // ── Shops social pages (12-03; 20261203192627 shops_admin_clear_links). {any} is the admin's reason, carried over
  // as written. Wording from the build spec's EN / ES copy. ──
  ["We took a link off your shop", "Quitamos un enlace de su tienda"],
  ["We took links off your shop", "Quitamos enlaces de su tienda"],
  ["{any} You can add a different one in Edit shop.", "{any} Puede agregar otro en Editar tienda."],
  ["{any} You can add different ones in Edit shop.", "{any} Puede agregar otros en Editar tienda."],
  // ── FTU-1649 / FTU-1668 (12-03): the one "account open again" notice (_shared/accountReopenedNotice.ts and
  // 20261204003000_account_reopened_one_notice), and the admin message title in our team's words. ──
  ["Your account is open again", "Su cuenta está abierta de nuevo"],
  ["Your final warning is over", "Su última advertencia terminó"],
  ["You went 90 days with no new strike, so your account is back in good standing. Thank you!", "Pasó 90 días sin una nueva falta, así que su cuenta está en regla otra vez. ¡Gracias!"],
  ["Your pause has ended. You can post, apply and message as usual.", "Su pausa terminó. Puede publicar, postularse y enviar mensajes como siempre."],
  ["Our team took another look and lifted the pause on your account. You can post, apply and message as usual.", "Nuestro equipo revisó su cuenta otra vez y quitó la pausa. Puede publicar, postularse y enviar mensajes como siempre."],
  ["Our team lifted the ban on your account. You can post, apply and message as usual.", "Nuestro equipo quitó la suspensión de su cuenta. Puede publicar, postularse y enviar mensajes como siempre."],
  // FTU-1648 (12-9): a lifted ban settlement review (the automatic match was wrong).
  ["Your account was linked to another account by mistake, so our team lifted the ban. You can post, apply and message as usual. Sorry for the trouble.", "Su cuenta se vinculó a otra cuenta por error, así que nuestro equipo quitó la suspensión. Puede publicar, postularse y enviar mensajes como siempre. Disculpe la molestia."],
  ["Message from our team", "Mensaje de nuestro equipo"],
  // Fix queue 12-03 Q4-35 (20261204004751 JOB-010, instant-job-match): job alerts name no price.
  ["{n} new jobs posted in the last 24 hours.", "{n} trabajos nuevos en las últimas 24 horas."],
  ["1 new job posted in the last 24 hours.", "1 trabajo nuevo en las últimas 24 horas."],
  ["{q2} in {place}. Open it to see the details and apply.", "{q2} en {place}. Ábralo para ver los detalles y postularse."],
  // Fix queue 12-03 Q4-35 review (FTU-0210, 20261204004751 notify_saved_search_match): the saved-search alert. A
  // default name ends " in Jobs" (savedSearches.ts defaultName); urgent before plain, so " · Urgent" is never kept.
  ["New job matches your saved search", "Un trabajo nuevo coincide con su búsqueda guardada"],
  ["A new job matches {any} in Jobs: {q} · Urgent", "Un trabajo nuevo coincide con {any} en Trabajos: {q} · Urgente"],
  ["A new job matches {any} in Jobs: {q}", "Un trabajo nuevo coincide con {any} en Trabajos: {q}"],
  ["A new job matches {any}: {q} · Urgent", "Un trabajo nuevo coincide con {any}: {q} · Urgente"],
  ["A new job matches {any}: {q}", "Un trabajo nuevo coincide con {any}: {q}"],
  // JOB-035 (20261222070101): the jobs held through a saved search's hour, sent as one notice.
  ["New jobs match your saved search", "Hay trabajos nuevos que coinciden con su búsqueda guardada"],
  ["New jobs match your saved searches", "Hay trabajos nuevos que coinciden con sus búsquedas guardadas"],
  ["{n} new jobs match your saved searches", "{n} trabajos nuevos coinciden con sus búsquedas guardadas"],
  ["{n} new jobs match {any} in Jobs", "{n} trabajos nuevos coinciden con {any} en Trabajos"],
  ["{n} new jobs match {any}", "{n} trabajos nuevos coinciden con {any}"],
  // Fix queue 1203 Q4-08 review (JOB-612, JOB-613, JOB-614, JOB-616, JOB-239): the confirm, repost and start
  // notices as 20261203192005 now writes them. The shapes above for their old words stay,
  // for the rows already sent. {wd} {time} is the deadline as the server writes it, to_char(.., 'FMDy FMHH12:MI AM').
  ["Job reposted", "Trabajo ofrecido de nuevo"],
  ["Time to head out", "Hora de salir"],
  ["Your Helpr didn't confirm", "Su Helpr no confirmó"],
  ['"{q}" starts {date} at {time}. Tap to confirm you\'ll be there by {wd} {time2}, or the job is reposted to other Helprs.', '"{q}" empieza el {date} a las {time}. Toque para confirmar que va a ir antes del {wd} a las {time2}, o el trabajo se vuelve a ofrecer a otros Helprs.'],
  ['"{q}" starts {date}. Tap to confirm you\'ll be there by {wd} {time}, or the job is reposted to other Helprs.', '"{q}" empieza el {date}. Toque para confirmar que va a ir antes del {wd} a las {time}, o el trabajo se vuelve a ofrecer a otros Helprs.'],
  ['"{q}" starts {date} at {time}. Tap to confirm it\'s still on so {name} knows it\'s a go.', '"{q}" empieza el {date} a las {time}. Toque para confirmar que sigue en pie y que {name} sepa que va.'],
  ['"{q}" starts {date}. Tap to confirm it\'s still on so {name} knows it\'s a go.', '"{q}" empieza el {date}. Toque para confirmar que sigue en pie y que {name} sepa que va.'],
  ['"{q}" is tomorrow (any time) and {name} hasn\'t confirmed yet. Message {name} from the job. If {name} doesn\'t confirm by {wd} {time}, we\'ll repost your job so other Helprs can apply. No need to cancel.', '"{q}" es mañana (a cualquier hora) y {name} todavía no ha confirmado. Escríbale a {name} desde el trabajo. Si {name} no confirma antes del {wd} a las {time}, volveremos a publicar su trabajo para que otros Helprs se postulen. No hace falta cancelar.'],
  ['"{q}" starts {date} at {time} and {name} hasn\'t confirmed yet. Message {name} from the job. If {name} doesn\'t confirm by {wd} {time2}, we\'ll repost your job so other Helprs can apply. No need to cancel.', '"{q}" empieza el {date} a las {time} y {name} todavía no ha confirmado. Escríbale a {name} desde el trabajo. Si {name} no confirma antes del {wd} a las {time2}, volveremos a publicar su trabajo para que otros Helprs se postulen. No hace falta cancelar.'],
  // nudge_confirm writes "They" when the sender has no name to show: these two come before the {name} ones.
  // JOB-633 (20261217110650): a series visit or a crew job is never reposted, so its nudge promises no repost.
  ['They asked you to confirm you\'ll be at "{q}". Confirm by {wd} {time}.', 'Le pidieron que confirme que va a ir a "{q}". Confirme antes del {wd} a las {time}.'],
  ['They asked you to confirm you\'ll be at "{q}". Please confirm 2 hours before the start.', 'Le pidieron que confirme que va a ir a "{q}". Confirme 2 horas antes de la hora de inicio.'],
  ['{name} asked you to confirm you\'ll be at "{q}". Confirm by {wd} {time}.', '{name} le pidió que confirme que va a ir a "{q}". Confirme antes del {wd} a las {time}.'],
  ['{name} asked you to confirm you\'ll be at "{q}". Please confirm 2 hours before the start.', '{name} le pidió que confirme que va a ir a "{q}". Confirme 2 horas antes de la hora de inicio.'],
  ['They asked you to confirm you\'ll be at "{q}". Confirm by {wd} {time}, or the job is reposted to other Helprs.', 'Le pidieron que confirme que va a ir a "{q}". Confirme antes del {wd} a las {time}, o el trabajo se vuelve a ofrecer a otros Helprs.'],
  ['They asked you to confirm "{q}" is still on. Next: tap Confirm so your Helpr knows to come.', 'Le pidieron que confirme que "{q}" sigue en pie. Siguiente: toque Confirmar para que su Helpr sepa que debe ir.'],
  ['They asked you to confirm you\'ll be at "{q}". If you don\'t confirm 2 hours before the start, it\'s reposted to other Helprs.', 'Le pidieron que confirme que va a ir a "{q}". Si no confirma 2 horas antes de la hora de inicio, se vuelve a ofrecer a otros Helprs.'],
  ['{name} asked you to confirm you\'ll be at "{q}". Confirm by {wd} {time}, or the job is reposted to other Helprs.', '{name} le pidió que confirme que va a ir a "{q}". Confirme antes del {wd} a las {time}, o el trabajo se vuelve a ofrecer a otros Helprs.'],
  ['{name} asked you to confirm "{q}" is still on. Next: tap Confirm so {name2} knows to come.', '{name} le pidió que confirme que "{q}" sigue en pie. Siguiente: toque Confirmar para que {name2} sepa que debe ir.'],
  ['{name} asked you to confirm you\'ll be at "{q}". If you don\'t confirm 2 hours before the start, it\'s reposted to other Helprs.', '{name} le pidió que confirme que va a ir a "{q}". Si no confirma 2 horas antes de la hora de inicio, se vuelve a ofrecer a otros Helprs.'],
  // 20261205180016 (Q4-08 + Q5-154 reconcile): the repost notice keeps Q5-154's "This isn't a strike.".
  ['You didn\'t confirm "{q}" by {wd} {time}, so it was reposted to other Helprs. Don\'t go. This isn\'t a strike.', 'No confirmó "{q}" antes del {wd} a las {time}, así que se volvió a ofrecer a otros Helprs. No vaya. Esto no cuenta como una falta.'],
  ['Open "{q}" and tap Confirm by {wd} {time}, or the job is reposted to other Helprs.', 'Abra "{q}" y toque Confirmar antes del {wd} a las {time}, o el trabajo se vuelve a ofrecer a otros Helprs.'],
  ['{name} didn\'t confirm "{q}", so we reposted it to other Helprs. Your payment stays held for whoever you hire next. If nobody is hired before the start, it comes back to you.', '{name} no confirmó "{q}", así que lo volvimos a ofrecer a otros Helprs. Su pago sigue retenido para la persona que contrate después. Si no contrata a nadie antes de la hora de inicio, se le devuelve.'],
  ['You have a job today at {time}: "{q}". Confirm you\'ll be there by {time2}, or the job is reposted to other Helprs.', 'Tiene un trabajo hoy a las {time}: "{q}". Confirme que va a ir antes de las {time2}, o el trabajo se vuelve a ofrecer a otros Helprs.'],
  ['"{q}" starts in about {n} minutes. Head out now and tap I\'m on my way.', '"{q}" empieza en unos {n} minutos. Salga ahora y toque Voy en camino.'],
  // DEC-285: stripe-connect's cleared-account notice (title and message).
  ["Add your bank again", "Vuelva a agregar su banco"],
  ["Set up payouts again", "Vuelva a configurar sus pagos"],
  ["Add your bank again to get paid. Your earlier payout account can no longer be used.", "Vuelva a agregar su banco para cobrar. Su cuenta de pagos anterior ya no se puede usar."],
  ["Set up payouts again to get paid. Your earlier payout account can no longer be used.", "Vuelva a configurar sus pagos para cobrar. Su cuenta de pagos anterior ya no se puede usar."],
  // DEC-279: declutter-money's notice to a manager when their share of a sale is sent (title and message).
  ["Your share was sent", "Se envió su parte"],
  ["Your {amount} share of a sale you helped with was sent to your Stripe account. It shows in Money.", "Su parte de {amount} de una venta en la que ayudó se envió a su cuenta de Stripe. Aparece en Dinero."],
  // ── Q5-144 (12-03, FTU-0557): pay-delay notice (payDelayNotice.ts), title and both reasons. ──
  ["Your pay is delayed", "Su pago se retrasó"],
  ['Your pay for "{q}" is delayed because your payout account can\'t receive money right now. Your pay is kept for you. Tap to fix your payout account.', 'Su pago por "{q}" se retrasó porque su cuenta de pagos no puede recibir dinero ahora. Le guardamos su pago. Toque aquí para arreglar su cuenta de pagos.'],
  ['Your pay for "{q}" is delayed because we couldn\'t send it. You don\'t need to do anything. We\'re trying again and will tell you when it\'s sent.', 'Su pago por "{q}" se retrasó porque no pudimos enviarlo. No tiene que hacer nada. Lo estamos intentando de nuevo y le avisamos cuando se envíe.'],
  // JOB-407 (audit 12-03): sweep_no_show_alerts now reaches hired Helprs and their posters (20261206163414).
  ["Has your Helpr arrived?", "¿Llegó su Helpr?"],
  ["Did you start this job?", "¿Empezó este trabajo?"],
  ['"{q}" was scheduled to start at {time}. If your Helpr hasn\'t arrived, message them from the job. If they don\'t come, you can report a no-show now.', '"{q}" estaba programado para empezar a las {time}. Si su Helpr no ha llegado, escríbale desde el trabajo. Si no llega, ya puede reportar que no se presentó.'],
  ['"{q}" was scheduled to start at {time}. Tap I\'ve arrived when you get there, or message the person who posted it if you\'re delayed.', '"{q}" estaba programado para empezar a las {time}. Toque Ya llegué cuando llegue, o escríbale a quien lo publicó si se va a demorar.'],
  // JOB-412: auto-expire-jobs tells each applicant an expired listing closed with nobody hired.
  ["This job closed", "Este trabajo se cerró"],
  ['"{q}" closed without anyone being hired. Nothing for you to do. Keep applying.', '"{q}" se cerró sin que contrataran a nadie. No tiene que hacer nada. Siga postulándose.'],
  // Fix queue 12-03 Q3-22 review. FTU-0469: notify_message_recipient's email for a member's message in a job thread
  // (20261207173929) names the job. FTU-0451: a job status row's bell and push title.
  ['{name} sent you a message about "{q}" on Louisiana Helpr. Open the conversation to read it and reply.', '{name} le envió un mensaje sobre "{q}" en Louisiana Helpr. Abra la conversación para leerlo y responder.'],
  ["Job update", "Novedad del trabajo"],
  // FTU-0813 (20261207174354): a porch pickup's booked notice, the seller's with the put-it-out line, each with and
  // without the item in front. {win} is declutter_pickup_when's window ("Sat 12/5, 3–5 PM"); with no window the
  // server writes the time as {date} at {time}.
  // DBU-15: a problem on a free item or a trade: no money changed hands, so none is held.
  ["The buyer reported a problem with \"{q}\" and \"{q2}\". Add your side, with photos, from your order so we can read both. We usually decide within 2 days.", "El comprador reportó un problema con \"{q}\" y \"{q2}\". Añada su versión, con fotos, desde su pedido para que podamos leer las dos. Por lo general decidimos en 2 días."],
  ["The buyer reported a problem with \"{q}\" and {n} more items. Add your side, with photos, from your order so we can read both. We usually decide within 2 days.", "El comprador reportó un problema con \"{q}\" y {n} artículos más. Añada su versión, con fotos, desde su pedido para que podamos leer las dos. Por lo general decidimos en 2 días."],
  ["The buyer reported a problem with \"{q}\". Add your side, with photos, from your order so we can read both. We usually decide within 2 days.", "El comprador reportó un problema con \"{q}\". Añada su versión, con fotos, desde su pedido para que podamos leer las dos. Por lo general decidimos en 2 días."],
  ["The buyer reported a problem with your item. Add your side, with photos, from your order so we can read both. We usually decide within 2 days.", "El comprador reportó un problema con su artículo. Añada su versión, con fotos, desde su pedido para que podamos leer las dos. Por lo general decidimos en 2 días."],
  ["The seller reported a problem with \"{q}\" and \"{q2}\". Add your side, with photos, from your order so we can read both. We usually decide within 2 days.", "El vendedor reportó un problema con \"{q}\" y \"{q2}\". Añada su versión, con fotos, desde su pedido para que podamos leer las dos. Por lo general decidimos en 2 días."],
  ["The seller reported a problem with \"{q}\" and {n} more items. Add your side, with photos, from your order so we can read both. We usually decide within 2 days.", "El vendedor reportó un problema con \"{q}\" y {n} artículos más. Añada su versión, con fotos, desde su pedido para que podamos leer las dos. Por lo general decidimos en 2 días."],
  ["The seller reported a problem with \"{q}\". Add your side, with photos, from your order so we can read both. We usually decide within 2 days.", "El vendedor reportó un problema con \"{q}\". Añada su versión, con fotos, desde su pedido para que podamos leer las dos. Por lo general decidimos en 2 días."],
  ["The seller reported a problem with your item. Add your side, with photos, from your order so we can read both. We usually decide within 2 days.", "El vendedor reportó un problema con su artículo. Añada su versión, con fotos, desde su pedido para que podamos leer las dos. Por lo general decidimos en 2 días."],
  ["About \"{q}\" and \"{q2}\". Louisiana Helpr looks at both sides and tells you what it decides.", "Sobre \"{q}\" y \"{q2}\". Louisiana Helpr revisa las dos versiones y le dice qué decide."],
  ["About \"{q}\" and {n} more items. Louisiana Helpr looks at both sides and tells you what it decides.", "Sobre \"{q}\" y {n} artículos más. Louisiana Helpr revisa las dos versiones y le dice qué decide."],
  ["About \"{q}\". Louisiana Helpr looks at both sides and tells you what it decides.", "Sobre \"{q}\". Louisiana Helpr revisa las dos versiones y le dice qué decide."],
  ["Our team is looking at \"{q}\" before this sale goes ahead. You can add your side on the order.", "Nuestro equipo está revisando \"{q}\" antes de seguir con esto. Puede añadir su versión en el pedido."],
  // DBU-09: a paid sale nobody has said anything about (declutter_handover_sweep (f)), every ending it can have.
  ["Did you get your item?", "¿Recibió su artículo?"],
  ["Did your delivery come?", "¿Llegó su entrega?"],
  ["Did the buyer get this item?", "¿El comprador recibió este artículo?"],
  ["Did you make this delivery?", "¿Hizo esta entrega?"],
  ["If you have it, open the order in Buying and tap \"I have it\". If it was never put out, say so there.", "Si ya lo tiene, abra el pedido en Comprando y toque \"Ya lo tengo\". Si nunca lo dejaron afuera, dígalo ahí."],
  ["If you have it, open the order in Buying and tap \"I have it\". If it was never put out, say so there. The pickup address has closed, so ask the seller in your messages.", "Si ya lo tiene, abra el pedido en Comprando y toque \"Ya lo tengo\". Si nunca lo dejaron afuera, dígalo ahí. La dirección de recogida ya se cerró, así que pregúntele al vendedor en sus mensajes."],
  ["If you have it, open the order in Buying and tap \"I have it\". If it was never put out, say so there. Your money stays held until one of you says.", "Si ya lo tiene, abra el pedido en Comprando y toque \"Ya lo tengo\". Si nunca lo dejaron afuera, dígalo ahí. Su dinero sigue retenido hasta que uno de ustedes avise."],
  ["If you have it, open the order in Buying and tap \"I have it\". If it was never put out, say so there. Your money stays held until one of you says. The pickup address has closed, so ask the seller in your messages.", "Si ya lo tiene, abra el pedido en Comprando y toque \"Ya lo tengo\". Si nunca lo dejaron afuera, dígalo ahí. Su dinero sigue retenido hasta que uno de ustedes avise. La dirección de recogida ya se cerró, así que pregúntele al vendedor en sus mensajes."],
  ["If you have it, tap \"I got it\" in Buying. If not, report it there.", "Si ya lo tiene, toque \"Lo recibí\" en Comprando. Si no, repórtelo ahí."],
  ["If you have it, tap \"I got it\" in Buying. If not, report it there. The pickup address has closed, so ask the seller in your messages.", "Si ya lo tiene, toque \"Lo recibí\" en Comprando. Si no, repórtelo ahí. La dirección de recogida ya se cerró, así que pregúntele al vendedor en sus mensajes."],
  ["If you have it, tap \"I got it\" in Buying. If not, report it there. Your money stays held until one of you says.", "Si ya lo tiene, toque \"Lo recibí\" en Comprando. Si no, repórtelo ahí. Su dinero sigue retenido hasta que uno de ustedes avise."],
  ["If you have it, tap \"I got it\" in Buying. If not, report it there. Your money stays held until one of you says. The pickup address has closed, so ask the seller in your messages.", "Si ya lo tiene, toque \"Lo recibí\" en Comprando. Si no, repórtelo ahí. Su dinero sigue retenido hasta que uno de ustedes avise. La dirección de recogida ya se cerró, así que pregúntele al vendedor en sus mensajes."],
  ["If the buyer has it, open the sale in Selling and tap \"The buyer has it\". If not, message the buyer about a new time.", "Si el comprador ya lo tiene, abra la venta en Vendiendo y toque \"El comprador ya lo tiene\". Si no, escríbale para acordar otra hora."],
  ["If the buyer has it, open the sale in Selling and tap \"The buyer has it\". If not, message the buyer about a new time. You aren't paid until one of you says.", "Si el comprador ya lo tiene, abra la venta en Vendiendo y toque \"El comprador ya lo tiene\". Si no, escríbale para acordar otra hora. No se le paga hasta que uno de ustedes avise."],
  ["If they have it, tap \"Picked up\" in Selling.", "Si ya lo tiene, toque \"Recogido\" en Vendiendo."],
  ["If they have it, tap \"Picked up\" in Selling. You aren't paid until one of you says.", "Si ya lo tiene, toque \"Recogido\" en Vendiendo. No se le paga hasta que uno de ustedes avise."],
  ["If you delivered it, mark it delivered in Selling.", "Si ya lo entregó, márquelo como entregado en Vendiendo."],
  ["If you delivered it, mark it delivered in Selling. You aren't paid until one of you says.", "Si ya lo entregó, márquelo como entregado en Vendiendo. No se le paga hasta que uno de ustedes avise."],
  // DBU-04 / DBU-12: the porch reminder an hour before, and a moved porch pickup (20261228061307).
  ["Your porch pickup of {any} is {win}. We'll tell you when it's out. Don't go before then. If you can't make it, move the time now in your order.", "Su recogida en el porche de {any} es el {win}. Le avisaremos cuando esté afuera. No vaya antes. Si no puede ir, cambie la hora ahora en su pedido."],
  ["Your porch pickup of {any} is {win}. We'll tell you when it's out. Don't go before then.", "Su recogida en el porche de {any} es el {win}. Le avisaremos cuando esté afuera. No vaya antes."],
  ["Your porch pickup of {any} is {win}. It's out. Pick it up, then tap I got it in Buying.", "Su recogida en el porche de {any} es el {win}. Ya está afuera. Recójalo y luego toque Lo recibí en Comprando."],
  ["The buyer picks up {any} from your porch {win}. Put it out and post the porch photo by {time2}.", "El comprador recoge {any} de su porche el {win}. Déjelo afuera y publique la foto del porche antes de las {time2}."],
  ["Your porch pickup of {any} is at {time} today. We'll tell you when it's out. Don't go before then. If you can't make it, move the time now in your order.", "Su recogida en el porche de {any} es hoy a las {time}. Le avisaremos cuando esté afuera. No vaya antes. Si no puede ir, cambie la hora ahora en su pedido."],
  ["Your porch pickup of {any} is at {time} today. We'll tell you when it's out. Don't go before then.", "Su recogida en el porche de {any} es hoy a las {time}. Le avisaremos cuando esté afuera. No vaya antes."],
  ["Your porch pickup of {any} is at {time} today. It's out. Pick it up, then tap I got it in Buying.", "Su recogida en el porche de {any} es hoy a las {time}. Ya está afuera. Recójalo y luego toque Lo recibí en Comprando."],
  ["The buyer picks up {any} from your porch at {time} today. Put it out and post the porch photo by {time2}.", "El comprador recoge {any} de su porche hoy a las {time}. Déjelo afuera y publique la foto del porche antes de las {time2}."],
  ["Your porch pickup of {any} is at {time} tomorrow. We'll tell you when it's out. Don't go before then. If you can't make it, move the time now in your order.", "Su recogida en el porche de {any} es mañana a las {time}. Le avisaremos cuando esté afuera. No vaya antes. Si no puede ir, cambie la hora ahora en su pedido."],
  ["Your porch pickup of {any} is at {time} tomorrow. We'll tell you when it's out. Don't go before then.", "Su recogida en el porche de {any} es mañana a las {time}. Le avisaremos cuando esté afuera. No vaya antes."],
  ["Your porch pickup of {any} is at {time} tomorrow. It's out. Pick it up, then tap I got it in Buying.", "Su recogida en el porche de {any} es mañana a las {time}. Ya está afuera. Recójalo y luego toque Lo recibí en Comprando."],
  ["The buyer picks up {any} from your porch at {time} tomorrow. Put it out and post the porch photo by {time2}.", "El comprador recoge {any} de su porche mañana a las {time}. Déjelo afuera y publique la foto del porche antes de las {time2}."],
  ["Pickup is {win}. We'll tell you when it's out. Don't go before then.", "La recogida es el {win}. Le avisaremos cuando esté afuera. No vaya antes."],
  ["{any}: Pickup is {win}. We'll tell you when it's out. Don't go before then.", "{any}: la recogida es el {win}. Le avisaremos cuando esté afuera. No vaya antes."],
  ["Pickup is {win}. Put it out by then and post the porch photo.", "La recogida es el {win}. Déjelo afuera para entonces y publique la foto del porche."],
  ["{any}: Pickup is {win}. Put it out by then and post the porch photo.", "{any}: la recogida es el {win}. Déjelo afuera para entonces y publique la foto del porche."],
  ["Pickup is {date} at {time}. Put it out by then and post the porch photo.", "La recogida es el {date} a las {time}. Déjelo afuera para entonces y publique la foto del porche."],
  ["{any}: Pickup is {date} at {time}. Put it out by then and post the porch photo.", "{any}: la recogida es el {date} a las {time}. Déjelo afuera para entonces y publique la foto del porche."],
  ["Pickup is {win}.", "La recogida es el {win}."],
  ["{any}: Pickup is {win}.", "{any}: la recogida es el {win}."],
  // Fix queue 12-03 Q3-48 FTU-1152 (20261207235812): a porch buyer's "Payment received" says to wait until it's out.
  ["You paid {amount} for {any}. Porch pickup {win}. We'll tell you when it's out. Don't go before then.", "Pagó {amount} por {any}. Recogida en el porche el {win}. Le avisaremos cuando esté afuera. No vaya antes."],
  // FTU-0390 (fix queue 12-03 Q3-12): the poster's two answers go by their button names, Approve and release and
  // Something's not right, in every notice.
  ['{name} started work on "{q}". Next: when they mark it done, check the work and tap Approve and release.', '{name} empezó a trabajar en "{q}". Siguiente: cuando lo marquen como terminado, revise el trabajo y toque Aprobar y pagar.'],
  ['{name} saw what needs fixing on "{q}" and will fix it. Payment stays held until you approve. Next: tap Approve and release once it\'s fixed.', '{name} vio lo que hay que arreglar en "{q}" y lo va a arreglar. El pago sigue retenido hasta que usted apruebe. Siguiente: toque Aprobar y pagar cuando esté arreglado.'],
  // FTU-0390 review: payment-confirm-reminder and auto-release-payment's poster notices, with the Spanish button names
  // (jp.approveRelease "Aprobar y pagar", jp.notRight "Algo no está bien"). auto-release writes {waited} as one of two
  // fixed phrases, so each gets its own shape.
  ['"{q}": tap Approve and release, or Something\'s not right if it needs a fix. If we don\'t hear from you within a day of it being marked done, our team steps in. Your payment stays held until then.', '"{q}": toque Aprobar y pagar, o Algo no está bien si hace falta arreglar algo. Si no sabemos de usted dentro de un día desde que se marcó como terminado, nuestro equipo interviene. Su pago sigue retenido hasta entonces.'],
  ['Your Helpr marked it done on "{q}" and we haven\'t heard from you. Tap Approve and release, or Something\'s not right if it needs a fix. Our team will also reach out. Your payment stays held until then.', 'Su Helpr marcó como terminado "{q}" y no hemos sabido de usted. Toque Aprobar y pagar, o Algo no está bien si hace falta arreglar algo. Nuestro equipo también se va a comunicar con usted. Su pago sigue retenido hasta entonces.'],
  ['Your Helpr finished the change you asked for on "{q}" and we haven\'t heard from you. Tap Approve and release, or Something\'s not right if it needs a fix. Our team will also reach out. Your payment stays held until then.', 'Su Helpr terminó el cambio que usted pidió en "{q}" y no hemos sabido de usted. Toque Aprobar y pagar, o Algo no está bien si hace falta arreglar algo. Nuestro equipo también se va a comunicar con usted. Su pago sigue retenido hasta entonces.'],
  // FTU-1782 (Q5-143): a free listing's live notice (declutter_listing_submitted_notice, 20261209083513).
  ['"{q}" is live. Neighbors can see it now.', '"{q}" está publicado. Sus vecinos ya lo ven.'],
  // DEC-242 (fix queue 1203 Q4-46, 20261209171447): sweep_needs_you_reminders' return and no-show answer reminders.
  // The deadline is written "{time} today" or "{time} tomorrow" (to_char 'FMHH12:MI AM' plus the day word), so each
  // body has one shape per day word. "Ya lo tengo de vuelta" is the I got it back button in Spanish (drf.gotBack).
  ["Bring the item back", "Devuelva el artículo"],
  ["Send your return address", "Envíe la dirección para la devolución"],
  ["Pick up the return", "Recoja la devolución"],
  ["Confirm the return", "Confirme la devolución"],
  ["Return closes soon", "La devolución cierra pronto"],
  ["Answer the no-show report", "Responda el reporte de ausencia"],
  ["No-show answer due soon", "Pronto vence su respuesta al reporte de ausencia"],
  ['Your refund on "{q}" waits on the item going back. Next: drop it off at the seller\'s address and take the photo there by {time} today, or our team decides.', 'Su reembolso por "{q}" espera a que devuelva el artículo. Siguiente: déjelo en la dirección del vendedor y tome la foto ahí hoy antes de las {time}, o nuestro equipo decide.'],
  ['Your refund on "{q}" waits on the item going back. Next: drop it off at the seller\'s address and take the photo there by {time} tomorrow, or our team decides.', 'Su reembolso por "{q}" espera a que devuelva el artículo. Siguiente: déjelo en la dirección del vendedor y tome la foto ahí mañana antes de las {time}, o nuestro equipo decide.'],
  ['The seller is coming to get "{q}". Next: send the address they pick it up from by {time} today, or our team decides.', 'El vendedor va a ir a buscar "{q}". Siguiente: envíe la dirección donde lo recoge hoy antes de las {time}, o nuestro equipo decide.'],
  ['The seller is coming to get "{q}". Next: send the address they pick it up from by {time} tomorrow, or our team decides.', 'El vendedor va a ir a buscar "{q}". Siguiente: envíe la dirección donde lo recoge mañana antes de las {time}, o nuestro equipo decide.'],
  ['You said you\'d pick up "{q}" from the buyer. Next: get it and tap I got it back by {time} today, or our team decides.', 'Usted dijo que iba a recoger "{q}" donde el comprador. Siguiente: recójalo y toque Ya lo tengo de vuelta hoy antes de las {time}, o nuestro equipo decide.'],
  ['You said you\'d pick up "{q}" from the buyer. Next: get it and tap I got it back by {time} tomorrow, or our team decides.', 'Usted dijo que iba a recoger "{q}" donde el comprador. Siguiente: recójalo y toque Ya lo tengo de vuelta mañana antes de las {time}, o nuestro equipo decide.'],
  ['The buyer dropped off "{q}" at your address. Next: tap I got it back by {time} today, or our team decides.', 'El comprador dejó "{q}" en su dirección. Siguiente: toque Ya lo tengo de vuelta hoy antes de las {time}, o nuestro equipo decide.'],
  ['The buyer dropped off "{q}" at your address. Next: tap I got it back by {time} tomorrow, or our team decides.', 'El comprador dejó "{q}" en su dirección. Siguiente: toque Ya lo tengo de vuelta mañana antes de las {time}, o nuestro equipo decide.'],
  ['The buyer says "{q}" wasn\'t delivered. Next: answer by {time} today, or the buyer gets everything back and it counts against you.', 'El comprador dice que "{q}" no se entregó. Siguiente: responda hoy antes de las {time}, o al comprador se le devuelve todo y cuenta en su contra.'],
  ['The buyer says "{q}" wasn\'t delivered. Next: answer by {time} tomorrow, or the buyer gets everything back and it counts against you.', 'El comprador dice que "{q}" no se entregó. Siguiente: responda mañana antes de las {time}, o al comprador se le devuelve todo y cuenta en su contra.'],
  ['The buyer says you didn\'t show for "{q}". Next: answer by {time} today, or the buyer gets everything back and it counts against you.', 'El comprador dice que usted no se presentó para "{q}". Siguiente: responda hoy antes de las {time}, o al comprador se le devuelve todo y cuenta en su contra.'],
  ['The buyer says you didn\'t show for "{q}". Next: answer by {time} tomorrow, or the buyer gets everything back and it counts against you.', 'El comprador dice que usted no se presentó para "{q}". Siguiente: responda mañana antes de las {time}, o al comprador se le devuelve todo y cuenta en su contra.'],
  // DEC-256 (fix queue 1203 Q4-46, 20261209171446): declutter_report_problem's notice to the other side. The item part
  // is declutter_order_items_named: "X", "X" and "Y", "X" and N more items, or your item. Two items before one, so
  // the one-item shape never takes "X" and "Y" whole.
  // DEC-575 (fix queue 12-03 Q4-55, 20261209205500): an admin removed a reported question, answer or review.
  ["Your question was removed", "Se quitó su pregunta"],
  ["Your answer was removed", "Se quitó su respuesta"],
  ["Your review was removed", "Se quitó su reseña"],
  ['Louisiana Helpr removed your question on "{q}". Why: {any}', 'Louisiana Helpr quitó su pregunta en "{q}". Motivo: {any}'],
  ['Louisiana Helpr removed your question on "{q}".', 'Louisiana Helpr quitó su pregunta en "{q}".'],
  ['Louisiana Helpr removed your answer on "{q}". Why: {any}', 'Louisiana Helpr quitó su respuesta en "{q}". Motivo: {any}'],
  ['Louisiana Helpr removed your answer on "{q}".', 'Louisiana Helpr quitó su respuesta en "{q}".'],
  // SHO-450/SHO-452 (20261217022541): an admin paid the shop on an open report.
  ["We looked into your report", "Revisamos su reporte"],
  ['We looked into the problem reported on your {date} order from "{q}" and paid the shop. If something is still wrong, contact Louisiana Helpr support.', 'Revisamos el problema reportado en su pedido del {date} de "{q}" y le pagamos a la tienda. Si algo sigue mal, comuníquese con el soporte de Louisiana Helpr.'],
  // SHO-439/SHO-467 (20261217022409): a removed Shops review tells the reviewer, with the admin's reason.
  ['Louisiana Helpr removed your review of "{q}". Why: {any}', 'Louisiana Helpr quitó su reseña de "{q}". Motivo: {any}'],
  ['Louisiana Helpr removed your review of "{q}".', 'Louisiana Helpr quitó su reseña de "{q}".'],
  ["Louisiana Helpr removed your review of a buyer. Why: {any}", "Louisiana Helpr quitó su reseña de un comprador. Motivo: {any}"],
  ["Louisiana Helpr removed your review of a buyer.", "Louisiana Helpr quitó su reseña de un comprador."],
  ['Louisiana Helpr removed your review on "{q}" and "{q2}". Why: {any}', 'Louisiana Helpr quitó su reseña sobre "{q}" y "{q2}". Motivo: {any}'],
  ['Louisiana Helpr removed your review on "{q}" and {n} more items. Why: {any}', 'Louisiana Helpr quitó su reseña sobre "{q}" y {n} artículos más. Motivo: {any}'],
  ['Louisiana Helpr removed your review on "{q}". Why: {any}', 'Louisiana Helpr quitó su reseña sobre "{q}". Motivo: {any}'],
  ["Louisiana Helpr removed your review on your item. Why: {any}", "Louisiana Helpr quitó su reseña sobre su artículo. Motivo: {any}"],
  ['Louisiana Helpr removed your review on "{q}" and "{q2}".', 'Louisiana Helpr quitó su reseña sobre "{q}" y "{q2}".'],
  ['Louisiana Helpr removed your review on "{q}" and {n} more items.', 'Louisiana Helpr quitó su reseña sobre "{q}" y {n} artículos más.'],
  ['Louisiana Helpr removed your review on "{q}".', 'Louisiana Helpr quitó su reseña sobre "{q}".'],
  ["Louisiana Helpr removed your review on your item.", "Louisiana Helpr quitó su reseña sobre su artículo."],
  ["A problem was reported on your sale", "Se reportó un problema con su venta"],
  ["A problem was reported on your purchase", "Se reportó un problema con su compra"],
  ['The buyer reported a problem with "{q}" and "{q2}". Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.', 'El comprador reportó un problema con "{q}" y "{q2}". Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días.'],
  ['The buyer reported a problem with "{q}" and {n} more items. Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.', 'El comprador reportó un problema con "{q}" y {n} artículos más. Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días.'],
  ['The buyer reported a problem with "{q}". Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.', 'El comprador reportó un problema con "{q}". Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días.'],
  ["The buyer reported a problem with your item. Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.", "El comprador reportó un problema con su artículo. Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días."],
  ['The seller reported a problem with "{q}" and "{q2}". Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.', 'El vendedor reportó un problema con "{q}" y "{q2}". Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días.'],
  ['The seller reported a problem with "{q}" and {n} more items. Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.', 'El vendedor reportó un problema con "{q}" y {n} artículos más. Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días.'],
  ['The seller reported a problem with "{q}". Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.', 'El vendedor reportó un problema con "{q}". Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días.'],
  ["The seller reported a problem with your item. Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.", "El vendedor reportó un problema con su artículo. Añada su versión, con fotos, desde su pedido para que podamos leer las dos. El dinero sigue retenido hasta que decidamos, por lo general en 2 días."],
  // Fix queue 12-03 Q4-54 (20261209200500, FTU-1160): a seller's first no-show report tells the buyer how to say they were there.
  ["You missed your pickup", "No vino a recoger su compra"],
  ["The seller says you did not show up. You can book one new time before your 7-day pickup deadline. Miss again and the sale is cancelled with a strike. If you were there, report it on your order.", "El vendedor dice que usted no llegó. Puede reservar una hora nueva antes de su plazo de 7 días para recoger. Si falta otra vez, la venta se cancela con una falta. Si usted sí fue, repórtelo en su pedido."],
  ['The giver says you didn\'t come for "{q}". You can pick one new time. Miss again and it goes back up, you get a strike, and you can\'t ask for free items for 30 days. If you were there, report it on your order.', 'Quien lo regala dice que usted no vino por "{q}". Puede elegir una hora nueva. Si falta otra vez, vuelve a estar disponible, recibe una falta y no puede pedir artículos gratis por 30 días. Si usted sí fue, repórtelo en su pedido.'],
  // Fix queue 12-03 Q4-73 (JOB-469, FTU-0527): the dispute notices say "dispute", the name on the card, not "issue".
  ["Dispute withdrawn", "Disputa retirada"],
  ["{name} added their side of the dispute", "{name} agregó su versión de la disputa"],
  ["Dispute resolved", "Disputa resuelta"],
  // FTU-1663: every outcome notice says there is a decision to read (_shared/disputeDecisionNotice.ts).
  ["Dispute resolved — payment released!", "Disputa resuelta: pago enviado"],
  ["Dispute settled — your share was sent", "Disputa resuelta: su parte va en camino"],
  ["Dispute settled — your gift is back", "Disputa resuelta: su regalo está de vuelta"],
  ['The dispute on "{q}" has been resolved in your favor. {amount} has been transferred. Tap to read our decision.', 'La disputa sobre "{q}" se resolvió a su favor. Le transferimos {amount}. Toque para leer nuestra decisión.'],
  ['The dispute on "{q}" has been resolved in your favor. Your payment has been transferred. Tap to read our decision.', 'La disputa sobre "{q}" se resolvió a su favor. Le transferimos su pago. Toque para leer nuestra decisión.'],
  ['The dispute on "{q}" has been resolved in your favor. Tap to read our decision.', 'La disputa sobre "{q}" se resolvió a su favor. Toque para leer nuestra decisión.'],
  ['The dispute on "{q}" has been resolved. Payment was released to the Helpr. Tap to read our decision.', 'La disputa sobre "{q}" se resolvió. El pago se envió al Helpr. Toque para leer nuestra decisión.'],
  ['The dispute on "{q}" has been resolved. The person who posted it has been refunded. Tap to read our decision.', 'La disputa sobre "{q}" se resolvió. Se reembolsó a la persona que publicó el trabajo. Toque para leer nuestra decisión.'],
  ['The dispute on "{q}" is settled. Your share, {amount}, is on its way to your bank. Tap to read our decision.', 'La disputa sobre "{q}" se resolvió. Su parte, {amount}, va en camino a su banco. Toque para leer nuestra decisión.'],
  ['The dispute on "{q}" is settled with no pay to you for this job. Tap to read our decision.', 'La disputa sobre "{q}" se resolvió sin pago para usted por este trabajo. Toque para leer nuestra decisión.'],
  ['The dispute on "{q}" is settled with no refund to you for this job. Tap to read our decision.', 'La disputa sobre "{q}" se resolvió sin reembolso para usted por este trabajo. Toque para leer nuestra decisión.'],
  ['The dispute on "{q}" is settled. {amount} is back as a gift you can use on another job. Tap to read our decision.', 'La disputa sobre "{q}" se resolvió. {amount} volvieron como un regalo que puede usar en otro trabajo. Toque para leer nuestra decisión.'],
  ['{name} withdrew the dispute on "{q}". The payment is back on its normal schedule. Next: nothing for you to do.', '{name} retiró la disputa sobre "{q}". El pago vuelve a su calendario normal. Siguiente: usted no tiene que hacer nada.'],
  ['{name} added their side of the dispute on "{q}". Next: our team decides; nothing for you to do.', '{name} agregó su versión de la disputa sobre "{q}". Siguiente: nuestro equipo decide; usted no tiene que hacer nada.'],
  ['{name} added their side of the dispute on "{q}". Next: read it, then mark it resolved or ask our team to step in.', '{name} agregó su versión de la disputa sobre "{q}". Siguiente: léala y luego márquela como resuelta o pida que nuestro equipo intervenga.'],
  ['{name} marked the dispute on "{q}" resolved, and your pay is on its way to your payout account. Next: nothing for you to do; track it in Money.', '{name} marcó como resuelta la disputa sobre "{q}", y su pago va en camino a su cuenta de pagos. Siguiente: usted no tiene que hacer nada; sígalo en Dinero.'],
  // Fix queue 12-03 Q4-23 (FTU-1279, 20261210202012): a paid raise pings online Helprs. The message is the same
  // "{amount} for a {any}-mile trip · pickup in {place}" line as the first offer (Q5-154 above).
  ["Delivery near you pays more", "Una entrega cerca de usted paga más"],
  // DEC-197 (20261215090000): a delivery put back up is offered to online Helprs again (same pay/miles/area line), and
  // staff hear about a real delivery nobody took in 12 hours.
  ["Delivery near you is open again", "Una entrega cerca de usted está disponible otra vez"],
  ["Delivery with no Helpr yet", "Entrega todavía sin Helpr"],
  // DEC-520 (20261215092000): the seller is told when the buyer books a Helpr to collect the item ("Move it to my place").
  ["A Helpr may pick up for the buyer", "Un Helpr podría recoger por el comprador"],
  ["The buyer posted a job for a Helpr to pick up \"{q}\" and \"{q2}\" and move it for them. If a Helpr comes, hand it over as usual: they'll have the buyer's pickup code.", "El comprador publicó un trabajo para que un Helpr recoja \"{q}\" y \"{q2}\" y se lo lleve. Si llega un Helpr, entréguelo como siempre: tendrá el código de recogida del comprador."],
  ["The buyer posted a job for a Helpr to pick up \"{q}\" and {n} more items and move it for them. If a Helpr comes, hand it over as usual: they'll have the buyer's pickup code.", "El comprador publicó un trabajo para que un Helpr recoja \"{q}\" y {n} artículos más y se lo lleve. Si llega un Helpr, entréguelo como siempre: tendrá el código de recogida del comprador."],
  ["The buyer posted a job for a Helpr to pick up \"{q}\" and move it for them. If a Helpr comes, hand it over as usual: they'll have the buyer's pickup code.", "El comprador publicó un trabajo para que un Helpr recoja \"{q}\" y se lo lleve. Si llega un Helpr, entréguelo como siempre: tendrá el código de recogida del comprador."],
  ['The delivery of "{q}" (order {any}, pickup in {place}) has been open 12 hours and no Helpr has taken it. See Waiting orders in Admin, Declutter.', 'La entrega de "{q}" (pedido {any}, recogida en {place}) lleva 12 horas abierta y ningún Helpr la ha tomado. Vea Pedidos en espera en Admin, Declutter.'],
  // Q4-49 review (DEC-533): what a manager is told about the seller's Declutter (20261209235900, 20261211060000).
  ["New offer for {name}", "Nueva oferta para {name}"],
  ["New question for {name}", "Nueva pregunta para {name}"],
  ["New sale for {name}", "Nueva venta de {name}"],
  ["Free item pickup for {name}", "Recogida de un artículo gratis de {name}"],
  ["Trade pickup for {name}", "Recogida de un intercambio de {name}"],
  ["{amount} offer on {name}'s \"{q}\". You're handling {name}'s offers, so this one is yours to answer within 48 hours.", "Oferta de {amount} por \"{q}\" de {name}. Usted maneja las ofertas de {name}, así que le toca contestar esta en menos de 48 horas."],
  ["Someone asked about {name}'s \"{q}\": \"{q2}\"", "Alguien preguntó por \"{q}\" de {name}: \"{q2}\""],
  ["{name} has a new paid order. You're handling {name}'s pickups, so check the pickup time and get it handed over.", "{name} tiene un pedido nuevo pagado. Usted maneja las recogidas de {name}, así que revise la hora de recogida y haga la entrega."],
  ["{name} is giving away a free item. You're handling {name}'s pickups, so check the pickup time and get it handed over.", "{name} está regalando un artículo gratis. Usted maneja las recogidas de {name}, así que revise la hora de recogida y haga la entrega."],
  ["{name} agreed to a trade. You're handling {name}'s pickups, so check the pickup time and get it handed over.", "{name} aceptó un intercambio. Usted maneja las recogidas de {name}, así que revise la hora de recogida y haga la entrega."],
  // FTUD-151 (Declutter first-time-user audit 12-11): every live declutter_notify title, and each plain-literal message,
  // that still reached Spanish readers in English. Guard: src/test/ftud1211/m9-notice-es.test.ts.
  ["A new Helpr will pick it up", "Un nuevo Helpr lo recogerá"],
  ["About 12 hours left", "Quedan unas 12 horas"],
  ["About your category idea", "Sobre su idea de categoría"],
  ["Amount owed cleared", "Saldo pendiente pagado"],
  ["An item came off your shop", "Se retiró un artículo de su tienda"],
  ["An offer is open again", "Una oferta está abierta de nuevo"],
  ["Bundle request taken back", "Solicitud de paquete retirada"],
  ["Carrier claim money sent", "Dinero del reclamo a la transportadora enviado"],
  ["Carrier claim paid", "Reclamo a la transportadora pagado"],
  ["Custom order cancelled", "Pedido personalizado cancelado"],
  ["Custom order declined", "Pedido personalizado rechazado"],
  ["Custom order paid in full", "Pedido personalizado pagado por completo"],
  ["Custom order price ended", "El precio del pedido personalizado venció"],
  ["Custom order request ended", "La solicitud de pedido personalizado terminó"],
  ["Custom order request withdrawn", "Solicitud de pedido personalizado retirada"],
  ["Declutter delivery problem", "Problema con una entrega de Declutter"],
  ["Declutter delivery stuck", "Entrega de Declutter detenida"],
  ["Declutter problem reported", "Problema reportado en Declutter"],
  ["Declutter problem taken back", "Problema de Declutter retirado"],
  ["Declutter problem: other side answered", "Problema de Declutter: la otra parte respondió"],
  ["Declutter problem: the other side answered", "Problema de Declutter: la otra parte respondió"],
  ["Declutter refund to decide", "Reembolso de Declutter por decidir"],
  ["Declutter sale held 60 days", "Venta de Declutter retenida 60 días"],
  ["Delivery cancelled", "Entrega cancelada"],
  ["Delivery closed", "Entrega cerrada"],
  ["Delivery decided", "Entrega decidida"],
  ["Delivery decided: damaged", "Entrega decidida: dañado"],
  ["Delivery money coming back", "El dinero de la entrega se le devuelve"],
  ["Delivery problem", "Problema con la entrega"],
  ["Did the buyer get this order?", "¿El comprador recibió este pedido?"],
  ["Did you get your order?", "¿Recibió su pedido?"],
  ["Free item is back up", "El artículo gratis está publicado de nuevo"],
  ["Free item is open again", "El artículo gratis está disponible de nuevo"],
  ["Free item went back up", "El artículo gratis se publicó de nuevo"],
  ["Handed over, not marked picked up", "Entregado, pero no marcado como recogido"],
  ["It went to someone else", "Se lo llevó otra persona"],
  ["Item on hold for another buyer", "Artículo reservado para otro comprador"],
  ["Let's agree the handover", "Pónganse de acuerdo para la entrega"],
  ["Listing changed", "Anuncio cambiado"],
  ["Listing updated", "Anuncio actualizado"],
  ["Listings waiting for your OK", "Anuncios esperando su aprobación"],
  ["Louisiana Helpr is looking at this order", "Louisiana Helpr está revisando este pedido"],
  ["Louisiana sales tax registration coming", "Pronto: registro del impuesto sobre las ventas de Luisiana"],
  ["More offers on your Wanted posts", "Más ofertas en sus publicaciones de Busco"],
  ["New custom order request", "Nueva solicitud de pedido personalizado"],
  ["New message about a home", "Nuevo mensaje sobre una casa"],
  ["New message about your home", "Nuevo mensaje sobre su casa"],
  ["New message for your shop", "Nuevo mensaje para su tienda"],
  ["New preorder", "Nuevo pedido anticipado"],
  ["No longer available", "Ya no está disponible"],
  ["No-show recorded", "Ausencia registrada"],
  ["Offer ended", "La oferta terminó"],
  ["Offer on an item you saved", "Oferta en un artículo que guardó"],
  ["One-time setup fee put back", "Cargo único de inicio devuelto"],
  ["One-time setup fee taken", "Cargo único de inicio cobrado"],
  ["Open orders closed", "Pedidos abiertos cerrados"],
  ["Order already closed", "El pedido ya estaba cerrado"],
  // SHO-075 (12-15): the shop moved its pickup address with the buyer's order open (20261216191900).
  ["Pickup address changed", "Cambió la dirección para recoger"],
  ["The shop changed its pickup address for your order for {day}. Open the order to see the new address before you go.", "La tienda cambió la dirección para recoger su pedido del {day}. Abra el pedido para ver la nueva dirección antes de ir."],
  ["Order cancelled", "Pedido cancelado"],
  ["Order cancelled by the shop", "La tienda canceló el pedido"],
  ["Order cancelled late", "Pedido cancelado tarde"],
  ["Order declined", "Pedido rechazado"],
  ["Order paid in full", "Pedido pagado por completo"],
  ["Order refunded", "Pedido reembolsado"],
  ["Our team is looking at this delivery", "Nuestro equipo está revisando esta entrega"],
  ["Our team is sending your delivery pay", "Nuestro equipo le está enviando el pago de la entrega"],
  ["Pay the rest of your order", "Pague el resto de su pedido"],
  ["Payment sent", "Pago enviado"],
  ["Permit on file", "Permiso registrado"],
  ["Pick someone else", "Elija a otra persona"],
  ["Pick up your order at the shop", "Recoja su pedido en la tienda"],
  ["Please buy again", "Por favor, compre de nuevo"],
  ["Please order again", "Por favor, haga el pedido de nuevo"],
  ["Posted", "Publicado"],
  ["Preorder cancelled", "Pedido anticipado cancelado"],
  ["Preorder closed", "Pedido anticipado cerrado"],
  ["Preorder date moved", "Cambió la fecha del pedido anticipado"],
  ["Preorder goal not reached", "El pedido anticipado no llegó a la meta"],
  ["Preorder goal reached", "El pedido anticipado llegó a la meta"],
  ["Preorder is late", "El pedido anticipado está atrasado"],
  ["Preorder refunded", "Pedido anticipado reembolsado"],
  ["Problem report taken back", "Reporte de problema retirado"],
  ["Problem reported with a download", "Problema reportado con una descarga"],
  ["Registered business", "Negocio registrado"],
  ["Return label added to what you owe", "La etiqueta de devolución se sumó a lo que debe"],
  ["Sale cancelled: don't ship it", "Venta cancelada: no lo envíe"],
  ["Sale cancelled: nothing to ship", "Venta cancelada: no hay nada que enviar"],
  ["Sale closed", "Venta cerrada"],
  ["Sale ended, no strike", "Venta terminada, sin penalización"],
  ["Send the item back", "Devuelva el artículo"],
  ["Sent back to you", "Se le devolvió"],
  ["Set up a meetup with the buyer", "Acuerde un encuentro con el comprador"],
  ["Setup job cancelled", "Trabajo de instalación cancelado"],
  ["Shops business number to check", "Número de negocio de Tiendas por revisar"],
  ["Shops delivery problem reported", "Problema de entrega reportado en Tiendas"],
  ["Shops download problem reported", "Problema de descarga reportado en Tiendas"],
  ["Shops order held 60 days", "Pedido de Tiendas retenido 60 días"],
  ["Shops order refunded by the clock", "Pedido de Tiendas reembolsado por vencer el plazo"],
  ["Shops permit to check", "Permiso de Tiendas por revisar"],
  ["Shops pickup problem reported", "Problema de recogida reportado en Tiendas"],
  ["Shops strike removed", "Falta en Tiendas quitada"],
  ["Take it back to the seller", "Devuélvaselo al vendedor"],
  ["Tap Picked up on this delivery", "Toque Recogido en esta entrega"],
  ["That day filled up", "Ese día se llenó"],
  ["The buyer fixed it", "El comprador lo arregló"],
  ["The buyer will collect it from you", "El comprador lo recogerá con usted"],
  ["The delivery couldn't be finished", "No se pudo terminar la entrega"],
  ["The giver cancelled", "La persona que lo regala canceló"],
  ["The Helpr answered your report", "El Helpr respondió a su reporte"],
  ["The Helpr says it's back with you", "El Helpr dice que ya lo tiene usted de vuelta"],
  ["The other side answered", "La otra parte respondió"],
  ["The seller added a way to get it", "El vendedor agregó una forma de recibirlo"],
  ["The seller answered your report", "El vendedor respondió a su reporte"],
  ["The seller says it didn't come back", "El vendedor dice que no se lo devolvieron"],
  ["The seller says the Helpr didn't come", "El vendedor dice que el Helpr no llegó"],
  ["The seller says you didn't come", "El vendedor dice que usted no llegó"],
  ["The seller says you have it", "El vendedor dice que usted ya lo tiene"],
  ["The shop says the Helpr didn't come", "La tienda dice que el Helpr no llegó"],
  ["The shop says you didn't come", "La tienda dice que usted no llegó"],
  ["This delivery is on hold", "Esta entrega está en pausa"],
  ["Trade accepted: pick a pickup time", "Intercambio aceptado: elija una hora de recogida"],
  ["Trade cancelled", "Intercambio cancelado"],
  ["Trade ended, no strike", "Intercambio terminado, sin penalización"],
  ["Trade offer closed", "Oferta de intercambio cerrada"],
  ["Trade offer declined", "Oferta de intercambio rechazada"],
  ["Trade offer expired", "Oferta de intercambio vencida"],
  ["Trade offer withdrawn", "Oferta de intercambio retirada"],
  ["Trade offer: about 12 hours left", "Oferta de intercambio: quedan unas 12 horas"],
  ["Trade pickup chosen", "Recogida del intercambio elegida"],
  ["Trade pickup set", "Recogida del intercambio fijada"],
  ["Trade set: pick a pickup time", "Intercambio acordado: elija una hora de recogida"],
  ["Waiting for your OK", "Esperando su aprobación"],
  ["Waiting on the rest of a payment", "Falta el resto de un pago"],
  ["We could not check your permit", "No pudimos verificar su permiso"],
  ["We couldn't find your business number", "No encontramos su número de negocio"],
  ["Where to collect the item", "Dónde recoger el artículo"],
  ["You cancelled the trade", "Usted canceló el intercambio"],
  ["You owe from a refund", "Debe dinero por un reembolso"],
  ["You sold a download", "Vendió una descarga"],
  ["You're back", "Ya volvió"],
  ["Your delivery couldn't be finished", "No se pudo terminar su entrega"],
  ["Your delivery goes to another Helpr", "Su entrega pasa a otro Helpr"],
  ["Your download is ready", "Su descarga está lista"],
  ["Your Helpr can't finish this delivery", "Su Helpr no puede terminar esta entrega"],
  ["Your Helpr can't get to you", "Su Helpr no puede llegar"],
  ["Your Helpr job is still booked", "Su trabajo de Helpr sigue reservado"],
  ["Your item is back with the seller", "Su artículo volvió al vendedor"],
  ["Your item is coming back", "Su artículo viene de vuelta"],
  ["Your item is live", "Su artículo está publicado"],
  ["Your item is waiting for pickup", "Su artículo espera ser recogido"],
  ["Your item shipped", "Su artículo fue enviado"],
  ["Your item was delivered", "Su artículo fue entregado"],
  ["Your item wasn't approved", "Su artículo no fue aprobado"],
  ["Your listings are still paused", "Sus anuncios siguen en pausa"],
  ["Your move date has passed", "Ya pasó la fecha de su mudanza"],
  ["Your move is tomorrow", "Su mudanza es mañana"],
  ["Your offer is open again", "Su oferta está abierta de nuevo"],
  ["Your order is on its way", "Su pedido va en camino"],
  ["Your order is ready", "Su pedido está listo"],
  ["Your package was delivered", "Su paquete fue entregado"],
  ["Your payout is on its way", "Su pago va en camino"],
  ["Your pickup time passed", "Ya pasó su hora de recogida"],
  ["Your preorder is happening", "Su pedido anticipado sigue adelante"],
  ["Your sale ended", "Su rebaja terminó"],
  ["Your sale is on", "Su rebaja está activa"],
  ["Your tip is on its way", "Su propina va en camino"],
  ["A buyer asked for a refund after the handover and the two sides did not agree. The seller's payout is held until you decide.", "Un comprador pidió un reembolso después de la entrega y las dos partes no se pusieron de acuerdo. El pago al vendedor queda retenido hasta que usted decida."],
  ["A buyer bought one of your downloads. You are paid 72 hours after the sale unless the buyer reports a problem with the file.", "Un comprador compró una de sus descargas. Se le paga 72 horas después de la venta, a menos que el comprador reporte un problema con el archivo."],
  ["A buyer reported that the seller didn't show, and the seller answered. The money is held until you decide it.", "Un comprador reportó que el vendedor no llegó, y el vendedor respondió. El dinero queda retenido hasta que usted decida."],
  ["A buyer says a paid Shops download is broken or not as described. The shop's payout is held until you decide it.", "Un comprador dice que una descarga pagada de Tiendas no funciona o no es como se describió. El pago a la tienda queda retenido hasta que usted decida."],
  // SHO-299 (Shops audit 12-03): the Shops cancel and no-show notices that still reached Spanish readers in English
  // (20261118055756, 20261206184543).
  ["Missed pickup", "No vino a recoger"],
  ["Missed appointment", "Faltó a la cita"],
  ["Missed delivery", "No estaba para la entrega"],
  ["The shop says you weren't there for your order on {day}. A missed appointment counts as a late cancel: nothing is refunded and the shop is paid. If you were there, contact Louisiana Helpr support.", "La tienda dice que usted no estaba para su pedido del {day}. Faltar a una cita cuenta como una cancelación tarde: no se devuelve nada y a la tienda se le paga. Si usted sí estaba, comuníquese con el soporte de Louisiana Helpr."],
  ["You are paid for the order ({amount}).", "Se le paga el pedido ({amount})."],
  ["The buyer cancelled the order for {day} after your refund time, so you are paid for it ({amount}).", "El comprador canceló el pedido del {day} después de su tiempo de devolución, así que se le paga ({amount})."],
  ["The buyer cancelled the order for {day} inside your refund time. Do not make it.", "El comprador canceló el pedido del {day} dentro de su tiempo de devolución. No lo prepare."],
  ["{amount} is on its way back to your card, less the card cost and the sales tax on it. Card refunds usually show up in 5 to 10 business days.", "{amount} va de regreso a su tarjeta, menos el costo de la tarjeta y el impuesto sobre las ventas de ese costo. Los reembolsos a la tarjeta suelen verse en 5 a 10 días hábiles."],
  ["{amount} is on its way back to your card, less the card cost. Card refunds usually show up in 5 to 10 business days.", "{amount} va de regreso a su tarjeta, menos el costo de la tarjeta. Los reembolsos a la tarjeta suelen verse en 5 a 10 días hábiles."],
  // SHO-286 / SHO-280 (Shops audit 12-03, 20261217013358): the shop's handover notice says owed, "Payment sent" names
  // the order, and a left-out order's clock runs from the ready photo.
  ["{amount} is owed to you. We send it to your payout account shortly.", "Se le deben {amount}. Se los enviamos a su cuenta de pagos en breve."],
  ['{amount} for your Shops order for {day} ("{q}") is on its way to your bank. Most banks show it in 2 to 5 business days.', 'Los {amount} de su pedido de Tiendas del {day} ("{q}") van en camino a su banco. La mayoría de los bancos los muestran en 2 a 5 días hábiles.'],
  ["{amount} for your Shops order is on its way to your bank. Most banks show it in 2 to 5 business days.", "Los {amount} de su pedido de Tiendas van en camino a su banco. La mayoría de los bancos los muestran en 2 a 5 días hábiles."],
  ["Nobody reported a problem in the 48 hours after the shop's ready photo, so the order is final and the shop is paid.", "Nadie reportó un problema en las 48 horas después de la foto de listo de la tienda, así que el pedido es final y a la tienda se le paga."],
  // SHO-292 (Shops audit 12-03): the admin problem alert names a service or a delivery (20261217013357).
  ["Shops service problem reported", "Problema de servicio reportado en Tiendas"],
  ["A buyer says something is wrong with a paid Shops service. The shop's payout is held until you decide it.", "Un comprador dice que algo está mal con un servicio pagado de Tiendas. El pago a la tienda queda retenido hasta que usted decida."],
  ["A buyer says they did not get a paid Shops delivery. The shop's payout is held until you decide it.", "Un comprador dice que no recibió una entrega pagada de Tiendas. El pago a la tienda queda retenido hasta que usted decida."],
  ["A buyer says they did not get a paid Shops order. The shop's payout is held until you decide it.", "Un comprador dice que no recibió un pedido pagado de Tiendas. El pago a la tienda queda retenido hasta que usted decida."],
  ["A buyer's custom order request ended because it wasn't answered in time. There is nothing to do.", "La solicitud de pedido personalizado de un comprador terminó porque no se respondió a tiempo. No tiene que hacer nada."],
  ["A delivery a Helpr couldn't finish has stalled. The money is held until you decide it.", "Una entrega que un Helpr no pudo terminar está detenida. El dinero queda retenido hasta que usted decida."],
  ["A Helpr delivery couldn't be set up for this order, so the buyer picks it up at the shop instead. Check your pickup address in your shop settings.", "No se pudo preparar una entrega con Helpr para este pedido, así que el comprador lo recoge en la tienda. Revise su dirección de recogida en los ajustes de su tienda."],
  ["A Helpr with a Shops order says they can't finish the delivery. The shop's payout is held until you decide it.", "Un Helpr con un pedido de Tiendas dice que no puede terminar la entrega. El pago a la tienda queda retenido hasta que usted decida."],
  ["A Helpr with an item reported a problem on a delivery. The money is held until you decide it.", "Un Helpr con un artículo reportó un problema en una entrega. El dinero queda retenido hasta que usted decida."],
  ["A left-out Shops order had no ready photo 3 days after its date, so the buyer was refunded and the shop got a strike.", "Un pedido de Tiendas dejado afuera no tenía foto de listo 3 días después de su fecha, así que se le reembolsó al comprador y la tienda recibió una falta."],
  ["A member took back a Declutter problem they reported. It has left the problems queue.", "Un miembro retiró un problema de Declutter que había reportado. Salió de la lista de problemas."],
  ["A seller reported that the Helpr didn't come, and the Helpr answered. The money is held until you decide it.", "Un vendedor reportó que el Helpr no llegó, y el Helpr respondió. El dinero queda retenido hasta que usted decida."],
  ["A seller says a delivery a Helpr couldn't finish didn't come back. The money is held until you decide it.", "Un vendedor dice que una entrega que un Helpr no pudo terminar no le fue devuelta. El dinero queda retenido hasta que usted decida."],
  ["A shop reported that the Helpr didn't come, and the Helpr answered. The money is held until you decide it.", "Una tienda reportó que el Helpr no llegó, y el Helpr respondió. El dinero queda retenido hasta que usted decida."],
  ["A shop sent a permit for you to check.", "Una tienda envió un permiso para que usted lo revise."],
  ["A shop sent a Secretary of State number for you to check.", "Una tienda envió un número de la Secretaría de Estado para que usted lo revise."],
  ["About your order. Louisiana Helpr looks at both sides and tells you what it decides. The money stays held until then.", "Sobre su pedido. Louisiana Helpr revisa las dos partes y le dice lo que decide. El dinero queda retenido hasta entonces."],
  ["About your order. Your money stays held while the Helpr answers. We'll tell you what happens next.", "Sobre su pedido. Su dinero queda retenido mientras el Helpr responde. Le diremos qué pasa después."],
  ["Another order took the last spot that day, so nothing was charged and the hold on your card was released. Pick another day.", "Otro pedido tomó el último lugar de ese día, así que no se cobró nada y se liberó la retención de su tarjeta. Elija otro día."],
  ["Away mode ended, but you can't sell on Declutter right now, so your listings stay paused.", "El modo ausente terminó, pero ahora no puede vender en Declutter, así que sus anuncios siguen en pausa."],
  ["Away mode ended, but you have no pickup time saved. Add one, then put your listings back on sale.", "El modo ausente terminó, pero no tiene una hora de recogida guardada. Agregue una y vuelva a poner sus anuncios a la venta."],
  ["If you have it, tap \"I got it\" on the order in Shops. If not, report it there. Your money stays held until one of you says.", "Si ya lo tiene, toque \"Lo recibí\" en el pedido en Tiendas. Si no, repórtelo ahí. Su dinero queda retenido hasta que uno de ustedes avise."],
  ["Louisiana Helpr removed one of your Shops strikes.", "Louisiana Helpr le quitó una de sus faltas en Tiendas."],
  ["More sellers answered your Wanted posts today. See every offer in Buying. Each one has 48 hours to answer.", "Más vendedores respondieron hoy a sus publicaciones de Busco. Vea cada oferta en Compras. Tiene 48 horas para responder cada una."],
  ["No Helpr took the delivery of this order. The buyer picks it up at the shop instead.", "Ningún Helpr tomó la entrega de este pedido. El comprador lo recoge en la tienda."],
  ["Nobody has confirmed a paid handover for 60 days. The money is held until you decide it.", "Nadie ha confirmado una entrega pagada en 60 días. El dinero queda retenido hasta que usted decida."],
  // DBU-15: a free item or a trade: no money changed hands, so none is held.
  ["Nobody has confirmed this handover for 60 days, so our team decides how it ends. You can add your side on the order.", "Nadie ha confirmado esta entrega en 60 días, así que nuestro equipo decide cómo termina. Puede agregar su versión en el pedido."],
  ["Nobody has confirmed a free item or a trade for 60 days. No money changed hands. It waits for you to decide it.", "Nadie ha confirmado un artículo gratis o un intercambio en 60 días. No hubo dinero de por medio. Espera su decisión."],
  ["Declutter handover quiet 60 days", "Entrega de Declutter sin noticias 60 días"],
  ["A buyer reported that the seller didn't show, and the seller answered. No money changed hands. It waits for you to decide it.", "Un comprador reportó que el vendedor no se presentó, y el vendedor respondió. No hubo dinero de por medio. Espera su decisión."],
  ["A seller said the buyer missed a pickup again, and the buyer answered. No money changed hands. It waits for you to decide it.", "Un vendedor dijo que el comprador faltó otra vez a una recogida, y el comprador respondió. No hubo dinero de por medio. Espera su decisión."],
  ["Nobody has confirmed a paid Shops handover for 60 days. The money is held until you decide it: pay the shop or refund the buyer.", "Nadie ha confirmado una entrega pagada de Tiendas en 60 días. El dinero queda retenido hasta que usted decida: pagarle a la tienda o reembolsar al comprador."],
  ["Nobody has confirmed this handover for 60 days. The money stays held until our team decides. To tell our team your side, contact Louisiana Helpr support.", "Nadie ha confirmado esta entrega en 60 días. El dinero queda retenido hasta que nuestro equipo decida. Para contarle a nuestro equipo su versión, comuníquese con el soporte de Louisiana Helpr."],
  ["Nobody has confirmed this handover for 60 days. The money stays held until our team decides. You can add your side on the order.", "Nadie ha confirmado esta entrega en 60 días. El dinero queda retenido hasta que nuestro equipo decida. Puede agregar su versión en el pedido."],
  ["Something did not add up with the payment for this download, so nothing was charged and the hold on your card is released. Please try again.", "Algo no cuadró con el pago de esta descarga, así que no se cobró nada y se liberó la retención de su tarjeta. Por favor, inténtelo de nuevo."],
  ["Something did not add up with the payment for this order, so nothing was charged and the hold on your card is released. Please order again.", "Algo no cuadró con el pago de este pedido, así que no se cobró nada y se liberó la retención de su tarjeta. Por favor, haga el pedido de nuevo."],
  ["Take down what's left, book a Helpr for moving day, or have a Helpr haul away what didn't sell.", "Retire lo que queda, reserve un Helpr para el día de la mudanza o pida a un Helpr que se lleve lo que no se vendió."],
  ["The buyer added the address where you collect the item. It's on the sale.", "El comprador agregó la dirección donde usted recoge el artículo. Está en la venta."],
  ["The buyer paid, but their time was taken in the meantime. They will pick a new one.", "El comprador pagó, pero mientras tanto alguien tomó su hora. Elegirá una nueva."],
  ["The buyer picked up the item from your porch. A problem report is open, so our team decides before anyone is paid.", "El comprador recogió el artículo de su porche. Hay un reporte de problema abierto, así que nuestro equipo decide antes de que se le pague a alguien."],
  ["The buyer took back their refund request. Your payout goes ahead as usual.", "El comprador retiró su solicitud de reembolso. Su pago sigue como siempre."],
  ["The buyer withdrew their custom order request. There is nothing to do.", "El comprador retiró su solicitud de pedido personalizado. No tiene que hacer nada."],
  ["The buyer's refund request goes to Louisiana Helpr. We look at both sides and decide. Your payout waits until then.", "La solicitud de reembolso del comprador pasa a Louisiana Helpr. Revisamos las dos partes y decidimos. Su pago espera hasta entonces."],
  ["The card's billing address was not the address you typed for the sales tax, so nothing was charged and the hold on your card is released. Buy again and type the card's billing address.", "La dirección de facturación de la tarjeta no era la dirección que escribió para el impuesto sobre las ventas, así que no se cobró nada y se liberó la retención de su tarjeta. Compre de nuevo y escriba la dirección de facturación de la tarjeta."],
  ["The Helpr can't make it. You'll be told the new pickup time.", "El Helpr no puede ir. Le diremos la nueva hora de recogida."],
  ["The Helpr couldn't pick up your order from the shop. Louisiana Helpr will look at it and decide; you'll be told.", "El Helpr no pudo recoger su pedido en la tienda. Louisiana Helpr lo revisará y decidirá; le avisaremos."],
  ["The Helpr left your order at the drop-off address. Tap \"I got it\", or report a problem within 24 hours.", "El Helpr dejó su pedido en la dirección de entrega. Toque \"Lo recibí\" o reporte un problema dentro de 24 horas."],
  ["The Helpr picked up the order. You're paid when the buyer has it.", "El Helpr recogió el pedido. Se le paga cuando el comprador lo tenga."],
  ["The Helpr picked up your order. They leave it at your door with a photo; tap \"I got it\" when you have it.", "El Helpr recogió su pedido. Lo deja en su puerta con una foto; toque \"Lo recibí\" cuando lo tenga."],
  ["The Helpr says you weren't there to hand over the order. Louisiana Helpr will look at it and decide; the money waits until then.", "El Helpr dice que usted no estaba para entregar el pedido. Louisiana Helpr lo revisará y decidirá; el dinero espera hasta entonces."],
  ["The items you asked for are no longer available. Nothing was charged.", "Los artículos que pidió ya no están disponibles. No se cobró nada."],
  ["The other side of a reported Declutter problem added their side. It is in the problem case.", "La otra parte de un problema reportado en Declutter agregó su versión. Está en el caso del problema."],
  ["The seller didn't agree to a refund. If you still think something is wrong, report a problem within 24 hours and our team decides.", "El vendedor no aceptó un reembolso. Si todavía cree que algo está mal, reporte un problema dentro de 24 horas y nuestro equipo decide."],
  // FTU-1174 (20261212190100): the same notice names the order's button, "Ask us to decide" (drf.askUs).
  ["The seller didn't agree to a refund. If you still think something is wrong, tap Ask us to decide on your order within 24 hours.", "El vendedor no aceptó un reembolso. Si todavía cree que algo está mal, toque Pedirnos que decidamos en su pedido dentro de 24 horas."],
  ["The seller handed a delivery to the Helpr 2 hours ago and the Helpr hasn't tapped Picked up. No strike was given.", "El vendedor le entregó un artículo al Helpr hace 2 horas y el Helpr no ha tocado Recogido. No se dio ninguna falta."],
  ["The seller said no to your bundle request this time. Nothing was charged.", "El vendedor dijo que no a su solicitud de paquete esta vez. No se cobró nada."],
  ["The seller wants to accept your bundle request. Save a card in Declutter so they can; it is charged only when you check out.", "El vendedor quiere aceptar su solicitud de paquete. Guarde una tarjeta en Declutter para que pueda hacerlo; solo se cobra cuando usted paga."],
  ["This free pickup was cancelled. Nothing was charged.", "Esta recogida gratis se canceló. No se cobró nada."],
  ["This order had already closed when your payment went through, so nothing was charged and the hold on your card is released.", "Este pedido ya estaba cerrado cuando su pago se procesó, así que no se cobró nada y se liberó la retención de su tarjeta."],
  ["This preorder can't go through, so nothing was charged and the hold on your card is released.", "Este pedido anticipado no puede seguir, así que no se cobró nada y se liberó la retención de su tarjeta."],
  ["This preorder filled up or closed while you were paying, so nothing was charged and the hold on your card is released.", "Este pedido anticipado se llenó o se cerró mientras usted pagaba, así que no se cobró nada y se liberó la retención de su tarjeta."],
  ["This shop is no longer on Louisiana Helpr, so your order is cancelled. Nothing was charged and the hold on your card is released.", "Esta tienda ya no está en Louisiana Helpr, así que su pedido se canceló. No se cobró nada y se liberó la retención de su tarjeta."],
  ["We checked your Louisiana Secretary of State number. Your shop now shows Registered business.", "Verificamos su número de la Secretaría de Estado de Luisiana. Su tienda ahora muestra Negocio registrado."],
  ["We couldn't find that number on the Louisiana Secretary of State site. Check it on My shop.", "No encontramos ese número en el sitio de la Secretaría de Estado de Luisiana. Revíselo en Mi tienda."],
  ["We looked at both sides. The seller keeps the payment, and the sale is final.", "Revisamos las dos partes. El vendedor se queda con el pago y la venta es final."],
  ["We looked at both sides. You keep the payment; we send it to your payout account.", "Revisamos las dos partes. Usted se queda con el pago; lo enviamos a su cuenta de pagos."],
  ["When the buyer gives the item back, tap \"I got it back\" and the refund is sent. If you don't confirm within 3 days, our team decides.", "Cuando el comprador le devuelva el artículo, toque \"Ya lo tengo de vuelta\" y se envía el reembolso. Si no lo confirma dentro de 3 días, nuestro equipo decide."],
  ["When you have the item back, tap \"I got it back\" and the refund is sent. If you don't confirm in time, our team decides.", "Cuando tenga el artículo de vuelta, toque \"Ya lo tengo de vuelta\" y se envía el reembolso. Si no lo confirma a tiempo, nuestro equipo decide."],
  ["You already paid the one-time account setup fee, so this order's page should not have included it. Nothing was charged and the hold on your card is released. Order again and the fee will not be on it.", "Usted ya pagó el cargo único de inicio de la cuenta, así que la página de este pedido no debía incluirlo. No se cobró nada y se liberó la retención de su tarjeta. Haga el pedido de nuevo y el cargo no aparecerá."],
  ["You already paid the one-time account setup fee, so this page should not have included it. Nothing was charged and the hold on your card is released. Buy again and the fee will not be on it.", "Usted ya pagó el cargo único de inicio de la cuenta, así que esta página no debía incluirlo. No se cobró nada y se liberó la retención de su tarjeta. Compre de nuevo y el cargo no aparecerá."],
  ["You cancelled after the shop's cancel-for-a-refund time, so nothing is refunded and the shop is paid.", "Usted canceló después del plazo de la tienda para cancelar con reembolso, así que no se reembolsa nada y se le paga a la tienda."],
  // Lane ml-sho-04 (12-16, 20261217023142): a changed custom price (SHO-330).
  ["Your custom order has a new price", "Su pedido personalizado tiene un precio nuevo"],
  ["{name} changed the price to {amount} for your custom order, ready from {day}. It stands for 7 days.", "{name} cambió el precio a {amount} por su pedido personalizado, listo desde el {day}. Vale por 7 días."],
  ["{name} changed the price to {amount} for your custom order. It stands for 7 days.", "{name} cambió el precio a {amount} por su pedido personalizado. Vale por 7 días."],
  // Lane ml-sho-04 (12-16, 20261217022201): custom request endings (SHO-335).
  ["Your price for a custom request ended without an order. There is nothing to do.", "Su precio para una solicitud personalizada venció sin un pedido. No tiene que hacer nada."],
  ["{name} stopped taking custom orders, so your request closed. Nothing was charged.", "{name} dejó de aceptar pedidos personalizados, así que su solicitud se cerró. No se cobró nada."],
  // Lane ml-sho-04 (12-16, 20261217014349): the cancel and hand-refund notices' new words (SHO-309/310/314/318).
  // SHO-321, SHO-263, SHO-300, SHO-364 (owner, 2026-12-22): the delivery fee back, the 24 h payday, the 48 h no-show answer.
  ["The shop says you missed your appointment", "La tienda dice que usted faltó a su cita"],
  ["The shop says you missed your delivery", "La tienda dice que usted no estuvo para su entrega"],
  ["The shop says you missed your pickup", "La tienda dice que usted no recogió su pedido"],
  ["No-show reported", "Ausencia reportada"],
  // SHO-284 (owner, 2026-12-22): the notices with a deadline are emailed, so the email is in Spanish too.
  ["The shop says you have your order", "La tienda dice que usted ya tiene su pedido"],
  ["Pickup problem reported", "Problema de recogida reportado"],
  ["Delivery problem reported", "Problema de entrega reportado"],
  ["Problem reported", "Problema reportado"],
  ["The buyer says something is wrong with the order for {day}. Louisiana Helpr will look at it before anyone is paid.", "El comprador dice que algo está mal con el pedido del {day}. Louisiana Helpr lo revisará antes de pagarle a nadie."],
  ["The buyer says they did not get the order for {day}. Louisiana Helpr will look at it before anyone is paid.", "El comprador dice que no recibió el pedido del {day}. Louisiana Helpr lo revisará antes de pagarle a nadie."],
  ["Enjoy your order", "Disfrute su pedido"],
  ["The shop says the work is done", "La tienda dice que el trabajo está hecho"],
  ['The shop marked your order for {day} as done. If it is, tap "It\'s done". If something\'s wrong, tap "Something\'s wrong" by {fulltime}; after that the shop is paid.', 'La tienda marcó su pedido para el {day} como hecho. Si es así, toque "Ya está hecho". Si algo está mal, toque "Algo está mal" antes del {fulltime}; después de eso, se le paga a la tienda.'],
  ['The shop marked your order for {day} as delivered. If you have it, tap "I got it". If you didn\'t get it, tap "I didn\'t get it" by {fulltime}; after that the shop is paid.', 'La tienda marcó su pedido para el {day} como entregado a domicilio. Si ya lo tiene, toque "Lo recibí". Si no lo recibió, toque "No lo recibí" antes del {fulltime}; después de eso, se le paga a la tienda.'],
  ['The shop marked your order for {day} as handed over. If you have it, tap "I got it". If you didn\'t get it, tap "I didn\'t get it" by {fulltime}; after that the shop is paid.', 'La tienda marcó su pedido para el {day} como entregado. Si ya lo tiene, toque "Lo recibí". Si no lo recibió, toque "No lo recibí" antes del {fulltime}; después de eso, se le paga a la tienda.'],
  ['This is about your order for {day}. If you were there, tap "I was there" on the order by {fulltime}, and our team looks at it. If we don\'t hear from you by then, nothing is refunded, the shop is paid, and you get a Shops strike.', 'Es sobre su pedido para el {day}. Si sí estuvo, toque "Sí estuve ahí" en el pedido antes del {fulltime}, y nuestro equipo lo revisa. Si no sabemos de usted para entonces, no se reembolsa nada, a la tienda se le paga y usted recibe una falta en Shops.'],
  ["We asked the buyer about your order for {day}. If they don't answer by {fulltime}, you are paid for it. If they say they were there, our team looks at it first.", "Le preguntamos al comprador sobre su pedido para el {day}. Si no responde antes del {fulltime}, a usted se le paga. Si dice que sí estuvo, nuestro equipo lo revisa primero."],
  ["The buyer didn't answer in 48 hours, so you are paid for the order ({amount}).", "El comprador no respondió en 48 horas, así que a usted se le paga el pedido ({amount})."],
  ["The buyer says they were there for the order for {day}. Louisiana Helpr will look at it before anyone is paid.", "El comprador dice que sí estuvo para el pedido del {day}. Louisiana Helpr lo revisará antes de pagarle a nadie."],
  ["You cancelled after the shop's cancel-for-a-refund time, so the shop is paid for the items. The {amount} you paid for delivery is coming back to you, since no trip was made.", "Usted canceló después del plazo de la tienda para cancelar con reembolso, así que a la tienda se le pagan los artículos. Le devolvemos los {amount} de la entrega, porque no se hizo el viaje."],
  ["The buyer cancelled the order for {day} after your refund time, so you are paid for it ({amount}). You don't need to hand it over. What the buyer paid for delivery went back to them, since you hadn't driven yet.", "El comprador canceló el pedido para el {day} después de su plazo de reembolso, así que se le paga ({amount}). No tiene que entregarlo. El costo de su entrega se le devolvió al comprador, porque usted todavía no había salido."],
  ['The work is done. If something is wrong, tap "Something\'s wrong" on the order within 24 hours; after that the shop is paid. Thank you for buying local.', 'El trabajo está hecho. Si algo está mal, toque "Algo está mal" en el pedido dentro de 24 horas; después se le paga a la tienda. Gracias por comprar local.'],
  ['The delivery is done. If something is wrong, tap "Something\'s wrong" on the order within 24 hours; after that the shop is paid. Thank you for buying local.', 'La entrega está hecha. Si algo está mal, toque "Algo está mal" en el pedido dentro de 24 horas; después se le paga a la tienda. Gracias por comprar local.'],
  ['The pickup is done. If something is wrong, tap "Something\'s wrong" on the order within 24 hours; after that the shop is paid. Thank you for buying local.', 'La recogida está hecha. Si algo está mal, toque "Algo está mal" en el pedido dentro de 24 horas; después se le paga a la tienda. Gracias por comprar local.'],
  ["{amount} is owed to you ({amount2} card cost you owed was taken out). We send it to your payout account shortly.", "Se le deben {amount} (se descontaron {amount2} del costo de tarjeta que usted debía). Se los enviamos a su cuenta de pagos en breve."],
  ["{amount} is owed to you (the one-time {amount2} setup fee was taken out). We send it to your payout account shortly.", "Se le deben {amount} (se descontó el costo único de configuración de {amount2}). Se los enviamos a su cuenta de pagos en breve."],
  ["{amount} is owed to you. We send it in 24 hours, once the buyer's time to report a problem is over.", "Se le deben {amount}. Se los enviamos en 24 horas, cuando termine el tiempo del comprador para reportar un problema."],
  ["{amount} is owed to you ({amount2} card cost you owed and the one-time {amount3} setup fee were taken out). We send it to your payout account shortly.", "Se le deben {amount} (se descontaron {amount2} del costo de tarjeta que usted debía y el costo único de configuración de {amount3}). Se los enviamos a su cuenta de pagos en breve."],
  ["{amount} is owed to you ({amount2} card cost you owed and the one-time {amount3} setup fee were taken out). We send it in 24 hours, once the buyer's time to report a problem is over.", "Se le deben {amount} (se descontaron {amount2} del costo de tarjeta que usted debía y el costo único de configuración de {amount3}). Se los enviamos en 24 horas, cuando termine el tiempo del comprador para reportar un problema."],
  ["{amount} is owed to you ({amount2} card cost you owed was taken out). We send it in 24 hours, once the buyer's time to report a problem is over.", "Se le deben {amount} (se descontaron {amount2} del costo de tarjeta que usted debía). Se los enviamos en 24 horas, cuando termine el tiempo del comprador para reportar un problema."],
  ["{amount} is owed to you (the one-time {amount2} setup fee was taken out). We send it in 24 hours, once the buyer's time to report a problem is over.", "Se le deben {amount} (se descontó el costo único de configuración de {amount2}). Se los enviamos en 24 horas, cuando termine el tiempo del comprador para reportar un problema."],
  ["The shop says you did not pick up your order for {day}. A missed pickup counts as a late cancel: nothing is refunded and the shop is paid. You didn't answer in 48 hours, so it is final. If you did pick it up, contact Louisiana Helpr support.", "La tienda dice que usted no recogió su pedido para el {day}. No recogerlo cuenta como una cancelación tardía: no se reembolsa nada y a la tienda se le paga. No respondió en 48 horas, así que es definitivo. Si sí lo recogió, contacte a soporte de Louisiana Helpr."],
  ["The shop says you weren't there for the delivery of your order for {day}. A missed delivery counts as a late cancel: nothing is refunded and the shop is paid. You didn't answer in 48 hours, so it is final. If you were there, contact Louisiana Helpr support.", "La tienda dice que usted no estuvo para la entrega de su pedido para el {day}. No estar para la entrega cuenta como una cancelación tardía: no se reembolsa nada y a la tienda se le paga. No respondió en 48 horas, así que es definitivo. Si sí estuvo, contacte a soporte de Louisiana Helpr."],
  ["The shop says you weren't there for your order on {day}. A missed appointment counts as a late cancel: nothing is refunded and the shop is paid. You didn't answer in 48 hours, so it is final. If you were there, contact Louisiana Helpr support.", "La tienda dice que usted no estaba para su pedido del {day}. Faltar a una cita cuenta como una cancelación tarde: no se devuelve nada y a la tienda se le paga. No respondió en 48 horas, así que es definitivo. Si usted sí estaba, comuníquese con el soporte de Louisiana Helpr."],
  ["You cancelled after the shop's cancel-for-a-refund time, so the order isn't refunded and the shop is paid for it. Your delivery money is coming back separately.", "Usted canceló después del plazo de la tienda para cancelar con reembolso, así que el pedido no se reembolsa y se le paga a la tienda. El dinero de la entrega le vuelve por separado."],
  ["The buyer cancelled the order for {day} inside your refund time. Don't make it; the items went back into your stock.", "El comprador canceló el pedido para el {day} dentro de su plazo de reembolso. No lo prepare; los artículos volvieron a su inventario."],
  ["The buyer cancelled the order for {day} after your refund time, so you are paid for it ({amount}). You don't need to hand it over.", "El comprador canceló el pedido para el {day} después de su plazo de reembolso, así que se le paga ({amount}). No tiene que entregarlo."],
  ["{amount} is on its way back to your card. A small card processing cost isn't refunded. Card refunds usually show up in 5 to 10 business days.", "{amount} van de regreso a su tarjeta. No se reembolsa un pequeño costo de procesamiento de la tarjeta. Las devoluciones a la tarjeta suelen verse en 5 a 10 días hábiles."],
  ["Louisiana Helpr refunded {amount} of your order from {name}. Card refunds usually show up in 5 to 10 business days.", "Louisiana Helpr le reembolsó {amount} de su pedido de {name}. Las devoluciones a la tarjeta suelen verse en 5 a 10 días hábiles."],
  ["You cancelled an accepted order. The buyer gets everything back, the card processing cost comes out of your next payout, and it counts as a Shops strike.", "Usted canceló un pedido aceptado. Al comprador se le devuelve todo, el costo de procesar la tarjeta sale de su próximo pago y cuenta como una falta en Tiendas."],
  ["Your buyer chose Helpr delivery. We're finding a Helpr; you'll be told the pickup time.", "Su comprador eligió entrega con Helpr. Estamos buscando un Helpr; le diremos la hora de recogida."],
  ["Your card could not be charged for this order, so it is cancelled. Nothing was charged, and any hold on your card is released.", "No se pudo cobrar a su tarjeta por este pedido, así que se canceló. No se cobró nada y se liberó cualquier retención de su tarjeta."],
  ["Your free item is set. Next: choose when to pick it up. Nothing was charged.", "Su artículo gratis está apartado. Siguiente: elija cuándo recogerlo. No se cobró nada."],
  ["Your Helpr can't make it. Your delivery is back up for another Helpr.", "Su Helpr no puede ir. Su entrega está disponible de nuevo para otro Helpr."],
  ["Your payment came through after your delivery time was given to someone else. Pick a new time from the seller's open times.", "Su pago se procesó después de que su hora de entrega se le dio a otra persona. Elija una nueva hora entre las horas libres del vendedor."],
  ["Your refund request goes to Louisiana Helpr. We look at both sides and decide. The seller isn't paid until then.", "Su solicitud de reembolso pasa a Louisiana Helpr. Revisamos las dos partes y decidimos. Al vendedor no se le paga hasta entonces."],
  ["Your sale ended. Prices are back.", "Su rebaja terminó. Los precios volvieron a la normalidad."],
  ["Your trade pickup is set. Next: choose when to pick it up. No money changes hands.", "La recogida de su intercambio está fijada. Siguiente: elija cuándo recogerlo. No se paga dinero."],
  // DEC-437: the Wanted poster's match alert (declutter_wanted_record_match), including the price-drop replay.
  ["A match for what you want", "Algo que coincide con lo que busca"],
  ['"{q}" dropped to {amount} near you.', '"{q}" bajó a {amount} cerca de usted.'],
  ['"{q}" is free near you now.', '"{q}" ahora está gratis cerca de usted.'],
  ['"{q}" is free near you.', '"{q}" está gratis cerca de usted.'],
  ['"{q}" was just listed near you for {amount}.', '"{q}" se acaba de publicar cerca de usted por {amount}.'],
  // JOB-182 / FTU-0200 (fix queue 1203 Q4-58): a saved Helpr's new openings (saved-helper-availability-push).
  ["{name} updated availability", "{name} actualizó su disponibilidad"],
  ["{name} has new openings. Tap to offer them a job.", "{name} tiene horarios libres. Toque para ofrecerle un trabajo."],
];

const MONTHS: Record<string, string> = {
  Jan: "ene", Feb: "feb", Mar: "mar", Apr: "abr", May: "may", Jun: "jun",
  Jul: "jul", Aug: "ago", Sep: "sept", Oct: "oct", Nov: "nov", Dec: "dic",
};
const DAYS: Record<string, string> = { Mon: "lun", Tue: "mar", Wed: "mié", Thu: "jue", Fri: "vie", Sat: "sáb", Sun: "dom" };
const FULL_DAYS: Record<string, string> = {
  Monday: "lunes", Tuesday: "martes", Wednesday: "miércoles", Thursday: "jueves", Friday: "viernes", Saturday: "sábado", Sunday: "domingo",
};
const DATE_RE = "(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),? (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \\d{1,2}";
// SHO-191 (12-03): a Shops ready date as Postgres writes it, to_char(d, 'FMMonth FMDD'): "December 10" -> "10 de diciembre".
const FULL_MONTHS: Record<string, string> = {
  January: "enero", February: "febrero", March: "marzo", April: "abril", May: "mayo", June: "junio",
  July: "julio", August: "agosto", September: "septiembre", October: "octubre", November: "noviembre", December: "diciembre",
};
// Written out, not Object.keys(FULL_MONTHS).join("|"): a call at module scope is a side effect to the bundler, and the
// app's Spanish bundle (src/lib/i18n/es.ts re-exports noticeInSpanish) then had to fetch signed-in-deep and its whole
// closure first, +1.4 KB gz on every route (Q178, 12-03 train).
const DAY_RE = "(?:January|February|March|April|May|June|July|August|September|October|November|December) \\d{1,2}";

const TOKEN_RE: Record<string, string> = {
  name: "(.+?)", name2: "(.+?)", q: "(.+)", q2: "(.+)", place: "(.+?)", any: "(.+?)", cat: "([a-z_]+)",
  amount: "(\\$[\\d,]+(?:\\.\\d{2})?)", amount2: "(\\$[\\d,]+(?:\\.\\d{2})?)",
  amount3: "(\\$[\\d,]+(?:\\.\\d{2})?)", amount4: "(\\$[\\d,]+(?:\\.\\d{2})?)",
  date: `(${DATE_RE})`, day: `(${DAY_RE})`, day2: `(${DAY_RE})`, time: "(\\d{1,2}:\\d{2} [AP]M)", n: "(\\d+)",
  ref: "([0-9a-f]{8})",
  // SHO-489: what a Shops order is of, the optional one-time setup fee words, and the sentence that says what happens next.
  what: "((?:\\d+ × )?\"[^…]+?\"(?: and \\d+ more)?)",
  fee: "(|, including the one-time \\$[\\d,.]+ account setup fee \\(charged once per account\\))",
  next: "((?:The shop brings it to you\\. |A Helpr brings it to you\\. )?Open Shops > Orders (?:to see where to pick it up|for the details|to follow it)\\.)",
  fulltime: "((?:Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day, [A-Z][a-z]+ \\d{1,2} at \\d{1,2}:\\d{2} [AP]M)",
  fulltime2: "((?:Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day, [A-Z][a-z]+ \\d{1,2} at \\d{1,2}:\\d{2} [AP]M)",
  // Q5-31 review: the listing-rounds sweep's day, to_char(d, 'FMDay, Mon FMDD'): "Saturday, Dec 12" -> "sábado 12 dic".
  longdate: "((?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \\d{1,2})",

  // MNO-14: a day, a time or a fixed phrase (whenInSpanish), and a day with its year.
  when: "(.+?)", longday: "([A-Z][a-z]+ \\d{1,2}, \\d{4})",
  // Q4-08 review: a deadline's weekday ("Thu", re-written "jue") and a second clock time in one notice.
  wd: `(${Object.keys(DAYS).join("|")})`, time2: "(\\d{1,2}:\\d{2} [AP]M)",
  // Q3-22 review (FTU-0813): a porch window as declutter_pickup_when writes it, "Sat 12/5, 3–5 PM" or "Sat 12/5, 3:00 PM".
  win: "((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) \\d{1,2}/\\d{1,2}, \\d{1,2}(?::\\d{2})?(?: [AP]M)?(?:–\\d{1,2}(?::\\d{2})?)? [AP]M)",
};

/** "Fri, Nov 6" / "Mon Nov 9" -> "vie 6 nov". */
function dateInSpanish(d: string): string {
  const m = d.match(/^(\w{3}),? (\w{3}) (\d{1,2})$/);
  return m ? `${DAYS[m[1]] ?? m[1]} ${m[3]} ${MONTHS[m[2]] ?? m[2]}` : d;
}

/** "December 10" -> "10 de diciembre". */
function dayInSpanish(d: string): string {
  const m = d.match(/^(\w+) (\d{1,2})$/);
  return m && FULL_MONTHS[m[1]] ? `${m[2]} de ${FULL_MONTHS[m[1]]}` : d;
}

/** SHO-489: the shared pieces of the Shops order notices ({what}, {fee}, {next}, {fulltime}). */
function shopPieceInSpanish(tok: string, v: string): string {
  if (tok === "what") return v.replace(/ and (\d+) more$/, " y $1 más").replace(/^"Shops order"$/, "Tiendas");
  if (tok === "fee") {
    return v.replace(/^, including the one-time (\S+) .*$/, ", incluida la tarifa única de configuración de la cuenta de $1 (se cobra una sola vez por cuenta)");
  }
  if (tok === "fulltime" || tok === "fulltime2") {
    const m = v.match(/^(\w+), (\w+ \d{1,2}) at (.+)$/);
    return m ? `${FULL_DAYS[m[1]] ?? m[1]} ${dayInSpanish(m[2])} a las ${m[3]}` : v;
  }
  return v
    .replace("The shop brings it to you.", "La tienda se lo lleva.")
    .replace("A Helpr brings it to you.", "Un Helpr se lo lleva.")
    .replace("Open Shops > Orders to see where to pick it up.", "Abra Tiendas > Pedidos para ver dónde recogerlo.")
    .replace("Open Shops > Orders for the details.", "Abra Tiendas > Pedidos para ver los detalles.")
    .replace("Open Shops > Orders to follow it.", "Abra Tiendas > Pedidos para seguirlo.");
}

/** The words the server writes in a person's place when it has no name to show (b1d's seller notices, scrubbed members). */
const NAME_WORDS: Record<string, string> = {
  "the buyer": "el comprador",
  "a buyer": "un comprador",
  "someone": "alguien",
  "the person who posted it": "la persona que lo publicó",
  "a former member": "un exmiembro",
  "the seller": "el vendedor",
  "the shop": "la tienda", // SHO-489: a Shops notice whose shop has no name to show
  "your helpr": "su Helpr", // Q4-08 review: the confirm notices' fallback when the Helpr has no name to show
  // MNO-14: the other fallbacks the server writes.
  "a helpr": "un Helpr", "the helpr": "el Helpr", "a helpr you picked": "un Helpr que eligió", "the helpr doing it": "el Helpr que lo hace",
  "a crew member": "una persona del equipo", "your friend": "su amigo", "a neighbor": "alguien cerca", "the other person": "la otra persona",
};

type Compiled = { re: RegExp; tokens: string[]; spanish: string };
let compiled: Compiled[] | null = null;
let shopCompiled: Compiled[] | null = null;
let sentences: Compiled[] | null = null;
let messages: Compiled[] | null = null;
function compile(): Compiled[] {
  compiled ??= compileShapes(NOTICE_SHAPES);
  return compiled;
}
function compileShapes(shapes: readonly Shape[]): Compiled[] {
  return shapes.map(([english, spanish]) => {
    const tokens: string[] = [];
    const body = english
      .split(/(\{[a-z0-9]+\})/)
      .map((part) => {
        const tok = part.match(/^\{([a-z0-9]+)\}$/)?.[1];
        const value = tok && (TOKEN_RE[tok] ?? SHOP_TOKEN_RE[tok]);
        if (tok && value) {
          tokens.push(tok);
          return value;
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join("");
    return { re: new RegExp(`^${body}$`), tokens, spanish };
  });
}

/** MNO-14: "December 10, 2026" / "Dec 10, 2026" -> "10 de diciembre de 2026" / "10 dic 2026". */
function longDayInSpanish(d: string): string {
  const m = d.match(/^(\w+) (\d{1,2}), (\d{4})$/);
  if (!m) return d;
  return FULL_MONTHS[m[1]] && m[1] !== "May" ? `${m[2]} de ${FULL_MONTHS[m[1]]} de ${m[3]}` : `${m[2]} ${MONTHS[m[1]] ?? m[1]} ${m[3]}`;
}

/**
 * Round 4: "We refunded $X …" / "We released the $X hold …" (_shared/refundNotice.ts refundNoticeCopy). That one notice is
 * put together from optional pieces (the job, the card, why, what was kept, the caller's own sentence), so it can't be a
 * whole-text shape: each piece is read off the front of the text in turn. One unknown piece and the whole notice stays
 * English, so nobody reads half of each. Guard: src/test/refundNoticeInSpanish.test.ts.
 */
const REFUND_HEADS: readonly (readonly [RegExp, string])[] = [
  [/^We refunded (\$[\d,.]+)(?: for "(.+)")? to (.+?) \(refund reference (\S+)\)\./, "Le reembolsamos $1{what} a {to} (referencia del reembolso: $4)."],
  [/^We released the (\$[\d,.]+) hold(?: for "(.+)")? on (.+?) \(reference (\S+)\)\. You were not charged that amount; your bank usually removes the hold within 5-10 business days\./,
    "Liberamos la retención de $1{what} en {to} (referencia: $4). No se le cobró esa cantidad; su banco suele quitar la retención en 5 a 10 días hábiles."],
];
/** The sentences that may follow, in any order. $1 $2 are carried over; a visit's date and the kept parts are re-written. */
const REFUND_TAILS: readonly (readonly [RegExp, string])[] = [
  [/^ It usually shows on your statement within 5-10 business days\./, " Suele aparecer en su estado de cuenta en 5 a 10 días hábiles."],
  [/^ This was a second payment for a job that was already paid for \(or already closed\), so it went back in full\./, " Era un segundo pago por un trabajo que ya estaba pagado (o ya cerrado), así que se lo devolvimos completo."],
  [/^ This refund doesn't include the part of the payment the dispute decision gave the Helpr\./, " Este reembolso no incluye la parte del pago que la decisión de la disputa le dio al Helpr."],
  [/^ The other (\$[\d,.]+) of your payment was not part of this refund\. Contact support if you expected it back\./, " Los otros $1 de su pago no son parte de este reembolso. Comuníquese con soporte si esperaba que se los devolvieran."],
  [/^ The dispute on "(.+)" was resolved in your favor\./, ' La disputa sobre "$1" se resolvió a su favor.'],
  [/^ The dispute on "(.+)" is settled\./, ' La disputa sobre "$1" se resolvió.'],
  [/^ The refund you and your Helpr agreed on "(.+)" is settled\./, ' El reembolso que usted y su Helpr acordaron por "$1" ya está hecho.'],
  [/^ The Helpr was at fault, so all of your payment for the job comes back to you\./, " La culpa fue del Helpr, así que recibe de vuelta todo lo que pagó por el trabajo."],
  [/^ The Helpr was at fault\./, " La culpa fue del Helpr."],
  [/^ (?:The )?(\$[\d,.]+) (?:is also|your gift card paid is) back as a gift you can use on another job\./, " Los $1 de su tarjeta de regalo volvieron como un regalo que puede usar en otro trabajo."],
  [/^ Tap to read our decision\./, " Toque para leer nuestra decisión."],
  [/^ We couldn't book your Helpr, so you got every cent back\. Sorry about that!/, " No pudimos reservar a su Helpr, así que le devolvimos hasta el último centavo. ¡Lo sentimos!"],
  [/^ This payment for the rest of your custom order was not needed, so all of it comes back\./, " Este pago por el resto de su pedido personalizado no hacía falta, así que se lo devolvimos completo."],
  [/^ The visit(?: on ([^."]+?))? was already paid, so we refunded the second payment in full\./, " La visita{on} ya estaba pagada, así que le devolvimos completo el segundo pago."],
  [/^ The visit(?: on ([^."]+?))? couldn't be booked, so we refunded what you paid for it(?: in full)?\./, " No se pudo reservar la visita{on}, así que le devolvimos lo que pagó por ella."],
  [/^ The visit on ([^."]+?) wasn't booked because the series ended or the date changed hands after it was paid\./, " La visita{on} no se reservó porque la serie terminó o la fecha pasó a otra persona después del pago."],
  [/^ The visit on ([^."]+?) wasn't booked because the series ended after it was charged\./, " La visita{on} no se reservó porque la serie terminó después del cobro."],
  [/^ The visit on ([^."]+?) wasn't booked because the date changed hands after it was charged\./, " La visita{on} no se reservó porque la fecha pasó a otra persona después del cobro."],
  // An admin's own words stay as written; the reason ends the notice, or the gift sentence follows it.
  [/^ Reason: (.+?)\.(?=$| The \$[\d,.]+ your gift card paid )/, " Motivo: $1."],
  // The unfilled crew spots, or a crew dispute decision, with the card's part and the gift card's part.
  [/^ "(.+)" was finished by fewer Helprs than you paid for, so for the unfilled spots (?=\$)/, ' Menos Helprs de los que pagó terminaron "$1", así que por los lugares sin llenar '],
  [/^ Following the dispute decision on "(.+)", (?=\$)/, ' Según la decisión de la disputa sobre "$1", '],
  [/^(\$[\d,.]+) is being refunded to your card/, "se reembolsan $1 a su tarjeta"],
  [/^(\$[\d,.]+) is back on your gift card balance/, "$1 vuelven al saldo de su tarjeta de regalo"],
  [/^ and (?=\$)/, " y "],
  [/^, including that share of the tax/, ", incluida esa parte del impuesto"],
  [/^\.(?= |$)/, "."],
];
const REFUND_KEPT: readonly (readonly [RegExp, string])[] = [
  [/^(\$[\d,.]+) for your Helpr's time/, "$1 por el tiempo de su Helpr"],
  [/^(\$[\d,.]+) for the crew spots you closed close to the start/, "$1 por los lugares del equipo que cerró poco antes del comienzo"],
  [/^the one-time (\$[\d,.]+) account setup fee, which is paid once and never refunded/, "el cargo único de $1 por configurar la cuenta, que se paga una sola vez y nunca se reembolsa"],
  [/^the one-time (\$[\d,.]+) account setup fee, which is paid once: your next job won't charge it again/, "el cargo único de $1 por configurar la cuenta, que se paga una sola vez: su próximo trabajo no lo volverá a cobrar"],
  [/^the rest of what you paid, the Helpr's pay you agreed to/, "el resto de lo que pagó, que es el pago del Helpr que usted aceptó"],
  [/^the Helpr's share you agreed to/, "la parte del Helpr que usted aceptó"],
  [/^the Helpr's share under the dispute decision/, "la parte del Helpr según la decisión de la disputa"],
  [/^(?:, and | and )/, " y "],
  [/^, /, ", "],
];

/** "your Visa ending in 4242" -> "su Visa que termina en 4242", "Apple Pay (card ending in 4242)" -> "Apple Pay (tarjeta …)". */
function paidWithInSpanish(to: string): string {
  return to
    .replace("your original payment method", "su método de pago original")
    .replace("your Link account", "su cuenta de Link")
    .replace("your bank account", "su cuenta bancaria")
    .replace(/^your /, "su ")
    .replace(/(^su |\()card\b/, "$1tarjeta")
    .replace(" ending in ", " que termina en ");
}

/** A refund notice's visit day: "Fri Dec 25", or the row's own "2026-12-25" (settleRecurringVisitCheckout). */
function visitDayInSpanish(d: string): string {
  const iso = d.match(/^\d{4}-(\d\d)-(\d\d)$/);
  return iso ? `${Number(iso[2])} ${Object.values(MONTHS)[Number(iso[1]) - 1] ?? iso[1]}` : dateInSpanish(d);
}

/** Reads known pieces off the front of `text` until nothing is left; null as soon as one is unknown. */
function piecesInSpanish(text: string, pieces: readonly (readonly [RegExp, string])[]): string | null {
  let rest = text;
  let out = "";
  while (rest) {
    // What was kept: its own list of parts, up to the full stop that ends the sentence ("$12.50" has one inside).
    const kept = pieces === REFUND_TAILS ? rest.match(/^ This refund doesn't include (.+?)\.(?= |$)/) : null;
    const parts = kept ? piecesInSpanish(kept[1], REFUND_KEPT) : null;
    if (kept && parts) {
      out += ` Este reembolso no incluye ${parts}.`;
      rest = rest.slice(kept[0].length);
      continue;
    }
    const hit = pieces.find(([re]) => re.test(rest));
    const m = hit && rest.match(hit[0]);
    if (!hit || !m) return null;
    const on = m[1] ? ` del ${m[1].split(", ").map(visitDayInSpanish).join(", ")}` : "";
    out += hit[1].replace(/\{on\}|\$1/g, (t) => (t === "$1" ? m[1] : on));
    rest = rest.slice(m[0].length);
  }
  return out;
}

function refundNoticeInSpanish(text: string): string | null {
  for (const [re, spanish] of REFUND_HEADS) {
    const m = text.match(re);
    if (!m) continue;
    const tail = piecesInSpanish(text.slice(m[0].length), REFUND_TAILS);
    if (tail === null) return null;
    return spanish.replace(/\{what\}|\{to\}|\$1|\$4/g, (t) =>
      t === "$1" ? m[1] : t === "$4" ? m[4] : t === "{to}" ? paidWithInSpanish(m[3]) : m[2] ? ` por "${m[2]}"` : "") + tail;
  }
  return null;
}

/** A server-written notice's title or message in Spanish, or the English unchanged when no known shape matches. */
export function noticeInSpanish(text: string, isMessage = false): string {
  if (!text) return text;
  // First: a message alert carries the sender's own words. "Did you get your item?" from a seller is theirs, never
  // re-written as one of the app's notices (messageAlert.ts says which alerts are a person's).
  messages ??= compileShapes(MESSAGE_SHAPES);
  const chat = matchShape(text, messages);
  if (chat !== null || isMessage) return chat ?? text;
  const refund = refundNoticeInSpanish(text);
  if (refund !== null) return refund;
  const whole = matchShape(text, compile());
  if (whole !== null) return whole;
  // SMA-15 / SSH-10 and MNO-14: sentence by sentence. Every sentence is known, or the notice stays as written. A Shops
  // notice reads in Shops' own words first, then the rest of the app's; last, a notice that uses sentences of both.
  // Sentences before whole texts: a shape that opens with a {name} would take the sentence before it as part of the name.
  shopCompiled ??= compileShapes(SHOP_NOTICE_SHAPES);
  sentences ??= compileShapes(SENTENCE_SHAPES);
  for (const [split, lists] of [
    [shopSentences, [shopCompiled, compile()]],
    [sentencesOf, [sentences, compile()]],
    [sentencesOf, [shopCompiled, sentences, compile()]],
  ] as const) {
    const said = split(text).map((s) => lists.reduce<string | null>((found, list) => found ?? matchShape(s, list), null));
    if (said.every((s) => s !== null)) return said.join(" ");
  }
  // One that carries somebody's own words over several sentences.
  return matchShape(text, shopCompiled) ?? matchShape(text, sentences) ?? text;
}

/** The first shape that is the whole of `text`, in Spanish, or null. */
function matchShape(text: string, shapes: Compiled[]): string | null {
  for (const { re, tokens, spanish } of shapes) {
    const m = text.match(re);
    if (!m) continue;
    const vals: Record<string, string> = {};
    tokens.forEach((tok, i) => {
      vals[tok] = tok === "date" ? dateInSpanish(m[i + 1]) : m[i + 1];
      if (tok === "day" || tok === "day2") vals[tok] = dayInSpanish(m[i + 1]);
      if (tok === "longdate") {
        const ld = m[i + 1].match(/^(\w+), (\w{3}) (\d{1,2})$/);
        vals[tok] = ld ? `${FULL_DAYS[ld[1]] ?? ld[1]} ${ld[3]} ${MONTHS[ld[2]] ?? ld[2]}` : m[i + 1];
      }
      if (tok === "what" || tok === "fee" || tok === "next" || tok === "fulltime" || tok === "fulltime2") vals[tok] = shopPieceInSpanish(tok, m[i + 1]);
      if (SHOP_TOKEN_RE[tok]) vals[tok] = shopTokenInSpanish(tok, m[i + 1]);
      if (tok === "when") vals[tok] = whenInSpanish(m[i + 1]);
      if (tok === "longday") vals[tok] = longDayInSpanish(m[i + 1]);
      if ((tok === "q" || tok === "q2" || tok === "place" || tok === "any") && TITLE_WORDS[m[i + 1].toLowerCase()]) vals[tok] = TITLE_WORDS[m[i + 1].toLowerCase()];
      if (tok === "wd") vals[tok] = DAYS[m[i + 1]] ?? m[i + 1];
      if (tok === "win") vals[tok] = m[i + 1].replace(/^\w{3}/, (d) => DAYS[d] ?? d);
    });
    const out = spanish.replace(/\{([a-z0-9]+)\}/g, (all, tok: string, at: number) => {
      const v = vals[tok];
      if (v === undefined) return all;
      // A fallback word in a person's slot is English too: re-write it, capitalised only at the start.
      const word = (tok === "name" || tok === "name2") ? NAME_WORDS[v.toLowerCase()] : undefined;
      if (!word) return v;
      return at === 0 ? word[0].toUpperCase() + word.slice(1) : word;
    });
    // "de el comprador" -> "del comprador", "a el" -> "al" (only ever from a re-written fallback word).
    return out.replace(/\bde el (comprador|vendedor)\b/g, "del $1").replace(/\ba el (comprador|vendedor)\b/g, "al $1");
  }
  return null;
}
