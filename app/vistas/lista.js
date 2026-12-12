/* lista.js: EL marco de vista de la app (contenedor + cabecera + estados). Cómo lo adopta una vista:
   1. import { marco, tarjeta, columnas } from "./lista.js"  (en un script clásico: window.JV.nucleo.lista).
   2. const m = marco(raiz, { titulo: "Proyectos", sub: "una línea", clase: "proyectos" })  → pone `.lt` (margen, ancho máx. 1080 y gutter
      iguales en todas las vistas) con cabecera serif; reusa el marco si ya está en raiz, así que se llama en cada pintado.
   3. m.acciones(boton(…)) = acciones a la derecha de la cabecera (un solo botón "primary" por vista); m.sub(texto) = subtítulo de UNA línea.
   4. Estados del cuerpo: m.cargando(n) · m.vacio({titulo,texto,accion,alAccion}) · m.error({texto,alAccion}) · m.contenido(nodos).
   5. Secciones: tarjeta("Rótulo", hijos) = eyebrow en mayúscula chica (secciones de lista); plegable(id, "Título", hijos) = título bold
      (solo tarjetas con acordeón o contenido propio). Controles: segmentado() y menu() (nada de <select> nativo).
   6. La raíz de la vista (#v-…) no lleva padding propio: lo da `.lt` (listas.css). El título de la barra (#title) solo aparece cuando el H1 sale de pantalla.
   Esqueleto común de las pantallas de lista (Panel, Avisos, Ajustes, Buen día, Informes).
   Una sola forma: encabezado (título + subtítulo + acciones) y un cuerpo que está en UNO de estos estados:
   cargando (esqueleto con la forma del contenido), vacío / error (estado-vista, con Reintentar) o con contenido.
     const m = marco(raiz, { titulo: "Panel", sub: "…", clase: "panel" });   // reusa el marco si ya está puesto en raiz
     m.cargando(3); m.vacio({ titulo, texto }); m.error({ texto, alAccion }); m.contenido([nodos]);
   También: tarjeta(), plegable(), columnas(), segmentado() y menu() (los controles que reemplazan al <select> nativo).
   Todo con DOM por h() (nada de innerHTML) y clases lt-* (listas.css); nada inline por la CSP.
   Se publica en JV.nucleo.lista para los scripts clásicos (informes.js). */
import { h, icono } from "../comp/dom.js";
import { estadoVista } from "../comp/estado-vista.js";
import { esqueletoTarjeta } from "../comp/componentes.js";
import * as mover from "../movimiento.js";

export const ancho = () => matchMedia("(min-width: 900px)").matches;   // PC: dos columnas; celu: una

const marcos = new WeakMap();
/* El H1 del marco y el título de la barra (#title) dicen lo mismo: mientras algún H1 se ve, la barra lo esconde (clase en #app, ver listas.css). */
const h1Visibles = new Set();
const io = "IntersectionObserver" in window ? new IntersectionObserver((es) => {
  es.forEach((e) => { if (e.isIntersecting) h1Visibles.add(e.target); else h1Visibles.delete(e.target); });
  const app = document.getElementById("app"); if (app) app.classList.toggle("lt-h1", h1Visibles.size > 0);
}) : null;

/* ---------- estados ---------- */
export function vacioNodo(tipo, o) {   // vacioNodo({ titulo, texto }) o vacioNodo("error"|"cargando", {…})
  if (tipo && typeof tipo === "object") { o = tipo; tipo = "vacio"; }
  const ev = estadoVista(tipo || "vacio", o || {});
  return h("div", { class: "lt-estado" }, ev.nodo);
}
export function esqueleto(n) {
  const l = h("div", { class: "lt-esq", "aria-hidden": "true" });
  for (let i = 0; i < (n || 3); i++) l.append(esqueletoTarjeta());
  return l;
}

/* ---------- el marco ---------- */
export function marco(raiz, o) {
  let m = marcos.get(raiz);
  if (m && m.nodo.parentNode === raiz) {
    m.titulo(o.titulo);
    if ("sub" in o) m.sub(o.sub);
    return m;
  }
  const t = h("h2", { class: "lt-titulo" }), s = h("p", { class: "lt-sub" }), acc = h("div", { class: "lt-acc" });
  const cuerpo = h("div", { class: "lt-cuerpo", "data-estado": "cargando" });
  const cab = h("header", { class: "lt-cab" }, h("div", { class: "lt-cab-t" }, t, s), acc);
  const nodo = h("div", { class: "lt lt-" + (o.clase || "lista") }, cab, cuerpo);
  m = {
    nodo, cab, cuerpo,
    titulo(x) { t.textContent = x || ""; },
    sub(x, op) { s.textContent = x || ""; s.hidden = !x; s.classList.toggle("lt-sub-aviso", !!(op && op.aviso)); },
    acciones(nodos) { acc.replaceChildren(...[].concat(nodos).filter(Boolean)); acc.hidden = !acc.childNodes.length; },
    poner(estado, nodos) {
      const cambio = cuerpo.dataset.estado !== estado;
      cuerpo.dataset.estado = estado;
      if (estado === "cargando") cuerpo.setAttribute("aria-busy", "true"); else cuerpo.removeAttribute("aria-busy");
      cuerpo.replaceChildren(...[].concat(nodos).filter(Boolean));
      if (cambio && nodo.isConnected) mover.entrar(cuerpo, { desde: "abajo", d: 3 });
    },
    cargando(n) { m.poner("cargando", esqueleto(n)); },
    vacio(op) { m.poner("vacio", vacioNodo("vacio", op)); },
    error(op) { m.poner("error", vacioNodo("error", op)); },
    contenido(nodos) { m.poner("listo", nodos); }
  };
  m.titulo(o.titulo); m.sub(o.sub); acc.hidden = true;
  if (io) io.observe(t);
  cuerpo.setAttribute("aria-busy", "true"); cuerpo.append(esqueleto(o.esqueleto || 3));   // hasta que la vista pinte algo, esqueleto
  raiz.replaceChildren(nodo);
  marcos.set(raiz, m);
  return m;
}

/* ---------- tarjetas y columnas ---------- */
export function tarjeta(titulo, hijos, o) {
  o = o || {};
  const cab = titulo || o.derecha
    ? h("div", { class: "lt-tj-cab" }, titulo ? h("h3", { class: "lt-tj-t", text: titulo }) : null, o.derecha || null) : null;
  return h("section", { class: "lt-tj" + (o.clase ? " " + o.clase : "") }, cab, hijos);
}
export function columnas(izq, der) {   // PC: dos columnas independientes; celu: una detrás de otra (izq y después der)
  return h("div", { class: "lt-cols" }, h("div", { class: "lt-col" }, izq), h("div", { class: "lt-col" }, der));
}

/* ---------- grupo plegable (Ajustes) ---------- */
const CLAVE_ABIERTOS = "jv_aj_abiertos";
function leerAbiertos() { try { return JSON.parse(window.JV.ls.get(CLAVE_ABIERTOS) || "{}") || {}; } catch (_) { return {}; } }
export function plegable(id, titulo, hijos, o) {
  o = o || {};
  const guardado = leerAbiertos();
  let abierto = id in guardado ? !!guardado[id] : !!o.abierto;
  const resumen = h("span", { class: "lt-pleg-res", text: o.resumen || "" });
  const cuerpo = h("div", { class: "lt-pleg-cuerpo", id: "lt-pleg-" + id }, hijos);
  const btn = h("button", { class: "lt-pleg-cab", type: "button", "aria-expanded": String(abierto), "aria-controls": "lt-pleg-" + id },
    h("span", { class: "lt-pleg-t", text: titulo }), resumen, icono("chev", "lt-pleg-flecha"));
  const nodo = h("section", { class: "lt-tj lt-pleg" + (o.clase ? " " + o.clase : ""), "data-grupo": id }, h("h3", { class: "lt-pleg-h" }, btn), cuerpo);
  cuerpo.hidden = !abierto;
  btn.addEventListener("click", () => {
    abierto = !abierto;
    btn.setAttribute("aria-expanded", String(abierto));
    cuerpo.hidden = !abierto;
    if (abierto) mover.entrar(cuerpo, { desde: "abajo", d: 3 });
    const g = leerAbiertos(); g[id] = abierto;
    try { window.JV.ls.set(CLAVE_ABIERTOS, JSON.stringify(g)); } catch (_) { /* sin almacenamiento: vale esta pantalla */ }
  });
  return { nodo, cuerpo, resumen: (x) => { resumen.textContent = x || ""; }, abrir: () => { if (!abierto) btn.click(); } };
}

/* ---------- control segmentado (2 a 4 opciones): radiogroup con flechas, 44 px ---------- */
export function segmentado(o) {
  const nodo = h("div", { class: "lt-seg", role: "radiogroup", "aria-label": o.etiqueta });
  if (o.dato) nodo.setAttribute("data-" + o.dato[0], o.dato[1]);
  let valor = o.valor;
  const btns = o.opciones.map((op) => {
    const b = h("button", { class: "lt-seg-op", type: "button", role: "radio", "data-valor": op[0], text: op[1] });
    if (o.attrs) for (const k in o.attrs) b.setAttribute(k, o.attrs[k](op[0]));
    b.addEventListener("click", () => elegir(op[0], true));
    return b;
  });
  function pintar() {
    btns.forEach((b) => { const on = b.dataset.valor === valor; b.setAttribute("aria-checked", String(on)); b.tabIndex = on || (!btns.some((x) => x.dataset.valor === valor) && b === btns[0]) ? 0 : -1; });
  }
  function elegir(v, usuario) {
    if (v === valor) return;
    valor = v; pintar();
    if (usuario) { const b = btns.find((x) => x.dataset.valor === v); if (b) mover.resorte(b, .94); if (o.al) o.al(v); }
  }
  nodo.addEventListener("keydown", (e) => {
    const i = btns.indexOf(document.activeElement);
    if (i < 0 || !/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return;
    e.preventDefault();
    const j = (i + (/Right|Down/.test(e.key) ? 1 : btns.length - 1)) % btns.length;
    btns[j].focus(); elegir(btns[j].dataset.valor, true);
  });
  nodo.append(...btns);
  pintar();
  return { nodo, poner: (v) => elegir(v, false) };
}

/* ---------- menú de elección única (muchas opciones): reemplaza al <select> nativo ---------- */
let menuN = 0;
export function menu(o) {
  const id = "lt-menu-" + (++menuN);
  let ops = o.opciones.slice(), valor = o.valor, abierto = false, activo = 0;
  const txt = h("span", { class: "lt-menu-v" });
  const btn = h("button", { class: "lt-menu-btn", type: "button", "aria-haspopup": "listbox", "aria-expanded": "false", "aria-controls": id + "-l", "aria-label": o.etiqueta }, txt, icono("chev", "lt-menu-flecha"));
  if (o.dato) btn.setAttribute("data-" + o.dato[0], o.dato[1]);
  const lista = h("ul", { class: "lt-menu-lista", id: id + "-l", role: "listbox", tabindex: "-1", "aria-label": o.etiqueta, hidden: true });
  const nodo = h("div", { class: "lt-menu" }, btn, lista);
  const texto = () => { const x = ops.find((p) => p[0] === valor); return x ? x[1] : String(valor || ""); };
  function pintar() {
    txt.textContent = texto();
    lista.replaceChildren(...ops.map((p, i) => {
      const li = h("li", { class: "lt-menu-op", role: "option", id: id + "-o" + i, "data-valor": p[0], "aria-selected": String(p[0] === valor), text: p[1] });
      li.addEventListener("click", () => elegir(p[0]));
      li.addEventListener("pointermove", () => { activo = i; marcar(); });
      return li;
    }));
    marcar();
  }
  function marcar() {
    [...lista.children].forEach((li, i) => li.classList.toggle("act", i === activo));
    if (abierto && lista.children[activo]) { lista.setAttribute("aria-activedescendant", lista.children[activo].id); lista.children[activo].scrollIntoView({ block: "nearest" }); }
  }
  function fuera(e) { if (!nodo.contains(e.target)) cerrar(false); }
  function abrir() {
    if (abierto) return;
    abierto = true; activo = Math.max(0, ops.findIndex((p) => p[0] === valor));
    lista.hidden = false; btn.setAttribute("aria-expanded", "true");
    const r = btn.getBoundingClientRect();
    nodo.classList.toggle("arriba", innerHeight - r.bottom < 260 && r.top > innerHeight - r.bottom);
    marcar(); lista.focus({ preventScroll: true });
    mover.entrar(lista, { desde: "abajo", d: 2 });
    document.addEventListener("pointerdown", fuera, true);
  }
  function cerrar(devolverFoco) {
    if (!abierto) return;
    abierto = false; lista.hidden = true; btn.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", fuera, true);
    if (devolverFoco) btn.focus();
  }
  function elegir(v) {
    const cambio = v !== valor;
    valor = v; txt.textContent = texto(); pintar(); cerrar(true);
    if (cambio && o.al) o.al(v);
  }
  btn.addEventListener("click", () => (abierto ? cerrar(true) : abrir()));
  btn.addEventListener("keydown", (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); abrir(); } });
  lista.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); activo = Math.min(ops.length - 1, activo + 1); marcar(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); activo = Math.max(0, activo - 1); marcar(); }
    else if (e.key === "Home") { e.preventDefault(); activo = 0; marcar(); }
    else if (e.key === "End") { e.preventDefault(); activo = ops.length - 1; marcar(); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (ops[activo]) elegir(ops[activo][0]); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cerrar(true); }
    else if (e.key === "Tab") cerrar(false);
  });
  pintar();
  return {
    nodo,
    poner(v) { valor = v; txt.textContent = texto(); pintar(); },
    opciones(lista2, v) { ops = lista2.slice(); if (v !== undefined) valor = v; pintar(); }
  };
}

if (window.JV && window.JV.nucleo) window.JV.nucleo.lista = { ancho, marco, tarjeta, columnas, plegable, segmentado, menu, vacioNodo, esqueleto };
