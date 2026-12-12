/* Programadas: tareas que un agente hace solo a cierto día y hora. API: app/CONTRATO.md "Tareas programadas". Solo el dueño.
   Igual que el resto del front: nada de innerHTML, todo con h() y textContent. Ruta por hash: #programadas. */
(function () {
  "use strict";

  var J = window.JV, h = J.h, poner = J.poner, api = J.api, toast = J.toast, textoError = J.textoError;
  var v = document.querySelector("#v-programadas");
  if (!v) return;

  var DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"], DIA3 = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
  var ESTADO = { corriendo: "Corriendo", esperando: "Te espera", ok: "Salió bien", fallo: "Falló", cancelada: "Cancelada", saltada: "Saltada" };
  var E = { menu: null, lista: null, maximo: 20, ahora: null, form: null, formNodo: null, abierta: null, historial: {}, conf: null }, timer = 0, gen = 0;

  function el(tag, clase, texto) { return h(tag, { class: clase, text: texto }); }
  function fallo(e) { toast(textoError(e, "No se pudo guardar.")); }
  function post(ruta, cuerpo) { return api("/api/programadas/" + ruta, { method: "POST", body: cuerpo }); }
  function dos(n) { return (n < 10 ? "0" : "") + n; }
  function fecha(iso) {   // "jue 13/11 09:00" (hora de Argentina, sin zona: el server manda la hora ya en su reloj)
    if (!iso) return "";
    var m = /^(\d+)-(\d+)-(\d+)T(\d+):(\d+)/.exec(iso);
    if (!m) return iso;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    return DIA3[(d.getDay() + 6) % 7] + " " + dos(+m[3]) + "/" + dos(+m[2]) + " " + m[4] + ":" + m[5];
  }
  function hace(iso) {
    var a = E.ahora && Date.parse(E.ahora), t = iso && Date.parse(iso);
    if (!a || !t) return fecha(iso);
    var min = Math.round((a - t) / 60000);
    if (min < 1) return "recién";
    if (min < 60) return "hace " + min + " min";
    if (min < 1440) return "hace " + Math.round(min / 60) + " h";
    return fecha(iso);
  }
  function cuando(p) {
    var hh = p.hora;
    if (p.repeticion === "una") return "Una vez, " + p.fecha.split("-").reverse().join("/") + " a las " + hh;
    if (p.repeticion === "diaria") return "Todos los días a las " + hh;
    if (p.repeticion === "semanal") return "Todos los " + DIAS[p.dias[0]] + " a las " + hh;
    if (p.repeticion === "dias") return p.dias.map(function (d) { return DIA3[d]; }).join(", ") + " a las " + hh;
    return "El día " + p.dia_mes + " de cada mes a las " + hh;
  }

  // Marco común de vista (app/vistas/lista.js): cabecera con H1 serif + acciones y estados cargando / vacío / error. El módulo carga después: import dinámico.
  function lt() { return (J.nucleo && J.nucleo.lista) || null; }
  function marco() { return lt().marco(v, { titulo: "Programadas", clase: "programadas" }); }

  /* ---------- Carga ---------- */
  function cargar() {
    if (!lt()) { var g0 = gen; import("/vistas/lista.js").then(function () { if (g0 === gen) cargar(); }); return; }
    var g = ++gen;
    if (!E.lista) marco().cargando(3);   // primera carga: esqueleto, no en blanco
    api("/api/programadas").then(function (d) {
      if (g !== gen) return;
      E.lista = d.programadas; E.maximo = d.maximo; E.ahora = d.ahora;
      pintar();
      clearTimeout(timer);
      timer = setTimeout(function () { if (!v.hidden && !E.form && E.menu == null) cargar(); }, 20000);   // se refresca solo mientras se mira
    }).catch(function (e) {
      if (g !== gen) return;
      if (E.lista) { clearTimeout(timer); timer = setTimeout(function () { if (!v.hidden && !E.form) cargar(); }, 20000); return; }   // ya hay datos: se sigue viendo lo último y se reintenta solo
      marco().error({ texto: textoError(e, "No se pudo cargar."), alAccion: cargar });
    });
  }
  function salir() { gen++; clearTimeout(timer); }
  function recargar() { E.historial = {}; cargar(); }

  /* ---------- Formulario ---------- */
  function formulario(p) {
    var f = { titulo: h("input", { type: "text", maxlength: "80", value: p ? p.titulo : "", placeholder: "Revisar las noticias", autocomplete: "off" }),
      texto: h("textarea", { rows: "4", maxlength: "2000", placeholder: "Qué tiene que hacer el agente, con el contexto que necesite" }),
      modo: h("select", {}, h("option", { value: "normal", text: "Normal: prepara un plan y espera tu aprobación" }), h("option", { value: "lectura", text: "Solo lectura: lee y entrega un informe" })),
      rep: h("select", {}, [["diaria", "Todos los días"], ["dias", "Días de la semana"], ["semanal", "Una vez por semana"], ["mensual", "Una vez al mes"], ["una", "Una sola vez"]]
        .map(function (o) { return h("option", { value: o[0], text: o[1] }); })),
      hora: h("input", { type: "time", value: p ? p.hora : "09:00", required: "" }), fecha: h("input", { type: "date", value: p ? p.fecha : "" }),
      mes: h("input", { type: "number", min: "1", max: "31", inputmode: "numeric", value: p && p.dia_mes ? String(p.dia_mes) : "1" }) };
    f.texto.value = p ? p.texto : "";
    f.modo.value = p ? p.modo : "normal"; f.rep.value = p ? p.repeticion : "diaria";
    var dias = p ? p.dias.slice() : [];
    var botones = DIAS.map(function (d, i) {
      var b = h("button", { type: "button", class: "prg-dia", "aria-pressed": String(dias.indexOf(i) >= 0), "aria-label": d, text: DIA3[i] });
      b.addEventListener("click", function () {
        if (f.rep.value === "semanal") dias.length = 0;
        var k = dias.indexOf(i);
        if (k >= 0) dias.splice(k, 1); else dias.push(i);
        sync();
      });
      return b;
    });
    var cDias = h("div", { class: "prg-campo" }, el("span", "", "Días"), h("div", { class: "prg-dias" }, botones));
    var cFecha = h("label", { class: "prg-campo" }, el("span", "", "Fecha"), f.fecha), cMes = h("label", { class: "prg-campo" }, el("span", "", "Día del mes"), f.mes);
    var err = el("p", "prg-err"); err.hidden = true;
    function sync() {
      var r = f.rep.value;
      cDias.hidden = r !== "dias" && r !== "semanal"; cFecha.hidden = r !== "una"; cMes.hidden = r !== "mensual";
      botones.forEach(function (b, i) { b.setAttribute("aria-pressed", String(dias.indexOf(i) >= 0)); });
    }
    f.rep.addEventListener("change", function () { if (f.rep.value === "semanal" && dias.length > 1) dias.length = 1; sync(); });
    sync();
    function guardar() {
      var cuerpo = { titulo: f.titulo.value, texto: f.texto.value, modo: f.modo.value, repeticion: f.rep.value, hora: f.hora.value };
      if (f.rep.value === "una") cuerpo.fecha = f.fecha.value;
      if (f.rep.value === "dias" || f.rep.value === "semanal") cuerpo.dias = dias.slice().sort();
      if (f.rep.value === "mensual") cuerpo.dia_mes = parseInt(f.mes.value, 10) || null;
      if (p) cuerpo.id = p.id;
      err.hidden = true;
      return post("guardar", cuerpo).then(function () { E.form = null; E.formNodo = null; toast(p ? "Cambios guardados." : "Tarea creada."); recargar(); },
        function (e) { err.textContent = textoError(e, "No se pudo guardar."); err.hidden = false; });
    }
    return h("form", { class: "prg-form", novalidate: "", onsubmit: function (e) { e.preventDefault(); } },
      el("h2", "prg-h2", p ? "Editar tarea" : "Nueva tarea"),
      h("label", { class: "prg-campo" }, el("span", "", "Título"), f.titulo),
      h("label", { class: "prg-campo" }, el("span", "", "Encargo"), f.texto),
      h("label", { class: "prg-campo" }, el("span", "", "Modo"), f.modo),
      h("label", { class: "prg-campo" }, el("span", "", "Cuándo"), f.rep),
      cDias, cFecha, cMes,
      h("label", { class: "prg-campo" }, el("span", "", "Hora (Argentina)"), f.hora),
      el("p", "prg-nota", "Corre sin que mires: no puede desplegar, borrar, publicar, gastar ni escribirle a otras personas. Si necesita un sí o un no, espera y te avisa."),
      err,
      h("div", { class: "prg-fila" },
        J.boton("Guardar", "primary", guardar),
        h("button", { class: "btn ghost small", type: "button", onclick: function () { E.form = null; E.formNodo = null; pintar(); } }, "Cancelar")));
  }

  /* ---------- Tarjetas ---------- */
  function chip(p) {
    var clase = !p.activa ? "pausada" : p.ultimo_estado === "esperando" ? "espera" : p.ultimo_estado === "corriendo" ? "corre" : "activa";
    return el("span", "prg-chip prg-" + clase, !p.activa ? "Pausada" : p.ultimo_estado === "esperando" ? "Te espera" : p.ultimo_estado === "corriendo" ? "Corriendo" : "Activa");
  }
  function corrida(c) {
    return h("li", { class: "prg-corrida prg-c-" + c.estado },
      h("div", { class: "prg-c-cab" }, el("span", "prg-c-estado", ESTADO[c.estado] || c.estado), el("span", "prg-sub", fecha(c.inicio) + (c.manual ? " · a mano" : ""))),
      c.resultado ? el("p", "prg-c-res", c.resultado) : null,
      c.sesion ? h("a", { class: "prg-link", href: "#code=" + c.sesion }, "Abrir la sesión") : null);
  }
  function historial(p) {
    var cuerpo = h("ul", { class: "prg-historial", "aria-label": "Últimas corridas" });
    var h0 = E.historial[p.id];
    if (!h0) {
      cuerpo.append(el("li", "prg-sub", "Cargando…"));
      api("/api/programadas/ver?id=" + p.id).then(function (d) { E.historial[p.id] = d.corridas; if (E.abierta === p.id) pintar(); }, function () { cuerpo.replaceChildren(el("li", "prg-sub", "No se pudo cargar el historial.")); });
    } else poner(cuerpo, h0.length ? h0.map(corrida) : el("li", "prg-sub", "Todavía no corrió."));
    return cuerpo;
  }
  function accion(p, ruta, cuerpo, ok) {
    return post(ruta, cuerpo || { id: p.id }).then(function () { if (ok) toast(ok); recargar(); }, fallo);
  }
  function cerrarMenus() {
    E.menu = null;
    [].forEach.call(v.querySelectorAll(".prg-menu"), function (m) { m.hidden = true; });
    [].forEach.call(v.querySelectorAll(".prg-mas"), function (b) { b.setAttribute("aria-expanded", "false"); });
  }
  document.addEventListener("pointerdown", function (e) { if (E.menu != null && !(e.target.closest && e.target.closest(".prg-menu-wrap"))) cerrarMenus(); });
  function tarjeta(p) {
    var abierta = E.abierta === p.id, confirmando = E.conf === p.id, menuAbierto = E.menu === p.id;
    var borrar = h("button", { class: "btn small danger prg-item" + (confirmando ? " armed" : ""), type: "button", role: "menuitem", text: confirmando ? "¿Borrar? Tocá de nuevo" : "Borrar" });
    borrar.addEventListener("click", function () {
      if (!confirmando) { E.conf = p.id; pintar(); setTimeout(function () { if (E.conf === p.id) { E.conf = null; if (!v.hidden) pintar(); } }, 3500); return; }
      E.conf = null; E.menu = null; accion(p, "borrar", null, "Tarea borrada.");
    });
    var editar = h("button", { class: "btn ghost small prg-item", type: "button", role: "menuitem", onclick: function () { E.menu = null; E.form = p; E.formNodo = null; pintar(); if (E.formNodo) E.formNodo.scrollIntoView({ block: "nearest" }); } }, "Editar");
    var hist = h("button", { class: "btn ghost small prg-item", type: "button", role: "menuitem", onclick: function () { E.menu = null; E.abierta = abierta ? null : p.id; pintar(); } }, abierta ? "Ocultar historial" : "Historial");
    var items = [editar, hist, borrar];
    var menu = h("div", { class: "prg-menu", role: "menu", "aria-label": "Más acciones", hidden: menuAbierto ? null : "" }, items);
    var mas = h("button", { class: "btn ghost prg-mas", type: "button", "aria-haspopup": "menu", "aria-expanded": String(menuAbierto), "aria-label": "Más acciones de " + p.titulo }, "···");
    mas.addEventListener("click", function () {
      var abrir = menu.hidden; cerrarMenus();
      if (abrir) { E.menu = p.id; menu.hidden = false; mas.setAttribute("aria-expanded", "true"); editar.focus(); }
    });
    var envoltorio = h("div", { class: "prg-menu-wrap" }, mas, menu);
    envoltorio.addEventListener("keydown", function (e) {
      var i = items.indexOf(document.activeElement);
      if (e.key === "Escape" && E.menu === p.id) { e.preventDefault(); e.stopPropagation(); cerrarMenus(); mas.focus(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (menu.hidden) { if (e.target === mas) { e.preventDefault(); mas.click(); } return; }
        e.preventDefault(); items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
      } else if (e.key === "Tab" && !menu.hidden) {
        if ((e.shiftKey && document.activeElement === mas) || (!e.shiftKey && document.activeElement === borrar)) cerrarMenus();
      }
    });
    return h("article", { class: "prg-tarjeta" + (p.activa ? "" : " prg-off"), "data-id": String(p.id) },
      h("div", { class: "prg-cab" }, h("div", { class: "prg-grow" }, el("div", "prg-titulo", p.titulo), el("div", "prg-sub", cuando(p) + (p.modo === "lectura" ? " · solo lectura" : ""))), chip(p)),
      p.activa && p.proxima ? el("div", "prg-prox", "Próxima: " + fecha(p.proxima)) : null,
      p.ultima ? h("div", { class: "prg-ult" }, el("span", "prg-sub", "Última: " + hace(p.ultima) + (p.ultimo_estado ? " · " + (ESTADO[p.ultimo_estado] || p.ultimo_estado) : "")),
        p.ultimo_resultado && p.ultimo_estado !== "corriendo" ? el("p", "prg-res", p.ultimo_resultado) : null) : null,
      !p.activa && p.fallos >= 3 ? el("div", "prg-aviso", "Se pausó sola: falló 3 veces seguidas.") : null,
      h("div", { class: "prg-fila" },
        J.boton("Correr ahora", "primary", function () { return post("correr", { id: p.id }).then(function () { toast("Lanzada: aparece en el Pizarrón."); recargar(); }, fallo); }),
        J.boton(p.activa ? "Pausar" : "Reanudar", "ghost", function () { return accion(p, "pausar", { id: p.id, activa: !p.activa }, p.activa ? "Pausada." : "Reanudada."); }),
        envoltorio),
      abierta ? historial(p) : null);
  }

  /* ---------- Pantalla ---------- */
  function pintar() {
    var activas = E.lista.filter(function (p) { return p.activa; }).length, m = marco();
    function abrirNueva() { E.form = {}; E.formNodo = null; pintar(); if (E.formNodo) E.formNodo.scrollIntoView({ block: "nearest" }); }
    m.sub(E.lista.length ? activas + " de " + E.maximo + " activas" : "Un agente hace el encargo solo, a la hora que elijas.");
    m.acciones(h("button", { class: "btn primary", type: "button", onclick: abrirNueva }, J.icono("plus"), "Nueva"));
    m.contenido([
      el("p", "prg-nota prg-solo-leen", "Por ahora las tareas solo leen e informan."),
      E.form ? (E.formNodo = E.formNodo || formulario(E.form.id ? E.form : null)) : null,
      E.lista.length ? h("div", { class: "prg-lista" }, E.lista.map(tarjeta))
        : (E.form ? null : lt().vacioNodo({ titulo: "Sin tareas programadas", texto: "Tocá Nueva, o pedile a Astra: \"todos los lunes a las 9 revisame el correo\"." }))]);
  }

  window.JVProgramadas = { cargar: cargar, salir: salir };
  // programadas.js carga después de que app.js resolvió la ruta: si la vista ya quedó elegida (recarga en #programadas), su cargar() no llegó (2026-11-13, igual que fichas.js)
  var vPrg = document.getElementById("v-programadas");
  if (vPrg && !vPrg.hidden) cargar();
})();
