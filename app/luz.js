/* Luz de la app: Noche · Día · Automático. Clásico y síncrono (va en <head>, antes del CSS que pinta), para que la página
   nazca ya con la luz que corresponde y no parpadee. Guarda la elección en localStorage ("jv_luz"); por defecto, Noche.
   Automático: sigue la hora de Argentina (día de 7:00 a 19:30), se revisa cada minuto, sin red.
   El cambio es un fundido: html.luz-cambia activa la transición de los colores del tema (tokens.css, ~1 s) y se avisa con el
   evento "jv-luz" a fondo.js, que mezcla los colores de la escena viva en ~2,6 s sin reiniciarla. Sin tocar el DOM. */
(function () {
  "use strict";
  if (window.JVLuz) return;   // ya cargado (index.html o un check que lo inyecta)
  if (!document.documentElement) {   // inyectado antes de que exista <html> (checks): se espera a que nazca
    var esp = new MutationObserver(function () { if (document.documentElement) { esp.disconnect(); arrancar(); } });
    esp.observe(document, { childList: true });
    return;
  }
  arrancar();
  function arrancar() {
  var KEY = "jv_luz", TZ = "America/Argentina/Buenos_Aires", DIA_DESDE = 7 * 60, DIA_HASTA = 19 * 60 + 30, FUNDIDO_MS = 1100;
  var html = document.documentElement, pref = "noche", fija = null, t = 0, tc = 0, fmt = null;

  function leer() { try { var v = localStorage.getItem(KEY); if (v === "dia" || v === "noche" || v === "auto") return v; } catch (_) { } return "noche"; }
  function minutos() {   // minutos desde la medianoche en Argentina (fija: para los checks)
    if (fija != null) return fija;
    try {
      fmt = fmt || new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "numeric", minute: "numeric", hourCycle: "h23" });
      var p = fmt.formatToParts(new Date()), h = 0, m = 0;
      p.forEach(function (x) { if (x.type === "hour") h = +x.value; else if (x.type === "minute") m = +x.value; });
      return h * 60 + m;
    } catch (_) { var d = new Date(); return ((d.getUTCHours() + 21) % 24) * 60 + d.getUTCMinutes(); }   // Argentina es UTC-3 todo el año
  }
  function efectiva() { return pref === "auto" ? (minutos() >= DIA_DESDE && minutos() < DIA_HASTA ? "dia" : "noche") : pref; }
  function metas(luz) {
    try {
      var tc = document.querySelector('meta[name="theme-color"]'), cs = document.querySelector('meta[name="color-scheme"]');
      if (tc) tc.setAttribute("content", luz === "dia" ? "#efe6d0" : "#111735");
      if (cs) cs.setAttribute("content", luz === "dia" ? "light" : "dark");
    } catch (_) { }
  }
  function aplicar(animar) {
    var luz = efectiva();
    if (html.getAttribute("data-luz") === luz) return;
    var anima = animar !== false && document.readyState !== "loading";
    clearTimeout(t);
    if (anima) html.classList.add("luz-cambia");
    html.setAttribute("data-luz", luz);
    metas(luz);
    try { document.dispatchEvent(new CustomEvent("jv-luz", { detail: { luz: luz, animar: anima } })); } catch (_) { }
    t = setTimeout(function () { html.classList.remove("luz-cambia"); if (window.JVColores && window.JVColores.reiniciar) window.JVColores.reiniciar(); }, anima ? FUNDIDO_MS : 0);
  }
  function poner(p) {
    if (p !== "dia" && p !== "noche" && p !== "auto") return;
    pref = p;
    try { localStorage.setItem(KEY, p); } catch (_) { }
    aplicar(true);
  }

  pref = leer();
  aplicar(false);   // la luz de la carga no se anima
  tc = setInterval(function () { if (pref === "auto") aplicar(true); }, 60000);
  window.addEventListener("storage", function (e) { if (e.key === KEY) { pref = leer(); aplicar(true); } });   // otra pestaña
  window.JVLuz = {
    pref: function () { return pref; }, efectiva: efectiva, poner: poner, revisar: function () { aplicar(true); },
    fijarHora: function (min) { fija = min == null ? null : +min; aplicar(true); }   // para los checks: hora simulada (minutos desde 0:00), null la suelta
  };
  }
})();
