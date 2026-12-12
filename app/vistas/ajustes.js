/* Vista ajustes: Ajustes (y su uso/niveles).
   Extraída de app.js (Fase 1.3) sin reescribir: mismos nombres internos. Lo compartido del núcleo viene de JV.nucleo;
   lo de otras vistas se pide por delegadores (se resuelven al llamar, así el orden de carga entre módulos no importa). */
import { marco, plegable, columnas, segmentado, menu } from "./lista.js";
import { interruptor } from "../comp/componentes.js";

var JV = window.JV, NU = JV.nucleo;
// del núcleo
var $ = NU.$, MESES = NU.MESES, S = NU.S, api = NU.api, armar = NU.armar, b64uABytes = NU.b64uABytes, boton = NU.boton;
var construirAutoGroup = NU.construirAutoGroup, h = NU.h, ls = NU.ls, partes = NU.partes, poner = NU.poner, registrarHuella = NU.registrarHuella;
var salir = NU.salir, soloCode = NU.soloCode, textoError = NU.textoError, toast = NU.toast;
// de otras vistas (delegadores)
function pintarSugeridos() { return NU.pintarSugeridos.apply(null, arguments); }
function sugOcultos() { return NU.sugOcultos.apply(null, arguments); }

// Niveles de aviso por clase (Ajustes > Notificaciones): si el server no da la lista, la fila no aparece.
function pintarNiveles(grupo) {
  api("/api/push/niveles").then(function (r) {
    var niveles = r.niveles || {}, opciones = r.opciones || ["siempre", "pedido", "nunca"];
    var textos = { siempre: "Siempre", pedido: "Solo si lo pedí", nunca: "Nunca" };
    var etiquetas = {
      permiso: "Pide permiso", pregunta: "Te hace una pregunta", error: "Se cortó con un error",
      termino: "Terminó un trabajo", cupo: "Cupo de Claude", mostro: "Te muestra algo", otro: "Otras novedades"
    };
    var clases = ["permiso", "pregunta", "error", "termino", "cupo", "mostro", "otro"];
    var ul = h("ul", { class: "rows lt-niveles" });
    clases.forEach(function (clase) {
      var corto = { siempre: "Siempre", pedido: "Si lo pedí", nunca: "Nunca" };
      var ctl = segmentado({
        etiqueta: etiquetas[clase], dato: ["nivel", clase], valor: niveles[clase] || opciones[0],
        opciones: opciones.map(function (op) { return [op, corto[op] || textos[op] || op]; }),
        al: function (valor) {
          var cuerpo = { niveles: {} };
          cuerpo.niveles[clase] = valor;
          api("/api/push/niveles", { method: "POST", body: cuerpo }).catch(function (e) { toast(textoError(e, "No se pudo guardar.")); });
        }
      });
      ul.append(h("li", { class: "row" },
        h("div", { class: "grow" }, h("div", { class: "t", text: etiquetas[clase] })), ctl.nodo));
    });
    grupo.append(ul);
  }).catch(function () { });
}

// Uso de la app (Ajustes > Uso de la app): interruptor del contador local (B-20). Si el server no responde, la fila no aparece.
function pintarUso(grupo) {
  api("/api/uso/medir").then(function (r) {
    var sw = h("button", { class: "switch", role: "switch", type: "button", "aria-checked": String(r.medir), "aria-label": "Medir el uso de la app" });
    sw.addEventListener("click", function () {
      var on = sw.getAttribute("aria-checked") !== "true";
      sw.disabled = true;
      api("/api/uso/medir", { method: "POST", body: { medir: on } }).then(function () {
        sw.setAttribute("aria-checked", String(on));
      }).catch(function (e) { toast(textoError(e, "No se pudo cambiar.")); }).then(function () { sw.disabled = false; });
    });
    grupo.append(h("ul", { class: "rows" }, h("li", { class: "row" },
      h("div", { class: "grow" }, h("div", { class: "t", text: "Medir el uso de la app" }),
        h("div", { class: "s", text: "Anota solo en tu server qué pantallas abrís y cuánto tiempo. No sale de ahí." })),
      sw)));
  }).catch(function () { });
}


/* ---------- Ajustes ---------- */
function estadoPush() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return Promise.resolve("no_soportado");
  if (Notification.permission === "denied") return Promise.resolve("denegado");
  return navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (s) {
    return s && Notification.permission === "granted" ? "activo" : "inactivo";
  }).catch(function () { return "no_soportado"; });
}
function activarPush() {
  return Notification.requestPermission().then(function (perm) {
    if (perm !== "granted") return false;
    return api("/api/push/clave").then(function (k) {
      return navigator.serviceWorker.ready.then(function (reg) {
        return reg.pushManager.getSubscription().then(function (s) { return s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uABytes(k.clave) }); });
      });
    }).then(function (sub) { return api("/api/push/suscribir", { method: "POST", body: sub.toJSON() }); }).then(function () { return true; });
  });
}
function desactivarPush() {
  return navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (s) {
    if (!s) return;
    return api("/api/push/baja", { method: "POST", body: { endpoint: s.endpoint } }).catch(function () { }).then(function () { return s.unsubscribe(); });
  });
}
function resuscribirPush() {   // si ya hay permiso, el server vuelve a conocer esta suscripción (cambió de endpoint, se borró la base...)
  if (!("Notification" in window) || Notification.permission !== "granted" || !("PushManager" in window)) return;
  navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (s) {
    if (s) return api("/api/push/suscribir", { method: "POST", body: s.toJSON() });
  }).catch(function () { });
}

// Ajustes del CEO (GET/POST /api/ajustes/ceo): quién atiende el chat, modelo, consultas a Opus y mandato.
function construirCeoGroup(r, ul) {
  function guardar(cambio) {
    return api("/api/ajustes/ceo", { method: "POST", body: cambio })
      .then(function (n) { construirCeoGroup(n, ul); })
      .catch(function (e) { toast(textoError(e, "No se pudo guardar.")); });
  }
  function eleccion(clave, etiqueta, opciones, actual) {   // control segmentado; data-ceo="<clave>-<valor>" en cada opción
    return segmentado({ etiqueta: etiqueta, valor: actual, opciones: opciones,
      attrs: { "data-ceo": function (v) { return clave + "-" + v; } },
      al: function (v) { var c = {}; c[clave] = v; guardar(c); } }).nodo;
  }
  function fila(titulo, sub, controles) {
    return h("li", { class: "row" },
      h("div", { class: "grow" }, h("div", { class: "t", text: titulo }), h("div", { class: "s", text: sub })),
      controles && controles.length ? h("div", { class: "acciones" }, controles) : null);
  }
  var opsModelo = [["auto", "Automático"]];
  if (r.modelo && r.modelo !== "auto") opsModelo.push([r.modelo, r.modelo]);
  var modelo = menu({ etiqueta: "Modelo del CEO", dato: ["ceo", "modelo"], valor: r.modelo || "auto", opciones: opsModelo,
    al: function (v) { guardar({ modelo: v }); } });
  api("/api/code/modelos_oc").then(function (m) {
    var ops = [["auto", "Automático"]];
    if (r.modelo && r.modelo !== "auto") ops.push([r.modelo, r.modelo]);
    (m.modelos || []).forEach(function (x) {
      if (x.id !== "auto" && x.id !== r.modelo) ops.push([x.id, x.nombre || x.id]);
    });
    modelo.opciones(ops, r.modelo || "auto");
  }).catch(function () { /* sin catálogo: quedan Automático y el actual */ });
  if (S.ceoGrupo) S.ceoGrupo.resumen(r.agente === "ceo" ? "CEO" : "Asistente");
  poner(ul, [
    fila("Quién atiende el chat", r.agente === "ceo" ? "El CEO (en prueba)" : "El asistente de siempre",
      [eleccion("agente", "Quién atiende el chat", [["astra", "Asistente"], ["ceo", "CEO"]], r.agente === "ceo" ? "ceo" : "astra")]),
    fila("Modelo del CEO", "Automático usa el del agente.", [modelo.nodo]),
    fila("Memoria", "Lo que Astra recuerda y cómo se conecta.", [boton("Ver", "ghost", function () { if (window.JVMemoria) window.JVMemoria.abrir(); return null; })]),
    fila("Consultar a Opus", "Hoy " + r.gasto_pensar + " de " + r.pensar_max + " consultas.",
      [eleccion("pensar", "Consultar a Opus", [["auto", "Auto"], ["preguntar", "Preguntar"], ["nunca", "Nunca"]], r.pensar)]),
    r.mandato
      ? fila("Trabaja solo", String(r.mandato), [boton("Terminar", "ghost", function () { return guardar({ limpiar_mandato: true }); })])
      : fila("Trabaja solo", "Sin mandato. Decile al CEO que siga solo para dejarle uno.", [])
  ]);
}

function pintarAjustes() {
  var v = $("#v-ajustes"), m = marco(v, { titulo: "Ajustes", sub: "Acceso, avisos y cómo trabaja Astra.", clase: "ajustes" });
  var fila = function (t) { return h("li", { class: "row" }, h("div", { class: "s", text: t })); };
  var disp = h("ul", { class: "rows" }, fila("Cargando dispositivos"));
  var acciones = h("div", { class: "acciones" });
  if (window.PublicKeyCredential) acciones.append(boton("Registrar huella en este celular", "", registrarHuella));
  acciones.append(boton("Usar código del autenticador", "", function () { NU.usarCodigo(); }));
  acciones.append(boton("Cerrar sesión", "ghost", function () { salir(); }));
  acciones.append(armar("Cerrar sesión en todos lados", "¿Seguro? Corta las terminales", function () { salir(true); }));
  var gAcceso = plegable("acceso", "Acceso", [disp, acciones], { abierto: true });
  S.accesoGrupo = gAcceso;
  var pushCuerpo = h("div", { class: "lt-push" }, h("ul", { class: "rows" }, fila("Revisando")));
  var gPush = plegable("notificaciones", "Notificaciones", pushCuerpo, { abierto: true });
  var izq = [gAcceso.nodo, gPush.nodo], der = [];

  var serv = null, ulAuto = null;
  S.ceoUl = null; S.ceoGrupo = null; S.autoGroupUl = null;
  if (!soloCode()) {
    // CEO: quién atiende el chat, modelo y consultas a Opus (GET/POST /api/ajustes/ceo; con permiso "code" no existe)
    S.ceoUl = h("ul", { class: "rows" }, fila("Revisando"));
    S.ceoGrupo = plegable("ceo", "Astra CEO", S.ceoUl, { abierto: true, clase: "ceo-grupo" });
    der.push(S.ceoGrupo.nodo);
    // Automático (con permiso "code" /api/auto da 403)
    ulAuto = h("ul", { class: "rows" }, fila("Revisando"));
    S.autoGroupUl = ulAuto;
    S.autoGrupo = plegable("automatico", "Automático", ulAuto);
    der.push(S.autoGrupo.nodo);
    serv = h("ul", { class: "rows" }, fila("Revisando"));
    der.push(plegable("servicios", "Servicios", serv).nodo);
    var usoCuerpo = h("div", { class: "lt-uso" });
    der.push(plegable("uso", "Uso de la app", usoCuerpo).nodo);
    pintarUso(usoCuerpo);
  }
  if (window.JVOrbeVivo) {   // por dispositivo: "sobrias" es el orbe de siempre, sin las señales de orbe_vivo.js
    var anim = segmentado({ etiqueta: "Animaciones del orbe", valor: window.JVOrbeVivo.modo(),
      opciones: [["completas", "Completas"], ["sobrias", "Sobrias"]], attrs: { "data-orbe-anim": function (v) { return v; } },
      al: function (modo) { window.JVOrbeVivo.modo(modo); } });
    der.push(plegable("orbe", "Orbe", h("ul", { class: "rows" }, h("li", { class: "row" },
      h("div", { class: "grow" }, h("div", { class: "t", text: "Animaciones del orbe" }), h("div", { class: "s", text: "Completas: las bolitas van a donde Astra trabaja y avisan lo que te necesita." })), anim.nodo))).nodo);
  }
  var nOc = sugOcultos().length;
  if (!soloCode() && nOc) der.push(plegable("sugeridos", "Sugeridos", h("ul", { class: "rows" }, h("li", { class: "row" },
    h("div", { class: "grow" }, h("div", { class: "t", text: "Sugeridos ocultos" }), h("div", { class: "s", text: nOc + (nOc === 1 ? " oculto" : " ocultos") })),
    boton("Mostrar de nuevo", "ghost", function () { ls.del("jv_sug_ocultos"); pintarSugeridos(); pintarAjustes(); })))).nodo);
  // Apariencia: luz Noche / Día / Automático (luz.js); se guarda en este navegador
  var apariencia = plegable("apariencia", "Apariencia", [], { clase: "lt-apariencia", abierto: true });
  if (window.JVLuz) {
    var luzSub = h("div", { class: "s" });
    var pintarLuz = function () {
      var p = window.JVLuz.pref();
      luzSub.textContent = p === "auto" ? "Automático: ahora es de " + (window.JVLuz.efectiva() === "dia" ? "día" : "noche") + " (día de 7:00 a 19:30, hora de Argentina)."
        : p === "dia" ? "Siempre de día en este dispositivo." : "Siempre de noche en este dispositivo.";
      apariencia.resumen(p === "auto" ? "Automática" : p === "dia" ? "Día" : "Noche");
    };
    var luz = segmentado({ etiqueta: "Luz de la app", valor: window.JVLuz.pref(),
      opciones: [["noche", "Noche"], ["dia", "Día"], ["auto", "Automático"]], attrs: { "data-luz-op": function (v) { return v; } },
      al: function (v) { window.JVLuz.poner(v); pintarLuz(); } });
    apariencia.cuerpo.append(h("ul", { class: "rows" }, h("li", { class: "row" },
      h("div", { class: "grow" }, h("div", { class: "t", text: "Luz" }), luzSub), luz.nodo)));
    pintarLuz();
  } else apariencia.nodo.hidden = true;
  if (window.JVSonido) {   // sonidos y vibración sutiles (sonido.js): apagados por defecto, se guardan en este navegador
    var sonSub = h("div", { class: "s", text: "Tonos cortos y una vibración leve al llegar un mensaje o un aviso." });
    var son = interruptor("Sonidos y vibración", window.JVSonido.activo(), function (v) { window.JVSonido.poner(v); if (v) window.JVSonido.evento("prueba"); });
    son.setAttribute("data-sonido-int", "");
    apariencia.cuerpo.append(h("ul", { class: "rows" }, h("li", { class: "row" },
      h("div", { class: "grow" }, h("div", { class: "t", text: "Sonidos y vibración" }), sonSub), son)));
    apariencia.nodo.hidden = false;
  }
  der.push(apariencia.nodo);
  m.contenido(columnas(izq, der));
  if (S.ceoUl) api("/api/ajustes/ceo").then(function (r) { construirCeoGroup(r, S.ceoUl); })
    .catch(function (e) { poner(S.ceoUl, h("li", { class: "row" }, h("div", { class: "s", text: textoError(e, "No pude leer los ajustes del CEO.") }))); });

  api("/api/dispositivos").then(function (r) {
    var ul = h("ul", { class: "rows rows-acc" }), todos = r.dispositivos || [];
    // "Usada hace 5 min" y N días sin usarla: el número, no "desde el 9 nov".
    function uso(ts) {
      var p = partes(ts); if (!p) return "";
      var min = Math.round((Date.now() - new Date(p.y, p.mo - 1, p.d, +p.hh, +p.mm)) / 60000);
      if (min < 1) return "ahora";
      if (min < 60) return "hace " + min + " min";
      var hs = Math.round(min / 60);
      if (hs < 24) return "hace " + hs + " h";
      var dias = Math.round(hs / 24);
      return "hace " + dias + (dias === 1 ? " día" : " días");
    }
    function vieja(d) { var p = partes(d.ultimo); return !!p && Date.now() - new Date(p.y, p.mo - 1, p.d, +p.hh, +p.mm) > 864e5; }
    var sesiones = todos.filter(function (d) { return String(d.id || "").charAt(0) === "s"; });
    var inactivas = sesiones.filter(vieja), verInactivas = false, verTodos = false, LIM = 4;   // con 12 dispositivos no se ven 12 filas: 4 y "Ver N más"
    if (S.accesoGrupo) S.accesoGrupo.resumen(todos.length + (todos.length === 1 ? " dispositivo" : " dispositivos"));
    function fila(d) {
      var p = partes(d.creado), pu = d.id.charAt(0) === "s" ? partes(d.ultimo) : null, sub = d.actual ? "Este dispositivo" : "";
      sub += (sub ? " · " : "") + (pu ? "usada " + uso(d.ultimo) : p ? "desde el " + p.d + " " + MESES[p.mo - 1] : "");
      return h("li", { class: "row" },
        h("div", { class: "grow" }, h("div", { class: "t", text: d.nombre }), h("div", { class: "s", text: sub })),
        d.actual ? null : armar("Quitar", "Confirmar", function () {
          api("/api/dispositivos/borrar", { method: "POST", body: { id: d.id } }).then(pintarAjustes).catch(function (e) { toast(textoError(e, "No se pudo quitar.")); });
        }, "danger ghost"));
    }
    function cerrarInactivas() {   // de a una: si una falla, sigue con las demás (nunca la propia ni una huella)
      var ids = inactivas.map(function (d) { return d.id; });
      (function una() {
        var id = ids.shift();
        if (!id) { pintarAjustes(); return; }
        api("/api/dispositivos/borrar", { method: "POST", body: { id: id } }).then(una, function (e) { toast(textoError(e, "No se pudo quitar.")); una(); });
      })();
    }
    function pintar() {
      var activos = todos.filter(function (d) { return inactivas.indexOf(d) < 0; }).sort(function (a, b) { return (b.actual ? 1 : 0) - (a.actual ? 1 : 0); });
      var resto = verTodos ? 0 : Math.max(0, activos.length - LIM);
      var hijos = (resto ? activos.slice(0, LIM) : activos).map(fila);
      if (resto || (verTodos && activos.length > LIM)) hijos.push(h("li", { class: "row acc-mas" },
        h("div", { class: "grow s", text: resto ? resto + (resto === 1 ? " dispositivo más" : " dispositivos más") : "Se ven todos" }),
        boton(resto ? "Ver todos" : "Ver menos", "ghost", function () { verTodos = !verTodos; pintar(); })));
      if (verInactivas) hijos = hijos.concat(inactivas.map(fila));
      if (inactivas.length) hijos.push(h("li", { class: "row acc-inact" },
        h("div", { class: "grow" },
          h("div", { class: "t", text: inactivas.length === 1 ? "1 sesión inactiva" : inactivas.length + " sesiones inactivas" }),
          h("div", { class: "s", text: "Sin usar hace más de un día" })),
        boton(verInactivas ? "Ocultar" : "Ver", "ghost", function () { verInactivas = !verInactivas; pintar(); }),
        armar("Cerrar", "¿Seguro?", cerrarInactivas)));
      ul.replaceChildren.apply(ul, hijos);
    }
    disp.replaceWith(ul);
    pintar();
  }).catch(function (e) { disp.replaceChildren(h("li", { class: "row" }, h("div", { class: "s", text: textoError(e, "No pude cargar los dispositivos.") }))); });

  if (serv) {
    api("/api/servicios").then(function (r) {
      var ul = h("ul", { class: "rows" });
      Object.keys(r.servicios || {}).forEach(function (nombre) {
        var info = (r.servicios || {})[nombre] || {};
        var partes = [info.activo ? "Activo" : "Parado"];
        var sinDesp = (info.sin_desplegar || []).length;
        if (sinDesp) partes.push(sinDesp + " sin desplegar");
        var desf = (info.desfasado || []).length;
        if (desf) partes.push("reiniciar para tomar " + desf + " archivo" + (desf === 1 ? "" : "s"));
        ul.append(h("li", { class: "row" },
          h("div", { class: "grow" }, h("div", { class: "t", text: nombre }), h("div", { class: "s", text: partes.join(" · ") }))));
      });
      serv.replaceWith(ul);
    }).catch(function (e) { serv.replaceChildren(h("li", { class: "row" }, h("div", { class: "s", text: textoError(e, "No pude leer los servicios.") }))); });
  }

  estadoPush().then(function (est) {
    var sub = est === "no_soportado" ? "Este navegador no puede recibir notificaciones. Instalá la app desde Chrome." : est === "denegado" ? "Las bloqueaste en el navegador. Activalas desde los ajustes del sitio."
      : "Pruebas, clips listos y PCs, aunque la app esté cerrada.";
    var sw = h("button", { class: "switch", role: "switch", type: "button", "aria-checked": String(est === "activo"), "aria-label": "Notificaciones", disabled: est === "no_soportado" || est === "denegado" });
    sw.addEventListener("click", function () {
      var on = sw.getAttribute("aria-checked") !== "true";
      sw.disabled = true;
      (on ? activarPush() : desactivarPush().then(function () { return false; })).then(function (ok) {
        sw.setAttribute("aria-checked", String(on && ok));
        if (on && !ok) toast("No diste permiso para las notificaciones.");
      }).catch(function (e) { toast(textoError(e, "No se pudo cambiar.")); }).then(function () { sw.disabled = false; });
    });
    pushCuerpo.replaceChildren(h("ul", { class: "rows" }, h("li", { class: "row" }, h("div", { class: "grow" }, h("div", { class: "t", text: "Avisos en este celular" }), h("div", { class: "s", text: sub })), sw)));
    gPush.resumen(est === "activo" ? "Activas" : est === "no_soportado" ? "No disponibles" : est === "denegado" ? "Bloqueadas" : "Desactivadas");
    pintarNiveles(pushCuerpo);
  });

  // GET de /api/auto (automático): sin toast, el aviso es solo para el POST
  if (!soloCode()) api("/api/auto").then(function(r) {
    S.auto = r;
    if (S.autoGrupo) S.autoGrupo.resumen(r && r.maestro === false ? "Pausado" : "");
    if (S.autoGroupUl) construirAutoGroup(r, S.autoGroupUl);
  }).catch(function(e) {
    if (S.autoGroupUl) {
      poner(S.autoGroupUl, h("li", { class: "row" }, h("div", { class: "s", text: textoError(e, "No pude leer lo automático.") })));
    }
  });
}

// lo que usan el núcleo y otras vistas
Object.assign(NU, {
  activarPush: activarPush, estadoPush: estadoPush, pintarAjustes: pintarAjustes, resuscribirPush: resuscribirPush
});
JV.vistas.registrar({
  id: "ajustes", titulo: "Ajustes",
  montar: function (raiz, ctx) { pintarAjustes(); },
  desmontar: function () { }
});
