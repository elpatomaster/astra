/* Vista voz: leer en voz alta (la voz de Astra) y el orbe de la barra; servicio de chat y Buen día.
   Extraída de app.js (Fase 1.3) sin reescribir: mismos nombres internos. Lo compartido del núcleo viene de JV.nucleo;
   lo de otras vistas se pide por delegadores (se resuelven al llamar, así el orden de carga entre módulos no importa). */
var JV = window.JV, NU = JV.nucleo;
// del núcleo
var $ = NU.$, api = NU.api, boton = NU.boton, h = NU.h, icono = NU.icono, msg = NU.msg, narraEstado = NU.narraEstado, toast = NU.toast;

/* ---------- Leer en voz alta: siempre la voz de Astra (/api/voz), el orbe de la barra la acompaña ---------- */
function partirFrases(texto) {   // trozos de hasta ~200 (Chrome Android corta las utterances largas)
  var LIMITE = 200, t = String(texto || "").trim(), trozos = [], actual = "";
  if (!t) return trozos;
  (t.match(/(?:[^.;?!]|[.;?!](?=\S))+[.;?!]*/g) || [t]).forEach(function (f) {
    f = f.trim(); if (!f) return;
    if (f.length > LIMITE && actual) { trozos.push(actual); actual = ""; }   // la corta de antes va primero
    while (f.length > LIMITE) {
      var corte = Math.max(f.lastIndexOf(", ", LIMITE - 1), f.lastIndexOf(" ", LIMITE - 1));
      if (corte < 1) corte = LIMITE - 1;
      trozos.push(f.slice(0, corte + 1).trim()); f = f.slice(corte + 1).trim();
      if (!f) return;
    }
    if (actual && (actual + " " + f).length > LIMITE) { trozos.push(actual); actual = f; }
    else actual = actual ? actual + " " + f : f;
  });
  if (actual) trozos.push(actual);
  return trozos;
}
var narraGen = 0, narraAudio = null;
var orbeBar = $("#orbe-bar"), nivelVoz = { ctx: null, an: null, datos: null, raf: 0 }, orbeBarra = null;
if (orbeBar) { orbeBarra = window.JVOrbe.crear({ mini: true }); orbeBar.append(orbeBarra); }
var marcaOrbe = $("#marca-orbe"); if (marcaOrbe) marcaOrbe.append(window.JVOrbe.crear({ mini: true }));
function estadoOrbe(e) {   // el orbe de la barra es la cara de Astra: "piensa" (la voz se genera), "habla" o apagado
  var grande = document.getElementById("bd-orbe");   // y el grande de Buen día, si está
  if (grande) window.JVOrbe.estado(grande, e);
  if (!orbeBar) return;
  orbeBar.hidden = !e; orbeBar.dataset.estado = e || ""; window.JVOrbe.estado(orbeBarra, e);
}
function marcarNarra(b, sonando) {   // el botón de texto ("Escuchar"/"Parar") o el de ícono de la fila del mensaje
  var msg = b.closest(".msg"); if (msg) msg.classList.toggle("hablando", !!sonando);
  if (!sonando) b.classList.remove("cargando");
  if (!b.classList.contains("acc-btn")) { b.textContent = sonando ? "Parar" : "Escuchar"; return; }
  b.replaceChildren(sonando ? h("span", { class: "barras", "aria-hidden": "true" }, h("i"), h("i"), h("i")) : icono("reproducir"));
  b.setAttribute("aria-label", sonando ? "Parar" : "Escuchar");
}
function conectarVoz(a) {   // el volumen real de la voz mueve el orbe y el brillo de la burbuja (--nivel, 0 a 1)
  try {
    var v = nivelVoz, C = window.AudioContext || window.webkitAudioContext;
    if (!v.ctx && C) { v.ctx = new C(); v.an = v.ctx.createAnalyser(); v.an.fftSize = 256; v.datos = new Uint8Array(256); v.gan = v.ctx.createGain(); v.gan.gain.value = 1.5; v.comp = v.ctx.createDynamicsCompressor(); v.an.connect(v.gan); v.gan.connect(v.comp); v.comp.connect(v.ctx.destination); }
    if (!v.ctx) return;
    if (v.ctx.state === "suspended") v.ctx.resume();
    if (v.ctx.state === "running") v.ctx.createMediaElementSource(a).connect(v.an);   // suspendido (sin gesto) quedaría mudo: suena sin nivel
  } catch (e) { /* sin Web Audio: suena igual, sin nivel */ }
}
function nivelDeVoz() {   // volumen 0..1 de lo que suena por conectarVoz ahora mismo (lo usa el modo voz para mover el orbe)
  var v = nivelVoz;
  if (!v.an || !v.datos) return 0;
  v.an.getByteTimeDomainData(v.datos);
  var n = 0; for (var i = 0; i < v.datos.length; i++) { var d = (v.datos[i] - 128) / 128; n += d * d; }
  return Math.min(1, Math.sqrt(n / v.datos.length) * 4);
}
function medirVoz() {
  var v = nivelVoz, raiz = document.documentElement;
  cancelAnimationFrame(v.raf);
  var paso = function () {
    var n = 0;
    if (v.an && narraAudio && !narraAudio.paused) {
      v.an.getByteTimeDomainData(v.datos);
      for (var i = 0; i < v.datos.length; i++) { var d = (v.datos[i] - 128) / 128; n += d * d; }
      n = Math.min(1, Math.sqrt(n / v.datos.length) * 4);
    }
    raiz.style.setProperty("--nivel", n.toFixed(3)); window.JVOrbe.nivel(n);
    if (narraEstado.boton) v.raf = requestAnimationFrame(paso); else { raiz.style.setProperty("--nivel", "0"); window.JVOrbe.nivel(0); }
  };
  v.raf = requestAnimationFrame(paso);
}
function pararNarracion() {
  narraGen++;
  if (narraAudio) { narraAudio.pause(); narraAudio = null; }
  estadoOrbe(null);
}
// "Escuchar": siempre la voz de Astra (/api/voz, Fish Audio), trozo por trozo, con el siguiente ya pidiéndose mientras
// suena el actual. Nunca otra voz (el dueño: rompe la inmersión): mientras Fish genera, el orbe "piensa", tarde lo que
// tarde; si un trozo falla dos veces, avisa y corta.
function narrar(texto, boton, alTrozo) {   // alTrozo(i, trozo) al sonar cada trozo; alTrozo(-1) al terminar
  var eraEste = narraEstado.boton === boton;
  pararNarracion();
  var gen = narraGen;
  if (narraEstado.boton && narraEstado.boton !== boton) marcarNarra(narraEstado.boton, false);
  narraEstado.boton = null;
  if (eraEste) { marcarNarra(boton, false); return; }   // el toque mientras habla la corta
  var trozos = partirFrases(texto);
  if (!trozos.length) return;
  narraEstado.boton = boton; marcarNarra(boton, true); boton.classList.remove("pide-toque");
  var fin = function () { if (gen === narraGen) { narraEstado.boton = null; narraAudio = null; marcarNarra(boton, false); estadoOrbe(null); if (alTrozo) alTrozo(-1); } };
  var audioDe = function (i, otra) { return i < trozos.length ? new Audio("/api/voz?t=" + encodeURIComponent(trozos[i]) + (otra ? "&r=" + Date.now() : "")) : null; };
  var siguiente = null;
  var conAudio = function (i, reintento) {
    if (gen !== narraGen) return;
    if (!boton.isConnected) { pararNarracion(); return; }   // la lista se repintó: el nodo quedó huérfano
    if (i >= trozos.length) { fin(); return; }
    var a = (!reintento && siguiente) || audioDe(i, reintento), listo = false;
    if (!reintento) siguiente = audioDe(i + 1);   // el próximo se genera mientras suena este
    narraAudio = a; conectarVoz(a);
    if (a.readyState < 3) { estadoOrbe("piensa"); boton.classList.add("cargando"); }
    var pasar = function (error) {   // una sola salida por trozo (onerror y el rechazo de play() pueden llegar los dos)
      if (listo || gen !== narraGen) return;
      listo = true;
      if (!error) conAudio(i + 1);
      else if (!reintento) conAudio(i, true);
      else { toast("No pude generar la voz de Astra."); fin(); }
    };
    a.onplaying = function () { if (gen === narraGen) { estadoOrbe("habla"); boton.classList.remove("cargando"); if (alTrozo) alTrozo(i, trozos[i]); } };
    a.onwaiting = function () { if (gen === narraGen) estadoOrbe("piensa"); };
    a.onended = function () { pasar(false); };
    a.onerror = function () { pasar(true); };
    var p = a.play();
    if (p && p.catch) p.catch(function (e) {
      if (e && e.name === "NotAllowedError") { listo = true; fin(); boton.classList.add("pide-toque"); }   // sin gesto: que lo toque
      else pasar(true);
    });
  };
  medirVoz();
  conAudio(0);
}

// lo que usan el núcleo y otras vistas
Object.assign(NU, {
  conectarVoz: conectarVoz, estadoOrbe: estadoOrbe, marcarNarra: marcarNarra, narrar: narrar, nivelDeVoz: nivelDeVoz,
  pararNarracion: pararNarracion, partirFrases: partirFrases
});
