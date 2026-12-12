/* Panel de la sesión de Code (UI-PULIDO, idea del panel lateral de Claude Code Desktop): Entorno (máquina, carpeta,
   rama, modelo), Contexto (barra de uso y Compactar), Plan (las tareas), Salidas (lo que el agente mostró y los
   archivos que escribió) y Cambios (+/− por archivo, el diff de cada edición y "Comentar" una línea, que la pone en el
   cuadro). En la PC va a la derecha de la charla (desde 1180 px); en el celu es una hoja que se abre con el botón. */
(function () {
  "use strict";
  if (!window.JV) return;
  var J = window.JV, h = J.h;
  var abierto = false, panel = null, hoja = null, firma = "", timer = 0, abiertos = {}, nodosMuestra = new Map(), cerrarArmado = 0;
  try { abierto = localStorage.getItem("jv_detalles") === "1"; } catch (_) { abierto = false; }
  var ancho = window.matchMedia("(min-width: 1180px)");

  function charla() { return window.JVCode && window.JVCode.charla ? window.JVCode.charla() : null; }
  function corto(r) { return String(r || "").replace(/^\/home\/[^/]+/, "~"); }
  function miles(n) { return n >= 1e6 ? (n / 1e6).toFixed(2).replace(/\.?0+$/, "").replace(".", ",") + " M" : n >= 1000 ? Math.round(n / 1000) + " k" : String(n || 0); }
  function lineas(t) { return t == null || t === "" ? 0 : String(t).split("\n").length; }

  /* ---------- lo que se junta de los ítems ---------- */
  var EDITA = { Edit: 1, MultiEdit: 1, Write: 1, NotebookEdit: 1, edit: 1, write: 1, patch: 1 };
  function cambios(c) {
    var porArchivo = {}, orden = [];
    c.orden.forEach(function (id) {
      var it = c.items.get(id);
      if (!it || it.tipo !== "herramienta" || !EDITA[it.nombre] || it.descartado) return;
      var e = it.entrada || {}, f = e.file_path || e.path || e.filePath;
      if (!f) return;
      if (!porArchivo[f]) { porArchivo[f] = { ruta: f, mas: 0, menos: 0, partes: [], nuevo: false }; orden.push(f); }
      var a = porArchivo[f], viejo = "", nuevo = "";
      if (it.nombre === "MultiEdit" && Array.isArray(e.edits)) e.edits.forEach(function (x) { viejo += (viejo ? "\n" : "") + (x.old_string || ""); nuevo += (nuevo ? "\n" : "") + (x.new_string || ""); });
      else if (e.old_string != null || e.new_string != null) { viejo = e.old_string || ""; nuevo = e.new_string || ""; }
      else if (e.content != null) { nuevo = e.content; a.nuevo = a.nuevo || !a.partes.length; }
      else if (e.oldString != null || e.newString != null) { viejo = e.oldString || ""; nuevo = e.newString || ""; }
      a.menos += lineas(viejo); a.mas += lineas(nuevo);
      a.partes.push({ viejo: viejo, nuevo: nuevo, error: it.estado === "error" });
    });
    return orden.map(function (f) { return porArchivo[f]; });
  }
  function muestras(c) {
    var out = [];
    c.orden.forEach(function (id) {
      var it = c.items.get(id);
      if (it && it.tipo === "mostrar") out.push({ tipo: "mostrar", it: it });
    });
    return out.reverse();
  }
  function salidas(c) {
    var out = [];
    c.orden.forEach(function (id) {
      var it = c.items.get(id);
      if (it && it.tipo === "herramienta" && (it.nombre === "Write" || it.nombre === "write") && it.estado !== "error" && it.entrada && (it.entrada.file_path || it.entrada.path))
        out.push({ tipo: "archivo", ruta: it.entrada.file_path || it.entrada.path });
    });
    return out.reverse();
  }

  /* ---------- secciones ---------- */
  function seccion(clave, titulo, extra, cuerpo) {
    var cerrado = abiertos[clave] === false;
    return h("section", { class: "dt-sec" + (cerrado ? " cerrada" : "") },
      h("button", { class: "dt-sec-cab", type: "button", "aria-expanded": String(!cerrado), onclick: function () { abiertos[clave] = cerrado; pintar(true); } },
        h("span", { text: titulo }), extra ? h("span", { class: "dt-extra" }, extra) : null, J.icono("chev")),
      cerrado ? null : h("div", { class: "dt-sec-cuerpo" }, cuerpo));
  }
  function entorno(s) {
    var fila = function (ico, txt, mono) { return txt ? h("div", { class: "dt-fila" }, J.icono(ico), h("span", { class: mono ? "dt-mono" : "", text: txt, title: txt })) : null; };
    return [fila("monitor", s.maquina || "servidor"), fila("folder", corto(s.cwd), true), fila("reply", s.rama ? "rama " + s.rama : ""),
      fila("gear", [s.oc_modelo || s.modelo, s.variante || s.esfuerzo, s.modo].filter(Boolean).join(" · "))];
  }
  function cacheTexto(s) {
    if (!s || !s.cache_hasta) return "Caché vencido: el próximo mensaje relee todo";
    var falta = s.cache_hasta - Date.now() / 1000;
    return falta > 0 ? "Caché vence en " + Math.floor(falta / 60) + ":" + ("0" + Math.floor(falta % 60)).slice(-2) : "Caché vencido: el próximo mensaje relee todo";
  }
  function relevoSwitch(s) {   // apaga o enciende el relevo automático de esta sesión; avisa si está apagado y el contexto ya pasó el tope
    var on = s.relevo_auto !== false, pasado = !on && s.tope_relevo > 0 && s.contexto >= s.tope_relevo;
    var sw = h("button", { class: "switch", role: "switch", type: "button", "aria-checked": String(on), "aria-label": "Relevo automático",
      onclick: function () {
        var nuevo = sw.getAttribute("aria-checked") !== "true";
        sw.setAttribute("aria-checked", String(nuevo));   // responde al toque; si el pedido falla, `ajustar` avisa y el panel vuelve a pintar con lo que dice el server
        if (window.JVCode && window.JVCode.ajustar) window.JVCode.ajustar("relevo_auto", nuevo).then(function () { pintar(true); });
      } });
    return h("div", { class: "dt-relevo" },
      h("div", { class: "dt-fila" }, h("span", { text: "Relevo automático" }), sw),
      h("p", { class: "dt-nota" + (pasado ? " mal" : ""), text: on ? "Con el contexto lleno, la charla sigue sola en una sesión nueva." : pasado ? "Apagado y el contexto ya pasó el tope: la ventana puede llenarse." : "Apagado: la charla no sigue sola en otra sesión." }));
  }
  function contexto(s) {
    var ct = cacheTexto(s), lineaCache = ancho.matches ? null : h("div", { class: "dt-cache dt-fila", text: ct });   // en la PC el caché ya está en la fila de la cabecera y el countdown se congelaría
    if (!s || !s.contexto) return [h("p", { class: "dt-vacio", text: "Todavía no hay datos de contexto." }), lineaCache];
    var pct = s.ventana ? Math.min(1, s.contexto / s.ventana) : 0;
    var barra = h("div", { class: "dt-barra" + (pct > 0.85 ? " mal" : pct > 0.65 ? " warn" : "") }, h("i"));
    barra.firstChild.style.width = (pct * 100).toFixed(1) + "%";
    return [h("div", { class: "dt-ctx" }, h("b", { text: s.ventana ? Math.round(pct * 100) + " % usado" : miles(s.contexto) + " tokens" }),
      h("span", { text: miles(s.contexto) + (s.ventana ? " / " + miles(s.ventana) : "") })), barra,
      lineaCache,
      s.lectura ? null : relevoSwitch(s),
      s.lectura ? null : h("button", { class: "btn small ghost dt-compactar", type: "button", text: "Compactar",
        title: "Manda /compact: resume la charla para liberar contexto", onclick: function () { if (window.JVCode.enviarTexto) window.JVCode.enviarTexto("/compact"); } })];
  }
  function plan(s) {
    var t = s.todos || [];
    if (!t.length) return h("p", { class: "dt-vacio", text: "Sin tareas en esta charla." });
    return h("ul", { class: "dt-plan" }, t.map(function (x) {
      var est = x.estado || x.status;
      return h("li", { class: est === "completed" ? "hecha" : est === "in_progress" ? "en-curso" : "" },
        h("span", { class: "dt-tilde", "aria-hidden": "true" }, est === "completed" ? J.icono("check") : null), h("span", { text: x.texto || x.content || "" }));
    }));
  }
  function listaMuestras(c, lista) {
    if (!lista.length) return h("p", { class: "dt-vacio", text: "Cuando el agente te muestre algo (astra-mostrar), aparece acá." });
    return h("div", { class: "dt-muestras" }, lista.slice(0, 30).map(function (o) {
      var it = o.it, modo = ancho.matches ? "pc" : "celu", clave = c.id + "|" + it.id, porModo = nodosMuestra.get(clave);
      if (porModo && porModo[modo]) return porModo[modo];
      var archivos = it.archivos || [], imgs = archivos.filter(function (a) { return /^image\//.test(a.mime); }),
        vids = archivos.filter(function (a) { return /^video\//.test(a.mime); }),
        nombre = it.texto || (archivos[0] && archivos[0].nombre) || ({ checklist: "Checklist", grafico: "Gráfico", elegir: "Opciones" })[it.sub] || "Mostrado",
        cuerpo, celda;
      if (imgs.length) {
        cuerpo = h("img", { src: window.JVMostrar.url(c.id, imgs[0].f), alt: "", loading: "lazy" });
        celda = h("button", { class: "dt-muestra", type: "button", title: nombre, onclick: function () { window.JVMostrar.visor(c.id, imgs, imgs.indexOf(imgs[0])); } }, cuerpo);
      } else if (vids.length) {
        celda = h("button", { class: "dt-muestra", type: "button", title: nombre, onclick: function () { irAlItem(it.id); } },
          h("video", { src: window.JVMostrar.url(c.id, vids[0].f), preload: "metadata", muted: true, playsinline: true, tabindex: "-1" }),
          h("span", { class: "dt-muestra-play", "aria-hidden": "true" }, J.icono("play")));
      } else {
        celda = h("button", { class: "dt-muestra", type: "button", title: nombre, onclick: function () { irAlItem(it.id); } },
          h("span", { class: "dt-muestra-ico" }, J.icono(it.sub === "checklist" ? "check" : it.sub === "grafico" ? "panel" : "file")),
          h("span", { class: "dt-muestra-txt", text: nombre }));
      }
      if (!porModo) { porModo = {}; nodosMuestra.set(clave, porModo); }
      porModo[modo] = celda;
      return celda;
    }));
  }
  function listaSalidas(c, lista) {
    if (!lista.length) return h("p", { class: "dt-vacio", text: "Cuando el agente escriba un archivo, aparece acá." });
    return h("div", { class: "dt-salidas" }, lista.slice(0, 30).map(function (o) {
      return h("div", { class: "dt-fila" }, J.icono("file"), h("span", { class: "dt-mono", text: corto(o.ruta), title: o.ruta }));
    }));
  }
  function listaCambios(c, lista) {
    if (!lista.length) return h("p", { class: "dt-vacio", text: "Todavía no editó archivos." });
    return h("div", { class: "dt-cambios" }, lista.map(function (a) {
      var clave = "f:" + a.ruta, ab = !!abiertos[clave], nombre = a.ruta.split(/[\\/]/).pop();
      return h("div", { class: "dt-arch" + (ab ? " abierto" : "") },
        h("button", { class: "dt-arch-cab", type: "button", "aria-expanded": String(ab), onclick: function () { abiertos[clave] = !ab; pintar(true); } },
          J.icono("file"), h("span", { class: "dt-arch-nom" }, h("b", { text: nombre }), h("small", { text: corto(a.ruta.slice(0, a.ruta.length - nombre.length)) })),
          a.nuevo ? h("span", { class: "dt-nuevo", text: "nuevo" }) : null,
          h("span", { class: "dt-mas", text: "+" + a.mas }), h("span", { class: "dt-menos", text: "−" + a.menos })),
        ab ? h("div", { class: "dt-diff" }, a.partes.map(function (p, k) {
          var filas = [];
          if (p.viejo) p.viejo.split("\n").slice(0, 120).forEach(function (l) { filas.push(linea("del", l, a.ruta)); });
          if (p.nuevo) p.nuevo.split("\n").slice(0, 160).forEach(function (l) { filas.push(linea("add", l, a.ruta)); });
          return h("div", { class: "dt-parte" + (p.error ? " error" : "") }, k ? h("div", { class: "dt-sep", text: "⋯" }) : null, filas);
        })) : null);
    }));
  }
  function linea(cl, l, ruta) {
    return h("button", { class: "dt-l " + cl, type: "button", title: "Comentar esta línea",
      onclick: function () { if (window.JVCode.escribir) window.JVCode.escribir("En `" + corto(ruta) + "`, la línea `" + l.trim().slice(0, 120) + "`: "); if (!ancho.matches) cerrarHoja(); } },
      h("span", { class: "dt-signo", text: cl === "add" ? "+" : "−" }), h("span", { class: "dt-cod", text: l || " " }));
  }
  function irAlItem(id) {
    if (!ancho.matches) cerrarHoja();
    setTimeout(function () {
      var el = (window.JVCode.nodoDe && window.JVCode.nodoDe(id)) || Array.prototype.slice.call(document.querySelectorAll(".cd-log .mo")).pop();
      if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); }
    }, 260);
  }

  /* ---------- armado ---------- */
  function contenido(c) {
    var s = c.ses || {}, camb = cambios(c), mue = muestras(c), sal = salidas(c), mas = 0, menos = 0;
    camb.forEach(function (a) { mas += a.mas; menos += a.menos; });
    var tareas = (s.todos || []), hechas = tareas.filter(function (x) { return (x.estado || x.status) === "completed"; }).length;
    var ar = window.JVArchivos && window.JVArchivos.seccion ? window.JVArchivos.seccion(c) : null;
    var cuerpoSesion = h("button", { class: "btn ghost dt-cerrar", type: "button", text: "Cerrar sesión",
      onclick: function () {
        if (cerrarArmado <= Date.now()) {   // se decide en el toque, no en el render: el segundo toque tiene que cerrar de verdad
          cerrarArmado = Date.now() + 3000;
          this.textContent = "¿Cerrar la sesión?";
          var btn = this;
          setTimeout(function () { cerrarArmado = 0; if (btn && btn.parentNode) btn.textContent = "Cerrar sesión"; }, 3000);
        } else { if (window.JVCode && window.JVCode.cerrar) window.JVCode.cerrar(); }
      } });
    return [
      seccion("plan", "Plan", tareas.length ? hechas + "/" + tareas.length : "", plan(s)),
      seccion("muestras", "Muestras", mue.length ? String(mue.length) : "", listaMuestras(c, mue)),
      seccion("cambios", "Cambios", camb.length ? [h("span", { class: "dt-mas", text: "+" + mas }), h("span", { class: "dt-menos", text: "−" + menos })] : "", listaCambios(c, camb)),
      seccion("salidas", "Salidas", sal.length ? String(sal.length) : "", listaSalidas(c, sal)),
      ar ? seccion("archivos", "Archivos", ar.extra, ar.cuerpo) : null,
      seccion("contexto", "Contexto", s.ventana && s.contexto ? Math.round(s.contexto / s.ventana * 100) + " %" : "", contexto(s)),
      seccion("entorno", "Entorno", "", entorno(s)),
      !ancho.matches ? seccion("sesion", "Sesión", "", cuerpoSesion) : null
    ];
  }
  function pintar(forzar) {
    var c = charla();
    if (!c) { quitarPanel(); return; }
    var f = (c.ses ? c.ses.seq : 0) + "|" + c.items.size + "|" + c.id + "|" + (c.ses ? c.ses.relevo_auto : "");
    if (!forzar && f === firma) return;
    firma = f;
    var destino = ancho.matches ? panel : hoja && hoja.querySelector(".dt-hoja-cuerpo");
    if (destino) J.poner(destino.classList.contains("dt-panel") ? destino.querySelector(".dt-cuerpo") : destino, contenido(c));
  }
  function ponerPanel() {
    var raiz = document.getElementById("code-app");
    if (!raiz || !charla()) return;
    if (!panel) panel = h("aside", { class: "dt-panel", "aria-label": "Detalles de la sesión" },
      h("div", { class: "dt-cab" }, h("b", { text: "Detalles" }), h("button", { class: "icon-btn", type: "button", "aria-label": "Cerrar detalles", onclick: alternar }, J.icono("x"))),
      h("div", { class: "dt-cuerpo" }));
    if (panel.parentNode !== raiz) raiz.append(panel);
    if (window.JVPaneles && !panel.querySelector('[data-panel="detalles"]')) {
      window.JVPaneles.separador({
        panel: panel, lado: "left", min: 240, max: 560,
        clave: "jv_ancho_detalles", variable: "--dt-ancho",
        ariaLabel: "Ancho del panel de detalles",
      });
    }
    raiz.classList.add("con-detalles");
    firma = ""; pintar(true);
  }
  function quitarPanel() {
    if (panel && panel.parentNode) panel.parentNode.classList.remove("con-detalles"), panel.remove();
  }
  function abrirHoja() {
    if (hoja) return;
    hoja = h("div", { class: "dt-hoja", role: "dialog", "aria-modal": "true", "aria-label": "Detalles de la sesión" },
      h("div", { class: "dt-hoja-fondo", onclick: function () { J.cerrarCapa(); } }),
      h("div", { class: "dt-hoja-panel" }, h("div", { class: "dt-cab" }, h("span", { class: "dt-asa", "aria-hidden": "true" }), h("b", { text: "Detalles" }),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Cerrar", onclick: function () { J.cerrarCapa(); } }, J.icono("x"))),
        h("div", { class: "dt-hoja-cuerpo" })));
    document.body.append(hoja);
    requestAnimationFrame(function () { if (hoja) hoja.classList.add("in"); });
    firma = ""; pintar(true);
    J.abrirCapa(function () { var x = hoja; hoja = null; if (x) { x.classList.remove("in"); setTimeout(function () { x.remove(); }, 220); } });
  }
  function cerrarHoja() { if (hoja) J.cerrarCapa(); }
  function alternar() {
    if (!ancho.matches) { abrirHoja(); return; }
    abierto = !abierto;
    try { localStorage.setItem("jv_detalles", abierto ? "1" : "0"); } catch (_) { /* sin almacenamiento */ }
    if (abierto) ponerPanel(); else quitarPanel();
    var b = document.querySelector(".dt-boton"); if (b) b.setAttribute("aria-pressed", String(abierto));
  }
  function boton() {
    armar();
    var c = charla(), camb = c ? cambios(c) : [], n = camb.length;
    return h("button", { class: "icon-btn dt-boton", type: "button", "aria-label": "Detalles de la sesión", title: "Plan, cambios, salidas, contexto",
      "aria-pressed": String(abierto && ancho.matches), onclick: alternar }, J.icono("panel"), n ? h("span", { class: "dt-boton-n", text: String(n) }) : null);
  }
  // mientras hay una charla a la vista, el panel (o la hoja) se refresca solo cuando cambian los ítems
  // El reloj existe solo mientras haya charla, panel o hoja: boton() lo arma (code.js la pone en cada cabecera de charla)
  // y se corta solo cuando no queda nada que refrescar. Con la pestaña oculta no repinta.
  function tic() {
    var c = charla();
    if (!c && !panel && !hoja) { clearInterval(timer); timer = 0; return; }
    if (document.hidden) return;
    if (abierto && ancho.matches && c) { if (!panel || !panel.parentNode || panel.parentNode.id !== "code-app" || !document.getElementById("code-app").contains(panel)) ponerPanel(); else pintar(); }
    else if (panel && panel.parentNode && (!c || !ancho.matches)) quitarPanel();
    if (hoja) { pintar(); var cc = charla(); if (cc && cc.ses) { var ce = hoja.querySelector(".dt-cache"); if (ce) ce.textContent = cacheTexto(cc.ses); } }
  }
  function armar() { if (!timer) timer = setInterval(tic, 900); }
  ancho.addEventListener("change", function () { firma = ""; if (!ancho.matches) quitarPanel(); });
  window.JVDetalles = { boton: boton, alternar: alternar, cerrarHoja: cerrarHoja, cambios: function () { var c = charla(); return c ? cambios(c) : []; } };
})();
