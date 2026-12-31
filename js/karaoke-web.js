// =====================================================================
//  DJ Venga Vieja · Karaoke web
//  El karaoke por turnos con solo un link: sin servidor, sin Spotify y sin cuentas.
//  Comparte con el DJ las reglas (js/cola-karaoke.js) y las canciones (js/karaoke.json).
//  Se publica con publicar-karaoke.ps1. Es público: aquí no van nombres de nadie.
// =====================================================================
const normalizar = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
const $ = (id) => document.getElementById(id);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const KaraokeWeb = {
  cola: [], cantadas: {}, extra: [], base: [],
  actual: null, iVideo: 0, player: null, arranco: false, turno: 0, // turno: lo que quedó de uno anterior se descarta

  get catalogo() { return [...this.base, ...this.extra]; },

  // ---------- Guardado (solo en este aparato) ----------
  leer() {
    try {
      const d = JSON.parse(localStorage.getItem("dj_karaoke_web") || "{}");
      this.cola = d.cola || []; this.cantadas = d.cantadas || {}; this.extra = d.extra || [];
    } catch (_) {}
  },
  guardar() {
    // quien está cantando se guarda de primero: si se recarga la página, no pierde el turno
    const cola = this.actual ? [{ ...this.actual, primero: true }, ...this.cola] : this.cola;
    try { localStorage.setItem("dj_karaoke_web", JSON.stringify({ cola, cantadas: this.cantadas, extra: this.extra })); } catch (_) {}
  },

  // ---------- Anotarse ----------
  async anotar(nombre, con, texto) {
    const suyas = [...this.cola, ...(this.actual ? [this.actual] : [])].filter((x) => normalizar(x.nombre) === normalizar(nombre)).length;
    if (suyas >= ColaKaraoke.MAX_POR_PERSONA) return { error: `${nombre} ya tiene ${ColaKaraoke.MAX_POR_PERSONA} canciones anotadas. Que cante una y pida otra.` };
    const x = { clave: Date.now() + "-" + Math.random().toString(36).slice(2, 7), nombre, con, titulo: "", artista: "", videos: [] };
    const id = ColaKaraoke.idVideo(texto);
    let nota = "";
    if (id) {
      const v = await this.infoVideo(id);
      if (!v.ok) return { error: "Ese video no se puede usar fuera de YouTube. Prueba con otro." };
      Object.assign(x, { titulo: v.titulo || "Su canción", videos: [id], nueva: !!v.titulo });
      if (v.titulo && !v.pista) nota = " Ojo: el video no dice que sea karaoke y puede traer la voz original.";
    } else {
      const c = ColaKaraoke.buscar(texto, this.catalogo);
      if (!c) return { error: `«${texto}» no está en la lista. Toca «búscala en YouTube», copia el enlace y pégalo.` };
      Object.assign(x, { titulo: c.titulo, artista: c.artista, videos: c.videos.slice() });
    }
    this.cola.push(x);
    this.guardar(); this.pintar();
    return { ok: `${nombre} quedó en la lista con «${x.titulo}».${nota}` };
  },
  // Suma a la lista el karaoke de un enlace, sin anotar a nadie
  async sumar(texto) {
    const id = ColaKaraoke.idVideo(texto);
    if (!id) return { error: "Para sumar una canción, pega el enlace de un karaoke de YouTube." };
    const v = await this.infoVideo(id);
    if (!v.ok) return { error: "Ese video no se puede usar fuera de YouTube. Prueba con otro." };
    if (!v.titulo) return { error: "No pude leer el nombre del video. Prueba otra vez." };
    const ya = this.catalogo.find((c) => c.videos.includes(id));
    if (ya) return { error: `Ya está en la lista: «${ya.titulo}».` };
    this.extra = [...this.extra, { titulo: v.titulo, artista: "", videos: [id] }].slice(-300);
    this.guardar(); this.pintar();
    return { ok: `«${v.titulo}» ya está en la lista.` + (v.pista ? "" : " Ojo: el video no dice que sea karaoke y puede traer la voz original.") };
  },
  async infoVideo(id) {
    const [titulo, sirve] = await Promise.all([
      fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + id))
        .then(async (r) => (r.ok ? (await r.json()).title || "" : null)).catch(() => ""),
      this.probarVideo(id),
    ]);
    return { ok: titulo !== null && sirve, titulo: ColaKaraoke.limpiarTitulo(titulo), pista: ColaKaraoke.esPista(titulo) };
  },
  // Lo toca un instante, mudo y fuera de la vista: es la única forma de saber si el dueño lo permite aquí
  async probarVideo(id) {
    try { await this.cargarAPI(); } catch (_) { return true; }
    const caja = document.createElement("div"), div = document.createElement("div");
    caja.style.cssText = "position:fixed;left:-400px;top:0;width:240px;height:200px";
    caja.append(div); document.body.append(caja);
    let p;
    const sirve = await new Promise((ok) => {
      setTimeout(() => ok(true), 8000); // ni error ni imagen (red lenta, anuncio): no se descarta
      p = new YT.Player(div, { width: 240, height: 200, videoId: id, playerVars: { mute: 1, playsinline: 1, origin: location.origin },
        events: { onReady: (e) => { e.target.mute(); e.target.playVideo(); }, onStateChange: (e) => { if (e.data === 1) ok(true); }, onError: () => ok(false) } });
    });
    try { p.destroy(); } catch (_) {}
    caja.remove();
    return sirve;
  },
  async cargarAPI() {
    if (window.YT?.Player) return;
    if (!document.querySelector('script[src*="iframe_api"]')) {
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      document.head.append(s);
    }
    for (let i = 0; i < 75; i++) { if (window.YT?.Player) return; await dormir(200); }
    document.querySelector('script[src*="iframe_api"]')?.remove(); // para poder reintentar
    throw new Error("YouTube no cargó");
  },

  // ---------- Los turnos ----------
  // Presenta a quien sigue y espera el toque: da tiempo de pasar el micrófono,
  // y los celulares solo dejan sonar un video después de un toque.
  presentar(titulo = "Ahora canta") {
    const x = ColaKaraoke.ordenar(this.cola, this.cantadas)[0];
    if (!x) return this.salir("Ya cantaron todos. ¿Quién sigue?");
    this.turno++;
    this.quitarPlayer();
    this.cola = this.cola.filter((y) => y !== x);
    this.actual = x; this.iVideo = 0; this.arranco = false;
    $("escena").hidden = false; $("presentacion").hidden = false; $("cantar").hidden = false;
    $("preTitulo").textContent = titulo;
    $("preNombre").textContent = x.nombre + (x.con ? " y " + x.con : "");
    $("preCancion").textContent = x.titulo + (x.artista ? " · " + x.artista : "");
    $("cantar").focus();
    this.guardar(); this.pintar();
    this.cargarAPI().catch(() => {});
  },
  async cantar() {
    const t = ++this.turno;
    $("cantar").hidden = true; $("preTitulo").textContent = "Cargando…";
    try { await this.cargarAPI(); } catch (_) {
      if (t !== this.turno) return;
      $("cantar").hidden = false; $("preTitulo").textContent = "YouTube no cargó. Revisa el internet y toca otra vez.";
      return;
    }
    if (t !== this.turno || !this.actual) return;
    this.quitarPlayer();
    this.arranco = false;
    const div = document.createElement("div");
    $("video").replaceChildren(div);
    $("presentacion").hidden = true;
    const p = this.player = new YT.Player(div, {
      width: "100%", height: "100%", videoId: this.actual.videos[this.iVideo],
      playerVars: { autoplay: 1, playsinline: 1, rel: 0, iv_load_policy: 3, origin: location.origin },
      events: {
        onReady: () => { if (t === this.turno) p.playVideo(); },
        onStateChange: (e) => {
          if (t !== this.turno) return;
          if (e.data === 1) { this.arranco = true; try { p.unloadModule("captions"); } catch (_) {} } // los subtítulos tapan la letra
          else if (e.data === 0 && this.arranco) this.fin();
          $("pausa").textContent = e.data === 2 ? "Seguir" : "Pausa";
        },
        onError: () => { if (t === this.turno) this.fallo(); },
      },
    });
    this.pintar();
  },
  fallo() {
    if (++this.iVideo < this.actual.videos.length) return this.cantar(); // hay otro video de la misma canción
    const x = this.actual;
    this.actual = null;
    if (this.cola.length) return this.presentar(`El video de ${x.nombre} no abrió. Ahora canta`);
    this.salir(`El video de «${x.titulo}» no abrió. Prueba con otro enlace.`);
  },
  fin() {
    const x = this.actual, id = x.videos[this.iVideo], k = normalizar(x.nombre);
    this.cantadas[k] = (this.cantadas[k] || 0) + 1;
    if (x.nueva && !this.catalogo.some((c) => c.videos.includes(id))) this.extra = [...this.extra, { titulo: x.titulo, artista: "", videos: [id] }].slice(-300);
    this.actual = null;
    this.presentar(`¡Bravo, ${x.nombre}! Ahora canta`);
  },
  saltar() {
    this.actual = null; // no cuenta como cantada
    this.presentar();
  },
  salir(mensaje = "") {
    this.turno++;
    if (this.actual) this.cola.unshift({ ...this.actual, primero: true }); // conserva su turno
    this.actual = null;
    this.quitarPlayer();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    $("escena").hidden = true;
    this.guardar(); this.pintar(); this.decir(mensaje);
  },
  quitarPlayer() {
    try { this.player?.destroy(); } catch (_) {}
    this.player = null;
    $("video").replaceChildren();
    $("pausa").textContent = "Pausa";
  },

  // ---------- Pantalla ----------
  decir(t) { $("mensaje").textContent = t || ""; },
  pintar() {
    const orden = ColaKaraoke.ordenar(this.cola, this.cantadas);
    $("lista").replaceChildren(...orden.map((x) => {
      const li = document.createElement("li"), d = document.createElement("div"), b = document.createElement("b"), s = document.createElement("span"), q = document.createElement("button");
      b.textContent = x.nombre + (x.con ? " y " + x.con : "");
      s.textContent = x.titulo;
      q.type = "button"; q.textContent = "Quitar"; q.setAttribute("aria-label", `Quitar a ${x.nombre}, ${x.titulo}`);
      q.onclick = () => { this.cola = this.cola.filter((y) => y !== x); this.guardar(); this.pintar(); };
      d.append(b, s); li.append(d, q);
      return li;
    }));
    $("empezar").hidden = !orden.length;
    $("reiniciar").hidden = !orden.length && !Object.keys(this.cantadas).length;
    const canciones = this.catalogo.slice().sort((a, b) => a.titulo.localeCompare(b.titulo, "es"));
    $("canciones").replaceChildren(...canciones.map((c) => { const o = document.createElement("option"); o.value = [c.titulo, c.artista].filter(Boolean).join(" · "); return o; }));
    $("catalogo").replaceChildren(...canciones.map((c) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = [c.titulo, c.artista].filter(Boolean).join(" · ");
      b.onclick = () => { $("cual").value = b.textContent; $("quien").focus(); $("anotar").scrollIntoView({ block: "center" }); };
      return b;
    }));
    $("cajaSumadas").hidden = !this.extra.length;
    $("sumadas").replaceChildren(...this.extra.map((c) => {
      const li = document.createElement("li"), d = document.createElement("div"), q = document.createElement("button");
      d.textContent = c.titulo;
      q.type = "button"; q.textContent = "Quitar"; q.setAttribute("aria-label", `Quitar ${c.titulo} de la lista`);
      q.onclick = () => { this.extra = this.extra.filter((y) => y !== c); this.guardar(); this.pintar(); };
      li.append(d, q);
      return li;
    }));
    const sig = ColaKaraoke.ordenar(this.cola, this.actual ? { ...this.cantadas, [normalizar(this.actual.nombre)]: (this.cantadas[normalizar(this.actual.nombre)] || 0) + 1 } : this.cantadas);
    $("ahora").textContent = this.actual ? `Canta ${this.actual.nombre}${sig[0] ? ` · Sigue ${sig[0].nombre}` : ""}` : "";
    const cantando = !!this.player;
    $("pausa").disabled = $("repetir").disabled = !cantando;
  },

  async iniciar() {
    this.leer();
    try { this.base = (await (await fetch("js/karaoke.json")).json()).canciones.filter((c) => c.titulo && c.videos?.length); }
    catch (_) { this.decir("No pude cargar la lista de canciones. Puedes pegar enlaces de YouTube."); }
    this.pintar();
    $("anotar").addEventListener("submit", async (e) => {
      e.preventDefault();
      const nombre = $("quien").value.trim(), texto = $("cual").value.trim();
      if (!nombre || !texto || $("btnAnotar").disabled) return;
      $("btnAnotar").disabled = $("sumar").disabled = true;
      this.decir(ColaKaraoke.idVideo(texto) ? "Probando el video…" : "");
      try {
        const r = await this.anotar(nombre, $("con").value.trim(), texto);
        this.decir(r.ok || r.error);
        if (r.ok) { $("anotar").reset(); }
      } finally { $("btnAnotar").disabled = $("sumar").disabled = false; }
    });
    $("sumar").onclick = async () => {
      const texto = $("cual").value.trim();
      $("btnAnotar").disabled = $("sumar").disabled = true;
      this.decir(ColaKaraoke.idVideo(texto) ? "Probando el video…" : "");
      try {
        const r = await this.sumar(texto);
        this.decir(r.ok || r.error);
        if (r.ok) $("cual").value = "";
      } finally { $("btnAnotar").disabled = $("sumar").disabled = false; }
    };
    $("buscar").addEventListener("click", () => {
      const t = $("cual").value.trim();
      $("buscar").href = "https://www.youtube.com/results?search_query=" + encodeURIComponent(("karaoke " + (/https?:/.test(t) ? "" : t)).trim());
    });
    $("empezar").onclick = () => this.presentar();
    $("cantar").onclick = () => this.cantar();
    $("pausa").onclick = () => { try { this.player.getPlayerState() === 1 ? this.player.pauseVideo() : this.player.playVideo(); } catch (_) {} };
    $("repetir").onclick = () => { try { this.player.seekTo(0, true); this.player.playVideo(); } catch (_) {} };
    $("siguiente").onclick = () => this.saltar();
    $("salir").onclick = () => this.salir();
    $("completa").hidden = !document.fullscreenEnabled;
    $("completa").onclick = () => (document.fullscreenElement ? document.exitFullscreen() : $("escena").requestFullscreen()).catch(() => {});
    $("reiniciar").onclick = () => {
      if (!confirm("¿Borrar los turnos y la cuenta de quién ha cantado? Las canciones que agregaron se quedan.")) return;
      this.cola = []; this.cantadas = {}; this.guardar(); this.pintar(); this.decir("");
    };
    $("compartir").onclick = async () => {
      const url = location.origin + location.pathname;
      try {
        if (navigator.share) await navigator.share({ title: document.title, url });
        else { await navigator.clipboard.writeText(url); $("compartir").textContent = "Enlace copiado"; setTimeout(() => { $("compartir").textContent = "Compartir"; }, 2500); }
      } catch (_) {}
    };
  },
};
KaraokeWeb.iniciar();
