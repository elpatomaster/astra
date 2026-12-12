/* Movimiento: el ÚNICO lugar de JS que conoce duraciones y curvas. Las lee de los tokens (una vez, al primer uso) y
   expone helpers con nombre. Ninguna pantalla llama a Element.animate con números propios.
   Con prefers-reduced-motion las duraciones valen 1 ms (el token colapsa): el estado final siempre queda bien sin animar.
   Solo se anima transform, opacity y filter. */
let T = null;
function leer() {
  if (T) return T;
  const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
  T = {
    d: [0, 1, 2, 3, 4, 5].map(i => i ? parseFloat(v("--d-" + i)) : 0),
    c: { salida: v("--c-salida"), entrada: v("--c-entrada"), ida: v("--c-ida-vuelta"), resorte: v("--c-resorte") },
    cascada: parseFloat(v("--cascada")) || 0
  };
  return T;
}
export const dur = n => leer().d[n];
export const curva = n => leer().c[n];
export const escalonado = () => leer().cascada;
export const reducido = () => leer().d[3] <= 1;

const esc = () => reducido() ? 0 : 1;   // con movimiento reducido tampoco se espera
const DESDE = {
  linea: { transform: "translateY(105%)" }, forma: { transform: "scale(.6)" },
  abajo: { transform: "translateY(14px)" }, arriba: { transform: "translateY(-14px)" }, escala: { transform: "scale(.94)" },
  izquierda: { transform: "translateX(-14px)" }, fundido: { transform: "none" }
};

/* aparece: fundido + desplazamiento corto. fill backwards: el estado natural del elemento es el final. */
export function entrar(el, o = {}) {
  const d = DESDE[o.desde || "abajo"];
  const op = o.fundido === false ? 1 : 0;
  return el.animate([{ opacity: op, filter: o.desenfoque ? "blur(6px)" : "none", ...d }, { opacity: 1, filter: "none", transform: "none" }],
    { duration: dur(o.d || 4), easing: curva(o.curva || "salida"), delay: (o.retardo || 0) * esc(), fill: "backwards" });
}
/* se va: devuelve una promesa; el elemento queda invisible (fill forwards) hasta que quien llama lo saque. */
export function salir(el, o = {}) {
  const d = DESDE[o.hacia || "abajo"];
  const a = el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, ...d }], { duration: dur(o.d || 3), easing: curva("entrada"), delay: (o.retardo || 0) * esc(), fill: "forwards" });
  return a.finished.then(() => a, () => a);
}
/* varios hermanos que entran juntos, uno tras otro (--cascada) */
export function cascada(lista, o = {}) {
  return Array.from(lista).map((el, i) => entrar(el, { ...o, retardo: (o.retardo || 0) + i * escalonado() }));
}
/* FLIP: mide, deja que cambiar() mueva el DOM, y anima cada elemento desde donde estaba hasta donde quedó. */
export function flip(els, cambiar, o = {}) {
  const lista = [].concat(els), antes = lista.map(e => e.getBoundingClientRect());
  cambiar();
  return lista.map((e, i) => {
    const d = e.getBoundingClientRect(), dx = antes[i].left - d.left, dy = antes[i].top - d.top;
    if (!dx && !dy) return null;
    return e.animate([{ transform: "translate(" + dx + "px," + dy + "px)" }, { transform: "none" }], { duration: dur(o.d || 3), easing: curva("ida") });
  });
}
/* volar: `hasta` parte de la posición de `desde` (elemento o rect) y llega a la suya. Con escala:true crece/achica parejo. */
export function volar(desde, hasta, o = {}) {
  const a = desde.getBoundingClientRect ? desde.getBoundingClientRect() : desde, b = hasta.getBoundingClientRect();
  const dx = a.left + a.width / 2 - (b.left + b.width / 2), dy = a.top + a.height / 2 - (b.top + b.height / 2);   // de centro a centro: el origen del transform es el centro
  const s = o.escala && b.width ? a.width / b.width : 1;
  const ini = { transform: "translate(" + dx + "px," + dy + "px) scale(" + s + ")", opacity: o.opacidad == null ? 1 : o.opacidad };
  return hasta.animate([ini, { transform: "none", opacity: 1 }], { duration: dur(o.d || 4), easing: curva(o.curva || "ida"), delay: (o.retardo || 0) * esc() });
}
/* presionar: un hundido breve (escala .97) para cuando el estado :active no alcanza (teclado, programático) */
export function presionar(el) {
  return el.animate([{ transform: "scale(1)" }, { transform: "scale(.97)", offset: .4 }, { transform: "scale(1)" }], { duration: dur(1) * 2, easing: curva("salida") });
}
/* resorte: un rebote chico para lo que el dedo acaba de soltar (insignia, interruptor) */
export function resorte(el, desde = .7) {
  return el.animate([{ transform: "scale(" + desde + ")" }, { transform: "scale(1)" }], { duration: dur(4), easing: curva("resorte") });
}
/* una palabra que se aclara: fundido corto + desenfoque que se va (streaming) */
export function aclarar(el) {
  return el.animate([{ opacity: 0, filter: "blur(5px)" }, { opacity: 1, filter: "blur(0)" }], { duration: dur(2), easing: curva("salida") });
}
/* un brillo que recorre algo vivo (herramienta corriendo): lo mueve la pantalla con una clase; esto es para el pulso suelto */
export function latir(el) {
  return el.animate([{ opacity: 1 }, { opacity: .45 }, { opacity: 1 }], { duration: dur(5), easing: curva("ida"), iterations: Infinity });
}
/* dígitos que ruedan: cada celda cambia su carácter subiendo el viejo y entrando el nuevo */
export function rodar(contenedor, texto, sentido = 1) {
  const celdas = Array.from(contenedor.children);
  const largo = Math.max(celdas.length, texto.length);
  while (contenedor.children.length < largo) { const c = document.createElement("span"); c.className = "rueda-celda"; contenedor.append(c); }
  Array.from(contenedor.children).forEach((c, i) => {
    const nuevo = texto[i] == null ? "" : texto[i], viejo = c.dataset.v == null ? "" : c.dataset.v;
    if (nuevo === viejo && c.firstChild) return;
    c.dataset.v = nuevo;
    const entra = document.createElement("span"); entra.textContent = nuevo;
    const sale = c.firstChild;
    c.append(entra);
    entra.animate([{ transform: "translateY(" + (sentido * 100) + "%)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: dur(3), easing: curva("salida") });
    if (sale) {
      const a = sale.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(" + (-sentido * 100) + "%)", opacity: 0 }], { duration: dur(3), easing: curva("salida"), fill: "forwards" });
      a.finished.then(() => sale.remove(), () => sale.remove());
    }
  });
}
/* recorrer: una bolita de demostración que va de un extremo al otro con la duración y la curva pedidas (hoja #movimiento) */
export function recorrer(el, d, c, distancia) {
  return el.animate([{ transform: "translateX(0)" }, { transform: "translateX(" + distancia + "px)" }], { duration: typeof d === "number" && d <= 5 ? dur(d) : d, easing: curva(c), fill: "both", direction: "normal" });
}
export default { dur, curva, entrar, salir, cascada, flip, volar, presionar, resorte, aclarar, latir, rodar, reducido, recorrer };
