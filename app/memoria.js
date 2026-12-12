/* Visor de memoria (MEM-4/5): Ajustes > Astra CEO > Memoria > "Ver". Lista lo que Astra recuerda (GET /api/memoria),
   marca lo "sin confirmar" (lo que dedujo el modelo), deja confirmarlo u olvidarlo (POST /api/memoria) y muestra con qué
   otros recuerdos se conecta cada uno (las entidades en común: personas, lugares, proyectos), en lista o como red.
   Nunca innerHTML. */
(function () {
  "use strict";
  if (typeof window === "undefined" || !window.JV) return;
  var J = window.JV, h = J.h;
  var panel = null;
  var W = 360, H = 420;
  var estado = { entradas: [], filtro: "", abierta: null, lista: null, vista: "lista", sueltos: false, sel: null, caja: null };

  function cerrar() { if (panel) { panel.remove(); panel = null; } document.removeEventListener("keydown", tecla); }
  function tecla(e) { if (e.key === "Escape") cerrar(); }

  function pintar() {
    if (estado.vista === "red") pintarRed(estado.entradas, estado.lista);
    else pintarLista(estado.entradas, estado.lista, estado.filtro, estado.abierta);
  }

  function enviar(cuerpo) {
    J.api("/api/memoria", { method: "POST", body: cuerpo }).then(function (r) {
      estado.entradas = r.entradas || []; estado.caja = null; pintar();
    }).catch(function (e) { J.toast(J.textoError(e, "No se pudo cambiar la memoria.")); });
  }

  function pintarLista(entradas, lista, filtro, abierta) {
    var q = (filtro || "").trim().toLowerCase();
    var porId = {};
    entradas.forEach(function (e) { porId[e.id] = e; });
    var visibles = entradas.filter(function (e) {
      return !q || (e.texto || "").toLowerCase().indexOf(q) >= 0 || (e.entidades || []).join(" ").toLowerCase().indexOf(q) >= 0;
    }).slice().reverse();
    J.poner(lista, visibles.length ? visibles.map(function (e) {
      var chips = [h("span", { class: "mem-chip", text: e.tipo || "hecho" })];
      if (e.estado && e.estado !== "activa") chips.push(h("span", { class: "mem-chip aviso", text: "sin confirmar" }));
      if (e.nivel === "claude") chips.push(h("span", { class: "mem-chip priv", text: "privado" }));
      (e.entidades || []).forEach(function (n) { chips.push(h("span", { class: "mem-chip ent", text: n })); });
      var hijos = [h("div", { class: "mem-texto", text: e.texto || "" }), h("div", { class: "mem-chips" }, chips)];
      var n = (e.vecinos || []).length;
      if (n) hijos.push(h("button", { class: "mem-conex", type: "button", text: "Conectado con " + n, "aria-expanded": String(abierta === e.id),
        onclick: function () { estado.abierta = abierta === e.id ? null : e.id; pintar(); } }));
      if (abierta === e.id) {
        hijos.push(h("ul", { class: "mem-vecinos" }, (e.vecinos || []).map(function (v) {
          return h("li", { text: porId[v] ? porId[v].texto : v });
        })));
      }
      var acciones = [];
      if (e.estado && e.estado !== "activa") acciones.push(h("button", { class: "mem-btn", type: "button", text: "Confirmar", onclick: function () { enviar({ confirmar: e.id }); } }));
      acciones.push(h("button", { class: "mem-btn ghost", type: "button", text: "Olvidar", onclick: function () { enviar({ olvidar: e.id }); } }));
      hijos.push(h("div", { class: "mem-acciones" }, acciones));
      return h("li", { class: "mem-item" }, hijos);
    }) : [h("li", { class: "mem-vacio", text: q ? "Nada coincide." : "Todavía no recuerdo nada." })]);
  }

  // Layout de fuerzas, determinista: posiciones iniciales en círculo por orden y 220 iteraciones calculadas de una vez.
  function distribuir(nodos, aristas) {
    var n = nodos.length, i, j, it;
    nodos.forEach(function (d, k) { var a = 2 * Math.PI * k / Math.max(n, 1); d.x = Math.cos(a) * 120; d.y = Math.sin(a) * 120; d.vx = 0; d.vy = 0; });
    for (it = 0; it < 220; it++) {
      var enfriar = 1 - it / 240;
      for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) {
        var dx = nodos[i].x - nodos[j].x, dy = nodos[i].y - nodos[j].y, d2 = dx * dx + dy * dy + 0.01, f = 900 / d2, d = Math.sqrt(d2);
        nodos[i].vx += dx / d * f; nodos[i].vy += dy / d * f; nodos[j].vx -= dx / d * f; nodos[j].vy -= dy / d * f;
      }
      aristas.forEach(function (e) {
        var a = nodos[e[0]], b = nodos[e[1]], dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) + 0.01, f = (d - 55) * 0.04;
        a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f;
      });
      nodos.forEach(function (d) { d.vx -= d.x * 0.012; d.vy -= d.y * 0.012; d.x += d.vx * enfriar * 0.6; d.y += d.vy * enfriar * 0.6; d.vx *= 0.6; d.vy *= 0.6; });
    }
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    nodos.forEach(function (d) { x0 = Math.min(x0, d.x); x1 = Math.max(x1, d.x); y0 = Math.min(y0, d.y); y1 = Math.max(y1, d.y); });
    var k = Math.min((W - 60) / Math.max(x1 - x0, 1), (H - 60) / Math.max(y1 - y0, 1), 2.2);
    nodos.forEach(function (d) { d.x = W / 2 + (d.x - (x0 + x1) / 2) * k; d.y = H / 2 + (d.y - (y0 + y1) / 2) * k; });
  }

  function svgEl(tag, attrs) {
    var e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }

  function pintarRed(entradas, cont) {
    var q = estado.filtro.trim().toLowerCase();
    var conectadas = entradas.filter(function (e) { return (e.vecinos || []).length; });
    var sueltas = entradas.filter(function (e) { return !(e.vecinos || []).length; });
    var nodos = (estado.sueltos ? entradas : conectadas).map(function (e) { return { e: e }; });
    var idx = {};
    nodos.forEach(function (d, k) { idx[d.e.id] = k; });
    var aristas = [], visto = {};
    nodos.forEach(function (d, k) {
      (d.e.vecinos || []).forEach(function (v) {
        if (idx[v] === undefined) return;
        var key = k < idx[v] ? k + "-" + idx[v] : idx[v] + "-" + k;
        if (!visto[key]) { visto[key] = 1; aristas.push([k, idx[v]]); }
      });
    });
    var barra = h("div", { class: "mem-redbarra" },
      h("button", { class: "mem-btn ghost", type: "button", "aria-pressed": String(estado.sueltos), text: (estado.sueltos ? "Ocultar" : "Mostrar") + " sueltos (" + sueltas.length + ")",
        onclick: function () { estado.sueltos = !estado.sueltos; estado.caja = null; pintar(); } }),
      h("button", { class: "mem-btn ghost", type: "button", "aria-label": "Acercar", text: "+", onclick: function () { zoom(0.8); } }),
      h("button", { class: "mem-btn ghost", type: "button", "aria-label": "Alejar", text: "−", onclick: function () { zoom(1.25); } }));
    if (!nodos.length) { J.poner(cont, [h("li", { class: "mem-vacio", text: "Todavía no hay recuerdos conectados." }), h("li", {}, barra)]); return; }
    distribuir(nodos, aristas);
    if (!estado.caja) estado.caja = [0, 0, W, H];
    var svg = svgEl("svg", { class: "mem-red", viewBox: estado.caja.join(" "), role: "img", "aria-label": "Red de recuerdos" });
    var sel = estado.sel, vecSel = sel && idx[sel] !== undefined ? nodos[idx[sel]].e.vecinos || [] : [];
    aristas.forEach(function (a) {
      var A = nodos[a[0]], B = nodos[a[1]], activo = sel && (A.e.id === sel || B.e.id === sel);
      svg.append(svgEl("line", { x1: A.x.toFixed(1), y1: A.y.toFixed(1), x2: B.x.toFixed(1), y2: B.y.toFixed(1), class: "mem-arista" + (activo ? " activa" : "") }));
    });
    nodos.forEach(function (d) {
      var e = d.e, grado = (e.vecinos || []).length;
      var hit = q && ((e.texto || "").toLowerCase().indexOf(q) >= 0 || (e.entidades || []).join(" ").toLowerCase().indexOf(q) >= 0);
      var clase = "mem-nodo" + (e.estado && e.estado !== "activa" ? " pendiente" : "") + (e.nivel === "claude" ? " priv" : "") +
        (e.id === sel ? " sel" : "") + (vecSel.indexOf(e.id) >= 0 ? " vec" : "") + (hit ? " hit" : "");
      var c = svgEl("circle", { cx: d.x.toFixed(1), cy: d.y.toFixed(1), r: String(6 + Math.min(grado, 6)), class: clase, tabindex: "0", role: "button", "aria-label": e.texto || e.id });
      c.addEventListener("click", function (ev) { ev.stopPropagation(); estado.sel = e.id === estado.sel ? null : e.id; pintar(); });
      c.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); estado.sel = e.id === estado.sel ? null : e.id; pintar(); } });
      svg.append(c);
    });
    arrastrar(svg);
    var ficha = null;
    if (sel && idx[sel] !== undefined) {
      var e = nodos[idx[sel]].e, acc = [];
      if (e.estado && e.estado !== "activa") acc.push(h("button", { class: "mem-btn", type: "button", text: "Confirmar", onclick: function () { enviar({ confirmar: e.id }); } }));
      acc.push(h("button", { class: "mem-btn ghost", type: "button", text: "Olvidar", onclick: function () { estado.sel = null; enviar({ olvidar: e.id }); } }));
      ficha = h("div", { class: "mem-ficha" }, h("div", { class: "mem-texto", text: e.texto || "" }),
        h("div", { class: "mem-chips" }, (e.entidades || []).map(function (n) { return h("span", { class: "mem-chip ent", text: n }); })),
        h("div", { class: "mem-acciones" }, acc));
    }
    J.poner(cont, [h("li", { class: "mem-redcont" }, svg, barra, ficha)]);
  }

  function zoom(f) {
    var c = estado.caja || [0, 0, W, H], cx = c[0] + c[2] / 2, cy = c[1] + c[3] / 2, w = Math.min(Math.max(c[2] * f, W / 4), W * 3), hh = w * H / W;
    estado.caja = [cx - w / 2, cy - hh / 2, w, hh];
    var svg = document.querySelector(".mem-red");
    if (svg) svg.setAttribute("viewBox", estado.caja.join(" "));
  }

  function arrastrar(svg) {
    var ini = null;
    svg.addEventListener("pointerdown", function (ev) { ini = { x: ev.clientX, y: ev.clientY, caja: estado.caja.slice() }; });
    svg.addEventListener("pointermove", function (ev) {
      if (!ini) return;
      var r = svg.getBoundingClientRect(), k = ini.caja[2] / Math.max(r.width, 1);
      estado.caja = [ini.caja[0] - (ev.clientX - ini.x) * k, ini.caja[1] - (ev.clientY - ini.y) * k, ini.caja[2], ini.caja[3]];
      svg.setAttribute("viewBox", estado.caja.join(" "));
    });
    var fin = function () { ini = null; };
    svg.addEventListener("pointerup", fin); svg.addEventListener("pointerleave", fin);
  }

  function abrir() {
    if (panel) return;
    estado = { entradas: [], filtro: "", abierta: null, lista: h("ul", { class: "mem-lista" }), vista: "lista", sueltos: false, sel: null, caja: null };
    var buscar = h("input", { type: "search", class: "mem-buscar", placeholder: "Buscar en la memoria", "aria-label": "Buscar en la memoria" });
    buscar.addEventListener("input", function () { estado.filtro = buscar.value; pintar(); });
    var vistas = h("div", { class: "mem-vistas" }, [["lista", "Lista"], ["red", "Red"]].map(function (v) {
      return h("button", { class: "mem-btn ghost", type: "button", text: v[1], "aria-pressed": String(v[0] === "lista"), "data-vista": v[0], onclick: function () {
        estado.vista = v[0]; estado.caja = null; estado.sel = null;
        [].forEach.call(panel.querySelectorAll("[data-vista]"), function (x) { x.setAttribute("aria-pressed", String(x.dataset.vista === v[0])); });
        pintar();
      } });
    }));
    panel = h("div", { class: "mem-panel", role: "dialog", "aria-label": "Memoria de Astra" },
      h("div", { class: "mem-barra" }, h("div", { class: "mem-titulo", text: "Memoria de Astra" }),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Cerrar", text: "×", onclick: cerrar })),
      vistas, buscar, estado.lista);
    document.body.append(panel);
    document.addEventListener("keydown", tecla);
    J.poner(estado.lista, [h("li", { class: "mem-vacio", text: "Cargando…" })]);
    J.api("/api/memoria").then(function (r) {
      estado.entradas = r.entradas || []; pintar();
    }).catch(function (e) { J.poner(estado.lista, [h("li", { class: "mem-vacio", text: J.textoError(e, "No se pudo leer la memoria.") })]); });
  }

  window.JVMemoria = { abrir: abrir, _distribuir: distribuir };
})();
