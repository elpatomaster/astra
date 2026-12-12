/* Tablero del Pizarrón (HTML + SVG, sin canvas): tarjetas del mismo tamaño (contenido primero; el origen es un punto chico),
   conexiones ortogonales de padre (derecha) a hijo (izquierda), anillo ámbar en lo que espera y un pulso que recorre los cables
   cuando llega un mensaje entre agentes. Las columnas se reparten el ancho de la pantalla. Lo pinta mapa.js dentro de #mapa-tablero2.
   Cables y pulso: Element.animate sobre el SVG (nada inline, respeta prefers-reduced-motion). Ya no existe el canvas viejo (?tablero2=0 se ignora). */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  // UNA sola función de color para los lienzos y los estilos que no pueden usar var(): resuelve cualquier color CSS
  // (var(), color-mix, oklch) con el tema vivo y lo devuelve como #rrggbb (o rgba() si es translúcido). La comparte mapa.js.
  var JVColores = window.JVColores = window.JVColores || (function () {
    var cache = {}, cv = null;
    function leer(expr) {
      if (cache[expr]) return cache[expr];
      var e = document.createElement("span"), r = "#000000";
      try {
        e.style.color = expr; e.style.display = "none"; document.body.appendChild(e);
        var css = getComputedStyle(e).color; e.remove();
        cv = cv || document.createElement("canvas"); cv.width = cv.height = 1;
        var g = cv.getContext("2d", { willReadFrequently: true });
        g.clearRect(0, 0, 1, 1); g.fillStyle = "#000"; g.fillStyle = css; g.fillRect(0, 0, 1, 1);
        var p = g.getImageData(0, 0, 1, 1).data;
        r = p[3] < 255 ? "rgba(" + p[0] + "," + p[1] + "," + p[2] + "," + (p[3] / 255).toFixed(3) + ")"
          : "#" + [p[0], p[1], p[2]].map(function (n) { return (n < 16 ? "0" : "") + n.toString(16); }).join("");
      } catch (_) { }
      return (cache[expr] = r);
    }
    function origen(o) { return leer("var(--origen-" + (/^(claude|opencode|equipo|astra|gemini)$/.test(o) ? o : "opencode") + ")"); }
    return { leer: leer, origen: origen, rojo: function () { return leer("var(--mal)"); }, reiniciar: function () { cache = {}; } };
  })();
  var NOMBRE = { claude: "CLAUDE", opencode: "OPENCODE", equipo: "EQUIPO", astra: "ASTRA" };
  var ESTADO_ORBE = { reposo: "reposo", charlando: "habla", pensando: "piensa", esperando: "escucha" };   // estado de Astra -> estado del orbe
  function orbeChico(d) {   // el orbe chico (el mismo de la barra) con el estado de Astra, como ícono del nodo
    if (!window.JVOrbe) return null;
    var c = h("span", { "class": "t2-orbe", "aria-hidden": "true" });
    c.appendChild(window.JVOrbe.crear({ tam: 18, mini: true, estado: ESTADO_ORBE[d.estadoAstra] || "reposo" }));
    return c;
  }
  var ultima = "", visto = -1, estados = null, desp = { x: 0, y: 0 };   // desp: último desplazamiento a la vista (al ocultarse la vista el navegador lo pierde)

  function celu() { return window.matchMedia("(max-width: 700px)").matches; }
  function reducido() { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }
  function h(tag, attrs, hijos) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === "text") e.textContent = attrs[k]; else if (k === "style") e.style.cssText = attrs[k]; else e.setAttribute(k, attrs[k]); });
    (hijos || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  function s(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }
  function color(d) { return d.fallo ? JVColores.rojo() : JVColores.origen(d.origen); }
  function estado(d) { return d.fallo ? "t2-error" : d.ocupado ? "corre" : "fin"; }
  function hace(ts) {
    var seg = Math.max(0, Math.round((Date.now() - ts * 1000) / 1000));
    if (!ts) return "";
    return seg < 60 ? "hace " + seg + " s" : seg < 3600 ? "hace " + Math.round(seg / 60) + " min" : "hace " + Math.round(seg / 3600) + " h";
  }

  // Árbol "ordenado": las hojas una debajo de la otra, el padre al medio de sus hijos. Devuelve {pos, ancho, alto}.
  function colocar(lista, H, GY) {
    var por = new Map(), hijos = new Map(), raices = [];
    lista.forEach(function (d) { por.set(d.id, d); });
    lista.forEach(function (d) {
      if (d.madre && por.has(d.madre) && d.madre !== d.id) { if (!hijos.has(d.madre)) hijos.set(d.madre, []); hijos.get(d.madre).push(d); } else raices.push(d);
    });
    var porInicio = function (a, b) { return (a.inicio || 0) - (b.inicio || 0); };
    raices.sort(function (a, b) { if ((a.tipo === "astra") !== (b.tipo === "astra")) return a.tipo === "astra" ? -1 : 1; return (b.ultimo || 0) - (a.ultimo || 0); });   // ASTRA, arriba de todo
    var pos = {}, hoja = 0, puesto = new Set();
    function poner(d, prof) {
      puesto.add(d.id);
      var hs = (hijos.get(d.id) || []).filter(function (c) { return !puesto.has(c.id); }).sort(porInicio), y;
      if (!hs.length) y = hoja++ * (H + GY);
      else { var ys = hs.map(function (c) { return poner(c, prof + 1); }); y = (ys[0] + ys[ys.length - 1]) / 2; }
      pos[d.id] = { prof: prof, y: Math.round(y) };   // enteros: el DOM redondea el top y los cables tienen que caer justo en el borde
      return y;
    }
    raices.forEach(function (r, i) { if (i) hoja += 0.35; poner(r, 0); });
    var cols = 0, my = 0;
    Object.keys(pos).forEach(function (k) { cols = Math.max(cols, pos[k].prof + 1); my = Math.max(my, pos[k].y + H); });
    return { pos: pos, cols: cols, alto: my };
  }

  function codo(x1, y1, x2, y2) {
    var xm = (x1 + x2) / 2, dy = y2 > y1 ? 1 : -1, r = Math.min(10, Math.abs(y2 - y1) / 2, (x2 - x1) / 2);
    if (Math.abs(y2 - y1) < 1) return "M" + x1 + "," + y1 + " H" + x2;
    return "M" + x1 + "," + y1 + " H" + (xm - r) + " Q" + xm + "," + y1 + " " + xm + "," + (y1 + dy * r) + " V" + (y2 - dy * r) + " Q" + xm + "," + y2 + " " + (xm + r) + "," + y2 + " H" + x2;
  }

  // Pulso de un mensaje: recorre los cables del árbol de quien manda hasta quien recibe (sube por los de sus ancestros y baja por los
  // del otro); si no comparten árbol, una curva directa. Cada tramo es un trazo corto que viaja por el cable (strokeDashoffset con
  // Element.animate) y el cable mismo se enciende al paso. Con prefers-reduced-motion no viaja nada: solo se marcan las tarjetas.
  function cableDe(lienzo, de, a) { return lienzo.querySelector('.t2-cable[data-de="' + CSS.escape(de) + '"][data-a="' + CSS.escape(a) + '"]'); }
  function padreDe(lienzo, id) { var k = lienzo.querySelector('.t2-cable[data-a="' + CSS.escape(id) + '"]'); return k ? k.getAttribute("data-de") : null; }
  function ruta(lienzo, de, a) {   // [{cable, atras}] de `de` a `a` por el árbol, o null
    function subida(id) { var l = [id], g = 0, p; while ((p = padreDe(lienzo, l[l.length - 1])) && g++ < 40) l.push(p); return l; }
    var sa = subida(de), sb = subida(a), lca = null, i;
    for (i = 0; i < sa.length; i++) if (sb.indexOf(sa[i]) >= 0) { lca = sa[i]; break; }
    if (lca === null) return null;
    var tramos = [], j;
    for (j = 0; j < i; j++) tramos.push({ cable: cableDe(lienzo, sa[j + 1], sa[j]), atras: true });
    for (j = sb.indexOf(lca) - 1; j >= 0; j--) tramos.push({ cable: cableDe(lienzo, sb[j + 1], sb[j]), atras: false });
    return tramos.every(function (t) { return t.cable; }) ? tramos : null;
  }
  // El trazo de un cable recorrido al revés (del hijo al padre), leyendo los puntos reales del trazo.
  function invertir(cable) {
    var L = cable.getTotalLength(), n = Math.max(8, Math.round(L / 6)), pts = [], i;
    for (i = n; i >= 0; i--) { var q = cable.getPointAtLength(L * i / n); pts.push((i === n ? "M" : "L") + q.x.toFixed(1) + "," + q.y.toFixed(1)); }
    return pts.join(" ");
  }
  function pulso(lienzo, de, a) {
    var A = lienzo.querySelector('.t2-nodo[data-id="' + CSS.escape(de) + '"]'), B = lienzo.querySelector('.t2-nodo[data-id="' + CSS.escape(a) + '"]');
    function marca(n, clase, tarde) { if (!n) return; window.setTimeout(function () { n.classList.add(clase); window.setTimeout(function () { n.classList.remove(clase); }, 1100); }, tarde || 0); }
    if (!A || !B || A === B || reducido()) { marca(A, "manda"); marca(B, "recibe"); return; }
    var tramos = ruta(lienzo, de, a), svg = s("svg", { "class": "t2-rayo", width: lienzo.offsetWidth, height: lienzo.offsetHeight, "aria-hidden": "true" }), t = 0, ultimo = null;
    lienzo.appendChild(svg);
    function tramo(d, atras, cable) {
      var p = s("path", { "class": "t2-pulso", d: d }), L, est;
      svg.appendChild(p); L = p.getTotalLength(); est = Math.max(18, Math.min(64, L * 0.45));
      p.setAttribute("stroke-dasharray", est + " " + (L + est));
      var dur = Math.min(520, 170 + L * 1.1), de0 = atras ? [-L, est] : [est, -L];
      ultimo = p.animate([{ strokeDashoffset: de0[0] }, { strokeDashoffset: de0[1] }], { duration: dur, delay: t, easing: "cubic-bezier(.22,1,.36,1)", fill: "both" });
      if (cable) cable.animate([{ strokeOpacity: 0.55, strokeWidth: 1.4 }, { strokeOpacity: 1, strokeWidth: 2.6, offset: 0.35 }, { strokeOpacity: 0.55, strokeWidth: 1.4 }], { duration: dur + 420, delay: t, easing: "ease-out" });
      t += dur * 0.8;
    }
    if (tramos) tramos.forEach(function (x) { tramo(x.atras ? invertir(x.cable) : x.cable.getAttribute("d"), false, x.cable); });
    else {
      var ax = A.offsetLeft, ay = A.offsetTop + A.offsetHeight / 2, bx = B.offsetLeft, by = B.offsetTop + B.offsetHeight / 2, d;
      if (ax === bx) d = "M" + (ax + A.offsetWidth) + "," + ay + " C" + (ax + A.offsetWidth + 36) + "," + ay + " " + (ax + A.offsetWidth + 36) + "," + by + " " + (bx + B.offsetWidth) + "," + by;
      else { var der = bx > ax, x1 = der ? ax + A.offsetWidth : ax, x2 = der ? bx : bx + B.offsetWidth, k = (x2 - x1) / 2; d = "M" + x1 + "," + ay + " C" + (x1 + k) + "," + ay + " " + (x2 - k) + "," + by + " " + x2 + "," + by; }
      tramo(d, false, null);
    }
    marca(A, "manda"); marca(B, "recibe", Math.max(0, t - 120));
    function limpiar() { if (svg.parentNode) svg.parentNode.removeChild(svg); }
    if (ultimo) ultimo.finished.then(limpiar, limpiar);
  }

  function legible(texto) { return String(texto || "").replace(/mcp__[\w-]*__([\w-]+)/g, function (todo, nombre) { return nombre.replace(/_/g, " "); }); }
  function haceMs(ms) {
    if (!ms) return "";
    var seg = Math.max(0, Math.round((Date.now() - ms) / 1000));
    return seg < 60 ? "hace " + seg + " s" : seg < 3600 ? "hace " + Math.round(seg / 60) + " min" : "hace " + Math.round(seg / 3600) + " h";
  }
  function falloDe(d) { var u = d.acciones && d.acciones[d.acciones.length - 1]; return !!d.fallo || /^error\b/i.test(String(u || "")); }
  function rol(d) { var v = String(d.agente || "").trim(), f = window.JVCode && window.JVCode.etiquetaModelo; return v && v !== "?" && d.tipo !== "astra" && d.tipo !== "equipo" ? (f ? f(v) : v) : ""; }
  function subDe(d) {   // la línea de abajo de la tarjeta: el error se dice como error; si no, lo último que hizo
    if (d.tipo === "astra") return "";
    if (falloDe(d)) return "Error" + (d.ultimo ? " · " + haceMs(d.ultimo) : "");
    var u = legible(d.acciones && d.acciones[d.acciones.length - 1]);
    return u || (d.ocupado ? "trabajando" : "terminó");
  }

  // cont: #mapa-tablero2; lista: filas (leer() de mapa.js) ya filtradas; msgs: JVCode.mensajes(); abrir(id)
  function pintar(cont, lista, msgs, abrir, topPx) {
    if (!cont) return;
    msgs = msgs || [];
    var tope = msgs.reduce(function (m, x) { return Math.max(m, Number(x.n) || 0); }, 0);
    var nuevos = [];
    if (visto < 0) visto = tope; else { nuevos = msgs.filter(function (x) { return (Number(x.n) || 0) > visto; }).slice(-3); visto = Math.max(visto, tope); }
    var ult = msgs.length ? msgs[msgs.length - 1] : null;
    var esCelu = celu(), ancho = cont.clientWidth || window.innerWidth;
    var firma = (esCelu ? "c" : "p") + ancho + "|" + lista.map(function (d) {
      return [d.id, d.madre || "", d.titulo, d.origen, d.fallo ? 1 : 0, d.ocupado ? 1 : 0, d.necesita, d.inicio, d.estadoAstra || "", d.agente, (d.acciones || []).slice(-1)[0] || ""].join(":");
    }).join("|") + "|" + (ult ? ult.n + ":" + ult.de + ">" + ult.a : "") + "|" + topPx;
    if (firma === ultima) { if (nuevos.length) animar(cont, nuevos); refrescar(cont, ult); return; }
    ultima = firma;
    // transiciones de los que ya estaban: arrancó (padre -> hijo) o terminó (hijo -> padre)
    var antes = estados, ahora = {}, saltos = [];
    lista.forEach(function (d) {
      ahora[d.id] = !!d.ocupado;
      if (antes && d.madre && d.id in antes && antes[d.id] !== !!d.ocupado) saltos.push(d.ocupado ? [d.madre, d.id] : [d.id, d.madre]);
    });
    estados = ahora;
    var H = esCelu ? 92 : 96, GX = esCelu ? 26 : 56, GY = esCelu ? 12 : 14, PAD = esCelu ? 12 : 20;
    var g = colocar(lista, H, GY);
    // las columnas se reparten el ancho que hay (más ancho en PC, con tope para que no se estiren) y nunca bajan del mínimo legible
    var W = Math.max(esCelu ? 140 : 230, Math.min(esCelu ? 190 : 460, Math.floor((ancho - 2 * PAD - Math.max(0, g.cols - 1) * GX) / Math.max(1, g.cols))));
    Object.keys(g.pos).forEach(function (k) { g.pos[k].x = PAD + g.pos[k].prof * (W + GX); });
    g.ancho = PAD * 2 + g.cols * W + Math.max(0, g.cols - 1) * GX; g.alto += PAD;
    var x0 = desp.x, y0 = desp.y;
    cont.textContent = "";
    var cuerpo = h("div", { "class": "t2-cuerpo" });
    cuerpo.addEventListener("scroll", function () { if (cuerpo.clientHeight) desp = { x: cuerpo.scrollLeft, y: cuerpo.scrollTop }; }, { passive: true });
    cuerpo.style.paddingTop = (topPx || 0) + "px";
    var atn = lista.filter(function (d) { return d.necesita; });
    if (atn.length) {   // tarjetas con el motivo y un botón
      var franja = h("div", { "class": "t2-atn" }, [h("div", { "class": "t2-atn-t", text: atn.length + (atn.length === 1 ? " te necesita" : " te necesitan") })]);
      var fila = h("div", { "class": "t2-atn-fila" });
      atn.forEach(function (d) {
        var b = h("button", { "class": "btn small primary", type: "button", text: "Abrir" });
        b.onclick = function () { abrir(d.id); };
        fila.appendChild(h("div", { "class": "t2-atn-i", "data-id": d.id, style: "--c:" + color(d) }, [
          h("div", { "class": "t2-cab" }, [h("span", { "class": "t2-od" }), h("span", { "class": "t2-og", text: NOMBRE[d.origen] || "OPENCODE" })]),
          h("div", { "class": "t2-atn-n", text: d.titulo, title: d.titulo }),
          h("div", { "class": "t2-atn-p", text: d.necesita }), h("div", { "class": "t2-atn-b" }, [b])]));
      });
      franja.appendChild(fila); cuerpo.appendChild(franja);
    }
    if (!lista.length) cuerpo.appendChild(h("div", { "class": "t2-vacio", text: "No hay agentes para mostrar." }));
    var lienzo = h("div", { "class": "t2-lienzo", style: "width:" + g.ancho + "px;height:" + g.alto + "px" });
    var svg = s("svg", { "class": "t2-svg", width: g.ancho, height: g.alto, "aria-hidden": "true" });
    lienzo.appendChild(svg);
    var por = {}; lista.forEach(function (d) { por[d.id] = d; });
    lista.forEach(function (d) {
      var p = g.pos[d.id], q = d.madre && g.pos[d.madre];
      if (!p || !q) return;
      svg.appendChild(s("path", { "class": "t2-cable", "data-de": d.madre, "data-a": d.id, d: codo(q.x + W, q.y + H / 2, p.x, p.y + H / 2), fill: "none", stroke: color(por[d.madre]), "stroke-opacity": 0.55, "stroke-width": 1.4, "stroke-linecap": "round" }));
    });
    lista.forEach(function (d) {
      var p = g.pos[d.id]; if (!p) return;
      var c = color(d), jv = d.tipo === "astra", fallo = falloDe(d), r = rol(d), sub = subDe(d);
      var punto = d.necesita || (jv && d.estadoAstra === "esperando") ? "atn" : jv ? (d.estadoAstra === "reposo" ? "fin" : "corre") : fallo ? "t2-error" : estado(d);
      var b = h("button", { "class": "t2-nodo" + (d.necesita ? " atn" : "") + (d.ocupado ? " corre" : "") + (jv ? " astra" : "") + (fallo ? " t2-error" : ""), type: "button", "data-id": d.id, title: d.titulo + (d.necesita ? " · " + d.necesita : ""),
        style: "left:" + p.x + "px;top:" + p.y + "px;width:" + W + "px;height:" + H + "px;--c:" + c }, [
        h("span", { "class": "t2-cab" }, [jv ? orbeChico(d) : h("span", { "class": "t2-od" }), h("span", { "class": "t2-og", text: NOMBRE[d.origen] || "OPENCODE" }), r ? h("span", { "class": "t2-rol", text: r }) : null, h("span", { "class": "t2-punto " + punto })]),
        h("b", { "class": "t2-nom", text: jv ? (d.acciones[0] || "En reposo") : (d.rotulo || d.titulo) }),
        sub ? h("span", { "class": "t2-sub" + (fallo ? " mal" : ""), text: sub, "data-ts": d.ultimo || 0, "data-fallo": fallo ? "1" : "" }) : null]);
      b.onclick = function () { if (!jv) abrir(d.id); };
      lienzo.appendChild(b);
    });
    cuerpo.appendChild(lienzo);
    cont.appendChild(cuerpo);
    cuerpo.scrollLeft = x0; cuerpo.scrollTop = y0;
    // tira "Última comunicación"
    var porId = por;
    var pie = h("div", { "class": "t2-pie", hidden: "" }, [h("span", { "class": "t2-pie-l", text: "Última comunicación:" }), h("b", { text: "" }), h("span", { "class": "t2-pie-h", text: "" })]);
    var deUlt = ult && String(ult.de) === "dueño" && porId.astra ? "astra" : ult && String(ult.de);
    if (ult && (porId[deUlt] || porId[ult.a])) {
      pie.hidden = false;
      pie.querySelector("b").textContent = ((porId[deUlt] || {}).titulo || "otra sesión") + " → " + ((porId[ult.a] || {}).titulo || "otra sesión");
    } else pie.hidden = true;
    cuerpo.appendChild(pie);   // al final del contenido que se desplaza: en el flujo, no fija sobre el lienzo
    refrescar(cont, ult);
    if (nuevos.length) animar(cont, nuevos);
    else saltos.slice(0, 3).forEach(function (x) { pulso(lienzo, x[0], x[1]); });
  }
  function refrescar(cont, ult) {   // los "hace N" se mantienen vivos aunque nada más cambie
    var e = cont.querySelector(".t2-pie-h"); if (e && ult) e.textContent = hace(ult.ts);
    Array.prototype.forEach.call(cont.querySelectorAll('.t2-sub[data-fallo="1"]'), function (x) { var ts = Number(x.getAttribute("data-ts")); if (ts) x.textContent = "Error · " + haceMs(ts); });
  }
  function nodoDe(de, lienzo) {   // la aclaración del dueño llega por Astra: el pulso sale de su nodo
    return String(de) === "dueño" && lienzo.querySelector('.t2-nodo[data-id="astra"]') ? "astra" : String(de);
  }
  function animar(cont, nuevos) {
    var lienzo = cont.querySelector(".t2-lienzo");
    if (!lienzo) return;
    nuevos.forEach(function (m) { pulso(lienzo, nodoDe(m.de, lienzo), String(m.a)); });
  }

  window.JVTablero2 = { pintar: pintar, activo: function () { return true; }, reiniciar: function () { ultima = ""; },
    desplazamiento: function () { return { x: desp.x, y: desp.y }; },
    desplazar: function (x, y) { desp = { x: x, y: y }; var c = document.querySelector("#mapa-tablero2 .t2-cuerpo"); if (c) { c.scrollLeft = x; c.scrollTop = y; } } };
})();
