/* Escena "Bruma": niebla de luz. Manchas grandes y blandas que derivan muy despacio, una luz que nace en el foco
   (donde la página pone el orbe) y grano fino encima para que no se vean bandas. Es la más barata y la que mejor
   acompaña tarjetas de vidrio (backdrop-filter) por delante. actividad = la luz del foco crece y la niebla se mueve más. */
import { azar } from "../vida.js";

export const bruma = {
  fps: 24,

  iniciar: function (m) {
    const r = azar(3), manchas = [];
    const tintas = ["luz", "acento", "luz", "tinta", "acento", "luz"];
    for (let i = 0; i < 6; i++) manchas.push({ x: r(), y: .1 + r() * .8, rad: .34 + r() * .3, ax: .08 + r() * .14, ay: .05 + r() * .1, vx: .03 + r() * .05, vy: .025 + r() * .04, f: r() * 6.28, c: tintas[i], a: .1 + r() * .12 });
    const g = document.createElement("canvas"); g.width = g.height = 160;
    const gc = g.getContext("2d"), im = gc.createImageData(160, 160);
    for (let i = 0; i < im.data.length; i += 4) { const v = r() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    gc.putImageData(im, 0, 0);
    return { manchas: manchas, grano: g };
  },

  dibujar: function (ctx, d, s) {
    const w = s.w, h = s.h, col = s.col, t = s.t, R = Math.max(w, h), nk = Math.min(1, Math.max(0, (.65 - col.fondo.lum) / .4));   // 1 = noche, 0 = día (continuo)
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; ctx.fillStyle = col.fondo.css; ctx.fillRect(0, 0, w, h);
    const vel = 1 + s.actividad * 1.6;
    for (let i = 0; i < d.manchas.length; i++) {
      const m = d.manchas[i];
      const x = (m.x + Math.sin(t * m.vx * vel + m.f) * m.ax + (.5 - s.px) * .03 * (i + 1)) * w, y = (m.y + Math.cos(t * m.vy * vel + m.f * 1.7) * m.ay + (.5 - s.py) * .02 * (i + 1)) * h;
      const rad = m.rad * R * (1 + .06 * Math.sin(t * .2 + i)), c = col[m.c], a = m.a * (1.5 - .5 * nk) * (.4 + .6 * s.conexion) * (m.c === "tinta" ? nk : m.c === "acento" ? .3 + .7 * nk : 1);   // de día no hay manchas de tinta (ensucian el crema) y el acento queda apenas insinuado
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, c.a(a)); g.addColorStop(.5, c.a(a * .42)); g.addColorStop(1, c.a(0));
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    // la luz del foco: respira, crece con la actividad y con cada pulso
    let empuje = 0;
    for (let i = 0; i < s.pulsos.length; i++) { const e = (t - s.pulsos[i].t) / 4; empuje += (1 - e) * (1 - e) * s.pulsos[i].f; }
    const fx = s.foco[0] * w, fy = s.foco[1] * h, fr = Math.min(w, h) * (.4 + .12 * s.actividad + .1 * empuje) * (1 + .04 * Math.sin(t * .7));
    const fa = (.3 + .04 * nk) * (.6 + .4 * s.actividad + .3 * empuje) * s.conexion;
    const g2 = ctx.createRadialGradient(fx, fy, 0, fx, fy, fr);
    g2.addColorStop(0, col.acento.a(fa)); g2.addColorStop(.3, col.acento.a(fa * .45)); g2.addColorStop(.62, col.luz.a(fa * .16)); g2.addColorStop(1, col.luz.a(0));
    ctx.fillStyle = g2; ctx.fillRect(0, 0, w, h);
    // grano
    ctx.globalAlpha = (.03 + .02 * nk) * Math.abs(2 * nk - 1); ctx.globalCompositeOperation = nk > .5 ? "screen" : "source-over";   // de día: grano tenue, sin multiply;   // el grano se apaga a mitad del cambio, cuando cambia de modo de mezcla
    const p = ctx.createPattern(d.grano, "repeat"); ctx.fillStyle = p; ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  }
};
