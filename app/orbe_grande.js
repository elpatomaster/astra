/* El orbe grande (Entrada y Hoy): el foco de la escena. Copiado de muestrario/js/orbes.js y adaptado a la app.
   Usa la API pública de orbe.js (JVOrbe) y las clases de tamaño `orbe-*` (nunca `tam`). Módulo ES; lo cargan hoy.js y app.js (import()).
     const g = grande(sitio);                    // sitio = el contenedor medido (el foco de la escena es su centro)
     g.orbe  g.forma  g.mira  g.acercar(si)      // forma = lo que se mueve/viaja; mira = lo que sigue al puntero
     observarAgentes(g.orbe, alCambiar)          // sus bolitas = agentes corriendo, con el color de su origen (feed de /api/code/agentes)
     viajarAMarca(g.forma) / volverDeMarca(g.forma)   // FLIP con Element.animate entre la posición grande y la marca chica (riel / cabecera)
   Con prefers-reduced-motion: no mira, no respira, no viaja (el orbe sigue vivo: su dibujo lo mueve orbe.js). Solo transform/opacity/filter. */
import { h } from "./comp/dom.js";
import * as mover from "./movimiento.js";

const limitar = (v, a, b) => v < a ? a : v > b ? b : v;
const FINO = matchMedia("(hover: hover) and (pointer: fine)");
const REDUCIDO = matchMedia("(prefers-reduced-motion: reduce)");

/* ---------- el orbe mira ---------- */
const puntero = { x: 0, y: 0, hay: false };
const miradas = new Set();
let raf = 0;
function paso() {
  raf = 0;
  let sigue = false;
  miradas.forEach(m => {
    if (!m.sitio.isConnected) { miradas.delete(m); return; }
    const r = m.sitio.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let tx = 0, ty = 0;
    if (puntero.hay && !REDUCIDO.matches) {
      tx = limitar((puntero.x - cx) / (innerWidth / 2), -1, 1) * 10;
      ty = limitar((puntero.y - cy) / (innerHeight / 2), -1, 1) * 8;
    }
    const ts = m.cerca ? 1.04 : 1;
    m.x += (tx - m.x) * .1; m.y += (ty - m.y) * .1; m.s += (ts - m.s) * .12;
    m.mira.style.transform = "translate3d(" + m.x.toFixed(2) + "px," + m.y.toFixed(2) + "px,0) scale(" + m.s.toFixed(4) + ")";
    if (Math.abs(tx - m.x) > .05 || Math.abs(ty - m.y) > .05 || Math.abs(ts - m.s) > .0006) sigue = true;
  });
  if (sigue) raf = requestAnimationFrame(paso);
}
const pedir = () => { if (!raf) raf = requestAnimationFrame(paso); };
window.addEventListener("pointermove", e => { if (e.pointerType === "touch") return; puntero.x = e.clientX; puntero.y = e.clientY; puntero.hay = true; if (miradas.size) pedir(); }, { passive: true });
/* al escribir, el orbe se acerca un poco al composer */
document.addEventListener("focusin", e => { const si = !!(e.target && e.target.id === "msg"); miradas.forEach(m => { m.cerca = si; }); if (miradas.size) pedir(); });
document.addEventListener("focusout", e => { if (e.target && e.target.id === "msg") { miradas.forEach(m => { m.cerca = false; }); if (miradas.size) pedir(); } });

/* El orbe grande dentro de `sitio` (que ya trae su tamaño por CSS). En táctil no hay puntero: respira. */
export function grande(sitio, { estado } = {}) {
  const orbe = window.JVOrbe.crear({ estado: estado || "reposo" });
  orbe.classList.add("orbe-g");
  const mira = h("div", { class: "orbe-mira" }, orbe), forma = h("div", { class: "orbe-forma" }, mira);
  sitio.replaceChildren(forma);
  if (!FINO.matches) mira.classList.add("respira");
  const m = { sitio, mira, x: 0, y: 0, s: 1, cerca: false };
  miradas.add(m); pedir();
  return { orbe, mira, forma, acercar: si => { m.cerca = !!si; pedir(); } };
}

/* ---------- agentes: las bolitas son agentes corriendo, del color de su origen ---------- */
const ORIGENES = ["claude", "opencode", "equipo", "gemini", "astra"];
export function origenDe(a) {
  if (a && ORIGENES.indexOf(a.origen) >= 0) return a.origen;
  const t = a && a.tipo;
  if (t === "claude" || t === "subagente" || t === "fondo") return "claude";
  if (t === "opencode" || t === "zen") return "opencode";
  if (t === "equipo" || t === "gemini") return t;
  return "astra";   // no viene el origen: el color de Astra
}
export const corriendo = a => !!a && (a.ocupado || !!a.necesita) && a.tipo !== "astra" && a.tipo !== "equipo" && a.tipo !== "lab";
export const filas = () => {
  try { return window.JVCode && window.JVCode.agentes ? window.JVCode.agentes().filter(corriendo) : []; } catch (_) { return []; }
};
export const listaOrbe = fs => fs.slice(0, 5).map(a => ({ color: "var(--origen-" + origenDe(a) + ")", espera: !!a.necesita }));
/* Mira el feed mientras el orbe esté en el DOM y le pone sus bolitas; solo toca al orbe cuando algo cambió. */
export function observarAgentes(orbe, alCambiar) {
  let firma = null;
  const t = setInterval(() => {
    if (!orbe.isConnected) { clearInterval(t); return; }
    const fs = filas(), f = fs.map(a => a.id + ":" + origenDe(a) + ":" + (a.necesita ? 1 : 0)).join("|");
    if (f === firma) return;
    firma = f; window.JVOrbe.agentes(orbe, listaOrbe(fs));
    if (alCambiar) alCambiar(fs);
  }, 1500);
  return () => clearInterval(t);
}

/* ---------- la marca chica (riel; en el celu la cabecera) ---------- */
function visible(e) { if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return r.width && r.bottom > 0 && r.right > 0 && r.left < innerWidth && r.top < innerHeight ? r : null; }
export function marca() {   // el orbe chico del riel (se crea la primera vez); a falta de riel visible, un punto junto al título de la cabecera
  const sitio = document.getElementById("marca-orbe");
  if (sitio && !sitio.firstChild && window.JVOrbe) { const o = window.JVOrbe.crear({ mini: true }); o.classList.add("orbe-xs"); sitio.append(o); }
  return sitio;
}
function rectMarca() {
  const m = marca(), r = visible(m);
  if (r) return { rect: r, orbe: m.firstChild };
  const t = visible(document.getElementById("title"));
  if (!t) return null;
  const l = 28;   // celu: el riel está en la hoja; la marca cae junto al título
  return { rect: { left: t.left - l - 6, top: t.top + (t.height - l) / 2, width: l, height: l }, orbe: null };
}

/* FLIP hacia la marca: la forma sale de su sitio (se lleva a una capa fija sin soltar su animación), viaja achicándose y se apaga al llegar. */
export function viajarAMarca(forma) {
  if (REDUCIDO.matches || mover.reducido() || !forma || !forma.isConnected) return Promise.resolve(false);
  const dest = rectMarca(), a = forma.getBoundingClientRect();
  if (!dest || !a.width) return Promise.resolve(false);
  const capa = h("div", { class: "orbe-viaje", "aria-hidden": "true" });
  forma.classList.add("viajando");
  forma.style.left = a.left + "px"; forma.style.top = a.top + "px"; forma.style.width = a.width + "px"; forma.style.height = a.height + "px";
  capa.append(forma); document.body.append(capa);
  const b = dest.rect, dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2), s = b.width / a.width;
  const an = forma.animate([
    { transform: "none", opacity: 1, offset: 0 },
    { transform: "translate(" + dx + "px," + dy + "px) scale(" + s + ")", opacity: 1, offset: .85 },
    { transform: "translate(" + dx + "px," + dy + "px) scale(" + s + ")", opacity: 0, offset: 1 }
  ], { duration: mover.dur(4) * 1.15, easing: mover.curva("ida"), fill: "forwards" });
  return an.finished.then(() => true, () => false).then(ok => {
    capa.remove();
    if (dest.orbe && window.JVOrbe) window.JVOrbe.pulso(dest.orbe, .9);
    return ok;
  });
}
/* y vuelve: la forma nueva (ya en su sitio grande) arranca en la marca y crece hasta su lugar. */
export function volverDeMarca(forma) {
  if (REDUCIDO.matches || mover.reducido() || !forma || !forma.isConnected) return null;
  const dest = rectMarca();
  if (!dest) return null;
  return mover.volar(dest.rect, forma, { escala: true, d: 4, opacidad: 0 });
}
