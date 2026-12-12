/* Vista avisos: Avisos y recordatorios.
   Extraída de app.js (Fase 1.3) sin reescribir: mismos nombres internos. Lo compartido del núcleo viene de JV.nucleo;
   lo de otras vistas se pide por delegadores (se resuelven al llamar, así el orden de carga entre módulos no importa). */
import { marco, tarjeta, ancho, vacioNodo } from "./lista.js";

var JV = window.JV, NU = JV.nucleo;
// del núcleo
var $ = NU.$, MESES = NU.MESES, S = NU.S, api = NU.api, armar = NU.armar, boton = NU.boton, h = NU.h, icono = NU.icono, ls = NU.ls;
var partes = NU.partes, pestana = NU.pestana, poner = NU.poner, refrescando = NU.refrescando, textoError = NU.textoError, toast = NU.toast;
// de otras vistas (delegadores)
function accion() { return NU.accion.apply(null, arguments); }
function activarPush() { return NU.activarPush.apply(null, arguments); }
function estadoPush() { return NU.estadoPush.apply(null, arguments); }

/* ---------- Recordatorios (arriba en Avisos) ---------- */
function cargarRecordatorios() {
  return api("/api/recordatorios").then(function (r) { S.recordatorios = r.recordatorios || []; if (S.vista === "avisos") pintarAvisos(); }).catch(function () { });
}
function cuandoRec(r) {
  var p = partes(r.cuando); if (!p) return "";
  var d = diasAtras(p), hora = p.hh + ":" + p.mm;
  if (r.diario) return "Todos los días · " + hora;
  return (d === 0 ? "Hoy" : d === -1 ? "Mañana" : d === 1 ? "Ayer" : p.d + " " + MESES[p.mo - 1]) + " · " + hora;
}
function accionRec(r, accion, extra) {
  return api("/api/recordatorios/accion", { method: "POST", body: Object.assign({ id: r.id, accion: accion }, extra || {}) }).then(function (x) {
    S.recordatorios = x.recordatorios || []; S.posponiendo = null; pintarAvisos();
  }).catch(function (e) {
    toast(textoError(e, "No se pudo.")); if (e.status === 404) cargarRecordatorios();
  });
}
function grupoRecordatorios() {
  var lista = S.recordatorios; if (!lista || !lista.length) return null;
  return tarjeta("Recordatorios", h("ul", { class: "rows" }, lista.map(function (r) {
    var botones = S.posponiendo === r.id
      ? [boton("10 min", "ghost", function () { return accionRec(r, "posponer", { minutos: 10 }); }), boton("1 hora", "ghost", function () { return accionRec(r, "posponer", { minutos: 60 }); }),
        boton("Mañana", "ghost", function () { return accionRec(r, "posponer", { manana: true }); }), boton("Cancelar", "ghost", function () { S.posponiendo = null; pintarAvisos(); })]
      : [boton("Hecho", "ghost", function () { return accionRec(r, "hecho"); }), boton("Posponer", "ghost", function () { S.posponiendo = r.id; pintarAvisos(); }),
        armar("Borrar", "Confirmar", function () { accionRec(r, "borrar"); })];
    return h("li", null, h("div", { class: "row col rec" },
      h("div", null, h("div", { class: "t", text: r.texto }), h("div", { class: "s", text: cuandoRec(r) })),
      h("div", { class: "botones rec-bot" }, botones)));
  })), { clase: "lt-rec" });
}


/* ---------- Avisos ---------- */
function badge() {
  var b = $("#badge"); b.hidden = !S.sinLeerAccion; b.textContent = S.sinLeerAccion > 99 ? "99+" : S.sinLeerAccion;
  try { if (navigator.setAppBadge) { if (S.sinLeerAccion) navigator.setAppBadge(S.sinLeerAccion); else navigator.clearAppBadge(); } } catch (_) { /* sin soporte */ }
}
function cargarAvisos() {
  S.cargandoAvisos = true; refrescando();
  return api("/api/avisos?limite=" + S.limAvisos).then(function (r) {
    if (S.avisos && (r.sin_leer || 0) > (S.sinLeer || 0) && window.JVSonido) window.JVSonido.evento("aviso");   // aviso nuevo con la app abierta
    S.avisos = r.avisos || []; S.sinLeer = r.sin_leer || 0; S.sinLeerAccion = r.sin_leer_accion || 0; S.sistemaAbiertos = r.sistema_abiertos || 0; badge(); pintarSistema();
  }).catch(function () { if (S.vista === "avisos" && !S.avisos) S.avisosError = true; }).then(function () {
    S.cargandoAvisos = false; refrescando();
    if (S.vista === "avisos") pintarAvisos();
  });
}
function pintarSistema() {
  var n = S.sistemaAbiertos || 0;
  var txt = $("#av-sistema-txt");
  if (txt) txt.textContent = n + " problema" + (n === 1 ? "" : "s") + " del sistema · Ver";
  var btn = $("#av-sistema");
  if (btn) btn.hidden = !n || S.vista !== "chat";
}
function tipoAviso(a) {
  var t = ((a.titulo || "") + " " + (a.texto || "")).toLowerCase();
  return /prueba|examen|tarea|trabajo pr/.test(t) ? "book" : /clip|publica|reel|instagram|youtube/.test(t) ? "play"
    : /\bpc\d|prendi|apag|suspend|descarga|torrent|copia/.test(t) ? "monitor" : "bell";
}
function diasAtras(p) { var d = new Date(); d.setHours(0, 0, 0, 0); return Math.round((d - new Date(p.y, p.mo - 1, p.d)) / 864e5); }
function cuandoAviso(ts) {
  var p = partes(ts); if (!p) return "";
  var min = Math.round((Date.now() - new Date(p.y, p.mo - 1, p.d, +p.hh, +p.mm)) / 60000);
  var d = diasAtras(p);
  return d === 0 && min >= 0 && min < 60 ? (min < 1 ? "ahora" : "hace " + min + " min") : d <= 1 ? p.hh + ":" + p.mm : p.d + " " + MESES[p.mo - 1];
}
function marcarLeido(a) {
  if (a.leido) return;
  a.leido = true; S.sinLeer = Math.max(0, S.sinLeer - 1); if (a.clase === "accion") S.sinLeerAccion = Math.max(0, S.sinLeerAccion - 1); if (a.sistema) S.sistemaAbiertos = Math.max(0, S.sistemaAbiertos - 1); badge(); pintarSistema();
  api("/api/avisos/leidos", { method: "POST", body: { ids: [a.id] } }).catch(function () { });
}
function bannerPush() {
  return h("div", { class: "oferta" }, h("p", { text: "Activá las notificaciones para enterarte con la app cerrada." }),
    h("div", { class: "oferta-botones" },
      boton("Activar", "primary", function () {
        return activarPush().then(function (ok) { toast(ok ? "Notificaciones activadas." : "No diste permiso."); return estadoPush(); }).then(function (est) { S.pushEstado = est; pintarAvisos(); })
          .catch(function (e) { toast(textoError(e, "No se pudo activar.")); });
      }),
      boton("Ahora no", "ghost", function () { ls.set("jv_push_no", "1"); S.pushEstado = ""; pintarAvisos(); })));
}
function chipsAviso(a) {
  var chips = [];
  if (a.veces > 1) chips.push(h("span", { class: "av-veces", text: a.veces + " veces" }));
  if (a.resuelto) {
    var p = partes(a.resuelto);
    if (p) chips.push(h("span", { class: "av-resuelto", text: "Resuelto " + p.hh + ":" + p.mm }));
  }
  return chips;
}
function irAlMensaje(a) { marcarLeido(a); location.hash = "#m=" + a.mensaje; }
function filaAviso(a) {
  var abierto = !!S.abiertos[a.id], sel = ancho() && S.avisoSel === a.id, ico = h("span", { class: "av-ico" }, icono(tipoAviso(a)));
  var sub = a.subtitulo || "";
  var growChildren = [h("div", { class: "t", text: a.titulo })];
  growChildren.push(h("div", { class: "s av-txt", text: a.texto || "" }));
  if (sub) growChildren.push(h("div", { class: "av-sub", text: sub }));
  var chips = chipsAviso(a);
  if (chips.length) growChildren.push(h("div", { class: "av-chips" }, chips));
  var chev = a.mensaje ? icono("chev") : null;
  var fila = h("button", { class: "row avisos-row" + (a.leido ? "" : " unread") + (abierto ? " abierto" : "") + (sub ? " av-con-sub" : "") + (sel ? " sel" : ""), type: "button", "data-aviso": a.id,
    "aria-pressed": ancho() ? String(sel) : null },
    ico, h("div", { class: "grow" }, growChildren),
    h("span", { class: "when", text: cuandoAviso(a.ts) }), chev || h("span", { class: "av-pad" }));
  if (chev) chev.addEventListener("click", function (e) { e.stopPropagation(); irAlMensaje(a); });   // la flecha lleva al mensaje en PC y en celu
  fila.addEventListener("click", function () {
    marcarLeido(a); fila.classList.remove("unread");
    if (ancho()) { S.avisoSel = a.id; pintarAvisos(); return; }   // PC: el detalle va al costado
    if (a.mensaje) { location.hash = "#m=" + a.mensaje; return; }
    S.abiertos[a.id] = !S.abiertos[a.id]; fila.classList.toggle("abierto", !!S.abiertos[a.id]);
  });
  return h("li", null, fila);
}
// PC: el aviso elegido, entero, al costado de la lista
function detalleAviso(a) {
  if (!a) return h("aside", { class: "lt-tj lt-detalle lt-detalle-vacio", "aria-label": "Detalle del aviso" }, vacioNodo({ titulo: "Elegí un aviso", texto: "Acá se ve entero, con sus detalles." }));
  var chips = chipsAviso(a);
  return h("aside", { class: "lt-tj lt-detalle", "aria-label": "Detalle del aviso" },
    h("div", { class: "lt-det-cab" }, h("span", { class: "av-ico" }, icono(tipoAviso(a))),
      h("div", { class: "grow" }, h("h3", { class: "lt-det-t", text: a.titulo }), h("div", { class: "s", text: cuandoAviso(a.ts) }))),
    a.texto && a.texto !== a.titulo ? h("p", { class: "lt-det-txt", text: a.texto }) : null,
    a.subtitulo ? h("p", { class: "av-sub-det", text: a.subtitulo }) : null,
    chips.length ? h("div", { class: "av-chips" }, chips) : null,
    a.mensaje ? h("div", { class: "acciones" }, boton("Abrir en el chat", "primary", function () { irAlMensaje(a); })) : null);
}
function pintarAvisos() {
  var v = $("#v-avisos"), m = marco(v, { titulo: "Avisos", clase: "avisos" });
  if (!S.avisos) {
    m.sub("");
    if (S.avisosError) m.error({ texto: "No pude cargar los avisos. Suele pasar con una mala señal.", alAccion: function () { S.avisosError = false; pintarAvisos(); return cargarAvisos(); } });
    else m.cargando(4);
    return;
  }
  m.sub(S.sinLeer ? S.sinLeer + " sin leer" : "Todo al día");
  m.acciones(null);
  var out = [];
  if (S.pushEstado === "inactivo" && ls.get("jv_push_no") !== "1") out.push(bannerPush());
  var rec = grupoRecordatorios(); if (rec) out.push(rec);
  if (!S.avisos.length) {
    out.push(vacioNodo({ titulo: "Sin avisos", texto: "Cuando haya un recordatorio, un trabajo terminado o una PC que se apague, aparece acá." }));
    m.contenido(out); return;
  }
  var solo = S.filtroAvisos === "accion", lista = solo ? S.avisos.filter(function (a) { return a.clase === "accion"; }) : S.avisos;
  function pestana(clave, txt) {
    return h("button", { class: "seg", type: "button", "aria-pressed": String(S.filtroAvisos === clave), text: txt, onclick: function () { S.filtroAvisos = clave; pintarAvisos(); } });
  }
  out.push(h("div", { class: "barra" },
    h("div", { class: "segs", role: "group", "aria-label": "Filtrar avisos" }, pestana("accion", S.sinLeerAccion ? "Para vos (" + S.sinLeerAccion + ")" : "Para vos"), pestana("todos", "Todo")),
    null));
  m.acciones(S.sinLeer ? boton("Marcar todo leído", "ghost", function () {   // acción de la cabecera común
    return api("/api/avisos/leidos", { method: "POST", body: { todos: true } }).then(function () { S.avisos.forEach(function (a) { a.leido = true; }); S.sinLeer = 0; S.sinLeerAccion = 0; S.sistemaAbiertos = 0; badge(); pintarSistema(); pintarAvisos(); })
      .catch(function (e) { toast(textoError(e, "No se pudo marcar.")); });
  }) : null);
  if (!lista.length) out.push(vacioNodo({ titulo: "Todo leído", texto: "No te queda nada pendiente." }));
  var grupos = [["Hoy", []], ["Ayer", []], ["Esta semana", []], ["Antes", []]];
  lista.forEach(function (a) {
    var p = partes(a.ts), d = p ? diasAtras(p) : 99;
    grupos[d <= 0 ? 0 : d === 1 ? 1 : d < 7 ? 2 : 3][1].push(a);
  });
  grupos.forEach(function (g) {
    if (g[1].length) out.push(tarjeta(g[0], h("ul", { class: "rows" }, g[1].map(filaAviso))));
  });
  if (S.avisos.length >= S.limAvisos && S.limAvisos < 200) {
    out.push(h("div", { class: "acciones fin" }, boton("Ver anteriores", "ghost", function () { S.limAvisos += 50; return cargarAvisos(); })));
  }
  if (!ancho()) { m.contenido(out); return; }
  // PC: lista a la izquierda y el detalle del elegido (el primero si todavía no se tocó ninguno) a la derecha
  var sel = null;
  lista.forEach(function (a) { if (S.avisoSel === a.id) sel = a; });
  if (!sel && lista.length) { sel = lista[0]; S.avisoSel = sel.id; }
  m.contenido(h("div", { class: "lt-avisos-grilla" }, h("div", { class: "lt-av-lista" }, out), detalleAviso(sel)));
}
var mqAncho = matchMedia("(min-width: 900px)");
mqAncho.addEventListener("change", function () { if (S.vista === "avisos" && S.avisos) pintarAvisos(); });

// lo que usan el núcleo y otras vistas
Object.assign(NU, {
  badge: badge, cargarAvisos: cargarAvisos, cargarRecordatorios: cargarRecordatorios, pintarAvisos: pintarAvisos,
  pintarSistema: pintarSistema
});
JV.vistas.registrar({
  id: "avisos", titulo: "Avisos",
  montar: function (raiz, ctx) { pintarAvisos(); cargarAvisos(); cargarRecordatorios(); estadoPush().then(function (est) { S.pushEstado = est; if (S.vista === "avisos") pintarAvisos(); }); },
  desmontar: function () { }
});
