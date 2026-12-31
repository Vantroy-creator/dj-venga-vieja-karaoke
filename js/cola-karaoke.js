// =====================================================================
//  DJ Venga Vieja · Reglas del karaoke, sin pantalla ni sonido
//  Las comparten el DJ (js/karaoke.js) y el karaoke web (js/karaoke-web.js):
//  un cambio aquí vale para los dos. Se publica: no pongan nombres de nadie.
// =====================================================================
const ColaKaraoke = {
  MAX_POR_PERSONA: 3,

  // ID de un video a partir de un link de YouTube; "" si no es uno
  idVideo(texto) {
    const m = String(texto || "").match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|embed\/|live\/))([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/);
    return m ? m[1] : "";
  },

  // Canción del catálogo que corresponde a un texto escrito a mano o elegido de la lista
  buscar(texto, catalogo) {
    const t = normalizar(texto).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    if (!t) return null;
    const limpio = (s) => normalizar(s).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    const exacta = catalogo.find((c) => limpio(c.titulo) === t || limpio(`${c.titulo} ${c.artista}`) === t);
    if (exacta) return exacta;
    // el título completo dentro de lo escrito («quiero el rey de vicente»): gana el más largo
    // y lo que sobra es el artista o palabras de relleno («El Rey León» no es «El Rey»)
    const relleno = "quiero cantar cantemos pon ponme la el los las una un cancion karaoke pista de del con por y version".split(" ");
    const dentro = catalogo.filter((c) => {
      const tit = limpio(c.titulo);
      if (!tit || !` ${t} `.includes(` ${tit} `)) return false;
      const vale = new Set([...relleno, ...limpio(c.artista).split(" ")]);
      return ` ${t} `.replace(` ${tit} `, " ").split(" ").filter(Boolean).every((w) => vale.has(w));
    });
    const hallada = dentro.sort((a, b) => b.titulo.length - a.titulo.length)[0] || null;
    if (hallada) return hallada;
    // las aprendidas llevan el título del video («Queen - Bohemian Rhapsody»): bastan dos palabras y que estén todas
    const claves = t.split(" ").filter((w) => w && !relleno.includes(w));
    if (claves.length < 2) return undefined;
    return catalogo.find((c) => !c.artista && claves.every((w) => limpio(c.titulo).split(" ").includes(w)));
  },

  // ¿El título del video dice que es una pista? (y no una versión cantada)
  esPista(titulo) {
    const t = normalizar(titulo);
    return /karaoke|instrumental|\bpista\b|playback|backing track|sin voz/.test(t) && !/cantado|con voz|voz guia|reaccion|tutorial/.test(t);
  },
  // «Queen - Bohemian Rhapsody (Karaoke Version)» → «Queen - Bohemian Rhapsody»
  limpiarTitulo(titulo) {
    return String(titulo || "").replace(/[([][^)\]]*(karaoke|instrumental|letra|lyrics|pista)[^)\]]*[)\]]/gi, "")
      .replace(/\b(versi[oó]n karaoke|karaoke version|karaoke)\b/gi, "").replace(/\s+/g, " ").replace(/^[\s|·:*-]+|[\s|·:*-]+$/g, "").slice(0, 80);
  },
  // De los resultados de YouTube, los que son pistas de lo que pidieron, en orden
  elegirPistas(texto, resultados) {
    const palabras = normalizar(texto).replace(/[^a-z0-9ñ ]/g, " ").split(" ").filter((w) => w.length > 2 && w !== "karaoke");
    return resultados.filter((r) => /^[A-Za-z0-9_-]{11}$/.test(r.id) && this.esPista(r.titulo)
      && (!palabras.length || palabras.some((w) => normalizar(r.titulo).includes(w))));
  },

  // Turno justo: canta primero quien menos ha cantado; a igualdad, quien se anotó antes.
  // Se simula turno por turno, para que quien pide tres canciones no las cante seguidas.
  ordenar(cola, cantadas) {
    const n = { ...cantadas }, quedan = cola.slice(), orden = [];
    const veces = (x) => n[normalizar(x.nombre)] || 0;
    while (quedan.length) {
      let k = quedan.findIndex((x) => x.primero);
      if (k < 0) { k = 0; for (let i = 1; i < quedan.length; i++) if (veces(quedan[i]) < veces(quedan[k])) k = i; }
      const [x] = quedan.splice(k, 1);
      orden.push(x);
      n[normalizar(x.nombre)] = veces(x) + 1;
    }
    return orden;
  },
};
