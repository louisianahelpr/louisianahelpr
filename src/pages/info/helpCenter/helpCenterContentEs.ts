/**
 * Audit 11-30 High #1: the Spanish twin of helpCenterContent.ts (the Help center at /help was 100% English in Spanish
 * mode). Same order, same lengths and same ids as the English arrays, item for item: item i of section s here is the
 * translation of item i of section s there (helpCenterContentEs.test.ts checks the shape and that every number in an
 * English answer is in its Spanish twin). Change the two files together.
 *
 * Every number comes from the same constants the English reads (never retyped). Where the English interpolates an
 * English sentence (NO_HIRE_REFUND, DONE_IS_FINAL, DECLUTTER_BUYER_FEE_WORDS, STANDARD_PAYOUT_PHRASE, ...), this file
 * says the same thing in Spanish, built from the same numeric constants. Button and screen names use the exact words
 * the app shows in Spanish (src/lib/i18n/es*.ts).
 *
 * A section's `topic` stays the ENGLISH topic: it is the anchor slug (faq-<topic>) and the key the shipping and
 * fee helpers match on. `topicEs` is the heading shown in Spanish.
 */
import { helpIdOn } from "./helpIdViewer";
import { ON_MY_WAY_LEAD_MS } from "@/lib/onMyWayWindow";
import { REVIEW_WINDOW_DAYS } from "@/lib/reviewWindow";
import { FORM_1099K_TRANSACTION_THRESHOLD, form1099kGrossLabel } from "@/lib/moneyLimits";
import {
  APPROVAL_WINDOW_HOURS,
  REVISION_AND_DISPUTE_WINDOW_HOURS,
  STANDARD_PAYOUT_DAYS_AFTER_APPROVAL,
} from "../../../../supabase/functions/_shared/escrowTiming";
import { BUMP_PRICE_WORDS_ES } from "@/lib/declutter/bumpPrices";
import { STANDARD_PAYOUT_WINDOW_DAYS } from "@/lib/payoutTiming";
import { CREDENTIAL_TIER_CATEGORIES } from "@/components/postjob/detailsSection/detailsSectionConstants";
import { JOB_CATEGORY_LABELS, JOB_CATEGORY_VALUES } from "@/lib/jobCategories";
import { DECLUTTER_BUYER_FEE_FIXED_CENTS, DECLUTTER_BUYER_FEE_PERCENT } from "@/lib/declutter/money";
import { DECLUTTER_NOT_ALLOWED_ES } from "@/lib/declutter/notAllowed";
// The Spanish category names through wordInLang (the Spanish dictionaries load only through es.ts, never statically).
import { wordInLang } from "@/lib/i18n/inLang";
import type { CommonProblem } from "./helpCenterContent";
import { GUARANTEE_RULES } from "@/lib/guarantee/rules";

// ─── Spanish forms of the English sentences the English answers interpolate ───

/** NO_HIRE_REFUND (src/lib/refundWords.ts) in Spanish. */
/** HIRED_CANCEL_REFUND (src/lib/refundWords.ts) in Spanish. */
const HIRED_CANCEL_REFUND_ES =
  "Si ya contrató a un Helpr y cancela 24 horas o más antes de la hora de inicio, no le debe nada al Helpr y se le devuelve su dinero, menos el pequeño costo de procesamiento de la tarjeta.";

const NO_HIRE_REFUND_ES =
  "Si no se contrata a nadie, se le devuelve su dinero, menos el pequeño costo de procesamiento de la tarjeta si ya se hizo el cargo a su tarjeta.";

/** DONE_IS_FINAL (helpCenterContent.ts) in Spanish. */
const DONE_IS_FINAL_ES = `Una vez que la persona que publicó el trabajo lo aprueba, ya no se puede disputar, pero un trabajo de un solo Helpr sigue cubierto por la Garantía Helpr durante ${GUARANTEE_RULES.claimWindowHours} horas después de terminado.`;

/** DECLUTTER_BUYER_FEE_WORDS (src/lib/declutter/money.ts), built from the same numbers. */
const DECLUTTER_BUYER_FEE_WORDS_ES = `${DECLUTTER_BUYER_FEE_PERCENT}% del precio del artículo y de cualquier envío o cargo de entrega del vendedor, más ${
  DECLUTTER_BUYER_FEE_FIXED_CENTS < 100
    ? `${DECLUTTER_BUYER_FEE_FIXED_CENTS} centavos`
    : `$${(DECLUTTER_BUYER_FEE_FIXED_CENTS / 100).toFixed(2)}`
}`;

/** STANDARD_PAYOUT_PHRASE (escrowTiming.ts), from the same number. */
const STANDARD_PAYOUT_PHRASE_ES = `${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} días después de que se aprueba el trabajo`;

/** STANDARD_PAYOUT_WINDOW (src/lib/payoutTiming.ts), from the same number. */
const STANDARD_PAYOUT_WINDOW_ES = `en un plazo de ${STANDARD_PAYOUT_WINDOW_DAYS} días hábiles`;

/** RELEASE_ACTION ("Approve and release") as the Spanish job card shows it: esJobPoster "jp.approveRelease". */
const RELEASE_ACTION_ES = "Aprobar y pagar";

/** "Not done right" on the Helpr Guarantee panel, as the Spanish panel shows it: es.ts "gu.notDoneRight". */
const NOT_DONE_RIGHT_ES = "No quedó bien";

/** NOT_RIGHT_LABEL ("Something's not right"). No Spanish dictionary key exists for it yet. */
const NOT_RIGHT_LABEL_ES = "Algo no está bien";

/** CREDENTIAL_CATEGORY_PHRASE in Spanish: the same categories, named as esJobCats names them (read when drawn). */
function credentialCategoryPhraseEs(): string {
  const names = JOB_CATEGORY_VALUES
    .filter((value) => CREDENTIAL_TIER_CATEGORIES.has(value))
    .map((value) => {
      const es = wordInLang(`jc.${value}`, JOB_CATEGORY_LABELS[value] ?? value);
      return /^[A-Z0-9]+$/.test(es) ? es : es.toLowerCase();
    });
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

// ─── Setup fee ────────────────────────────────────────────────────────────────

/** SETUP_FEE_PHRASE in Spanish; HelpCenter swaps in the live amount through withSetupFeeAmountEs. */
export const SETUP_FEE_PHRASE_ES = "un cargo único de configuración de la cuenta";

/** One answer (or step) with SETUP_FEE_PHRASE_ES swapped for the live amount; unchanged while the amount is unknown. */
export function fillSetupFeeAmountEs(text: string, feeLabel: string | null): string {
  if (!feeLabel || !text.includes(SETUP_FEE_PHRASE_ES)) return text;
  return text.split(SETUP_FEE_PHRASE_ES).join(`un cargo único de ${feeLabel} por configurar la cuenta`);
}

/** withSetupFeeAmount for the Spanish sections. */
export function withSetupFeeAmountEs<T extends { topic: string; items: { q: string; a: string }[] }>(sections: T[], feeLabel: string | null): T[] {
  if (!feeLabel) return sections;
  return sections.map((section) => ({
    ...section,
    items: section.items.map((item) => (item.a.includes(SETUP_FEE_PHRASE_ES) ? { ...item, a: fillSetupFeeAmountEs(item.a, feeLabel) } : item)),
  }));
}

// ─── Common problems ──────────────────────────────────────────────────────────

export const COMMON_PROBLEMS_ES: readonly CommonProblem[] = [
  {
    id: "cancel-a-job",
    title: "Cancelar un trabajo",
    steps: [
      "Abra el trabajo en Trabajos › Publicados y toque Cancelar el trabajo.",
      `Lea lo que se le devuelve antes de confirmar. ${HIRED_CANCEL_REFUND_ES} Con menos tiempo, el Helpr recibe parte del precio por haber apartado ese tiempo, y cuenta como una falta.`,
      `Confirme. ${NO_HIRE_REFUND_ES} Cada reembolso aparece en Perfil › Dinero › Recibos.`,
    ],
  },
  {
    id: "helpr-did-not-show-up",
    title: "La persona que contraté no llegó",
    steps: [
      "A partir de 30 minutos después de la hora de inicio, abra el trabajo y toque Reportar que no vino.",
      "El Helpr sale de su trabajo y queda en su historial. Nuestro equipo recibe aviso de cada vez que alguien no llega.",
      "Para contratar a otra persona, cambie la fecha enseguida; si no, el trabajo se cancela y se le devuelve todo, hasta el último centavo que pagó.",
    ],
  },
  {
    id: "dont-like-the-work",
    title: "No estoy conforme con el trabajo",
    steps: [
      `No toque ${RELEASE_ACTION_ES}. En el trabajo, toque ${NOT_RIGHT_LABEL_ES} y describa lo que hay que volver a hacer; puede agregar fotos.`,
      `Usted tiene ${APPROVAL_WINDOW_HOURS} horas desde que el trabajo se marca como terminado para aprobarlo o pedir un cambio, y el dinero sigue retenido. Si pide un cambio, el Helpr tiene ${REVISION_AND_DISPUTE_WINDOW_HOURS} horas para arreglarlo, y luego usted tiene ${REVISION_AND_DISPUTE_WINDOW_HOURS} horas para aceptar el arreglo o abrir una disputa.`,
      `Si todavía no está bien, abra una disputa desde la tarjeta del trabajo y nuestro equipo decide; el dinero sigue retenido hasta entonces. ¿Ya lo aprobó? Un trabajo de un solo Helpr está cubierto por la Garantía Helpr durante ${GUARANTEE_RULES.claimWindowHours} horas después de terminado: abra el trabajo y toque ${NOT_DONE_RIGHT_ES}.`,
    ],
  },
  {
    id: "charged-too-much",
    title: "Me cobraron de más",
    steps: [
      `Abra Perfil › Dinero › Recibos y busque el cargo. Un cargo de trabajo es el precio del trabajo (más cualquier bono urgente que haya agregado) y el impuesto sobre las ventas de Luisiana sobre la mano de obra en los tipos de trabajo que pagan impuesto. Si decidió destacar un trabajo, eso es un cargo aparte, y su precio se mostró antes de pagar.`,
      `En Declutter, el comprador paga el precio del artículo más un cargo por servicio del ${DECLUTTER_BUYER_FEE_WORDS_ES}, una vez por compra.`,
      "Si el recibo no coincide con lo que le dijeron, comuníquese con soporte abajo y díganos la fecha y el monto del recibo. Si el error fue nuestro, se le devuelve todo.",
    ],
  },
  {
    id: "item-never-came",
    title: "Algo que compré nunca llegó",
    steps: [
      "Abra el pedido en Declutter › Comprando. Toda recogida o entrega se hace dentro de los 7 días después de pagar.",
      "Si ningún Helpr toma una entrega en 48 horas, se le devuelve lo que pagó por la entrega, y usted lo recoge o se ve con el vendedor en un lugar público, o cancela la venta con reembolso.",
      "Si el vendedor no se presenta, toque No se presentó en el pedido 15 minutos después de la hora. El vendedor tiene 24 horas para responder. Si no responde, se le devuelve todo.",
    ],
  },
  {
    id: "wheres-my-pay",
    title: "¿Dónde está mi pago?",
    steps: [
      "Abra el trabajo en Trabajos › Trabajando. Si le aparece Agregar su banco, tóquelo. Su pago espera hasta que Stripe tenga los datos de su banco.",
      `Se le paga ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} días después de que la persona que publicó el trabajo lo apruebe, y su banco lo muestra en un plazo de ${STANDARD_PAYOUT_WINDOW_DAYS} días hábiles. En Declutter, se le paga cuando la venta es final: 24 horas después de que el comprador toque Lo recibí, o unas 48 horas después de la entrega si no lo toca.`,
      `¿No lo aprobaron ${APPROVAL_WINDOW_HOURS} horas después de que marcó el trabajo como terminado? Nuestro equipo interviene. ¿Sigue sin resolverse? Comuníquese con soporte abajo.`,
    ],
  },
];

// ─── Topic names and blurbs (same order as TOPICS) ────────────────────────────

export const TOPICS_ES: readonly { label: string; desc: string }[] = [
  { label: "Primeros pasos", desc: "¿Es nuevo en Louisiana Helpr? Empiece aquí." },
  { label: "Declutter", desc: "Compre y venda cosas usadas de la casa con sus vecinos: recogida, entregas y reembolsos." },
  { label: "Publicar un trabajo", desc: "Escriba una buena publicación y consiga resultados." },
  { label: "Encontrar trabajo", desc: "Postúlese, consiga que lo contraten y aumente sus ingresos." },
  { label: "Pagos y cómo se guarda su dinero", desc: "Cómo se retiene, se entrega y se paga el dinero." },
  { label: "Confianza y seguridad", desc: "¿Algo salió mal con un trabajo? Disputas, reportes y verificación de identidad." },
  { label: "Cuenta y ajustes", desc: "Correo, contraseña, eliminar la cuenta, texto más grande." },
];

// ─── FAQ (same order and count as FAQ_SECTIONS) ───────────────────────────────

interface FaqItemEs {
  q: string;
  a: string;
  /** The same name its English question has (SELL-10). */
  anchor?: string;
}

interface FaqSectionEs {
  /** The ENGLISH topic, unchanged: the anchor slug and the helpers' key. */
  topic: string;
  /** The heading shown in Spanish. */
  topicEs: string;
  items: FaqItemEs[];
}

export const FAQ_SECTIONS_ES: FaqSectionEs[] = [
  {
    topic: "Getting Started",
    topicEs: "Primeros pasos",
    items: [
      {
        q: "¿Qué es Louisiana Helpr?",
        a: "Una app solo para Luisiana donde los vecinos se contratan entre sí para trabajos locales (patio, mudanzas, limpieza, arreglos de la casa y más) y compran y venden cosas usadas de la casa en Declutter. Una sola cuenta gratis sirve para todo.",
      },
      {
        q: "¿Qué es un Helpr?",
        a: "Un vecino de Luisiana que hace trabajos por la app. Cualquier persona de 18 años o más puede serlo: regístrese y luego postúlese a trabajos cerca de usted. A quien publica un trabajo y lo paga simplemente le decimos la persona que publicó el trabajo. Todas las cuentas pueden hacer las dos cosas.",
      },
      {
        q: "¿Cómo funciona contratar?",
        a: "Publique su trabajo gratis y ponga su precio. Los vecinos se postulan, usted ve quién se postuló y chatea, y luego contrata a quien quiera. Usted paga al contratar (con tarjeta) o al publicar (por banco), y Louisiana Helpr guarda el dinero hasta que usted apruebe el trabajo.",
      },
      {
        q: "¿Cómo encuentro trabajo?",
        a: `Regístrese gratis y abra Trabajos para ver trabajos cerca de usted. Cada trabajo muestra el pago que usted recibe, así que sabe cuánto le queda antes de postularse. Toque Postularme en el que quiera. La persona que lo publicó chatea con quienes se postularon y contrata a uno. Cuando aprueba el trabajo terminado, se le paga ${STANDARD_PAYOUT_PHRASE_ES}.`,
      },
      {
        q: "¿Qué es Declutter?",
        a: "Vecinos que venden sus propias cosas usadas de la casa a precios de venta de garaje. Cada publicación dice cómo puede recibirlo: recoger en el porche, en un lugar seguro o con entrega.",
      },
      {
        q: "¿Cuánto cuesta?",
        a: "Unirse, ver los trabajos y publicar un trabajo es gratis. Cualquier cargo se muestra antes de pagar. La lista completa está en nuestra página de Tarifas (louisianahelpr.com/fees).",
      },
      {
        q: "¿Es seguro?",
        get a() {
          return `Su dinero queda retenido hasta que usted aprueba el trabajo (en Declutter, hasta que la venta es final), así que nadie cobra por un trabajo que no se hizo.${helpIdOn() ? " Verificamos la identificación de cada persona una sola vez: cuando le envía una oferta a un Helpr, cuando la contratan o cuando toma una entrega." : ""} Puede reportar o bloquear a cualquiera desde su perfil o desde el chat, y revisamos cada reporte. Más en nuestra página de Seguridad (louisianahelpr.com/safety).`;
        },
      },
      {
        q: "Vine de una publicación de un sorteo en Facebook. ¿Qué es este sitio?",
        a: "Esa publicación es de nuestros 25 Days of Louisiana Giveaways, de la página de Facebook de Louisiana Helpr. Los sorteos terminaron el 25 de diciembre de 2026 y los ganadores están en nuestra página de Facebook. Este sitio es Louisiana Helpr, donde los vecinos de Luisiana se contratan entre sí para trabajos locales y compran y venden cosas usadas en Declutter. Los negocios que dieron premios están en nuestra página de 25 Days (louisianahelpr.com/25days).",
      },
      {
        q: "¿Necesito una cuenta para ver los trabajos?",
        get a() {
          return helpIdOn()
            ? "No, puede ver los trabajos sin registrarse. Para publicar un trabajo o postularse a uno necesita una cuenta con el correo confirmado. Le pedimos su identificación una sola vez: cuando le envía una oferta a un Helpr, cuando lo contratan o cuando toma una entrega. Comprar, vender y los artículos gratis en Declutter nunca la piden."
            : "No, puede ver los trabajos sin registrarse. Para publicar un trabajo o postularse a uno necesita una cuenta con el correo confirmado.";
        },
      },
      {
        q: "¿Louisiana Helpr está disponible en toda Luisiana?",
        a: "Estamos creciendo en las 64 parroquias de Luisiana. Si en su zona todavía no hay mucho movimiento, publicar un trabajo es la mejor manera de atraer a Helprs de la zona. Los trabajos y los artículos de Declutter son solo en Luisiana, pero puede vivir en cualquier lugar y aun así comprar en Declutter.",
      },
      {
        q: "¿Puedo publicar trabajos y también hacerlos?",
        a: "Sí, todas las cuentas pueden hacer las dos cosas. No hay un modo aparte de \"quien publica\" o de \"Helpr\".",
      },
      {
        anchor: "android",
        q: "¿Hay una app para iPhone o Android?",
        a: "Hay una app para iPhone en la App Store. Todavía no hay una app para Android. En un teléfono Android o una computadora, use louisianahelpr.com en su navegador.",
      },
    ],
  },
  {
    topic: "Declutter",
    topicEs: "Declutter",
    items: [
      {
        q: "¿Cómo compro algo en Declutter?",
        a: "Toque Comprar ahora para pagar el precio, o envíele al vendedor una oferta privada de por lo menos la mitad del precio de hoy. No es una subasta: el artículo es para el primer comprador cuya compra u oferta se acepta y que luego paga. Después de tocar Comprar ahora, el artículo se le aparta por 30 minutos mientras paga; cuando aceptan su oferta, tiene 24 horas. Antes de pagar ve un solo total, con la entrega incluida. No pagar una oferta aceptada es una falta en Declutter; si no paga después de Comprar ahora, el artículo simplemente vuelve a estar a la venta.",
      },
      {
        q: "¿Cómo vendo?",
        a: `Publique sus propias cosas usadas de la casa con 1 a 12 fotos que usted tomó y un precio de $1 a $1,000. La publicación sale en cuanto la publica. Los compradores ven el nombre de su zona, nunca su dirección. Las rebajas de precio empiezan apagadas. Si las activa, el precio de un artículo sin vender baja cada tarde un 5%, y nunca baja de un precio mínimo privado, que empieza en la mitad de su precio. Puede escoger una rebaja más grande (hasta 20%) o desactivarlas otra vez en Ajustes de Declutter. Agrega su banco con Stripe en su primera venta pagada, y recibe el precio completo del artículo: el comprador paga encima un cargo por servicio del ${DECLUTTER_BUYER_FEE_WORDS_ES}, una vez por compra.`,
      },
      {
        q: "¿Qué no puedo vender?",
        a: `${DECLUTTER_NOT_ALLOWED_ES} Las cosas de todos los días que solo suenan parecidas sí se permiten, como un cuchillo de cocina, una espada de juguete, productos para la piel o una botella vacía. La app revisa las publicaciones, y una que marca espera a que alguien de Louisiana Helpr la revise.`,
      },
      {
        q: "¿Cómo recibo el artículo?",
        a: "Cada publicación dice cuáles de estas opciones ofrece, con los mismos nombres que los Filtros: Recoger en el porche (el vendedor lo deja afuera y publica una foto), En un lugar seguro (un lugar público, sin compartir la dirección de la casa), Entrega con Helpr, o El vendedor lo entrega cuando el vendedor lo ofrece. No se ofrece envío. Toda recogida o entrega se hace dentro de los 7 días después de pagar, y si la recogida es en casa del vendedor, recibe la dirección exacta justo después de pagar. Si ningún Helpr toma una entrega en 48 horas, se le devuelve lo que pagó por la entrega, y usted lo recoge o se ve con el vendedor en un lugar público, o cancela la venta con reembolso.",
      },
      {
        q: "¿Y si algo está mal con mi artículo?",
        a: "Tiene 24 horas después de recogerlo para pedirle un reembolso al vendedor: puede devolverle todo, ofrecerle una parte o decir que no, y entonces usted puede reportar un problema para que nosotros decidamos. Cualquiera de los dos puede reportar un problema hasta que la venta sea definitiva, y el dinero sigue retenido mientras revisamos las dos partes. Si el artículo no es como se describió, o si el vendedor no se presenta, se le devuelve todo a costa del vendedor. Una vez que la venta es definitiva, el artículo es suyo tal como está.",
      },
      {
        q: "¿Puedo hacer entregas de Declutter?",
        get a() {
          return `Sí, si no tiene la cuenta suspendida, tiene menos de 3 faltas en Declutter y no es el comprador ni el vendedor. Ve lo que va a ganar antes de tomar una entrega, escoge la hora de recogida y toma una foto al recoger y otra en la puerta. Los artículos grandes necesitan una camioneta; los extra grandes, una camioneta y una segunda persona.${helpIdOn() ? " Verifica una identificación con foto y una selfie con Stripe una sola vez, cuando toma su primera entrega." : ""} Agrega su banco después de tomar su primera entrega.`;
        },
      },
      {
        q: "¿Necesito identificación para comprar o vender en Declutter?",
        a: "No. Comprar, vender y los artículos gratis en Declutter nunca piden identificación. Para estar seguro, escoja Recoger en el porche o reúnase en un lugar público concurrido.",
      },
      {
        q: "¿Puedo regalar cosas en Declutter?",
        a: 'Sí. Toque Vender, luego "Más formas de vender" y luego "Regalar". Los vecinos tocan "Pedirlo", usted escoge quién se lo lleva, y lo recogen en su porche. No se le cobra nada a ninguno de los dos, y cada persona puede pedir o tener apartados hasta 3 artículos gratis a la vez.',
      },
      {
        q: "¿Puedo hacer cambios en Declutter?",
        a: 'Sí, cuando el vendedor marca una publicación como "Acepta cambios". Ofrezca una de sus propias publicaciones activas a cambio, artículo por artículo: no se paga dinero y no se cobra ningún cargo. El vendedor tiene 48 horas para aceptar o decir que no. Una vez aceptado, cada uno coordina la recogida del artículo del otro dentro de 48 horas, en el porche o en la puerta, según lo que ofrezca esa publicación. Si a cualquiera de los dos se le acaba el tiempo o se echa para atrás antes de reservar una recogida, el cambio termina y nadie recibe una falta. Los artículos gratis no se pueden cambiar.',
      },
      {
        anchor: "strikes",
        q: '¿Qué es una falta en Declutter, y qué significa "No aprobado"?',
        a: 'Una falta es una marca por romper una regla de Declutter, como no pagar a tiempo un artículo que estaba comprando, no recoger un artículo que compró, faltar a una entrega que acordó (recogida, encuentro o entrega a domicilio), o vender un artículo que no era como se describía. Toque ¿Por qué? junto a su número de faltas para ver cada una y el día que se borra. Cada falta se borra 1 año después de recibirla. Con 3 faltas no puede comprar ni vender en Declutter hasta que una se borre, y sus trabajos no se ven afectados. "En revisión" quiere decir que alguien de Louisiana Helpr está revisando una publicación antes de que los compradores la vean. "No aprobado" quiere decir que no puede publicarse, y "Retirado por Louisiana Helpr" quiere decir que una publicación activa se quitó. En los dos casos el motivo está en la publicación. Si cree que nos equivocamos, escriba a Soporte.',
      },
      {
        anchor: "bump",
        q: "¿Qué es destacar un artículo y cuánto cuesta?",
        a: `Vender en Declutter es gratis. Si quiere que más personas vean un artículo, abra Administrar anuncio en nuestro sitio web y destáquelo arriba en Explorar y en la búsqueda: ${BUMP_PRICE_WORDS_ES}. Dice "Anuncio" mientras está destacado, y si hay otros artículos destacados, comparten el primer lugar. Si compra más tiempo, se agrega al final.\n\nEl tiempo sigue corriendo si el artículo se vende, queda apartado o se quita. No reembolsamos lo que queda y no se puede pasar a otro artículo. Si el mismo artículo vuelve a publicarse antes de que termine, aparece arriba otra vez hasta esa fecha. Si el artículo se vende o se quita antes de que se complete su pago, no empieza a destacarse y le devolvemos el dinero.`,
      },
      {
        anchor: "cant-hand-over",
        q: "¿Qué hago si vendí algo y no puedo entregarlo?",
        a: "Si el comprador todavía no ha pagado, abra la venta en Declutter, Vendiendo, y cancélela ahí. Una vez que pagó, usted no puede cancelarla: escríbale al comprador y luego contacte a Soporte con el nombre del artículo para devolverle el dinero. Al comprador se le devuelve todo, lo que la compañía de la tarjeta se quedó por el pago sale de su próximo pago de Declutter, y usted recibe una falta de Declutter.",
      },
      {
        anchor: "no-porch-photo",
        q: "Ya recogí mi artículo en el porche, pero el vendedor nunca publicó una foto. ¿Qué hago?",
        a: "Cuando ya haya empezado su hora de recogida, abra el pedido en Declutter, Comprando, y toque Ya lo tengo. Con eso termina la venta: se le paga al vendedor y no se puede deshacer. Todavía tiene 24 horas para pedir un reembolso si algo está mal con el artículo. Solo el comprador puede hacerlo. Si no hay foto y usted no ha dicho que lo tiene, su dinero queda retenido.",
      },
    ],
  },
  {
    topic: "Posting a Job",
    topicEs: "Publicar un trabajo",
    items: [
      {
        q: "¿Qué debo escribir en la descripción del trabajo?",
        a: "Mientras más específico, mejor. Incluya el trabajo exacto, cuánto tiempo cree que va a tomar, el equipo que se necesita y si hay dónde estacionarse.",
      },
      {
        q: "¿Cómo se decide el precio?",
        a: "Usted pone el precio. Escoja lo que el trabajo vale para usted.",
      },
      {
        q: "¿Cómo cancelo un trabajo?",
        a: `Abra el trabajo y toque Cancelar el trabajo. ${NO_HIRE_REFUND_ES} ${HIRED_CANCEL_REFUND_ES} Con menos tiempo, el Helpr recibe parte del precio por haber apartado ese tiempo, y cuenta como una falta. Ve la cantidad exacta antes de confirmar.`,
      },
      {
        q: "¿Y si mi Helpr no llega?",
        a: "A partir de 30 minutos después de la hora de inicio, abra el trabajo y toque Reportar que no vino. El Helpr sale de su trabajo y queda en su historial. Para contratar a otra persona, cambie la fecha enseguida; si no, el trabajo se cancela y se le devuelve todo, hasta el último centavo que pagó. Nuestro equipo recibe aviso de cada vez que alguien no llega.",
      },
      {
        q: "¿Qué hago cuando llega mi Helpr?",
        a: "Abra el trabajo y toque Confirmar que llegó, a menos que su ubicación ya lo haya confirmado. No puede empezar a trabajar hasta que se confirme su llegada.",
      },
      {
        q: "¿Puedo cancelar después de que alguien se postule?",
        a: `Sí. ${NO_HIRE_REFUND_ES} Después de aceptar a un Helpr, cancelar funciona igual hasta 24 horas antes de la hora de inicio, sin falta. Con menos tiempo, el Helpr también recibe parte del precio por haber apartado ese tiempo, y cuenta como una falta. Primero verá la cantidad exacta.`,
      },
      {
        anchor: "repeat-or-crew",
        q: "¿Un trabajo se puede repetir, o necesitar más de un Helpr?",
        a: "Sí. Al publicar, abra Más opciones. Escoja Se repite para un trabajo que vuelve, como cortar el césped cada semana: paga una visita a la vez. Escoja Equipo (2+ Helprs) cuando una persona no basta, y el precio se divide entre ellos.",
      },
    ],
  },
  {
    topic: "Finding Work",
    topicEs: "Encontrar trabajo",
    items: [
      {
        q: "¿Cómo consigo que acepten mi primera postulación?",
        a: "Un perfil completo (foto, descripción, habilidades) ayuda a que la gente confíe en usted más rápido. Conteste rápido: la gente nota cuando uno responde pronto.",
      },
      {
        q: "Su primer trabajo: cómo es el día",
        // Q3-23 review: the hours come from ON_MY_WAY_LEAD_MS, and the ID clause shows only while the switch is on.
        get a() {
          return `Confirme el día antes en la tarjeta del trabajo, o el trabajo se ofrece a otros Helprs. "Voy en camino" se activa ${ON_MY_WAY_LEAD_MS / 3_600_000} horas antes del inicio${helpIdOn() ? ", cuando su identificación ya esté verificada" : ""}. Al llegar, toque "Ya llegué", y la persona que lo publicó lo confirma, a menos que su ubicación ya lo haya hecho. Agregue una foto de antes y toque Empezar a trabajar. Al terminar, agregue una foto de después y márquelo como hecho. Puede hacerlo 30 minutos después de llegar. Tienen ${APPROVAL_WINDOW_HOURS} horas para aprobarlo. Se le paga ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} días después, y su banco lo muestra ${STANDARD_PAYOUT_WINDOW_ES}.`;
        },
      },
      {
        q: "¿Qué pasa después de que me contratan?",
        get a() {
          return `Cuando acepta, el trabajo muestra la dirección. La primera vez que lo contratan, ${helpIdOn() ? "le pedimos una identificación con foto por medio de Stripe (necesaria antes de tocar Voy en camino) y " : ""}usted agrega su banco con Stripe, a donde llega su dinero. Puede aceptar enseguida; su pago queda retenido hasta que lo haga. Al llegar, toque Ya llegué. Si su ubicación no lo confirma, la persona que publicó el trabajo toca Confirmar que llegó antes de que usted pueda empezar.`;
        },
      },
      {
        q: "¿Qué necesito cuando me contratan?",
        get a() {
          return `${helpIdOn() ? "Dos pasos cortos con Stripe, una sola vez cada uno: agregar su banco (Stripe le pide su nombre, fecha de nacimiento, dirección de casa y los últimos 4 dígitos de su número de Seguro Social) y verificar una identificación con foto y una selfie antes de salir." : "Un paso corto con Stripe, una sola vez: agregar su banco (Stripe le pide su nombre, fecha de nacimiento, dirección de casa y los últimos 4 dígitos de su número de Seguro Social)."} Su pago por el trabajo se guarda de forma segura hasta que esté listo.`;
        },
      },
      {
        q: "¿Cuándo me pagan?",
        a: `Se le paga ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} días después de que la persona que publicó el trabajo lo aprueba. Su banco lo muestra ${STANDARD_PAYOUT_WINDOW_ES}. Su primer pago también espera a que agregue su banco con Stripe.`,
      },
      {
        q: "¿Y si la persona que publicó el trabajo no confirma que está terminado?",
        a: `Su pago sigue retenido. Si la persona que publicó el trabajo no lo ha aprobado ni ha pedido un cambio dentro de ${APPROVAL_WINDOW_HOURS} horas después de que usted marcó el trabajo como terminado, el soporte de Louisiana Helpr interviene para resolverlo. Una vez aprobado, su pago se envía ${STANDARD_PAYOUT_PHRASE_ES}.`,
      },
      {
        // FTU-1534 (audit 12-3): the twins of the English answers, last like them (positional anchors).
        q: "¿Cómo encuentro trabajos y me postulo?",
        a: "Abra Trabajos para ver trabajos cerca de usted. Cada trabajo muestra lo que usted recibe. Toque Postularme y agregue una nota corta; la persona que lo publicó elige a alguien y le envía una oferta.",
      },
    ],
  },
  {
    topic: "Payments & how your money is held",
    topicEs: "Pagos y cómo se guarda su dinero",
    items: [
      {
        q: "¿Cómo retiene Louisiana Helpr mi pago?",
        a: `Una tarjeta se retiene o se guarda cuando se publica el trabajo y se cobra cuando un Helpr acepta la oferta; un pago bancario o un regalo se paga cuando se publica el trabajo. Puede pagar con cuenta bancaria cuando faltan 7 días o más para el trabajo, y si se reembolsa un pago bancario, se le resta el costo de procesamiento. Louisiana Helpr guarda ese dinero (por medio de Stripe) hasta que usted apruebe el trabajo. Al Helpr se le paga ${STANDARD_PAYOUT_PHRASE_ES}. Ninguna de las dos partes puede tocarlo a mitad del trabajo.`,
      },
      {
        q: "¿Qué cobra Louisiana Helpr?",
        a: `Cuando publica un trabajo, paga el precio del trabajo (incluido cualquier bono urgente que agregue), más el impuesto sobre las ventas de Luisiana sobre la mano de obra en los tipos de trabajo que pagan impuesto (reparar un objeto que se puede mover, como un electrodoméstico, un auto o un mueble, y limpiar o arreglar alfombras, tapetes, tapicería o ropa). Si decide destacar un trabajo para que más Helprs lo vean, el precio se muestra antes de pagar.\n\nEn Declutter, el comprador paga el precio del artículo más un cargo por servicio del ${DECLUTTER_BUYER_FEE_WORDS_ES}, una vez por compra, y el vendedor recibe el precio completo del artículo. El vendedor puede destacar un artículo arriba por ${BUMP_PRICE_WORDS_ES}, si quiere.\n\nCuando usted hace un trabajo, cada trabajo le muestra exactamente lo que va a recibir antes de postularse. Se le paga hasta el último centavo, y las propinas se pagan completas.\n\nSi se cancela un trabajo pagado, la pantalla de cancelación le muestra exactamente lo que se le va a devolver antes de confirmar. Si el error fue nuestro, se le devuelve todo.`,
      },
      {
        q: "¿Cómo uso una tarjeta de regalo?",
        a: "Abra el enlace del correo de la tarjeta de regalo que le enviamos e inicie sesión, o regístrese gratis si es nuevo. El crédito sirve para cualquier trabajo que publique o cualquier artículo de Declutter que compre, y nunca vence. Si algo que pagó con ella se cancela o se reembolsa por completo, esa parte vuelve como crédito de tarjeta de regalo.",
      },
      {
        anchor: "receipts",
        q: "¿Dónde están mis recibos?",
        a: "Abra Perfil › Dinero › Recibos. Ahí aparecen sus cargos y reembolsos.",
      },
      {
        anchor: "tax-form",
        q: "¿Me llega un formulario de impuestos, como el 1099?",
        a: `Stripe, nuestra compañía de pagos, le envía el formulario 1099-K si le pagan más de ${form1099kGrossLabel()} y recibe más de ${FORM_1099K_TRANSACTION_THRESHOLD} pagos en un año. Aunque no le llegue un formulario, puede deber impuestos por lo que gana.`,
      },
    ],
  },
  {
    topic: "Trust & Safety",
    topicEs: "Confianza y seguridad",
    items: [
      {
        q: "¿Y si hay una disputa?",
        a: `Abra una disputa desde la tarjeta del trabajo: Trabajos > Trabajando para un trabajo que usted está haciendo, o Trabajos > Publicados para un trabajo que usted publicó. En un trabajo que está haciendo, Reportar un problema está ahí desde En camino hasta que la persona que publicó el trabajo lo aprueba, incluso durante una revisión.\n\nEn un trabajo que usted publicó, primero pida un cambio y dele tiempo a quien lo está haciendo para arreglarlo; el enlace para disputar aparece cuando se acaba ese tiempo. La persona que publicó el trabajo tiene ${APPROVAL_WINDOW_HOURS} horas desde que el trabajo se marca como terminado para aprobarlo o pedir un cambio. ${DONE_IS_FINAL_ES}\n\nMientras una disputa está abierta, nuestro equipo revisa las dos partes y puede entregar el pago a cualquiera de los dos o dividirlo. Las disputas tienen un plazo de 72 horas: si no se resuelve ni se escala en ese tiempo, nuestro equipo decide, y el pago sigue retenido hasta que lo hagamos.`,
      },
      {
        q: "¿Cómo se verifica a los Helprs?",
        get a() {
          return `${helpIdOn() ? "Cada Helpr verifica una identificación con foto con Stripe una sola vez, la primera vez que lo contratan y antes de poder ir a su trabajo, y un Helpr de entregas antes de su primera entrega. Usted verifica la suya una vez también, la primera vez que le envía una oferta a un Helpr. " : ""}Los Helprs pueden subir sus licencias de oficio y su seguro, y las insignias de verificación aparecen en su perfil. En los trabajos de oficio (${credentialCategoryPhraseEs()}) usted también escoge quién puede postularse: cualquier persona, solo profesionales con licencia, o con licencia y seguro. Solo los Helprs que cumplen con lo que usted escogió pueden postularse. Las demás categorías están abiertas a cualquier Helpr. Antes de enviar una oferta, lea sus reseñas y trabajos terminados en su perfil.`;
        },
      },
      {
        q: "¿Por qué tengo que verificar mi identidad, y quién la ve?",
        get a() {
          return helpIdOn()
            ? "Solo cuando envía su primera oferta, lo contratan o hace una entrega. Stripe revisa una identificación con foto y una selfie y guarda las fotos; nosotros solo recibimos el resultado, y los demás miembros ven la insignia 'Identidad verificada'. Comprar, vender y los artículos gratis en Declutter nunca la necesitan. Si Stripe no puede confirmarla, una persona de nuestro equipo la revisa, por lo general en menos de 24 horas."
            : "Por ahora no pedimos identificación. Comprar, vender y los artículos gratis en Declutter nunca la necesitan.";
        },
      },
      {
        q: "¿Qué significa la tasa de cancelación en un perfil?",
        a: "Mostramos el historial de cancelaciones de un Helpr en su perfil cuando ha participado en 5 trabajos o más, contando los dos lados y cualquier resultado. Pocas cancelaciones es una buena señal de confianza.",
      },
      {
        q: "¿Cuánto tiempo tengo para dejar una reseña?",
        a: `Tiene ${REVIEW_WINDOW_DAYS} días después de que termina el trabajo. Su reseña queda oculta hasta que la otra persona deje la suya o pasen los ${REVIEW_WINDOW_DAYS} días, para que los dos puedan ser honestos.`,
      },
      {
        q: "¿Puedo reportar a la otra persona de un trabajo?",
        a: "Sí. En un trabajo, toque el ícono de la bandera (Reportar este trabajo). En un perfil o en un chat, toque el menú ⋮ y luego Reportar. Revisamos cada reporte.",
      },
      {
        q: "¿Qué es la Garantía Helpr?",
        a: `Si un trabajo de un solo Helpr no quedó bien, abra el trabajo y toque ${NOT_DONE_RIGHT_ES} dentro de las ${GUARANTEE_RULES.claimWindowHours} horas después de terminado, antes de que se le pague al Helpr. Agregue una nota y hasta ${GUARANTEE_RULES.maxPhotos} fotos. Su Helpr tiene 48 horas para escoger un día para arreglarlo (dentro de ${GUARANTEE_RULES.fixWithinDays} días), y su pago espera mientras tanto. Si no lo puede arreglar, o el arreglo no lo resuelve, nuestro equipo decide y puede reembolsar el precio del trabajo. Se puede usar una vez por trabajo.`,
      },
      {
        anchor: "background-checks",
        q: "¿Revisan los antecedentes de las personas?",
        a: "No. No revisamos antecedentes. Lea las reseñas y los trabajos terminados de un Helpr antes de contratarlo, y mantenga sus mensajes y su pago en la app. En una emergencia, primero llame al 911.",
      },
    ],
  },
  {
    topic: "Account & Settings",
    topicEs: "Cuenta y ajustes",
    items: [
      {
        q: "¿Cómo cambio mi correo o mi contraseña?",
        a: "Vaya a Perfil › Ajustes › Cuenta y seguridad.",
      },
      {
        q: "¿Puedo eliminar mi cuenta?",
        a: "Sí. Vaya a Perfil › Ajustes y baje hasta el final: \"Eliminar la cuenta\" está debajo de Cerrar sesión. Le pedimos su contraseña, o un código que le enviamos por correo, para confirmar que es usted. Primero termine o cancele lo que siga en curso: un trabajo, una venta o compra en Declutter, o un pedido de Shops. No podemos eliminar una cuenta mientras todavía se esté reteniendo dinero o vaya en camino a usted. Use primero el dinero de sus tarjetas de regalo: se pierde con la cuenta. ¿Solo quiere un descanso de vender? Mejor active el modo ausente en Declutter › Vendiendo. Guardamos los registros de las transacciones según la ley de Luisiana, pero borramos sus datos personales.",
      },
      {
        q: "¿Cómo hago más grandes el texto y los botones?",
        a: "Active Texto y botones más grandes en Perfil › Ajustes › Color y texto. Hace que la app sea más fácil de leer y de tocar: letra más grande y botones más grandes en toda la app.",
      },
      {
        q: "No me llegó el correo de confirmación",
        a: "Revise las carpetas de Spam y Promociones. En la pantalla Revise su correo, toque Reenviar. ¿Sigue sin llegar después de 10 minutos? Comuníquese con soporte y escoja No puedo iniciar sesión.",
      },
      {
        q: "Olvidé mi contraseña",
        a: "En Iniciar sesión, toque ¿Olvidó su contraseña? y le enviamos por correo un enlace para poner una nueva.",
      },
      {
        anchor: "notifications",
        q: "¿Cómo activo o apago los avisos, los correos o los mensajes de texto?",
        a: "Vaya a Perfil › Notificaciones. Cada tipo tiene su propio interruptor. Los mensajes de texto están apagados hasta que active Alertas por texto ahí.",
      },
      {
        q: "¿Cómo cambio mi nombre o mi número de teléfono?",
        anchor: "name-phone",
        a: "Vaya a Perfil › Ajustes › Editar perfil. Ahí están su nombre, foto, teléfono y zona. Toque Guardar al terminar.\n\nSi recibe alertas por texto, siguen llegando a su número anterior hasta que las cambie: toque Cambiarlas a otro número debajo del teléfono y le enviaremos un código al número nuevo.",
      },
    ],
  },
];

// ─── Declutter shipping (twin of declutterShippingCopy.ts) ────────────────────

/** Where "How do I get the item?" sits in the Declutter section (the same position as in FAQ_SECTIONS). */
const DECLUTTER_GET_ITEM_INDEX = 3; // FTU-0862: "What can't I sell?" sits before it.

/** "No se ofrece envío." in that answer becomes this (HELP_SHIPPING_GET_ITEM in Spanish). */
const NO_SHIPPING_ES = "No se ofrece envío.";
const HELP_SHIPPING_GET_ITEM_ES = "Los artículos pequeños también se pueden enviar a una dirección en cualquier parte de EE. UU.";

/** HELP_SHIPPING_ITEMS in Spanish, same order. */
const HELP_SHIPPING_ITEMS_ES: FaqItemEs[] = [
  {
    anchor: "shipping-buy",
    q: "¿Cómo funciona el envío cuando compro?",
    a: "Escoja Envíemelo al pagar y escriba su dirección (cualquiera de los 50 estados o DC). Verá hasta tres opciones de envío, de la más barata a la más cara, y el envío aparece como una línea aparte en su total. Su cargo por servicio se calcula sobre el precio del artículo más el envío. Al principio solo se retiene el monto en su tarjeta: si no se puede comprar la etiqueta, se libera la retención y nunca se le cobra. El vendedor tiene 3 días hábiles para entregarle el paquete a la compañía de envíos, y usted puede rastrearlo en su pedido. Le avisamos cuando se envía y cuando se entrega.",
  },
  {
    anchor: "shipping-problem",
    q: "¿Y si mi paquete no llega, o llega roto?",
    a: "Después de que se entrega, tiene 2 días para revisarlo. Si llegó roto o no es como se describió, reporte un problema en su pedido dentro de esos 2 días: lo revisamos, y se le devuelve todo, envío incluido. Si el vendedor no lo envía a tiempo, la venta se cancela y se le devuelve todo. Si nunca se entrega 10 días después de que la compañía de envíos lo recibió, también se le devuelve todo. Si la compañía de envíos lo devuelve o no lo puede entregar, revisamos el pedido y el dinero sigue retenido hasta que decidamos. Si se pierde o se rompe en el correo, el costo es del vendedor, nunca suyo.",
  },
  {
    anchor: "shipping-sell",
    q: "¿Cómo envío algo que vendí?",
    a: "En Administrar publicación, active Enviarlo: confirme que no lleva nada de la lista de artículos restringidos de USPS (nada de aerosoles, perfume, esmalte de uñas, baterías, fósforos ni encendedores) y escoja la caja en la que cabe. Solo se pueden enviar artículos pequeños, y los aparatos electrónicos y electrodomésticos son solo para recoger. Cuando se vende, la etiqueta se compra por usted: imprímala desde el pedido, empaque el artículo y entrégueselo a la compañía de envíos dentro de 3 días hábiles. Se le paga cuando el comprador ha tenido 2 días después de la entrega para reportar un problema. Si se pierde o llega roto, al comprador se le devuelve todo y la etiqueta se descuenta de su próximo pago. Si no lo envía antes de la fecha límite, la venta se cancela y es una falta en Declutter.",
  },
];

/** withDeclutterShipping for the Spanish sections: matched by position, never by English text. */
export function withDeclutterShippingEs<T extends { topic: string; items: { q: string; a: string }[] }>(sections: T[]): T[] {
  return sections.map((section) => {
    if (section.topic !== "Declutter") return section;
    const items = section.items.flatMap((item, index) =>
      index === DECLUTTER_GET_ITEM_INDEX
        ? [{ ...item, a: item.a.replace(NO_SHIPPING_ES, HELP_SHIPPING_GET_ITEM_ES) }, ...HELP_SHIPPING_ITEMS_ES]
        : [item]);
    return { ...section, items };
  });
}
