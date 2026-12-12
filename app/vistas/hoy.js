/* Hoy: lo que ve el dueño cuando el chat está vacío (reemplaza el viejo vacioChat). Copiado de muestrario/js/pantallas/inicio.js.
   Orbe grande (foco de la escena) + saludo serif por hora + una línea de contexto + tarjetas + sugerencias contextuales.
   Todo sale de datos reales: GET /api/estado (pruebas, recordatorios, PCs, si Astra piensa) y el feed de agentes (JVCode.agentes()).
   Si falta un dato, esa tarjeta NO aparece (nada inventado). Mientras carga: esqueleto con el alto de las tarjetas; si falla: el saludo, sin tarjetas.
   Lo que dice Astra (saludo, línea de contexto) va en español neutro de usted; lo de interfaz (títulos, chips) en voseo.
   chat.js lo usa así: hoyVacio({ enviar, simple }) en pintarLista y salidaHoy(nodo) antes de sacarlo cuando llega el primer mensaje. */
import { h, icono } from "../comp/dom.js";
import { anillo, puntos, chip, esqueletoTarjeta } from "../comp/componentes.js";
import * as mover from "../movimiento.js";
import * as og from "../orbe_grande.js";

export const estado = { desdeLock: false };   // app.js lo prende al entrar desde la pantalla de Entrada (el orbe ya estaba formado)
const NU = () => window.JV.nucleo;
const ss = {
  get: k => { try { return sessionStorage.getItem(k); } catch (_) { return null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (_) { /* sin almacenamiento: vale esta carga */ } }
};
const limitar = (v, a, b) => v < a ? a : v > b ? b : v;

/* ---------- textos ---------- */
export function saludo(f = new Date()) {
  const hs = f.getHours();
  return hs < 6 ? "Buenas noches." : hs < 13 ? "Buenos días." : hs < 20 ? "Buenas tardes." : "Buenas noches.";
}
const NUM = ["cero", "un", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez"];
const num = n => n >= 0 && n < NUM.length ? NUM[n] : String(n);
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const dia3 = i => DIAS[i].slice(0, 3);
function partes(iso) {   // "2026-11-17" o "2026-11-17T09:30:12" (naive, hora de Argentina) -> campos sueltos (sin zonas: date-only se leería como UTC)
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d))?/.exec(iso || ""); if (!m) return null;
  return { y: +m[1], m: +m[2], d: +m[3], hh: m[4] != null ? +m[4] : null, mm: m[5] != null ? +m[5] : null };
}
const dias_ = (p, q) => Math.round((Date.UTC(p.y, p.m - 1, p.d) - Date.UTC(q.y, q.m - 1, q.d)) / 864e5);
const hora = p => p.hh == null ? "" : String(p.hh).padStart(2, "0") + ":" + String(p.mm).padStart(2, "0");
function cuandoCorto(iso, ahora) {   // "Hoy · 18:30", "Mañana · 09:00", "Mié 19 · 09:00"
  const p = partes(iso), q = partes(ahora); if (!p) return "";
  const dd = q ? dias_(p, q) : null, hr = hora(p);
  const dia = dd === 0 ? "Hoy" : dd === 1 ? "Mañana" : dia3(new Date(p.y, p.m - 1, p.d).getDay()) + " " + p.d;
  return dia + (hr ? " · " + hr : "");
}
const nombrePcs = ls => ls.length < 2 ? (ls[0] || "") : ls.slice(0, -1).join(", ") + " y " + ls[ls.length - 1];

/* ---------- datos ---------- */
let cache = null, enVuelo = null, feedVisto = false;
const VIDA_MS = 30000;
function cargarEstado() {   // { ok, d }: el último estado bueno se reusa 30 s (cambiar de día o de hilo no vuelve a pedirlo)
  if (cache && Date.now() - cache.t < VIDA_MS) return Promise.resolve({ ok: true, d: cache.d });
  if (!enVuelo) enVuelo = NU().api("/api/estado").then(d => { cache = { t: Date.now(), d: d || {} }; return { ok: true, d: cache.d }; }, () => ({ ok: false })).then(r => { enVuelo = null; return r; });
  return enVuelo;
}
function esperarFeed(tope) {   // el feed trae siempre la fila de Astra: apenas hay algo, ya contestó. Pasado el tope se da por vacío
  if (feedVisto || NU().S.permiso !== "todo") return Promise.resolve();
  return new Promise(res => {
    const t0 = performance.now();
    (function v() {
      const todo = window.JVCode && window.JVCode.agentes ? window.JVCode.agentes() : [];
      if (todo.length || performance.now() - t0 > tope) { feedVisto = true; res(); } else setTimeout(v, 100);
    })();
  });
}

/* ---------- una línea de contexto y sugerencias, de los mismos datos ---------- */
function lineaContexto(d, fs) {
  const p = (d.pruebas || [])[0], esperan = fs.filter(a => a.necesita).length;
  const prueba = () => p.dias === 0 ? "Hoy hay prueba de " + p.materia + "." : p.dias === 1 ? "Mañana hay prueba de " + p.materia + "." : "En " + num(p.dias) + " días hay prueba de " + p.materia + ".";
  if (p && p.dias <= 2) return prueba() + " ¿Repasamos?";
  if (esperan) return esperan === 1 ? "Un agente necesita su respuesta." : num(esperan) + " agentes necesitan su respuesta.";
  if (p && p.dias <= 7) return prueba() + " ¿Repasamos?";
  const q = partes(d.ahora), r = (d.recordatorios || []).map(x => ({ x, p: partes(x.cuando) })).find(o => o.p && q && dias_(o.p, q) === 0);
  if (r) return "Tiene un recordatorio hoy" + (hora(r.p) ? ", a las " + hora(r.p) : "") + ": " + r.x.texto + ".";
  if (fs.length) return fs.length === 1 ? "Hay un agente trabajando." : "Hay " + num(fs.length) + " agentes trabajando.";
  if (p) return "La próxima prueba es de " + p.materia + ", en " + num(p.dias) + (p.dias === 1 ? " día." : " días.");
  return "¿En qué puedo ayudarle?";
}
function sugerencias(d, fs) {
  const l = [], p = (d.pruebas || [])[0], pcs = d.pcs || [];
  if (p && p.dias <= 14) l.push({ texto: "Repasar " + p.materia, prompt: "Armame un repaso de " + p.materia + " para la prueba" });
  if (fs.some(a => a.necesita)) l.push({ texto: "Ver qué te necesita", prompt: "¿Qué necesitan de mí los agentes?" });
  if ((d.recordatorios || []).length) l.push({ texto: "Ver mis recordatorios", prompt: "¿Qué recordatorios tengo?" });
  if (pcs.some(x => x.estado !== "encendida")) l.push({ texto: "Revisar las PCs", prompt: "¿Cómo están las PCs?" });
  if (l.length) l.push({ texto: "¿Qué hay para hoy?", prompt: "¿Qué hay para hoy?" });
  return l.slice(0, 4);
}

/* en PC los chips van en UNA fila: si no entran, se quedan las más relevantes (el orden de sugerencias() ya es de relevancia; mínimo 3). En celu la fila se desplaza */
function ajustarChips(caja) {
  const quitar = () => {
    const l = [...caja.children]; l.forEach(c => { c.hidden = false; });
    if (window.matchMedia("(max-width: 899px)").matches) return;
    for (let n = l.length; n > 3 && caja.scrollWidth > caja.clientWidth + 1; n--) l[n - 1].hidden = true;
  };
  quitar();
  if (window.ResizeObserver) new ResizeObserver(quitar).observe(caja);
}

/* ---------- tarjetas (solo las que tienen dato) ---------- */
function tarjetas(d, fs, acciones) {
  const t = [], p = (d.pruebas || [])[0], r = (d.recordatorios || [])[0], pcs = d.pcs || [], esperan = fs.filter(a => a.necesita).length;
  if (p) {
    const pp = partes(p.fecha), nd = pp ? DIAS[new Date(pp.y, pp.m - 1, pp.d).getDay()] + " " + pp.d : "";
    t.push({ tipo: "anillo", rotulo: "Próxima prueba", titulo: p.materia, detalle: nd,
      visual: anillo(limitar(1 - p.dias / 14, .08, 1), h("span", { class: "tj-valor" }, h("b", { text: p.dias === 0 ? "Hoy" : String(p.dias) }), p.dias === 0 ? null : h("small", { text: p.dias === 1 ? "día" : "días" }))),
      al: () => acciones.enviar("¿Qué sigue con " + p.materia + "?") });
  }
  if (fs.length) {
    t.push({ tipo: "puntos", rotulo: "Agentes", titulo: fs.length + " corriendo", detalle: esperan ? (esperan === 1 ? "Te necesita" : esperan + " te necesitan") : "Todo en marcha",
      visual: h("span", { class: "tj-v-agentes", "aria-hidden": "true" }, puntos(Math.min(fs.length, 3)), esperan ? h("i", { class: "tj-punto tj-punto-necesita" }) : null),
      ir: "#code" });
  }
  if (r) {
    t.push({ tipo: "reloj", rotulo: "Recordatorio", titulo: r.texto, detalle: cuandoCorto(r.cuando, d.ahora),
      visual: h("span", { class: "tj-ico" }, icono("reloj")), al: () => acciones.enviar("¿Qué sigue con " + r.texto + "?") });
  }
  if (pcs.length) {
    const caidas = pcs.filter(x => x.estado !== "encendida");
    t.push({ tipo: "pcs", rotulo: "PCs", titulo: nombrePcs(pcs.map(x => x.id)),
      detalle: caidas.length ? caidas.map(x => x.id + " " + x.estado).join(" · ") : pcs.length === 1 ? "En línea" : pcs.length === 2 ? "Ambas en línea" : "Todas en línea",
      visual: h("span", { class: "tj-v-pcs", "aria-hidden": "true" }, pcs.map(x => h("i", { class: "tj-punto" + (x.estado === "encendida" ? " tj-punto-ok" : " tj-punto-aviso") }))),
      ir: "#panel" });
  }
  return t.map(x => {
    const interior = [h("span", { class: "tj-cab" }, h("span", { class: "tj-rotulo", text: x.rotulo }), x.visual), h("span", { class: "tj-titulo", text: x.titulo }), h("span", { class: "tj-detalle", text: x.detalle })];
    const tocable = x.ir || (x.al && acciones.puede);
    const el = tocable ? h("button", { class: "tj tj-" + x.tipo + " vidrio", type: "button", "aria-label": x.rotulo + ": " + x.titulo + ". " + x.detalle }, interior)
      : h("div", { class: "tj tj-" + x.tipo + " tj-quieta vidrio", role: "group", "aria-label": x.rotulo + ": " + x.titulo + ". " + x.detalle }, interior);
    if (tocable) el.addEventListener("click", () => { if (x.ir) location.hash = x.ir; else x.al(); });
    return el;
  });
}

/* ---------- el nodo de Hoy ---------- */
let huboConversacion = false;   // el orbe salió volando hacia la marca: la próxima vez que Hoy se arme, vuelve de ahí
export function hoyVacio({ enviar, simple }) {
  const S = NU().S, mv = mover, t0 = performance.now();
  const puede = S.permiso !== "vision";
  const coreo = S.vista === "chat" && ss.get("jv_llegada") !== "1" && !mv.reducido();
  if (coreo) ss.set("jv_llegada", "1");
  const sitio = h("div", { class: "orbe-sitio orbe-sitio-g inicio-orbe", "aria-hidden": "true" });
  const g = og.grande(sitio);
  const l1 = h("span", { class: "linea" }, h("span", { text: saludo() })), l2sp = h("span", { text: "" }), l2 = h("span", { class: "linea linea-2" }, l2sp);
  const saludoEl = h("h2", { class: "saludo voz" }, l1, l2);
  const lista = h("ul", { class: "hoy hoy-carga", "aria-label": "Hoy", "aria-busy": "true" });
  const chips = h("div", { class: "hoy-sug", role: "group", "aria-label": "Sugerencias", hidden: true });
  const raiz = h("div", { class: "inicio hoy-col", "data-vacio": "1" }, sitio, saludoEl, simple ? null : lista, simple ? null : chips);
  window.JVFondo && window.JVFondo.foco && window.JVFondo.foco(sitio);

  /* llegada del orbe */
  const vuelve = huboConversacion && S.vista === "chat";
  if (vuelve) { huboConversacion = false; requestAnimationFrame(() => og.volverDeMarca(g.forma)); }
  else if (coreo) { if (!estado.desdeLock) { const lienzo = document.getElementById("vida"); if (lienzo) mv.entrar(lienzo, { desde: "fundido", d: 4 }); mv.entrar(g.forma, { desde: "forma", d: 5 }); } else mv.entrar(g.forma, { desde: "escala", d: 3 }); }
  if (coreo) mv.entrar(l1.firstChild, { desde: "linea", fundido: false, d: 4, retardo: 260 });

  const poner2 = (txt, animar) => {
    l2sp.textContent = txt;
    if (animar) mv.entrar(l2sp, { desde: "linea", fundido: false, d: 4, retardo: coreo ? Math.max(0, 370 - (performance.now() - t0)) : 0 });
  };
  if (simple) { poner2("¿En qué puedo ayudarle?", coreo); return raiz; }

  if (S.permiso === "todo") og.observarAgentes(g.orbe);
  lista.append(...[0, 1, 2, 3].map(() => h("li", null, esqueletoTarjeta())));

  Promise.all([cargarEstado(), esperarFeed(700)]).then(([r]) => {
    if (!raiz.isConnected) return;
    const animar = coreo, fs = r.ok && S.permiso === "todo" ? og.filas() : [];
    lista.removeAttribute("aria-busy"); lista.classList.remove("hoy-carga");
    if (!r.ok) { lista.remove(); poner2("¿En qué puedo ayudarle?", animar); return; }   // error: el saludo sí, las tarjetas no
    const d = r.d, cards = tarjetas(d, fs, { enviar, puede });
    lista.replaceChildren(...cards.map(c => h("li", null, c)));
    if (!cards.length) lista.remove();
    poner2(lineaContexto(d, fs), animar);
    const sug = sugerencias(d, fs);
    if (puede && sug.length) {
      chips.replaceChildren(...sug.map(s => chip(s.texto, { icon: "chat", al: () => enviar(s.prompt) })));
      chips.hidden = false; raiz.dataset.sug = "1";
      ajustarChips(chips);
      document.dispatchEvent(new Event("jv-hoy"));
    }
    if (d.astra && d.astra.estado === "pensando") window.JVOrbe.estado(g.orbe, "piensa");
    if (animar) {
      const retardo = Math.max(0, 480 - (performance.now() - t0));
      mv.cascada(cards, { retardo, d: 4 });
      if (!chips.hidden) mv.entrar(chips, { retardo: Math.max(0, 700 - (performance.now() - t0)), d: 4 });
    }
  });
  return raiz;
}

/* ---------- cuando llega el primer mensaje: el resto se apaga y el orbe queda al fondo ---------- */
export function salidaHoy(v) {
  const r = v.getBoundingClientRect();
  huboConversacion = false;   // el orbe no viaja: queda al fondo
  if (mover.reducido() || !r.width || !v.getClientRects().length) return;
  const fan = v.cloneNode(true);   // un fantasma de lo que se va (sin el orbe real: ése viaja solo) que se apaga
  fan.removeAttribute("data-vacio"); fan.removeAttribute("data-sug"); fan.classList.add("hoy-fantasma"); fan.inert = true; fan.setAttribute("aria-hidden", "true");
  const so = fan.querySelector(".orbe-sitio"); if (so) so.replaceChildren();
  fan.style.left = r.left + "px"; fan.style.top = r.top + "px"; fan.style.width = r.width + "px"; fan.style.height = r.height + "px";
  document.body.append(fan);
  const a = fan.animate([{ opacity: 1 }, { opacity: 0 }], { duration: mover.dur(2), easing: mover.curva("entrada"), fill: "forwards" });
  a.finished.then(() => fan.remove(), () => fan.remove());
  /* el orbe ya no viaja a la marca: queda detrás de la charla (orbe de fondo, fondo.js) */
}

/* volver a Hoy desde otra pantalla (Code, Pizarrón…): el orbe crece desde la marca */
let vistaPrev = "";
document.addEventListener("jv-vista", e => {
  const v = (e.detail && e.detail.vista) || "";
  if (v === "chat" && vistaPrev && vistaPrev !== "chat") {
    const forma = document.querySelector("[data-vacio] .orbe-forma");
    if (forma) requestAnimationFrame(() => og.volverDeMarca(forma));
  }
  vistaPrev = v;
});
