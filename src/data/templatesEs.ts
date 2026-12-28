/**
 * JPO-07: the job templates in Spanish. A template fills in the poster's own title and description, so a Spanish reader's
 * are written in Spanish, as a haul-away's and a moving day's already are. Keyed on the template's id; one with no entry
 * stays English, and src/test/jobsPost1227/templates.test.ts fails on it. Titles fit TITLE_MAX.
 */
const TEMPLATES_ES: Record<string, { title: string; description: string }> = {
  "storm-prep-yard": { title: "Preparar el patio para tormenta", description: "Meter los muebles del patio, las macetas y la parrilla, limpiar las hojas de las canaletas y del drenaje, y poner unos sacos de arena en la puerta de atrás. Los sacos ya están aquí." },
  "storm-cleanup-debris": { title: "Llevar ramas a la acera", description: "Recoger las ramas caídas y ponerlas en la acera para que pasen por ellas, y luego rastrillar el patio. No hace falta motosierra." },
  "crawfish-boil-help": { title: "Ayuda en un crawfish boil", description: "Poner las mesas y la estación para hervir, ayudar a lavar y servir, y al final recoger todo y sacar la basura. Unas 40 personas. La olla y el quemador son nuestros." },
  "mardi-gras-festival-help": { title: "Ayuda en Mardi Gras o festival", description: "Ayudar a poner una carpa, sillas y una hielera en la ruta del desfile o en el festival, y guardar todo después. Todo cabe en una camioneta." },
  "back-to-school-move": { title: "Mudanza de regreso a clases", description: "Cargar cajas, un refrigerador pequeño y una cama individual en una camioneta y subirlos a un dormitorio o apartamento. Son dos pisos de escaleras." },
  "holiday-lights": { title: "Colgar luces de Navidad", description: "Colgar luces en el porche, las ventanas de enfrente y los arbustos, y conectarlas a un temporizador. Aquí hay luces y escalera; nada más arriba del primer piso." },
  "holiday-guest-clean": { title: "Limpiar antes de las visitas", description: "Limpiar la cocina, dos baños y la sala, cambiar la cama de visitas y sacar la basura antes de que llegue la familia." },
  "holiday-furniture-move": { title: "Mover muebles para las visitas", description: "Mover un sofá y dos sillones para hacer lugar al árbol y a otra mesa, poner sillas plegables, y regresar todo después de las fiestas." },
  "holiday-lights-down": { title: "Quitar las luces de Navidad", description: "Quitar las luces del porche, las ventanas de enfrente y los arbustos, enrollarlas y guardarlas en las cajas del garaje. Aquí hay escalera; nada más arriba del primer piso." },
  "holiday-tree-haul": { title: "Llevarse el árbol de Navidad", description: "Sacar de la sala un árbol natural de 6 pies, barrer las agujas, y llevarlo a la acera o al lugar donde los reciben. Ya no tiene adornos ni base." },
  "lawn-quarter-acre": { title: "Cortar el pasto de mi patio", description: "Un cuarto de acre. Cortar y orillar junto a la entrada y la banqueta. En bolsa o triturado, como prefiera. La podadora y la gasolina están en el cobertizo." },
  "mount-tv-55": { title: "Colgar una TV de 55 pulgadas", description: "La pared de la sala es de tablaroca con postes. El soporte y los tornillos ya están aquí. Sería bueno esconder los cables, pero no es necesario." },
  "deep-clean-2br": { title: "Limpieza a fondo de 2 recámaras", description: "Unos 900 pies cuadrados, 1 baño, sin mascotas. La cocina y el baño necesitan más atención. Los productos están debajo del fregadero; traiga aspiradora si puede." },
  "flatpack-dresser-assembly": { title: "Armar una cómoda", description: "Cómoda de seis cajones, todavía en la caja. Las instrucciones están en la bolsa. Tengo un destornillador eléctrico si ayuda." },
  "couch-move-stairs": { title: "Subir un sofá dos pisos", description: "Sofá en secciones, dos cojines y un chaise. De la camioneta de afuera a un segundo piso sin elevador. Es trabajo para dos personas." },
  "dog-walk-week": { title: "Pasear a mi perro esta semana", description: "Perro mestizo de 40 libras, amigable y tranquilo con la correa. Dos paseos de 30 minutos al día, de lunes a viernes. Los premios y el arnés están junto a la puerta." },
  "grocery-pharmacy-run": { title: "Hacer compras y farmacia", description: "Una lista corta de unas 15 cosas del supermercado y una receta que recoger en la farmacia de regreso. Yo pago las compras." },
  "paint-bedroom-12x12": { title: "Pintar una recámara de 12×12", description: "Solo las paredes, una mano sobre un color parecido. La pintura y los rodillos están aquí y las paredes están limpias. No hay que tocar las molduras ni el techo." },
  "furniture-delivery-local": { title: "Recoger y entregar una cómoda", description: "Compré una cómoda usada en Metairie y necesito que la traigan a mi casa en Mid-City. Debe caber en una camioneta chica o en una SUV con los asientos abajo." },
  "leaf-cleanup-yard": { title: "Juntar y embolsar las hojas", description: "Patio de enfrente y de atrás, con muchas hojas de roble. El rastrillo y las bolsas están en el garaje. Las bolsas se pueden dejar en la acera." },
};

/** The template as the reader sees it and as it fills the form. */
export function templateInLang<T extends { id: string; title: string; description: string }>(template: T, lang: string): T {
  const es = lang === "es" ? TEMPLATES_ES[template.id] : undefined;
  return es ? { ...template, ...es } : template;
}
