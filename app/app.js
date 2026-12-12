/* Astra: frontend sin frameworks ni build. Habla con el server según CONTRATO.md.
   Todo el texto que llega del server se pone con textContent o nodos de texto, nunca con innerHTML. */
(function () {
  "use strict";

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var NS = "http://www.w3.org/2000/svg";
  var VISTAS = ["chat", "panel", "avisos", "informes", "ajustes", "code", "mapa", "buendia", "proyectos", "armado", "programadas", "estudio", "cuentas"];  var TITULOS = { chat: "Chat", panel: "Panel", avisos: "Avisos", informes: "Informes", ajustes: "Ajustes", code: "Code", mapa: "Pizarrón", buendia: "Buen día", proyectos: "Proyectos", armado: "Armado", programadas: "Programadas", estudio: "Estudio", cuentas: "Cuentas" };
  var appEl = $("#app"), ladoMini = $("#lado-mini"), ladoAbrir = $("#lado-abrir"), ladoVelo = $("#lado-velo");

  function ladoAbierto() { return appEl.classList.contains("ver-lado"); }
  function abrirLado() {
    if (matchMedia("(min-width: 820px)").matches) return;
    if (location.hash !== "#inicio") history.pushState({ inicio: true }, "", "#inicio");
    appEl.classList.add("ver-lado");
  }
  function cerrarLado() {
    if (!ladoAbierto()) return;
    appEl.classList.remove("ver-lado");
    if (history.state && history.state.inicio) history.back();   // la abrió el ☰ (hay una entrada nuestra que sacar)
    else if (location.hash === "#inicio") history.replaceState(null, "", "#" + (S.vista || "chat"));   // deep link: no hay entrada previa que quitar
  }
  var MESES_LARGO = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  var MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

  /* ---------- Delegadores: lo que ahora vive en app/vistas/*.js (JV.nucleo lo completa cada módulo al cargarse) ---------- */
  function accion() { return JV.nucleo.accion.apply(null, arguments); }
  function actualizarComposer() { return JV.nucleo.actualizarComposer.apply(null, arguments); }
  function badge() { return JV.nucleo.badge.apply(null, arguments); }
  function cargarAvisos() { return JV.nucleo.cargarAvisos.apply(null, arguments); }
  function cargarCode() { return JV.nucleo.cargarCode.apply(null, arguments); }
  function cargarHistorial() { return JV.nucleo.cargarHistorial.apply(null, arguments); }
  function cargarPanel() { return JV.nucleo.cargarPanel.apply(null, arguments); }
  function cargarRecordatorios() { return JV.nucleo.cargarRecordatorios.apply(null, arguments); }
  function cargarSugeridos() { return JV.nucleo.cargarSugeridos.apply(null, arguments); }
  function cercaDelFondo() { return JV.nucleo.cercaDelFondo.apply(null, arguments); }
  function conectarVoz() { return JV.nucleo.conectarVoz.apply(null, arguments); }
  function enviar() { return JV.nucleo.enviar.apply(null, arguments); }
  function estaSubiendo() { return JV.nucleo.estaSubiendo.apply(null, arguments); }
  function estadoOrbe() { return JV.nucleo.estadoOrbe.apply(null, arguments); }
  function estadoPush() { return JV.nucleo.estadoPush.apply(null, arguments); }
  function irAMensaje() { return JV.nucleo.irAMensaje.apply(null, arguments); }
  function menuAdjuntar() { return JV.nucleo.menuAdjuntar.apply(null, arguments); }
  function mostrarEscribiendo() { return JV.nucleo.mostrarEscribiendo.apply(null, arguments); }
  function narrar() { return JV.nucleo.narrar.apply(null, arguments); }
  function nivelDeVoz() { return JV.nucleo.nivelDeVoz.apply(null, arguments); }
  function partirFrases() { return JV.nucleo.partirFrases.apply(null, arguments); }
  function pintarAjustes() { return JV.nucleo.pintarAjustes.apply(null, arguments); }
  function pintarAvisos() { return JV.nucleo.pintarAvisos.apply(null, arguments); }
  function pintarBuenDia() { return JV.nucleo.pintarBuenDia.apply(null, arguments); }
  function pintarCita() { return JV.nucleo.pintarCita.apply(null, arguments); }
  function pintarCode() { return JV.nucleo.pintarCode.apply(null, arguments); }
  function pintarPanel() { return JV.nucleo.pintarPanel.apply(null, arguments); }
  function pintarSistema() { return JV.nucleo.pintarSistema.apply(null, arguments); }
  function ponerBorrador() { return JV.nucleo.ponerBorrador.apply(null, arguments); }
  function quitarEscribiendo() { return JV.nucleo.quitarEscribiendo.apply(null, arguments); }
  function repAbierto() { return JV.nucleo.repAbierto.apply(null, arguments); }
  function repTecla() { return JV.nucleo.repTecla.apply(null, arguments); }
  function resuscribirPush() { return JV.nucleo.resuscribirPush.apply(null, arguments); }
  function scrollFondo() { return JV.nucleo.scrollFondo.apply(null, arguments); }
  function tildarTodo() { return JV.nucleo.tildarTodo.apply(null, arguments); }
  function upsert() { return JV.nucleo.upsert.apply(null, arguments); }
  function verFoto() { return JV.nucleo.verFoto.apply(null, arguments); }

  /* ---------- Utilidades ---------- */
  function h(tag, props) {
    var el = document.createElement(tag), k, v;
    props = props || {};
    for (k in props) {
      v = props[k];
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "style") el.style.cssText = v;   // por CSSOM: la CSP (style-src 'self') bloquea el atributo
      else if (k.indexOf("on") === 0) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (var i = 2; i < arguments.length; i++) agregar(el, arguments[i]);
    return el;
  }
  function agregar(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { agregar(el, x); });
    else el.append(c.nodeType ? c : String(c));
  }
  function poner(el, hijos) { el.replaceChildren.apply(el, [].concat(hijos).filter(function (x) { return x != null; })); }   // null saldría como el texto "null"
  function icono(id) {
    var s = document.createElementNS(NS, "svg"), u = document.createElementNS(NS, "use");
    s.setAttribute("class", "i"); s.setAttribute("aria-hidden", "true"); u.setAttribute("href", "#i-" + id); s.append(u);
    return s;
  }
  function dormir(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  var ls = {
    get: function (k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (_) { /* sin almacenamiento */ } },
    del: function (k) { try { localStorage.removeItem(k); } catch (_) { /* idem */ } }
  };
  var ss = {
    get: function (k) { try { return sessionStorage.getItem(k); } catch (_) { return null; } },
    set: function (k, v) { try { sessionStorage.setItem(k, v); } catch (_) { /* idem */ } },
    del: function (k) { try { sessionStorage.removeItem(k); } catch (_) { /* idem */ } }
  };
  function b64uABytes(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    var bin = atob(s + "=".repeat((4 - s.length % 4) % 4)), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  function bytesAB64u(buf) {
    var u = new Uint8Array(buf), s = "";
    for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  /* Fechas: el server manda hora de Argentina sin zona ("2026-10-13T08:30:00"); se muestra tal cual. */
  function partes(ts) {
    var m = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)/.exec(ts || "");
    return m ? { y: +m[1], mo: +m[2], d: +m[3], hh: m[4], mm: m[5] } : null;
  }
  function claveDia(p) { return p.y * 10000 + p.mo * 100 + p.d; }
  function claveHoy(delta) {
    var d = new Date(); d.setDate(d.getDate() + (delta || 0));
    return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  }
  function diaStr(delta) {   // "2026-10-13"
    var k = claveHoy(delta), z = function (n) { return ("0" + n).slice(-2); };
    return Math.floor(k / 10000) + "-" + z(Math.floor(k / 100) % 100) + "-" + z(k % 100);
  }
  function etiquetaDiaStr(s) {   // "Hoy", "Ayer", "12 oct" (corto, para que entren más días en la fila)
    return s === diaStr() ? "Hoy" : s === diaStr(-1) ? "Ayer" : +s.slice(8) + " " + MESES[+s.slice(5, 7) - 1];
  }
  function etiquetaDia(ts) {
    var p = partes(ts); if (!p) return "";
    var k = claveDia(p);
    return k === claveHoy() ? "Hoy" : k === claveHoy(-1) ? "Ayer" : p.d + " " + MESES[p.mo - 1];
  }
  function cuando(ts) {   // columna derecha de avisos y publicados
    var p = partes(ts); if (!p) return "";
    var k = claveDia(p);
    return k === claveHoy() ? p.hh + ":" + p.mm : k === claveHoy(-1) ? "ayer" : p.d + " " + MESES[p.mo - 1];
  }
  function desdeCuando(ts) {   // "las 09:12", "ayer 23:40", "11 oct 13:00"
    var p = partes(ts); if (!p) return "";
    var k = claveDia(p), hora = p.hh + ":" + p.mm;
    return k === claveHoy() ? "las " + hora : k === claveHoy(-1) ? "ayer " + hora : p.d + " " + MESES[p.mo - 1] + " " + hora;
  }
  function ahoraTs() {
    var d = new Date(), z = function (n) { return ("0" + n).slice(-2); };
    return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) + "T" + z(d.getHours()) + ":" + z(d.getMinutes()) + ":" + z(d.getSeconds());
  }
  function mmss(seg) { return Math.floor(seg / 60) + ":" + ("0" + Math.round(seg % 60)).slice(-2); }
  function tamano(b) { return b > 1048576 ? (b / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(b / 1024)) + " KB"; }
  function mismoOrigen(u) { try { return new URL(u, location.origin).origin === location.origin; } catch (_) { return false; } }

  /* ---------- Estado ---------- */
  var HILOS = ["dia", "plata"];
  var S = {
    entro: false, csrf: null, permiso: "todo", ultimo: 0, gen: 0, ctl: null, reinicio: false,
    msgs: [], nodos: new Map(), pend: new Map(), fijados: [], hayMas: false, ultimoDia: 0, tipeo: null, tipeoT: 0, dia: null, dias: [], hoy: null,
    hilo: HILOS.indexOf(ls.get("jv_hilo")) >= 0 ? ls.get("jv_hilo") : "dia", vaciados: 0, otro: {}, comandos: null,
    vista: "chat", tVista: Date.now(), scroll: {}, alFondo: true, hayNuevo: false,
    panel: null, panelError: "", panelOk: 0, panelViejo: false, cargandoPanel: false, timerPanel: 0,
    avisos: null, avisosError: false, cargandoAvisos: false, limAvisos: 50, filtroAvisos: "accion", abiertos: {}, pushEstado: "",
    sinLeer: 0, sinLeerAccion: 0, sistemaAbiertos: 0, ofrecerHuella: false,
    cita: null, sugeridos: null, sugHay: false, recordatorios: null, posponiendo: null,
    term: null, termError: null, termPc: ls.get("jv_term_pc") || "servidor", termActiva: {},
    auto: null, autoGroupUl: null
  };

  // Función para cargar el estado automático
  function cargarAuto(forzar) {
    if (S.auto && !forzar) return Promise.resolve(S.auto);   // el GET del puente arranca un CLI: uno por vista, no por repintado
    return api("/api/auto").then(function(r) {
      var cambio = !S.auto || S.auto.maestro !== r.maestro;
      S.auto = r;
      if (cambio && S.vista === "panel") pintarPanel();
    }).catch(function(e) {
      // error: dejar S.auto como null, no mostrar toast (el panel o ajustes lo muestran)
    });
  }

  // Construir el grupo automático con filas a partir de la respuesta r y reemplazar ulAuto
  function construirAutoGroup(r, ulAuto) {
    // Limpiar ul existente
    ulAuto.replaceChildren();

    // Si no hay respuesta r, salir
    if (!r) return;

    // Fila maestra (si r.maestro existe)
    if (r.maestro !== undefined) {
      var swMaestro = h("button", { class: "switch", role: "switch", type: "button", "aria-checked": String(r.maestro), "aria-label": "Automático" });
      swMaestro.addEventListener("click", function() {
        var on = swMaestro.getAttribute("aria-checked") !== "true";
        swMaestro.disabled = true;
        api("/api/auto", { method: "POST", body: { accion: on ? "reactivar" : "pausar", grupo: "todo" } }).then(function(resp) {
          actualizarAutoDespuesDeAccion(resp);
          swMaestro.setAttribute("aria-checked", String(resp.maestro !== false));
        }).catch(function(e) { toast(textoError(e, "No se pudo cambiar el estado del auto.")); }).then(function() { swMaestro.disabled = false; });
      });
      var liMaestro = h("li", { class: "row" },
        h("div", { class: "grow" }, h("div", { class: "t", text: "Todo lo automático" }), h("div", { class: "s", text: "Los jefes, el laboratorio y lo que corre solo" })),
        swMaestro);
      ulAuto.append(liMaestro);
    }

    // Filas de grupos
    (r.grupos || []).forEach(function(g) {
      var sub = g.activo === null ? "sin instalar" : (g.timers ? g.timers.length + " timers" : "");
      var sw = h("button", { class: "switch", role: "switch", type: "button", disabled: g.activo === null, "aria-checked": String(g.activo || false), "aria-label": g.nombre });
      if (g.activo !== null) {
        sw.addEventListener("click", function() {
          var on = sw.getAttribute("aria-checked") !== "true";
          sw.disabled = true;
          api("/api/auto", { method: "POST", body: { accion: on ? "reactivar" : "pausar", grupo: g.id } }).then(function(resp) {
            actualizarAutoDespuesDeAccion(resp);
          }).catch(function(e) { toast(textoError(e, "No se pudo cambiar el estado del grupo.")); }).then(function() { sw.disabled = false; });
        });
      }
      var li = h("li", { class: "row" },
        h("div", { class: "grow" }, h("div", { class: "t", text: g.nombre }), h("div", { class: "s", text: sub })),
        sw);
      ulAuto.append(li);
    });
  }

  // Actualizar estado después de una acción POST, también mostrar toast si hay aviso
  function actualizarAutoDespuesDeAccion(r) {
    S.auto = r;
    if (S.autoGroupUl) construirAutoGroup(r, S.autoGroupUl);
    if (S.vista === "panel") pintarPanel();
    if (r.aviso) toast(r.aviso);
  }

  // Con permiso "code" (Invitado) el server da 403 a todo lo que no sea /api/code/*: la app muestra solo Code.
  function soloCode() { return S.permiso === "code"; }

  var toastT;
  function toast(txt) {
    var t = $("#toast"); t.textContent = txt; t.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove("show"); }, 2800);
  }

  /* ---------- Red ---------- */
  // o.sesion === false: un 401 lo maneja quien llama (login, passkey, /api/sesion) y no vuelve a la entrada.
  function api(ruta, o) {
    o = o || {};
    var init = { method: o.method || "GET", credentials: "same-origin", headers: {}, signal: o.signal };
    if (o.body instanceof FormData) init.body = o.body;
    else if (typeof Blob !== "undefined" && o.body instanceof Blob) { init.body = o.body; init.headers["Content-Type"] = o.body.type || "application/octet-stream"; }   // audio del dictado
    else if (o.body !== undefined) { init.body = JSON.stringify(o.body); init.headers["Content-Type"] = "application/json"; }
    if (init.method !== "GET" && S.csrf) init.headers["X-CSRF"] = S.csrf;
    if (S.permiso === "vision" && init.method !== "GET" && ruta !== "/api/salir" && ruta !== "/api/login") {   // modo visión: ni sale el pedido (el server también lo niega)
      var ev = new Error("Modo visión: se mira, no se toca."); ev.status = 403; ev.codigo = "solo_lectura"; ev.texto = ev.message;
      return Promise.reject(ev);
    }
    return fetch(ruta, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (r.ok) return data;
        var e = new Error(data.texto || "Error " + r.status);
        e.status = r.status; e.codigo = data.error; e.datos = data; e.texto = data.texto;
        if (r.status === 401 && o.sesion !== false && S.entro) sinSesion();
        throw e;
      });
    });
  }
  function textoError(e, porDefecto) { return e && e.status ? (e.texto || porDefecto) : "No hay conexión con Astra."; }

  /* ---------- Entrada ---------- */
  function quitarSplash() {
    var sp = $("#splash"); if (!sp || sp.dataset.saliendo) return;
    sp.dataset.saliendo = "1";
    sp.classList.add("fuera"); setTimeout(function () { sp.remove(); }, 250);   // sin presentación propia: la del logo es la nativa de la PWA
  }
  /* Entrada: orbe grande (foco de la escena) + saludo serif por hora (vistas/hoy.js, orbe_grande.js). El formulario y la huella no cambian. */
  function pintarLock(primera) {
    var lock = $("#v-lock");
    if (primera) lock.classList.add("lock-previo");   // hasta que arranque la llegada: nada se ve a medias
    var libre = setTimeout(function () { lock.classList.remove("lock-previo"); }, 1500);   // si los módulos no cargan, se ve igual
    Promise.all([import("/vistas/hoy.js"), import("/orbe_grande.js"), import("/movimiento.js")]).then(function (m) {
      clearTimeout(libre);
      var hoy = m[0], og = m[1], mv = m[2], sitio = $("#lock-orbe");
      $("#lock-saludo").textContent = hoy.saludo();
      if (!sitio.firstChild) og.grande(sitio);
      if (window.JVFondo && window.JVFondo.foco) window.JVFondo.foco(sitio);
      if (!primera || mv.reducido()) { lock.classList.remove("lock-previo"); return; }
      var forma = sitio.firstChild, kids = [$(".tagline", lock), $(".bio", lock), $(".pw", lock)].filter(function (e) { return e && !e.hidden; });
      mv.entrar(forma, { desde: "forma", d: 5 });
      mv.entrar($(".lock-saludo .linea > span", lock), { desde: "linea", fundido: false, d: 4, retardo: 240 });
      mv.cascada(kids, { retardo: 420, d: 4 });
      lock.classList.remove("lock-previo");
    }).catch(function () { clearTimeout(libre); lock.classList.remove("lock-previo"); });
  }
  function mostrarLock(msg, sinRed) {
    quitarSplash();
    var primera = $("#v-lock").hidden;
    $("#app").hidden = true; $("#v-lock").hidden = false;
    pintarLock(primera);
    var conHuella = !!window.PublicKeyCredential && ls.get("jv_huella") === "1";
    $("#bio").hidden = !conHuella; $("#pw").hidden = conHuella;
    $("#btn-bio-open").hidden = !conHuella;
    $("#lock-offline").hidden = !sinRed;
    if (sinRed) { $("#bio").hidden = true; $("#pw").hidden = true; }
    notaLock(msg || "", sinRed);
  }
  function notaLock(txt, info) { var n = $("#lock-msg"); n.textContent = txt; n.classList.toggle("info", !!info); }

  function entrar(info) {
    S.entro = true; quitarSplash();
    if (!$("#v-lock").hidden) import("/vistas/hoy.js").then(function (m) { m.estado.desdeLock = true; });   // Hoy no vuelve a formar el orbe: ya estaba
    if (info && info.huella === true) ls.set("jv_huella", "1");
    $("#v-lock").hidden = true; $("#app").hidden = false; notaLock("");
    if (window.JVConversa && window.JVConversa.terminal) window.JVConversa.terminal();
    S.hoy = S.dia = diaStr();
    var code = soloCode();
    $("#app").classList.toggle("solo-code", code);
    $("#app").classList.toggle("vision", S.permiso === "vision");
    if (ls.get("ladoPC") === "1" && matchMedia("(min-width: 820px)").matches) appEl.classList.add("lado-mini");
    $$("#nav button[data-go]").forEach(function (b) { if (b.id === "lado-mini") return; b.hidden = code && !["code", "mapa", "ajustes", "proyectos", "armado"].includes(b.dataset.go); });
    $$("#modo button").forEach(function (b) { b.hidden = code && b.dataset.modo === "chat"; });
    if (code && !/^(code|mapa|ajustes|proyectos|armado)/.test(location.hash.replace(/^#/, ""))) location.hash = "#code";
    alHash();
    if (!soloCode()) { cargarHistorial(); cargarAvisos(); cargarSugeridos(); }
    resuscribirPush(); ofertaHuella();
  }
  function limpiar() {
    S.entro = false; S.gen++; S.polling = false; if (S.ctl) S.ctl.abort(); S.ctl = null;
    clearInterval(S.timerPanel);
    S.msgs = []; S.nodos.clear(); S.pend.clear(); S.fijados = []; S.tipeo = null; S.ultimoDia = 0; S.hayMas = false; S.dia = null; S.dias = []; S.hoy = null; S.otro = {}; S.vaciados = 0; S.comandos = null; tira.dy = 0;
    S.panel = null; S.panelViejo = false; S.avisos = null; S.avisosError = false; S.limAvisos = 50; S.filtroAvisos = "accion"; S.abiertos = {}; S.sinLeer = 0; S.sinLeerAccion = 0; S.sistemaAbiertos = 0; S.scroll = {}; S.alFondo = true; S.hayNuevo = false;
    S.cita = null; S.sugeridos = null; S.sugHay = false; S.recordatorios = null; S.posponiendo = null; pintarCita();
    S.term = null; S.termError = null; $("#term-cab").replaceChildren(); $("#term-marcos").replaceChildren();
    $("#log").replaceChildren(); $("#dias").replaceChildren(); $("#hilos").replaceChildren(); $("#fijados").replaceChildren(); $("#fijados").hidden = true; $("#v-chat").classList.remove("con-fijados"); $$(".pad").forEach(function (v) { v.replaceChildren(); });
    $("#oferta").hidden = true; badge();
    $$("#nav button[data-go]").forEach(function (b) { b.hidden = false; });
    $$("#modo button").forEach(function (b) { b.hidden = false; });
    $("#app").classList.remove("solo-code", "vision");
    S.permiso = "todo";
  }
  function sinSesion() { limpiar(); mostrarLock("Tu sesión venció. Entrá de nuevo."); }
  function salir(todo) {
    api(todo ? "/api/salir/todo" : "/api/salir", { method: "POST", sesion: false }).catch(function () { }).then(function () {
      limpiar(); S.csrf = null; location.hash = "#chat"; mostrarLock();
    });
  }

  function conPw(e) {
    e.preventDefault();
    var clave = $("#pw-input").value; if (!clave) return;
    var b = $("#pw-go"); b.disabled = true; notaLock("");
    api("/api/login", { method: "POST", body: { clave: clave }, sesion: false }).then(function (r) {
      S.csrf = r.csrf; S.permiso = r.permiso || "todo"; $("#pw-input").value = ""; S.ofrecerHuella = true; entrar();
    }).catch(function (err) {
      var t = err.codigo === "limite"
        ? "Demasiados intentos. Probá de nuevo en " + Math.max(1, Math.ceil(((err.datos && err.datos.reintentar_en) || 60) / 60)) + " min."
        : textoError(err, "Contraseña incorrecta.");
      notaLock(t);
    }).then(function () { b.disabled = !$("#pw-input").value; });
  }

  function opcionesPk(pk) {   // base64url del server -> binarios del navegador
    pk.challenge = b64uABytes(pk.challenge);
    if (pk.user) pk.user.id = b64uABytes(pk.user.id);
    ["allowCredentials", "excludeCredentials"].forEach(function (k) {
      (pk[k] || []).forEach(function (c) { c.id = b64uABytes(c.id); });
    });
    return pk;
  }
  function conHuella() {
    var b = $("#btn-bio"), rot = b.querySelector("span");
    b.disabled = true; rot.textContent = "Verificando huella"; notaLock("");
    api("/api/passkey/opciones", { method: "POST", body: {}, sesion: false }).then(function (o) {
      return navigator.credentials.get({ publicKey: opcionesPk(o.publicKey) }).then(function (cred) {
        var r = cred.response;
        return api("/api/passkey/entrar", {
          method: "POST", sesion: false,
          body: {
            reto: o.reto, id: cred.id, clientDataJSON: bytesAB64u(r.clientDataJSON),
            authenticatorData: bytesAB64u(r.authenticatorData), signature: bytesAB64u(r.signature),
            userHandle: r.userHandle ? bytesAB64u(r.userHandle) : null
          }
        });
      });
    }).then(function (r) { S.csrf = r.csrf; S.permiso = r.permiso || "todo"; entrar(); }).catch(function (err) {
      notaLock(err && err.name === "NotAllowedError" ? "No se pudo verificar la huella. Probá de nuevo o usá la contraseña."
        : textoError(err, "No pude verificar la huella."));
    }).then(function () { b.disabled = false; rot.textContent = "Entrar con huella"; });
  }

  // Registrar una huella pide la contraseña otra vez (el server la verifica y avisa al dueño)
  function pedirClaveHuella(texto) {
    return new Promise(function (ok, no) {
      var campo = h("input", { type: "password", class: "field", placeholder: "Contraseña", autocomplete: "current-password" });
      var dlg = h("dialog", { class: "dlg-clave", style: "padding:16px;border-radius:12px;max-width:min(92vw,360px)" },
        h("p", { text: texto || "Para registrar una huella, ingrese su contraseña." }), campo,
        h("div", { class: "oferta-botones" },
          h("button", { class: "btn primary small", type: "button", text: "Continuar", onclick: function () { if (campo.value) { dlg.close(); dlg.remove(); ok(campo.value); } } }),
          h("button", { class: "btn ghost small", type: "button", text: "Cancelar", onclick: function () { dlg.close(); dlg.remove(); var e = new Error("cancelado"); e.name = "NotAllowedError"; no(e); } })));
      campo.addEventListener("keydown", function (e) { if (e.key === "Enter" && campo.value) { e.preventDefault(); dlg.close(); dlg.remove(); ok(campo.value); } });
      document.body.appendChild(dlg); dlg.showModal(); campo.focus();
    });
  }
  // Código del autenticador (Google Authenticator u otro TOTP): alternativa a la huella cuando el equipo no tiene Windows Hello.
  // Resuelve true si la sesión quedó verificada. La primera vez pide la contraseña y muestra la clave para cargar en el celular.
  function pedirCodigo(titulo, extra) {
    return new Promise(function (ok) {
      var campo = h("input", { type: "text", class: "field", inputmode: "numeric", maxlength: "7", placeholder: "Código de 6 dígitos", autocomplete: "one-time-code" });
      var fin = function (v) { dlg.close(); dlg.remove(); ok(v); };
      var dlg = h("dialog", { class: "dlg-clave", style: "padding:16px;border-radius:12px;max-width:min(92vw,380px)" },
        h("p", { text: titulo }), extra || null, campo,
        h("div", { class: "oferta-botones" },
          h("button", { class: "btn primary small", type: "button", text: "Continuar", onclick: function () { if (campo.value.trim()) fin(campo.value.trim()); } }),
          h("button", { class: "btn ghost small", type: "button", text: "Cancelar", onclick: function () { fin(null); } })));
      campo.addEventListener("keydown", function (e) { if (e.key === "Enter" && campo.value.trim()) { e.preventDefault(); fin(campo.value.trim()); } });
      document.body.appendChild(dlg); dlg.showModal(); campo.focus();
    });
  }
  function listoCodigo() { ls.set("jv_huella", "1"); toast("Verificado con el código."); return true; }
  function usarCodigo() {
    // sin autenticador registrado no tiene sentido pedir un código: se pasa directo a crearlo
    return api("/api/sesion", { sesion: false }).then(function (info) { return info && info.totp === false ? registrarCodigo() : pedirYVerificarCodigo(); },
      function () { return pedirYVerificarCodigo(); });
  }
  function pedirYVerificarCodigo() {
    return pedirCodigo("Ingrese el código de 6 dígitos de su aplicación de autenticación (Google Authenticator).").then(function (cod) {
      if (!cod) return false;
      return api("/api/totp/verificar", { method: "POST", sesion: false, body: { codigo: cod } }).then(listoCodigo).catch(function (err) {
        if (err && err.codigo === "sin_totp") return registrarCodigo();
        toast(textoError(err, "No pude verificar el código."));
        return false;
      });
    });
  }
  function registrarCodigo() {
    return pedirClaveHuella("Todavía no hay autenticador. Para crearlo, ingrese su contraseña.").then(function (clave) {
      return api("/api/totp/preparar", { method: "POST", sesion: false, body: { clave: clave } });
    }).then(function (o) {
      var extra = h("div", { style: "margin:8px 0;font-size:13px" },
        h("p", { text: "En Google Authenticator: Agregar código, Ingresar clave de configuración, y escriba esta clave (tipo: basado en tiempo):" }),
        h("code", { text: o.secreto, style: "display:block;user-select:all;word-break:break-all;padding:8px;border-radius:8px;background:rgba(255,255,255,.08)" }),
        h("p", { text: "Después escriba abajo el código que le muestra." }));
      return pedirCodigo("Confirme con el primer código.", extra).then(function (cod) {
        if (!cod) return false;
        return api("/api/totp/activar", { method: "POST", sesion: false, body: { codigo: cod } }).then(listoCodigo);
      });
    }).catch(function (err) {
      if (err && err.name === "NotAllowedError") return false;
      toast(textoError(err, "No pude registrar el autenticador."));
      return false;
    });
  }
  function registrarHuella() {
    return pedirClaveHuella().then(function (clave) {
      return api("/api/passkey/registro/opciones", { method: "POST", body: {} }).then(function (o) { return [o, clave]; });
    }).then(function (par) {
      var o = par[0], clave = par[1];
      return navigator.credentials.create({ publicKey: opcionesPk(o.publicKey) }).then(function (cred) {
        var r = cred.response;
        return api("/api/passkey/registro", {
          method: "POST", sesion: false,
          body: {
            clave: clave,
            reto: o.reto, id: cred.id, clientDataJSON: bytesAB64u(r.clientDataJSON),
            attestationObject: bytesAB64u(r.attestationObject),
            clavePublica: r.getPublicKey ? bytesAB64u(r.getPublicKey()) : null,
            alg: r.getPublicKeyAlgorithm ? r.getPublicKeyAlgorithm() : null,
            nombre: nombreDispositivo()
          }
        });
      });
    }).then(function () {
      ls.set("jv_huella", "1"); toast("Huella registrada.");
      if (S.vista === "ajustes") pintarAjustes();
    }).catch(function (err) {
      if (err && err.name === "InvalidStateError") ls.set("jv_huella", "1");   // la passkey ya está (p. ej. sincronizada desde el celular)
      toast(err && err.name === "NotAllowedError" ? "Cancelaste la verificación."
        : err && err.name === "InvalidStateError" ? "Este dispositivo ya tiene tu huella. Cerrá sesión y entrá con huella."
        : textoError(err, "No se pudo registrar la huella."));
    });
  }
  function nombreDispositivo() {
    var ua = navigator.userAgent;
    return /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "Navegador";
  }
  function ofertaHuella() {
    if (!S.ofrecerHuella) return;
    S.ofrecerHuella = false;
    if (!window.PublicKeyCredential || ls.get("jv_huella") === "1" || ls.get("jv_oferta_no") === "1") return;
    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then(function (ok) { if (ok) $("#oferta").hidden = false; }).catch(function () { });
  }

  /* ---------- Vistas ---------- */
  function alHash(animar) {
    var ir_ = animar ? irAnim : function (v, despues) { ir(v); if (despues) despues(); };   // animar: solo el cambio de vista por hash (hashchange); lo demás, instantáneo
    var hsh = location.hash.replace(/^#/, "");
    if (hsh === "inicio") {   // #inicio no es una vista: solo abre la barra lateral (en <=819px)
      if (matchMedia("(max-width: 819px)").matches) abrirLado();
      return;
    }
    var m = /^m=(\d+)(&narrar)?$/.exec(hsh), c = /^code(?:=([\w:.-]{1,80})|-(nueva|term|bandeja))?$/.exec(hsh), n;   // id de charla (uuid) o de agente (z:..., ses_...)
    if (m) irAMensaje(+m[1], !!m[2]);
    else if (/^buendia&narrar$/.test(hsh)) { S.bdNarrar = true; ir_("buendia"); }
    else if (c) ir_("code", function () { window.JVCode.mostrar(c[1] ? "chat" : c[2] || "reanudar", c[1]); });   // code.js: bandeja (#code-bandeja), sesión nueva, chat, terminal o la última que estaba abierta (#code pelado)
    else if (/^armado(\/|$)/.test(hsh)) ir_("armado");   // fichas.js lee el detalle del hash (#armado/pedido/<id>, #armado/ficha/<id>)
    else if (/^proyecto=.+/.test(hsh)) ir_("proyectos");   // detalle de un proyecto: proyectos.js lee el id del hash
    else if (n = /^informes(?:\/(.+))?$/.exec(hsh)) ir_("informes", function () { var id = n[1] ? decodeURIComponent(n[1]) : ""; conVista(["/informes.js"], "JVInformes", function () { window.JVInformes.abrir(id); }); });
    else if (/^cuentas(\/|$)/.test(hsh)) ir_("cuentas");   // cuentas.js lee el id del pedido del hash
    else ir_(VISTAS.indexOf(hsh) >= 0 ? hsh : "chat");
  }
  /* Cambio de vista con View Transitions (Fase 2.5). Todo ir() corre DENTRO del callback de la transición (el DOM nuevo se arma
     ahí y el navegador cruza lo de antes con lo de ahora); la visibilidad sigue siendo el atributo [hidden]. Lleva nombre de transición
     el título (#title) y la marca del riel (#marca-orbe), ver css/transiciones.css; el orbe grande de Hoy NO lleva: su viaje es el FLIP de
     orbe_grande.js (se dispara con jv-vista, dentro del callback). Sin la API, con movimiento reducido o con la pestaña oculta: instantáneo. */
  var vtDestino = null, vtN = 0;
  function irAnim(v, despues) {
    var ahora = function () { ir(v); if (despues) despues(); };
    if (!document.startViewTransition || document.visibilityState !== "visible" || matchMedia("(prefers-reduced-motion: reduce)").matches || v === (vtDestino || S.vista) || $("#app").hidden) { ahora(); return; }
    var raiz = document.documentElement, t;
    var ignorar = function (e) { if (e && (e.name === "AbortError" || e.name === "InvalidStateError")) return; console.error(e); };   // una transición saltada por navegar rápido no es un error
    vtDestino = v; vtN++; raiz.classList.add("vt-activa");
    try { t = document.startViewTransition(function () { vtDestino = null; ahora(); var n = $("#v-" + S.vista); if (n) n.classList.add("sin-entrada"); }); } catch (_) { vtN--; vtDestino = null; if (!vtN) raiz.classList.remove("vt-activa"); ahora(); return; }
    t.ready.catch(ignorar); t.updateCallbackDone.catch(ignorar);
    t.finished.catch(ignorar).then(function () { if (--vtN <= 0) { vtN = 0; raiz.classList.remove("vt-activa"); } });
  }
  function anotarUso(vista, desde, forzar) {
    var ms = Date.now() - desde;
    if (!vista || (document.hidden && !forzar) || ms < 1000) return;
    api("/api/uso", { method: "POST", body: { vista: vista, ms: Math.round(ms) } }).catch(function () { });
  }
  // Carga bajo demanda (Fase 5b): los scripts de vistas que no hacen falta para Entrada/Hoy/Chat (Pizarrón, Informes) se bajan
  // en el primer uso. Se inyectan en orden y una sola vez; el que los pide encadena su .then (FIFO: mostrar() antes que abrir()).
  var cargasJs = {};
  function cargarJs(lista) {
    return lista.reduce(function (p, src) {
      return p.then(function () {
        if (!cargasJs[src]) cargasJs[src] = new Promise(function (ok, mal) {
          var sc = document.createElement("script"); sc.src = src;
          sc.onload = function () { ok(); }; sc.onerror = function () { delete cargasJs[src]; mal(new Error("no cargó " + src)); };
          document.head.append(sc);
        });
        return cargasJs[src];
      });
    }, Promise.resolve());
  }
  function conVista(lista, global, fn) {   // corre fn ya con el script cargado (o de una si ya estaba)
    if (window[global]) return fn();
    cargarJs(lista).then(fn).catch(function (e) { console.error(e); });
  }
  var VISTAS_MODULO = ["chat", "panel", "avisos", "ajustes", "buendia", "cuentas"];
  var registroVistas = {}, vistaPendiente = null;
  function ir(v) {
    document.querySelectorAll(".view.sin-entrada").forEach(function (n) { n.classList.remove("sin-entrada"); });   // la marca de irAnim vale solo para esa entrada
    if (soloCode() && v !== "code" && v !== "mapa" && v !== "ajustes" && v !== "proyectos" && v !== "armado") v = "code";
    var vista = $("#v-" + S.vista);
    if (!vista.hidden) { S.scroll[S.vista] = vista.scrollTop; var viejo = JV.vistas.obtener(S.vista); if (viejo && viejo.desmontar) viejo.desmontar(); }
    clearInterval(S.timerPanel);
    if (S.vista !== v) anotarUso(S.vista, S.tVista);
    S.vista = v;
    S.tVista = Date.now();
    VISTAS.forEach(function (k) { $("#v-" + k).hidden = k !== v; });
    $("#title").textContent = TITULOS[v];
    actualizarComposer();
    $("#btn-refrescar").hidden = v !== "panel" && v !== "avisos";
    $("#pill").hidden = v !== "chat" || !S.hayNuevo;
    if (v === "chat") $("#dotnew").hidden = true;
    $$("#nav button[data-go]").forEach(function (b) { if (b.dataset.go === v) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    $$("#modo button[data-modo]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.modo === v)); });
    document.dispatchEvent(new CustomEvent("jv-vista", { detail: { vista: v } }));   // fondo.js: la escena de atrás sigue al modo
    $("#app").classList.toggle("en-code", v === "code");
    $("#app").classList.toggle("en-mapa", v === "mapa");
    var def = JV.vistas.obtener(v);
    if (def) def.montar($("#v-" + v), {});   // chat, panel, avisos, ajustes, buendia: app/vistas/*.js
    else if (VISTAS_MODULO.indexOf(v) >= 0) vistaPendiente = v;   // el módulo todavía no se registró: lo monta registrar()
    if (v !== "chat") {
      [["proyectos", "JVProyectos", "/proyectos.js"], ["armado", "JVArmado", "/fichas.js"], ["programadas", "JVProgramadas", "/programadas.js"], ["estudio", "JVEstudio", "/estudio.js"]].forEach(function (x) {
        if (v !== x[0]) return;
        if (window[x[1]]) window[x[1]].cargar();
        else cargarJs([x[2]]).then(function () { if (S.vista === x[0] && window[x[1]]) window[x[1]].cargar(); }).catch(function (e) { console.error(e); });   // bajo demanda
      });
      $("#v-" + v).scrollTop = S.scroll[v] || 0;
    }
    if (v !== "code" && window.JVCode) window.JVCode.salir();
    if (v !== "armado" && window.JVArmado) window.JVArmado.salir();
    if (v !== "programadas" && window.JVProgramadas) window.JVProgramadas.salir();
    if (v !== "estudio" && window.JVEstudio) window.JVEstudio.salir();
    if (window.JVMapa) { if (v === "mapa") window.JVMapa.mostrar(); else window.JVMapa.salir(); }
    else if (v === "mapa") cargarJs(["/tablero2.js", "/mapa.js"]).then(function () { if (S.vista === "mapa" && window.JVMapa) window.JVMapa.mostrar(); }).catch(function (e) { console.error(e); });
    if (window.JVInformes) { if (v === "informes") window.JVInformes.mostrar(); else window.JVInformes.salir(); }
    else if (v === "informes") cargarJs(["/informes.js"]).then(function () { if (S.vista === "informes" && window.JVInformes) window.JVInformes.mostrar(); }).catch(function (e) { console.error(e); });
    if (window.JVCode) window.JVCode.pintarEnBarra($("#lado-ses"), v === "code" ? "code" : "otros");
    pintarSistema();
  }

  /* ---------- Chat ---------- */
  var log = $("#log"), vChat = $("#v-chat");
  var narraEstado = { boton: null };   // el botón que suena ahora (lo escribe vistas/voz.js; lo leen chat y Buen día)
  var tira = { y0: null, dy: 0, pasa: false, enVuelo: false, wheelT: 0 };   // estado de "tirar para recuperar" (lo usa vistas/chat.js)
  /* ---------- Capas (menú del mensaje, reproductor): el gesto de Atrás las cierra de a una ---------- */
  var capas = [];
  function abrirCapa(cerrar) { capas.push(cerrar); history.pushState({ capa: capas.length }, "", location.href); }
  function cerrarCapa() { if (capas.length) history.back(); }
  window.addEventListener("popstate", function () {
    var n = (history.state && history.state.capa) || 0;
    while (capas.length > n) capas.pop()();
    if (ladoAbierto() && location.hash !== "#inicio") appEl.classList.remove("ver-lado");
  });
  document.addEventListener("keydown", function (e) {
    if (!capas.length) return;
    if (e.key === "Escape") { e.preventDefault(); cerrarCapa(); }
    else if (repAbierto()) repTecla(e);
  });

  /* ---------- Eventos (long-poll) ---------- */
  function enLinea(ok) {
    var d = $("#status-dot"), t = $("#status-txt");
    if (ok) { d.className = "dot ok"; t.textContent = "En línea"; }
    else if (navigator.onLine === false) { d.className = "dot idle"; t.textContent = "Sin conexión"; }
    else { d.className = "dot warn"; t.textContent = "Reconectando"; }
  }
  function tomarPropios() {   // Astra empezó a atender: todo lo tuyo que ya tiene id quedó recibido
    S.msgs.forEach(function (x) { if (x.rol === "yo" && x.id != null && !(S.tomado >= x.id)) S.tomado = x.id; });
    tildarTodo();
  }
  /* Chat en streaming: `parcial` trae el texto ACUMULADO; chat.js (agregarParcial) espera el trozo nuevo. Si lo acumulado no continúa lo mostrado, se reinicia la burbuja. */
  function soltarParcial() { clearTimeout(S.parcialT); S.parcialT = 0; if (window.JVChat) window.JVChat.cerrarParcial(); }
  function alParcial(ev) {
    S.parcialN = Math.max(S.parcialN || 0, ev.n || 0);
    if ((ev.hilo || "dia") !== S.hilo || S.dia !== diaStr() || !window.JVChat) return;
    var t = String(ev.texto || ""), visto = S.parcial ? S.parcial.f.texto : "";
    if (S.parcial && t.indexOf(visto) !== 0) { window.JVChat.cerrarParcial(); visto = ""; }
    if (!t || t.length <= visto.length) return;
    window.JVChat.agregarParcial(t.slice(visto.length));
    clearTimeout(S.parcialT); S.parcialT = setTimeout(soltarParcial, 20000);   // sin novedades: el bot murió a mitad, no queda colgado
  }
  function procesar(evs) {
    evs.forEach(function (ev) {
      if (ev.tipo === "escribiendo" || ev.tipo === "aviso") document.dispatchEvent(new CustomEvent("jv-evento", { detail: ev }));   // fondo.js: actividad y pulso
      if (ev.tipo === "mensaje" && ev.mensaje) { if (ev.mensaje.rol === "astra") quitarEscribiendo(); upsert(ev.mensaje); tildarTodo(); if (window.JVConversa) window.JVConversa.alMensaje(ev.mensaje); }
      else if (ev.tipo === "parcial") alParcial(ev);
      else if (ev.tipo === "escribiendo") { if (!ev.valor) soltarParcial(); if (ev.valor) { mostrarEscribiendo(); tomarPropios(); if (S.tipeo) window.JVEscena.poner(S.tipeo.firstChild, ev.fase, ev.detalle); if (window.JVConversa && window.JVConversa.escena) window.JVConversa.escena(ev.fase, ev.detalle); } else quitarEscribiendo(); }
      else if (ev.tipo === "vaciado") { if ((ev.hilo || "dia") === S.hilo && S.dia === diaStr()) cargarHistorial(); }
      else if (ev.tipo === "aviso") { cargarAvisos(); if (S.vista === "avisos") cargarRecordatorios(); }
      else if (ev.tipo === "panel" && S.vista === "panel") cargarPanel(true);
      else if (ev.tipo === "panel" && S.vista === "code") cargarCode();
    });
  }
  function bucle() {
    var mio = ++S.gen, fallos = 0;
    S.polling = true;
    (function vuelta() {
      if (!S.entro || mio !== S.gen) { S.polling = false; return; }
      var ctl = new AbortController(), corte = setTimeout(function () { ctl.abort(); }, 40000);
      S.ctl = ctl;
      api("/api/eventos?desde=" + S.ultimo + "&espera=25&p=" + (S.parcialN || 0), { signal: ctl.signal }).then(function (r) {
        clearTimeout(corte); if (mio !== S.gen) return;
        fallos = 0; enLinea(true); procesar(r.eventos || []); S.ultimo = Math.max(S.ultimo, r.ultimo || 0);
        vuelta();
      }).catch(function (e) {
        clearTimeout(corte); if (mio !== S.gen || !S.entro) return;
        if (e.name === "AbortError" && S.reinicio) { S.reinicio = false; return vuelta(); }
        if (e.status === 410) { S.polling = false; return recargarTodo(); }
        fallos++; enLinea(false);
        dormir(Math.min(15000, 1000 * Math.pow(2, fallos - 1))).then(vuelta);
      });
    })();
  }
  function recargarTodo() {
    S.gen++; S.polling = false; quitarEscribiendo(); soltarParcial();
    cargarAvisos(); if (S.vista === "panel") cargarPanel(true);
    return cargarHistorial();
  }
  function reenganchar() { if (S.entro && S.ctl) { S.reinicio = true; S.ctl.abort(); } }

  function refrescando() { $("#btn-refrescar").classList.toggle("girando", !!(S.cargandoPanel || S.cargandoAvisos)); }
  function armar(etiqueta, confirmar, fn, clase) {   // acción destructiva: dos toques; la etiqueta puede ser texto o un nodo (un ícono)
    var b = h("button", { class: "btn small " + (clase || "danger"), type: "button" }, etiqueta), t;
    b.addEventListener("click", function () {
      if (!b.classList.contains("armed")) {
        b.classList.add("armed"); poner(b, confirmar);
        t = setTimeout(function () { if (b.isConnected) { b.classList.remove("armed"); poner(b, etiqueta); } }, 3000);
      } else { clearTimeout(t); b.disabled = true; b.classList.add("ocupado"); fn(); }
    });
    return b;
  }
  function boton(texto, clase, fn) {   // si fn devuelve una promesa, el botón queda ocupado hasta que termine
    var b = h("button", { class: "btn small " + clase, type: "button", text: texto });
    b.addEventListener("click", function () {
      var r = fn(b);
      if (r && r.then) {
        var fin = function () { b.disabled = false; b.classList.remove("ocupado"); };
        b.disabled = true; b.classList.add("ocupado"); r.then(fin, fin);
      }
    });
    return b;
  }
  /* ---------- Compartir (share target) ---------- */
  function leerCompartido() {
    var q = new URLSearchParams(location.search), items = [];
    if (!q.has("title") && !q.has("text") && !q.has("url")) return;
    ["title", "text", "url"].forEach(function (k) { var v = (q.get(k) || "").trim(); if (v) items.push(v); });
    items = items.filter(function (v, i) { return !items.some(function (w, j) { return j !== i && w.indexOf(v) >= 0 && (w.length > v.length || j < i); }); });
    if (items.length) ss.set("jv_compartir", items.join("\n"));
    history.replaceState(null, "", location.pathname + location.hash);
  }
  function leerDecir() {   // atajo "Buen día" del ícono: /?decir=buen día (lo manda el compositor una sola vez)
    var q = new URLSearchParams(location.search), t = (q.get("decir") || "").trim();
    if (!t) return;
    ss.set("jv_decir", t);
    q.delete("decir");
    var resto = q.toString();
    history.replaceState(null, "", location.pathname + (resto ? "?" + resto : "") + location.hash);
  }
  function consumirCompartido() {
    var t = ss.get("jv_compartir"), d = ss.get("jv_decir");
    if (t) { ss.del("jv_compartir"); enviar(t); }
    if (d) { ss.del("jv_decir"); enviar(d); }
  }

  /* ---------- Arranque ---------- */
  function conectar() {
    api("/api/sesion", { sesion: false }).then(function (s) { S.csrf = s.csrf; S.permiso = s.permiso || "todo"; entrar(s); }).catch(function (e) {
      if (e.status === 401) mostrarLock(); else mostrarLock("No hay conexión con Astra.", true);
    });
  }

  $("#btn-bio").addEventListener("click", conHuella);
  $("#btn-pw-open").addEventListener("click", function () { $("#bio").hidden = true; $("#pw").hidden = false; $("#pw-input").focus(); });
  $("#btn-bio-open").addEventListener("click", function () { $("#pw").hidden = true; $("#bio").hidden = false; notaLock(""); });
  $("#pw-input").addEventListener("input", function () { $("#pw-go").disabled = !this.value; });
  $("#pw").addEventListener("submit", conPw);
  $("#btn-retry").addEventListener("click", function () { notaLock("Conectando", true); conectar(); });

  // Tocar la pestaña en la que ya estás la lleva arriba (y, si ya está arriba, la repinta), como en las apps nativas.
  function pestana(destino) {
    if (location.hash !== destino) { location.hash = destino; return; }
    var v = $("#v-" + S.vista);
    if (v && v.scrollTop > 4) v.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    else alHash();
  }
  $$("#nav button[data-go]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (b.id === "lado-mini") return;
      if (ladoAbierto()) {
        appEl.classList.remove("ver-lado");
        if (location.hash === "#inicio") history.replaceState(null, "", "#" + b.dataset.go);
        alHash();   // monta la vista por la ruta (Code y Pizarrón se montan ahí, no en ir)
        return;
      }
      pestana("#" + b.dataset.go);
    });
  });
  // De dónde llegaste a cada pantalla (UI-PULIDO): el botón "volver" de una pantalla interna vuelve ahí con
  // history.back() (Pizarrón, Avisos, otra charla…) en vez de empujar su padre fijo. Un "atrás" (llegar al
  // lugar desde el que se había venido) no pisa el registro, así ida y vuelta no se enreda.
  var origenes = {};
  try { origenes = JSON.parse(ss.get("jv_origenes") || "{}") || {}; } catch (_) { origenes = {}; }
  window.addEventListener("hashchange", function (e) {
    var de = "", a = location.hash;
    try { de = new URL(e.oldURL).hash; } catch (_) { de = ""; }
    if (de && de !== a && origenes[de] !== a) { origenes[a] = de; ss.set("jv_origenes", JSON.stringify(origenes)); }
    if (S.entro) alHash(true);
  });
  var NOMBRE_HASH = { "#chat": "Chat", "#panel": "Panel", "#avisos": "Avisos", "#informes": "Informes", "#ajustes": "Ajustes",
    "#mapa": "Pizarrón", "#buendia": "Buen día", "#code-bandeja": "Sesiones", "#code": "Sesiones", "#code-nueva": "Sesión nueva", "#code-term": "Terminal" };
  function nombreHash(hs) {
    if (NOMBRE_HASH[hs]) return NOMBRE_HASH[hs];
    if (/^#code=/.test(hs)) return "Charla";
    if (/^#informes\//.test(hs)) return "Informe";
    if (/^#proyecto=/.test(hs)) return "Proyecto";
    if (hs === "#proyectos") return "Proyectos";
    if (/^#armado(\/|$)/.test(hs)) return "Armado";
    if (hs === "#programadas") return "Programadas";
    if (hs === "#estudio") return "Estudio";
    if (/^#m=/.test(hs)) return "Chat";
    return "";
  }
  // {hash, nombre} del lugar desde el que se llegó a la pantalla actual, o null (se entró directo o recargando).
  function origen() { var o = origenes[location.hash]; return o && nombreHash(o) ? { hash: o, nombre: nombreHash(o) } : null; }
  // Volver de una pantalla interna: al origen real si lo hay; si no, a su padre (sin dejar una entrada de más).
  // Cambiar el hash sin dejar entrada en el historial (y sin hashchange): el destino hereda el origen.
  function reemplazarHash(nuevo) {
    var o = origenes[location.hash];
    history.replaceState(history.state, "", nuevo);
    if (o) { origenes[nuevo] = o; ss.set("jv_origenes", JSON.stringify(origenes)); }
  }
  function volverA(padre) {
    if (origen()) { history.back(); return; }
    if (padre && location.hash !== padre) location.hash = padre;
  }

  $$("#modo button[data-modo]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (ladoAbierto()) {
        appEl.classList.remove("ver-lado");
        if (location.hash === "#inicio") history.replaceState(null, "", "#" + b.dataset.modo);
        alHash();   // monta la vista por la ruta (Code y Pizarrón se montan ahí, no en ir)
        return;
      }
      pestana("#" + b.dataset.modo);
    });
  });
  // Atajos de la PC: Alt+1…7 van a cada sección; "/" escribe en el chat (si no estás escribiendo en otro lado).
  var ATAJOS = { 1: "#chat", 2: "#panel", 3: "#avisos", 4: "#informes", 5: "#ajustes", 6: "#code", 7: "#mapa" };
  function marcarAlt(e) { if (e.key === "Alt") $("#app").classList.toggle("alt", e.type === "keydown"); }   // los "Alt 1…" del riel se ven solo mientras se mantiene Alt
  document.addEventListener("keydown", marcarAlt); document.addEventListener("keyup", marcarAlt);
  window.addEventListener("blur", function () { $("#app").classList.remove("alt"); });
  document.addEventListener("keydown", function (e) {
    if (!S.entro || e.ctrlKey || e.metaKey) return;
    var t = e.target, escribiendo = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    var n = e.altKey && !e.shiftKey ? (/^Digit([1-7])$/.exec(e.code || "") || [])[1] : null;
    if (n) { e.preventDefault(); pestana(ATAJOS[n]); return; }
    if (e.key === "/" && !e.altKey && !escribiendo && S.vista === "chat" && !$("#composer").hidden) { e.preventDefault(); $("#msg").focus(); }
  });
  $("#btn-refrescar").addEventListener("click", function () { if (S.vista === "panel") cargarPanel(true); else { cargarAvisos(); cargarRecordatorios(); } });
  var _avSis = $("#av-sistema"); if (_avSis) _avSis.addEventListener("click", function () { S.filtroAvisos = "todos"; location.hash = "#avisos"; });   // "Todo": los avisos de sistema son info y "Para vos" no los muestra
  document.addEventListener("visibilitychange", function () { if (document.hidden) { anotarUso(S.vista, S.tVista, true); S.tVista = Date.now(); } else S.tVista = Date.now(); });
  $("#oferta-si").addEventListener("click", function () { $("#oferta").hidden = true; registrarHuella(); });
  $("#oferta-no").addEventListener("click", function () { ls.set("jv_oferta_no", "1"); $("#oferta").hidden = true; });

  var msg = $("#msg");
  // JAR-17: el borrador vive en localStorage, así no se pierde al cerrar o recargar la app.
  var BORRADOR = "jv_borrador";
  document.addEventListener("visibilitychange", function () { if (!document.hidden) reenganchar(); });
  window.addEventListener("online", reenganchar);
  window.addEventListener("offline", function () { if (S.entro) enLinea(false); });

  var esLocal = (location.hostname === "127.0.0.1" || location.hostname === "localhost")
    && new URLSearchParams(location.search).get("local") === "1";
  if ("serviceWorker" in navigator) {
    if (esLocal) {
      // Astra Local siempre tiene que ver los archivos recién editados, no la cáscara cacheada.
      navigator.serviceWorker.getRegistrations().then(function (rs) {
        return Promise.all(rs.map(function (r) { return r.unregister(); }));
      }).catch(function () { });
      if (window.caches) caches.keys().then(function (ks) {
        return Promise.all(ks.map(function (k) { return caches.delete(k); }));
      }).catch(function () { });
    } else {
      var teniaSw = !!navigator.serviceWorker.controller;   // si ya había uno y llega otro, la app corre código viejo: recargar; el borrador se restaura de localStorage, así que no se pierde
      navigator.serviceWorker.addEventListener("controllerchange", function () {
        if (!teniaSw || estaSubiendo()) return;
        if (!$("#msg").value || ls.get(BORRADOR) === $("#msg").value) location.reload();
        else if (window.JVActualizar) window.JVActualizar.mostrar();   // hay texto sin mandar: se avisa
      });
      var regSw = null;
      navigator.serviceWorker.register("/sw.js").then(function (r) { regSw = r; }).catch(function () { });
      var buscarVersion = function () { if (regSw) regSw.update().catch(function () { }); };   // un deploy no espera 24 h
      document.addEventListener("visibilitychange", function () { if (!document.hidden) buscarVersion(); });
      // En la app de escritorio ocultar y mostrar la ventana no cambia document.hidden: la app nativa avisa con estos eventos
      // (astra:mostrada = ventana grande, globo:foco = globo). Sin esto una ventana oculta se quedaba con el front de hace horas.
      window.addEventListener("astra:mostrada", buscarVersion);
      window.addEventListener("globo:foco", buscarVersion);
      setInterval(buscarVersion, 30 * 60 * 1000);   // y una ventana que lleva horas abierta tampoco se queda atrás
      navigator.serviceWorker.addEventListener("message", function (e) { if (e.data && e.data.tipo === "abrir") location.hash = e.data.hash; });
    }
  }
  // Lo que usa code.js (modo Code), que carga después de este archivo.
  window.JV = { enviar: enviar, verFoto: verFoto, menuAdjuntar: menuAdjuntar, h: h, poner: poner, icono: icono, api: api, estadoOrbe: estadoOrbe, partirFrases: partirFrases, nivelDeVoz: nivelDeVoz, toast: toast, textoError: textoError, boton: boton, armar: armar, ls: ls, soloCode: soloCode, conectarVoz: conectarVoz, usarCodigo: usarCodigo,
    abrirCapa: abrirCapa, cerrarCapa: cerrarCapa, origen: origen, volverA: volverA, reemplazarHash: reemplazarHash, terminal: function () { JV.vistas.obtener("terminal").montar(null, {}); } };
  // Lo que los módulos de app/vistas/ toman del núcleo (y donde ellos publican lo suyo).
  window.JV.nucleo = {
    $: $, $$: $$, BORRADOR: BORRADOR, HILOS: HILOS, MESES: MESES, S: S, abrirCapa: abrirCapa,
    actualizarAutoDespuesDeAccion: actualizarAutoDespuesDeAccion, ahoraTs: ahoraTs, api: api, armar: armar, b64uABytes: b64uABytes,
    boton: boton, bucle: bucle, cargarAuto: cargarAuto, cerrarCapa: cerrarCapa, claveDia: claveDia,
    construirAutoGroup: construirAutoGroup, consumirCompartido: consumirCompartido, cuando: cuando, desdeCuando: desdeCuando,
    diaStr: diaStr, enLinea: enLinea, entrar: entrar, etiquetaDia: etiquetaDia, etiquetaDiaStr: etiquetaDiaStr, h: h, icono: icono,
    ir: ir, log: log, ls: ls, mismoOrigen: mismoOrigen, mmss: mmss, msg: msg, narraEstado: narraEstado, origen: origen, partes: partes,
    pestana: pestana, poner: poner, refrescando: refrescando, registrarHuella: registrarHuella, salir: salir, soloCode: soloCode, usarCodigo: usarCodigo,
    tamano: tamano, textoError: textoError, toast: toast, vChat: vChat, tira: tira
  };
  window.JV.vistas = {   // registro de vistas: { id, titulo, montar(raiz, ctx), desmontar() } (mismo contrato que muestrario/js/pantallas)
    registrar: function (def) {
      registroVistas[def.id] = def;
      if (vistaPendiente === def.id) { vistaPendiente = null; if (S.vista === def.id) def.montar($("#v-" + def.id), {}); }
    },
    obtener: function (id) { return registroVistas[id]; }
  };
  if ((location.hostname === "127.0.0.1" || location.hostname === "localhost")
      && new URLSearchParams(location.search).get("local") === "1") {
    var chipLocal = h("button", {   // no se llama "badge": pisaba la función badge() (hoisting) y marcar un aviso leído reventaba
      class: "local-badge", type: "button", title: "Datos de prueba: no toca el server",
      onclick: function () {
        chipLocal.disabled = true;
        chipLocal.textContent = "Cerrando…";
        fetch("/_falso/apagar").catch(function () { });
      }
    }, h("span", { class: "local-punto", "aria-hidden": "true" }), "LOCAL");
    var barra = document.querySelector(".bar");
    if (barra) barra.insertBefore(chipLocal, document.getElementById("status"));
    else document.body.append(chipLocal);
  }
  // Los módulos de app/vistas/ (type="module") corren después de los scripts clásicos y antes de DOMContentLoaded:
  // el arranque espera a que estén registrados, así el primer alHash() ya encuentra sus vistas.
  function arrancar() { leerDecir(); leerCompartido(); ponerBorrador(); conectar(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arrancar); else arrancar();

  if (ladoMini) ladoMini.addEventListener("click", function () {
    if (!matchMedia("(min-width: 820px)").matches) { cerrarLado(); return; }   // celu: el ☰ de adentro cierra el panel (retraer es solo de PC)
    var on = !appEl.classList.contains("lado-mini");
    appEl.classList.toggle("lado-mini");
    try { localStorage.ladoPC = on ? "1" : "0"; } catch (_) { /* sin almacenamiento */ }
  });
  if (ladoAbrir) ladoAbrir.addEventListener("click", abrirLado);
  if (ladoVelo) ladoVelo.addEventListener("click", cerrarLado);
})();
