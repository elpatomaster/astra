/* Explorador de archivos del panel Detalles (FS-2): la sección "Archivos" de la charla.
   El backend es el puente (code_puente.py) por /api/code/fs_* (ver app/CONTRATO.md).
   Un solo nodo por modo (PC y celu): el cuerpo se reusa y se vuelve a colgar en cada render del
   panel, así la navegación no se pierde. Si cambia la máquina o la charla, vuelve al nivel 0.
   Todo con los helpers de app.js (J.h, J.api, J.poner, J.icono, J.toast, J.armar): nada de
   prompt/confirm (el celu no los tiene y el check no los puede manejar). */
(function () {
  "use strict";
  if (!window.JV) return;
  var J = window.JV, h = J.h;
  var ancho = window.matchMedia("(min-width: 1180px)");   // el mismo corte que el panel Detalles
  var modos = {};   // "pc"/"celu" -> estado (nodo + lo que se está mirando)

  function corto(r) { return String(r || "").replace(/^\/home\/[^/]+/, "~"); }
  function peso(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + " B";
    if (n < 1048576) return (n / 1024).toFixed(1).replace(".", ",") + " kB";
    return (n / 1048576).toFixed(1).replace(".", ",") + " MB";
  }
  function hijo(e, nombre) {   // la ruta de una entrada: la carpeta actual + el nombre, con su separador
    if (window.Rutas && window.Rutas.rutaHija) return window.Rutas.rutaHija(e.ruta, nombre, e.sep || "/");
    return e.ruta ? e.ruta + (e.sep || "/") + nombre : String(nombre || "");
  }
  function descarga(e, ruta) {
    return "/api/code/fs_bajar?maquina=" + encodeURIComponent(e.maquina) + "&ruta=" + encodeURIComponent(ruta);
  }

  function bajar(e, ruta, nombre) {   // pide con fetch: un error del server se avisa, no se guarda como si fuera el archivo
    fetch(descarga(e, ruta), { credentials: "same-origin" }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (d) {
        var err = new Error(d.texto || "No pude bajar " + nombre + " (error " + r.status + ")."); err.aviso = true; throw err;
      });
      return r.blob().then(function (blob) {
        var m = /filename\*=UTF-8''([^;]+)/i.exec(r.headers.get("Content-Disposition") || ""), n = nombre;
        try { if (m) n = decodeURIComponent(m[1]); } catch (_) { /* queda el nombre de la lista */ }
        var url = URL.createObjectURL(blob), a = h("a", { href: url, download: n });
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
      });
    }).catch(function (err) { fallo(e, err && err.aviso ? err.message : "No hay conexión con Astra."); });
  }

  /* ---------- el nodo (uno por modo) ---------- */
  function crear(modo) {   // modo "carpetas": el selector de carpeta de la sesión nueva (solo carpetas, sin subir ni bajar)
    var e = { modo: modo || "todo", ro: !!document.querySelector("#app.vision"), maquina: "", sesId: "", cwd: "", movido: false, ruta: "", padre: null, sep: "/", entradas: [], hayMas: false,
              cargando: false, error: "", gen: 0, form: null, q: "", hist: [], fut: [] };
    e.nodo = h("div", { class: "ar-cuerpo" });
    e.camino = h("span", { class: "ar-ruta" });   // el texto de la ruta (e.ruta es la ruta entera)
    e.nueva = h("button", { class: "ar-nueva btn ghost small", type: "button", text: "Nueva carpeta",
      onclick: function () { abrirForm(e, null); } });
    e.nuevoArch = h("button", { class: "ar-nuevo-arch btn ghost small", type: "button", text: "Archivo nuevo", title: "Crear un archivo de texto en esta carpeta y editarlo",
      onclick: function () { abrirForm(e, null, true); } });
    if (e.modo === "carpetas" || e.ro) e.nuevoArch.hidden = true;
    e.input = h("input", { class: "ar-arch oculto", type: "file" });
    e.subir = h("label", { class: "ar-subir btn ghost small", title: "Subir un archivo a esta carpeta" }, "Subir", e.input);
    if (e.modo === "carpetas") { e.nueva.textContent = "Carpeta nueva"; if (e.ro) e.nueva.hidden = true; }
    e.arriba = h("button", { class: "ar-arriba", type: "button", title: "Subir un nivel", "aria-label": "Subir un nivel",
      onclick: function () { if (e.padre != null) navegar(e, e.padre); else if (e.ruta) navegar(e, ""); } }, J.icono("subir"));
    e.atras = h("button", { class: "ar-atras", type: "button", title: "Atrás", "aria-label": "Volver atrás",
      onclick: function () { volver(e, -1); } }, J.icono("izq"));
    e.adelante = h("button", { class: "ar-adelante", type: "button", title: "Adelante", "aria-label": "Ir adelante",
      onclick: function () { volver(e, 1); } }, J.icono("der"));
    e.lupa = h("span", { class: "ar-lupa", "aria-hidden": "true" }, J.icono("buscar"));
    e.busca = h("input", { class: "ar-busca", type: "search", placeholder: e.modo === "carpetas" ? "Buscar carpeta…" : "Buscar…", "aria-label": e.modo === "carpetas" ? "Buscar carpeta en esta carpeta" : "Buscar en esta carpeta" });
    e.busca.addEventListener("input", function () { e.q = e.busca.value; pintar(e); });
    e.busca.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && e.q) { ev.stopPropagation(); e.q = ""; e.busca.value = ""; pintar(e); }   // con texto, Escape solo lo borra (no cierra la hoja)
      else if (ev.key === "Escape" && e.modo !== "carpetas") { e.q = ""; e.busca.value = ""; pintar(e); }
    });
    e.nav = h("div", { class: "ar-nav" }, e.arriba, e.atras, e.adelante,
      h("div", { class: "ar-busca-caja" }, e.lupa, e.busca));
    e.barra = h("div", { class: "ar-barra" },
      h("div", { class: "ar-topo" }, e.camino),
      h("div", { class: "ar-acciones" }, e.nueva, e.modo === "carpetas" ? null : e.nuevoArch, e.modo === "carpetas" ? null : e.subir),
      e.nav);
    e.forms = h("div", { class: "ar-forms" });
    e.lista = h("div", { class: "ar-lista" });
    e.info = h("div", { class: "ar-info" });
    e.nodo.append(e.barra, e.forms, e.lista, e.info);
    if (e.modo === "carpetas") { e.nodo.classList.add("ar-sel"); e.nodo.addEventListener("keydown", function (ev) { teclaSel(e, ev); }); }
    e.input.addEventListener("change", function () { subir(e); });
    return e;
  }

  /* ---------- la búsqueda y el histórico ---------- */
  function norm(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
  function visibles(e) {   // lo que se ve en la carpeta abierta con la búsqueda puesta
    var q = norm(e.q), todas = e.modo === "carpetas" ? e.entradas.filter(function (x) { return x.t === "d"; }) : e.entradas;   // en el selector, ni archivos ni links
    if (!q) return todas;
    return todas.filter(function (x) { return norm(x.n).indexOf(q) >= 0; });
  }
  function navegar(e, ruta) {   // abrir otra carpeta: apila el estado actual en el histórico
    e.hist.push({ ruta: e.ruta, q: e.q });
    e.fut.length = 0;
    e.q = "";
    e.busca.value = "";
    e.movido = true;
    cargar(e, ruta);
  }
  function volver(e, paso) {   // atrás/adelante: restauran carpeta y búsqueda sin apilar
    var pila = paso < 0 ? e.hist : e.fut, otra = paso < 0 ? e.fut : e.hist;
    if (!pila.length) return;
    var v = pila.pop();
    otra.push({ ruta: e.ruta, q: e.q });
    e.movido = true;
    e.q = v.q || "";
    e.busca.value = e.q;
    cargar(e, v.ruta);
  }
  function extra(e) {   // lo que muestra la cabecera de la sección (la pinta detalles.js)
    var n = e.modo === "carpetas" ? e.entradas.filter(function (x) { return x.t === "d"; }).length : e.entradas.length;
    if (!e.q) return n ? String(n) : null;
    return visibles(e).length + "/" + n;
  }
  function marcarExtra(e) {   // el contador de la cabecera: detalles.js solo repinta cuando cambian los ítems de la
    var sec = e.nodo.parentNode && e.nodo.parentNode.closest ? e.nodo.parentNode.closest(".dt-sec") : null;   // charla, así
    if (!sec) return;         // el contador se actualiza acá, al vuelo, para que se vea al buscar
    var txt = extra(e), cab = sec.querySelector(".dt-sec-cab"), ex = sec.querySelector(".dt-extra");
    if (!ex) {
      if (!txt || !cab) return;
      ex = h("span", { class: "dt-extra" });
      cab.insertBefore(ex, cab.lastChild);   // el contador va antes del chevron
    }
    ex.textContent = txt || "";
  }

  /* ---------- pintar ---------- */
  function pintar(e) {
    e.arriba.disabled = e.padre == null && !e.ruta;   // en la raíz de la sesión, "arriba" lleva al nivel 0 (las carpetas habilitadas)
    e.atras.disabled = !e.hist.length;               // sin historial no hay a dónde volver
    e.adelante.disabled = !e.fut.length;
    e.camino.textContent = corto(e.ruta || "");
    e.camino.title = e.ruta || "";
    e.nueva.disabled = !e.ruta;
    e.nuevoArch.disabled = !e.ruta;
    if (e.elegir) { e.elegir.disabled = !e.ruta || e.cargando || !!e.error; e.elegirRuta.textContent = e.ruta ? corto(e.ruta) : "Entrá a un disco o una carpeta para elegirla"; }
    var vis = visibles(e);
    J.poner(e.lista, vis.map(function (x) { return fila(e, x); }));
    var info = [];
    if (e.cargando) info.push(h("div", { class: "ar-cargando", text: "Abriendo…" }));
    if (e.error) info.push(h("div", { class: "ar-error", text: e.error }));
    if (!e.cargando && !e.error && !vis.length) info.push(h("div", { class: "ar-vacio", text: e.q ? "Nada coincide con «" + e.q + "»." : e.modo === "carpetas" ? "No hay carpetas acá. Podés elegir esta o crear una." : "Esta carpeta está vacía." }));
    if (e.hayMas) info.push(h("div", { class: "ar-mas", text: e.modo === "carpetas" ? "Hay más entradas de las que se muestran." : "Hay más archivos de los que se muestran." }));
    J.poner(e.info, info);
    marcarExtra(e);
  }
  var EXT_ICONO = {   // el ícono de cada tipo de archivo
    txt: "doc", md: "doc", log: "doc", rtf: "doc", doc: "doc", docx: "doc", pdf: "doc", csv: "doc", tsv: "doc",
    py: "code", js: "code", ts: "code", jsx: "code", tsx: "code", sh: "code", bash: "code", ps1: "code", bat: "code", cmd: "code",
    c: "code", h: "code", cpp: "code", go: "code", rs: "code", java: "code", kt: "code", rb: "code", php: "code",
    html: "code", css: "code", sql: "code", lua: "code",
    json: "config", yaml: "config", yml: "config", toml: "config", ini: "config", xml: "config", conf: "config",
    cfg: "config", env: "config", properties: "config",
    png: "img", jpg: "img", jpeg: "img", webp: "img", gif: "img", svg: "img", heic: "img", heif: "img", bmp: "img", ico: "img",
    mp4: "play", mkv: "play", mov: "play", webm: "play", avi: "play", mp3: "play", wav: "play", ogg: "play", m4a: "play", flac: "play",
    zip: "zip", rar: "zip", "7z": "zip", tar: "zip", gz: "zip", bz2: "zip", xz: "zip" };
  function tipo(nombre, t) {   // el ícono que le toca a una entrada
    if (t === "d") return "carpeta";
    if (t === "l") return "file";
    var m = /\.([A-Za-z0-9]+)$/.exec(String(nombre || ""));
    return m && EXT_ICONO[m[1].toLowerCase()] ? EXT_ICONO[m[1].toLowerCase()] : "file";
  }
  function fila(e, x) {
    var nombre = String(x.n || ""), ruta = hijo(e, nombre), t = x.t || "";
    var f = h("div", { class: "ar-fila", "data-n": nombre, "data-t": t });
    // la carpeta se abre con un botón de verdad (tecla y foco); los symlink no se navegan
    var nom = t === "d"
      ? h("button", { class: "ar-nom", type: "button", text: nombre, title: ruta, onclick: function () { navegar(e, ruta); } })
      : t === "f" && abrible(nombre, x.tam)
        ? h("button", { class: "ar-nom ar-abrir", type: "button", text: nombre, title: "Abrir en el editor: " + ruta, onclick: function () { abrirArchivo(e, ruta, nombre); } })
        : h("span", { class: "ar-nom", text: nombre, title: t === "f" ? ruta + " (no se abre en el editor)" : ruta });
    f.append(h("span", { class: "ar-ico", "aria-hidden": "true" }, J.icono(tipo(nombre, t))));
    f.append(nom);
    var sel = e.modo === "carpetas";
    if (!sel && t === "f" && x.tam != null) f.append(h("span", { class: "ar-tam", text: peso(x.tam) }));
    if (!sel && t === "f") f.append(h("button", { class: "ar-bajar", type: "button", title: "Bajar " + nombre,
      "aria-label": "Bajar " + nombre, onclick: function () { bajar(e, ruta, nombre); } }, J.icono("down")));
    if (!(sel && e.ro)) {   // el modo visión es de solo lectura: en el selector no se renombra ni se borra
      f.append(h("button", { class: "ar-renombrar", type: "button", title: "Renombrar " + nombre,
        "aria-label": "Renombrar " + nombre, onclick: function () { abrirForm(e, x); } }, J.icono("lapiz")));
      f.append(borrar(e, x));
    }
    return f;
  }
  function borrar(e, x) {
    var ruta = hijo(e, x.n);
    var b = J.armar(J.icono("basura"), "¿Borrar?", function () {   // dos toques: no se borra por enganche
      J.api("/api/code/fs_borrar", { method: "POST", body: { maquina: e.maquina, ruta: ruta } }).then(function (r) {
        J.toast(r && r.papelera ? "A la papelera: " + corto(r.papelera) : "A la papelera.");
        cargar(e, e.ruta);
      }).catch(function (err) { fallo(e, J.textoError(err, "No pude borrarlo.")); });
    });
    b.classList.add("ar-borrar");
    b.title = "Borrar " + String(x.n || "");
    b.setAttribute("aria-label", "Borrar " + String(x.n || ""));
    return b;
  }

  /* ---------- el formulario en línea ---------- */
  function abrirForm(e, x, arch) {   // x: renombrar esa entrada; arch: nombre de un archivo nuevo; ninguno: carpeta nueva
    cerrarForm(e);
    var inp = h("input", { class: "ar-nombre", type: "text", value: x ? String(x.n || "") : "", maxlength: "255",
      placeholder: arch ? "nota.txt" : "Nombre", "aria-label": arch ? "Nombre del archivo nuevo" : "Nombre nuevo" });
    var ok = h("button", { class: "ar-ok btn primary small", type: "button", text: "Aceptar" });
    var cancelar = h("button", { class: "ar-cancelar btn ghost small", type: "button", text: "Cancelar" });
    var form = h("div", { class: "ar-form" }, inp, ok, cancelar);
    ok.addEventListener("click", function () { confirmar(e, x, inp.value, arch); });
    cancelar.addEventListener("click", function () { cerrarForm(e); });
    inp.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); confirmar(e, x, inp.value, arch); } });
    e.forms.append(form);
    e.form = form;
    try { inp.focus(); } catch (_) { /* sin foco */ }
  }
  function cerrarForm(e) {
    if (e.form) { e.form.remove(); e.form = null; }
  }
  function confirmar(e, x, nombre, arch) {
    var n = String(nombre || "").trim();
    if (!n) { fallo(e, "Poné un nombre."); return; }
    if (arch) {   // archivo nuevo: no se crea hasta el primer Guardar del editor
      if (!nombreValido(n)) { fallo(e, "Ese nombre no sirve: sin barras ni : * ? \" < > |, y sin punto o espacio al final."); return; }
      if (e.entradas.some(function (y) { return String(y.n || "").toLowerCase() === n.toLowerCase(); })) { fallo(e, "Ya hay algo con ese nombre."); return; }
      cerrarForm(e);
      abrirEditor(e, { nombre: n, carpeta: e.ruta, ruta: hijo(e, n), nuevo: true, texto: "", eol: "\n", bom: false });
      return;
    }
    var peticion;
    if (x) peticion = J.api("/api/code/fs_mover", { method: "POST", body: { maquina: e.maquina, ruta: hijo(e, x.n), destino: hijo(e, n) } });
    else peticion = J.api("/api/code/fs_carpeta", { method: "POST", body: { maquina: e.maquina, ruta: hijo(e, n) } });
    peticion.then(function () {
      cerrarForm(e);
      if (e.modo === "carpetas" && !x) { navegar(e, hijo(e, n)); return; }   // carpeta nueva en el selector: se entra, lista para elegirla
      cargar(e, e.ruta);
    }).catch(function (err) { fallo(e, J.textoError(err, x ? "No pude renombrarlo." : "No pude crear la carpeta.")); });
  }

  /* ---------- pedir y mutar ---------- */
  function cargar(e, ruta, respaldo) {   // respaldo: si la carpeta de la sesión no se puede abrir, cae al nivel 0
    var gen = ++e.gen;
    e.cargando = true;
    e.error = "";
    pintar(e);
    var q = "?maquina=" + encodeURIComponent(e.maquina) + (ruta ? "&ruta=" + encodeURIComponent(ruta) : "");
    J.api("/api/code/fs_lista" + q).then(function (d) {
      if (gen !== e.gen) return;
      e.cargando = false;
      e.ruta = d.ruta || "";
      e.padre = d.padre == null ? null : d.padre;
      e.sep = d.sep || "/";
      e.entradas = d.entradas || [];
      e.hayMas = !!d.hay_mas;
      pintar(e);
    }).catch(function (err) {
      if (gen !== e.gen) return;
      e.cargando = false;
      if (respaldo && ruta) return cargar(e, "");   // la carpeta de la sesión queda fuera del alcance: nivel 0, sin error
      e.entradas = [];
      e.hayMas = false;
      fallo(e, J.textoError(err, "No pude leer la carpeta."));
    });
  }
  function subir(e) {
    var f = e.input.files && e.input.files[0];
    if (!f) return;
    var fd = new FormData();
    fd.append("archivo", f);
    fd.append("maquina", e.maquina);
    fd.append("ruta", e.ruta);
    fd.append("reemplazar", "");
    J.api("/api/code/fs_subir", { method: "POST", body: fd }).then(function () {
      e.input.value = "";
      cargar(e, e.ruta);
    }).catch(function (err) {
      e.input.value = "";
      fallo(e, J.textoError(err, "No pude subir el archivo."));
    });
  }
  function fallo(e, texto) {
    e.error = texto || "Algo salió mal.";
    pintar(e);
    J.toast(e.error);
  }

  /* ---------- el editor de texto ----------
     Lee con fs_bajar y escribe con fs_subir (reemplazar=1): no hay rutas nuevas. El texto vive solo en el textarea y en la subida;
     nunca va al chat, a un agente ni a la consola. UTF-8; se conservan CRLF y BOM. */
  var MAX_ED = 1048576;   // 1 MB: más pesado no se abre en el editor
  var BIN = /\.(png|jpe?g|webp|gif|heic|heif|bmp|ico|mp4|mkv|mov|webm|avi|mp3|wav|ogg|m4a|flac|zip|rar|7z|tar|gz|bz2|xz|pdf|docx?|xlsx?|pptx?|exe|dll|so|bin|db|sqlite3?|woff2?|ttf|otf|pyc|class|jar|iso|dmg|apk)$/i;
  function abrible(nombre, tam) { return !BIN.test(String(nombre || "")) && !(tam != null && Number(tam) > MAX_ED); }
  function esSecreto(nombre) { return /(^|[._-])env($|[._-])|key|secret|token|passw/i.test(String(nombre || "")); }
  function nombreValido(n) { return n.length <= 255 && !/[\\/:*?"<>|\u0000-\u001f]/.test(n) && !/[ .]$/.test(n); }
  function avisoErr(texto) { var err = new Error(texto); err.aviso = true; return err; }

  function leerTexto(maquina, ruta, nombre) {   // -> { texto, eol, bom }
    return fetch("/api/code/fs_bajar?maquina=" + encodeURIComponent(maquina) + "&ruta=" + encodeURIComponent(ruta), { credentials: "same-origin" }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (d) { throw avisoErr(d.texto || "No pude abrir " + nombre + " (error " + r.status + ")."); });
      if (Number(r.headers.get("Content-Length") || 0) > MAX_ED) throw avisoErr(nombre + " pesa más de 1 MB: no se abre en el editor.");
      return r.arrayBuffer();
    }).then(function (buf) {
      if (buf.byteLength > MAX_ED) throw avisoErr(nombre + " pesa más de 1 MB: no se abre en el editor.");
      var u = new Uint8Array(buf), tope = Math.min(u.length, 8192);
      for (var i = 0; i < tope; i++) if (u[i] === 0) throw avisoErr(nombre + " es binario: no se abre en el editor.");
      var bom = u.length >= 3 && u[0] === 0xEF && u[1] === 0xBB && u[2] === 0xBF, t;
      try { t = new TextDecoder("utf-8", { fatal: true }).decode(u); }
      catch (_) { throw avisoErr(nombre + " no es texto UTF-8: no se abre en el editor."); }
      var eol = /\r\n/.test(t) ? "\r\n" : "\n";
      return { texto: eol === "\r\n" ? t.replace(/\r\n/g, "\n") : t, eol: eol, bom: bom };
    });
  }
  function abrirArchivo(e, ruta, nombre) {
    var carpeta = e.ruta;
    leerTexto(e.maquina, ruta, nombre).then(function (d) {
      abrirEditor(e, { nombre: nombre, carpeta: carpeta, ruta: ruta, nuevo: false, texto: d.texto, eol: d.eol, bom: d.bom });
    }).catch(function (err) { fallo(e, err && err.aviso ? err.message : "No hay conexión con Astra."); });
  }

  function abrirEditor(e, o) {
    var previo = document.activeElement, maquina = e.maquina, ro = !!document.querySelector("#app.vision");
    var ed = { base: o.texto, nuevo: o.nuevo, guardando: false, forzar: false, cerrada: false };
    var secreto = esSecreto(o.nombre);
    var ta = h("textarea", { class: "ar-ed-txt", spellcheck: "false", autocomplete: "off", autocapitalize: "off", autocorrect: "off", wrap: "off",
      "aria-label": "Contenido de " + o.nombre });
    ta.value = o.texto;
    if (ro) ta.readOnly = true;
    var nums = h("pre", { class: "ar-ed-nums", "aria-hidden": "true" });
    var cuerpo = h("div", { class: "ar-ed-cuerpo" }, nums, ta);
    var estado = h("span", { class: "ar-ed-estado", role: "status" });
    var errorEl = h("div", { class: "ar-ed-error", role: "alert", hidden: "" });
    var guardarBtn = h("button", { class: "ar-ed-guardar btn primary small", type: "button", text: "Guardar", title: "Guardar (Ctrl+S)" });
    var descartarBtn = J.armar("Descartar", "¿Descartar?", function () {
      ta.value = ed.base; actualizar();
      descartarBtn.classList.remove("ocupado", "armed"); J.poner(descartarBtn, "Descartar");
      try { ta.focus(); } catch (_) { /* sin foco */ }
    }, "ghost");
    descartarBtn.classList.add("ar-ed-descartar");
    descartarBtn.title = "Volver al último texto guardado";
    var mostrarBtn = null;
    if (secreto) {
      mostrarBtn = h("button", { class: "ar-ed-mostrar btn ghost small", type: "button", text: "Mostrar", "aria-pressed": "false",
        title: "Mostrar u ocultar el texto (por si alguien mira la pantalla)" });
      mostrarBtn.addEventListener("click", function () { ponerOculto(!cuerpo.classList.contains("ar-ed-oculto")); });
    }
    function ponerOculto(si) {
      cuerpo.classList.toggle("ar-ed-oculto", si);
      if (mostrarBtn) { mostrarBtn.textContent = si ? "Mostrar" : "Ocultar"; mostrarBtn.setAttribute("aria-pressed", si ? "false" : "true"); }
    }
    var aviso = h("div", { class: "ar-ed-aviso", role: "alertdialog", "aria-label": "Cambios sin guardar", hidden: "" },
      h("span", { class: "ar-ed-aviso-t", text: "Hay cambios sin guardar." }),
      h("button", { class: "btn primary small ar-ed-ag", type: "button", text: "Guardar y cerrar", onclick: function () {
        guardar().then(function (bien) { if (bien) { aviso.hidden = true; J.cerrarCapa(); } }); } }),
      h("button", { class: "btn ghost small ar-ed-ad", type: "button", text: "Descartar y cerrar", onclick: function () { ed.forzar = true; J.cerrarCapa(); } }),
      h("button", { class: "btn ghost small ar-ed-as", type: "button", text: "Seguir editando", onclick: function () { aviso.hidden = true; try { ta.focus(); } catch (_) { /* sin foco */ } } }));
    var cerrarBtn = h("button", { class: "icon-btn ar-ed-x", type: "button", "aria-label": "Cerrar el editor", title: "Cerrar", onclick: function () { J.cerrarCapa(); } }, J.icono("x"));
    var cab = h("div", { class: "ar-ed-cab" },
      h("b", { class: "ar-ed-tit", text: o.nombre, title: o.ruta }), estado, mostrarBtn, cerrarBtn);
    var pie = h("div", { class: "ar-ed-pie" }, h("span", { class: "ar-ed-ruta", text: corto(o.carpeta || ""), title: o.ruta }),
      ro ? h("span", { class: "ar-ed-solo", text: "Solo lectura" }) : descartarBtn, ro ? null : guardarBtn);
    var fondo = h("div", { class: "ctx-fondo" });
    var hoja = h("div", { class: "ar-ed" }, cab, aviso, errorEl, cuerpo, pie);
    var capa = h("div", { class: "ctx ar-ed-capa", role: "dialog", "aria-modal": "true", "aria-label": "Editor de " + o.nombre }, fondo, hoja);

    var lineas = 0;
    function sucio() { return ta.value !== ed.base || ed.nuevo; }
    function actualizar() {
      var n = ta.value.split("\n").length;
      if (n !== lineas) { lineas = n; var t = new Array(n); for (var i = 0; i < n; i++) t[i] = i + 1; nums.textContent = t.join("\n"); }
      var cambio = ta.value !== ed.base;
      guardarBtn.disabled = ro || ed.guardando || (!cambio && !ed.nuevo);
      descartarBtn.disabled = !cambio;
      estado.classList.toggle("sucio", cambio || ed.nuevo);
      estado.textContent = ed.guardando ? "Guardando…" : ed.nuevo && !cambio ? "Nuevo · sin guardar" : cambio ? "Sin guardar" : ro ? "Solo lectura" : "Guardado";
      nums.scrollTop = ta.scrollTop;
    }
    function falloEd(texto) { errorEl.textContent = texto; errorEl.hidden = !texto; if (texto) J.toast(texto); }
    function guardar() {   // -> Promise<bool>
      if (ro || ed.guardando) return Promise.resolve(false);
      var txt = ta.value;
      if (!txt) { falloEd("El server no guarda archivos vacíos: escribí algo."); return Promise.resolve(false); }
      var partes = [];
      if (o.bom) partes.push(new Uint8Array([0xEF, 0xBB, 0xBF]));
      partes.push(o.eol === "\r\n" ? txt.replace(/\n/g, "\r\n") : txt);
      var blob = new Blob(partes, { type: "text/plain" });
      if (blob.size > 8 * 1048576) { falloEd("Pesa más de 8 MB: el server no lo recibe."); return Promise.resolve(false); }
      var fd = new FormData();
      fd.append("archivo", blob, o.nombre);
      fd.append("maquina", maquina);
      fd.append("ruta", o.carpeta);
      fd.append("reemplazar", ed.nuevo ? "" : "1");
      ed.guardando = true; falloEd(""); actualizar();
      return J.api("/api/code/fs_subir", { method: "POST", body: fd }).then(function () {
        ed.guardando = false; ed.base = txt; ed.nuevo = false; actualizar();
        if (e.maquina === maquina && e.ruta === o.carpeta) cargar(e, e.ruta);
        return true;
      }).catch(function (err) {
        ed.guardando = false; actualizar();
        falloEd(J.textoError(err, "No pude guardar el archivo."));
        return false;
      });
    }
    guardarBtn.addEventListener("click", function () { guardar(); });
    ta.addEventListener("input", function () { actualizar(); aviso.hidden = true; });
    ta.addEventListener("scroll", function () { nums.scrollTop = ta.scrollTop; });
    capa.addEventListener("keydown", function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && String(ev.key).toLowerCase() === "s") { ev.preventDefault(); guardar(); return; }
      if (ev.key !== "Tab") return;   // el foco da la vuelta dentro del editor (es modal)
      var fo = [].slice.call(hoja.querySelectorAll("button, textarea")).filter(function (x) { return !x.disabled && !x.closest("[hidden]"); });
      if (!fo.length) return;
      var i = fo.indexOf(document.activeElement), j = ev.shiftKey ? (i <= 0 ? fo.length - 1 : i - 1) : (i < 0 || i === fo.length - 1 ? 0 : i + 1);
      ev.preventDefault();
      fo[j].focus();
    });
    fondo.addEventListener("click", function () { J.cerrarCapa(); });
    function antesDeSalir(ev) { if (sucio() && !ed.forzar) { ev.preventDefault(); ev.returnValue = ""; } }
    function alOcultar() { if (document.hidden && mostrarBtn) ponerOculto(true); }   // un secreto no queda a la vista al volver a la pestaña
    window.addEventListener("beforeunload", antesDeSalir);
    document.addEventListener("visibilitychange", alOcultar);
    function alCerrar() {   // la capa ya salió de la pila: con cambios sin guardar vuelve a entrar y avisa
      if (sucio() && !ed.forzar) {
        setTimeout(function () { J.abrirCapa(alCerrar); aviso.hidden = false; try { aviso.querySelector(".ar-ed-ag").focus(); } catch (_) { /* sin foco */ } }, 0);
        return;
      }
      ed.cerrada = true;
      window.removeEventListener("beforeunload", antesDeSalir);
      document.removeEventListener("visibilitychange", alOcultar);
      capa.remove();
      try { if (previo && previo.isConnected) previo.focus(); } catch (_) { /* sin foco */ }
    }
    document.body.append(capa);
    requestAnimationFrame(function () { capa.classList.add("in"); });
    J.abrirCapa(alCerrar);
    if (secreto) ponerOculto(true);
    actualizar();
    if (!window.matchMedia("(pointer: coarse)").matches) { try { (secreto ? mostrarBtn : ta).focus(); } catch (_) { /* sin foco */ } }
  }

  /* ---------- el selector de carpeta (modo "carpetas") ---------- */
  function teclaSel(e, ev) {   // flechas arriba/abajo recorren el buscador y las carpetas; Enter abre la enfocada (botón nativo)
    if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
    if (ev.target && ev.target.closest && ev.target.closest(".ar-form")) return;
    var items = [e.busca].concat([].slice.call(e.lista.querySelectorAll("button.ar-nom"))), i = items.indexOf(document.activeElement);
    if (i < 0 && document.activeElement && e.lista.contains(document.activeElement)) {   // foco en renombrar/borrar de una fila: parte de esa fila
      var fila = document.activeElement.closest(".ar-fila");
      i = items.indexOf(fila && fila.querySelector("button.ar-nom"));
    }
    if (i < 0) i = ev.key === "ArrowDown" ? -1 : items.length;
    var j = Math.max(0, Math.min(items.length - 1, i + (ev.key === "ArrowDown" ? 1 : -1)));
    ev.preventDefault();
    if (items[j]) items[j].focus();
  }
  function elegirCarpeta(o) {   // o: { maquina, inicio, alElegir(ruta) }
    var e = crear("carpetas"), previo = document.activeElement;
    e.maquina = o.maquina || "servidor";
    e.sesId = "selector";
    e.ruta = o.inicio || "";
    e.elegirRuta = h("span", { class: "ar-elegir-ruta" });
    e.elegir = h("button", { class: "btn primary ar-elegir", type: "button", text: "Elegir esta carpeta", disabled: true, onclick: function () {
      var ruta = e.ruta;
      if (!ruta) return;
      var disparada = false, fin = function () { if (disparada) return; disparada = true; window.removeEventListener("popstate", fin); if (o.alElegir) o.alElegir(ruta); };
      window.addEventListener("popstate", fin);   // se elige cuando la hoja ya se cerró: lo que se repinta abajo no compite con ella
      J.cerrarCapa();
    } });
    var fondo = h("div", { class: "ctx-fondo" });
    var menu = h("div", { class: "ctx-menu cd-hoja ar-hoja" },
      h("div", { class: "ar-hoja-cab" }, h("b", { class: "ar-hoja-tit", text: "Elegir carpeta" }),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Cerrar", onclick: function () { J.cerrarCapa(); } }, J.icono("x"))),
      e.nodo,
      h("div", { class: "ar-hoja-pie" }, e.elegirRuta, e.elegir));
    var capa = h("div", { class: "ctx", role: "dialog", "aria-modal": "true", "aria-label": "Elegir carpeta" }, fondo, menu);
    fondo.addEventListener("click", function () { J.cerrarCapa(); });
    document.body.append(capa);
    requestAnimationFrame(function () { capa.classList.add("in"); });
    J.abrirCapa(function () { e.gen++; capa.remove(); try { if (previo && previo.isConnected) previo.focus(); } catch (_) { /* sin foco */ } });
    cargar(e, o.inicio || "", true);
    if (!window.matchMedia("(pointer: coarse)").matches) { try { e.busca.focus(); } catch (_) { /* sin foco */ } }
  }

  /* ---------- la sección ---------- */
  function seccion(c) {
    var maquina = (c && c.ses && c.ses.maquina) || "servidor";
    var sesId = (c && c.id) || "";
    var inicio = (c && c.ses && c.ses.cwd) || "";   // arranca en la carpeta de la sesión
    var modo = ancho.matches ? "pc" : "celu";
    var e = modos[modo];
    if (!e) { e = modos[modo] = crear(); }
    if (e.maquina !== maquina || e.sesId !== sesId) {   // otra máquina u otra charla: a la carpeta de esa sesión
      e.maquina = maquina;
      e.sesId = sesId;
      e.cwd = inicio;
      e.movido = false;
      e.ruta = inicio;
      e.padre = null;
      e.entradas = [];
      e.hayMas = false;
      e.error = "";
      e.gen++;
      e.q = "";                 // la búsqueda y el histórico son de esta carpeta: se reinician
      e.hist.length = 0;
      e.fut.length = 0;
      e.busca.value = "";
      cerrarForm(e);
      cargar(e, inicio, true);
    } else if (!e.movido && inicio && e.cwd !== inicio) {   // el cwd de la sesión llegó después del primer render
      e.cwd = inicio;
      cargar(e, inicio, true);
    }
    return { extra: extra(e), cuerpo: e.nodo };
  }

  window.JVArchivos = { seccion: seccion, elegirCarpeta: elegirCarpeta };
})();
