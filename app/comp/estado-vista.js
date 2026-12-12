/* estado-vista: UN componente para vacío / cargando / error / sin conexión (una sola API para todas las vistas).
     const ev = estadoVista("vacio", { titulo, texto, accion, alAccion });  contenedor.append(ev.nodo);
     ev.poner("cargando" | "error" | "offline" | "vacio", { titulo, texto, accion });
   El orbe es JVOrbe de app/orbe.js (cargado antes). CSS: .ev* en comp/componentes.css. */
import { h } from "./dom.js";
import * as mover from "../movimiento.js";

const TEXTOS = {
  vacio: { t: "Nada por acá todavía", p: "Cuando haya algo nuevo, Astra lo deja en esta vista.", a: null },
  cargando: { t: "Un momento…", p: "Astra está trayendo lo último.", a: null },
  error: { t: "Algo no salió bien", p: "No pude cargar esta vista. Suele pasar con una mala señal.", a: "Reintentar" },
  offline: { t: "Sin conexión", p: "Se ve lo último guardado. Se actualiza solo al volver.", a: "Reintentar" }
};
export function estadoVista(tipo = "vacio", { titulo, texto, accion, alAccion } = {}) {
  const orbe = window.JVOrbe.crear({ estado: tipo === "cargando" ? "piensa" : "reposo" });
  orbe.classList.add("orbe-m");
  const t = h("h3", { class: "ev-titulo voz" }), p = h("p", { class: "ev-texto" }), bt = h("button", { class: "bt bt-vidrio", type: "button" });
  const cuerpo = h("div", { class: "ev-cuerpo" }, t, p, bt);
  const nodo = h("div", { class: "ev", role: "status", "data-tipo": tipo }, h("div", { class: "ev-orbe" }, orbe), cuerpo);
  bt.addEventListener("click", () => { if (alAccion) alAccion(); });
  function poner(nuevo, extra = {}) {
    const d = TEXTOS[nuevo] || TEXTOS.vacio, cambio = nodo.dataset.tipo !== nuevo || !t.textContent;
    nodo.dataset.tipo = nuevo;
    t.textContent = extra.titulo || titulo || d.t; p.textContent = extra.texto || texto || d.p;
    const a = extra.accion || accion || d.a; bt.hidden = !a; bt.textContent = a || "";
    window.JVOrbe.estado(orbe, nuevo === "cargando" ? "piensa" : "reposo");
    if (cambio && t.isConnected) mover.entrar(cuerpo, { desde: "abajo", d: 3 });
  }
  poner(tipo);
  return { nodo, poner };
}
