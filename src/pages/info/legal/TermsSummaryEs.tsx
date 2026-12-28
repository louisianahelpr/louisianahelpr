import { useContext } from "react";
import { ChevronDown, Languages } from "lucide-react";
import { PolicySearchContext } from "@/components/policy/CollapsedPolicy";
import { SHARE_JOB_PHOTOS_LABEL } from "@/lib/jobPhotosConsent";
import { BUMP_PRICE_WORDS_ES } from "@/lib/declutter/bumpPrices";
import { DECLUTTER_BUYER_FEE_PERCENT, DECLUTTER_BUYER_FEE_FIXED_CENTS } from "@/lib/declutter/money";

/**
 * F260r (owner 11-11 ~2:10 PM, "Spanish everything"): a Spanish summary of the Terms, marked as a courtesy
 * translation. The English Terms stay the legal text; this card says so in its first line. It mirrors "The short
 * version" (TldrCard in TermsSection.tsx) point for point, with the same live inputs (the ID switch, the Declutter buyer's fee numbers checkout charges), so it never states a fee or
 * an ID rule the English does not.
 *
 * Always on the Terms tab (an English reader can find it too); open when the member or visitor has chosen Spanish.
 * Guard: src/test/termsSpanishSummary.test.tsx.
 */
export const COURTESY_NOTE_ES = "Traducción de cortesía. La versión en inglés de los Términos es la que rige.";

const buyerFeeEs = `${DECLUTTER_BUYER_FEE_PERCENT}% del precio del artículo y de cualquier envío o cargo de entrega del vendedor, más ${
  DECLUTTER_BUYER_FEE_FIXED_CENTS < 100 ? `${DECLUTTER_BUYER_FEE_FIXED_CENTS} centavos` : `$${(DECLUTTER_BUYER_FEE_FIXED_CENTS / 100).toFixed(2)}`
}`;

function termsSummaryEsItems({ idOn, posterPaysNothing }: { idOn: boolean; posterPaysNothing: boolean }): string[] {
  return [
    `Debe tener 18 años o más. Cada cuenta verifica su correo electrónico antes de publicar o aceptar trabajos.${
      idOn
        ? " También verifica una identificación con foto, una sola vez por cuenta: la primera vez que envía una oferta a un Helpr, lo contratan o hace una entrega."
        : ""
    }`,
    "Louisiana Helpr conecta a las personas. No hacemos los trabajos nosotros mismos y no somos responsables de cómo quede el trabajo.",
    // V-597 (audit 12-3): split like the English short version, one point for hiring and one for doing jobs.
    posterPaysNothing
      ? "Contratar: publicar un trabajo no tiene cargo por trabajo. Si contrata, paga el precio del trabajo, cualquier bono de urgencia que decida agregar para un sí más rápido, y el impuesto sobre las ventas donde aplique. No se agrega nada más."
      : "Quien publica paga el precio del trabajo más la tarifa de servicio que se muestra al pagar, antes de pagar.",
    "Hacer trabajos: Louisiana Helpr se queda con una tarifa de servicio de cada pago a un Helpr; un Helpr siempre ve cuánto va a recibir antes de postularse.",
    `En Declutter, el comprador paga una tarifa de servicio de ${buyerFeeEs}, una vez por compra; el vendedor recibe el precio completo del artículo. Destacar un artículo arriba es opcional: ${BUMP_PRICE_WORDS_ES}.`,
    "Las cancelaciones, las disputas y las reglas de conducta están en la pestaña Community Rules (Reglas de la comunidad) y forman parte de este acuerdo.",
    "Los Helprs son contratistas independientes, no empleados.",
    "Usted usa Louisiana Helpr bajo su propio riesgo. No somos responsables de pérdidas, robos, daños ni lesiones.",
    "Si alguien presenta un reclamo contra nosotros por sus trabajos o por algo que usted hizo, usted acepta cubrir nuestros costos.",
    "Para ayudar a protegerlo, guardamos el dinero mientras se hace un trabajo, ocultamos los mensajes con amenazas y le permitimos reportar o bloquear a cualquier persona.",
    `Podemos compartir fotos de antes y después de los trabajos, nunca su dirección, y solo mientras las dos personas tengan activada esta opción. Viene activada. Para decir que no, apague “${SHARE_JOB_PHOTOS_LABEL}” en Settings (Ajustes).`,
  ];
}

export function TermsSummaryEs({ open, idOn, posterPaysNothing }: { open: boolean; idOn: boolean; posterPaysNothing: boolean }) {
  const query = useContext(PolicySearchContext);
  if (query.trim()) return null;
  return (
    <details lang="es" open={open} data-terms-summary-es="" className="group rounded-[20px] border border-border bg-card p-5">
      <summary className="flex cursor-pointer items-center gap-2 text-ds-13 font-sans font-semibold min-h-11" style={{ color: "hsl(var(--ink-deep))" }}>
        <Languages className="w-4 h-4 shrink-0" aria-hidden style={{ color: "hsl(var(--bark))" }} />
        Resumen de los Términos en español
        {/* V-040 (visual audit 12-03): closed, the card read as an empty heading. It says what a tap does and
            wears the app's open/close chevron. */}
        <span aria-hidden className="ml-auto inline-flex shrink-0 items-center gap-1 text-ds-12 font-semibold" data-summary-es-open="" style={{ color: "hsl(var(--bark))" }}>
          <span className="group-open:hidden">Leer en español</span>
          <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <p className="mt-2 text-ds-13 font-sans font-semibold" data-courtesy-note="" style={{ color: "hsl(var(--ink-deep))" }}>
        {COURTESY_NOTE_ES}
      </p>
      <ul className="mt-3 space-y-1.5 text-ds-13 font-sans" style={{ color: "hsl(var(--ink-deep))" }}>
        {termsSummaryEsItems({ idOn, posterPaysNothing }).map((item) => (
          <li key={item} className="flex gap-2.5 leading-relaxed">
            <span className="shrink-0 w-1.5 h-1.5 rounded-full mt-[8px]" style={{ background: "hsl(var(--bark))" }} />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
