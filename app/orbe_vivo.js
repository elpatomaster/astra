/* El orbe vivo: tres señales que dicen algo útil (2026-11-13), todas sobre una capa que no se toca (pointer-events:none).
     A. Encargo ida y vuelta: cuando empieza a correr una sesión de Code, 3 bolitas salen del orbe (o del chat) hacia donde vive el
        trabajo (la fila Pizarrón en PC; el ☰ en el celu) y quedan orbitándolo mientras haya algo corriendo; al terminar vuelven
        al orbe con un destello (verde: bien, rojo: falló).
     B. Te necesita: una sesión espera permiso o respuesta -> anillo que late lento sobre la fila Code (o el ☰) y un rayito fino
        del orbe hacia ahí cada 7 s; se apaga solo al contestar.
     C. Sin conexión: los orbes se apagan a gris, la tormenta se detiene y las bolitas caen quietas; al volver la red se encienden.
     D. Programadas: por cada tarea que corre en menos de una hora, una bolita lejana con un anillo tipo reloj que se cierra; al dispararse
        cae al orbe (dato: /api/programadas cada 60 s, solo con la pestaña a la vista; máx. 4).
     E. Mensaje entre agentes: cuando llega uno nuevo (evento jv-msg de code.js), una chispa entra al orbe por el borde.
     F. Arranque: al abrir la app 5 bolitas convergen y forman el orbe; dura lo que tarde en cargar (mín. 250 ms, tope 600): es una capa,
        no suma espera.
   Los datos son los que ya baja paleta.js (/api/code/sesiones) y la red del navegador: sin pedidos nuevos. Ajustes -> "Animaciones del
   orbe": completas | sobrias (sobrias = como antes, sin nada de esto), por dispositivo. Con prefers-reduced-motion el estado se ve igual,
   quieto (anillo fijo, bolitas fijas, gris). Solo WAAPI y CSS: ningún requestAnimationFrame propio; con la pestaña oculta no se lanza nada. */
(function () {
  "use strict";
  var KEY = "jv-orbe-anim", NS = "http://www.w3.org/2000/svg";
  var capa = null, orbita = null, anillo = null, rayoT = 0, prev = null, caida = false, fallosRed = 0, ultimo = { ocupadas: 0, necesitan: 0, fallaron: 0 };
  function modo() { try { return localStorage.getItem(KEY) === "sobrias" ? "sobrias" : "completas"; } catch (e) { return "completas"; } }
  function poner(m) { try { localStorage.setItem(KEY, m === "sobrias" ? "sobrias" : "completas"); } catch (e) { /* sin almacenamiento: vale esta sesión */ } aplicar(); }
  function quieto() { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }
  function el(tag, cls) { var e = document.createElement(tag); e.className = cls; return e; }
  function laCapa() {
    if (!capa) { capa = el("div", "ov-capa"); capa.setAttribute("aria-hidden", "true"); document.body.append(capa); }
    return capa;
  }
  function visible(e) { if (!e || !e.getClientRects().length) return null; var r = e.getBoundingClientRect(); return r.width && r.bottom > 0 && r.right > 0 && r.left < innerWidth && r.top < innerHeight ? r : null; }
  function centro(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function origen() {   // el orbe que se ve; si no hay, de abajo al medio (donde se escribe)
    var r = visible(document.querySelector("#orbe-bar:not([hidden])")) || visible(document.getElementById("marca-orbe")) || visible(document.querySelector(".inicio-orbe .jv-orbe"));
    if (r) { var c = centro(r); c.real = true; return c; }
    return { x: innerWidth / 2, y: innerHeight - 96, real: false };
  }
  function libre(e) {   // la caja de e si se ve y nada la tapa (la hoja del celu tapa la barra de abajo)
    var r = visible(e), t = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return t && (t === e || e.contains(t) || t.contains(e)) ? r : null;
  }
  function menu() {   // celu con la hoja "Más" abierta: la barra queda tapada y la X no es un destino: las señales no se muestran (nada flota sobre la hoja)
    return null;
  }
  function destino(go) {   // PC: el ícono de la fila del riel; celu: el ícono del modo en la barra de abajo (con la hoja abierta, la X de la hoja)
    var r = visible(document.querySelector('#nav button[data-go="' + go + '"] .ico')) || libre(document.querySelector('#modo button[data-modo="' + go + '"] .i')) || menu();
    return r ? centro(r) : null;
  }
  function destinoFila(go) {   // el punto chico a la DERECHA de la fila (no sobre el ícono ni el texto); en el celu, el ☰
    var f = visible(document.querySelector('#nav button[data-go="' + go + '"]'));
    return f ? { x: f.right - 18, y: f.top + f.height / 2 } : destino(go);
  }
  function bolita(x, y) { var b = el("span", "ov-b"); b.style.left = x + "px"; b.style.top = y + "px"; laCapa().append(b); return b; }
  function activo() { return modo() === "completas"; }

  /* ---- A: ida, órbita y vuelta ---- */
  function ida() {
    var o = origen(), d = destinoFila("mapa");
    if (!d || document.hidden || quieto()) return;
    for (var i = 0; i < 3; i++) (function (i) {
      var b = bolita(o.x, o.y), dx = d.x - o.x, dy = d.y - o.y, arco = (i - 1) * 26;
      var an = b.animate([{ transform: "translate(-50%,-50%) scale(1)", opacity: 0 }, { transform: "translate(calc(-50% + " + dx * .5 + "px), calc(-50% + " + (dy * .5 + arco) + "px)) scale(1)", opacity: 1, offset: .5 },
        { transform: "translate(calc(-50% + " + dx + "px), calc(-50% + " + dy + "px)) scale(.6)", opacity: 1 }], { duration: 720, delay: i * 130, easing: "cubic-bezier(.3,.1,.2,1)", fill: "both" });
      an.onfinish = function () { b.remove(); };
    })(i);
  }
  // n = encargos corriendo de verdad (no los que esperan una respuesta). Completas: 3 bolitas chicas giran a la derecha de la fila Pizarrón;
  // Sobrias o movimiento reducido: un punto quieto con el número.
  function orbitar(n) {
    var fijo = quieto() || !activo(), d = n > 0 ? destinoFila("mapa") : null;
    if (!d || (orbita && orbita.fijo !== fijo)) { if (orbita) { var q = orbita; orbita = null; q.classList.add("sale"); setTimeout(function () { q.remove(); }, 260); } if (!d) return; }
    if (!orbita) {
      orbita = el("span", fijo ? "ov-cuenta" : "ov-orbita"); orbita.fijo = fijo;
      if (!fijo) for (var i = 0; i < 3; i++) orbita.append(el("i", ""));
      laCapa().append(orbita);
    }
    if (fijo) orbita.textContent = String(n);
    orbita.style.left = d.x + "px"; orbita.style.top = d.y + "px";
  }
  function vuelta(bien) {
    var o = origen(), d = destinoFila("mapa");
    if (d && !document.hidden && !quieto()) for (var i = 0; i < 3; i++) (function (i) {
      var b = bolita(d.x, d.y), dx = o.x - d.x, dy = o.y - d.y;
      var an = b.animate([{ transform: "translate(-50%,-50%) scale(.6)", opacity: 1 }, { transform: "translate(calc(-50% + " + dx + "px), calc(-50% + " + dy + "px)) scale(1)", opacity: 1 }],
        { duration: 620, delay: i * 90, easing: "cubic-bezier(.4,0,.2,1)", fill: "both" });
      an.onfinish = function () { b.remove(); if (i === 2) destello(o, bien); };
    })(i); else destello(o, bien);
  }
  function destello(o, bien) {   // un anillo que se abre y se apaga: verde bien, rojo falló
    var a = el("span", "ov-dest " + (bien ? "bien" : "mal")); a.style.left = o.x + "px"; a.style.top = o.y + "px"; laCapa().append(a);
    if (quieto() || !a.animate) { setTimeout(function () { a.remove(); }, 900); return; }
    a.animate([{ transform: "translate(-50%,-50%) scale(.4)", opacity: .9 }, { transform: "translate(-50%,-50%) scale(2.2)", opacity: 0 }], { duration: 650, easing: "ease-out" }).onfinish = function () { a.remove(); };
  }

  /* ---- B: te necesita ---- */
  function necesita(n) {
    if (!n) { clearInterval(rayoT); rayoT = 0; if (anillo) { var q = anillo; anillo = null; q.classList.add("sale"); setTimeout(function () { q.remove(); }, 260); } return; }
    var d = destino("code");
    if (!d) { if (anillo) { anillo.remove(); anillo = null; } return; }
    if (!anillo) { anillo = el("span", "ov-anillo" + (quieto() ? " fijo" : "")); laCapa().append(anillo); }
    anillo.style.left = d.x + "px"; anillo.style.top = d.y + "px";
    if (!rayoT && !quieto()) { rayoT = setInterval(rayito, 7000); setTimeout(rayito, 600); }
  }
  function rayito() {
    var d = destino("code"), o = origen();
    if (!d || !o.real || document.hidden || !anillo) return;   // sin orbe a la vista el rayo nacería de un punto vacío sobre el compositor: no se dibuja
    var svg = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
    svg.setAttribute("class", "ov-rayo"); svg.setAttribute("width", innerWidth); svg.setAttribute("height", innerHeight);
    p.setAttribute("d", caminoRayo(o, d));
    p.setAttribute("fill", "none"); p.setAttribute("stroke", "var(--warn)"); p.setAttribute("stroke-width", "1.2"); p.setAttribute("stroke-linecap", "round");
    svg.append(p); laCapa().append(svg);
    var L = p.getTotalLength ? p.getTotalLength() : 200; p.setAttribute("stroke-dasharray", L + " " + L);
    p.animate([{ strokeDashoffset: L, opacity: 1 }, { strokeDashoffset: 0, opacity: 1, offset: .55 }, { strokeDashoffset: 0, opacity: 0 }], { duration: 1100, easing: "ease-out" }).onfinish = function () { svg.remove(); };
  }
  // El orbe de abajo y la fila Code (o el ☰) quedan en esquinas opuestas del chat: el rayito lo rodea por el borde de la pantalla
  // (abajo y luego por el costado) en vez de cruzarlo en diagonal. Con el orbe arriba o muy cerca cae a la curva corta de siempre.
  function caminoRayo(o, d) {
    var r = 12, by = innerHeight - 8, lx = Math.max(6, Math.min(d.x, o.x) - 20);
    if (o.y > innerHeight * .6 && d.y < by - 2 * r - 10 && o.x - lx > 2 * r + 4) {
      return "M" + o.x + "," + o.y + " V" + (by - r) + " Q" + o.x + "," + by + " " + (o.x - r) + "," + by + " H" + (lx + r) + " Q" + lx + "," + by + " " + lx + "," + (by - r) +
        " V" + (d.y + r) + " Q" + lx + "," + d.y + " " + (lx + r) + "," + d.y + " H" + d.x;
    }
    var mid = (o.y + d.y) / 2 + (d.x < o.x ? 30 : -30);
    return "M" + o.x + "," + o.y + " Q" + (o.x + (d.x - o.x) * .5 + 24) + "," + mid + " " + d.x + "," + d.y;
  }

  /* ---- C: sin conexión ---- */
  function red() {
    var cae = activo() && (fallosRed >= 2 || navigator.onLine === false);
    if (cae === caida) return;
    caida = cae;
    document.documentElement.classList.toggle("orbe-off", cae);
    if (window.JVOrbe && window.JVOrbe.apagar) window.JVOrbe.apagar(cae);
  }

  /* ---- D: programadas que corren en menos de una hora ---- */
  var prog = {}, progT = 0, HORA = 3600e3;
  function posLejana(i, n) {   // bolitas lejanas: un arco sobre el orbe, lejos de lo que se toca
    var o = origen(), a = -Math.PI / 2 + (i - (n - 1) / 2) * .55, R = Math.min(120, Math.max(70, o.y - 40));
    return { x: Math.max(20, Math.min(innerWidth - 20, o.x + Math.cos(a) * R)), y: Math.max(20, o.y + Math.sin(a) * R) };
  }
  function lejana(id, resta) {
    var w = el("span", "ov-lej"), s = document.createElementNS(NS, "svg"), c0 = document.createElementNS(NS, "circle"), c1 = document.createElementNS(NS, "circle"), k = 1 - resta / HORA;
    s.setAttribute("viewBox", "0 0 30 30"); [c0, c1].forEach(function (c) { c.setAttribute("cx", 15); c.setAttribute("cy", 15); c.setAttribute("r", 12); s.append(c); });
    c1.setAttribute("class", "v"); c1.setAttribute("stroke-dasharray", "75.4"); c1.setAttribute("stroke-dashoffset", String(75.4 * (1 - k)));
    w.append(s, el("i", "")); laCapa().append(w);
    var an = null;
    if (!quieto() && c1.animate) an = c1.animate([{ strokeDashoffset: 75.4 * (1 - k) }, { strokeDashoffset: 0 }], { duration: Math.max(1, resta), easing: "linear", fill: "forwards" });
    return { w: w, c1: c1, an: an, t: setTimeout(function () { caer(id); }, resta) };
  }
  function caer(id) {
    var q = prog[id]; if (!q) return; delete prog[id];
    var o = origen(), w = q.w, x = parseFloat(w.style.left), y = parseFloat(w.style.top);
    if (document.hidden || quieto() || !w.animate || !activo()) { w.remove(); return; }
    var an = w.animate([{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 }, { transform: "translate(calc(-50% + " + (o.x - x) + "px), calc(-50% + " + (o.y - y) + "px)) scale(.4)", opacity: .9 }],
      { duration: 700, easing: "cubic-bezier(.5,0,.8,.4)", fill: "forwards" });
    an.onfinish = function () { w.remove(); destello(o, true); pulsar(); };
  }
  function pulsar() { var n = document.querySelector("#orbe-bar:not([hidden]) .jv-orbe") || document.querySelector("#marca-orbe .jv-orbe") || document.querySelector(".inicio-orbe .jv-orbe"); if (n && window.JVOrbe) window.JVOrbe.pulso(n, .8); }
  function programadas(lista) {   // lista: [{id, resta}] en ms, solo las que corren en menos de una hora; reconcilia lo que se ve
    var vivos = {};
    lista.filter(function (p) { return p.resta > 0 && p.resta <= HORA; }).sort(function (a, b) { return a.resta - b.resta; }).slice(0, 4).forEach(function (p) { vivos[p.id] = p; });
    Object.keys(prog).forEach(function (id) { if (!vivos[id] || !activo()) { clearTimeout(prog[id].t); if (prog[id].an) prog[id].an.cancel(); prog[id].w.remove(); delete prog[id]; } });
    if (!activo()) return;
    var ids = Object.keys(vivos);
    ids.forEach(function (id) { if (!prog[id]) prog[id] = lejana(id, vivos[id].resta); });
    ids.forEach(function (id, i) { var q = posLejana(i, ids.length); prog[id].w.style.left = q.x + "px"; prog[id].w.style.top = q.y + "px"; });
  }
  function sondeoProg() {
    clearTimeout(progT); progT = setTimeout(sondeoProg, 60000);
    if (!activo() || document.hidden || !window.JV || !window.JV.api) return;
    window.JV.api("/api/programadas").then(function (d) {
      var ahora = Date.parse(d.ahora);
      programadas((d.programadas || []).filter(function (p) { return p.activa && p.proxima; }).map(function (p) { return { id: String(p.id), resta: Date.parse(p.proxima) - ahora }; }).filter(function (p) { return !isNaN(p.resta); }));
    }, function () { /* sin permiso o sin red: no se dibuja nada */ });
  }

  /* ---- E: llega un mensaje de otro agente ---- */
  var chispaT = 0;
  function chispa() {
    var o = origen(), t0 = Date.now();
    if (!activo() || document.hidden || quieto() || t0 - chispaT < 1500) return;
    chispaT = t0;
    var c = el("span", "ov-ch"), x0 = innerWidth + 6, y0 = Math.max(24, o.y - 140);
    c.style.left = x0 + "px"; c.style.top = y0 + "px"; laCapa().append(c);
    c.animate([{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 }, { transform: "translate(calc(-50% + " + ((o.x - x0) * .55) + "px), calc(-50% + " + ((o.y - y0) * .2) + "px)) scale(1.2)", opacity: 1, offset: .55 },
      { transform: "translate(calc(-50% + " + (o.x - x0) + "px), calc(-50% + " + (o.y - y0) + "px)) scale(.5)", opacity: 0 }], { duration: 700, easing: "cubic-bezier(.2,.6,.3,1)", fill: "forwards" })
      .onfinish = function () { c.remove(); pulsar(); };
  }
  document.addEventListener("jv-msg", chispa);

  /* ---- F: arranque ---- */
  var arranque = false;
  function converger(forzar) {
    if (arranque && !forzar) return; arranque = true;
    if (!activo() || quieto() || document.hidden || !el("i", "").animate) return;
    var o = origen(), hechas = [], t0 = Date.now(), fin = false;
    for (var i = 0; i < 5; i++) (function (i) {
      var a = i / 5 * 6.283 + 1, b = bolita(o.x + Math.cos(a) * 110, o.y + Math.sin(a) * 90);
      b.classList.add("ov-conv");
      var an = b.animate([{ transform: "translate(-50%,-50%) scale(1)", opacity: .9 }, { transform: "translate(calc(-50% + " + (-Math.cos(a) * 110) + "px), calc(-50% + " + (-Math.sin(a) * 90) + "px)) scale(.5)", opacity: 0 }],
        { duration: 600, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" });
      an.onfinish = function () { b.remove(); if (i === 4 && !fin) { fin = true; pulsar(); } };
      hechas.push(an);
    })(i);
    function cerrar() { hechas.forEach(function (an) { if (an.playState === "running") an.playbackRate = 4; }); }   // ya cargó: termina rápido
    if (forzar || document.readyState === "complete") setTimeout(cerrar, forzar ? 600 : 250);
    else window.addEventListener("load", function () { setTimeout(cerrar, Math.max(0, 250 - (Date.now() - t0))); }, { once: true });
  }

  /* ---- el hilo común ---- */
  function aplicar() {
    if (!activo()) { necesita(0); orbitar(ultimo.ocupadas); programadas([]); if (caida) { caida = false; document.documentElement.classList.remove("orbe-off"); if (window.JVOrbe && window.JVOrbe.apagar) window.JVOrbe.apagar(false); } return; }
    red(); orbitar(ultimo.ocupadas); necesita(ultimo.necesitan);
  }
  document.addEventListener("jv-code", function (e) {
    var d = e.detail || {}; ultimo = { ocupadas: d.ocupadas | 0, necesitan: d.necesitan | 0, fallaron: d.fallaron | 0 };
    if (!activo()) { prev = ultimo.ocupadas; orbitar(ultimo.ocupadas); return; }
    if (prev != null) {
      if (ultimo.ocupadas > prev) ida();
      else if (prev > 0 && ultimo.ocupadas === 0) vuelta(!ultimo.fallaron);
    }
    prev = ultimo.ocupadas;
    orbitar(ultimo.ocupadas); necesita(ultimo.necesitan);
  });
  document.addEventListener("jv-red", function (e) { fallosRed = e.detail && e.detail.ok ? 0 : fallosRed + 1; red(); });
  window.addEventListener("offline", red); window.addEventListener("online", function () { fallosRed = 0; red(); });
  function reubicar() { orbitar(ultimo.ocupadas); if (activo()) necesita(ultimo.necesitan); }
  window.addEventListener("resize", reubicar);
  // la barra se abre, se cierra o se retrae (clases de #app): las anclas se mueven con ella; se reubica al cambiar y al terminar la transición
  var appEl = document.getElementById("app");
  if (appEl && window.MutationObserver) new MutationObserver(function () { reubicar(); setTimeout(reubicar, 360); }).observe(appEl, { attributes: true, attributeFilter: ["class"] });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) aplicar(); });
  window.JVOrbeVivo = { modo: function (m) { if (m) poner(m); return modo(); }, programadas: programadas, arranque: function () { converger(true); } };   // los dos últimos: para el check
  red();
  converger(false);
  setTimeout(sondeoProg, 4000);
})();
