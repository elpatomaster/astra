/* Vista chat: el chat: mensajes, menú del mensaje, búsqueda, fijados, tirar para recuperar, sugeridos, composer y adjuntos.
   Extraída de app.js (Fase 1.3) sin reescribir: mismos nombres internos. Lo compartido del núcleo viene de JV.nucleo;
   lo de otras vistas se pide por delegadores (se resuelven al llamar, así el orden de carga entre módulos no importa). */
import { hoyVacio, salidaHoy } from "./hoy.js";
import * as mv from "../movimiento.js";
import { esqueletoMensaje } from "../comp/componentes.js";
var JV = window.JV, NU = JV.nucleo;
// del núcleo
var $ = NU.$, $$ = NU.$$, BORRADOR = NU.BORRADOR, HILOS = NU.HILOS, MESES = NU.MESES, S = NU.S, abrirCapa = NU.abrirCapa, ahoraTs = NU.ahoraTs;
var api = NU.api, boton = NU.boton, bucle = NU.bucle, cerrarCapa = NU.cerrarCapa, claveDia = NU.claveDia;
var consumirCompartido = NU.consumirCompartido, cuando = NU.cuando, diaStr = NU.diaStr, enLinea = NU.enLinea, etiquetaDia = NU.etiquetaDia;
var etiquetaDiaStr = NU.etiquetaDiaStr, h = NU.h, icono = NU.icono, ir = NU.ir, log = NU.log, ls = NU.ls, mismoOrigen = NU.mismoOrigen;
var mmss = NU.mmss, msg = NU.msg, narraEstado = NU.narraEstado, partes = NU.partes, poner = NU.poner, soloCode = NU.soloCode, tamano = NU.tamano;
var textoError = NU.textoError, tira = NU.tira, toast = NU.toast, vChat = NU.vChat;
// de otras vistas (delegadores)
function abrirReproductor() { return NU.abrirReproductor.apply(null, arguments); }
function marcarNarra() { return NU.marcarNarra.apply(null, arguments); }
function narrar() { return NU.narrar.apply(null, arguments); }
function pararNarracion() { return NU.pararNarracion.apply(null, arguments); }
function verFoto() { return NU.verFoto.apply(null, arguments); }

function actualizarComposer() { $("#composer").hidden = S.vista !== "chat" || S.dia !== diaStr(); pintarCita(); ajustarSugeridos(); pintarComandos(); }
/* ---------- Cabecera: UNA franja. Pestañas a la izquierda; a la derecha el selector de día ("Hoy ▾"), fijados, encargos y buscar.
   La lista de días, los fijados y las tarjetas de encargos son paneles que caen debajo de la franja, no franjas. ---------- */
var tabsEl = null, ctlEl = null, btnDia = null, btnFij = null, panelAbierto = null;
function cerrarPanel() {
  if (!panelAbierto) return;
  var p = panelAbierto; panelAbierto = null; p.cont.hidden = true; p.btn.setAttribute("aria-expanded", "false");
}
function alternarPanel(btn, cont) {
  if (panelAbierto && panelAbierto.cont === cont) return cerrarPanel();
  cerrarPanel(); cont.hidden = false; btn.setAttribute("aria-expanded", "true"); panelAbierto = { btn: btn, cont: cont };
  mv.entrar(cont, { desde: "arriba", d: 2 });
  var a = cont.querySelector("[aria-current]") || cont.querySelector("button"); if (a) a.focus();
}
function armarCabecera() {
  var barra = $("#hilos"); if (!barra || barra._armada) return; barra._armada = true;
  var dias = $("#dias"), fij = $("#fijados"), vista = $("#v-chat");
  dias.hidden = true; fij.hidden = true;
  barra.removeAttribute("role"); barra.removeAttribute("aria-label"); barra.setAttribute("role", "group"); barra.setAttribute("aria-label", "Cabecera del chat");
  tabsEl = h("div", { class: "hilos-tabs", role: "tablist", "aria-label": "Chat" });
  btnDia = h("button", { class: "hilos-btn hilos-dia", id: "dia-sel", type: "button", "aria-haspopup": "true", "aria-expanded": "false", "aria-controls": "dias", title: "Elegir el día",
    onclick: function () { alternarPanel(btnDia, dias); } }, h("span", { id: "dia-sel-t", text: "Hoy" }), h("span", { class: "hilos-caret", "aria-hidden": "true" }));
  btnFij = h("button", { class: "hilos-btn hilos-fij", id: "fij-sel", type: "button", hidden: true, "aria-haspopup": "true", "aria-expanded": "false", "aria-controls": "fijados", title: "Mensajes fijados",
    onclick: function () { alternarPanel(btnFij, fij); } }, icono("pin"), h("span", { id: "fij-n", text: "0" }));
  var buscar = h("button", { class: "icon-btn hilo-buscar", id: "btn-buscar", type: "button", "aria-label": "Buscar en el chat", title: "Buscar en el chat", onclick: abrirBuscar }, icono("buscar"));
  // celu: la franja "N problemas del sistema · Ver" (encima del composer) pasa a un punto en la cabecera que abre lo mismo
  var sis = $("#av-sistema"), btnSis = h("button", { class: "hilos-btn hilos-sis", id: "sis-punto", type: "button", hidden: true, onclick: function () { if (sis) sis.click(); } }, h("span", { class: "hilos-sis-p", "aria-hidden": "true", text: "!" }));
  function syncSis() { var t = (($("#av-sistema-txt") || {}).textContent || "").replace(/\s*·\s*Ver$/, ""); btnSis.hidden = !sis || sis.hidden; btnSis.setAttribute("aria-label", t + ". Ver los avisos"); btnSis.title = t; }
  if (sis) { new MutationObserver(syncSis).observe(sis, { attributes: true, childList: true, subtree: true, characterData: true }); syncSis(); }
  ctlEl = h("div", { class: "hilos-ctl" }, btnDia, btnFij, btnSis, buscar, dias, fij);
  barra.replaceChildren(tabsEl, ctlEl);
  // las tarjetas de encargos (encargos.js) las crea fuera de la franja: se mudan adentro, entre los fijados y buscar
  function mudar() { var e = vista.querySelector(":scope > .encs"); if (e) ctlEl.insertBefore(e, buscar); }
  mudar(); new MutationObserver(mudar).observe(vista, { childList: true });
  document.addEventListener("pointerdown", function (e) { if (panelAbierto && !e.target.closest("#hilos")) cerrarPanel(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && panelAbierto) { var b = panelAbierto.btn; cerrarPanel(); b.focus(); } });
}
function pintarDias() {
  armarCabecera();
  var l = S.dias.slice(), cont = $("#dias");
  [diaStr(), S.dia].forEach(function (d) { if (d && l.indexOf(d) < 0) l.push(d); });
  l.sort().reverse();
  cont.replaceChildren.apply(cont, l.map(function (d) {
    var b = h("button", { class: "dia", type: "button", text: etiquetaDiaStr(d), onclick: function () { cerrarPanel(); if (d !== S.dia) cambiarDia(d); } });
    if (d === S.dia) b.setAttribute("aria-current", "true");
    return b;
  }));
  $("#dia-sel-t").textContent = etiquetaDiaStr(S.dia || diaStr());
}
var NOMBRES_HILO = { dia: "Día a día", plata: "Campañas" }, PLACEHOLDER = { dia: "Escribile a Astra", plata: "Escribile a Astra sobre campañas" };
function pintarHilos() {
  armarCabecera();
  tabsEl.replaceChildren.apply(tabsEl, HILOS.map(function (k) {
    return h("button", { class: "hilo", type: "button", role: "tab", "data-hilo": k, "aria-selected": String(k === S.hilo), onclick: function () { if (k !== S.hilo) cambiarHilo(k); } },
      NOMBRES_HILO[k], S.otro[k] && k !== S.hilo ? h("span", { class: "dotnew" }) : null);
  }));
  $("#msg").placeholder = PLACEHOLDER[S.hilo];
}
function cambiarHilo(k) {
  S.hilo = k; ls.set("jv_hilo", k); S.otro[k] = false;
  S.dia = diaStr(); S.msgs = []; S.vaciado = false; S.vaciados = 0; S.cita = null; S.pend.clear(); S.dias = []; quitarEscribiendo(); S.hayNuevo = false; $("#pill").hidden = true;
  pintarHilos(); pintarDias(); actualizarComposer(); pintarLista(); $("#mas").hidden = true;
  return cargarHistorial();
}
function cargarDias() { var k = S.hilo; return api("/api/dias?hilo=" + k).then(function (r) { if (k !== S.hilo) return; S.dias = r.dias || []; pintarDias(); }).catch(function () { }); }
function cambiarDia(d) {
  S.dia = d; S.msgs = []; S.vaciado = false; S.pend.clear(); quitarEscribiendo(); S.hayNuevo = false; $("#pill").hidden = true;
  pintarDias(); actualizarComposer(); pintarLista(); $("#mas").hidden = true;
  return cargarHistorial();
}
function revisarDia() {   // pasó la medianoche: el chat de hoy arranca vacío y lo anterior queda en el selector
  var hoy = diaStr();
  if (!S.entro || soloCode() || S.hoy === hoy) return;   // permiso "code": no hay chat
  var seguia = S.dia === S.hoy;
  S.hoy = hoy;
  if (seguia) cambiarDia(hoy).then(cargarDias); else { cargarDias(); actualizarComposer(); }
}
function cercaDelFondo() { return vChat.scrollHeight - vChat.scrollTop - vChat.clientHeight < 140; }
function pegarAbajo() {   // baja y queda "pegado": si el historial crece después, el ResizeObserver lo vuelve a bajar. Los scrolls propios no cuentan como que el dueño subió.
  S.pegado = true; if (vChat.scrollHeight - vChat.scrollTop - vChat.clientHeight < 1) return; S.prog = performance.now() + 150; vChat.scrollTop = vChat.scrollHeight;   // el scroll que sigue a este es nuestro, no del dueño
}
function scrollFondo() { var vacio = !!log.querySelector("[data-vacio]"); if (vacio) { S.pegado = false; vChat.scrollTop = 0; } else pegarAbajo(); /* con Hoy se empieza arriba (el orbe y el saludo) */ $("#pill").hidden = true; S.hayNuevo = false; }

function enlazar(txt) {   // https:// se vuelve link; el resto queda como texto
  var partesTxt = txt.split(/(https?:\/\/[^\s<>"']+)/), out = [];
  partesTxt.forEach(function (t, i) {
    if (i % 2 === 0) { if (t) out.push(t); return; }
    var cola = (/[.,;:!?)\]]+$/.exec(t) || [""])[0], url = t.slice(0, t.length - cola.length);
    out.push(h("a", { href: url, target: "_blank", rel: "noopener noreferrer", text: url }));
    if (cola) out.push(cola);
  });
  return out;
}
function pintarAdjunto(a) {
  if (!a || !a.url || !mismoOrigen(a.url)) return null;
  if (a.tipo === "video") {
    var caja = h("div", { class: "clip" });
    var thumb = h("button", { class: "thumb", type: "button", "aria-label": "Reproducir " + (a.titulo || "el video") }, a.duracion ? h("i", { text: mmss(a.duracion) }) : null);
    thumb.addEventListener("click", function () { abrirReproductor(a); });
    caja.append(thumb, h("dl", null, h("dt", { text: a.titulo || "Video" }), (a.lineas || []).map(function (l) { return h("dd", { text: l }); })));
    return caja;
  }
  if (a.tipo === "imagen") {
    var enlace = h("a", { href: a.url, target: "_blank", rel: "noopener" }, h("img", { src: a.url, alt: a.titulo || "Imagen", loading: "lazy" }));
    if (a.ficha) enlace.addEventListener("click", function (e) { e.preventDefault(); verFoto(a); });   // con ficha: el visor, no otra pestaña
    return h("figure", { class: "foto" }, enlace,
      a.ficha ? h("button", { class: "foto-ficha", type: "button", "aria-label": "Ver la ficha de la foto", title: "Ver la ficha", onclick: function () { verFoto(a); } }, icono("ficha")) : null,
      a.titulo ? h("figcaption", { text: a.titulo }) : null);
  }
  return h("a", { class: "archivo", href: a.url, download: a.titulo || "" }, icono("file"),
    h("span", null, a.titulo || "Archivo", a.bytes ? h("small", { text: tamano(a.bytes) }) : null));
}

/* Copiar: el ícono pasa a ✓ y salen 3 bolitas que se apagan (solo al tocar; sin animación con reduced-motion, por CSS) */
function chispas(b) {
  if (!b || b._ch) return;
  b._ch = true;
  var ic = b.firstChild, nube = h("span", { class: "chispas", "aria-hidden": "true" }, h("i"), h("i"), h("i"));
  b.replaceChildren(icono("check")); b.append(nube);
  setTimeout(function () { b._ch = false; b.replaceChildren(ic); }, 1100);
}
/* Tildes: sin id = reloj (enviando); con id = ✓ (guardado); ✓✓ si Astra lo tomó (empezó a escribir) o ya hay un mensaje suyo después. Se deduce de lo cargado: sobrevive a recargar. */
function tildar(el) {
  var t = el.querySelector(".tilde"), m = el._m; if (!t || !m) return;
  var dos = m.id != null && (S.tomado >= m.id || S.msgs.some(function (x) { return x.rol !== "yo" && x.id != null && x.id > m.id; }));
  var est = m.id == null ? (m._fallo ? "fallo" : "reloj") : dos ? "dos" : "uno";
  if (t.dataset.est === est) return;
  t.dataset.est = est; t.className = "tilde " + est;
  t.setAttribute("aria-label", { reloj: "Enviando", fallo: "No se envió", uno: "Enviado", dos: "Astra lo recibió" }[est]);
  t.replaceChildren.apply(t, est === "reloj" || est === "fallo" ? [] : est === "uno" ? [icono("check")] : [icono("check"), icono("check")]);
}
function tildarTodo() {
  log.querySelectorAll(".msg.me").forEach(tildar);
}
/* ---------- Texto de Astra: markdown (md.js, un solo renderizador por DOM). Las citas "> Autor" siguen siendo la cita con salto al original. ---------- */
function renderTexto(texto) {
  var out = [], md = [], enCodigo = false;
  function volcar() {
    if (!md.length) return;
    var t = md.join("\n\n"); md = [];
    out.push(window.JVMd && window.JVMd.dom ? window.JVMd.dom(t, { saltos: true }) : h("p", null, enlazar(t)));
  }
  String(texto || "").split(/\n{2,}/).forEach(function (p) {
    if (!p.trim()) return;
    var c = enCodigo ? null : citaDe(p.trim());
    if (c) { volcar(); out.push(c); return; }
    md.push(p);
    if ((p.match(/^```/gm) || []).length % 2) enCodigo = !enCodigo;   // un bloque de código con líneas en blanco sigue siendo uno
  });
  volcar();
  return out;
}
function largoTexto(raiz) {
  var w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT), n = 0, t;
  while ((t = w.nextNode())) n += t.data.length;
  return n;
}
function aclararDesde(raiz, desde) {   // lo que llegó después de `desde` caracteres se aclara; lo anterior no se toca
  var w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, { acceptNode: function (n) { return n.parentNode.closest(".cb, pre") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } });
  var nodos = [], t, pos = 0;
  while ((t = w.nextNode())) { nodos.push([t, pos]); pos += t.data.length; }
  nodos.forEach(function (x) {
    var n = x[0], ini = x[1];
    if (ini + n.data.length <= desde) return;
    if (ini < desde) n = n.splitText(desde - ini);
    var sp = h("span", { class: "palabra" }); n.replaceWith(sp); sp.append(n); mv.aclarar(sp);
  });
}
/* Texto que llega por partes. Cada parte se suma y se vuelve a pintar el markdown entero (un ** abierto o un bloque de código a medias
   se arreglan solos al llegar el resto); lo nuevo entra aclarándose. Con reduced-motion aparece directo. */
function agregarEn(f, trozo) {
  var cerca = cercaDelFondo(), antes = f.largo;
  f.texto += trozo;
  f.caja.replaceChildren.apply(f.caja, renderTexto(f.texto));
  f.largo = largoTexto(f.caja);
  if (!mv.reducido()) aclararDesde(f.caja, antes);
  if (cerca) pegarAbajo();
}
function puedeFluir(m) {
  var t = String(m.texto || "");
  return t.length > 0 && t.length < 1600 && !m.resultado && !m.adjunto && !(m.botones || []).some(function (b) { return b.id !== "escuchar"; });
}
function fluirTexto(caja, texto, el) {   // simulación: la respuesta ya completa se entrega por palabras en ~1,6 s como máximo
  var f = { caja: caja, texto: "", largo: 0 }, tok = texto.split(/(\s+)/).filter(Boolean), por = Math.max(1, Math.ceil(tok.length / 40)), i = 0;
  (function paso() {
    if (!caja.isConnected) { el.classList.remove("fluyendo"); return; }
    agregarEn(f, tok.slice(i, i + por).join("")); i += por;
    if (i < tok.length) setTimeout(paso, 40);
    else { el.classList.remove("fluyendo"); caja.replaceChildren.apply(caja, renderTexto(texto)); }
  })();
}
/* Para el evento `parcial` del server (aún no existe: CONTRATO.md "Chat en streaming"): window.JVChat.agregarParcial(texto) */
function agregarParcial(trozo) {
  if (!S.parcial) {
    quitarEscribiendo();
    var caja = h("div", { class: "md-flujo" }), el = h("div", { class: "msg bot fluyendo", "aria-busy": "true" }, h("div", { class: "burbuja" }, caja));
    if (S.tipeo) log.insertBefore(el, S.tipeo); else log.append(el);
    S.parcial = { el: el, f: { caja: caja, texto: "", largo: 0 } };
  }
  agregarEn(S.parcial.f, String(trozo || ""));
}
function cerrarParcial() { if (!S.parcial) return false; S.parcial.el.remove(); S.parcial = null; return true; }
function pintarMensaje(m, nuevo) {
  var yo = m.rol === "yo";
  var el = h("div", { class: "msg " + (yo ? "me fuera" : "bot") + (nuevo ? " nuevo" : "") + (m._local && !m._fallo ? " enviando" : "") + (m.fijado ? " fijado" : ""), "data-id": m.id });
  el._m = m;
  var cu = h("div", { class: "burbuja" });   // la burbuja adentro y la fila de acciones abajo, afuera (tuyo y de Astra)
  el.append(cu);
  if (m.fijado) cu.append(h("span", { class: "pin", "aria-label": "Mensaje fijado" }, icono("pin")));
  var fluir = nuevo && !yo && !mv.reducido() && puedeFluir(m);
  if (yo) String(m.texto || "").split(/\n{2,}/).forEach(function (p) { if (p.trim()) cu.append(citaDe(p.trim()) || h("p", null, enlazar(p.trim()))); });
  else if (fluir) {   // llega por palabras (simulado hasta que el server mande eventos `parcial`: agregarParcial es la misma vía)
    var caja = h("div", { class: "md-flujo" }); cu.append(caja); el.classList.add("fluyendo");
    requestAnimationFrame(function () { fluirTexto(caja, String(m.texto), el); });
  } else renderTexto(m.texto).forEach(function (n) { cu.append(n); });
  var adj = pintarAdjunto(m.adjunto); if (adj) cu.append(adj);
  if (m.resultado) {
    cu.append(h("div", { class: "result " + m.resultado.estado }, m.resultado.estado === "ok" ? icono("check") : null, m.resultado.texto));
  } else if (m.botones && m.botones.some(function (b) { return b.id !== "escuchar"; }) && m.id != null) {
    var cont = h("div", { class: "actions" });
    m.botones.forEach(function (b) {
      if (b.id === "escuchar") return;   // escuchar va en la fila de acciones (play)
      var clase = b.estilo === "peligro" ? "danger" : b.estilo === "fantasma" ? "ghost" : "primary";
      cont.append(h("button", { class: "btn small " + clase, type: "button", text: b.texto, "data-boton": b.id,
        onclick: function () { pulsar(m, b, cont); } }));
    });
    cu.append(cont);
  }
  if (m._fallo) {
    cu.append(h("div", { class: "fallo" }, "No se envió.", h("button", { type: "button", text: "Reintentar", onclick: function () { m._fallo = false; repintar(m); despachar(m); } })));
  }
  var p = partes(m.ts), texto = String(m.texto || "").trim();
  var acc = function (ico, nombre, fn, extra) {
    var b = h("button", Object.assign({ class: "acc-btn", type: "button", "aria-label": nombre, title: nombre }, extra || {}), icono(ico));
    b.addEventListener("click", function (e) { e.stopPropagation(); fn(b); });
    return b;
  };
  if (yo) {   // pie de tus mensajes: copiar/responder/compartir a la izquierda; hora y tildes (reloj, ✓ guardado, ✓✓ Astra lo tomó) a la derecha
    var estaFecha = p ? p.d + " " + MESES[p.mo - 1] + " " + p.y + ", " + p.hh + ":" + p.mm : "";
    cu.append(h("div", { class: "pie-yo" },
      h("span", { class: "hora-tildes", title: estaFecha },
        p ? h("time", { class: "hora", text: p.hh + ":" + p.mm }) : null,
        h("span", { class: "tilde", "aria-label": "Enviando" }))));
    tildar(el);
  } else if (p) cu.append(h("time", { class: "hora", text: p.hh + ":" + p.mm }));
  var fila = null;
  if (texto && m.id != null) {   // fila de acciones, afuera de la burbuja: copiar, responder, compartir (y escuchar en Astra)
    fila = h("div", { class: "msg-acc" },
      acc("copy", "Copiar", function (b) { copiar(texto).then(function () { toast("Copiado"); chispas(b); }, function () { toast("No se pudo copiar."); }); }),
      S.dia === diaStr() ? acc("reply", "Responder", function () { citar(m); }) : null,
      navigator.share ? acc("share", "Compartir", function () { navigator.share({ text: texto }).catch(function () { }); }) : null,
      !yo && S.dia === diaStr() && (m.botones || []).some(function (b) { return b.id === "escuchar"; })
        ? acc("book", "Ver informe", function () { location.hash = "#buendia"; }) : null,
      yo ? null : acc("reproducir", "Escuchar", function (b) { narrar(texto, b); }, { "data-boton": "escuchar" }));
    el.append(fila);   // en el celu se ve solo en el último mensaje de Astra (A11); los demás, por el toque largo de abrirMenu
  }
  return el;
}
function cambiarNodo(viejo, el) {   // el mensaje se vuelve a pintar (eco del server, tildes): si tu mensaje todavía vuela, el vuelo sigue en el nodo nuevo
  var vuelo = viejo._vuelo, bur = el.querySelector(".burbuja");
  if (vuelo && bur && vuelo.playState === "running") {
    var seguir = bur.animate(vuelo.effect.getKeyframes(), vuelo.effect.getTiming()); seguir.currentTime = vuelo.currentTime; el._vuelo = seguir;
  }
  viejo.replaceWith(el);
}
function repintar(m) {
  var viejo = m.id != null ? S.nodos.get(m.id) : (S.pend.get(m.cid) || {}).el;
  if (!viejo) return;
  var el = pintarMensaje(m, false);
  cambiarNodo(viejo, el);
  if (m.id != null) S.nodos.set(m.id, el); else S.pend.get(m.cid).el = el;
}
function separador(ts) {
  var p = partes(ts), k = p ? claveDia(p) : 0;
  if (!k || k === S.ultimoDia) return null;
  S.ultimoDia = k;
  return h("div", { class: "msg day", text: etiquetaDia(ts) });
}
function pintarLista() {
  if (narraEstado.boton) { pararNarracion(); marcarNarra(narraEstado.boton, false); narraEstado.boton = null; }
  log.replaceChildren(); S.nodos.clear(); S.ultimoDia = 0; S.tipeo = null;
  var borrado = S.vaciado && S.dia !== diaStr();   // el de hoy no se recupera: recién se ofrece desde otro día
  if (borrado) log.append(avisoVaciado());
  if (!S.msgs.length) { if (!borrado) log.append(vacioChat()); ponerPista(); return; }
  S.msgs.forEach(function (m) {
    var sep = separador(m.ts); if (sep) log.append(sep);
    var el = pintarMensaje(m, false); log.append(el);
    if (m.id != null) S.nodos.set(m.id, el); else if (S.pend.has(m.cid)) S.pend.get(m.cid).el = el;
  });
  ponerPista();
}
function ponerPista() {   // "Tirá hacia arriba para recuperar", siempre al final del log
  ajustarSugeridos();
  var p = log.querySelector(".tira-pista"); if (p) p.remove();
  if (S.dia !== diaStr() || !(S.vaciados > 0)) return;
  log.append(h("p", { class: "tira-pista", text: "Tirá hacia arriba para recuperar el chat vaciado" + (S.vaciados > 1 ? " · " + S.vaciados : "") }));
}
function vacioChat() {   // Hoy (vistas/hoy.js); en otro hilo u otro día, solo el orbe y el saludo
  return hoyVacio({ enviar: enviar, simple: S.hilo !== "dia" || S.dia !== diaStr() });
}
function avisoVaciado() {
  return h("div", { class: "vacio" }, h("b", { text: "Este chat fue borrado" }), h("div", null, h("button", {
    class: "btn ghost small", type: "button", text: "Recuperar chat", onclick: function (e) {
      e.currentTarget.disabled = true;
      api("/api/chat/recuperar", { method: "POST", body: { hilo: S.hilo } }).then(cargarHistorial).catch(function (er) { toast(textoError(er, "No se pudo recuperar.")); e.target.disabled = false; });
    }
  })));
}
function anadir(m, nuevo) {
  var v = log.querySelector("[data-vacio]"); if (v) { salidaHoy(v); v.remove(); ajustarSugeridos(); }
  var sep = separador(m.ts); if (sep) log.append(sep);
  var el = pintarMensaje(m, nuevo);
  if (S.tipeo) log.insertBefore(el, S.tipeo); else log.append(el);
  if (m.id != null) S.nodos.set(m.id, el);
  ponerPista();
  return el;
}
function avisarNuevo(propio) {
  if (S.vista !== "chat") { S.hayNuevo = true; if (!propio) $("#dotnew").hidden = false; return; }
  if (propio || cercaDelFondo()) scrollFondo();
  else { S.hayNuevo = true; $("#pill").hidden = false; }
}

function upsert(m) {
  var viejo, i, d = String(m.ts || "").slice(0, 10);
  actualizarFijados(m);   // la barra de fijados se actualiza aunque el mensaje sea de otro día o de otro chat
  if ((m.hilo || "dia") !== S.hilo) {   // llegó algo del otro chat: no se pinta acá, solo se marca la pestaña
    S.otro[m.hilo || "dia"] = true; pintarHilos();
    if (S.vista !== "chat" && m.rol !== "yo") $("#dotnew").hidden = false;
    return;
  }
  if (S.dia && d && d !== S.dia && !(m.cid && S.pend.has(m.cid))) {   // llegó algo de otro día: el chat que se ve no cambia
    if (S.dias.indexOf(d) < 0) { S.dias.push(d); pintarDias(); }
    return;
  }
  if (m.cid && S.pend.has(m.cid)) {   // llegó el eco de un mensaje que mandé yo
    viejo = S.pend.get(m.cid); S.pend.delete(m.cid);
    i = S.msgs.indexOf(viejo.m); if (i >= 0) S.msgs[i] = m;
    var el = pintarMensaje(m, false); cambiarNodo(viejo.el, el); S.nodos.set(m.id, el);
    return;
  }
  i = S.msgs.findIndex(function (x) { return x.id === m.id; });
  if (i >= 0) {
    S.msgs[i] = m;
    var previo = S.nodos.get(m.id), nuevo = pintarMensaje(m, false);
    if (previo) cambiarNodo(previo, nuevo);
    S.nodos.set(m.id, nuevo);
    return;
  }
  var reales = S.msgs.filter(function (x) { return x.id != null; }), ult = reales[reales.length - 1];
  S.msgs.push(m);
  var venia = m.rol !== "yo" && cerrarParcial();   // el texto ya se vio llegar: el definitivo entra sin animarse de nuevo
  if (!ult || m.id > ult.id) { anadir(m, S.vista === "chat" && !venia); avisarNuevo(m.rol === "yo"); if (m.rol !== "yo" && window.JVSonido) window.JVSonido.evento("llega"); }
  else { S.msgs.sort(porId); pintarLista(); }
}
function porId(a, b) { return (a.id == null ? Infinity : a.id) - (b.id == null ? Infinity : b.id); }

function mostrarEscribiendo() {
  if (S.tipeo || S.dia !== diaStr()) return;
  var cerca = cercaDelFondo();
  S.tipeo = h("div", { class: "msg bot", role: "status", "aria-label": "Astra está trabajando" },
    window.JVEscena.crear());
  log.append(S.tipeo);
  if (cerca && S.vista === "chat") scrollFondo();
  clearTimeout(S.tipeoT); S.tipeoT = setTimeout(quitarEscribiendo, 90000);
}
function quitarEscribiendo() { clearTimeout(S.tipeoT); if (S.tipeo) { S.tipeo.remove(); S.tipeo = null; } }

function cargarHistorial() {
  var dia = S.dia, hilo = S.hilo;
  if (!log.childElementCount) log.replaceChildren(h("div", { class: "chat-carga", "data-carga": "1", role: "status", "aria-label": "Cargando la conversación" }, esqueletoMensaje(), esqueletoMensaje(), esqueletoMensaje()));
  return api("/api/mensajes?limite=40&dia=" + dia + "&hilo=" + hilo).then(function (r) {
    if (dia !== S.dia || hilo !== S.hilo) return;   // mientras cargaba, se eligió otro día u otro chat
    S.msgs = r.mensajes || []; S.hayMas = !!r.hay_mas; S.ultimo = r.ultimo || 0; S.vaciado = !!r.vaciado; S.vaciados = r.vaciados || 0;
    enLinea(true); pintarHilos(); pintarDias(); actualizarComposer(); pintarLista(); $("#mas").hidden = !S.hayMas;
    cargarDias(); cargarFijados();
    if (S.vista === "chat") scrollFondo();
    consumirCompartido();
    if (!S.polling) bucle();
  }).catch(function (e) {
    if (!S.entro) return;
    log.replaceChildren(h("div", { class: "vacio" }, h("b", { text: "No pude cargar la conversación" }), textoError(e, "Probá de nuevo en un rato."),
      h("div", null, h("button", { class: "btn ghost small", type: "button", text: "Reintentar", onclick: cargarHistorial }))));
  });
}
function masAntiguos() {
  var primero = S.msgs.find(function (m) { return m.id != null; }); if (!primero) return;
  var b = $("#btn-mas"); b.disabled = true;
  api("/api/mensajes?antes=" + primero.id + "&limite=40&dia=" + S.dia + "&hilo=" + S.hilo).then(function (r) {
    var alto = vChat.scrollHeight, top = vChat.scrollTop;
    fusionar(r.mensajes || []); S.hayMas = !!r.hay_mas; $("#mas").hidden = !S.hayMas;
    vChat.scrollTop = top + (vChat.scrollHeight - alto);
  }).catch(function (e) { toast(textoError(e, "No se pudieron cargar.")); }).then(function () { b.disabled = false; });
}
function fusionar(lista) {
  var ids = new Set(S.msgs.map(function (m) { return m.id; }));
  lista.forEach(function (m) { if (!ids.has(m.id)) S.msgs.push(m); });
  S.msgs.sort(porId); pintarLista();
}
// narrarlo: vino de tocar la notificación; si el mensaje tiene "Escuchar" (el briefing), lo lee solo.
function irAMensaje(id, narrarlo) {
  ir("chat");
  var listo = S.nodos.get(id) ? Promise.resolve() : api("/api/mensajes?antes=" + (id + 1) + "&limite=1&hilo=" + S.hilo).then(function (r) {
    var m = (r.mensajes || [])[0], d = m && m.id === id ? String(m.ts).slice(0, 10) : S.dia;   // el mensaje puede ser de otro día
    return d !== S.dia ? cambiarDia(d) : null;
  }).then(function () {
    if (S.nodos.get(id)) return;
    return api("/api/mensajes?antes=" + (id + 1) + "&limite=40&dia=" + S.dia + "&hilo=" + S.hilo).then(function (r) {
      fusionar(r.mensajes || []); S.hayMas = S.hayMas || !!r.hay_mas; $("#mas").hidden = !S.hayMas;
    });
  }).catch(function () { });
  listo.then(function () {
    var m = S.msgs.filter(function (x) { return x.id === id; })[0];
    var brief = narrarlo && m && (m.botones || []).some(function (b) { return b.id === "escuchar"; });   // el briefing abre Buen día
    return brief ? api("/api/informe/hoy").then(function (r) { return !!r.informe; }, function () { return false; }) : false;
  }).then(function (aBuenDia) {
    if (aBuenDia) { S.bdNarrar = true; history.replaceState(null, "", "#buendia"); ir("buendia"); return; }
    var el = S.nodos.get(id);
    if (el) { el.scrollIntoView({ block: "center" }); el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); }
    var esc = narrarlo && el && el.querySelector('[data-boton="escuchar"]');
    if (esc) {
      esc.click();
      // sin gesto del usuario el navegador puede no dejar hablar: el botón queda llamando el toque
      setTimeout(function () { if (narraEstado.boton !== esc) esc.classList.add("pide-toque"); }, 800);
    }
    history.replaceState(null, "", "#chat");
  });
}

function nuevoCid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function enviar(texto) {
  if (S.dia !== diaStr()) return cambiarDia(diaStr()).then(function () { enviar(texto); });
  var m = { id: null, cid: nuevoCid(), rol: "yo", ts: ahoraTs(), texto: texto, adjunto: null, botones: [], resultado: null, _local: true };
  S.msgs.push(m);
  var desde = $("#composer").getBoundingClientRect();
  var el = anadir(m, true); S.pend.set(m.cid, { m: m, el: el });
  ir("chat"); scrollFondo(); if (window.JVSonido) window.JVSonido.evento("envia");
  var bur = el.querySelector(".burbuja");
  if (bur && desde.width && !mv.reducido()) el._vuelo = mv.volar(desde, bur, { d: 4, opacidad: .4 });   // sale del composer y se acomoda en el historial
  despachar(m); setTimeout(cargarSugeridos, 2000);
}
function despachar(m) {
  api("/api/chat", { method: "POST", body: { texto: m.texto, cid: m.cid, hilo: S.hilo } }).then(function (r) { upsert(r.mensaje); }).catch(function (e) {
    if (!S.entro || !S.pend.has(m.cid)) return;
    m._fallo = true; repintar(m);
    if (e.status) toast(e.texto || "No se pudo enviar.");
  });
}
function pulsar(m, b, cont) {
  var bs = $$(".btn", cont); bs.forEach(function (x) { x.disabled = true; });
  api("/api/boton", { method: "POST", body: { mensaje: m.id, boton: b.id } }).then(function (r) { upsert(r.mensaje); }).catch(function (e) {
    toast(textoError(e, "No se pudo.")); bs.forEach(function (x) { x.disabled = false; });
  });
}


/* ---------- Copiar, citar, guardar y compartir ---------- */
function copiar(txt) {
  var viaApi = navigator.clipboard && window.isSecureContext ? navigator.clipboard.writeText(txt) : Promise.reject();
  return viaApi.catch(function () {
    var t = h("textarea", { class: "oculto", readonly: true }); t.value = txt; document.body.append(t); t.select();
    var ok = false; try { ok = document.execCommand("copy"); } catch (_) { /* sin soporte */ }
    t.remove(); if (!ok) throw new Error("copiar");
  });
}
function nombreAdjunto(a) {
  var url = new URL(a.url, location.origin).pathname.split("/").pop() || "", tit = String(a.titulo || "").replace(/[\\/:*?"<>|]+/g, " ").trim();
  var ext = function (s) { return (/\.[A-Za-z0-9]{2,5}$/.exec(s) || [""])[0]; };
  var porTipo = a.tipo === "video" ? ".mp4" : a.tipo === "imagen" ? ".jpg" : "";
  return tit ? tit + (ext(tit) ? "" : ext(url) || porTipo) : (url || "archivo") + (ext(url) ? "" : porTipo);
}
function guardarArchivo(a) {
  var l = h("a", { href: a.url, download: nombreAdjunto(a), class: "oculto" });
  document.body.append(l); l.click(); l.remove();
  toast("Guardando " + nombreAdjunto(a));
}
function compartirArchivo(a) {
  toast("Preparando el archivo");
  return fetch(a.url, { credentials: "same-origin" }).then(function (r) { if (!r.ok) throw new Error("http"); return r.blob(); }).then(function (b) {
    var f = new File([b], nombreAdjunto(a), { type: b.type });
    if (!navigator.canShare || !navigator.canShare({ files: [f] })) { toast("Este dispositivo no puede compartir archivos."); return; }
    return navigator.share({ files: [f] });
  }).catch(function (e) { if (!e || e.name !== "AbortError") toast("No se pudo compartir el archivo."); });
}
function adjuntoDe(m) { return m.adjunto && m.adjunto.url && mismoOrigen(m.adjunto.url) ? m.adjunto : null; }

function textoPlano(s) { return String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); }
function citar(m) {
  var a = adjuntoDe(m), t = String(m.texto || "").trim() || (a && (a.titulo || "Archivo")) || "";
  t = t.replace(/\s*\n+\s*/g, "\n");
  S.cita = { quien: m.rol === "yo" ? "Yo" : "Astra", texto: t.length > 300 ? t.slice(0, 300).trimEnd() + "…" : t };
  pintarCita(); $("#msg").focus();
}
function pintarCita() {
  var c = S.cita, caja = $("#cita");
  caja.hidden = !c || $("#composer").hidden;
  if (c) { $("#cita-quien").textContent = "Respondiendo a " + (c.quien === "Yo" ? "vos" : c.quien); $("#cita-txt").textContent = c.texto; }
}
function conCita(txt) {   // la cita viaja como texto (> Autor, > línea...) y Astra la lee como contexto
  var c = S.cita; S.cita = null; pintarCita();
  return c ? ["> " + c.quien].concat(c.texto.split("\n").map(function (l) { return "> " + l; })).join("\n") + "\n\n" + txt : txt;
}
function citaDe(p) {   // el párrafo es una cita si todas sus líneas empiezan con ">"
  var c = citaPartes(p);
  if (!c) return null;
  var id = idDeCita(c.texto, S.msgs);   // el original cargado en el chat: la cita lleva a esa burbuja
  var bq = h("blockquote", {
    class: "cita-q" + (id != null ? " cita-ir" : ""),
    "data-cita-target": id != null ? id : null,
    title: id != null ? "Ir al mensaje original" : null,
    role: id != null ? "link" : null,
    tabindex: id != null ? "0" : null,
    onclick: id != null ? function (e) { irACita(e.currentTarget.getAttribute("data-cita-target")); } : null,
    onkeydown: id != null ? function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); irACita(e.currentTarget.getAttribute("data-cita-target")); }
    } : null
  },
    c.quien ? h("b", { text: c.quien === "Yo" ? "Vos" : c.quien }) : null, h("span", { text: c.texto }));
  return bq;
}
function citaPartes(p) {   // {quien, texto} del párrafo citado, o null si no es una cita
  var ls = p.split("\n");
  if (!ls.every(function (l) { return /^>/.test(l); })) return null;
  ls = ls.map(function (l) { return l.replace(/^>\s?/, ""); });
  var quien = ls.length > 1 ? ls.shift() : "";
  return { quien: quien, texto: ls.join("\n") };
}
function idDeCita(texto, msgs) {   // busca el mensaje original entre los cargados por coincidencia simple de texto
  var busca = textoPlano(texto).replace(/…$/, "").trim();
  if (busca.length < 2) return null;
  var mejor = null, puntaje = 0;
  msgs.forEach(function (m) {
    if (m.id == null || !m.texto) return;
    // lo citado no puede caer dentro de otra cita (> ...): eso es la respuesta, no el original
    var cuerpo = String(m.texto).split(/\n{2,}/).filter(function (p) {
      return !p.split("\n").every(function (l) { return /^\s*>/.test(l); });
    }).join("\n");
    var t = textoPlano(cuerpo);
    if (!t) return;
    var p = t === busca ? 3 : t.indexOf(busca) === 0 ? 2 : t.indexOf(busca) >= 0 ? 1 : 0;
    if (p > puntaje || (p && p === puntaje && m.id > mejor)) { mejor = m.id; puntaje = p; }
  });
  return mejor;
}

/* ---------- Mensajes fijados ---------- */
function resumenFijado(m) {
  var t = String(m.texto || "").replace(/\s+/g, " ").trim();
  if (!t && m.adjunto) t = m.adjunto.titulo || "Archivo";
  return t.length > 60 ? t.slice(0, 58).trimEnd() + "…" : t;
}
function cargarFijados() {
  return api("/api/mensajes/fijados").then(function (r) {
    S.fijados = r.fijados || [];
    pintarFijados();
  }).catch(function () { });
}
function pintarFijados() {
  armarCabecera();
  var barra = $("#fijados"), lista = S.fijados || [];
  $("#v-chat").classList.toggle("con-fijados", lista.length > 0);
  btnFij.hidden = !lista.length; $("#fij-n").textContent = String(lista.length);
  if (!lista.length) { if (panelAbierto && panelAbierto.cont === barra) cerrarPanel(); barra.replaceChildren(); return; }
  poner(barra, [h("b", { class: "fij-tit", text: "Fijados" })].concat(lista.map(function (m) {
    var p = partes(m.ts);
    return h("button", { class: "fij-it", type: "button", title: resumenFijado(m), onclick: function () { cerrarPanel(); irAFijado(m.id); } },
      icono("pin"), h("span", { class: "fij-txt", text: resumenFijado(m) }), p ? h("span", { class: "fij-hora", text: p.hh + ":" + p.mm }) : null);
  })));
}
function actualizarFijados(m) {
  if (!m || m.id == null) return;
  var lista = S.fijados || (S.fijados = []), i = lista.findIndex(function (x) { return x.id === m.id; }), cambio = false;
  if (m.fijado) {
    if (i < 0) { lista.push(m); lista.sort(function (a, b) { return b.id - a.id; }); cambio = true; }
    else if (lista[i] !== m) { lista[i] = m; cambio = true; }
  } else if (i >= 0) { lista.splice(i, 1); cambio = true; }
  if (cambio) pintarFijados();
}
var CENTRO = { block: "center" };   // scrollIntoView: centra la burbuja en el chat
function irAFijado(id) {
  var el = S.nodos.get(id);
  if (!el) { irAMensaje(id); return; }
  el.scrollIntoView(CENTRO);
  el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
}
function irACita(id) {   // igual que irAFijado, pero el id llega como atributo (texto)
  var n = Number(id);
  if (!isFinite(n)) return;
  var el = S.nodos.get(n);
  if (!el) { irAMensaje(n); return; }
  el.scrollIntoView(CENTRO);
  el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
}
var buscarTimer = 0, buscarSeq = 0;
// El buscador es una capa: el "atrás" del celu y Esc lo cierran sin irse del chat.
var buscarEnCapa = false;
function abrirBuscar() {
  $("#buscar").hidden = false; $("#buscar-q").value = ""; $("#bus-lista").replaceChildren(); $("#buscar-q").focus();
  if (!buscarEnCapa) { buscarEnCapa = true; abrirCapa(function () { buscarEnCapa = false; $("#buscar").hidden = true; }); }
}
function cerrarBuscar() { if (buscarEnCapa) cerrarCapa(); else $("#buscar").hidden = true; }
function buscarAhora(q) {
  var lista = $("#bus-lista"), seq = ++buscarSeq;
  if (q.trim().length < 2) return lista.replaceChildren();
  api("/api/mensajes/buscar?q=" + encodeURIComponent(q) + "&hilo=" + S.hilo).then(function (r) {
    if (seq !== buscarSeq) return;
    var res = r.resultados || [], dd = function (n) { return ("0" + n).slice(-2); };
    if (!res.length) return lista.replaceChildren(h("p", { class: "bus-vacio", text: "Sin resultados" }));
    poner(lista, res.map(function (m) {
      var p = partes(m.ts);
      return h("button", { class: "bus-it", type: "button", onclick: function () { cerrarBuscar(); irAMensaje(m.id); } },
        h("span", { class: "bus-cuando", text: p ? dd(p.d) + "/" + dd(p.mo) + " " + p.hh + ":" + p.mm : "" }), h("span", { class: "bus-txt", text: resumenFijado(m) }));
    }));
  }).catch(function (e) { if (seq === buscarSeq) lista.replaceChildren(h("p", { class: "bus-vacio", text: textoError(e, "No se pudo buscar.") })); });
}
function fijarMensaje(m) {
  return api("/api/mensaje/fijar", { method: "POST", body: { id: m.id, fijado: !m.fijado } }).then(function (r) {
    var msg = r.mensaje;
    if (!msg) return;
    upsert(msg);
    toast(msg.fijado ? "Mensaje fijado" : "Mensaje desfijado");
  }).catch(function (er) { toast(textoError(er, "No se pudo fijar el mensaje.")); });
}

/* ---------- Menú del mensaje (mantener apretado o clic derecho) ---------- */
var ctx = null, lpT = 0, lpX = 0, lpY = 0;
function abrirMenu(el) {
  var m = el._m; if (ctx || !m) return;
  var texto = String(m.texto || "").trim(), a = adjuntoDe(m);
  if (!texto && !a) return;
  var r = el.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight, gap = 10;
  var copia = el.cloneNode(true);
  copia.classList.remove("nuevo", "enviando", "flash"); copia.removeAttribute("data-id");
  copia.querySelectorAll(".actions, .fallo, .msg-acc").forEach(function (n) { n.remove(); });
  copia.classList.add("ctx-msg");
  copia.style.left = r.left + "px"; copia.style.width = r.width + "px";

  function seleccion() {
    var s = window.getSelection();
    return s && !s.isCollapsed && copia.contains(s.anchorNode) ? s.toString().trim() : "";
  }
  var items = [];
  function item(ico, txt, fn) {
    var b = h("button", { class: "ctx-it", type: "button", role: "menuitem" }, h("span", { text: txt }), icono(ico));
    b.addEventListener("click", function () { fn(b); });
    items.push(b); return b;
  }
  if (texto && S.dia === diaStr()) item("reply", "Responder", function () { cerrarCapa(); citar(m); });
  var esc = texto && el.querySelector('.msg-acc [data-boton="escuchar"]');   // A11: en el celu la fila no se ve; Escuchar va acá
  if (esc) item("reproducir", "Escuchar", function () { cerrarCapa(); narrar(texto, esc); });
  if (m.id != null) item("pin", m.fijado ? "Desfijar" : "Fijar", function () { cerrarCapa(); fijarMensaje(m); });
  if (texto) item("copy", "Copiar", function () {
    copiar(seleccion() || texto).then(function () { toast("Copiado"); }, function () { toast("No se pudo copiar."); }); cerrarCapa();
  });
  if (texto) item("select", "Seleccionar", function (b) {
    var ps = copia.querySelectorAll("p, blockquote, li, pre, h3, h4, h5, td"), rg = document.createRange(), s = window.getSelection();
    copia.classList.add("sel"); rg.setStartBefore(ps[0] || copia.firstChild); rg.setEndAfter(ps[ps.length - 1] || copia.lastChild);
    s.removeAllRanges(); s.addRange(rg); b.remove();
  });
  if (texto && navigator.share) item("share", "Compartir", function () {
    var t = seleccion() || texto; cerrarCapa(); navigator.share({ text: t }).catch(function () { });
  });
  if (a) item("save", "Guardar archivo", function () { cerrarCapa(); guardarArchivo(a); });
  if (a && navigator.share) item("share", "Compartir archivo", function () { cerrarCapa(); compartirArchivo(a); });

  var menu = h("div", { class: "ctx-menu", role: "menu" }, items);
  menu.addEventListener("mousedown", function (e) { e.preventDefault(); });   // tocar el menú no suelta la selección
  var fondo = h("div", { class: "ctx-fondo" });
  fondo.addEventListener("click", cerrarCapa);
  var capa = h("div", { class: "ctx", role: "dialog", "aria-label": "Opciones del mensaje" }, fondo, copia, menu);
  document.body.append(capa);

  var w = Math.min(240, vw - 32), mh = menu.offsetHeight, tope = 16, base = 16;
  copia.style.maxHeight = Math.max(80, vh - mh - gap - tope - base) + "px";
  var ch = copia.offsetHeight, top = Math.max(tope, Math.min(r.top, vh - base - mh - gap - ch));
  copia.style.top = top + "px";
  menu.style.width = w + "px"; menu.style.top = top + ch + gap + "px";
  menu.style.left = Math.max(16, Math.min(el.classList.contains("me") ? r.right - w : r.left, vw - w - 16)) + "px";
  el.classList.add("ctx-oculto");
  ctx = { cerrar: function () { capa.remove(); el.classList.remove("ctx-oculto"); ctx = null; var s = window.getSelection(); if (s) s.removeAllRanges(); } };
  abrirCapa(ctx.cerrar);
  requestAnimationFrame(function () { capa.classList.add("in"); });
}
function lpCancelar() { clearTimeout(lpT); lpT = 0; }
function mensajeDe(e) { var el = e.target.closest ? e.target.closest(".msg.me, .msg.bot") : null; return el && el._m && !e.target.closest(".actions, .fallo, video") ? el : null; }
log.addEventListener("contextmenu", function (e) { var el = mensajeDe(e); if (!el) return; e.preventDefault(); lpCancelar(); abrirMenu(el); });
log.addEventListener("pointerdown", function (e) {
  if (e.pointerType === "mouse") return;
  var el = mensajeDe(e); if (!el) return;
  lpX = e.clientX; lpY = e.clientY;
  lpT = setTimeout(function () { lpT = 0; if (navigator.vibrate) navigator.vibrate(12); abrirMenu(el); }, 420);
});
log.addEventListener("pointermove", function (e) { if (lpT && Math.hypot(e.clientX - lpX, e.clientY - lpY) > 10) lpCancelar(); });
log.addEventListener("pointerup", lpCancelar);
log.addEventListener("pointercancel", lpCancelar);
vChat.addEventListener("scroll", function () { if (!(S.prog > performance.now())) lpCancelar(); }, { passive: true });   // el pegado al final no cancela un toque largo

/* ---------- Menú del chat (mantener apretado donde no hay mensajes) ---------- */
function vacioDe(e) { return !ctx && S.vista === "chat" && S.dia === diaStr() && !e.target.closest(".msg, button, a, video, textarea, input"); }
function abrirMenuChat() {
  var menu = h("div", { class: "ctx-menu", role: "menu" }), fondo = h("div", { class: "ctx-fondo" });
  function item(ico, txt, fn) {
    var b = h("button", { class: "ctx-it", type: "button", role: "menuitem" }, h("span", { text: txt }), icono(ico));
    b.addEventListener("click", fn); return b;
  }
  function confirmar() {
    poner(menu, [h("p", { class: "ctx-q", text: "¿Vaciar el chat? Lo recuperás tirando hacia arriba." }), item("x", "Sí, vaciar", function () {
      cerrarCapa();
      api("/api/chat/vaciar", { method: "POST", body: { hilo: S.hilo } }).then(cargarHistorial).catch(function (er) { toast(textoError(er, "No se pudo vaciar.")); });
    }), item("chev", "No", cerrarCapa)]);
  }
  poner(menu, item("x", "Vaciar chat", confirmar));
  fondo.addEventListener("click", cerrarCapa);
  var capa = h("div", { class: "ctx", role: "dialog", "aria-label": "Opciones del chat" }, fondo, menu);
  document.body.append(capa);
  var w = Math.min(260, window.innerWidth - 32);
  menu.style.width = w + "px"; menu.style.left = (window.innerWidth - w) / 2 + "px"; menu.style.top = window.innerHeight / 3 + "px";
  ctx = { cerrar: function () { capa.remove(); ctx = null; } };
  abrirCapa(ctx.cerrar);
  requestAnimationFrame(function () { capa.classList.add("in"); });
}
/* ---------- Tirar hacia arriba para recuperar el chat vaciado (en el final del chat de hoy) ---------- */
var UMBRAL_TIRA = 70, tiraBarra = $("#tira");
function tiraPuede() {
  return S.vista === "chat" && S.dia === diaStr() && S.vaciados > 0 && !tira.enVuelo && vChat.scrollTop + vChat.clientHeight >= vChat.scrollHeight - 2;
}
function tiraPintar(dy) {
  tira.dy = dy;
  var pasa = dy >= UMBRAL_TIRA;
  if (pasa && !tira.pasa && navigator.vibrate) navigator.vibrate(12);
  tira.pasa = pasa;
  tiraBarra.classList.toggle("suelta", dy <= 0);
  if (dy > 0) tiraBarra.hidden = false;
  tiraBarra.style.height = dy > 0 ? Math.min(64, 28 * Math.log2(1 + dy / 24)) + "px" : "0";
  if (dy <= 0) setTimeout(function () { if (!tira.dy) tiraBarra.hidden = true; }, 220);
  tiraBarra.textContent = pasa ? "Soltá para recuperar" : "Tirá para recuperar";
}
function tiraSoltar() {
  var dispara = tira.pasa;
  tira.y0 = null; tiraPintar(0);
  if (!dispara || tira.enVuelo) return;
  tira.enVuelo = true;
  api("/api/chat/recuperar", { method: "POST", body: { hilo: S.hilo } }).then(cargarHistorial)
    .catch(function (er) { toast(textoError(er, "No se pudo recuperar.")); }).then(function () { tira.enVuelo = false; });
}
vChat.addEventListener("touchstart", function (e) { tira.y0 = tiraPuede() && e.touches.length === 1 ? e.touches[0].clientY : null }, { passive: true });
vChat.addEventListener("touchmove", function (e) {
  if (tira.y0 === null) return;
  var dy = tira.y0 - e.touches[0].clientY;
  if (dy <= 0) { if (tira.dy) tiraPintar(0); return; }
  e.preventDefault(); tiraPintar(dy);
}, { passive: false });
vChat.addEventListener("touchend", function () { if (tira.y0 !== null) tiraSoltar(); });
vChat.addEventListener("touchcancel", function () { if (tira.y0 !== null) { tira.y0 = null; tiraPintar(0); } });
vChat.addEventListener("wheel", function (e) {
  if (e.deltaY <= 0 || !tiraPuede()) return;
  tiraPintar(tira.dy + e.deltaY);
  clearTimeout(tira.wheelT);
  if (tira.pasa) { tiraSoltar(); return; }
  tira.wheelT = setTimeout(function () { tiraPintar(0); }, 400);
}, { passive: true });

vChat.addEventListener("contextmenu", function (e) { if (!vacioDe(e)) return; e.preventDefault(); lpCancelar(); abrirMenuChat(); });
vChat.addEventListener("pointerdown", function (e) {
  if (e.pointerType === "mouse" || !vacioDe(e)) return;
  lpX = e.clientX; lpY = e.clientY;
  lpT = setTimeout(function () { lpT = 0; if (navigator.vibrate) navigator.vibrate(12); abrirMenuChat(); }, 420);
});
vChat.addEventListener("pointermove", function (e) { if (lpT && Math.hypot(e.clientX - lpX, e.clientY - lpY) > 10) lpCancelar(); });
vChat.addEventListener("pointerup", lpCancelar);
vChat.addEventListener("pointercancel", lpCancelar);
$("#cita-x").addEventListener("click", function () { S.cita = null; pintarCita(); });
$("#buscar-x").addEventListener("click", cerrarBuscar);
$("#buscar-q").addEventListener("keydown", function (e) { if (e.key === "Escape") { e.preventDefault(); cerrarBuscar(); } });
$("#buscar-q").addEventListener("input", function (e) { var q = e.target.value; clearTimeout(buscarTimer); buscarTimer = setTimeout(function () { buscarAhora(q); }, 250); });


/* ---------- Sugeridos: lo que más le mandás a Astra ---------- */
function claveSug(t) { return String(t).toLowerCase().split(/\s+/).join(" ").replace(/^[.!?¡¿ ]+|[.!?¡¿ ]+$/g, ""); }
function sugOcultos() { try { return JSON.parse(ls.get("jv_sug_ocultos") || "[]"); } catch (_) { return []; } }
function cargarSugeridos() {
  return api("/api/sugeridos?limite=12").then(function (r) { S.sugeridos = r.sugeridos || []; pintarSugeridos(); }).catch(function () { });
}
function pintarSugeridos() {
  var caja = $("#sugeridos"), oc = sugOcultos();
  var lista = (S.sugeridos || []).filter(function (s) { return oc.indexOf(claveSug(s.texto)) < 0; }).slice(0, 6);
  caja.replaceChildren.apply(caja, lista.map(function (s) {
    var b = h("button", { class: "sug", type: "button", text: s.texto, title: "Mantené apretado para ocultarlo" }), t = 0, largo = false;
    var ocultar = function () { var o = sugOcultos(); o.push(claveSug(s.texto)); ls.set("jv_sug_ocultos", JSON.stringify(o)); toast("Sugerido oculto. Se puede volver a mostrar en Ajustes."); pintarSugeridos(); };
    b.addEventListener("pointerdown", function () { largo = false; t = setTimeout(function () { largo = true; if (navigator.vibrate) navigator.vibrate(12); ocultar(); }, 600); });
    ["pointerup", "pointerleave", "pointercancel"].forEach(function (n) { b.addEventListener(n, function () { clearTimeout(t); }); });
    b.addEventListener("contextmenu", function (e) { e.preventDefault(); clearTimeout(t); if (!largo) ocultar(); });
    b.addEventListener("mousedown", function (e) { e.preventDefault(); });   // tocar un sugerido no le saca el foco al texto (en el celu los sugeridos solo se ven con el texto enfocado)
    b.addEventListener("click", function () { if (!largo) enviar(s.texto); });
    return b;
  }));
  S.sugHay = lista.length > 0; ajustarSugeridos();
}
function ajustarSugeridos() { $("#sugeridos").hidden = !S.sugHay || S.vista !== "chat" || $("#composer").hidden || !!$("#msg").value || !!log.querySelector("[data-vacio][data-sug]"); }   // con Hoy y sus sugerencias contextuales, las frecuentes se esconden
document.addEventListener("jv-hoy", ajustarSugeridos);


$("#btn-mas").addEventListener("click", masAntiguos);
setInterval(revisarDia, 30000);
document.addEventListener("visibilitychange", function () { if (!document.hidden) revisarDia(); });

// Botón "ir al último mensaje" del chat (mismo aspecto y comportamiento que el de Code): sale cuando no estás abajo, baja suave al tocarlo.
var btnAbajo = h("button", { class: "cd-fondo cd-ir-fondo", id: "chat-fondo", type: "button", "aria-label": "Ir al último mensaje", title: "Ir al último mensaje", hidden: true,
  onclick: function () { vChat.scrollTo({ top: vChat.scrollHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); } }, icono("down"));
$("#pill").after(btnAbajo);
function pintarAbajo() { btnAbajo.hidden = S.vista !== "chat" || cercaDelFondo(); }
/* Pegado al final: si el historial crece después de bajar (imágenes, animaciones, fuente), el último mensaje no queda cortado bajo las sugerencias ni el composer. */
vChat.addEventListener("scroll", function () { if (!(S.prog > performance.now())) S.pegado = vChat.scrollHeight - vChat.scrollTop - vChat.clientHeight < 8; }, { passive: true });
if (window.ResizeObserver) new ResizeObserver(function () { if (S.pegado && S.vista === "chat" && !log.querySelector("[data-vacio]")) pegarAbajo(); }).observe(log);
vChat.addEventListener("scroll", function () { if (cercaDelFondo()) { $("#pill").hidden = true; S.hayNuevo = false; } pintarAbajo(); }, { passive: true });
window.addEventListener("hashchange", function () { setTimeout(pintarAbajo, 60); });
$("#pill").addEventListener("click", scrollFondo);

var tactil = window.matchMedia("(pointer: coarse)");
function guardarBorrador() { ls.set(BORRADOR, msg.value); }
function ponerBorrador() {   // al abrir: lo que había vuelve al composer ya listo (alto, botón, sugeridos y "/")
  var v = ls.get(BORRADOR); if (!v) return;
  msg.value = v; msg.dispatchEvent(new Event("input"));
}
msg.addEventListener("input", function () {
  guardarBorrador();
  msg.style.height = "auto"; msg.style.height = Math.min(msg.scrollHeight, 120) + "px";
  $("#btn-send").disabled = !msg.value.trim(); ajustarSugeridos(); pintarComandos();
});
// Lista de "/" al escribir: todos los comandos que contienen lo escrito (los da el server en /api/comandos)
var sugCmd = $("#sug-cmd");
function pintarComandos() {
  var m = /^\/(\S*)$/.exec(msg.value);
  if (!m || S.vista !== "chat" || $("#composer").hidden) { sugCmd.hidden = true; return; }
  (S.comandos ? Promise.resolve(S.comandos) : api("/api/comandos").then(function (r) { S.comandos = r.comandos || []; return S.comandos; })).then(function (l) {
    var q = (/^\/(\S*)$/.exec(msg.value) || [, null])[1];
    if (q === null) { sugCmd.hidden = true; return; }
    var f = l.filter(function (c) { return c.nombre.toLowerCase().indexOf(q.toLowerCase()) >= 0; });
    poner(sugCmd, f.map(function (c) {
      return h("button", { class: "cd-sug-it", type: "button", onclick: function () { msg.value = "/" + c.nombre + " "; guardarBorrador(); msg.focus(); sugCmd.hidden = true; $("#btn-send").disabled = false; } },
        h("b", { text: "/" + c.nombre }), h("small", { text: c.texto }));
    }));
    sugCmd.hidden = !f.length;
  }).catch(function () { sugCmd.hidden = true; });
}
document.addEventListener("pointerdown", function (e) { if (!sugCmd.hidden && !e.target.closest("#sug-cmd, #msg")) sugCmd.hidden = true; });
/* Enviar sin soltar el foco del texto: en el celu, con el teclado abierto la barra de abajo se esconde y el composer baja; si el toque le saca el foco al texto,
   la barra vuelve y el composer sube a mitad del toque, el dedo se suelta sobre otro botón y el clic se pierde (el envío "no hacía nada"). */
["pointerdown", "mousedown"].forEach(function (t) { $("#btn-send").addEventListener(t, function (e) { e.preventDefault(); }); });
msg.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && !tactil.matches) { e.preventDefault(); $("#composer").requestSubmit(); } });
$("#composer").addEventListener("submit", function (e) {
  e.preventDefault();
  var txt = msg.value.trim(); if (!txt) return;
  msg.value = ""; ls.del(BORRADOR); msg.style.height = "auto"; $("#btn-send").disabled = true; ajustarSugeridos(); sugCmd.hidden = true;
  enviar(conCita(txt));
});
// menú del "+": Archivo | Cámara (la cámara abre la vista previa en vivo: JVCamara, camara.js)
function menuAdjuntar(ancla, alElegir, alFoto, soloImagenes, alArchivo) {   // con `alArchivo`: tres opciones, Fotos (solo imágenes) | Archivo (explorador, cualquier tipo) | Cámara
  var viejo = document.querySelector(".menu-adj"); if (viejo) { viejo.remove(); return; }
  var galeria = h("input", { type: "file", accept: soloImagenes ? "image/*" : "", multiple: !!soloImagenes, class: "oculto", tabindex: "-1", "aria-hidden": "true" });
  galeria.addEventListener("change", function () { var fs = Array.prototype.slice.call(galeria.files); galeria.value = ""; if (fs.length) alElegir(fs); });
  var archivos = alArchivo ? h("input", { type: "file", multiple: true, class: "oculto", tabindex: "-1", "aria-hidden": "true" }) : null;
  if (archivos) archivos.addEventListener("change", function () { var fs = Array.prototype.slice.call(archivos.files); archivos.value = ""; if (fs.length) alArchivo(fs); });
  var menu = h("div", { class: "menu-adj", role: "menu" },
    h("button", { type: "button", role: "menuitem", onclick: function () { cerrar(); galeria.click(); } }, icono(alArchivo ? "imagen" : "file"), alArchivo ? "Fotos" : "Archivo"),
    alArchivo ? h("button", { type: "button", role: "menuitem", onclick: function () { cerrar(); archivos.click(); } }, icono("file"), "Archivo") : null,
    h("button", { type: "button", role: "menuitem", onclick: function () { cerrar(); window.JVCamara.abrir({ alFoto: alFoto }); } }, icono("camara"), "Cámara"));
  function cerrar() { menu.hidden = true; setTimeout(function () { menu.remove(); }, 0); document.removeEventListener("pointerdown", fuera, true); }
  function fuera(e) { if (!menu.contains(e.target) && !ancla.contains(e.target)) cerrar(); }
  document.body.append(menu, galeria); if (archivos) document.body.append(archivos);   // el input vive en el body: sigue existiendo con el selector del sistema abierto
  var r = ancla.getBoundingClientRect();
  menu.style.left = Math.max(8, r.left) + "px"; menu.style.bottom = (window.innerHeight - r.top + 6) + "px";
  document.addEventListener("pointerdown", fuera, true);
  setTimeout(function () { var b = menu.querySelector("button"); if (b) b.focus(); }, 0);
}
$("#btn-attach").addEventListener("click", function () { menuAdjuntar(this, subirVarios, subirArchivo, true, subirVarios); });
function subirVarios(fs) {   // Fotos y Archivo: de a uno, en orden
  fs = fs.filter(function (f) { if (f.size > 50 * 1024 * 1024) { toast(f.name + " pesa más de 50 MB."); return false; } return true; });
  fs.reduce(function (p, f) { return p.then(function () { return subirArchivo(f, ""); }); }, Promise.resolve());
}
var subiendo = false;
function estaSubiendo() { return subiendo; }
function subirArchivo(f, texto) {   // devuelve la promesa; `texto` es la ficha de la cámara
  subiendo = true;
  var fd = new FormData(); fd.append("archivo", f); if (texto) fd.append("texto", texto);
  toast("Subiendo " + f.name);
  return api("/api/subir", { method: "POST", body: fd }).then(function (r) { upsert(r.mensaje); })
    .catch(function (e) { toast(e.status === 501 ? "Todavía no se pueden adjuntar archivos." : textoError(e, "No se pudo subir el archivo.")); })
    .then(function () { subiendo = false; });
}

// lo que usan el núcleo y otras vistas
Object.assign(NU, {
  actualizarComposer: actualizarComposer, cargarHistorial: cargarHistorial, cargarSugeridos: cargarSugeridos,
  cercaDelFondo: cercaDelFondo, compartirArchivo: compartirArchivo, copiar: copiar, enviar: enviar, estaSubiendo: estaSubiendo,
  guardarArchivo: guardarArchivo, irAMensaje: irAMensaje, menuAdjuntar: menuAdjuntar, mostrarEscribiendo: mostrarEscribiendo,
  pintarCita: pintarCita, pintarSugeridos: pintarSugeridos, ponerBorrador: ponerBorrador, quitarEscribiendo: quitarEscribiendo,
  agregarParcial: agregarParcial, scrollFondo: scrollFondo, sugOcultos: sugOcultos, tildarTodo: tildarTodo, upsert: upsert
});
armarCabecera();
window.JVChat = { agregarParcial: agregarParcial, cerrarParcial: cerrarParcial };
JV.vistas.registrar({
  id: "chat", titulo: "Chat",
  montar: function (raiz, ctx) { if (S.alFondo) scrollFondo(); else $("#v-chat").scrollTop = S.scroll.chat || 0; },
  desmontar: function () { S.alFondo = cercaDelFondo(); }
});
