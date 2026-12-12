/* Globo de consulta rápida (ventana compañera: 400×112 en reposo, 400×560 abierto). Solo actúa con ?globo=1:
   la clase html.globo se pone en el acto (este script va clásico y síncrono en <head>,
   junto a luz.js, para que no parpadee). Arranca en gb-compacto (franja y cuadro de mensaje);
   al mandar un mensaje pasa a gb-abierto (historial) y le pide más alto a la app nativa (astra://alto?px=560);
   cada "globo:foco" (lo dispara la app nativa al mostrarse) vuelve al reposo. Las animaciones van por
   Element.animate, que no depende de prefers-reduced-motion (en esta PC los efectos de Windows están apagados).
   Sin marcado en HTML ni estilos en línea; sin dependencias; sin JV (app.js aún no cargó). */
(function () {
  "use strict";

  if (!location.search.includes("globo=1")) return;

  var html = document.documentElement;
  html.classList.add("globo", "gb-compacto");

  /* La app nativa redimensiona la ventana cuando el globo crece y mueve la ventana (sin marco) al arrastrar la franja;
     el check reemplaza las dos por espías. */
  window.JVGlobo = {
    pedirAlto: function (px) { location.href = "astra://alto?px=" + px; },
    arrastrar: function () { location.href = "astra://arrastrar"; },
    abrirGrande: function (hash) { location.href = "astra://abrir" + (hash ? "?hash=" + encodeURIComponent(hash) : ""); }
  };

  /* Duraciones y curvas de tokens.css. Con prefers-reduced-motion los tokens valen 1 ms (la app se queda
     quieta), pero el globo anima igual: si el token viene apagado se usa el valor nominal de tokens.css. */
  var NOMINAL = { "--d-1": 110, "--d-2": 190, "--d-3": 320 };
  function token(nombre) { return getComputedStyle(html).getPropertyValue(nombre).trim(); }
  function ms(nombre) {
    var v = parseFloat(token(nombre));
    return (v >= 20) ? v : (NOMINAL[nombre] || 190);
  }
  function curva() { return token("--c-salida") || "cubic-bezier(.22, 1, .36, 1)"; }
  function animar(el, cuadros, dur) {
    if (!el || !el.animate) return;
    el.animate(cuadros, { duration: ms(dur), easing: curva() });
  }
  function bajar(el) { if (el) el.scrollTop = el.scrollHeight; }

  /* aria-expanded del botón de historial: refleja el estado en abrir/compactar/reposo */
  function marcarAbierto(abierto) {
    var b = document.querySelector(".gb-barra button.gb-historial");
    if (b) b.setAttribute("aria-expanded", abierto ? "true" : "false");
  }

  function abrir() {
    if (html.classList.contains("gb-abierto")) return;
    html.classList.remove("gb-compacto");
    html.classList.add("gb-abierto");
    marcarAbierto(true);
    if (window.JVGlobo && typeof window.JVGlobo.pedirAlto === "function") window.JVGlobo.pedirAlto(560);
    var vistas = document.getElementById("views");
    animar(vistas, [{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], "--d-3");
    bajar(vistas);
    bajar(document.getElementById("v-chat"));
  }

  /* vuelve al reposo desde el botón de historial (la app nativa no intervino: el alto lo pide el globo) */
  function compactar() {
    html.classList.remove("gb-abierto");
    html.classList.add("gb-compacto");
    marcarAbierto(false);
    if (window.JVGlobo && typeof window.JVGlobo.pedirAlto === "function") window.JVGlobo.pedirAlto(112);
    var msg = document.getElementById("msg");
    if (msg) msg.focus();
  }

  /* El globo es SOLO el chat. En otra vista (el cuadro de mensaje es del chat) quedaba la franja y el resto vacío (2026-12-09, #panel).
     Cualquier otra vista se abre en la app grande y el globo vuelve a #chat. */
  var pendienteAdj = null;
  function irAChat() {
    if (location.hash === "#chat") return "";
    var destino = location.hash;
    location.replace(location.pathname + location.search + "#chat");
    return destino;
  }
  function limpiarEstadoViejo() {   // lo de la vez anterior no debe sobrevivir a cerrar y volver a abrir
    if (pendienteAdj) { clearTimeout(pendienteAdj); pendienteAdj = null; }
    var m = document.querySelector(".menu-adj"); if (m) m.remove();
    irAChat();
  }
  window.addEventListener("hashchange", function () {
    var destino = irAChat();
    if (destino && window.JVGlobo && typeof window.JVGlobo.abrirGrande === "function") window.JVGlobo.abrirGrande(destino);
  });

  /* La app nativa oculta la ventana sin que la página se entere: la cámara (¡con la webcam prendida!), el dictado y los menús seguían
     abiertos. Ahora avisa con globo:oculto y se simula UN Esc (con la marca gbOculto), que ya cierra a cada uno de ellos. */
  window.addEventListener("globo:oculto", function () {
    var ev = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    ev.gbOculto = true;
    document.dispatchEvent(ev);
    limpiarEstadoViejo();
  });

  function reposo() {
    limpiarEstadoViejo();
    html.classList.remove("gb-abierto");
    html.classList.add("gb-compacto");
    marcarAbierto(false);
    animar(document.getElementById("app"), [{ opacity: 0, transform: "translateY(6px) scale(.98)" }, { opacity: 1, transform: "none" }], "--d-2");
    var msg = document.getElementById("msg");
    if (msg) msg.focus();
  }

  function icono(id) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    var use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    svg.setAttribute("class", "i");
    svg.setAttribute("aria-hidden", "true");
    use.setAttribute("href", "#i-" + id);
    svg.appendChild(use);
    return svg;
  }

  function armarBarra() {
    var app = document.getElementById("app");
    if (!app) return;

    var barra = document.createElement("header");
    barra.className = "gb-barra";

    var cont = document.createElement("div");
    cont.className = "gb-contenido";

    var tit = document.createElement("span");
    tit.className = "gb-titulo";
    tit.textContent = "Astra";

    var hist = document.createElement("button");
    hist.className = "gb-historial";
    hist.type = "button";
    hist.setAttribute("aria-label", "Ver todo el chat");
    hist.setAttribute("title", "Ver todo el chat");
    hist.setAttribute("aria-expanded", "false");
    hist.appendChild(icono("down"));
    hist.addEventListener("click", function () {
      if (html.classList.contains("gb-abierto")) compactar();
      else abrir();
    });

    var btnAbrir = document.createElement("a");
    btnAbrir.className = "gb-abrir";
    btnAbrir.href = "astra://abrir";
    btnAbrir.setAttribute("aria-label", "Abrir Astra grande");
    btnAbrir.setAttribute("title", "Abrir Astra grande (Ctrl+J)");
    btnAbrir.setAttribute("aria-keyshortcuts", "Control+J");
    btnAbrir.appendChild(icono("agrandar"));

    var cerrar = document.createElement("a");
    cerrar.className = "gb-cerrar";
    cerrar.href = "astra://cerrar";
    cerrar.setAttribute("aria-label", "Cerrar el globo");
    cerrar.setAttribute("title", "Cerrar (Esc)");
    cerrar.setAttribute("aria-keyshortcuts", "Escape");
    cerrar.appendChild(icono("x"));

    cont.appendChild(tit);
    cont.appendChild(hist);
    cont.appendChild(btnAbrir);
    cont.appendChild(cerrar);
    barra.appendChild(cont);

    /* asa: la franja mueve la ventana nativa (sin marco). No arrastra con el botón derecho ni sobre un control. */
    barra.addEventListener("mousedown", function (e) {
      if (e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest("a, button")) return;
      if (window.JVGlobo && typeof window.JVGlobo.arrastrar === "function") window.JVGlobo.arrastrar();
    });

    app.insertBefore(barra, app.firstChild);
  }

  function cerrarGlobo() {
    var a = document.querySelector("a.gb-cerrar");
    if (a) {
      var ev = new MouseEvent("click", { bubbles: true, cancelable: true, view: window });
      a.dispatchEvent(ev);
    }
  }

  function cuandoAppExiste(fn) {
    if (document.getElementById("app")) { fn(); return; }
    if (document.readyState === "interactive" || document.readyState === "complete") {
      var obs = new MutationObserver(function () {
        if (document.getElementById("app")) { obs.disconnect(); fn(); }
      });
      obs.observe(document, { childList: true, subtree: true });
      return;
    }
    document.addEventListener("DOMContentLoaded", fn);
  }

  cuandoAppExiste(function () {
    armarBarra();
    /* en captura: el aviso de "abrí el historial" no estorba al envío del chat (no se previene nada) */
    document.addEventListener("submit", function (e) {
      if (e.target && e.target.id === "composer") abrir();
    }, true);
    /* "+" en reposo: el menú de adjuntar se abre HACIA ARRIBA y necesita ~100 px; en 112 no entra (se veía cortado y tapando el título),
       y la cámara y el avance de la subida tampoco caben. Se expande primero (la ventana crece) y el menú se abre cuando ya hay lugar. */
    var adj = document.getElementById("btn-attach");
    if (adj) adj.addEventListener("click", function (e) {
      if (!html.classList.contains("gb-compacto")) return;   // ya abierto (o el clic de abajo): el menú de siempre
      e.stopImmediatePropagation(); e.preventDefault();
      abrir();
      pendienteAdj = setTimeout(function () { pendienteAdj = null; adj.click(); }, 380);   // la animación de crecimiento de la ventana dura ~150 ms
    }, true);
    var enviar = document.getElementById("btn-send");
    if (enviar) enviar.addEventListener("click", abrir);
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "j" && e.ctrlKey && !e.altKey && !e.shiftKey) {   // como "continuar en el chat grande" de Raycast (Ctrl+J)
      var g = document.querySelector("a.gb-abrir");
      if (g) { e.preventDefault(); g.click(); }
      return;
    }
    if (e.key !== "Escape" || e.gbOculto) return;   // el Esc simulado al ocultarse no vuelve a cerrar el globo
    cerrarGlobo();
  });

  window.addEventListener("globo:foco", reposo);   // la app nativa ya dejó la ventana en 400×112: vuelve al reposo
})();
