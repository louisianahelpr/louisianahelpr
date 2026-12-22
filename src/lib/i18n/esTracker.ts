/** Spanish for enTracker.ts (F260q): the job tracker's step button. "Ya llegué" matches Home's To-do button. */
import type { enTracker } from "./enTracker";

export const esTracker: Record<keyof typeof enTracker, string> = {
  "trk.act.confirmed": "Ya acepté",
  "trk.act.job_confirmed": "Confirmar este trabajo",
  "trk.act.on_the_way": "Voy en camino",
  "trk.act.arrived": "Ya llegué",
  "trk.act.working": "Empezar a trabajar",
  "trk.act.done": "Marcarlo como hecho",
  "trk.retryLocation": "Intentar mi ubicación otra vez",
  // JOB-259: no new point for 5 minutes while on the way.
  "trk.seen.min": "Visto hace {n} min",
  "trk.seen.hr": "Visto hace {n} h",
  "trk.share.background": "Compartiendo su ubicación con {name} hasta que toque Ya llegué.",
  "trk.share.foreground": "Compartiendo su ubicación con {name} mientras Helpr esté abierto. Déjelo abierto hasta que toque Ya llegué.",
  "trk.share.denied": "La ubicación está apagada, así que {name} no lo puede ver en el mapa. Active la ubicación para Helpr en la configuración del teléfono y toque Intentar otra vez.",
  "trk.share.unavailable": "No podemos obtener su ubicación, así que {name} no lo puede ver en el mapa.",
  "trk.share.retry": "Intentar otra vez",
  "trk.share.posterFallback": "la persona que lo publicó",
  "trk.verdict.noPin": "Ya marcó su llegada. La dirección de este trabajo no tiene un punto en el mapa, así que no podemos comparar su ubicación con ella.",
  "trk.verdict.thenPoster": "La persona que publicó este trabajo ahora toca \"Confirmar que llegó\" para que usted pueda empezar a trabajar.",
  "trk.arrivalWayOut": "Ya le avisamos a {name}. ¿No está? Escríbale, o toque Más, luego Reportar un problema, y elija \"no estaba o no respondía\".", // FTU-0513
};
