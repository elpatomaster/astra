/* El orbe de Astra (la cara): un cuerpo azul que respira y se deforma, cinco bolitas que orbitan como planetas y
   rayos que iluminan una nube por dentro. Todo al azar en cada orbe, con SVG a mano (sin filtros ni librerías).
   Versión aprobada: app_dev/orbes/orbe_final.html (muestra 22c). Se carga ANTES de app.js (no depende de JV).
     var nodo = JVOrbe.crear({ tam: 96, mini: false, estado: "reposo" });   // <span class="jv-orbe">; tam en px (sin tam, manda el CSS)
     JVOrbe.estado(nodo, "piensa" | "escucha" | "habla" | null);               // null = reposo
     JVOrbe.pulso(nodo, 0..1);                                                 // un latido puntual del cuerpo
     JVOrbe.agentes(nodo, [{ color: "var(--origen-claude)", espera: false }]);  // 0..5 agentes corriendo: sus bolitas se tiñen (más de 5: las 5 primeras); [] o null = órbita tranquila de siempre
     JVOrbe.nivel(0..1);                                                       // volumen de la voz (o del micrófono al escuchar): mueve el cuerpo en "habla" y "escucha"
   mini: solo el cuerpo (sin bolitas ni rayos), 16 puntos y 20 cuadros por segundo: para los de 12 a 28 px.
   Un solo requestAnimationFrame para todos; se frena con la pestaña oculta. No respeta prefers-reduced-motion a propósito: es la cara de Astra y el dueño la quiere viva (con "quitar animaciones" del sistema quedaba quieta).
   Los colores salen de variables CSS (--o-claro, --o-base, --o-medio, --o-oscuro, --o-hondo, --o-sombra) para teñirlo. */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg", TAU = Math.PI * 2, uid = 0, NB = 5, SEQ = [0, 1, 2, 3, 4];   // NB: cantidad de bolitas
  var P = {   // vel/giro: ritmo de las ondas y del giro; a: ondas k=2,3,4; band: radio de las bolitas; w: giro orbital; nube: vaivén de las nubes interiores
    reposo: { vel: .5, giro: .08, a: [.035, .02, .010], w: .55, nube: 7 },
    piensa: { vel: 1.5, giro: .5, a: [.04, .02, .010], w: 1.0, nube: 13 },
    escucha: { vel: .75, giro: .18, a: [.04, .02, .010], w: .45, nube: 9 },
    habla: { vel: 1.5, giro: .4, a: [.035, .015, .007], w: .55, nube: 12 }
  };
  var vivos = [], raf = 0, ultT = 0, nivelVoz = 0, apagado = false;   // apagado: sin conexión, la tormenta se detiene (orbe_vivo.js)

  function mk(tag, at, pad) { var e = document.createElementNS(NS, tag); for (var k in at) e.setAttribute(k, at[k]); if (pad) pad.appendChild(e); return e; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function grad(defs, id, tipo, at, stops) {
    var g = mk(tipo, Object.assign({ id: id }, at), defs);
    stops.forEach(function (s) { var e = mk("stop", { offset: s[0] }, g); e.style.stopColor = s[1]; if (s[2] != null) e.style.stopOpacity = s[2]; });
  }

  function armar(tam, mini) {
    var id = "jvo" + (++uid) + "-", host = document.createElement("span");
    host.className = "jv-orbe" + (mini ? " mini" : "");
    if (tam) { host.style.width = tam + "px"; host.style.height = tam + "px"; }
    var svg = mk("svg", { viewBox: "0 0 100 100", "aria-hidden": "true", focusable: "false" }, host);
    var defs = mk("defs", {}, svg), N = mini ? 16 : 40;
    var C = "var(--o-claro)", B = "var(--o-base)", M = "var(--o-medio)", O = "var(--o-oscuro)", H = "var(--o-hondo)", S = "var(--o-sombra)";
    grad(defs, id + "h", "radialGradient", {}, [[0, B, .16], [.6, B, .07], [1, B, 0]]);
    grad(defs, id + "d", "radialGradient", { cx: ".35", cy: ".3", r: ".8" }, [[0, C], [.5, B], [1, M]]);
    grad(defs, id + "l", "radialGradient", { cx: ".35", cy: ".3", r: ".8" }, [[0, B], [.6, O], [1, H]]);
    grad(defs, id + "x", "radialGradient", {}, [[0, "#fff", .95], [.35, C, .5], [1, C, 0]]);
    grad(defs, id + "b", "linearGradient", { x1: "0", y1: "0", x2: "1", y2: "1" }, [[0, B], [1, M]]);
    grad(defs, id + "a", "radialGradient", {}, [[0, C, .85], [1, C, 0]]);
    grad(defs, id + "m", "radialGradient", {}, [[0, C, .9], [1, C, 0]]);
    grad(defs, id + "o", "radialGradient", {}, [[0, O, .75], [1, O, 0]]);
    grad(defs, id + "s", "radialGradient", {}, [[0, "#fff", .5], [1, "#fff", 0]]);
    grad(defs, id + "r", "radialGradient", { cx: ".45", cy: ".4", r: ".62" }, [[.72, S, 0], [1, S, .4]]);
    var pcEl = mk("path", {}, mk("clipPath", { id: id + "c" }, defs));
    var halo = null, trasG = null, D = [], DL = [], DN = [], GL = [], TN = [], SL = [];
    if (!mini) { halo = mk("circle", { cx: 50, cy: 50, r: 58, fill: "url(#" + id + "h)" }, svg); trasG = mk("g", { "class": "jvo-bol" }, svg); }
    var raiz = mk("g", {}, svg), frenteG = mk("g", { "class": "jvo-bol" }, svg);
    if (!mini) for (var j = 0; j < NB; j++) {
      var gg = mk("g", {}, frenteG), stp = [];
      var gt = mk("radialGradient", { id: id + "t" + j, cx: ".35", cy: ".3", r: ".8" }, defs), gq = mk("radialGradient", { id: id + "g" + j }, defs);
      [[0, 1], [.5, 1], [1, 1]].forEach(function (z) { stp.push(mk("stop", { offset: z[0] }, gt)); });
      [0, 1].forEach(function (z) { var e = mk("stop", { offset: z }, gq); e.style.stopOpacity = z ? 0 : .75; stp.push(e); });
      GL.push(mk("circle", { r: 8, fill: "url(#" + id + "g" + j + ")", opacity: 0 }, gg));
      SL.push({ on: false, color: null, cur: null, from: null, to: null, k: 1, pres: 1, tint: 0, es: 0, bump: 0, stp: stp });
      DL.push(mk("circle", { r: 4.5, fill: "url(#" + id + "l)", "data-bolita": "1" }, gg)); DN.push(mk("circle", { r: 4.5, fill: "url(#" + id + "d)" }, gg)); TN.push(mk("circle", { r: 4.5, fill: "url(#" + id + "t" + j + ")", opacity: 0 }, gg)); D.push(gg);
    }
    var gi = mk("g", { "clip-path": "url(#" + id + "c)" }, raiz);
    mk("rect", { x: -10, y: -10, width: 120, height: 120, fill: "url(#" + id + "b)" }, gi);
    var nb = [mk("circle", { r: 30, fill: "url(#" + id + "a)" }, gi), mk("circle", { r: 32, fill: "url(#" + id + "m)" }, gi), mk("circle", { r: 30, fill: "url(#" + id + "o)" }, gi)];
    var gb = mk("g", {}, gi), TO = [], RY = [], ang0 = rnd(-12, 12);
    if (!mini) {   // las "tormentas" no se dibujan: solo marcan por dónde cae cada rayo
      for (var q = 0; q < 3; q++) TO.push({ y: 50 + rnd(-30, 30), dy: rnd(-3, 3), x: rnd(-15, 115), sp: rnd(1.5, 4) * (Math.random() < .5 ? -1 : 1), cy: 50, k: 1 });
      for (q = 0; q < 2; q++) RY.push({ T: TO[q], prox: rnd(.5, 3), ini: -9, el: mk("circle", { r: 20, fill: "url(#" + id + "x)", opacity: 0 }, gb) });
    }
    var sh = mk("ellipse", { rx: 20, ry: 14, fill: "url(#" + id + "s)" }, gi);
    mk("rect", { x: -10, y: -10, width: 120, height: 120, fill: "url(#" + id + "r)" }, gi);
    function ruido() { return [0, 1, 2, 3].map(function () { return [.12 + Math.random() * .5, Math.random() * TAU]; }); }
    var st = { vel: .5, giro: .08, a: [.035, .02, .01], w: .3, nube: 7, ph: 0, rot: 0, x: 0, v: 0, env: 0, pos: SEQ.map(function () { return [50, 50]; }), pv: SEQ.map(function () { return [0, 0]; }), hist: [],
      nt: 0, nz: SEQ.map(function () { return [0, 1, 2].map(ruido); }),
      orb: SEQ.map(function (i) { return i / NB * TAU + rnd(-.3, .3); }), tl: SEQ.map(function () { return Math.random() * Math.PI; }), base: SEQ.map(function () { return .8 + Math.random() * .4; }) };
    var pl = [1.2, 1.32, 1.44, 1.56, 1.68], R0 = 35;
    function rad(th, A, ph, rot) { return R0 * (1 + A[0] * Math.sin(2 * (th - rot) + ph) + A[1] * Math.sin(3 * (th - rot) - ph * 1.3 + 1.7) + A[2] * Math.sin(4 * (th - rot) + ph * 1.9 + 3.1)); }
    function trazo(A, ph, rot) {
      var p = [], i;
      for (i = 0; i < N; i++) { var th = i / N * TAU, r = rad(th, A, ph, rot); p.push([50 + r * Math.cos(th), 50 + r * Math.sin(th)]); }
      var d = "M" + p[0][0].toFixed(2) + " " + p[0][1].toFixed(2);
      for (i = 0; i < N; i++) {
        var p0 = p[(i + N - 1) % N], p1 = p[i], p2 = p[(i + 1) % N], p3 = p[(i + 2) % N];
        d += "C" + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(2) + " " + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(2) + " " + (p2[0] - (p3[0] - p1[0]) / 6).toFixed(2) + " " + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(2) + " " + p2[0].toFixed(2) + " " + p2[1].toFixed(2);
      }
      return d + "Z";
    }
    function suma(arr, k, fase) { var a = 0; for (var z = 0; z < 4; z++) a += Math.sin(st.nt * k * arr[z][0] + arr[z][1] + (fase || 0)); return a; }
    var o = { nodo: host, est: "reposo", mini: mini, ultT: 0, g: 0, na: 0, viv: 0 };
    function mezcla(c, p, c2) { return "color-mix(in oklab, " + c + " " + p + "%, " + c2 + ")"; }
    function pintaSlot(s) {   // tiñe el degradado de la bolita y su resplandor con el color actual
      var c = s.cur || "currentColor";
      s.stp[0].style.stopColor = mezcla(c, 62, "white"); s.stp[1].style.stopColor = c; s.stp[2].style.stopColor = mezcla(c, 55, "black");
      s.stp[3].style.stopColor = c; s.stp[4].style.stopColor = c;
    }
    function pasoSlot(s, dt) {
      var k1 = 1 - Math.exp(-dt * 2.2), k3 = 1 - Math.exp(-dt * 3);
      s.pres += ((o.na > 0 && !s.on ? 0 : 1) - s.pres) * k1;
      if (!s.on && o.na > 0) { if (s.pres < .03) s.tint = 0; } else s.tint += ((s.on ? 1 : 0) - s.tint) * k3;
      s.es += ((s.on && s.espera ? 1 : 0) - s.es) * k3 * .7;
      s.bump *= Math.exp(-dt * 2.5);
      if (s.k < 1) { s.k = Math.min(1, s.k + dt / .5); s.cur = s.k >= 1 ? s.to : mezcla(s.from, Math.round((1 - s.k) * 100), s.to); pintaSlot(s); }
    }
    o.paso = function (t, dt) {
      var P1 = P[o.est], k = 1 - Math.exp(-dt * 3.2), habla = o.est === "habla", i;
      st.vel += (P1.vel - st.vel) * k; st.giro += (P1.giro - st.giro) * k; st.nube += (P1.nube - st.nube) * k; st.w += (P1.w - st.w) * k;
      for (i = 0; i < 3; i++) st.a[i] += (P1.a[i] - st.a[i]) * k;
      st.ph += dt * st.vel; st.rot += dt * st.giro; st.nt += dt * (.6 + st.vel * .6);
      st.env += (((habla || o.est === "escucha") ? nivelVoz : 0) - st.env) * (1 - Math.exp(-dt * 14));
      for (i = 0; i < 4; i++) { var hh = dt / 4; st.v += (-150 * (st.x - st.env) - 10 * st.v) * hh; st.x += st.v * hh; }
      var lv = Math.max(-.15, Math.min(1.2, st.x)), ph = st.ph, lv0 = Math.max(0, lv);
      R0 = 35 * (1 + .06 * lv0);
      pcEl.setAttribute("d", trazo([st.a[0] + lv * .02, st.a[1] + lv * .01, st.a[2] + lv * .004], ph, st.rot));
      raiz.setAttribute("transform", "translate(50 50) scale(" + (1 + .05 * lv0).toFixed(4) + ") translate(-50 -50)");
      var q = st.nube + lv0 * 5, p = ph;
      nb[0].setAttribute("cx", (42 + Math.sin(p * .9) * q).toFixed(1)); nb[0].setAttribute("cy", (38 + Math.cos(p * 1.1) * q).toFixed(1));
      nb[1].setAttribute("cx", (66 + Math.cos(p * .7 + 2) * q).toFixed(1)); nb[1].setAttribute("cy", (64 + Math.sin(p * 1.3 + 1) * q).toFixed(1));
      nb[2].setAttribute("cx", (36 + Math.sin(p * 1.1 + 4) * q).toFixed(1)); nb[2].setAttribute("cy", (70 + Math.cos(p * .8 + 3) * q).toFixed(1));
      sh.setAttribute("cx", (38 + Math.sin(p * .5) * 5).toFixed(1)); sh.setAttribute("cy", (34 + Math.cos(p * .6) * 4).toFixed(1));
      if (mini) return;
      gb.setAttribute("transform", "rotate(" + (ang0 + Math.sin(st.rot * 1.3) * 10).toFixed(1) + " 50 50)");
      var j, T, Y;
      o.g += ((o.destEl ? 1 : 0) - o.g) * (1 - Math.exp(-dt * 4));
      if (o.destEl && t - (o.destT || 0) > .12) {   // dónde está el destino respecto del centro del orbe (en unidades del viewBox)
        o.destT = t; var ro = host.getBoundingClientRect(), rd = o.destEl.getBoundingClientRect();
        if (ro.width && rd.width) { var u1 = 100 / ro.width; o.dest = [50 + (rd.left + rd.width / 2 - ro.left - ro.width / 2) * u1, 50 + (rd.top + rd.height / 2 - ro.top - ro.height / 2) * u1]; }
      }
      for (j = 0; j < TO.length; j++) {
        T = TO[j]; T.x += dt * T.sp * (.5 + st.vel * .7); if (T.x > 118) T.x = -18; if (T.x < -18) T.x = 118;
        T.cy = T.y + Math.sin(t * .2 + j) * 3 + T.dy; T.k = Math.sqrt(Math.max(.1, 1 - Math.pow((T.x - 50) / 38, 2)));
      }
      for (j = 0; j < RY.length; j++) {
        Y = RY[j];
        if (t >= Y.prox) { Y.ini = t; Y.T = TO[Math.floor(Math.random() * TO.length)]; Y.prox = t + (o.est === "piensa" || habla ? rnd(.6, 2.2) : rnd(2, 6)); }
        var ed = t - Y.ini, fl = ed < .5 ? .6 * (Math.exp(-ed * 14) + (ed > .09 ? .8 * Math.exp(-(ed - .09) * 14) : 0)) * Y.T.k : 0;
        Y.el.setAttribute("cx", Y.T.x.toFixed(1)); Y.el.setAttribute("cy", Y.T.cy.toFixed(1)); Y.el.setAttribute("opacity", fl.toFixed(2));
      }
      st.hist.push([t, lv]); while (st.hist.length > 2 && st.hist[0][0] < t - .4) st.hist.shift();
      var lag = function (d) { var tt = t - d; for (var w = st.hist.length - 1; w >= 0; w--) if (st.hist[w][0] <= tt) return st.hist[w][1]; return st.hist[0][1]; };
      halo.setAttribute("r", (R0 * 1.65).toFixed(1)); halo.style.opacity = (1 + (habla ? lv * .5 : 0)).toFixed(2);
      o.viv += ((o.na > 0 ? .2 + .04 * o.na : 0) - o.viv) * (1 - Math.exp(-dt * 1.5));
      var DEL = [.06, .09, .12, .15, .18];
      // cada una a su ritmo (la velocidad sube y baja sola, a veces se da vuelta) y sin amontonarse
      for (j = 0; j < NB; j++) {
        var mv = Math.max(.4, .75 + suma(st.nz[j][0], 1.6, 9) / 1.8 * .5);   // siempre avanzan: nunca se frenan ni se dan vuelta
        st.orb[j] += dt * st.w * .75 * st.base[j] * mv * (1 + o.viv);
        st.tl[j] += dt * .05 + dt * .25 * suma(st.nz[j][2], 1) / 1.8 * (.6 + st.vel * .4);
      }
      var a1, b1;
      for (a1 = 0; a1 < NB; a1++) for (b1 = a1 + 1; b1 < NB; b1++) {
        var dd2 = ((st.orb[b1] - st.orb[a1] + 3 * Math.PI) % TAU + TAU) % TAU - Math.PI, ad = Math.abs(dd2);
        if (ad < .8) { var sf = (.8 - ad) * .5 * Math.min(1, dt * 4) * (dd2 < 0 ? -1 : 1); st.orb[b1] += sf; st.orb[a1] -= sf; }
      }
      for (j = 0; j < NB; j++) {
        var S1 = SL[j]; pasoSlot(S1, dt);
        var push = habla ? Math.max(0, lag(DEL[j])) * .2 : 0, n1 = suma(st.nz[j][1], 1) / 2.2;
        var rb = R0 * (pl[j] + n1 * .03 + push), th = st.orb[j], TL = st.tl[j];
        var cx = Math.cos(th) * rb, cy = Math.sin(th) * rb * (.45 + .2 * n1 / 1.8);
        var tx = cx * Math.cos(TL) - cy * Math.sin(TL), ty = cx * Math.sin(TL) + cy * Math.cos(TL);
        var z = Math.sin(th), fz = Math.max(0, Math.min(1, (z + .4) / .8)); fz = fz * fz * (3 - 2 * fz);
        var d0 = Math.sqrt(tx * tx + ty * ty) || .01, need = R0 * 1.16;   // la de atrás se asoma por el borde del cuerpo
        if (d0 < need) { var dn = d0 + (need - d0) * (1 - fz); tx *= dn / d0; ty *= dn / d0; }
        for (var j2 = 0; j2 < NB; j2++) {   // se esquivan en pantalla
          if (j2 === j || SL[j2].pres < .5) continue;
          var qx = 50 + tx - st.pos[j2][0], qy = 50 + ty - st.pos[j2][1], qd = Math.sqrt(qx * qx + qy * qy) || .01;
          if (qd < 20) { var pu = (20 - qd) / qd * .9; tx += qx * pu; ty += qy * pu; }
        }
        var pa = S1.pres; if (pa < 1) { var fq = .35 + .65 * pa; tx *= fq; ty *= fq; }
        for (var u = 0; u < 2; u++) {
          var h2 = dt / 2;
          st.pv[j][0] += (-40 * (st.pos[j][0] - (50 + tx)) - 8 * st.pv[j][0]) * h2; st.pv[j][1] += (-40 * (st.pos[j][1] - (50 + ty)) - 8 * st.pv[j][1]) * h2;
          st.pos[j][0] += st.pv[j][0] * h2; st.pos[j][1] += st.pv[j][1] * h2;
        }
        var br = .5 + .5 * Math.sin(t * TAU / 3.4 + j * 1.7), rn = 4.5 * (1 + .2 * z) * (.3 + .7 * pa) * (1 + .2 * S1.es * br) * (1 + .45 * S1.bump);
        var rr = rn.toFixed(2), cxs = st.pos[j][0].toFixed(2), cys = st.pos[j][1].toFixed(2);
        DL[j].setAttribute("cx", cxs); DL[j].setAttribute("cy", cys); DL[j].setAttribute("r", rr);
        DN[j].setAttribute("cx", cxs); DN[j].setAttribute("cy", cys); DN[j].setAttribute("r", rr); DN[j].style.opacity = fz.toFixed(3);
        var par = z < 0 ? trasG : frenteG, fx = cxs, fy = cys, fr = rr, dno = fz;
        if (o.dest && o.g > .01 && j < 3) {   // viaje al destino: la misma bolita sale de su órbita, cruza, se achica al llegar y vuelve a salir (o.g: entra y sale suave)
          var f = ((t * .55 + j / 3) % 1), e = (f * f * (3 - 2 * f)) * o.g, g = o.g;
          var ex = st.pos[j][0] + (o.dest[0] - st.pos[j][0]) * e, ey = st.pos[j][1] + (o.dest[1] - st.pos[j][1]) * e - Math.sin(f * Math.PI) * 4 * g;
          var rv = (4.5 * (1 + .2 * z) * (1 - .6 * e)).toFixed(2);
          fx = ex.toFixed(2); fy = ey.toFixed(2); fr = rv; dno = fz + (1 - fz) * g;
          DL[j].setAttribute("cx", ex.toFixed(2)); DL[j].setAttribute("cy", ey.toFixed(2)); DL[j].setAttribute("r", rv);
          DN[j].setAttribute("cx", ex.toFixed(2)); DN[j].setAttribute("cy", ey.toFixed(2)); DN[j].setAttribute("r", rv); DN[j].style.opacity = (fz + (1 - fz) * g).toFixed(3);
          D[j].style.opacity = (1 - g * (f > .8 ? 1 - (1 - f) / .2 : 0)).toFixed(2); par = frenteG;
        } else if (D[j].style.opacity) D[j].style.opacity = "";
        DL[j].style.opacity = pa < 1 ? pa.toFixed(3) : ""; DN[j].style.opacity = (dno * pa).toFixed(3);
        TN[j].setAttribute("cx", fx); TN[j].setAttribute("cy", fy); TN[j].setAttribute("r", fr); TN[j].setAttribute("opacity", (S1.tint * pa * (.6 + .4 * fz)).toFixed(3));
        GL[j].setAttribute("cx", fx); GL[j].setAttribute("cy", fy); GL[j].setAttribute("r", (rn * 2.6).toFixed(2)); GL[j].setAttribute("opacity", (S1.es * (.2 + .6 * br) * pa).toFixed(3));
        if (pa < .5) par = trasG;   // la que se absorbe pasa por detrás del cuerpo
        if (D[j].parentNode !== par) par.appendChild(D[j]);
      }
    };
    o.pulso = function (f) { st.v += 9 * Math.max(-1, Math.min(1, f)); };   // un latido puntual del cuerpo (suma al resorte; no toca nivel())
    o.agentes = function (lista) {   // lista: [{ color, espera }] (0..5). Asigna cada agente a una bolita estable (mismo color = misma bolita)
      if (mini) return;
      var L = (Array.isArray(lista) ? lista : []).slice(0, NB).filter(function (a) { return a && typeof a.color === "string" && a.color; }), j, i, nuevo = false, tom = [];
      for (j = 0; j < NB; j++) tom.push(false);
      var pend = [];
      L.forEach(function (a) {
        for (j = 0; j < NB; j++) if (SL[j].on && !tom[j] && SL[j].color === a.color) { tom[j] = true; SL[j].espera = !!a.espera; return; }
        pend.push(a);
      });
      for (j = 0; j < NB; j++) if (!tom[j]) SL[j].on = false;
      pend.forEach(function (a) {
        var m = -1;
        for (j = 0; j < NB; j++) if (!tom[j] && (m < 0 || SL[j].pres < SL[m].pres - .001)) m = j;
        var s = SL[m]; tom[m] = true; s.on = true; s.espera = !!a.espera; s.color = a.color; s.bump = 1; nuevo = true;
        if (s.tint > .05 && s.cur) { s.from = s.cur; s.to = a.color; s.k = 0; } else { s.cur = s.to = a.color; s.k = 1; pintaSlot(s); }
      });
      o.na = L.length;
      if (nuevo && !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) o.pulso(.6);
      else if (nuevo) for (i = 0; i < NB; i++) SL[i].bump = 0;
    };
    host._jvo = o;
    o.paso(performance.now() / 1000, .016);   // un cuadro ya, para que no aparezca vacío
    return o;
  }

  /* ---------- un solo reloj para todos ---------- */
  function cuadro(ms) {
    raf = 0;
    if (document.hidden) return;
    var t = ms / 1000, dt = Math.min(.05, Math.max(.001, t - ultT));
    ultT = t;
    vivos = vivos.filter(function (o) { return o.nodo.isConnected; });
    if (apagado) return;   // sin conexión: cuadro quieto (el CSS los pone grises y deja caer las bolitas); apagar(false) lo reanuda
    vivos.forEach(function (o) {
      if (!o.nodo.getClientRects().length) return;   // oculto (hidden, display:none): no se pinta
      var d = t - (o.ultT || 0);
      if (o.tenue === undefined) o.tenue = !!(o.nodo.closest && o.nodo.closest("#orbe-fondo"));
      if ((o.mini && d < .05) || (o.tenue && d < .031)) return;   // los chicos, a 20 cuadros; el orbe de fondo (tenue, detrás de la charla), a 30
      o.ultT = t; o.paso(t, Math.min(.1, d));
    });
    if (vivos.length) raf = requestAnimationFrame(cuadro);
  }
  function arrancar() { if (!raf && !document.hidden && vivos.length) { ultT = performance.now() / 1000; raf = requestAnimationFrame(cuadro); } }
  function registrar(o) { if (vivos.indexOf(o) < 0) vivos.push(o); arrancar(); }
  document.addEventListener("visibilitychange", arrancar);

  window.JVOrbe = {
    crear: function (op) {
      op = op || {};
      var o = armar(op.tam, !!op.mini);
      o.est = P[op.estado] ? op.estado : "reposo";
      registrar(o);
      return o.nodo;
    },
    estado: function (nodo, e) {
      var o = nodo && nodo._jvo; if (!o) return;
      o.est = P[e] ? e : "reposo";
      registrar(o);   // code.js saca y vuelve a poner el nodo: acá se vuelve a anotar
    },
    destino: function (nodo, elemento) {   // sus bolitas viajan hacia ese elemento (null: se quedan en órbita)
      var o = nodo && nodo._jvo; if (!o) return;
      o.destEl = elemento || null; o.destT = 0;
    },
    pulso: function (nodo, f) { var o = nodo && nodo._jvo; if (o && o.pulso) o.pulso(f == null ? 1 : f); },   // latido: JVOrbe.pulso(nodo, 0..1)
    apagar: function (si) { apagado = !!si; if (!apagado) arrancar(); },   // sin conexión: JVOrbe.apagar(true) congela todos los orbes; false los enciende
    agentes: function (nodo, lista) { var o = nodo && nodo._jvo; if (o && o.agentes) o.agentes(lista); },   // bolitas = agentes corriendo (ver cabecera)
    nivel: function (n) { nivelVoz = Math.max(0, Math.min(1, +n || 0)); }
  };
})();
