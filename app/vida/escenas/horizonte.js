/* Escena "Horizonte": un paisaje grabado a dos tintas (fondo + tinta), como una lámina. Sierras lejanas con rayado que
   sigue el relieve y se abre del lado de la luz, llanura con líneas que se aplanan, pasto que se mueve con el viento,
   estrellas de noche o nubes de día, y un halo alrededor del foco (ahí la página pone el orbe: es el astro de la escena).
   actividad = viento y brillo del halo. Los pulsos son anillos que salen del foco.
   Las sierras se dibujan UNA vez por tamaño en lienzos aparte; por cuadro solo se mueven (paralaje) y se dibuja lo vivo. */
import { ruido2, azar, limitar } from "../vida.js";

const MARGEN = 48;

/* las sierras se hornean con los colores del momento; en un cambio de luz se hornea un segundo juego (alterna) y se cruzan */
function hacerCapas(m, col, n) {
  const w = m.w, h = m.h, W = w + MARGEN * 2;
  const fbm = function (x, y) { return n(x, y) * .58 + n(x * 2.1, y + 9) * .28 + n(x * 4.7, y + 31) * .14; };
  const ancho = Math.max(w, 520);
  return [0, 1, 2, 3].map(function (i) {
      const prof = i / 3;                                         // 0 lejos … 1 cerca
      const base = h * (.60 + .09 * i), amp = h * (.20 - .045 * i), frec = (1.3 + i * 1.1) / ancho;
      const elev = function (x) {
        let e = (fbm(x * frec + i * 53, i * 17) - .32) * 1.5;
        if (i === 0) e += .85 * Math.exp(-Math.pow((x - W * .7) / (W * .11), 2));      // un cerro que manda, a la derecha
        if (i === 1) e += .35 * Math.exp(-Math.pow((x - W * .16) / (W * .14), 2));
        return Math.max(0, e) * amp;
      };
      const c = document.createElement("canvas");
      c.width = Math.round(W * m.dpr); c.height = Math.round(h * m.dpr);
      const g = c.getContext("2d");
      g.scale(m.dpr, m.dpr);
      // silueta opaca: tapa lo que queda atrás
      g.beginPath(); g.moveTo(0, h);
      for (let x = 0; x <= W; x += 3) g.lineTo(x, base - elev(x));
      g.lineTo(W, h); g.closePath(); g.fillStyle = col.fondo.css; g.fill();
      // rayado de grabado
      const paso = 4.5 + prof * 3.5;
      g.strokeStyle = col.tinta.css; g.lineWidth = .75 + prof * .45; g.lineCap = "round"; g.globalAlpha = .34 + .5 * prof;
      for (let k = 0; k < 110; k++) {
        const baja = k * paso * (1 + k * .045), sigue = Math.max(0, 1 - k * .075);
        if (base - amp * sigue + baja > h + 4) break;
        g.beginPath();
        let dentro = false;
        for (let x = 0; x <= W; x += 3) {
          const e = elev(x), pend = (elev(x + 4) - elev(x - 4)) / 8;
          const sombra = limitar(.56 - pend * 1.5 * sigue + k * .004, .1, .9);   // la luz viene de la izquierda
          const y = base - e * sigue + baja + (n(x * .018, k * .37 + i * 7) - .5) * paso * .8;
          if (n(x * .03 + k * .21, k * .83 + i * 20) < sombra) { if (dentro) g.lineTo(x, y); else { g.moveTo(x, y); dentro = true; } }
          else dentro = false;
        }
        g.stroke();
      }
      // línea de cresta: firme en lo lejano, apenas en lo cercano
      g.globalAlpha = .75 - prof * .35; g.lineWidth = 1 + prof * .2; g.beginPath();
      for (let x = 0; x <= W; x += 3) { const y = base - elev(x); if (x) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
      return { img: c, prof: prof };
    });
}

/* las sierras opacas apiladas, hechas UNA imagen: un drawImage por cuadro en vez de uno por capa (ORBE-FONDO-1: bajaba los tirones del orbe) */
function componer(capas, m) {
  const c = document.createElement("canvas"), g0 = capas[0].img;
  c.width = g0.width; c.height = g0.height;
  const g = c.getContext("2d");
  for (let i = 0; i < capas.length; i++) g.drawImage(capas[i].img, 0, 0);
  return c;
}

export const horizonte = {
  fps: 30,

  iniciar: function (m) {
    const w = m.w, h = m.h, col = m.col, n = ruido2(7), r = azar(23), W = w + MARGEN * 2;
    const fbm = function (x, y) { return n(x, y) * .58 + n(x * 2.1, y + 9) * .28 + n(x * 4.7, y + 31) * .14; };
    const ancho = Math.max(w, 520);

    const capas = hacerCapas(m, col, n);

    const matas = [];
    const cuantas = Math.round(limitar(w / 16, 26, 90));
    for (let i = 0; i < cuantas; i++) {
      const y = h - r() * h * .15, cerca = 1 - (h - y) / (h * .15);
      matas.push({ x: r() * W - MARGEN, y: y, alto: (9 + r() * 15) * (.55 + cerca * .7), hojas: 4 + Math.floor(r() * 4), fase: r() * 6.28, abre: .5 + r() * .6 });
    }
    const estrellas = [];
    for (let i = 0; i < Math.round(limitar(w * h / 9000, 40, 170)); i++) estrellas.push({ x: r() * w, y: r() * h * .56, f: r() * 6.28, v: .4 + r() * 1.4, s: r() < .12 ? 1.6 : 1 });
    const nubes = [];
    for (let i = 0; i < 5; i++) {
      const rayas = [];
      for (let j = 0, nr = 5 + Math.floor(r() * 5); j < nr; j++) rayas.push({ dx: (r() - .5) * 60, dy: j * 5, largo: 30 + r() * 90 });
      nubes.push({ x: r() * W, y: h * (.08 + r() * .3), v: 3 + r() * 5, rayas: rayas });
    }
    return { n: n, alt: null, base: componer(capas), capas: capas, matas: matas, estrellas: estrellas, nubes: nubes, W: W, r: r, aves: null, proxAves: 6 + r() * 14 };
  },

  alterna: function (d, m) { d.alt = hacerCapas(m, m.col, d.n); },
  fijar: function (d) { if (d.alt) { d.capas = d.alt; d.alt = null; d.base = componer(d.capas); } },

  dibujar: function (ctx, d, s) {
    const w = s.w, h = s.h, col = s.col, t = s.t, nk = limitar((.65 - col.fondo.lum) / .4, 0, 1);   // 1 = noche, 0 = día, continuo para que el cambio de luz sea un fundido
    const fx = s.foco[0] * w, fy = s.foco[1] * h, R = Math.min(w, h);
    ctx.globalAlpha = 1;
    /* fondo liso + claridad del horizonte: no se mueven, así que se hornean en una imagen y se rehornean solo si cambian los colores (cambio de luz) */
    const clave = col.fondo.css + col.luz.css + w + "x" + h + ":" + nk.toFixed(3);
    if (!d.cielo || d.cielo.clave !== clave) {
      const c = d.cielo && d.cielo.c || document.createElement("canvas"); c.width = Math.round(w * s.dpr); c.height = Math.round(h * s.dpr);
      const k = c.getContext("2d"); k.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      k.fillStyle = col.fondo.css; k.fillRect(0, 0, w, h);
      const l = k.createLinearGradient(0, h * .3, 0, h * .66);
      l.addColorStop(0, col.luz.a(0)); l.addColorStop(1, col.luz.a(.28 - .18 * nk));
      k.fillStyle = l; k.fillRect(0, h * .3, w, h * .36);
      d.cielo = { c: c, clave: clave };
    }
    ctx.drawImage(d.cielo.c, 0, 0, w, h);

    // luz del astro y claridad del horizonte
    const resp = .5 + .5 * Math.sin(t * .5), fuerza = (.5 - .3 * nk) * (.7 + .3 * resp + .5 * s.actividad) * s.conexion;
    let g = ctx.createRadialGradient(fx, fy, 0, fx, fy, R * .62);
    g.addColorStop(0, col.luz.a(fuerza)); g.addColorStop(.35, col.luz.a(fuerza * .38)); g.addColorStop(1, col.luz.a(0));
    ctx.fillStyle = g; ctx.fillRect(fx - R * .62, fy - R * .62, R * 1.24, R * 1.24);   // el halo es transparente fuera de su radio: solo se pinta su caja (antes, el lienzo entero)

    // halos grabados alrededor del foco
    ctx.strokeStyle = col.tinta.css; ctx.lineWidth = .8;
    for (let i = 0; i < 3; i++) {
      const rr = R * (.115 + i * .062) * (1 + .018 * Math.sin(t * .6 - i * .9));
      ctx.globalAlpha = (.26 - i * .07) * s.conexion; ctx.setLineDash([2 + i * 2, 5 + i * 3]); ctx.lineDashOffset = -t * (4 + i * 3) * (i % 2 ? -1 : 1);
      ctx.beginPath(); ctx.arc(fx, fy, rr, 0, 6.2832); ctx.stroke();
    }
    ctx.setLineDash([]);

    // cielo
    if (nk > .01) {
      ctx.fillStyle = col.tinta.css;
      for (let i = 0; i < d.estrellas.length; i++) {
        const e = d.estrellas[i], dx = e.x - fx, dy = e.y - fy;
        if (dx * dx + dy * dy < R * R * .012) continue;
        ctx.globalAlpha = (.18 + .5 * (.5 + .5 * Math.sin(t * e.v + e.f))) * s.conexion * nk;
        ctx.fillRect(e.x + (s.px - .5) * -4, e.y, e.s, e.s);
      }
    }
    if (nk < .99) {
      ctx.strokeStyle = col.tinta.css; ctx.lineWidth = .8; ctx.globalAlpha = .3 * (1 - nk); ctx.beginPath();
      for (let i = 0; i < d.nubes.length; i++) {
        const nb = d.nubes[i], x0 = ((nb.x + t * nb.v * (.5 + s.actividad)) % (d.W + 200)) - 100 - MARGEN;
        for (let j = 0; j < nb.rayas.length; j++) { const ra = nb.rayas[j]; ctx.moveTo(x0 + ra.dx, nb.y + ra.dy); ctx.lineTo(x0 + ra.dx + ra.largo, nb.y + ra.dy); }
      }
      ctx.stroke();
    }

    // pulsos: anillos que salen del foco
    ctx.strokeStyle = col.luz.css; ctx.lineWidth = 1.2;
    for (let i = 0; i < s.pulsos.length; i++) {
      const p = s.pulsos[i], edad = t - p.t, k = edad / 4;
      ctx.globalAlpha = (1 - k) * (1 - k) * .6 * p.f;
      ctx.beginPath(); ctx.arc(p.x * w, p.y * h, R * (.06 + .5 * (1 - Math.pow(1 - k, 3))), 0, 6.2832); ctx.stroke();
    }

    // aves, cada tanto
    if (!s.quieto) {
      if (!d.aves && t > d.proxAves) d.aves = { t0: t, y: h * (.16 + d.r() * .2), n: 3 + Math.floor(d.r() * 3), dir: d.r() < .5 ? 1 : -1 };
      if (d.aves) {
        const a = d.aves, k = (t - a.t0) / 22;
        if (k > 1) { d.aves = null; d.proxAves = t + 30 + d.r() * 40; }
        else {
          ctx.strokeStyle = col.tinta.css; ctx.lineWidth = 1; ctx.globalAlpha = .6; ctx.beginPath();
          for (let i = 0; i < a.n; i++) {
            const x = (a.dir > 0 ? -40 + k * (w + 80) : w + 40 - k * (w + 80)) - a.dir * i * 16, y = a.y + (i % 2 ? 9 : 0) + i * 3 + Math.sin(t * .8 + i) * 3, al = 2.2 + 2.2 * Math.sin(t * 7 + i * 1.3);
            ctx.moveTo(x - 5, y - al); ctx.quadraticCurveTo(x - 2, y - al * .2, x, y); ctx.quadraticCurveTo(x + 2, y - al * .2, x + 5, y - al);
          }
          ctx.stroke();
        }
      }
    }

    // sierras con paralaje
    ctx.globalAlpha = 1;
    if (!d.alt) ctx.drawImage(d.base, -MARGEN, 0, d.W, h);   // fijas (sin paralaje): una sola imagen
    else for (let i = 0; i < d.capas.length; i++) {   // en pleno cambio de luz: capa por capa, el juego nuevo se funde encima (siluetas opacas)
      ctx.drawImage(d.capas[i].img, -MARGEN, 0, d.W, h);
      if (s.mezcla > 0) { ctx.globalAlpha = s.mezcla; ctx.drawImage(d.alt[i].img, -MARGEN, 0, d.W, h); ctx.globalAlpha = 1; }
    }

    // pasto al viento
    const viento = (.35 + s.actividad * 1.1) * (s.quieto ? 0 : 1);
    ctx.strokeStyle = col.tinta.css; ctx.lineWidth = 1; ctx.globalAlpha = .85; ctx.beginPath();
    const corr = (.5 - s.px) * 30;
    for (let i = 0; i < d.matas.length; i++) {
      const m = d.matas[i], mece = (Math.sin(t * 1.3 + m.fase + m.x * .012) + .5 * Math.sin(t * 2.9 + m.fase * 2)) * viento;
      for (let j = 0; j < m.hojas; j++) {
        const u = m.hojas === 1 ? 0 : j / (m.hojas - 1) - .5, alto = m.alto * (1 - Math.abs(u) * .5), x = m.x + corr;
        const px = x + u * m.alto * m.abre + mece * alto * .35, py = m.y - alto;
        ctx.moveTo(x + u * 3, m.y); ctx.quadraticCurveTo(x + u * m.alto * m.abre * .3, m.y - alto * .6, px, py);
      }
    }
    ctx.stroke();

    // sin conexión: la lámina se apaga
    if (s.conexion < .99) { ctx.globalAlpha = (1 - s.conexion) * .45; ctx.fillStyle = col.fondo.css; ctx.fillRect(0, 0, w, h); }
    ctx.globalAlpha = 1;
  }
};
