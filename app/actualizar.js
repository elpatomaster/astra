/* Aviso de versión nueva: cuando el service worker cambia y app.js no puede recargar solo (hay texto
   sin mandar), un cartel para recargar cuando el dueño quiera. Se carga después de app.js. */
(function () {
  "use strict";
  var J = window.JV, h = J.h;
  var recargando = false, cartel = null;
  function recargar() { if (recargando) return; recargando = true; location.reload(); }
  function mostrar() {
    if (cartel || recargando) return;
    cartel = h("div", { class: "aviso-version", role: "status" },
      h("span", { text: "Hay una versión nueva" }),
      h("button", { class: "btn small primary", type: "button", text: "Recargar", onclick: recargar }));
    document.body.append(cartel);
  }
  function ocultar() { if (cartel) { cartel.remove(); cartel = null; } }
  window.JVActualizar = { mostrar: mostrar, ocultar: ocultar, recargar: recargar };
})();
