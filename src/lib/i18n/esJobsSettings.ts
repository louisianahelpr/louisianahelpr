/** Spanish for enJobsSettings.ts (audit 12-1 High #9): /jobs/settings. Plain, "usted". */
import type { enJobsSettings } from "./enJobsSettings";
import { wrappedSeasonLabel } from "@/lib/format";

const season = wrappedSeasonLabel();

export const esJobsSettings: Record<keyof typeof enJobsSettings, string> = {
  "jset.pageTitle": "Ajustes de trabajos — Helpr",
  "jset.group.post": "Cuando publica",
  "jset.group.work": "Cuando trabaja",
  "jset.saved_helpers.label": "Helprs guardados",
  "jset.saved_helpers.desc": "Vuelva a contratar a sus favoritos con una oferta directa",
  "jset.auto-tip.label": "Después de un trabajo",
  "jset.auto-tip.desc": "Elija una propina automática, y si quiere aprobar los trabajos en cuanto se marcan como hechos",
  "jset.str-settings.label": "Automatización para anfitriones",
  "jset.str-settings.desc": "Prepare una limpieza lista para publicar cuando salga el huésped de Airbnb / VRBO",
  "jset.pets.label": "Mis mascotas",
  "jset.pets.desc": "Comparta lo que necesitan sus mascotas con quien las cuide o las pasee",
  "jset.home-history.label": "Historial de la casa",
  "jset.home-history.desc": "Cada trabajo hecho en su casa, como arreglos y limpiezas, en una lista",
  "jset.schedule.label": "Calendario",
  "jset.schedule.desc": "Trabajos que publicó y trabajos en los que ayuda",
  "jset.availability.label": "Disponibilidad",
  "jset.availability.desc": "Horario semanal y la señal de disponible ahora",
  "jset.instant-book.label": "Reserva inmediata",
  "jset.instant-book.desc": "Deje que lo reserven ya, a su precio más bajo (privado)",
  "jset.credentials.label": "Licencias y seguro",
  "jset.credentials.desc": "Muéstrelos para trabajos que piden licencia",
  "jset.work-record.label": "Historial de trabajo",
  "jset.work-record.desc": "Un registro de lo que ha ganado aquí, para mostrar a un arrendador o prestamista",
  "jset.job-reminders.label": "Notificaciones",
  "jset.job-reminders.desc": "Elija qué recordatorios de trabajos recibe",
  "jset.wrapped.label": season.isYearEnd ? `Su resumen de ${season.year}` : `Su ${season.year} hasta ahora`,
  "jset.wrapped.desc": "Su año en Helpr: trabajos, ganancias y reseñas",
  "jset.group.both": "Todos sus trabajos",
};
