/* Informes (INF-2c): la lista de los .md del laboratorio y el lector cómodo en el celular.
   Usa los helpers de app.js (window.JV) y los datos de md.js (window.JVMd); como el resto del
   front, todo el texto va con textContent o nodos de texto, nunca con innerHTML.
   Al cargarse sólo registra window.JVInformes: el DOM se toca recién adentro de las funciones. */
(function () {
  "use strict";

  var MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  var TI = ["h2", "h3", "h4"];   // md.js da n 1..3 y no se come la pantalla del celu
  var lista = null;        // la última lista de /api/informes, para pintarla al toque al volver
  var firma = "";          // qué lista está pintada: si no cambió, no se repinta (no se pierde el scroll)
  var rutaAct = "";        // el informe abierto ("" = la lista)
  var volverLista = false; // el dueño tocó Volver: recién ahí el informe abierto se cambia por la lista
  var pintado = "";        // el informe que está realmente en pantalla: el reintento se apoya en esto
  var enVista = false;     // lo pone ir()/salir() de app.js
  var pidiendo = false;    // hay un /api/informes en vuelo
  var gen = 0;             // invalida la respuesta que llega después de abrir otro informe o salir
  var consulta = "";       // el texto del buscador (INF-6): vive en memoria, se pierde al salir de la vista
var buscaAbierta = false; // INF-BARRA-1: el buscador se abre con la lupa en celu
  var carpetaAct = null;   // la carpeta elegida en los chips (INF-9): "" = todas, null = todavía sin sembrar
  var filtroAct = null;    // el filtro nuevo/visto/hecho: null = todavía sin sembrar
  var CLAVE_FILTRO = "inf-filtro";
  var scrollLista = null;  // la altura de la lista al abrir un informe (INF-8): se devuelve al volver
  var labActivo = null;    // estado del switch del laboratorio: null = todavía sin cargar
  var labCargado = false;  // si ya se hizo el GET del estado
  var informeVista = null; // el último informe pintado, para que A−/A+ lo repinten sin volver a pedirlo
  var rutaInforme = "";    // la ruta del informe abierto (INF-10a): con ella se piden sus imágenes
  var cacheImg = {};       // src -> data: URL (INF-10a): A−/A+ repinta el lector y no se vuelve a pedir
  var h = null, poner = null, api = null, textoError = null, ls = null, M = null, toast = null, icono = null, LT = null;

  // Se toman los helpers al entrar: así el archivo se puede cargar sin DOM ni app.js.
  function entrar() {
    var J = window.JV || {};
    h = J.h; poner = J.poner; api = J.api; textoError = J.textoError; ls = J.ls; toast = J.toast; icono = J.icono;
    M = window.JVMd || {};
    LT = (J.nucleo && J.nucleo.lista) || null;   // el marco común de las listas (app/vistas/lista.js)
    enVista = true;
    return h && poner && api ? document.getElementById("v-informes") : null;
  }
  function alVuelo() {
    var el = document.getElementById("v-informes");
    return enVista && !!el && !el.hidden;
  }

  /* ---------- El marco común y sus estados (cargando / vacío / error) ---------- */
  function marco(raiz) { return LT ? LT.marco(raiz, { titulo: "Informes", clase: "informes" }) : null; }
  function subInf(m, texto) {   // el subtítulo del marco es la cabecera "Último: hace…" (INF-12a)
    m.sub(texto || "");
    var s = m.cab.querySelector(".lt-sub"); if (s) s.classList.toggle("inf-cab-edad", !!texto);
  }
  function estado(raiz, tipo, op) {
    var m = marco(raiz);
    if (!m) { poner(raiz, [h("p", { class: "inf-estado", text: (op && (op.texto || op.titulo)) || "Cargando…" })]); return null; }
    subInf(m, "");
    if (tipo === "cargando") m.cargando(4); else if (tipo === "vacio") m.vacio(op); else m.error(op);
    return m;
  }

  /* ---------- Fechas ---------- */
  function iso(d) {
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function hoy() { return iso(new Date()); }
  function ayer() { return iso(new Date(Date.now() - 86400000)); }
  function partes(f) {
    return /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(f == null ? "" : f));
  }
  // "2026-10-26" -> "Hoy", "Ayer" o "26 oct" (con el año si no es el corriente): el título de la sección.
  function nombreDia(f) {
    if (f === hoy()) return "Hoy";
    if (f === ayer()) return "Ayer";
    var m = partes(f);
    if (!m) return String(f == null ? "" : f);
    return (+m[3]) + " " + (MESES[+m[2] - 1] || "") + (m[1] === String(new Date().getFullYear()) ? "" : " " + m[1]);
  }
  function fechaLarga(f) {
    var m = partes(f);
    if (!m) return String(f == null ? "" : f);
    return f === hoy() ? "hoy" : (+m[3]) + " " + (MESES[+m[2] - 1] || "") + " " + m[1];
  }
  // mtime (segundos epoch) -> "09:05" en la hora del dispositivo. Sin mtime no hay hora: "".
  function horaDe(mtime) {
    if (typeof mtime !== "number" || !(mtime > 0)) return "";
    var d = new Date(mtime * 1000);
    return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }

  /* ---------- La lista ---------- */
  function firmaDe(l) {
    return JSON.stringify((l || []).map(function (x) { return [x.ruta, x.titulo, x.fecha, x.primera, x.mtime, x.estado, x.nota, x.estado_inv, x.rondas, x.investigacion]; }));
  }
  function actualizarLista(ruta, estado, nota) {
    if (!lista) return;
    (lista || []).forEach(function (it) {
      if (it.ruta === ruta) {
        it.estado = estado;
        if (nota != null) it.nota = nota;
      }
    });
  }
  /* ---------- Lo no leído ---------- */
  var CLAVE = "inf-visto";   // INF-11 la lee desde el Pizarrón: no cambiar
  // null = primera vez (todavía no hay nada guardado); JSON roto = {} (todo se ve nuevo).
  function vistos() {
    // Sin `ls` (o con el almacenamiento bloqueado) `ls.get` da null: la siembra corre en cada pintado y
    // no hay puntos. Es la degradación de app.js:43; no rompe ni inventa nada.
    if (!ls) return {};
    var s = ls.get(CLAVE);
    if (s == null) return null;
    try {
      var o = JSON.parse(s);
      return o && typeof o === "object" ? o : {};
    } catch (_) { return {}; }
  }
  function guardar(o) { ls.set(CLAVE, JSON.stringify(o)); }
  function esNuevo(it, v) {
    if (it && typeof it.estado === "string") return it.estado === "nuevo";
    var vv = v || {};
    return !(typeof vv[it.ruta] === "number" && vv[it.ruta] >= (it.mtime || 0));
  }
  function marcar(it) {
    var o = {}, v = vistos() || {}, k;
    for (k in v) { if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = v[k]; }
    o[it.ruta] = it.mtime || 0;
    guardar(o);
  }
  // El contador de la pestaña: igual que el de Avisos (app.js:1533), por id.
  function badgeInfo(n) {
    var b = document.getElementById("badge-inf");
    if (!b) return;
    b.hidden = !n;
    b.textContent = n > 99 ? "99+" : String(n);
  }

  /* ---------- El buscador (INF-6) ---------- */
  // Sin acentos ni mayúsculas: "manana" tiene que encontrar "mañana".
  function normalizar(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  function coincide(it) {
    if (!consulta) return true;
    return normalizar((it.titulo || "") + " " + (it.primera || "")).indexOf(normalizar(consulta)) >= 0;
  }
  /* ---------- Las carpetas (INF-9) ---------- */
  var CLAVE_CARPETA = "inf-carpeta";
  // "Laboratorio/x.md" -> "Laboratorio"; en la raíz no hay carpeta ("").
  function carpetaDe(it) {
    var r = String((it && it.ruta) || "");
    var i = r.indexOf("/");
    return i < 0 ? "" : r.slice(0, i);
  }
  // El chip elegido filtra las dos listas: con "" no filtra nada.
  function enCarpeta(it) { return !carpetaAct || carpetaDe(it) === carpetaAct; }
  // Resuelto: hecho, o delegado ("Hacelo") o descartado ("No me sirve") — P4b.
  function resuelto(e) { return e === "hecho" || e === "encargado" || e === "descartado"; }
  function enFiltro(it) {
    if (filtroAct === "pend") return !(it && resuelto(it.estado));
    if (filtroAct === "hechos") return !!(it && resuelto(it.estado));
    return true;
  }
  /* ---------- Los fijados (INF-7) ---------- */
  var CLAVE_FIJOS = "inf-fijados";
  // Sin `ls` (o con el almacenamiento bloqueado) la lista vacía: fijar no rompe, sólo no persiste.
  function fijados() {
    if (!ls) return [];
    var s = ls.get(CLAVE_FIJOS);
    if (s == null) return [];
    try {
      var a = JSON.parse(s);
      return Array.isArray(a) ? a : [];
    } catch (_) { return []; }
  }
  function guardarFijos(a) { if (ls) ls.set(CLAVE_FIJOS, JSON.stringify(a)); }
  function alternarFijo(ruta) {
    var a = fijados(), i = a.indexOf(ruta);
    if (i >= 0) a.splice(i, 1);
    else a.push(ruta);
    guardarFijos(a);
  }
  // La lista pintada, para que la estrella se repinte sin pasarla por parámetro (pintarLista la deja acá).
  var raizVista = null, listaVista = null;
  function fila(it, nuevo, fijo) {
    var hora = horaDe(it.mtime);
    var esHecho = it && resuelto(it.estado);
    var cls = "inf-una" + (esHecho ? " inf-hecha" : (nuevo ? " inf-nueva" : ""));
    return h("div", { class: "inf-fila" },
      h("button", { class: cls, type: "button", onclick: function () { abrir(it.ruta); } },
        h("span", { class: "inf-linea" },
          esHecho ? h("span", { class: "inf-check", "aria-hidden": "true", text: "✓" }) : (nuevo ? h("span", { class: "inf-punto", "aria-hidden": "true" }) : null),
          h("b", { class: "inf-tit", text: it.titulo || it.ruta || "" }),
          it.investigacion ? h("span", { class: "inf-inv", text: it.investigacion }) : null,
          (function () {
            var e = it && it.estado_inv;
            if (e === "incompleto") return h("span", { class: "chip inf-estado-chip mal" }, h("span", { class: "dot" }), "Incompleto");
            if (e === "primera ronda") return h("span", { class: "chip inf-estado-chip mal" }, h("span", { class: "dot" }), "Primera ronda");
            return null;
          })(),
          hora ? h("span", { class: "inf-hora", text: hora }) : null),
        h("span", { class: "inf-pri", text: esHecho ? (it.nota || "") : (it.primera || "") })),
      h("button", { class: "inf-fijar" + (fijo ? " fijo" : ""), type: "button", "data-ruta": it.ruta,
        "aria-label": fijo ? "Dejar de fijar" : "Fijar", "aria-pressed": fijo ? "true" : "false",
        text: fijo ? "★" : "☆", onclick: function () { alternarFijo(it.ruta); pintarLista(raizVista, listaVista); } }));
  }
  function pintarLista(raiz, l) {
    var v = vistos();
    if (v === null) {   // primera vez: lo que ya está en la lista no es nuevo (si no, 40 puntos de golpe)
      v = {};
      l.forEach(function (it) { v[it.ruta] = it.mtime || 0; });
      guardar(v);
    }
    // Server dice visto/hecho: si el caché local no lo tiene, lo actualizamos (el Pizarrón lee inf-visto).
    (l || []).forEach(function (it) {
      if (typeof it.estado !== "string") return;
      if (it.estado !== "visto" && it.estado !== "hecho" && it.estado !== "encargado" && it.estado !== "descartado") return;
      if (typeof v[it.ruta] === "number" && v[it.ruta] >= (it.mtime || 0)) return;
      v[it.ruta] = it.mtime || 0;
      guardar(v);
    });
    if (!l.length) {
      estado(raiz, "vacio", { titulo: "Todavía no hay informes", texto: "Cuando un agente o el laboratorio termine uno, aparece acá." });
      badgeInfo(0);
      return;
    }
    // Nuevos por día, de una pasada: el título de la sección los muestra al lado.
    var cuentas = {}, total = 0;
    l.forEach(function (it) {
      if (!esNuevo(it, v)) return;
      var f = String(it.fecha || "");
      cuentas[f] = (cuentas[f] || 0) + 1;
      total++;
    });
    // Seccionada por día: un título por fecha ("Hoy", "Ayer", "24 oct") y las filas sin repetirla.
    // Sale de `visibles` (los filtros del buscador y de la carpeta), no de la lista entera.
    // INF-9: la carpeta elegida ("" = todas). Se siembra la primera vez que se pinta, como vistos().
    if (carpetaAct === null) {
      var guardada = ls ? ls.get(CLAVE_CARPETA) : null;
      carpetaAct = typeof guardada === "string" ? guardada : "";
    }
    if (filtroAct === null) {
      var fGuardada = ls ? ls.get(CLAVE_FILTRO) : null;
      filtroAct = (fGuardada === "pend" || fGuardada === "hechos" || fGuardada === "todos") ? fGuardada : "todos";
    }
    // Las carpetas de la lista, únicas y ordenadas: la raíz ("") no tiene chip.
    var carpetas = [];
    l.forEach(function (it) {
      var c = carpetaDe(it);
      if (c && carpetas.indexOf(c) < 0) carpetas.push(c);
    });
    carpetas.sort(function (a, b) { return a.localeCompare(b); });
    if (carpetaAct && carpetas.indexOf(carpetaAct) < 0) carpetaAct = "";   // ya no está: vuelven todas
    var visibles = (l || []).filter(function (it) { return coincide(it) && enCarpeta(it) && enFiltro(it); });
    var nodos = [], barras = [], dia = null;
    // INF-12a: la cabecera dice hace cuánto fue el último informe. Se calcula sobre `l` entera:
    // los filtros de búsqueda y carpeta no cambian la edad del más nuevo. El mtime más grande de la
    // lista (no el primero ni el último del array): un informe sin mtime numérico se ignora.
    function haceCuanto(seg) {
      if (seg < 60) return "recien";
      if (seg < 3600) return "hace " + Math.max(1, Math.floor(seg / 60)) + " min";
      if (seg < 86400) return "hace " + Math.max(1, Math.floor(seg / 3600)) + " h";
      return "hace " + Math.floor(seg / 86400) + " d";
    }
    var mtimeMax = 0;
    l.forEach(function (it) {
      var m = it && it.mtime;
      if (typeof m === "number" && m > mtimeMax) mtimeMax = m;
    });
    var cab = mtimeMax > 0 ? "Último: " + haceCuanto(Math.floor(Date.now() / 1000) - mtimeMax) : "";
    raizVista = raiz;
    listaVista = l;
    // Los fijados van arriba de todo, en el orden en que se fijaron y sólo si pasan los filtros.
    var fij = fijados(), porRuta = {}, fijadosVis = [], esFijo = {};
    l.forEach(function (it) { porRuta[it.ruta] = it; });
    fij.forEach(function (r) {
      var it = porRuta[r];
      if (!it || !coincide(it) || !enCarpeta(it) || !enFiltro(it)) return;
      if (resuelto(it.estado)) return;   // los resueltos salen de Fijados
      fijadosVis.push(it);
      esFijo[it.ruta] = true;
    });
    if (fijadosVis.length) {
      nodos.push(h("h2", { class: "inf-grupo", text: "Fijados" }));
      fijadosVis.forEach(function (it) { nodos.push(fila(it, esNuevo(it, v), true)); });
    }
    visibles.forEach(function (it) {
      if (esFijo[it.ruta]) return;   // ya está en Fijados: no se duplica
      if (resuelto(it.estado)) return;   // los resueltos van al final
      var f = String(it.fecha || "");
      if (f !== dia) {
        dia = f;
        var c = cuentas[f] || 0;
        nodos.push(h("h2", { class: "inf-grupo", text: nombreDia(f) },
          c > 0 ? h("span", { class: "inf-cuenta", text: c === 1 ? "1 nuevo" : c + " nuevos" }) : null));
      }
      nodos.push(fila(it, esNuevo(it, v)));
    });
    // Hechos al fondo, bajo su propio título.
    var hechosVis = (l || []).filter(function (it) { return it && resuelto(it.estado) && coincide(it) && enCarpeta(it) && enFiltro(it); });
    if (hechosVis.length) {
      nodos.push(h("h2", { class: "inf-grupo", text: "Hechos" }));
      hechosVis.forEach(function (it) { nodos.push(fila(it, esNuevo(it, v), fij.indexOf(it.ruta) >= 0)); });
    }
    var hayAlgo = (fijadosVis.length || visibles.some(function(it){return !resuelto(it.estado);}) || hechosVis.length);
    if (!hayAlgo) nodos = [h("p", { class: "inf-estado inf-sin-resultados", text: "Sin resultados" })];
    // La barra va siempre, aunque no haya resultados: si no, no se puede borrar la búsqueda.
    barras.unshift(h("div", { class: "inf-barra" },
      h("div", { class: "inf-busca-fila" + (buscaAbierta || consulta ? " abierta" : "") },
        h("input", { class: "inf-busca", id: "inf-busca", type: "search", placeholder: "Buscar", value: consulta,
          oninput: function (e) {
            consulta = (e && e.target ? e.target.value : "");
            pintarLista(raiz, l);
            // El input se rearma en el repintado: se devuelve el foco y el cursor al final.
            var el = document.getElementById("inf-busca");
            if (el && typeof el.focus === "function") {
              el.focus();
              if (el.setSelectionRange) el.setSelectionRange(el.value.length, el.value.length);
            }
          },
          onkeydown: function (e) {
            if (e && e.key === "Escape" && !(e.target && e.target.value)) {
              consulta = "";
              buscaAbierta = false;
              pintarLista(raiz, l);
              devolverFoco();   // el input se va con el repintado: el foco vuelve a la lupa
            }
          },
          onsearch: function (e) {
            if (!(e && e.target && e.target.value)) {
              consulta = "";
              buscaAbierta = false;
              pintarLista(raiz, l);
              devolverFoco();
            }
          } }))));
    // INF-9: los chips de carpeta van arriba de todo y sólo si hay más de una (con una sola, la
    // pantalla queda igual que siempre). El chip elegido se acuerda en `ls`.
    if (carpetas.length > 1) {
      barras.unshift(h("div", { class: "inf-chips" },
        [""].concat(carpetas).map(function (c) {
          return h("button", { class: "inf-carpeta" + (c === carpetaAct ? " sel" : ""), type: "button",
            "data-carpeta": c, text: c || "Todas",
            onclick: function () { carpetaAct = c; if (ls) ls.set(CLAVE_CARPETA, c); pintarLista(raiz, l); } });
        })));
    }
    // Filtro Pendientes / Hechos / Todos (INF-HECHO-b).
    barras.unshift(h("div", { class: "inf-chips" },
      (["pend", "hechos", "todos"].map(function (f) {
        var txt = f === "pend" ? "Pendientes" : (f === "hechos" ? "Hechos" : "Todos");
        return h("button", { class: "inf-filtro" + (f === filtroAct ? " sel" : ""), type: "button",
          "data-filtro": f, text: txt,
          onclick: function () { filtroAct = f; if (ls) ls.set(CLAVE_FILTRO, f); pintarLista(raiz, l); } });
      })).concat([
        h("button", { class: "icon-btn inf-lupa", type: "button", "aria-label": "Buscar", onclick: function () {
          buscaAbierta = true;
          pintarLista(raiz, l);
          var el = document.getElementById("inf-busca");
          if (el && typeof el.focus === "function") el.focus();
        } }, icono ? icono("buscar") : null),
        h("button", { class: "icon-btn inf-mas-opt", type: "button", "aria-label": "Más opciones", onclick: function () {
          var v = vistos();
          var nuevas = (l || []).filter(function (it) { return esNuevo(it, v); }).length;
          var filas = [
            [labActivo === null ? "Laboratorio: …" : (labActivo ? "Laboratorio activado" : "Laboratorio parado"), "Corre de noche solo", toggleLab],
            ["Marcar leídos", nuevas ? (nuevas + " sin leer") : null, function () { marcarTodoLeido(l); }]
          ];
          hoja("Más opciones", filas);
        } }, h("span", { class: "inf-mas-punto" + (labActivo === false ? " warn" : "") }), "⋯")
      ])));
    // INF-12a: la edad del último va de subtítulo del marco, arriba de todo. PC: las filas de cada día en dos columnas (.inf-grid)
    var m = marco(raiz), cuerpoLista = h("div", { class: "inf-grid" }, nodos);
    if (m) { subInf(m, cab); m.contenido(barras.concat([cuerpoLista])); }
    else poner(raiz, barras.concat([cuerpoLista]));
    badgeInfo(total);   // el contador cuenta toda la lista: filtrar no cambia lo que está sin leer
    // INF-8: la lista vuelve a la altura de antes; se limpia para que fijar/buscar/marcar no salten.
    if (scrollLista !== null) { raiz.scrollTop = scrollLista; scrollLista = null; }
  }
  function devolverFoco() {   // en PC la lupa está oculta: enfoca el buscador, que sigue a la vista
    var b = document.querySelector(".inf-lupa");
    if (b && b.offsetParent !== null && typeof b.focus === "function") { b.focus(); return; }
    var c = document.getElementById("inf-busca");
    if (c && typeof c.focus === "function") c.focus();
  }
  // Marcar leídos (INF-HECHO-b): lo llama la hoja "⋯" y también `inf16_check` por `JVInformes`.
  function marcarTodoLeido(l) {
    l = l || listaVista || [];
    var ns = (l || []).filter(function (it) { return esNuevo(it, vistos()); }).map(function (it) { return it.ruta; });
    if (ns.length) {
      api("/api/informe/estado", { method: "POST", body: { rutas: ns, estado: "visto" } }).then(function (resp) {
        if (resp && resp.estados) {
          Object.keys(resp.estados).forEach(function (r) { actualizarLista(r, resp.estados[r].estado, resp.estados[r].nota); });
        } else {
          ns.forEach(function (r) { actualizarLista(r, "visto", ""); });
        }
      }).catch(function () { /* no rompe */ });
    }
    l.forEach(function (it) { if (esNuevo(it, vistos())) it.estado = "visto"; });
    l.forEach(marcar);
    if (raizVista && l) pintarLista(raizVista, l);
  }
  function hoja(titulo, filas) {
    var J = window.JV || {};
    var fondo = h("div", { class: "ctx-fondo" });
    var menu = h("div", { class: "ctx-menu cd-hoja" }, h("p", { class: "ctx-q", text: titulo }));   // cd-hoja: hoja de abajo (app.css:714)
    var roleMenu = h("div", { role: "menu" });
    (filas || []).forEach(function (o) {
      if (typeof o === "string") { roleMenu.append(h("p", { class: "ctx-q", text: o })); return; }
      roleMenu.append(h("button", { class: "ctx-it", type: "button", role: "menuitem", onclick: function () {
        if (!o[2]) { if (J.cerrarCapa) J.cerrarCapa(); return; }
        var fired = false;
        var listener = function () { if (fired) return; fired = true; window.removeEventListener("popstate", listener); try { o[2](); } catch (_) { /* no rompe */ } };
        window.addEventListener("popstate", listener);
        if (J.cerrarCapa) J.cerrarCapa();
      } }, h("span", { class: "cd-hoja-txt" }, h("span", { text: o[0] }), o[1] ? h("small", { text: o[1] }) : null)));
    });
    menu.append(roleMenu);
    var c = h("div", { class: "ctx", role: "dialog", "aria-label": titulo }, fondo, menu);
    if (J.cerrarCapa) fondo.addEventListener("click", J.cerrarCapa);
    document.body.append(c);
    requestAnimationFrame(function () { c.classList.add("in"); });
    if (J.abrirCapa) J.abrirCapa(function () { c.remove(); });
  }
  function pintarFalla(raiz, e, fn) {
    var m = estado(raiz, "error", { texto: textoError(e, "No se pudieron abrir los informes."), alAccion: fn });
    if (!m) poner(raiz, [h("p", { class: "inf-estado", text: textoError(e, "No se pudieron abrir los informes.") }), h("button", { class: "btn ghost small inf-reintentar", type: "button", text: "Reintentar", onclick: fn })]);
  }

  /* ---------- Copiar y compartir (INF-5) ---------- */
  function avisar(txt) {
    var t = toast || (window.JV && window.JV.toast);
    if (t) t(txt);
  }
  function copiar(texto) {
    function respaldo() {
      if (typeof document.execCommand !== "function") { avisar("No se pudo copiar"); return; }
      var ta = document.createElement("textarea");
      var cuerpo = document.body;
      ta.value = texto;
      if (cuerpo) cuerpo.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      if (cuerpo) cuerpo.removeChild(ta);
      avisar(ok ? "Copiado" : "No se pudo copiar");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(function () { avisar("Copiado"); }, respaldo);
    } else {
      respaldo();
    }
  }
  function compartir(d) {
    navigator.share({ title: d.titulo || d.ruta || "Informe", text: d.texto || "" }).catch(function () {});
  }

  /* ---------- El lector ---------- */
  function texto(f) {
    var trozos = M.inline ? M.inline(f) : [{ t: "t", texto: f }];
    return (trozos || []).map(function (x) {
      if (!x) return null;
      if (x.t === "b") return h("strong", null, x.texto);
      if (x.t === "code") return h("code", null, x.texto);
      return document.createTextNode(x.texto == null ? "" : x.texto);
    });
  }
  function tabla(b) {
    var cabeza = h("thead", null, h("tr", null, (b.encabezado || []).map(function (c) { return h("th", null, texto(c)); })));
    var filas = (b.filas || []).map(function (f) {
      return h("tr", null, (f || []).map(function (c) { return h("td", null, texto(c)); }));
    });
    return h("div", { class: "inf-tabla" }, h("table", null, cabeza, h("tbody", null, filas)));
  }
  // Un bloque de md.js -> un nodo. El nivel 0 de las listas va sin clase.
  function bloque(b) {
    if (!b) return null;
    if (b.t === "h") return h(TI[Math.max(1, Math.min(3, b.n || 1)) - 1], null, texto(b.texto));
    if (b.t === "p") return h("p", null, texto(b.texto));
    if (b.t === "ul" || b.t === "ol") {
      return h(b.t, null, (b.items || []).map(function (it) {
        var li = h("li", null, texto(it.texto));
        if (it.nivel) li.className = "inf-n" + it.nivel;
        return li;
      }));
    }
    if (b.t === "code") return window.JVCodigo ? window.JVCodigo.bloque(b.texto == null ? "" : b.texto, b.lang || b.lenguaje || "", {})   // con Copiar
      : h("pre", { class: "inf-codigo" }, h("code", { text: b.texto == null ? "" : b.texto }));
    if (b.t === "tabla") return tabla(b);
    if (b.t === "hr") return h("hr");
    if (b.t === "cita") return h("blockquote", null, texto(b.texto));
    if (b.t === "img") {
      var im = h("img", { class: "inf-img", alt: b.alt || "", loading: "lazy" });
      cargarImagen(im, b.src);
      return im;
    }
    return null;
  }
  // INF-10a: la imagen viaja en base64 (el server sólo sirve lo que está dentro de Informes).
  function cargarImagen(im, src) {
    if (!api || !src) return;
    var clave = rutaInforme + "|" + src;
    if (cacheImg[clave]) { im.src = cacheImg[clave]; return; }
    api("/api/informe/asset?ruta=" + encodeURIComponent(rutaInforme) + "&src=" + encodeURIComponent(src))
      .then(function (r) {
        if (!r || !r.b64) throw new Error("sin imagen");
        cacheImg[clave] = "data:" + (r.mime || "image/png") + ";base64," + r.b64;
        im.src = cacheImg[clave];
      })["catch"](function () {
        im.className = "inf-img inf-img-falla";
        // El DOM falso de los checks no tiene atributos: se anota también la propiedad que lee su `buscar()`.
        if (!im.setAttribute) im.class = im.className;
        im.alt = (im.alt ? im.alt + ": " : "") + "no se pudo mostrar la imagen";
      });
  }
  /* ---------- El tamaño de letra (INF-8) ---------- */
  var CLAVE_LETRA = "inf-letra";
  // Sin `ls` (o con el almacenamiento bloqueado) queda el tamaño de siempre: leer no se rompe.
  function letra() {
    var n = parseFloat(ls && ls.get(CLAVE_LETRA));
    if (!isFinite(n)) n = 15.5;
    return Math.min(22, Math.max(14, n));
  }
  function guardarLetra(px) { if (ls) ls.set(CLAVE_LETRA, String(px)); }
  function cambiarLetra(delta) {
    var px = Math.min(22, Math.max(14, letra() + delta));
    guardarLetra(px);
    if (informeVista) pintarInforme(informeVista.raiz, informeVista.d);   // repinta con lo último pintado
  }
  function pintarInforme(raiz, d) {
    var prev = (informeVista && informeVista.d === d) ? informeVista : null;
    var notaActiva = prev ? !!prev.notaActiva : false;
    var notaValor = prev ? (prev.notaValor || "") : "";
    informeVista = { raiz: raiz, d: d, notaActiva: notaActiva, notaValor: notaValor };
    rutaInforme = String(d.ruta || "");   // INF-10a: las imágenes se piden con la ruta de este informe
    var cuerpo = h("article", { class: "inf-texto", style: "font-size:" + letra() + "px" });
    poner(cuerpo, (M.bloques ? M.bloques(d.texto) : []).map(bloque));
    var hora = horaDe(d.mtime);
    var rutaReal = String(d.ruta || "");
    var esHecho = d && resuelto(d.estado);
    function marcar(estado, aviso) {
      api("/api/informe/estado", { method: "POST", body: { rutas: [rutaReal], estado: estado, nota: (informeVista && informeVista.notaActiva ? informeVista.notaValor : "") || "" } }).then(function (resp) {
        var e = (resp && resp.estados && resp.estados[rutaReal]) || { estado: estado, nota: "" };
        d.estado = e.estado; d.nota = e.nota;
        actualizarLista(rutaReal, e.estado, e.nota);
        if (informeVista) { informeVista.notaActiva = false; informeVista.notaValor = ""; }
        pintarInforme(raiz, d);
        toast(aviso);
      }).catch(function (err) { toast(textoError(err, "No se pudo anotar.")); });
    }
    var acciones = h("div", { class: "inf-acciones" },
      h("button", { class: "btn ghost small inf-menos", type: "button", text: "A−", onclick: function () { cambiarLetra(-1); } }),
      h("button", { class: "btn ghost small inf-mas", type: "button", text: "A+", onclick: function () { cambiarLetra(1); } }),
      h("button", { class: "btn ghost small inf-copiar", type: "button", text: "Copiar", onclick: function () { copiar(d.texto || ""); } }),
      typeof navigator.share === "function"
        ? h("button", { class: "btn ghost small inf-compartir", type: "button", text: "Compartir", onclick: function () { compartir(d); } })
        : null,
      !esHecho ? h("button", { class: "btn ghost small inf-hice", type: "button", text: "Ya lo hice", onclick: function () {
          if (informeVista) informeVista.notaActiva = true;
          pintarInforme(raiz, d);
        } }) : null,
      !esHecho ? h("button", { class: "btn ghost small inf-hacelo", type: "button", text: "Hacelo", onclick: function () { marcar("encargado", "Anotado en pendientes"); } }) : null,
      !esHecho ? h("button", { class: "btn ghost small inf-nosirve", type: "button", text: "No me sirve", onclick: function () { marcar("descartado", "Anotado: no sirvió"); } }) : null);
    var extras = [];
    if (!esHecho) {
      if (notaActiva) {
        var ta = h("textarea", { class: "inf-nota", placeholder: "Nota (opcional)" });
        ta.value = notaValor;
        ta.addEventListener("input", function () { if (informeVista) informeVista.notaValor = ta.value; });
        extras.push(ta);
        extras.push(h("button", { class: "btn ghost small inf-guardar", type: "button", text: "Guardar", onclick: function () {
          api("/api/informe/estado", { method: "POST", body: { rutas: [rutaReal], estado: "hecho", nota: ta.value } }).then(function (resp) {
            var e = (resp && resp.estados && resp.estados[rutaReal]) || { estado: "hecho", nota: ta.value };
            d.estado = e.estado; d.nota = e.nota;
            actualizarLista(rutaReal, e.estado, e.nota);
            if (informeVista) { informeVista.notaActiva = false; informeVista.notaValor = ""; }
            pintarInforme(raiz, d);
            toast("Marcado como hecho");
          }).catch(function (err) { toast(textoError(err, "No se pudo marcar.")); });
        } }));
      }
    } else {
      extras.push(h("p", { class: "inf-hecho-nota", text: "✓ Hecho" + (d.nota ? " " + d.nota : "") }));
      extras.push(h("button", { class: "btn ghost small inf-deshacer", type: "button", text: "Deshacer", onclick: function () {
        api("/api/informe/estado", { method: "POST", body: { rutas: [rutaReal], estado: "visto" } }).then(function (resp) {
          var e = (resp && resp.estados && resp.estados[rutaReal]) || { estado: "visto", nota: d.nota };
          d.estado = e.estado; d.nota = e.nota;
          actualizarLista(rutaReal, e.estado, e.nota);
          if (informeVista) { informeVista.notaActiva = false; informeVista.notaValor = ""; }
          pintarInforme(raiz, d);
        }).catch(function (err) { toast(textoError(err, "No se pudo deshacer.")); });
      } }));
    }
    var nodos = [
      h("button", { class: "btn ghost small inf-volver", type: "button", text: "Volver", onclick: volver }),
      acciones
    ];
    extras.forEach(function (x) { nodos.push(x); });
    nodos.push(h("h1", { class: "inf-titulo", text: d.titulo || d.ruta || "Informe" }));
    nodos.push(h("p", { class: "inf-meta", text: fechaLarga(d.fecha) + (hora ? " · " + hora : "") }));
    nodos.push(cuerpo);
    poner(raiz, [h("div", { class: "lt lt-informes lt-lector" }, nodos)]);
  }
  function volver() {
    volverLista = true;
    if (location.hash === "#informes") abrir("");   // sin cambio de hash no hay evento: se pinta a mano
    else if (window.JV && window.JV.volverA) window.JV.volverA("#informes");   // al origen real (la lista, el Pizarrón…) sin apilar
    else location.hash = "#informes";
  }

  /* ---------- Lo que usa el router ---------- */
  function cargarLab() {
    api("/api/laboratorio/activo").then(function (d) {
      labActivo = d && typeof d === "object" ? d.activo : false;
      labCargado = true;
      if (raizVista && listaVista) pintarLista(raizVista, listaVista);   // repinta para mostrar el switch
    }).catch(function () { labActivo = false; labCargado = true; });
  }
  function toggleLab() {
    var activo = labActivo === null ? true : !labActivo;
    api("/api/laboratorio/activo", { method: "POST", body: { activo: activo } }).then(function (d) {
      labActivo = d && typeof d === "object" ? d.activo : activo;
      toast("Laboratorio " + (labActivo ? "activado" : "parado"));
      if (raizVista && listaVista) pintarLista(raizVista, listaVista);
    }).catch(function (e) { toast(textoError(e, "No se pudo cambiar el laboratorio.")); });
  }
  function mostrar() {
    var volvio = !enVista;             // veníamos de otra sección: el informe abierto sigue en pantalla
    var raiz = entrar();
    if (!raiz) return;
    if (!labCargado) cargarLab();
    var enDetalle = /^#informes\/.+/.test(location.hash);   // viene el abrir() de alHash enseguida
    if (!enDetalle && (!rutaAct || !volvio)) {
      rutaAct = "";
      gen++;                             // un abrir() en vuelo ya no pinta: la lista manda
      if (lista) pintarLista(raiz, lista);
      else if (!pidiendo) estado(raiz, "cargando");
    }
    if (pidiendo) return;
    pidiendo = true;
    api("/api/informes").then(function (d) {
      pidiendo = false;
      if (!alVuelo()) return;
      var l = d && Array.isArray(d.informes) ? d.informes : [];
      var f = firmaDe(l);
      if (f === firma) return;          // no cambió: no se repinta
      firma = f; lista = l;
      if (!rutaAct) pintarLista(raiz, l);   // si mientras tanto se abrió un informe, no se lo pisa
    }).catch(function (e) {
      pidiendo = false;
      if (!alVuelo() || rutaAct) return;
      if (!lista) pintarFalla(raiz, e, mostrar);   // con la lista en memoria, un refresco fallido no borra lo que se ve
    });
  }

  function abrir(ruta) {
    var raiz = entrar();
    if (!raiz) return;
    ruta = ruta || "";
    if (!ruta) {                       // sólo la lista: si veníamos de un informe, se vuelve
      if (!rutaAct) return;
      if (!volverLista) return;          // el informe sigue abierto: no se toca
      volverLista = false;
      rutaAct = ""; pintado = ""; gen++;
      mostrar();
      return;
    }
    var hash = "#informes/" + encodeURIComponent(ruta);
    if (rutaAct === ruta && pintado === ruta && location.hash === hash) return;   // ya está pintado (lo reusa el router)
    rutaAct = ruta;
    var mio = ++gen;
    scrollLista = raiz.scrollTop;      // INF-8: al volver, la lista queda donde estaba
    estado(raiz, "cargando");
    api("/api/informe?ruta=" + encodeURIComponent(ruta)).then(function (d) {
      if (mio !== gen || !alVuelo()) return;
      if (location.hash !== hash) location.hash = hash;   // el "atrás" del celu vuelve a la lista
      pintarInforme(raiz, d || {});
      raiz.scrollTop = 0;                                 // el informe abre desde arriba
      // Abrirlo cuenta como leído, salvo en el primer contacto: si todavía no hay "visto" guardado
      // (vistos() === null) la siembra la hace pintarLista; escribir acá mataría el centinela y al
      // volver la lista vieja entera aparecería como nueva.
      var rutaReal = (d && d.ruta) || ruta;
      if (vistos() !== null) marcar({ ruta: rutaReal, mtime: d && d.mtime });
      if (d && d.estado === "nuevo") {
        d.estado = "visto";
        actualizarLista(rutaReal, "visto", d.nota);
        api("/api/informe/estado", { method: "POST", body: { rutas: [rutaReal], estado: "visto" } }).then(function (resp) {
          if (resp && resp.estados && resp.estados[rutaReal]) {
            var e = resp.estados[rutaReal];
            d.estado = e.estado;
            d.nota = e.nota;
            actualizarLista(rutaReal, e.estado, e.nota);
          }
        }).catch(function () { /* no rompe */ });
      }
      pintado = ruta;                                     // recién acá el reintento deja de pedir
    }).catch(function (e) {
      if (mio !== gen || !alVuelo()) return;
      var volverBtn = h("button", { class: "btn ghost small inf-volver", type: "button", text: "Volver", onclick: volver });
      var m = estado(raiz, "error", { texto: textoError(e, "No se pudo abrir el informe."), alAccion: function () { abrir(ruta); } });
      if (m) m.cuerpo.append(h("div", { class: "lt-estado-pie" }, volverBtn));
      else poner(raiz, [h("p", { class: "inf-estado", text: textoError(e, "No se pudo abrir el informe.") }), volverBtn]);
    });
  }

  function salir() {
    enVista = false;
    gen++;   // una respuesta que llegue tarde no pinta si #v-informes está hidden
  }

  window.JVInformes = { mostrar: mostrar, salir: salir, abrir: abrir, marcarTodoLeido: marcarTodoLeido };
})();
