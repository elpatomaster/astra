/* Vista panel: Panel.
   Extraída de app.js (Fase 1.3) sin reescribir: mismos nombres internos. Lo compartido del núcleo viene de JV.nucleo;
   lo de otras vistas se pide por delegadores (se resuelven al llamar, así el orden de carga entre módulos no importa). */
import { marco, tarjeta } from "./lista.js";

var JV = window.JV, NU = JV.nucleo;
// del núcleo
var $ = NU.$, S = NU.S, actualizarAutoDespuesDeAccion = NU.actualizarAutoDespuesDeAccion, api = NU.api, armar = NU.armar, boton = NU.boton;
var cargarAuto = NU.cargarAuto, cuando = NU.cuando, desdeCuando = NU.desdeCuando, h = NU.h, icono = NU.icono, poner = NU.poner;
var refrescando = NU.refrescando, textoError = NU.textoError, toast = NU.toast;
// de otras vistas (delegadores)
function enviar() { return NU.enviar.apply(null, arguments); }

/* ---------- Panel ---------- */
var FASES = { prendiendo: "Prendiendo", corriendo: "Cortando clips en", cortando: "Cortando clips en", apagando: "Apagando" };

function horaLocal(t) { var d = new Date(t), z = function (n) { return ("0" + n).slice(-2); }; return z(d.getHours()) + ":" + z(d.getMinutes()); }
function programarPanel() {   // más seguido mientras algo está pasando (una PC prendiendo, una corrida)
  clearTimeout(S.timerPanel);
  if (!S.entro || S.vista !== "panel") return;
  var p = S.panel, vivo = p && (p.corrida || (p.pcs || []).some(function (x) { return x.estado === "prendiendo"; }));
  S.timerPanel = setTimeout(function () { if (document.hidden || $(".btn.armed")) programarPanel(); else cargarPanel(true); }, vivo ? 5000 : 20000);
}
function cargarPanel(silencioso) {
  if (!silencioso && !S.panel) pintarPanel();
  S.cargandoPanel = true; refrescando();
  return api("/api/panel").then(function (p) { S.panel = p; S.panelError = ""; S.panelOk = Date.now(); S.panelViejo = false; }).catch(function (e) {
    if (!S.panel) S.panelError = textoError(e, "No pude cargar el panel."); else S.panelViejo = true;
  }).then(function () {
    S.cargandoPanel = false; refrescando();
    if (S.vista === "panel") pintarPanel();
    programarPanel();
  });
}
function accion(a, arg, confirmado) {
  return api("/api/accion", { method: "POST", body: { accion: a, arg: arg, confirmado: !!confirmado } }).then(function (r) {
    toast(r.texto || (r.ok ? "Listo." : "No se pudo."));
  }).catch(function (e) { toast(textoError(e, "No se pudo enviar la orden.")); }).then(function () { return cargarPanel(true); });
}

function chip(txt, estado) { return h("span", { class: "chip " + (estado || "") }, h("span", { class: "dot" }), txt); }

function resumenPanel(p) {
  var pcs = p.pcs || [], camps = p.campanas || [], cola = p.cola || {}, temas = [];
  camps.forEach(function (k) {
    var cu = k.cuenta || {};
    if (cu.dedicada && !cu.lista) temas.push({ txt: k.nombre + ": la cuenta propia no tiene tokens, no publica." });
    else if (k.automatica && !k.cola && !p.corrida) temas.push({ txt: k.nombre + ": la cola está vacía.", btn: boton("Hacer clips", "ghost", function () { return accion("hacer_clips", k.carpeta); }) });
  });
  if (!cola.total && !p.corrida && !temas.length) temas.push({ txt: "La cola de clips está vacía.", btn: boton("Hacer clips", "ghost", function () { return accion("hacer_clips", ""); }) });
  if (S.auto && S.auto.maestro === false) {   // el automático pausado cuenta como cosa para revisar: no se dice "Todo en orden" con algo parado
    var parados = (S.auto.grupos || []).filter(function (g) { return g.activo === false; }).map(function (g) { return g.nombre; });
    temas.push({ txt: "Automático pausado" + (parados.length ? ": " + parados.join(", ") : "") + ".", warn: true, btn: boton("Reactivar", "ghost", function () {
      return api("/api/auto", { method: "POST", body: { accion: "reactivar", grupo: "todo" } }).then(function (r) { actualizarAutoDespuesDeAccion(r); })
        .catch(function (e) { toast(textoError(e, "No se pudo reactivar el auto.")); });
    }) });
  }
  var on = pcs.filter(function (x) { return x.estado === "encendida"; }).length, sub = [];
  if (pcs.length) sub.push(on + " de " + pcs.length + " PCs encendidas");
  sub.push((cola.total || 0) + ((cola.total || 0) === 1 ? " clip" : " clips") + " en cola");
  if (cola.total && cola.proxima_oferta) sub.push("próxima oferta " + cola.proxima_oferta);
  var titulo = temas.length ? (temas.length === 1 ? "Una cosa para revisar" : temas.length + " cosas para revisar") : "Todo en orden";
  return h("div", { class: "resumen" },
    h("div", { class: "res-cab" }, h("span", { class: "dot " + (temas.length ? "warn" : "ok") }),
      h("div", { class: "grow" }, h("div", { class: "res-t", text: titulo }), h("div", { class: "s", text: sub.join(" · ") }))),
    temas.length ? h("ul", { class: "rows temas" }, temas.map(function (t) {
      return h("li", { class: "row" }, t.warn ? h("span", { class: "dot warn" }) : null, h("div", { class: "grow s", text: t.txt }), t.btn || null);
    })) : null);
}

function pintarPanel() {
  var v = $("#v-panel"), p = S.panel, m = marco(v, { titulo: "Panel", clase: "panel" });
  if (!p) {
    m.sub("");
    if (S.panelError) m.error({ texto: S.panelError, alAccion: function () { S.panelError = ""; pintarPanel(); return cargarPanel(); } });
    else m.cargando(4);
    return;
  }
  m.sub(S.panelViejo ? "No pude actualizar. Datos de las " + horaLocal(S.panelOk) + "." : "Actualizado " + horaLocal(S.panelOk || Date.now()), { aviso: S.panelViejo });
  var out = [resumenPanel(p)];
  cargarAuto();

  // Corrida en curso
  if (p.corrida) {
    var c = p.corrida, todas = c.campanas || [], hechas = Array.isArray(c.hechas) ? c.hechas : Object.keys(c.hechas || {});
    var med = h("div", { class: "meter" }, h("i"));
    med.firstChild.style.width = (todas.length ? Math.round(hechas.length / todas.length * 100) : 0) + "%";
    out.push(h("div", { class: "corrida" },
      h("div", { class: "corrida-t" }, h("span", { class: "dot" }), (FASES[c.fase] || c.fase) + " " + c.pc),
      h("div", { class: "s", text: (c.min || 0) + " min" + (todas.length ? " · " + hechas.length + " de " + todas.length + " campañas" : "") }),
      todas.length ? med : null,
      todas.length ? h("div", { class: "chips" }, todas.map(function (n) { return chip(n, hechas.indexOf(n) >= 0 ? "ok" : ""); })) : null));
  }

  // Computadoras
  var pcs = h("ul", { class: "rows" });
  (p.pcs || []).forEach(function (pc) {
    var punto = pc.estado === "encendida" ? "ok" : pc.estado === "prendiendo" ? "warn" : "idle";
    var rot = pc.estado === "encendida" ? "Encendida desde " + desdeCuando(pc.desde) : pc.estado === "prendiendo" ? "Prendiendo, tarda un minuto"
      : (pc.estado === "suspendida" ? "Suspendida" : "Apagada") + (pc.desde ? " desde " + desdeCuando(pc.desde) : "");
    var acc = pc.estado === "encendida"
      ? [boton("Suspender", "ghost", function () { return accion("suspender", pc.id); }), h("span", { class: "lt-sep", role: "separator", "aria-orientation": "vertical" }), armar("Apagar", "Confirmar", function () { return accion("apagar", pc.id, true); })]
      : pc.estado === "prendiendo" ? [] : [boton("Prender", "primary", function () { return accion("prender", pc.id); })];
    pcs.append(h("li", { class: "row pc" },
      h("div", { class: "grow" }, h("div", { class: "t" }, h("span", { class: "dot " + punto }), pc.id), h("div", { class: "s", text: rot })),
      acc.length ? h("div", { class: "botones" }, acc) : null));
  });
  var grupoPC = tarjeta("Computadoras", (p.pcs || []).length ? pcs : h("p", { class: "nota", text: "El server todavía no conoce ninguna PC." }));

  // Cola
  var cola = p.cola || {}, grupoQ = tarjeta("Cola de clips" + (cola.total ? " (" + cola.total + ")" : ""), null);
  if (cola.siguiente) {
    grupoQ.append(h("ul", { class: "rows" }, h("li", { class: "row pc" },
      h("div", { class: "grow" }, h("div", { class: "t", text: cola.siguiente.titulo }), h("div", { class: "s", text: "Sale solo: " + (cola.proxima_oferta || "sin definir") })),
      h("div", { class: "botones" }, armar("Publicar ahora", "Confirmar", function () { return accion("publicar", cola.siguiente.id, true); }, "confirmar")))));
  } else grupoQ.append(h("p", { class: "nota", text: "No hay clips esperando." }));

  // Campañas
  var lista = h("ul", { class: "rows" }), camps = p.campanas || [];
  camps.forEach(function (k) {
    var cu = k.cuenta || {}, sinTokens = cu.dedicada && !cu.lista, bajo = k.cola < Math.ceil(k.objetivo / 2);
    var sw = h("button", { class: "switch", role: "switch", type: "button", "aria-checked": String(!!k.automatica), "aria-label": "Autopiloto de " + k.nombre });
    sw.addEventListener("click", function () {
      var on = sw.getAttribute("aria-checked") !== "true";
      sw.setAttribute("aria-checked", String(on)); sw.disabled = true;
      accion("autopiloto", k.carpeta + ":" + (on ? 1 : 0)).then(function () { sw.disabled = false; });
    });
    var med = h("div", { class: "meter" + (bajo ? " bajo" : "") }, h("i"));
    med.firstChild.style.width = Math.min(100, Math.round(k.cola / Math.max(1, k.objetivo) * 100)) + "%";
    lista.append(h("li", { class: "row col camp" },
      h("div", { class: "camp-cab" },
        h("div", { class: "grow" }, h("div", { class: "t", text: k.nombre }), h("div", { class: "s", text: (cu.usuario ? cu.usuario + " · " : "") + "cola " + k.cola + " de " + k.objetivo })),
        h("label", { class: "auto" }, h("span", { text: "Autopiloto" }), sw)),
      med,
      h("div", { class: "camp-pie" },
        h("div", { class: "chips" },
          chip(k.instagram ? "Instagram" : "Instagram sin token", k.instagram ? "ok" : "mal"),
          chip(k.youtube ? "YouTube" : "YouTube sin configurar", k.youtube ? "ok" : "mal"),
          k.plataforma && k.plataforma.restante != null ? chip("Restante USD " + k.plataforma.restante.toFixed(0) + " · analizado " + (k.plataforma.scanned || "?"), "ok") : null,
          sinTokens ? chip("Cuenta propia sin tokens", "mal") : null),
        boton("Hacer clips", "ghost", function () { return accion("hacer_clips", k.carpeta); }))));
  });
  var grupoC = tarjeta("Campañas", null);
  if (camps.length) {
    grupoC.append(lista);
    grupoC.append(h("p", { class: "nota", text: "Con el autopiloto encendido, la campaña llena su cola sola" + (p.corrida_diaria ? " (corrida diaria a las " + p.corrida_diaria.hora + ":00 en " + p.corrida_diaria.pc + ")." : ".") }));
    if (camps.length > 1) grupoC.append(h("div", { class: "acciones" }, boton("Hacer clips en todas", "", function () { return accion("hacer_clips", ""); })));
  } else grupoC.append(h("p", { class: "nota", text: "Ninguna campaña subió su resumen todavía. Lo hace el autopiloto en su primera corrida." }));

  // Publicados
  var pub = h("ul", { class: "rows lt-pub" });
  (p.publicados || []).forEach(function (x) {
    var ok = x.link && /^https:\/\//.test(x.link);
    var cuerpo = [h("div", { class: "grow" }, h("div", { class: "t", text: x.titulo }), h("div", { class: "s", text: x.red || "" })), h("span", { class: "when", text: cuando(x.ts) }), ok ? icono("ext") : null];
    var w = x.plataforma || {}, extra = [];
    if (w.marcado) {
      extra.push(chip("Enviado a Plataforma", "ok"));
      if (w.tarde) extra.push(chip("tarde", "mal"));
    } else {
      var cas = h("button", { class: "switch", role: "checkbox", type: "button", "aria-checked": "false", "aria-label": "Mandalo a Plataforma" });
      cas.addEventListener("click", function () {
        cas.setAttribute("aria-checked", "true"); cas.disabled = true;
        accion("plataforma", x.id).then(function () { cas.disabled = false; });
      });
      extra.push(h("label", { class: "auto" }, h("span", { text: "Mandalo a Plataforma" + (w.limite ? " antes de las " + w.limite : "") }), cas));
    }
    pub.append(h("li", null,
      ok ? h("a", { class: "row linea", href: x.link, target: "_blank", rel: "noopener noreferrer", "aria-label": "Abrir " + x.titulo + " en " + (x.red || "la red") }, cuerpo) : h("div", { class: "row" }, cuerpo),
      h("div", { class: "chips" }, extra)));
  });
  var grupoP = tarjeta("Publicados", (p.publicados || []).length ? pub : h("p", { class: "nota", text: "Todavía no se publicó nada." }));

  // PC: dos columnas (Campañas, la más alta, a la derecha: lo ubica listas.css); celu: una detrás de otra, en este orden
  out.push(h("div", { class: "lt-panel-grilla" }, grupoPC, grupoQ, grupoC, grupoP));
  m.contenido(out);
}

// lo que usan el núcleo y otras vistas
Object.assign(NU, {
  accion: accion, cargarPanel: cargarPanel, pintarPanel: pintarPanel
});
JV.vistas.registrar({
  id: "panel", titulo: "Panel",
  montar: function (raiz, ctx) { S.auto = null; pintarPanel(); cargarPanel(); },   // al entrar, el estado de lo automático se vuelve a leer
  desmontar: function () { }
});
