/* Indicador vivo del chat de Astra: el orbe piensa y, según el evento `escribiendo` (fase, detalle), sus bolitas viajan a un ícono
   (carpeta, globo, terminal...) con el texto de lo que hace. Sin innerHTML; textContent; solo CSS para moverse. Depende de JVOrbe.
     var nodo = JVEscena.crear();                 // <div class="vivo">; ponelo adentro de la burbuja
     JVEscena.poner(nodo, "archivos", "app");     // fase: pensando|archivos|web|pc|memoria|delegando; detalle: carpeta o dominio (opcional)
   Cada escena se ve al menos MIN ms (si las fases cambian rápido, se guarda la última y entra cuando toca: no parpadea). */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg", MIN = 700;
  var ICONO = { archivos: 1, web: 1, pc: 1, memoria: 1, delegando: 1 };   // "pensando" no lleva ícono: el orbe solo
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function nodo(tag, at, hijos) {
    var e = document.createElementNS(NS, tag); for (var k in at) e.setAttribute(k, at[k]);
    (hijos || []).forEach(function (c) { e.append(c); }); return e;
  }
  function circ(cls, cx, cy, r) { return nodo("circle", { class: cls, cx: cx, cy: cy, r: r }); }
  function trazo(cls, d) { return nodo("path", { class: cls, d: d }); }
  /* Degradés compartidos (una sola vez en el body; con display:none no se pintarían). Los colores salen de las variables del orbe, por clases. */
  function defs() {
    if (document.getElementById("jv-esc-defs")) return;
    var s = nodo("svg", { id: "jv-esc-defs", width: "0", height: "0", "aria-hidden": "true" }, [
      nodo("defs", {}, [
        nodo("radialGradient", { id: "jvG", cx: ".35", cy: ".3", r: ".75" }, [nodo("stop", { offset: "0", class: "g0" }), nodo("stop", { offset: ".55", class: "g1" }), nodo("stop", { offset: "1", class: "g2" })]),
        nodo("radialGradient", { id: "jvB", cx: ".35", cy: ".3", r: ".8" }, [nodo("stop", { offset: "0", class: "g0" }), nodo("stop", { offset: ".5", class: "g1" }), nodo("stop", { offset: "1", class: "g3" })]),
        nodo("linearGradient", { id: "jvL", x1: "0", y1: "0", x2: "0", y2: "1" }, [nodo("stop", { offset: "0", class: "g0" }), nodo("stop", { offset: "1", class: "g2" })])])]);
    document.body.append(s);
  }
  /* Los símbolos: cuerpo con degradé, un destello claro y bolitas que interactúan con la forma (diseño de Opus, ajustado al renderizar). */
  var SIMBOLO = {
    archivos: function () { return [
      trazo("es-f", "M4 9.5a2 2 0 0 1 2-2h6l2.2 2.5H26a2 2 0 0 1 2 2V24a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"),
      nodo("g", { class: "cae" }, [circ("es-b", 12, 5, 1.4), circ("es-b", 16, 4, 1.6), circ("es-b", 20, 5, 1.4)]),
      trazo("es-l", "M3.5 14a2 2 0 0 1 2-2h21a2 2 0 0 1 2 2l-1.2 10.2a2 2 0 0 1-2 1.8H6.7a2 2 0 0 1-2-1.8z"),
      trazo("es-t", "M7 15.5h9"), circ("es-b brillo", 23, 19.5, 1)]; },
    web: function () { return [
      nodo("ellipse", { class: "es-o", cx: 16, cy: 16, rx: 14, ry: 5, transform: "rotate(-18 16 16)" }),
      circ("es-c", 16, 16, 9),
      nodo("ellipse", { class: "es-t es-tt", cx: 16, cy: 16, rx: 4, ry: 9 }),
      trazo("es-t es-tt", "M7 16h18M8.3 11.5h15.4M8.3 20.5h15.4"), trazo("es-t", "M11 10.5a7 7 0 0 1 4-2"),
      circ("es-b orb", 16, 16, 1.5), circ("es-b orb", 16, 16, 1.5), circ("es-b orb", 16, 16, 1.5)]; },
    pc: function () { return [
      nodo("rect", { class: "es-l", x: 4, y: 6, width: 24, height: 18, rx: 3 }),
      trazo("es-t es-tt", "M4 10.5h24M12 27.5h8"),
      circ("es-b tec", 7.5, 8.3, 1), circ("es-b tec", 10.3, 8.3, 1), circ("es-b tec", 13.1, 8.3, 1),
      trazo("es-t", "M9 14.5l3 2.5-3 2.5"), nodo("rect", { class: "es-b cur", x: 14, y: 19, width: 6, height: 1.6, rx: .8 })]; },
    memoria: function () { return [
      circ("es-c", 16, 16, 10), circ("es-t es-tt", 16, 16, 6.5), circ("es-t es-tt", 16, 16, 3.2),
      trazo("es-t", "M10.5 11a7.5 7.5 0 0 1 4-2.6"),
      nodo("g", { class: "esp" }, [circ("es-b baja", 16, 4, 1.5)])]; },
    delegando: function () { return [
      circ("es-o", 18, 16, 10), circ("es-c hijo", 18, 16, 6), trazo("es-t", "M14.8 12.8a4 4 0 0 1 2.5-1.5"),
      nodo("g", { class: "gh" }, [circ("es-b", 18, 6, 1.5)]), trazo("es-t es-tt", "M2 16h4")]; }
  };
  function svg(fase) {
    return nodo("svg", { class: "esc", viewBox: "0 0 32 32", width: "34", height: "34", "aria-hidden": "true" }, SIMBOLO[fase]());
  }
  function texto(fase, d) {
    if (fase === "archivos") return d ? "Mirando «" + d + "»" : "Revisando archivos";
    if (fase === "web") return d ? "Buscando en " + d : "Buscando en internet";
    if (fase === "pc") return "Usando la PC";
    if (fase === "memoria") return "Revisando la memoria";
    if (fase === "delegando") return "Delegando una tarea";
    return "Pensando…";
  }
  /* El texto de la fase: el viejo sale hacia arriba (una copia que no cuenta como texto de la fila) y el nuevo entra desde abajo desenfocándose.
     Las duraciones salen de los tokens (--d-2/--d-3): con prefers-reduced-motion valen 1 ms y el cambio es directo. */
  function ms(n) { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--d-" + n)) || 0; }
  function cambiarTexto(nodo, tx, t) {
    var primero = !tx.textContent, d = ms(3);
    if (!primero && d > 1 && tx.offsetWidth) {
      var fantasma = tx.cloneNode(true); fantasma.classList.add("vivo-sale"); fantasma.setAttribute("aria-hidden", "true");
      fantasma.style.left = tx.offsetLeft + "px"; nodo.append(fantasma);
      var f = fantasma.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-8px)" }], { duration: ms(2), easing: "ease-in", fill: "forwards" });
      f.onfinish = function () { fantasma.remove(); };
    }
    tx.textContent = t;
    if (d > 1) tx.animate([{ opacity: 0, transform: "translateY(8px)", filter: "blur(5px)" }, { opacity: 1, transform: "none", filter: "blur(0)" }], { duration: d, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
  function pintar(nodo, fase, d) {
    if (!ICONO[fase]) fase = "pensando";
    nodo.dataset.fase = fase;
    var dest = nodo.querySelector(".vivo-dest"), viejo = dest.firstChild, nuevo = ICONO[fase] ? svg(fase) : null, tx = nodo.querySelector(".vivo-txt"), t = texto(fase, d || "");
    if (nodo._fase !== fase) {   // transición: el símbolo viejo se desvanece y el nuevo entra; el texto entra con un fundido
      if (viejo) { viejo.classList.add("sale"); setTimeout(function () { viejo.remove(); }, 380); }
      if (nuevo) { nuevo.classList.add("entra"); dest.append(nuevo); }
    }
    nodo._fase = fase;
    if (tx.textContent !== t) cambiarTexto(nodo, tx, t);
    window.JVOrbe.destino(nodo.firstChild, ICONO[fase] ? dest : null);   // las bolitas del orbe viajan al símbolo
    nodo._t = Date.now();
  }
  function crear() {
    defs();
    var nodo = el("div", "vivo");
    nodo.dataset.fase = "pensando";
    nodo.append(window.JVOrbe.crear({ tam: 28, estado: "piensa" }),
      el("span", "vivo-via"), el("span", "vivo-dest"), el("span", "vivo-txt", "Pensando…"));
    nodo._t = Date.now();
    return nodo;
  }
  function poner(nodo, fase, d) {
    if (!nodo) return;
    clearTimeout(nodo._pend);
    var falta = MIN - (Date.now() - (nodo._t || 0));
    if (falta > 0) nodo._pend = setTimeout(function () { if (nodo.isConnected) pintar(nodo, fase, d); }, falta);
    else pintar(nodo, fase, d);
  }
  window.JVEscena = { crear: crear, poner: poner };
})();
