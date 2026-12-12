/**
 * VD-2 (owner 12-11, Vinted vs Declutter item 2): everyday words that find each category in the Sell form's category
 * search, so "tissue box" finds Bedding and bath and "towel bar" finds it too, not "No match". English and Spanish,
 * one list per category key (src/lib/declutter/categoryIcons.ts CATEGORIES). Its own module, imported only by
 * CategoryDrillDown.tsx (the sell form), so the item page and Browse never load it.
 *
 * Guard: src/test/vdCategoryWords1211.test.tsx (every category has words in both languages).
 */
export const CATEGORY_WORDS: Record<string, { en: string[]; es: string[] }> = {
  furniture: {
    en: ["couch", "sofa", "chair", "table", "desk", "dresser", "bed frame", "headboard", "nightstand", "bookcase", "bookshelf", "recliner", "ottoman", "cabinet", "armoire", "bench", "stool", "futon", "tv stand", "coffee table", "end table", "rocking chair", "crib mattress", "mattress"],
    es: ["sofa", "silla", "mesa", "escritorio", "comoda", "cabecera", "mesita de noche", "librero", "estante", "reclinable", "gabinete", "ropero", "banco", "taburete", "colchon", "mecedora"],
  },
  appliances: {
    en: ["washer", "dryer", "fridge", "refrigerator", "freezer", "stove", "oven", "microwave", "dishwasher", "air conditioner", "window unit", "dehumidifier", "space heater", "vacuum", "ice maker", "water heater"],
    es: ["lavadora", "secadora", "refrigerador", "nevera", "congelador", "estufa", "horno", "microondas", "lavaplatos", "aire acondicionado", "deshumidificador", "calentador", "aspiradora"],
  },
  electronics: {
    en: ["tv", "television", "laptop", "computer", "monitor", "phone", "tablet", "ipad", "speaker", "headphones", "earbuds", "camera", "game console", "video game", "printer", "router", "charger", "cable", "smart watch", "keyboard", "mouse"],
    es: ["television", "televisor", "computadora", "laptop", "monitor", "telefono", "celular", "tableta", "bocina", "audifonos", "camara", "consola", "videojuego", "impresora", "cargador", "cable"],
  },
  kitchen: {
    en: ["pots", "pans", "skillet", "cast iron", "dishes", "plates", "bowls", "cups", "mugs", "glasses", "silverware", "utensils", "knife block", "blender", "toaster", "coffee maker", "air fryer", "crock pot", "slow cooker", "instant pot", "mixer", "cutting board", "baking", "tupperware", "gumbo pot", "crawfish pot"],
    es: ["ollas", "sartenes", "sarten", "platos", "tazones", "tazas", "vasos", "cubiertos", "utensilios", "licuadora", "tostadora", "cafetera", "freidora de aire", "olla de coccion lenta", "batidora", "tabla de cortar"],
  },
  home_decor: {
    en: ["lamp", "mirror", "rug", "curtains", "blinds", "picture frame", "wall art", "painting", "vase", "candle", "clock", "pillow", "throw pillow", "plant pot", "artificial plant", "wreath", "sign"],
    es: ["lampara", "espejo", "alfombra", "cortinas", "persianas", "marco", "cuadro", "pintura", "florero", "vela", "reloj", "cojin", "maceta", "planta artificial", "letrero"],
  },
  bedding_bath: {
    en: ["sheets", "comforter", "quilt", "blanket", "duvet", "pillowcase", "mattress pad", "towel", "towels", "bath mat", "shower curtain", "towel bar", "towel rack", "tissue box", "toilet paper holder", "soap dish", "toothbrush holder", "hamper", "bathroom"],
    es: ["sabanas", "edredon", "colcha", "cobija", "manta", "funda", "toalla", "toallas", "tapete de baño", "cortina de baño", "toallero", "caja de pañuelos", "portarrollos", "jabonera", "cesto de ropa", "baño"],
  },
  storage_organization: {
    en: ["bins", "storage bin", "tote", "basket", "shelf", "shelving", "closet organizer", "drawer organizer", "hangers", "shoe rack", "rolling cart", "container", "hooks", "garage shelf", "toolbox"],
    es: ["cajas", "contenedor", "canasta", "repisa", "estanteria", "organizador", "ganchos", "perchas", "zapatera", "carrito"],
  },
  tools: {
    en: ["drill", "saw", "circular saw", "hammer", "wrench", "screwdriver", "socket set", "ladder", "pressure washer", "generator", "air compressor", "sander", "nail gun", "tool box", "workbench", "level", "tape measure"],
    es: ["taladro", "sierra", "martillo", "llave", "desarmador", "destornillador", "escalera", "hidrolavadora", "generador", "compresor", "lijadora", "caja de herramientas", "herramientas"],
  },
  outdoor_garden: {
    en: ["lawn mower", "weed eater", "trimmer", "leaf blower", "patio furniture", "patio set", "grill", "smoker", "fire pit", "planter", "garden hose", "sprinkler", "wheelbarrow", "rake", "shovel", "bird feeder", "porch swing", "outdoor chair"],
    es: ["podadora", "cortacesped", "desbrozadora", "sopladora", "muebles de patio", "parrilla", "asador", "ahumador", "fogata", "manguera", "aspersor", "carretilla", "rastrillo", "pala", "jardin"],
  },
  sports_outdoors: {
    en: ["ball", "basketball", "football", "baseball", "softball", "soccer", "golf clubs", "tennis racket", "glove", "bat", "helmet", "cleats", "skateboard", "scooter", "roller skates", "trampoline", "pool float"],
    es: ["pelota", "balon", "baloncesto", "futbol", "beisbol", "palos de golf", "raqueta", "guante", "bate", "casco", "tacos", "patineta", "patines", "trampolin"],
  },
  exercise_fitness: {
    en: ["treadmill", "weights", "dumbbells", "kettlebell", "bench press", "exercise bike", "elliptical", "yoga mat", "resistance bands", "rowing machine", "pull up bar", "gym"],
    es: ["caminadora", "pesas", "mancuernas", "bicicleta estatica", "eliptica", "tapete de yoga", "bandas de resistencia", "gimnasio", "ejercicio"],
  },
  hunting_fishing: {
    en: ["rod", "reel", "fishing pole", "tackle box", "lures", "cast net", "crab trap", "decoy", "tree stand", "deer stand", "hunting blind", "waders", "camo", "game camera", "duck call", "ice chest"],
    es: ["caña de pescar", "carrete", "señuelos", "atarraya", "trampa para cangrejos", "señuelo", "pesca", "caceria", "camuflaje", "botas de pesca"],
  },
  boats_marine: {
    en: ["life jacket", "life vest", "trolling motor", "anchor", "kayak", "paddle", "canoe", "boat seat", "marine battery", "dock line", "rope", "fender", "outboard"],
    es: ["chaleco salvavidas", "motor", "ancla", "kayak", "remo", "canoa", "asiento de lancha", "bateria marina", "lancha", "bote"],
  },
  camping: {
    en: ["tent", "sleeping bag", "camp stove", "lantern", "cooler", "camping chair", "air mattress", "hammock", "backpack", "flashlight", "canteen"],
    es: ["casa de campaña", "tienda de campaña", "bolsa de dormir", "estufa de campamento", "linterna", "hielera", "silla plegable", "colchon inflable", "hamaca", "mochila"],
  },
  bikes: {
    en: ["bike", "bicycle", "bmx", "mountain bike", "beach cruiser", "training wheels", "bike helmet", "bike rack", "tricycle", "trike", "e bike"],
    es: ["bicicleta", "bici", "rueditas", "casco de bicicleta", "portabicicletas", "triciclo"],
  },
  auto_parts: {
    en: ["tires", "tire", "rims", "wheels", "car seat cover", "floor mats", "car battery", "headlight", "truck bed", "tool box", "trailer hitch", "jumper cables", "car stereo", "wiper"],
    es: ["llantas", "llanta", "rines", "tapetes de carro", "bateria de carro", "faro", "enganche", "cables pasacorriente", "estereo", "carro", "auto", "camioneta"],
  },
  baby_kids: {
    en: ["stroller", "car seat", "crib", "high chair", "bassinet", "pack n play", "playpen", "baby carrier", "diaper bag", "bottles", "baby clothes", "kids clothes", "bouncer", "swing", "baby monitor", "booster seat", "changing table"],
    es: ["carriola", "carreola", "silla de carro", "cuna", "silla alta", "corral", "portabebe", "pañalera", "biberones", "ropa de bebe", "ropa de niños", "mecedora de bebe", "columpio", "monitor de bebe"],
  },
  toys_games: {
    en: ["toy", "toys", "lego", "doll", "barbie", "action figure", "board game", "puzzle", "stuffed animal", "plush", "play kitchen", "dollhouse", "nerf", "ride on", "power wheels", "card game", "fidget"],
    es: ["juguete", "juguetes", "muñeca", "figura de accion", "juego de mesa", "rompecabezas", "peluche", "cocinita", "casa de muñecas", "carrito electrico"],
  },
  clothing: {
    en: ["shirt", "t shirt", "pants", "jeans", "dress", "skirt", "shorts", "jacket", "coat", "hoodie", "sweater", "shoes", "boots", "sneakers", "heels", "sandals", "scrubs", "uniform", "costume"],
    es: ["camisa", "playera", "pantalon", "pantalones", "vestido", "falda", "chamarra", "chaqueta", "abrigo", "sudadera", "sueter", "zapatos", "botas", "tenis", "sandalias", "ropa", "uniforme"],
  },
  jewelry_accessories: {
    en: ["necklace", "bracelet", "earrings", "ring", "watch", "purse", "handbag", "wallet", "sunglasses", "belt", "hat", "scarf", "tote bag", "backpack purse"],
    es: ["collar", "pulsera", "aretes", "anillo", "reloj", "bolsa", "bolso", "cartera", "lentes de sol", "cinturon", "sombrero", "gorra", "bufanda"],
  },
  health_beauty: {
    en: ["makeup", "hair dryer", "blow dryer", "flat iron", "straightener", "curling iron", "perfume", "lotion", "skin care", "nail polish", "massager", "razor", "shaver", "scale", "wheelchair", "walker", "cane", "shower chair"],
    es: ["maquillaje", "secadora de pelo", "plancha de pelo", "rizador", "perfume", "crema", "cuidado de la piel", "esmalte", "masajeador", "rasuradora", "bascula", "silla de ruedas", "andadera", "baston"],
  },
  pets: {
    en: ["dog bed", "cat tree", "litter box", "leash", "collar", "dog crate", "kennel", "pet carrier", "aquarium", "fish tank", "bird cage", "dog bowl", "pet gate", "dog house", "dog", "cat"],
    es: ["cama de perro", "arenero", "correa", "collar de perro", "jaula", "transportadora", "pecera", "acuario", "plato de perro", "casa de perro", "perro", "gato", "mascota"],
  },
  office_school: {
    en: ["office chair", "desk lamp", "binder", "backpack", "school supplies", "notebook", "file cabinet", "filing cabinet", "printer paper", "stapler", "whiteboard", "calculator", "pens", "markers"],
    es: ["silla de oficina", "lampara de escritorio", "carpeta", "mochila", "utiles escolares", "cuaderno", "archivero", "engrapadora", "pizarron", "calculadora", "plumas", "marcadores", "escuela", "oficina"],
  },
  books_media: {
    en: ["book", "books", "cookbook", "textbook", "kids books", "dvd", "dvds", "blu ray", "cd", "cds", "vinyl", "records", "magazine", "comic"],
    es: ["libro", "libros", "recetario", "libro de texto", "discos", "pelicula", "peliculas", "revista", "historieta", "comic"],
  },
  crafts_hobbies: {
    en: ["yarn", "fabric", "sewing machine", "paint", "paints", "canvas", "beads", "cricut", "scrapbook", "glitter", "sand art", "embroidery", "knitting", "crochet", "model kit", "stickers"],
    es: ["estambre", "tela", "maquina de coser", "pintura", "pinturas", "lienzo", "chaquira", "cuentas", "diamantina", "brillantina", "bordado", "tejido", "manualidades"],
  },
  musical_instruments: {
    en: ["guitar", "bass", "keyboard", "piano", "drums", "drum set", "violin", "ukulele", "trumpet", "saxophone", "flute", "accordion", "amp", "amplifier", "microphone"],
    es: ["guitarra", "bajo", "teclado", "piano", "bateria", "violin", "ukulele", "trompeta", "saxofon", "flauta", "acordeon", "amplificador", "microfono"],
  },
  collectibles_antiques: {
    en: ["antique", "vintage", "coins", "trading cards", "baseball cards", "pokemon cards", "figurine", "vintage sign", "china", "crystal", "depression glass", "memorabilia", "stamps"],
    es: ["antiguedad", "antiguo", "monedas", "tarjetas coleccionables", "figura", "porcelana", "cristal", "coleccion", "estampillas"],
  },
  holiday_seasonal: {
    en: ["christmas", "christmas tree", "ornaments", "lights", "halloween", "costume", "mardi gras", "beads", "throws", "easter", "thanksgiving", "fall decor", "inflatable", "nativity", "stocking"],
    es: ["navidad", "arbol de navidad", "esferas", "adornos", "luces", "halloween", "disfraz", "carnaval", "collares de carnaval", "pascua", "dia de accion de gracias", "nacimiento", "bota navideña"],
  },
  tailgating_game_day: {
    en: ["canopy", "pop up tent", "folding chair", "team flag", "lsu", "saints", "jersey", "cornhole", "koozie", "tailgate", "ice chest", "cooler", "game day"],
    es: ["toldo", "carpa", "silla plegable", "bandera", "camiseta del equipo", "hielera", "juego"],
  },
  party_events: {
    en: ["party supplies", "balloons", "backdrop", "banner", "tablecloth", "centerpiece", "wedding decor", "birthday", "baby shower", "chafing dish", "string lights", "photo booth"],
    es: ["fiesta", "globos", "fondo", "manteles", "mantel", "centro de mesa", "boda", "cumpleaños", "baby shower", "decoracion de fiesta"],
  },
  moving_supplies: {
    en: ["moving boxes", "boxes", "packing paper", "bubble wrap", "packing tape", "dolly", "hand truck", "furniture pads", "moving blankets", "straps"],
    es: ["cajas de mudanza", "cajas", "papel de embalaje", "plastico de burbujas", "cinta", "diablito", "carretilla de mano", "mantas de mudanza", "mudanza"],
  },
  other: { en: ["misc", "miscellaneous", "anything"], es: ["varios", "otros", "otro"] },
};

/** The same folding the search box uses: lower case, no accents or punctuation, "&" read as "and". */
export function searchWords(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * True when a folded query finds this category through its everyday words, in either language: a word that starts
 * with what was typed ("tiss" finds "tissue box"), or a whole word or phrase inside what was typed ("old tissue box
 * cover" finds "tissue box").
 */
export function categoryWordsMatch(key: string, q: string): boolean {
  if (!q) return false;
  const list = CATEGORY_WORDS[key];
  if (!list) return false;
  return [...list.en, ...list.es].some((w) => {
    const f = searchWords(w);
    return (` ${f}`).includes(` ${q}`) || (f.length >= 3 && (` ${q} `).includes(` ${f} `));
  });
}
