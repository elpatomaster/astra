/* Proyectos: página estilo Claude Desktop (fila "Proyectos" en la barra, creada desde app/index.html y app/app.js).
   Igual que el resto del front: nada de innerHTML, todo con h() y textContent. */
(function () {
  "use strict";

  var J = window.JV, h = J.h, poner = J.poner, icono = J.icono, api = J.api, toast = J.toast;
  var textoError = J.textoError, boton = J.boton, ls = J.ls;
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var v = $("#v-proyectos");
  if (!v) return;   // sin la vista, nada que hacer

  var cab, form, lista, txtNombre, selMaquina, txtCarpeta, btnCrear, btnCancelar;
  var modoDetalle = false, proyActual = null, titulo, armadoId = null, armadoT = 0, maqSel = "servidor", nombreNuevo = "", errNodo, hintNodo, chipsNodo, subNodo;
var agenteNodo = null;
var MODELOS_TODOS = [["opus", "Opus 5.5"], ["fable", "Fable 5.2"], ["sonnet", "Sonnet 5.5"], ["haiku", "Haiku 5.5"], ["opusplan", "Opus plan"], ["deepseek", "DeepSeek"], ["orchestrator", "Orchestrator"]];   // fable: temporal, sacarlo después del 16-nov
var ESFUERZOS = [["low", "Bajo"], ["medium", "Medio"], ["high", "Alto"], ["xhigh", "Muy alto"], ["max", "Máximo"]];
var MODOS = [["auto", "Auto"], ["manual", "Manual"], ["acceptEdits", "Aceptar ediciones"], ["plan", "Plan"], ["bypassPermissions", "Bypass"]];

  /* El orbe de la cabecera es la cara de la página: escucha al escribir, piensa al guardar, habla al terminar. */
  var orbe = window.JVOrbe.crear({ tam: matchMedia("(min-width: 900px)").matches ? 80 : 64 });
  var tO = 0, tN = [];
  function orbeA(e, ms) {
    clearTimeout(tO); tN.forEach(clearTimeout); tN = [];
    window.JVOrbe.nivel(0); window.JVOrbe.estado(orbe, e);
    if (ms) tO = setTimeout(function () { window.JVOrbe.estado(orbe, null); window.JVOrbe.nivel(0); }, ms);
  }
  function hablar() {
    orbeA("habla", 1400);
    [.6, .9, .5, .8, .35, 0].forEach(function (n, i) { tN.push(setTimeout(function () { window.JVOrbe.nivel(n); }, i * 220)); });
  }

  function hace(ts) {   // "hace 2 d" / "hace 5 min"
    var s = Date.now() / 1000 - (ts || 0);
    return s < 60 ? "recién" : s < 3600 ? Math.floor(s / 60) + " min" : s < 86400 ? Math.floor(s / 3600) + " h" : Math.floor(s / 86400) + " d";
  }

  /* Las bolitas del orbe (las mismas, vía JVOrbe.destino) apuntan al elemento tocado o enfocado. */
  var tD = 0, dest = null;
  function apuntar(el) {
    clearTimeout(tD);
    if (el && el.getBoundingClientRect().top > innerHeight) el = null;
    if (el === dest) return;
    tD = setTimeout(function () { dest = el; window.JVOrbe.destino(orbe, el); }, el ? 60 : 220);
  }
  var APUNTABLE = ".proy-tarjeta, .proy-ses, .proy-nueva-ses, #proy-crear, .proy-form .field, .proy-chip, .proy-quitar, .rec-borrar";
  function apuntable(e) { return e.target.closest && e.target.closest(APUNTABLE); }
  v.addEventListener("pointerover", function (e) { var el = e.pointerType === "mouse" && apuntable(e); if (el) apuntar(el); });
  v.addEventListener("pointerout", function (e) { if (e.pointerType === "mouse" && apuntable(e)) apuntar(null); });
  v.addEventListener("focusin", function (e) { var el = apuntable(e); if (el) apuntar(el); });
  v.addEventListener("focusout", function (e) { if (apuntable(e)) apuntar(null); });
  v.addEventListener("scroll", function () { if (dest) apuntar(null); }, { passive: true });
  /* Press físico: se hunde al tocar y rebota al soltar. */
  v.addEventListener("pointerdown", function (e) {
    var t = e.target.closest && e.target.closest(".proy-tarjeta, .proy-ses, .proy-orbe, .proy-nueva-ses, .proy-quitar, .proy-chip, #proy-crear, .rec-borrar");
    if (!t) return;
    t.classList.add("pulsa");
    if (e.pointerType !== "mouse") {
      apuntar(e.target.closest(APUNTABLE));
      t.addEventListener("pointerup", function () { setTimeout(function () { apuntar(null); }, 600); }, { once: true });
      if (navigator.vibrate) navigator.vibrate(8);
    }
    var fin = function () { t.classList.remove("pulsa"); ["pointerup", "pointercancel", "pointerleave"].forEach(function (k) { t.removeEventListener(k, fin); }); };
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (k) { t.addEventListener(k, fin); });
  });
  var tK = 0;
  function exito(el) {   // momento de éxito (≤1.2 s): latido, habla, y las bolitas entregan lo nuevo a su tarjeta
    orbeA("habla", 1150);
    window.JVOrbe.pulso(orbe, 1);
    [.9, .55, 1, .4, .15, 0].forEach(function (n, i) { tN.push(setTimeout(function () { window.JVOrbe.nivel(n); }, i * 170)); });
    if (el) requestAnimationFrame(function () { apuntar(el); setTimeout(function () { apuntar(null); }, 900); });
  }

  /* ---------- Maquinas para el select ---------- */
  var maquinasMias = null;   // las de quien entró: el server las filtra por su alcance (Invitado ve solo las suyas)
  function cargarMaquinas() {
    if (maquinasMias) return Promise.resolve(maquinasMias);
    return api("/api/sesion").then(function (r) {
      maquinasMias = r.maquinas && r.maquinas.length ? r.maquinas : ["servidor"];
      return maquinasMias;
    }).catch(function () { return ["servidor"]; });   // server viejo sin el campo: la de siempre
  }
  cargarMaquinas();   // se pide al entrar a la app: al abrir el formulario ya está la lista

  /* Marco común de vista (app/vistas/lista.js): cabecera con H1 serif y la acción primaria a la derecha. El módulo carga después: import dinámico. */
  var M = null;
  function lt() { return (J.nucleo && J.nucleo.lista) || null; }
  function marco(t) { M = lt().marco(v, { titulo: t || "Proyectos", clase: "proyectos" }); return M; }
  function quitarTop() { if (M) [].forEach.call(M.nodo.querySelectorAll(":scope > .proy-top"), function (n) { n.remove(); }); }
  /* Estados de la vista (Fase 3E): esqueleto mientras carga; vacío y error con el estado-vista del muestrario (import dinámico: la CSP lo permite). */
  function esqueleto(n) {
    var o = h("div", { class: "proy-esq", role: "status", "aria-busy": "true", "aria-label": "Cargando proyectos" });
    for (var i = 0; i < n; i++) o.append(h("div", { class: "esq esq-tj", "aria-hidden": "true" }, h("span", { class: "esq-b esq-l4" }), h("span", { class: "esq-b esq-l1" })));
    return o;
  }
  function estado(tipo, opc, alAccion) {
    var host = h("div", { class: "proy-estado" });
    import("/comp/estado-vista.js").then(function (m) { host.append(m.estadoVista(tipo, Object.assign({ alAccion: alAccion }, opc)).nodo); }, function () {
      host.append(h("p", { class: "proy-hint", text: opc.texto || opc.titulo || "No se pudo cargar." }), alAccion ? h("button", { class: "btn ghost", type: "button", onclick: alAccion }, opc.accion || "Reintentar") : null);
    });
    return host;
  }

  /* ---------- Nodos ---------- */
  function nodoTarjeta(p) {
    var n = p.sesiones && p.sesiones.length ? p.sesiones.length + (p.sesiones.length === 1 ? " sesión" : " sesiones") : "sin sesiones";
    var borrar = h("button", { class: "proy-borrar", type: "button", "aria-label": "Borrar " + p.nombre, "data-proy": p.id }, icono("basura"));
    borrar.addEventListener("click", function (e) {
      e.stopPropagation();
      armarBorrar(borrar, p.id);
    });
    var cuerpo = h("div", { class: "cuerpo" },
      h("div", { class: "proy-nombre", text: p.nombre }),
      h("div", { class: "proy-meta" },
        p.sesiones && p.sesiones.length ? h("span", { class: "proy-vivo", text: "● en vivo" }) : null,
        h("span", { class: "maquina", text: p.maquina }),
        h("span", { text: n + " · " + (hace(p.creado) === "recién" ? "recién" : "hace " + hace(p.creado)) })));
    var el = h("button", { class: "proy-tarjeta" + (p.nombre === nombreNuevo ? " nueva" : ""), type: "button", "data-id": p.id },
      h("div", { class: "proy-ico" }, icono("folder")),
      cuerpo, borrar);
    el.addEventListener("click", function (e) {
      if (e.target === borrar || borrar.contains(e.target)) return;
      location.hash = "#proyecto=" + encodeURIComponent(p.id);
    });
    return el;
  }

  function armarBorrar(btn, id) {
    desarmar();
    armadoId = id;
    btn.classList.add("armed");
    orbeA("escucha");
    var conf = h("button", { id: "proy-confirmar", class: "btn small danger", type: "button", text: "Borrar" });
    conf.addEventListener("click", function (e) {
      e.stopPropagation();
      borrarProyecto(id);
      desarmar();
    });
    btn.parentNode.append(conf);
    armadoT = setTimeout(desarmar, 4000);
  }
  function desarmar() {
    if (armadoT) { clearTimeout(armadoT); armadoT = 0; }
    var conf = $("#proy-confirmar");
    if (conf) conf.remove();
    $$(".proy-borrar.armed").forEach(function (b) { b.classList.remove("armed"); });
    if (!form || form.hidden || !form.contains(document.activeElement)) orbeA(null);
    armadoId = null;
  }
  function borrarProyecto(id) {
    orbeA("piensa");
    api("/api/code/proy_borrar", { method: "POST", body: { id: id } }).then(function () {
      toast("Proyecto borrado.");
      orbeA(null);
      cargar();
    }).catch(function (e) { orbeA(null); toast(textoError(e, "No se pudo borrar el proyecto.")); });
  }

  /* ---------- Formulario ---------- */
  function pintarChips(ms) {
    chipsNodo.replaceChildren();
    ms.forEach(function (m) {
      var c = h("button", { type: "button", class: "proy-chip", role: "radio", "aria-checked": m === maqSel ? "true" : "false", text: m });
      c.addEventListener("click", function () { maqSel = m; pintarChips(ms); hint(); });
      chipsNodo.append(c);
    });
  }
  function hint() {
    var n = txtNombre.value.trim();
    hintNodo.textContent = txtCarpeta.value.trim() ? "Se usa esa carpeta."
      : maqSel === "servidor" ? "Vacío → se crea PROYECTOS_NUEVOS/" + (n || "<nombre>")
      : "Vacío → usa la carpeta de trabajo de " + maqSel;
  }
  /* ---------- Estudios del proyecto (su receta): chips de multiselección + "Crear uno nuevo para…" ---------- */
  var catalogoEst = null, estSel = [];
  function estudiosDisponibles() {   // [{tema, titulo}]; [] si el usuario no tiene Estudio (Invitado: 403) o no hay ninguno
    if (!catalogoEst) catalogoEst = api("/api/estudio").then(function (d) { return (d.especialidades || []).map(function (e) { return { tema: e.tema, titulo: e.titulo, estado: e.estado }; }); }, function () { return []; });
    return catalogoEst;
  }
  function tituloEstudio(cat, tema) { var e = cat.filter(function (x) { return x.tema === tema; })[0]; return e ? e.titulo : tema; }
  function selectorEstudios(inicial, alCambiar, nombreProy) {
    var sel = (inicial || []).slice(), chips = h("div", { class: "proy-chips", role: "group", "aria-label": "Estudios del proyecto" });
    var nuevo = h("div", { class: "proy-nuevo-est", hidden: true });
    var tema = h("input", { class: "field", type: "text", placeholder: "Ej: promoción de un producto", autocomplete: "off", maxlength: "60", "aria-label": "Para qué es el estudio nuevo" });
    var crear = h("button", { type: "button", class: "btn small", text: "Pedir a Astra" });
    crear.addEventListener("click", function () {
      var t = tema.value.trim(); if (!t) { tema.focus(); return; }
      var p = nombreProy ? nombreProy() : "";
      J.enviar("Quiero un estudio nuevo para «" + t + "»" + (p ? " (lo voy a usar en el proyecto «" + p + "»)" : "") + ". Usá el método de creación de especialidades (CREAR.md v2): hacéme las preguntas de a una con tu recomendación, " +
        "mandá la investigación al laboratorio, escaneá skills existentes, y dejala en borrador (astra_especialidad_nueva).");
      location.hash = "#chat";
    });
    nuevo.append(tema, crear);
    var mas = h("button", { type: "button", class: "proy-chip proy-chip-nuevo", text: "+ Crear uno nuevo para…" });
    mas.addEventListener("click", function () { nuevo.hidden = !nuevo.hidden; if (!nuevo.hidden) tema.focus(); });
    var caja = h("div", { class: "proy-estudios fila", hidden: true }, h("label", { text: "Estudios" }), chips, nuevo);
    estudiosDisponibles().then(function (cat) {
      if (!cat.length) return;   // sin Estudio (o sin especialidades) no hay nada que elegir
      function pintar() {
        chips.replaceChildren();
        cat.forEach(function (e) {
          var on = sel.indexOf(e.tema) >= 0;
          var c = h("button", { type: "button", class: "proy-chip", role: "checkbox", "aria-checked": on ? "true" : "false", "data-tema": e.tema, text: e.titulo });
          c.addEventListener("click", function () {
            var i = sel.indexOf(e.tema); if (i >= 0) sel.splice(i, 1); else sel.push(e.tema);
            pintar(); alCambiar(sel.slice());
          });
          chips.append(c);
        });
        chips.append(mas);
      }
      pintar(); caja.hidden = false;
    });
    return caja;
  }

  function nodoForm() {
    var cancelar = h("button", { type: "button", class: "btn ghost", text: "Cancelar" });
    estSel = [];
    cancelar.addEventListener("click", function () { cerrarForm(); });
    btnCrear = h("button", { id: "proy-crear", class: "btn primary", type: "submit", text: "Crear proyecto" });
    txtNombre = h("input", { id: "proy-nombre", class: "field", type: "text", placeholder: "Ej: Tienda de ropa", autocomplete: "off", maxlength: "60" });
    txtCarpeta = h("input", { id: "proy-carpeta", class: "field", type: "text", placeholder: "Opcional", autocomplete: "off" });
    chipsNodo = h("div", { class: "proy-chips", role: "radiogroup", "aria-label": "Máquina" });
    hintNodo = h("p", { class: "proy-hint" });
    errNodo = h("p", { class: "proy-err", role: "alert", hidden: true });
    form = h("form", { id: "proy-form", class: "proy-form", hidden: true },
      h("div", { class: "fila" }, h("label", { for: "proy-nombre", text: "Nombre" }), txtNombre),
      h("div", { class: "fila" }, h("label", { text: "Máquina" }), chipsNodo),
      h("div", { class: "fila" }, h("label", { for: "proy-carpeta", text: "Carpeta" }), txtCarpeta, hintNodo),
      selectorEstudios([], function (v) { estSel = v; }, function () { return txtNombre.value.trim(); }),
      errNodo,
      h("div", { class: "pie" }, cancelar, btnCrear));
    selMaquina = null;
    form.addEventListener("focusin", function () { clearTimeout(tO); orbeA("escucha"); });
    form.addEventListener("focusout", function (e) {
      if (e.relatedTarget && form.contains(e.relatedTarget)) return;
      setTimeout(function () { if (!form.contains(document.activeElement) && !btnCrear.disabled) orbeA(null); }, 400);
    });
    txtNombre.addEventListener("input", function () {
      hint();
      var t = performance.now(); if (t - tK > 120) { tK = t; window.JVOrbe.pulso(orbe, .3); }
    });
    txtCarpeta.addEventListener("input", hint);
    form.addEventListener("animationend", function () { form.classList.remove("no"); });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var nombre = txtNombre.value.trim();
      var carpeta = txtCarpeta.value.trim();
      errNodo.hidden = true;
      if (!nombre) { txtNombre.focus(); errNodo.textContent = "El nombre es obligatorio."; errNodo.hidden = false; form.classList.add("no"); return; }
      btnCrear.disabled = true; btnCrear.textContent = "Creando…";
      orbeA("piensa");
      api("/api/code/proy_nuevo", { method: "POST", body: { nombre: nombre, maquina: maqSel, carpeta: carpeta, estudios: estSel.length ? estSel : undefined } })
        .then(function () {
          nombreNuevo = nombre;
          cerrarForm();
          txtNombre.value = ""; txtCarpeta.value = "";
          orbeA("habla", 1150);
          cargar();
        }).catch(function (e) {
          orbeA(null);
          errNodo.textContent = textoError(e, "No se pudo crear el proyecto."); errNodo.hidden = false; form.classList.add("no");
        })
        .then(function () { btnCrear.disabled = false; btnCrear.textContent = "Crear proyecto"; });
    });
    return form;
  }

  function abrirForm() {
    cargarMaquinas().then(function (ms) {
      if (ms.indexOf(maqSel) < 0) maqSel = ms[0];
      pintarChips(ms); hint();
    });
    pintarChips([maqSel]); hint();
    errNodo.hidden = true;
    form.hidden = false;
    txtNombre.focus();
  }
  function cerrarForm() { form.hidden = true; desarmar(); orbeA(null); }

  /* ---------- Detalle de un proyecto (#proyecto=<id>) ---------- */
  function idRuta() { var m = location.hash.match(/^#proyecto=(.+)$/); return m ? decodeURIComponent(m[1]) : null; }
  function norm(x) {
    x = String(x || "").replace(/\\/g, "/").replace(/\/+$/, "");
    return /^[a-z]:/i.test(x) ? x.toLowerCase() : x;
  }
  function dentro(cwd, c) { var a = norm(cwd), b = norm(c); return a === b || a.indexOf(b + "/") === 0; }
  function corta(r) { var q = norm(r).split("/").filter(Boolean); return q.length > 2 ? "…/" + q.slice(-2).join("/") : r; }
  function soloCode() { return !!(J.soloCode && J.soloCode()); }
  function modelos() { return soloCode() ? [["orchestrator", "Orchestrator"]] : MODELOS_TODOS; }
  function ultimoOc() { return ls.get("jv_code_ocmodelo") || "auto"; }
  function pintarSelectorAgente() {
    if (!agenteNodo) return;
    if (soloCode()) { ls.set("jv_code_modelo", "orchestrator"); }
    var modeloActual = soloCode() ? "orchestrator" : (ls.get("jv_code_modelo") || "sonnet");
    agenteNodo.replaceChildren();
    agenteNodo.append(h("h3", { text: "Agente" }));
    var agenteSegs = h("div", { class: "segs", role: "group", "aria-label": "Agente" });
    modelos().forEach(function (p) {
      if (p[0] === "orchestrator") {
        var puesto = modeloActual === "orchestrator";
        agenteSegs.append(h("span", { class: "seg-par" },
          h("button", { class: "seg seg-oc", type: "button", "aria-pressed": String(puesto),
            text: "Orchestrator" + (puesto ? " · " + (ls.get("jv_code_ocmodelo") || "auto") : ""),
            onclick: function () {
              if (soloCode()) return;
              if (!puesto) { ls.set("jv_code_modelo", "orchestrator"); pintarSelectorAgente(); }
            } })));
      } else {
        agenteSegs.append(h("button", { class: "seg", type: "button", "aria-pressed": String(modeloActual === p[0]), text: p[1],
          onclick: function () {
            if (soloCode()) return;
            ls.set("jv_code_modelo", p[0]); pintarSelectorAgente();
          } }));
      }
    });
    agenteNodo.append(agenteSegs);

    agenteNodo.append(h("h3", { text: "Esfuerzo" }));
    var eSegs = h("div", { class: "segs", role: "group", "aria-label": "Esfuerzo" });
    ESFUERZOS.forEach(function (p) {
      var esfActual = ls.get("jv_code_esfuerzo") || "medium";
      eSegs.append(h("button", { class: "seg", type: "button", "aria-pressed": String(esfActual === p[0]), text: p[1],
        onclick: function () { ls.set("jv_code_esfuerzo", p[0]); pintarSelectorAgente(); } }));
    });
    agenteNodo.append(eSegs);

    agenteNodo.append(h("h3", { text: "Permisos" }));
    var mSegs = h("div", { class: "segs", role: "group", "aria-label": "Permisos" });
    MODOS.forEach(function (p) {
      var modoActual = ls.get("jv_code_modo") || "auto";
      mSegs.append(h("button", { class: "seg", type: "button", "aria-pressed": String(modoActual === p[0]), text: p[1],
        onclick: function () { ls.set("jv_code_modo", p[0]); pintarSelectorAgente(); } }));
    });
    agenteNodo.append(mSegs);
  }
  function cuerpoCrear(pr) {
    var cu = { cwd: pr.carpeta };
    var modelo = soloCode() ? "orchestrator" : (ls.get("jv_code_modelo") || "sonnet");
    cu.modelo = modelo;
    cu.esfuerzo = ls.get("jv_code_esfuerzo") || "medium";
    cu.modo = ls.get("jv_code_modo") || "auto";
    if (modelo === "orchestrator") {
      cu.oc_modelo = ls.get("jv_code_ocmodelo") || "auto";
      cu.variante = ls.get("jv_code_variante") || "";
    }
    if (pr.maquina && pr.maquina !== "servidor") cu.maquina = pr.maquina;
    return cu;
  }
  function filaSesion(id, titulo, meta, viva, ir) {
    var f = h("button", { class: "proy-ses" + (viva ? " viva" : ""), type: "button" },
      h("span", { class: "proy-punto" }),
      h("span", { class: "proy-ses-cuerpo" }, h("span", { class: "proy-ses-tit", text: titulo || "Sin título" }), h("span", { class: "proy-ses-meta", text: meta })),
      icono("chev"));
    f.addEventListener("click", function () { ir(f); });
    return f;
  }
  function detalle(id) {
    var volver = h("button", { class: "proy-volver", type: "button", "aria-label": "Volver a Proyectos" }, "‹ Proyectos");
    volver.addEventListener("click", function () { location.hash = "#proyectos"; });
    var cuerpo = h("div", { class: "proy-det" });
    var mc = marco("…"); quitarTop(); mc.sub(""); mc.acciones(null);
    mc.nodo.insertBefore(h("div", { class: "proy-top" }, volver), mc.cab);
    mc.contenido(cuerpo);
    poner(cuerpo, esqueleto(2));
    btnNueva.hidden = true; titulo.textContent = "…"; subNodo.textContent = ""; modoDetalle = true;
    Promise.all([api("/api/code/proy_lista"), api("/api/code/sesiones").catch(function () { return {}; })]).then(function (rs) {
      var pr = (rs[0].proyectos || []).filter(function (x) { return x.id === id; })[0];
      if (!pr) {
        titulo.textContent = "No encontrado";
        poner(cuerpo, estado("vacio", { titulo: "No encontré ese proyecto", texto: "Puede que lo hayas quitado.", accion: "Volver a Proyectos" }, function () { location.hash = "#proyectos"; }));
        return;
      }
      var vivasIds = pr.sesiones || [];
      var vivas = (rs[1].vivas || []).filter(function (x) { return vivasIds.indexOf(x.id) >= 0 || (x.cwd && (x.maquina || "servidor") === pr.maquina && dentro(x.cwd, pr.carpeta)); });
      var ant = (rs[1].anteriores || []).filter(function (x) { return x.cwd && dentro(x.cwd, pr.carpeta) && !vivas.some(function (w) { return w.id === x.id; }); });
      proyActual = pr;
      titulo.textContent = pr.nombre;
      subNodo.textContent = pr.maquina + " · " + (vivas.length === 1 ? "1 activa" : vivas.length + " activas");
      var err = h("p", { class: "proy-err", role: "alert", hidden: true });
      var nueva = h("button", { class: "btn primary proy-nueva-ses", type: "button", text: "Nueva sesión aquí" });
      nueva.addEventListener("click", function () { abrirSesion(nueva, err); });
      nueva.addEventListener("pointerenter", function () { if (!nueva.disabled) orbeA("escucha"); });
      nueva.addEventListener("pointerleave", function () { if (!nueva.disabled) orbeA(null); });
      agenteNodo = h("div", { class: "proy-selector-agente" });
      var principal = h("div", { class: "proy-principal" },
        h("p", { class: "proy-ruta", title: pr.carpeta, text: corta(pr.carpeta) }), nueva, err, agenteNodo);
      var sec = function (t, filas, vacioTxt) {
        return h("div", { class: "proy-sec" }, h("h2", { text: t }), filas.length ? h("div", {}, filas) : h("p", { class: "proy-hint", text: vacioTxt }));
      };
      var usados = h("div", { class: "proy-chips proy-estudios-usados" }), editarEst = h("div", { class: "proy-estudios-editar", hidden: true });
      function pintarUsados() {
        usados.replaceChildren();
        estudiosDisponibles().then(function (cat) {
          (pr.estudios || []).forEach(function (t) {   // desde acá se abre la página de cada estudio
            usados.append(h("button", { type: "button", class: "proy-chip proy-chip-estudio", "data-tema": t, text: tituloEstudio(cat, t), onclick: function () { if (window.JVEstudio && window.JVEstudio.abrir) window.JVEstudio.abrir(t); else location.hash = "#estudio"; } }));
          });
          if (!(pr.estudios || []).length) usados.append(h("span", { class: "proy-hint", text: cat.length ? "Sin estudios: elegí los que usa este proyecto." : "Sin estudios." }));
          if (cat.length && !editarEst.firstChild) editarEst.append(selectorEstudios(pr.estudios || [], function (v) {
            api("/api/code/proy_estudios", { method: "POST", body: { id: pr.id, estudios: v } }).then(function (r) { pr.estudios = r.proyecto.estudios || []; pintarUsados(); toast("Estudios guardados."); })
              .catch(function (e) { toast(textoError(e, "No se pudieron guardar los estudios.")); });
          }, function () { return pr.nombre; }));
        });
      }
      pintarUsados();
      var botEditar = h("button", { type: "button", class: "btn ghost small proy-editar-est", text: "Cambiar estudios", onclick: function () { editarEst.hidden = !editarEst.hidden; } });
      principal.append(
        h("div", { class: "proy-sec proy-sec-estudios" }, h("h2", { text: "Estudios" }), usados, botEditar, editarEst),
        sec("Activas", vivas.map(function (x) { return filaSesion(x.id, x.titulo, x.estado || "viva", true, function () { location.hash = "#code=" + x.id; }); }), "Todavía no hay sesiones acá."),
        sec("Anteriores", ant.slice(0, 5).map(function (x) { return filaSesion(x.id, x.titulo, x.fecha ? String(x.fecha).slice(0, 16).replace("T", " ") : "", false, function (f) { retomar(x.id, f); }); }), "Nada anterior."));
      function nodoRecurso(r) {
        var item = h("div", { class: "rec-item", "data-id": r.id, "data-tipo": r.tipo });
        var borrar = h("button", { class: "rec-borrar", type: "button", "aria-label": "Quitar" }, icono("basura"));
        var timer = 0;
        borrar.addEventListener("click", function (e) {
          e.stopPropagation();
          if (!borrar.classList.contains("armed")) {
            borrar.classList.add("armed");
            borrar.textContent = "\u00bfSeguro?";
            timer = setTimeout(function () {
              if (borrar.isConnected) { borrar.classList.remove("armed"); borrar.replaceChildren(icono("basura")); }
            }, 3000);
            return;
          }
          clearTimeout(timer);
          borrar.disabled = true;
          api("/api/code/proy_rec_borrar", { method: "POST", body: { id: pr.id, rid: r.id } }).then(function () {
            item.remove();
          }).catch(function (e2) {
            borrar.disabled = false;
            borrar.classList.remove("armed");
            borrar.replaceChildren(icono("basura"));
            toast(textoError(e2, "No se pudo quitar el recurso."));
          });
        });
        if (r.tipo === "fuente") {
          item.append(h("a", { class: "rec-titulo rec-link", href: r.ref, target: "_blank", rel: "noopener noreferrer", text: r.titulo }), borrar);
        } else if (r.tipo === "archivo") {
          item.append(h("a", { class: "rec-titulo rec-link", href: r.ref, download: true, text: r.titulo }), borrar);
        } else if (r.tipo === "imagen") {
          item.append(h("img", { class: "rec-img", src: r.ref, alt: r.titulo, loading: "lazy" }), h("div", { class: "rec-titulo", text: r.titulo }), borrar);
        } else if (r.tipo === "plan") {
          var textoCache = (r.texto != null) ? r.texto : null;
          var tit = h("button", { class: "rec-titulo", type: "button", text: r.titulo });
          tit.addEventListener("click", function () {
            var pre = item.querySelector(".rec-texto-ver");
            if (pre) { pre.remove(); return; }
            if (textoCache != null) {
              var preElCache = h("pre", { class: "rec-texto-ver", text: textoCache });
              item.insertBefore(preElCache, borrar);
              return;
            }
            var preEl = h("pre", { class: "rec-texto-ver", text: "\u2026" });
            item.insertBefore(preEl, borrar);
            api("/api/code/proy_rec_ver", { method: "POST", body: { id: pr.id, rid: r.id } }).then(function (res) {
              var t = (res && res.recurso && res.recurso.texto != null) ? res.recurso.texto : "";
              textoCache = t;
              preEl.textContent = t;
            }).catch(function (e2) {
              preEl.remove();
              toast(textoError(e2, "No pude abrir el plan."));
            });
          });
          item.append(tit, borrar);
        } else {
          item.append(h("span", { class: "rec-titulo", text: r.titulo }), borrar);
        }
        return item;
      }
      var recItems = h("div", { class: "rec-items" });
      if (pr.recursos && pr.recursos.length) pr.recursos.forEach(function (r) { recItems.append(nodoRecurso(r)); });
      else recItems.append(h("p", { class: "proy-hint", text: "Todav\u00eda no hay recursos." }));

      var recTipoActual = null;
      var recTitulo = h("input", { id: "rec-titulo", class: "field", type: "text", placeholder: "T\u00edtulo", maxlength: "80", autocomplete: "off" });
      var recTexto = h("textarea", { id: "rec-texto", class: "field", maxlength: "20000", rows: "4", placeholder: "Texto del plan" });
      var recRef = h("input", { id: "rec-ref", class: "field", type: "url", placeholder: "https://\u2026" });
      var recGuardar = h("button", { id: "rec-guardar", class: "btn primary", type: "submit", text: "Guardar" });
      var recErr = h("p", { id: "rec-err", role: "alert", hidden: true });
      var recForm = h("form", { id: "rec-form", class: "rec-form", hidden: true },
        h("div", { class: "fila" }, h("label", { for: "rec-titulo", text: "T\u00edtulo" }), recTitulo),
        h("div", { class: "fila" }, recTexto),
        h("div", { class: "fila" }, recRef),
        recErr,
        h("div", { class: "pie" }, recGuardar));
      function cerrarRecForm() {
        recForm.hidden = true; recTipoActual = null;
        recTitulo.value = ""; recTexto.value = ""; recRef.value = "";
        recErr.hidden = true; recErr.textContent = "";
      }
      function configurarRecForm(tipo) {
        recTipoActual = tipo;
        recForm.hidden = false;
        recErr.hidden = true; recErr.textContent = "";
        if (tipo === "plan") { recTexto.hidden = false; recRef.hidden = true; }
        else { recTexto.hidden = true; recRef.hidden = false; }
        recTitulo.focus();
      }
      recForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var tipo = recTipoActual;
        var titulo = recTitulo.value.trim();
        var body = { id: pr.id, tipo: tipo, titulo: titulo };
        if (tipo === "plan") body.texto = recTexto.value; else body.ref = recRef.value;
        recErr.hidden = true;
        recGuardar.disabled = true; recGuardar.textContent = "Guardando\u2026";
        orbeA("piensa");
        api("/api/code/proy_rec_agregar", { method: "POST", body: body }).then(function (res) {
          cerrarRecForm();
          var r = res && res.recurso;
          if (r) {
            var hint = recItems.querySelector(".proy-hint"); if (hint) hint.remove();
            recItems.append(nodoRecurso(r));
          }
          toast("Agregado.");
          orbeA(null);
        }).catch(function (e2) {
          orbeA(null);
          recErr.textContent = textoError(e2, "No se pudo agregar.");
          recErr.hidden = false;
        }).then(function () {
          recGuardar.disabled = false; recGuardar.textContent = "Guardar";
        });
      });

      var recAddPlan = h("button", { id: "rec-add-plan", class: "btn ghost", type: "button", text: "Plan" });
      var recAddFuente = h("button", { id: "rec-add-fuente", class: "btn ghost", type: "button", text: "Fuente" });
      var recArchivo = h("input", { id: "rec-archivo", type: "file", class: "oculto" });
      var recLabelArchivo = h("label", { class: "btn ghost small", text: "Archivo" }, recArchivo);
      var recAcciones = h("div", { class: "rec-acciones" }, recAddPlan, recAddFuente, recLabelArchivo);
      recAddPlan.addEventListener("click", function () {
        if (!recForm.hidden && recTipoActual === "plan") cerrarRecForm();
        else configurarRecForm("plan");
      });
      recAddFuente.addEventListener("click", function () {
        if (!recForm.hidden && recTipoActual === "fuente") cerrarRecForm();
        else configurarRecForm("fuente");
      });
      recArchivo.addEventListener("change", function () {
        var file = recArchivo.files && recArchivo.files[0];
        if (!file) { recArchivo.value = ""; return; }
        if (file.size > 12 * 1024 * 1024) { toast("Pesa m\u00e1s de 12 MB."); recArchivo.value = ""; return; }
        var fd = new FormData(); fd.append("archivo", file); fd.append("proyecto", pr.id);
        orbeA("piensa");
        api("/api/proyecto_subir", { method: "POST", body: fd }).then(function (res) {
          orbeA(null);
          var r = res && res.recurso;
          if (r) {
            var hint = recItems.querySelector(".proy-hint"); if (hint) hint.remove();
            recItems.append(nodoRecurso(r));
          }
          toast("Agregado.");
        }).catch(function (e2) {
          orbeA(null);
          toast(textoError(e2, "No se pudo subir el archivo."));
        }).then(function () { recArchivo.value = ""; });
      });

      var recSec = h("div", { class: "proy-sec", id: "proy-rec" },
        h("h2", { text: "Recursos" }),
        recAcciones,
        recForm,
        recItems);

      var peligro = h("div", { class: "proy-peligro" },
        h("p", { class: "proy-hint", text: "Quitar el proyecto no borra la carpeta ni las sesiones." }));
      var quitar = h("button", { class: "btn danger small proy-quitar", type: "button", text: "Quitar proyecto" });
      var desq = function () { delete quitar.dataset.armado; quitar.classList.remove("armado"); quitar.textContent = "Quitar proyecto"; btnOrbe.classList.remove("alerta"); };
      quitar.addEventListener("click", function () {
        if (!quitar.dataset.armado) { quitar.dataset.armado = "1"; quitar.classList.add("armado"); quitar.textContent = "¿Seguro? Tocá de nuevo"; btnOrbe.classList.add("alerta"); apuntar(quitar); setTimeout(desq, 3000); return; }
        quitar.classList.remove("armado"); btnOrbe.classList.remove("alerta");
        orbeA("piensa");
        api("/api/code/proy_borrar", { method: "POST", body: { id: pr.id } }).then(function () { orbeA(null); toast("Proyecto quitado."); location.hash = "#proyectos"; })
          .catch(function (e) { orbeA(null); toast(textoError(e, "No se pudo quitar el proyecto.")); });
      });
      peligro.append(quitar);
      pintarSelectorAgente();
      poner(cuerpo, [principal, recSec, peligro]);
    }).catch(function (e) {
      titulo.textContent = "Proyecto";
      poner(cuerpo, estado("error", { titulo: "No pude cargar el proyecto" }, function () { detalle(id); }));
      toast(textoError(e, "No se pudo cargar el proyecto."));
    });
  }
  function abrirSesion(btn, err) {
    if (btn.disabled) return;
    btn.disabled = true; btn.textContent = "Abriendo…"; err.hidden = true; orbeA("piensa"); apuntar(btn);
    api("/api/code/crear", { method: "POST", body: cuerpoCrear(proyActual) }).then(function (r) { window.JVOrbe.pulso(orbe, 1); setTimeout(function () { orbeA(null); location.hash = "#code=" + r.sesion.id; }, 350); })
      .catch(function (e) { orbeA(null); err.textContent = textoError(e, "No pude crear la sesión."); err.hidden = false; btn.disabled = false; btn.textContent = "Nueva sesión aquí"; });
  }
  function retomar(sid, fila) {
    fila.disabled = true; orbeA("piensa");
    api("/api/code/retomar", { method: "POST", body: { id: sid } }).then(function (r) { orbeA(null); location.hash = "#code=" + r.sesion.id; })
      .catch(function (e) { orbeA(null); fila.disabled = false; toast(textoError(e, "No pude retomarla.")); });
  }

  var abrirAlEntrar = false;
  function cargar() {
    if (!lt()) { import("/vistas/lista.js").then(cargar); return; }
    agenteNodo = null;
    apuntar(null); btnOrbe.classList.remove("alerta");
    var did = idRuta();
    if (did) { orbeA(null); return detalle(did); }
    modoDetalle = false; proyActual = null; btnNueva.hidden = false; titulo.textContent = "Proyectos";
    var abrir = abrirAlEntrar;
    abrirAlEntrar = false;
    lista = h("div", { class: "proy-lista" });
    var mc = marco("Proyectos"); quitarTop(); mc.acciones(btnNueva);
    mc.contenido([nodoForm(), lista]);   // se rearma en cada entrada: limpiar() de app.js vacía las vistas .pad (re-login)
    poner(lista, esqueleto(3));
    api("/api/code/proy_lista").then(function (r) {
      var proyectos = r.proyectos || [];
      subNodo.textContent = proyectos.length ? proyectos.length + (proyectos.length === 1 ? " proyecto" : " proyectos") : "";
      poner(lista, proyectos.length ? proyectos.map(nodoTarjeta) : estado("vacio", { titulo: "Sin proyectos todavía", texto: "Creá el primero con el botón «Nuevo proyecto»." }));
      var nueva = lista.querySelector(".proy-tarjeta.nueva");
      if (nombreNuevo) { exito(nueva); if (nueva) setTimeout(function () { nueva.classList.remove("nueva"); }, 1300); }
      nombreNuevo = "";
      if (abrir) abrirForm();
    }).catch(function (e) {
      toast(textoError(e, "No se pudieron cargar los proyectos."));
      poner(lista, estado(navigator.onLine === false ? "offline" : "error", { titulo: "No pude cargar los proyectos" }, cargar));
      if (abrir) abrirForm();
    });
  }

  /* ---------- Encabezado y armado ---------- */
  var btnNueva = boton("Nuevo proyecto", "primary", function () {
    if (location.hash !== "#proyectos") { abrirAlEntrar = true; location.hash = "#proyectos"; }
    else abrirForm();
  });
  btnNueva.id = "proy-nueva";

  var btnOrbe = h("button", { type: "button", class: "proy-orbe", "aria-label": "Nuevo proyecto" }, orbe);
  btnOrbe.addEventListener("click", function () {
    if (!modoDetalle) { btnNueva.click(); return; }
    var b = v.querySelector(".proy-nueva-ses"), e = v.querySelector(".proy-principal .proy-err");
    if (b && e && proyActual) abrirSesion(b, e);
  });
  // titulo y subNodo escriben en el marco (M): el resto del archivo los sigue usando como antes
  subNodo = { set textContent(x) { if (M) M.sub(x); } };
  titulo = { set textContent(x) { if (M) M.titulo(x); } };

  /* Botón "+" de la fila de la barra: abre el formulario (sin navegar de nuevo si ya estamos en la página). */
  var mas = document.getElementById("proy-mas");
  if (mas) {
    mas.addEventListener("click", function (e) {
      e.stopPropagation();
      if (location.hash === "#proyectos") abrirForm();
      else { abrirAlEntrar = true; location.hash = "#proyectos"; }
    });
  }

  window.JVProyectos = { cargar: cargar, abrirForm: abrirForm };
  // proyectos.js carga después de que app.js pudo resolver la ruta: si la vista ya quedó elegida (recarga en #proyectos), su cargar() no llegó (mismo bug que fichas.js, 2026-11-13)
  if (!v.hidden) cargar();
})();
