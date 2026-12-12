/* Componentes comunes del muestrario (js/componentes.js), sin composer (es del chat) ni toast/hoja/popover (la app ya tiene #toast, .ctx-menu y .dt-hoja: se migran en Fase 3).
   Clases en comp/componentes.css; los chips llevan prefijo cv- porque app.css ya tiene .chip/.chips. */
import { h, icono } from "./dom.js";
import * as mover from "../movimiento.js";

/* ---------- chips ---------- */
export function chip(texto, { icon, seleccionable = false, activo = false, al } = {}) {
  const el = h("button", { class: "cv-chip", type: "button", "aria-pressed": seleccionable ? String(activo) : null }, icon ? icono(icon, "i-s") : null, h("span", { text: texto }));
  el.addEventListener("click", () => {
    if (seleccionable) { const v = el.getAttribute("aria-pressed") !== "true"; el.setAttribute("aria-pressed", String(v)); mover.resorte(el, .94); }
    if (al) al(el);
  });
  return el;
}
/* grupo de chips de elección única (modelo, esfuerzo) */
export function grupoChips(opciones, inicial, al, etiqueta) {
  const nodo = h("div", { class: "cv-chips", role: "radiogroup", "aria-label": etiqueta });
  const btns = opciones.map(o => {
    const b = h("button", { class: "cv-chip", type: "button", role: "radio", "aria-checked": String(o === inicial) }, h("span", { text: o }));
    b.addEventListener("click", () => { btns.forEach(x => x.setAttribute("aria-checked", String(x === b))); mover.resorte(b, .94); if (al) al(o); });
    return b;
  });
  nodo.append(...btns);
  return nodo;
}

/* ---------- interruptor (resorte) ---------- */
export function interruptor(etiqueta, inicial = false, al) {
  const perilla = h("span", { class: "int-perilla" });
  const el = h("button", { class: "int", type: "button", role: "switch", "aria-checked": String(inicial), "aria-label": etiqueta }, h("span", { class: "int-riel" }, perilla));
  el.addEventListener("click", () => { const v = el.getAttribute("aria-checked") !== "true"; el.setAttribute("aria-checked", String(v)); mover.resorte(perilla, .85); if (al) al(v); });
  return el;
}

/* ---------- insignia, anillo, puntos ---------- */
export function insignia(n) { return h("span", { class: "ins num", "aria-label": n + " sin leer", text: String(n) }); }
const NS = "http://www.w3.org/2000/svg";
export function anillo(progreso, centro) {
  const r = 26, L = 2 * Math.PI * r;
  const mk = (tag, at) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
  const svg = mk("svg", { viewBox: "0 0 64 64", class: "anillo-svg", "aria-hidden": "true" });
  svg.append(mk("circle", { cx: 32, cy: 32, r, class: "anillo-pista" }), mk("circle", { cx: 32, cy: 32, r, class: "anillo-arco", "stroke-dasharray": (L * progreso).toFixed(1) + " " + L.toFixed(1), transform: "rotate(-90 32 32)" }));
  return h("div", { class: "anillo" }, svg, h("div", { class: "anillo-centro num" }, centro));
}
export function puntos(n = 3) {
  const p = h("span", { class: "puntos", "aria-hidden": "true" });
  for (let i = 0; i < n; i++) { const d = h("i", { class: "punto-vivo" }); d.style.setProperty("--i", i); p.append(d); }   // CSSOM: la CSP no deja style=""
  return p;
}

/* ---------- esqueleto con la forma del contenido ---------- */
export function esqueletoMensaje() {
  return h("div", { class: "esq esq-msg", "aria-hidden": "true" }, h("span", { class: "esq-b esq-avatar" }), h("div", { class: "esq-lineas" }, h("span", { class: "esq-b esq-l1" }), h("span", { class: "esq-b esq-l2" }), h("span", { class: "esq-b esq-l3" })));
}
export function esqueletoTarjeta() {
  return h("div", { class: "esq esq-tj", "aria-hidden": "true" }, h("span", { class: "esq-b esq-l4" }), h("span", { class: "esq-b esq-l5" }), h("span", { class: "esq-b esq-l1" }));
}
