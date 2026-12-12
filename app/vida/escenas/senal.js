/* Escena "Señal": un campo de caracteres monoespaciados. En el foco, un planeta hecho de letras que gira (los continentes
   en acento, el mar en puntos sueltos), iluminado desde arriba a la izquierda; afuera, una señal tenue que sube.
   actividad = velocidad de giro y brillo. Los pulsos y el puntero son ondas que recorren el campo: escribir se ve.
   Es el fondo natural del modo Code. 20 cuadros por segundo: es texto, no hace falta más. */
import { ruido2, limitar } from "../vida.js";

const RAMPA = " .·:;+=*x%#@";
const ALFAS = [.42, .68, 1];

export const senal = {
  fps: 20,

  iniciar: function (m) {
    const chico = m.w < 600, cw = chico ? 8 : 10, ch = chico ? 14 : 17;
    const cols = Math.ceil(m.w / cw), filas = Math.ceil(m.h / ch), cubos = [];
    for (let i = 0; i < 6; i++) cubos.push([]);
    return { cw: cw, ch: ch, cols: cols, filas: filas, cubos: cubos, n: ruido2(41), nf: ruido2(5), fuente: (ch - 4) + 'px "Geist Mono", ui-monospace, "SF Mono", Consolas, monospace' };
  },

  dibujar: function (ctx, d, s) {
    const w = s.w, h = s.h, col = s.col, t = s.t, cw = d.cw, ch = d.ch;
    ctx.globalAlpha = 1; ctx.fillStyle = col.fondo.css; ctx.fillRect(0, 0, w, h);
    const cx = s.foco[0] * w, cy = s.foco[1] * h, R = Math.min(w, h) * (w < 600 ? .5 : .42);
    const giro = t * .07 + s.actividad * t * .12, brillo = (.62 + .38 * s.actividad) * (.35 + .65 * s.conexion);
    const mx = s.px * w, my = s.py * h, L = RAMPA.length;
    for (let i = 0; i < 6; i++) d.cubos[i].length = 0;

    for (let j = 0; j < d.filas; j++) {
      const y = j * ch, yc = y + ch / 2, dy = (yc - cy) / R;
      for (let i = 0; i < d.cols; i++) {
        const x = i * cw, xc = x + cw / 2, dx = (xc - cx) / R, d2 = dx * dx + dy * dy;
        let v = 0, tierra = 0;
        if (d2 < 1) {
          const z = Math.sqrt(1 - d2), lon = Math.atan2(dx, z) + giro, lat = Math.asin(dy);
          const luz = Math.max(0, -dx * .5 - dy * .55 + z * .67);
          const c = d.n(lon * 1.5 + 10, lat * 2.4 + 10) * .66 + d.n(lon * 4.2 + 3, lat * 6 + 7) * .34;
          if (c > .5) { tierra = 1; v = (.28 + .72 * luz) * (.75 + .25 * limitar((c - .5) * 8, 0, 1)); }
          else if ((i + j * 3) % 4 === 0) v = .1 + .26 * luz;
          v += Math.pow(1 - z, 3) * .22;                      // atmósfera en el borde
          v *= brillo;
        } else {
          const dist = Math.sqrt(d2) - 1;
          v = Math.max(0, d.nf(i * .06, j * .1 - t * .05) - .64) * 1.1 * s.conexion + Math.max(0, .16 - dist * 1.4) * brillo;
        }
        for (let q = 0; q < s.pulsos.length; q++) {            // ondas
          const p = s.pulsos[q], edad = t - p.t, rr = Math.hypot(xc - p.x * w, yc - p.y * h) / cw, fr = rr - edad * 22;
          v += Math.exp(-fr * fr / 9) * (1 - edad / 4) * .7 * p.f;
        }
        const dm = Math.hypot(xc - mx, yc - my);
        if (dm < 96) v += (1 - dm / 96) * .22;
        if (v < .07) continue;
        if (v > 1) v = 1;
        d.cubos[(tierra ? 3 : 0) + (v > .66 ? 2 : v > .33 ? 1 : 0)].push(RAMPA[Math.min(L - 1, 1 + Math.floor(v * (L - 1)))], x, y);
      }
    }
    ctx.font = d.fuente; ctx.textBaseline = "top";
    for (let b = 0; b < 6; b++) {
      const cubo = d.cubos[b];
      if (!cubo.length) continue;
      ctx.fillStyle = b > 2 ? col.acento.css : col.tinta.css; ctx.globalAlpha = ALFAS[b % 3] * (b > 2 ? 1 : .9);
      for (let k = 0; k < cubo.length; k += 3) ctx.fillText(cubo[k], cubo[k + 1], cubo[k + 2]);
    }
    ctx.globalAlpha = 1;
  }
};
