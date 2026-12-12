/**
 * FTUD-152 (Declutter first-time-user audit 12-11): Spanish for the on-demand Declutter refusal tables that stay out of
 * the shared chunk (haulAwayErrors.ts, meetupErrors.ts, donateErrors.ts). Keyed by table and server CODE
 * (dha.<code>, dmt.<code>, ddn.<code>); each table reads them through wordInLang, so English readers, and a Spanish
 * reader whose Spanish has not loaded, get the table's English. Admin-only codes stay English (admins read English).
 * Guard: src/test/ftud1211/m9-spanish-words.test.ts.
 */
import type { enDeclTableErrors } from "./enDeclTableErrors";

export const esDeclTableErrors: Record<keyof typeof enDeclTableErrors, string> = {
  // haulAwayErrors.ts
  "dha.haul_away_too_many": "Un retiro puede llevar hasta 10 artículos.",
  "dha.haul_away_job_not_found": "Ese trabajo ya no está abierto. Publique el retiro otra vez.",
  "dha.haul_away_job_taken": "Ese trabajo ya está retirando otros artículos. Publique uno nuevo.",
  "dha.haul_away_addresses_differ": "Estos artículos están en direcciones de recogida distintas. Reserve un retiro por dirección.",
  "dha.haul_away_already_booked": "Ya hay un Helpr reservado para retirar esto. Para cambiarlo, cancele el trabajo primero.",
  "dha.haul_away_in_sale": "Un comprador se lleva este artículo, así que no se puede retirar.",
  "dha.haul_away_too_soon": "Espere un poco más. Un artículo se puede retirar 14 días después de ponerlo a la venta.",
  "dha.haul_away_not_unsold": "Solo se puede retirar un artículo que está a la venta o que salió de la venta sin venderse. Si está en pausa, vuelva a publicarlo primero.",
  "dha.haul_away_not_found": "No hay ningún retiro que cancelar en este artículo.",
  "dha.haul_away_checkout_open": "Todavía hay un pago abierto para este retiro. Pague ahí, o vuelva a intentarlo en una hora cuando venza.",
  "dha.haul_away_job_open": "El trabajo de retiro sin pagar sigue abierto. Vuelva a intentarlo en un momento.",
  "dha.haul_away_job_stuck": "El pago con tarjeta de este retiro no se hizo. Vuelva a intentarlo mañana y se quitará, o termine de pagar en sus trabajos publicados.",
  // meetupErrors.ts
  "dmt.meetup_spot_needed": "Elija un lugar seguro para encontrarse cerca del vendedor.",
  "dmt.meetup_spot_unavailable": "Ese lugar no está disponible para estos artículos. Elija otro.",
  "dmt.not_a_meetup": "Este pedido no es un encuentro en espera.",
  "dmt.too_early_to_check_in": "Puede avisar que llegó desde una hora antes de la hora del encuentro.",
  "dmt.invalid_meetup_spot": "Póngale un nombre al lugar y elija su dirección de la lista (un lugar público en Luisiana).",
  "dmt.invalid_meetup_times": "Cada horario necesita un día y al menos 30 minutos.",
  "dmt.too_many_meetup_spots": "Puede guardar hasta 10 lugares seguros para encontrarse.",
  "dmt.meetup_spot_not_found": "Ese lugar ya no existe. Actualice la lista.",
  "dmt.not_booked_yet": "Primero reserve una hora para encontrarse.",
  // ItemPickupDisplay.tsx (FTUD-152)
  "dpk.times": "Horas de recogida",
  "dpk.timesErr": "No pudimos cargar las horas de recogida.",
  "dpk.placesErr": "No pudimos cargar los lugares de recogida.",
  "dpk.place": "Lugar de recogida",
  "dpk.places": "Lugares de recogida",
  // wanted.ts: the Wanted form's checks (FTUD-152)
  "dwt.whatLength": "Diga lo que busca en 3 a 60 letras, como \"cuna\" o \"cómoda de roble\".",
  "dwt.refusedChar": "Quite el \"{c}\". Use solo letras y números. Sin enlaces, teléfonos ni correos.",
  "dwt.link": "No ponga direcciones web, o deje un espacio después del punto.",
  "dwt.phone": "No ponga números de teléfono.",
  "dwt.category": "Elija una categoría.",
  "dwt.maxPrice": "Ponga su precio más alto en dólares enteros, de $1 a $1,000.",
  "dwt.radius": "Elija qué tan lejos iría.",
  // Two VoiceOver labels (FTUD-152)
  "dpk.reviewsLabel": "Reseñas de Declutter",
  "dpk.linkPreview": "Vista previa del enlace",
  // referralEarnings.ts: the breakdown's labels (FTUD-152)
  "ref.src.fromReferring": "De sus referidos",
  "ref.src.fromBeingReferred": "Por haber sido referido",
  "ref.src.other": "Otros créditos",
  // aiReply.ts: the suggested reply's refusals (FTUD-152)
  "dar.ai_unavailable": "Ahora no hay una respuesta sugerida. Puede escribir la suya.",
  "dar.ai_timed_out": "La sugerencia tardó demasiado. Puede escribir la suya.",
  "dar.question_not_found": "Esta pregunta ya se respondió o se quitó.",
  "dar.rate_limited": "Demasiadas sugerencias por ahora. Espere unos minutos o escriba la suya.",
  "dar.account_restricted": "Su cuenta no puede responder preguntas ahora.",
  "dar.declutter_strikes_blocked": "Su cuenta no puede responder preguntas ahora.",
  "dar.under_18": "Debe tener 18 años o más para vender en Declutter.",
  "dar.feature_disabled": "Ahora no hay una respuesta sugerida. Puede escribir la suya.",
  "dar.not_authenticated": "Vuelva a iniciar sesión para recibir una respuesta sugerida.",
  // donateErrors.ts
  "ddn.donation_partner_unavailable": "Esa organización benéfica no está recibiendo artículos cerca de usted ahora. Elija otra.",
  "ddn.donation_locked": "Ya hay un trabajo de retiro publicado para este artículo, con su organización benéfica. Para cambiarla, retire el trabajo primero.",
  "ddn.donation_already_done": "Este artículo ya se donó.",
};
