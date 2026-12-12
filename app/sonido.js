/* Sonido y vibración sutiles (Fase 5a). Clásico, sin archivos: tonos de WebAudio de <150 ms y navigator.vibrate.
   Apagado por defecto; la preferencia vive en localStorage "jv_sonido" ("1" = prendido). El AudioContext se crea recién
   con el primer gesto del usuario y solo si la preferencia está prendida. Con prefers-reduced-motion no se vibra.
   API: JVSonido.tocar(nombre) · JVSonido.vibrar(nombre) · JVSonido.evento(nombre) (las dos) · JVSonido.activo() · JVSonido.poner(bool)
   Nombres: llega (mensaje de Astra) · envia (el tuyo) · aviso (aviso nuevo) · necesita (Code te necesita) · prueba (al prender). */
(function () {
  "use strict";
  if (window.JVSonido) return;
  var KEY = "jv_sonido", ctx = null, gesto = false, pref = leer();

  // [frecuencia Hz, inicio s, duración s, volumen]: senoidales con ataque y caída suaves, nada agudo (<1 kHz)
  var TONOS = {
    llega: [[587, 0, .09, .05], [740, .05, .09, .04]],
    envia: [[494, 0, .07, .04]],
    aviso: [[659, 0, .08, .05], [523, .09, .1, .045]],
    necesita: [[440, 0, .08, .05], [440, .1, .08, .05]],
    prueba: [[523, 0, .08, .045], [659, .07, .09, .04]]
  };
  var VIBRA = { llega: [8], envia: [6], aviso: [10, 40, 10], necesita: [14, 50, 14], prueba: [10] };

  function leer() { try { return localStorage.getItem(KEY) === "1"; } catch (_) { return false; } }
  function activo() { return pref; }
  function poner(v) { pref = !!v; try { localStorage.setItem(KEY, pref ? "1" : "0"); } catch (_) { } }
  function quieto() { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) { return false; } }

  function alGesto() {
    gesto = true;
    ["pointerdown", "keydown", "touchstart"].forEach(function (e) { document.removeEventListener(e, alGesto, true); });
  }
  ["pointerdown", "keydown", "touchstart"].forEach(function (e) { document.addEventListener(e, alGesto, true); });

  function contexto() {
    if (ctx) return ctx;
    if (!gesto) return null;   // sin gesto previo el navegador lo dejaría mudo: no se crea
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch (_) { ctx = null; }
    return ctx;
  }
  function tocar(nombre) {
    if (!pref || !TONOS[nombre]) return;
    try {
      var c = contexto(); if (!c) return;
      if (c.state === "suspended" && c.resume) c.resume();
      var t0 = c.currentTime + .005;
      TONOS[nombre].forEach(function (n) {
        var o = c.createOscillator(), g = c.createGain();
        o.type = "sine"; o.frequency.value = n[0];
        g.gain.setValueAtTime(0, t0 + n[1]);
        g.gain.linearRampToValueAtTime(n[3], t0 + n[1] + .015);
        g.gain.exponentialRampToValueAtTime(.0001, t0 + n[1] + n[2]);
        o.connect(g); g.connect(c.destination);
        o.start(t0 + n[1]); o.stop(t0 + n[1] + n[2] + .02);
      });
    } catch (_) { /* sin audio: la app sigue igual */ }
  }
  function vibrar(nombre) {
    if (!pref || quieto() || !VIBRA[nombre]) return;
    try { if (navigator.vibrate) navigator.vibrate(VIBRA[nombre]); } catch (_) { }
  }
  function evento(nombre) { tocar(nombre); vibrar(nombre); }

  window.JVSonido = { tocar: tocar, vibrar: vibrar, evento: evento, activo: activo, poner: poner };
})();
