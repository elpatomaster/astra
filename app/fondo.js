/* Fondo vivo de la app: UNA instancia de Vida (vida/vida.js) detrás de todo, en <canvas id="vida">.
   UNA sola escena (horizonte) en todos los modos: el fondo no cambia ni se mueve al cambiar de pestaña, scrollear o mover el mouse (senal y bruma quedan para el muestrario). Anima aunque el sistema pida movimiento reducido (solo el viento del pasto).
   Se alimenta SOLO con eventos que la app ya emite (no hay pedidos nuevos):
     jv-vista       (app.js, ir)                     -> qué escena
     jv-code        (paleta.js, sesiones de Code)    -> actividad por sesiones ocupadas; pulso cuando una termina
     jv-evento      (app.js, long-poll)              -> "escribiendo" con fase = actividad; "aviso" = pulso
     jv-red         (paleta.js) y online/offline     -> conexión
     submit del composer (#composer)                 -> pulso al enviar
   Se oculta (display:none: el motor se pausa solo) donde tapa o molesta: terminal y modo voz. Con la pestaña oculta o
   prefers-reduced-motion lo resuelve el motor (pausa / un cuadro quieto). Nada inline: solo CSSOM, clases y Element.animate.
   Costo (medido, 1440 con GPU, app en reposo): horizonte ~3 %, bruma ~2 %, senal ~5 % de un núcleo. Tres frenos, todos aquí
   (el motor y las escenas no se tocan): (1) fps propios más bajos que los de la escena; (2) sin tocar nada durante 10 s se
   dibuja un cuadro de cada dos; (3) un medidor de cuadros: si la página no llega a 45 fps (celu viejo, sin GPU) la escena cede
   de a un escalón o dos (mitad, cuarto, octavo, quieta) y no vuelve a subir. Con la ventana sin foco no se dibuja. */
import { crearVida } from "./vida/vida.js";
import { horizonte } from "./vida/escenas/horizonte.js";
import { senal } from "./vida/escenas/senal.js";
import { bruma } from "./vida/escenas/bruma.js";
import { dur, curva, reducido } from "./movimiento.js";
import { grande, observarAgentes } from "./orbe_grande.js";

const ESCENAS = { horizonte, senal, bruma };
const BASE = .18, FOCO0 = [.5, .36];
const FPS = { horizonte: 20, senal: 8, bruma: 15 };   // por debajo de los de cada escena (30 / 20 / 24)
const DUR_LUZ = 2600;   // la escena tarda más que la interfaz (1 s): amanece y atardece
const OCIOSO_MS = 10000, VENTANA_MS = 1500, FPS_MIN = 45, NIVEL_QUIETA = 4;
const lienzo = document.getElementById("vida");
const html = document.documentElement;

/* qué escena va con cada vista (la entrada -sin vista- es horizonte) */
export function escenaDe(vista) {
  return "horizonte";   // una sola escena en todos los modos: cambiar de pestaña no cambia ni reinicia el fondo (pedido del dueño 2026-12-07)
}

if (lienzo) {
  let vida = null, actual = "", pedida = "", ficha = 0, foco = FOCO0;
  let ocupadas = 0, escribiendo = 0, conexion = true;
  let montajes = 0, cambiando = false;   // montajes: cuántas veces se armó la escena (un cambio de luz NO suma)
  let nivel = 0, entrada = performance.now(), saltar = 0, listo = false;   // freno por cuadros, última interacción, cuenta de cuadros salteados

  /* la escena, envuelta: dibuja solo cuando toca (ver arriba). El primer cuadro tras iniciar() siempre se dibuja. */
  function envolver(nombre) {
    const e = ESCENAS[nombre];
    return {
      fps: FPS[nombre] || e.fps,
      iniciar: m => { listo = false; return e.iniciar(m); },
      dibujar: (c, d, s) => {
        if (listo && !s.quieto && !s.mezclando) {   // en pleno cambio de luz se dibuja todo cuadro
          if (nivel >= NIVEL_QUIETA || !document.hasFocus()) return;
          const div = 1 << Math.max(nivel, performance.now() - entrada > OCIOSO_MS ? 1 : 0);
          if (div > 1 && ++saltar % div) return;
        }
        e.dibujar(c, d, s); listo = true;
      }
    };
  }

  const actividad = () => Math.min(1, Math.max(BASE + Math.min(.6, ocupadas * .22), escribiendo));
  const empujar = () => { if (vida) vida.poner({ actividad: actividad(), conexion, foco }); };

  /* el foco de la escena es el centro del orbe grande (Entrada y Hoy lo declaran con JVFondo.foco(el)); sin él, el primer .inicio-orbe que se vea */
  let focoEl = null, focoRO = null, midiendo = 0;
  function medirFoco() {
    midiendo = 0;
    const visto = e => { const r = e && e.isConnected && e.getClientRects().length ? e.getBoundingClientRect() : null; return r && r.width ? r : null; };
    const vc = document.getElementById("v-chat"), charla = vc && !vc.hidden && vc.querySelector("#log .msg");
    const arriba = !vc || vc.scrollTop < 2;   // el orbe de Hoy se corre con el scroll: solo se mide en reposo
    const r = charla || !arriba ? null : visto(focoEl) || [].map.call(document.querySelectorAll(".inicio-orbe"), visto).find(Boolean) || null;
    if (r) foco = [(r.left + r.width / 2) / innerWidth, (r.top + r.height / 2) / innerHeight];
    ponerOrbeFondo(false);   // sin orbe a la vista el halo se queda donde estaba: no viaja al cambiar de modo ni al scrollear
    empujar();
  }
  const pedirFoco = () => { if (!midiendo) midiendo = requestAnimationFrame(medirFoco); };   // el orbe de Hoy se mueve con el scroll del chat
  function ponerFoco(el) {
    if (focoRO) focoRO.disconnect();
    focoEl = el || null; focoRO = null;
    if (el && window.ResizeObserver) { focoRO = new ResizeObserver(pedirFoco); focoRO.observe(el); }
    medirFoco();
  }

  /* El orbe de fondo (ORBE-FONDO-1): con la charla empezada el orbe grande de Hoy no se va: queda detrás de los mensajes, tenue, en el foco
     de la escena (donde estaba), con sus bolitas de agentes. Solo en el chat con mensajes; en las demás vistas no se ve. */
  let sitioOrbe = null, orbeFondo = null;
  function ponerOrbeFondo(animar) {
    const vc = document.getElementById("v-chat"), charla = !!(vc && !vc.hidden && vc.querySelector("#log .msg") && vistaAct === "chat");
    const quiero = charla && !html.classList.contains("sin-fondo") && !!window.JVOrbe;
    if (!quiero) { if (sitioOrbe && !sitioOrbe.hidden) sitioOrbe.hidden = true; return; }
    if (!sitioOrbe) {
      sitioOrbe = document.createElement("div"); sitioOrbe.id = "orbe-fondo"; sitioOrbe.className = "orbe-sitio orbe-sitio-g"; sitioOrbe.setAttribute("aria-hidden", "true"); sitioOrbe.hidden = true;
      orbeFondo = grande(sitioOrbe); document.body.append(sitioOrbe);
      const S = window.JV && window.JV.nucleo && window.JV.nucleo.S;
      if (S && S.permiso === "todo") observarAgentes(orbeFondo.orbe);
    }
    sitioOrbe.style.setProperty("left", foco[0] * innerWidth + "px"); sitioOrbe.style.setProperty("top", foco[1] * innerHeight + "px");
    if (sitioOrbe.hidden) {
      sitioOrbe.hidden = false;
      if (animar && !reducido() && sitioOrbe.animate) sitioOrbe.animate([{ opacity: 1 }, { opacity: .4 }], { duration: dur(5), easing: curva("salida") });   // recién salido de Hoy: baja de intensidad, no aparece de golpe
    }
  }

  function crear() {
    if (vida) vida.destruir();
    if (document.documentElement.classList.contains("globo")) { vida = null; return; }   // el globo de consulta rápida no lleva escena: ni se dibuja ni gasta cuadros
    lienzo.dataset.escena = actual;   // antes de crear: la escena lee sus colores del lienzo
    vida = crearVida(lienzo, envolver(actual), { foco, actividad: actividad(), conexion, siempre: true, fijo: true });   // siempre: el viento del pasto se ve aunque Windows tenga los efectos de animación apagados; fijo: sin paralaje
    montajes++;
    if (cambiando) vida.colorear(sonda(), 0);   // se armó a mitad del fundido de la página: que tome los colores finales
  }

  /* los colores FINALES de la luz vigente. La página se funde ~1 s, así que el lienzo todavía lee tonos intermedios: un nodo oculto
     con los mismos tokens y los atributos ya cambiados da el destino exacto (ver #vida-sonda en css/base.css) */
  function sonda() {
    let n = document.getElementById("vida-sonda");
    if (!n) { n = document.createElement("div"); n.id = "vida-sonda"; n.setAttribute("aria-hidden", "true"); document.body.append(n); }
    n.dataset.tema = html.dataset.tema || ""; n.dataset.luz = html.dataset.luz || ""; n.dataset.escena = actual;
    const cs = getComputedStyle(n), v = k => cs.getPropertyValue("--vida-" + k).trim();
    return { fondo: v("fondo"), tinta: v("tinta"), luz: v("luz"), acento: v("acento") };
  }
  /* luz.js avisa: cambió data-luz. La escena sigue viva (mismo lienzo, mismo estado) y sus colores pasan de unos a otros */
  document.addEventListener("jv-luz", e => {
    const d = e.detail || {};
    cambiando = true; clearTimeout(cambiando_t); cambiando_t = setTimeout(() => { cambiando = false; }, 1200);
    if (vida) vida.colorear(sonda(), d.animar === false || reducido() || html.classList.contains("sin-fondo") ? 0 : DUR_LUZ);
  });
  let cambiando_t = 0;

  function escena(nombre) {
    pedida = nombre;
    if (nombre === actual) return;
    const mio = ++ficha;
    if (!vida || reducido() || !lienzo.animate || html.classList.contains("sin-fondo")) { actual = nombre; crear(); return; }
    /* fundido corto de salida, cambio de escena y fundido de entrada */
    const sale = lienzo.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur(2), easing: curva("entrada"), fill: "forwards" });
    sale.finished.then(() => {
      if (mio !== ficha) return;
      actual = pedida; crear();
      const entra = lienzo.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur(4), easing: curva("salida") });
      entra.finished.then(() => sale.cancel(), () => { });
    }, () => { });
  }

  /* dónde tapa: terminal (?terminal=1 y la de Code) y modo voz (pantalla propia) */
  function densa() {
    const b = document.body, t = document.getElementById("term-marcos");
    html.classList.toggle("sin-fondo", b.classList.contains("terminal") || b.classList.contains("en-voz") || !!(t && !t.hidden));
    ponerOrbeFondo(false);
  }
  new MutationObserver(densa).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  { const t = document.getElementById("term-marcos"); if (t) new MutationObserver(densa).observe(t, { attributes: true, attributeFilter: ["hidden"] }); }   // la terminal de Code (xterm, sólida)

  /* velo: la escena baja donde se lee mucho (una charla de Code abierta, un informe abierto) */
  function velo() {
    const h = location.hash, n = /^#code=/.test(h) ? 1 : /^#informes\//.test(h) ? 2 : (vistaAct === "chat" && document.querySelector("#log .msg")) ? 3 : vistaAct === "code" ? 4 : vistaAct === "buendia" ? 5 : 0;   // 5: Buen día (tarjetas translúcidas sobre las líneas del horizonte); 3: chat con mensajes; 4: Code (bandeja): la señal ASCII queda como textura
    html.dataset.velo = String(n);
    ponerOrbeFondo(true);
  }
  let vistaAct = "";
  window.addEventListener("hashchange", velo);
  { const l = document.getElementById("log"); if (l) new MutationObserver(velo).observe(l, { childList: true }); }
  document.addEventListener("jv-vista", e => { vistaAct = (e.detail && e.detail.vista) || ""; escena(escenaDe(e.detail && e.detail.vista)); velo(); setTimeout(medirFoco, 60); });
  document.addEventListener("jv-code", e => {
    const d = e.detail || {}, antes = ocupadas;
    ocupadas = d.ocupadas | 0;
    if (vida && antes > 0 && ocupadas < antes) vida.pulso();   // una tarea terminó
    empujar();
  });
  document.addEventListener("jv-evento", e => {
    const ev = e.detail || {};
    if (ev.tipo === "escribiendo") { escribiendo = ev.valor ? (ev.fase === "delegando" ? .9 : .7) : 0; empujar(); }
    else if (ev.tipo === "aviso" && vida) vida.pulso();
  });
  document.addEventListener("jv-red", e => { conexion = !!(e.detail && e.detail.ok); empujar(); });
  window.addEventListener("offline", () => { conexion = false; empujar(); });
  window.addEventListener("online", () => { conexion = true; empujar(); });
  const comp = document.getElementById("composer");
  if (comp) comp.addEventListener("submit", () => { if (vida) vida.pulso(); });
  window.addEventListener("resize", medirFoco);

  /* medidor de cuadros: cuenta los de la página (no los de la escena) en ventanas de 1,5 s */
  let n = 0, t0 = 0, malas = 0;
  function medidor(ts) {
    if (!t0) t0 = ts;
    n++;
    if (ts - t0 >= VENTANA_MS) {
      const largo = ts - t0 > VENTANA_MS * 2;   // la pestaña estuvo oculta o congelada: la ventana no vale
      /* pasados los primeros 4 s (la carga de la app no cuenta): una ventana pésima (< 25 fps) baja dos escalones; dos seguidas flojas (< 45), uno */
      const fps = n * 1000 / (ts - t0), valida = !largo && ts > 4000 && !document.hidden && document.hasFocus() && !html.classList.contains("sin-fondo");
      malas = valida && fps < FPS_MIN ? malas + 1 : 0;
      if (valida && fps < 25) { nivel += 2; malas = 0; }
      else if (malas >= 2) { nivel++; malas = 0; }
      n = 0; t0 = ts;
    }
    nivel = Math.min(nivel, NIVEL_QUIETA);
    if (nivel < NIVEL_QUIETA) requestAnimationFrame(medidor);
  }
  requestAnimationFrame(medidor);
  document.addEventListener("visibilitychange", () => { n = 0; t0 = 0; });
  window.addEventListener("focus", () => { n = 0; t0 = 0; if (vida) vida.poner({}); });
  for (const t of ["pointerdown", "keydown", "touchstart", "wheel"]) window.addEventListener(t, () => { entrada = performance.now(); }, { passive: true });
  window.addEventListener("pointermove", () => { entrada = performance.now(); }, { passive: true });

  escena(escenaDe(""));
  densa();
  window.JVFondo = { montajes: () => montajes, colores: () => vida && vida.colores(), escena: () => actual, actividad, nivel: () => nivel, foco: ponerFoco, medirFoco, centro: () => foco, suave: () => vida && vida.suave() };   // para los checks
}
