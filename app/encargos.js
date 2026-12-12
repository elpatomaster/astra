/* Tarjetas de encargos (ENC-1): sobre el chat, lo que el CEO le encargó a los Orchestrators (GET /api/encargos): qué se pidió,
   en qué estado está, hace cuánto y la última línea. "Ver" abre la sesión del Orchestrator en Code. Se actualiza solo cada 15 s
   mientras el chat está a la vista. Nunca innerHTML. */
(function () {
  "use strict";
  if (typeof window === "undefined" || !window.JV) return;
  var J = window.JV, h = J.h;
  var vista = document.getElementById("v-chat"), log = document.getElementById("log");
  if (!vista || !log) return;

  var ETIQUETA = { delegada: "Enviado", trabajando: "Trabajando", esperando: "Espera su respuesta", respondida: "Respondido",
    reposo: "Terminado", fallada: "Falló", cancelada: "Cancelado" };
  var ACTIVOS = { delegada: 1, trabajando: 1, esperando: 1, respondida: 1 };
  var caja = h("div", { class: "encs", role: "region", "aria-label": "Encargos del CEO", hidden: true });
  vista.insertBefore(caja, log.previousElementSibling && log.previousElementSibling.id === "mas" ? log.previousElementSibling : log);
  var abierto = false, ultimo = null;   // arranca plegada: abrirla es un toque del dueño (pedido 11-nov), nunca sola

  function hace(iso) {
    var t = Date.parse(iso);
    if (!t) return "";
    var m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 1) return "ahora";
    if (m < 60) return "hace " + m + " min";
    var hh = Math.round(m / 60);
    return hh < 24 ? "hace " + hh + " h" : "hace " + Math.round(hh / 24) + " d";
  }

  function pintar(lista) {
    ultimo = lista;
    if (!lista || !lista.length) { caja.hidden = true; return; }
    caja.hidden = false;
    var espera = lista.some(function (e) { return e.pregunta && e.estado === "esperando"; });
    var arriba = 0;   // queda pegada justo debajo de lo que ya está fijo arriba del chat
    ["hilos", "fijados", "dias"].forEach(function (id) { var x = document.getElementById(id); if (x && !x.hidden) arriba += x.offsetHeight; });
    caja.style.top = arriba + "px";
    var nEsp = lista.filter(function (e) { return e.pregunta && e.estado === "esperando"; }).length;
    var vivos = lista.filter(function (e) { return ACTIVOS[e.estado]; }).length;
    var cab = h("button", { class: "encs-cab" + (espera ? " espera" : ""), type: "button", "aria-expanded": String(abierto),
      onclick: function () { abierto = !abierto; pintar(ultimo); } },
      h("span", { class: "encs-tit", text: "Encargos" }),
      h("span", { class: "encs-c", "aria-hidden": "true", text: String(espera ? nEsp : vivos || lista.length) }),   // el número visible del celu (el texto largo queda para PC y lector)
      h("span", { class: "encs-n", text: espera ? (nEsp > 1 ? "· " + nEsp + " esperan tu respuesta" : "· espera tu respuesta") : vivos ? vivos + " en curso" : lista.length + " reciente" + (lista.length > 1 ? "s" : "") }));
    var cuerpo = abierto ? lista.slice(0, 5).map(function (e) {
      var espera = e.pregunta && e.estado === "esperando";
      return h("div", { class: "enc enc-" + e.estado + (espera ? " espera" : "") },
        h("div", { class: "enc-fila" },
          h("span", { class: "enc-estado", text: ETIQUETA[e.estado] || e.estado }),
          h("span", { class: "enc-hace", text: hace(e.actualizado || e.creado) })),
        h("div", { class: "enc-obj", text: e.objetivo || "" }),
        e.ultimo ? h("div", { class: "enc-ult", text: e.ultimo }) : null,
        e.verificado === undefined ? null : h("div", { class: "enc-sello " + (e.verificado ? (e.verificado.ok ? "ok" : "mal") : "sin"),   // lo deduce el server de la última prueba que corrió el Orchestrator
          text: e.verificado ? (e.verificado.ok ? "Verificado: " : "Falló la prueba: ") + e.verificado.cmd : "Sin verificar" }),
        e.sesion ? h("button", { class: "enc-ver", type: "button", text: "Ver",
          onclick: function () { if (window.JVCode && window.JVCode.abrirAgente) window.JVCode.abrirAgente({ sesion: e.sesion }); } }) : null);
    }) : [];
    J.poner(caja, [cab].concat(cuerpo));
  }

  function cargar(sinSueno) {   // el sondeo de fondo se salta las pestañas ocultas; la carga inicial y los cambios de pantalla no
    if (vista.hidden || (sinSueno !== true && document.visibilityState === "hidden")) return;
    J.api("/api/encargos").then(function (r) { pintar(r.encargos || []); }, function () { /* sin encargos a la vista */ });
  }

  [0, 1500, 4000, 8000].forEach(function (ms) { setTimeout(function () { cargar(true); }, ms); });   // la primera carga puede ser antes del login
  window.addEventListener("hashchange", function () { cargar(true); });
  setInterval(cargar, 15000);
  document.addEventListener("visibilitychange", function () { cargar(true); });
  window.JVEncargos = { refrescar: function () { cargar(true); } };
})();
