/* Parser de markdown de los informes (INF-2b): devuelve DATOS, no nodos.
   Sin dependencias y sin tocar `document`: la pantalla lo pinta con h().
   bloques(texto) -> [{t:"h"|"code"|"tabla"|"hr"|"cita"|"ul"|"ol"|"img"|"p", ...}]
   inline(texto)  -> [{t:"t"|"b"|"code", texto}] */
(function () {
  "use strict";

  var TITULO = /^(#{1,6})\s(.*)$/;
  var UL = /^(\s*)[-*+] (.*)$/;
  var OL = /^(\s*)\d+\. (.*)$/;
  var REGLA = /^-{3,}$/;
  var IMG = /^!\[([^\]]*)\]\(\s*(\S+)\s*\)$/;
  function recorta(t) { return String(t == null ? "" : t).trim(); }
  // ¿La línea arranca y termina con |? (una fila de tabla)
  function esFila(l) { return l.length > 1 && l.charAt(0) === "|" && l.charAt(l.length - 1) === "|"; }
  function celdas(l) { return l.replace(/^\|/, "").replace(/\|$/, "").split("|").map(recorta); }
  function esGuion(c) { return /^:?-+:?$/.test(c); }
  // ¿La línea abre otro bloque? Sirve para cortar párrafos y listas.
  function otra(l) {
    return TITULO.test(l) || l.slice(0, 3) === "```" || esFila(l) || REGLA.test(l.trim()) ||
      l.slice(0, 2) === "> " || UL.test(l) || OL.test(l) || IMG.test(l);
  }

  function bloques(texto, opts) {
    var saltos = !!(opts && opts.saltos);   // chat: un salto de línea suelto se respeta (los informes lo unen con un espacio)
    if (texto == null) return [];
    var lineas = String(texto).split("\n").map(function (x) { return x.replace(/\r$/, ""); });
    var res = [], i = 0;
    while (i < lineas.length) {
      var l = lineas[i];
      if (!l.trim()) { i++; continue; }
      // Título: # a ######; de 4 en adelante queda en 3 (no se come la pantalla del celu).
      var m = TITULO.exec(l);
      if (m) { res.push({ t: "h", n: Math.min(3, m[1].length), texto: recorta(m[2]) }); i++; continue; }
      // Código: hasta ``` o el final. Adentro no se parsea nada.
      if (l.slice(0, 3) === "```") {
        var cuerpo = [], lang = recorta(l.slice(3));
        i++;
        while (i < lineas.length && lineas[i].slice(0, 3) !== "```") { cuerpo.push(lineas[i]); i++; }
        if (i < lineas.length) i++;
        res.push({ t: "code", texto: cuerpo.join("\n"), lang: lang });
        continue;
      }
      // Tabla: encabezado, la fila de guiones (si está) no es fila, y las celdas van recortadas.
      if (esFila(l)) {
        var crudo = [], filas = [];
        while (i < lineas.length && esFila(lineas[i])) { crudo.push(lineas[i]); i++; }
        var desde = crudo.length > 1 && celdas(crudo[1]).every(esGuion) ? 2 : 1;
        for (var f = desde; f < crudo.length; f++) filas.push(celdas(crudo[f]));
        res.push({ t: "tabla", encabezado: celdas(crudo[0]), filas: filas });
        continue;
      }
      // Regla horizontal: 3+ guiones y nada más.
      if (REGLA.test(l.trim())) { res.push({ t: "hr" }); i++; continue; }
      // Cita: las líneas seguidas se unen con un espacio.
      if (l.slice(0, 2) === "> ") {
        var cita = [];
        while (i < lineas.length && lineas[i].slice(0, 2) === "> ") { cita.push(recorta(lineas[i].slice(2))); i++; }
        res.push({ t: "cita", texto: cita.join(" ") });
        continue;
      }
      // Lista: corta con línea en blanco u otro tipo; el nivel sale de los espacios de adelante.
      var mu = UL.exec(l);
      var mo = mu ? null : OL.exec(l);
      if (mu || mo) {
        var tipo = mu ? "ul" : "ol", re = mu ? UL : OL, items = [];
        while (i < lineas.length) {
          var mi = re.exec(lineas[i]);
          if (!mi) break;
          items.push({ texto: recorta(mi[2]), nivel: Math.min(2, Math.floor(mi[1].length / 2)) });
          i++;
        }
        res.push({ t: tipo, items: items });
        continue;
      }
      // Imagen: una línea sola `![alt](src)`.
      var mi = IMG.exec(l.trim());
      if (mi) { res.push({ t: "img", alt: recorta(mi[1]), src: recorta(mi[2]) }); i++; continue; }
      // Párrafo: las líneas seguidas se unen con un espacio.
      var parrafo = [recorta(l)];
      i++;
      while (i < lineas.length && lineas[i].trim() && !otra(lineas[i])) { parrafo.push(recorta(lineas[i])); i++; }
      res.push({ t: "p", texto: parrafo.join(saltos ? "\n" : " ") });
    }
    return res;
  }

  // Una sola pasada de izquierda a derecha; si un marcador no cierra, queda como texto.
  function inline(texto) {
    var s = texto == null ? "" : String(texto);
    var trozos = [], buf = "", i = 0;
    function suelto() { if (buf) { trozos.push({ t: "t", texto: buf }); buf = ""; } }
    while (i < s.length) {
      if (s.substr(i, 2) === "**") {
        var fin = s.indexOf("**", i + 2);
        if (fin > i + 2) { suelto(); trozos.push({ t: "b", texto: s.slice(i + 2, fin) }); i = fin + 2; continue; }
        buf += "**"; i += 2; continue;
      }
      if (s.charAt(i) === "`") {
        var finc = s.indexOf("`", i + 1);
        if (finc > i + 1) { suelto(); trozos.push({ t: "code", texto: s.slice(i + 1, finc) }); i = finc + 1; continue; }
        buf += "`"; i++; continue;
      }
      buf += s.charAt(i); i++;
    }
    suelto();
    return trozos;
  }

  /* ---------- Hacia DOM (chat): UN renderizador, sin innerHTML. JVMd.dom(texto, {saltos}) -> <div class="md"> ---------- */
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function seguro(u) { return /^https?:\/\/[^\s<>"']+$/i.test(u); }   // solo http(s): nada de javascript:, data: ni relativos
  function enlace(url, texto) {
    var a = el("a", "md-a", texto || url); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer"; return a;
  }
  var RICO = /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*)|(\*[^*\s][^*\n]*?\*)|(\[[^\]\n]+\]\(\s*[^)\s]+\s*\))|(https?:\/\/[^\s<>"'`]+)/g;
  function rico(texto, padre, prof) {
    var s = String(texto == null ? "" : texto), i = 0, m;
    RICO.lastIndex = 0;
    var re = new RegExp(RICO.source, "g");
    while ((m = re.exec(s))) {
      if (m.index > i) padre.append(s.slice(i, m.index));
      i = m.index + m[0].length;
      if (m[1]) padre.append(el("code", "md-cod", m[1].slice(1, -1)));
      else if (m[2]) { var b = el("strong"); if (prof < 2) rico(m[2].slice(2, -2), b, prof + 1); else b.textContent = m[2].slice(2, -2); padre.append(b); }
      else if (m[3]) { var c = el("em"); c.textContent = m[3].slice(1, -1); padre.append(c); }
      else if (m[4]) {
        var mm = /^\[([^\]]+)\]\(\s*([^)\s]+)\s*\)$/.exec(m[4]);
        if (mm && seguro(mm[2])) padre.append(enlace(mm[2], mm[1])); else padre.append(mm ? mm[1] : m[4]);
      } else if (m[5]) {
        var cola = (/[.,;:!?)\]]+$/.exec(m[5]) || [""])[0], url = m[5].slice(0, m[5].length - cola.length);
        padre.append(enlace(url)); if (cola) padre.append(cola);
      }
    }
    if (i < s.length) padre.append(s.slice(i));
    return padre;
  }
  function dom(texto, opts) {
    var raiz = el("div", "md"), bl = bloques(texto, opts);
    bl.forEach(function (b) {
      var x;
      if (b.t === "h") { x = el("h" + (b.n + 2), "md-t"); rico(b.texto, x, 0); }
      else if (b.t === "code") {
        x = window.JVCodigo ? window.JVCodigo.bloque(b.texto, b.lang || "", {}) : el("pre", "md-pre", b.texto);
      } else if (b.t === "tabla") {
        var cab = el("tr"); (b.encabezado || []).forEach(function (c) { cab.append(rico(c, el("th"), 0)); });
        var cuerpo = el("tbody"); (b.filas || []).forEach(function (f) { var tr = el("tr"); f.forEach(function (c) { tr.append(rico(c, el("td"), 0)); }); cuerpo.append(tr); });
        var t = el("table", "md-tabla"); t.append(el("thead"), cuerpo); t.firstChild.append(cab);
        x = el("div", "md-tabla-w"); x.append(t);
      } else if (b.t === "hr") x = el("hr", "md-hr");
      else if (b.t === "cita") { x = el("blockquote", "md-cita"); rico(b.texto, x, 0); }
      else if (b.t === "ul" || b.t === "ol") {
        x = el(b.t, "md-l");
        b.items.forEach(function (it) { var li = el("li", it.nivel ? "md-n" + it.nivel : ""); rico(it.texto, li, 0); x.append(li); });
      } else if (b.t === "img") { x = el("p"); x.textContent = b.alt || "imagen"; }
      else { x = el("p"); rico(b.texto, x, 0); }
      raiz.append(x);
    });
    return raiz;
  }

  window.JVMd = { bloques: bloques, inline: inline, dom: dom, rico: rico };
})();
