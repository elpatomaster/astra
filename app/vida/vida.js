/* Vida: motor de fondos vivos de Astra.
   Un lienzo, una escena enchufable y un estado chico que la app va empujando. La escena nunca sabe de la app.

     import { crearVida } from "./vida/vida.js";
     import { horizonte } from "./vida/escenas/horizonte.js";
     const vida = crearVida(lienzo, horizonte, { foco: [.5, .36] });
     vida.poner({ actividad: .8 });      // 0 reposo … 1 mucho trabajo (agentes corriendo, Astra pensando)
     vida.poner({ conexion: false });    // la escena se apaga despacio
     vida.pulso(.5, .36);                // un latido que nace en ese punto (0..1 del lienzo): mensaje enviado, tarea lista
     vida.repintar();                    // cambió el tema o la hora: relee los colores y rearma
     vida.destruir();

   Colores: salen de variables CSS del propio lienzo (--vida-fondo, --vida-tinta, --vida-luz, --vida-acento), en hex.
   Costo: un requestAnimationFrame por lienzo, a los fps que pide la escena; se frena con la pestaña oculta o el lienzo
   fuera de pantalla. Con prefers-reduced-motion dibuja un cuadro quieto y solo repinta cuando cambia el estado.
   Sin estilos inline ni nada que choque con la CSP (solo canvas y CSSOM).

   Contrato de una escena:  { fps, iniciar(m) -> datos, dibujar(ctx, datos, s) }
     m = { w, h, dpr, col }                       col = { fondo, tinta, luz, acento } con .css, .rgb y .a(alfa)
     s = { t, dt, w, h, col, actividad, conexion, px, py, foco, pulsos, quieto }   (todo ya suavizado) */

const REDUCIDO = window.matchMedia("(prefers-reduced-motion: reduce)");

/* mulberry32: azar con semilla, para que una escena se vea igual en cada carga */
export function azar(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* ruido de valor 2D suave, 0..1 */
export function ruido2(semilla) {
  const r = azar(semilla), p = new Uint8Array(512), g = new Float32Array(256);
  for (let i = 0; i < 256; i++) { p[i] = i; g[i] = r(); }
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)), x = p[i]; p[i] = p[j]; p[j] = x; }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  return function (x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, X = xi & 255, Y = yi & 255;
    const a = g[p[p[X] + Y]], b = g[p[p[X + 1] + Y]], c = g[p[p[X] + Y + 1]], d = g[p[p[X + 1] + Y + 1]];
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

export const limitar = (v, a, b) => v < a ? a : v > b ? b : v;

function hacerColor(rgb) {
  rgb = rgb.map(function (v) { return Math.round(limitar(v, 0, 255)); });
  const lum = (.2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2]) / 255;
  return { css: "rgb(" + rgb.join(",") + ")", rgb: rgb, lum: lum, a: function (al) { return "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + al + ")"; } };
}
function leerColor(ctx, css) {
  ctx.fillStyle = "#000"; ctx.fillStyle = css || "#000";
  const s = ctx.fillStyle;
  let rgb = [0, 0, 0];
  if (s[0] === "#") rgb = [1, 3, 5].map(function (i) { return parseInt(s.slice(i, i + 2), 16); });
  else { const m = s.match(/[\d.]+/g); if (m) rgb = m.slice(0, 3).map(Number); if (/^color\(/.test(s)) rgb = rgb.map(function (v) { return v * 255; }); }
  const c = hacerColor(rgb);
  if (s[0] === "#") c.css = s;
  return c;
}
/* mezcla de dos juegos de colores {fondo,tinta,luz,acento}, k de 0 a 1 */
function mezclar(a, b, k) {
  const r = {};
  for (const n of ["fondo", "tinta", "luz", "acento"]) r[n] = hacerColor(a[n].rgb.map(function (v, i) { return v + (b[n].rgb[i] - v) * k; }));
  return r;
}

export function crearVida(lienzo, escena, inicial) {
  const ctx = lienzo.getContext("2d");
  const est = Object.assign({ actividad: 0, conexion: true, px: .5, py: .5, foco: [.5, .4] }, inicial || {});
  const suave = { actividad: est.actividad, conexion: est.conexion ? 1 : 0, px: .5, py: .5, foco: est.foco.slice() };
  let w = 0, h = 0, dpr = 1, col = null, mez = null, datos = null, raf = 0, ult = 0, t = 0, aLaVista = true, vivo = true, pulsos = [];
  const paso = 1 / (escena.fps || 30), siempre = !!est.siempre;   // siempre: anima aunque el sistema pida movimiento reducido (el fondo de Astra: solo se mece el pasto, nada se desplaza)

  function colores() {
    const cs = getComputedStyle(lienzo), v = function (n) { return cs.getPropertyValue(n).trim(); };
    return { fondo: leerColor(ctx, v("--vida-fondo")), tinta: leerColor(ctx, v("--vida-tinta")), luz: leerColor(ctx, v("--vida-luz")), acento: leerColor(ctx, v("--vida-acento")) };
  }
  function medir() {
    const r = lienzo.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    w = Math.round(r.width); h = Math.round(r.height);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    lienzo.width = Math.round(w * dpr); lienzo.height = Math.round(h * dpr);
    col = mez ? mez.b : colores(); mez = null;   // a mitad de un cambio de luz el lienzo todavía lee colores intermedios: manda el destino
    datos = escena.iniciar({ w: w, h: h, dpr: dpr, col: col });
    pedir(true);
  }
  function pedir(ya) { if (ya) ult = 0; if (!raf && vivo) raf = requestAnimationFrame(cuadro); }
  function cuadro(ms) {
    raf = 0;
    if (!datos || !vivo) return;
    const ahora = ms / 1000, quieto = REDUCIDO.matches && !siempre;
    let dt = ahora - ult;
    if (ult && dt < paso - .003) { pedir(); return; }
    dt = ult ? Math.min(.1, dt) : paso; ult = ahora;
    let mezclando = false;
    if (mez) {
      if (mez.t0 == null) mez.t0 = ahora;
      const f = limitar((ahora - mez.t0) / mez.dur, 0, 1), e = f * f * (3 - 2 * f);
      mezclando = true; mez.k = e;
      if (f >= 1) { col = mez.b; if (escena.fijar) escena.fijar(datos); mez = null; } else col = mezclar(mez.a, mez.b, e);
    }
    const k = quieto ? 1 : 1 - Math.exp(-dt * 2.5), kp = quieto ? 1 : 1 - Math.exp(-dt * 5);
    suave.actividad += (est.actividad - suave.actividad) * k;
    suave.conexion += ((est.conexion ? 1 : 0) - suave.conexion) * k;
    suave.px += (est.px - suave.px) * kp; suave.py += (est.py - suave.py) * kp;
    suave.foco[0] += (est.foco[0] - suave.foco[0]) * k; suave.foco[1] += (est.foco[1] - suave.foco[1]) * k;   // el halo viaja, no salta
    if (!quieto) t += dt * (.2 + .8 * suave.conexion);
    pulsos = pulsos.filter(function (p) { return t - p.t < 4; });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    escena.dibujar(ctx, datos, { t: t, dt: dt, w: w, h: h, dpr: dpr, col: col, actividad: suave.actividad, conexion: suave.conexion, px: suave.px, py: suave.py, foco: suave.foco, pulsos: pulsos, quieto: quieto, mezcla: mez ? mez.k : 0, mezclando: mezclando });
    if (!quieto && aLaVista && !document.hidden) pedir();
  }

  function puntero(e) {
    if (e.pointerType && e.pointerType !== "mouse") return;   // solo el mouse: en el celu cada toque al scrollear corría el paisaje a los costados
    const r = lienzo.getBoundingClientRect();
    if (!r.width) return;
    est.px = limitar((e.clientX - r.left) / r.width, 0, 1); est.py = limitar((e.clientY - r.top) / r.height, 0, 1);
    if (REDUCIDO.matches) return;   // quieto: el puntero no mueve nada
    pedir();
  }
  const ro = new ResizeObserver(function () { medir(); });
  const io = new IntersectionObserver(function (v) { aLaVista = v[0].isIntersecting; if (aLaVista) pedir(true); });
  function visibilidad() { if (!document.hidden) pedir(true); }
  ro.observe(lienzo); io.observe(lienzo);
  if (!est.fijo) window.addEventListener("pointermove", puntero, { passive: true });   // fijo: sin paralaje, el paisaje no sigue al mouse
  document.addEventListener("visibilitychange", visibilidad);
  REDUCIDO.addEventListener("change", function () { pedir(true); });
  medir();

  return {
    poner: function (cambio) { Object.assign(est, cambio); pedir(); },
    suave: function () { return { px: suave.px, py: suave.py, foco: suave.foco.slice() }; },   // para los checks
    pulso: function (x, y, fuerza) { if (REDUCIDO.matches) return; pulsos.push({ x: x == null ? est.foco[0] : x, y: y == null ? est.foco[1] : y, f: fuerza == null ? 1 : fuerza, t: t }); if (pulsos.length > 4) pulsos.shift(); pedir(); },
    repintar: medir,
    /* cambio de luz: la escena NO se reinicia. Los colores pasan de los actuales a los nuevos en `ms` (cuadro a cuadro); lo que la
       escena horneó con ellos (las sierras de horizonte) lo cruza ella misma con escena.alterna / s.mezcla / escena.fijar.
       nuevos = { fondo, tinta, luz, acento } en css. Con movimiento reducido o sin escena armada, se cambia de una. */
    colorear: function (nuevos, ms) {
      const b = {};
      for (const n of ["fondo", "tinta", "luz", "acento"]) b[n] = leerColor(ctx, nuevos[n]);
      if (mez) {   // otro cambio a mitad de uno: se asienta en el extremo más cercano y se sigue desde ahí
        if (mez.k > .5) { col = mez.b; if (escena.fijar) escena.fijar(datos); } else { col = mez.a; datos.alt = null; }
        mez = null;
      }
      if (!datos) { col = b; return; }
      if (REDUCIDO.matches || !ms) { mez = { b: b }; medir(); return; }
      mez = { a: col, b: b, t0: null, dur: ms / 1000, k: 0 };
      if (escena.alterna) escena.alterna(datos, { w: w, h: h, dpr: dpr, col: b });
      pedir(true);
    },
    colores: function () { return col; },
    destruir: function () { vivo = false; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); window.removeEventListener("pointermove", puntero); document.removeEventListener("visibilitychange", visibilidad); }
  };
}
