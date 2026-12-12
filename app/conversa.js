/* Hablar en vivo (CONV-2): conversación manos libres con Astra desde el chat.
   Escucha con el reconocimiento del navegador (continuo; cada pausa cierra una frase), manda la frase a POST /api/conversa
   (modelo rápido sin herramientas que delega lo pesado al CEO), y habla la respuesta con la voz de Astra (/api/voz, trozo por
   trozo con el siguiente ya pidiéndose). Mientras habla no escucha (el parlante se oiría a sí mismo): tocar el botón corta la voz
   y vuelve a escuchar. Lo que el CEO termina después llega como mensaje del chat y también se dice en voz alta.
   Estados del orbe de la barra: piensa (pidiendo la respuesta o la voz), habla, y sin orbe mientras escucha. */
(function () {
  "use strict";
  if (typeof window === "undefined" || !window.JV || !window.JVDictadoTexto) return;
  var J = window.JV, h = J.h, T = window.JVDictadoTexto;
  var Reconocer = window.SpeechRecognition || window.webkitSpeechRecognition;
  var form = document.getElementById("composer"), enviar = document.getElementById("btn-send");
  var puedeGrabar = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  if (!form || !enviar || (!Reconocer && !puedeGrabar)) return;   // sin reconocimiento ni micrófono grabable no hay modo en vivo

  if (/(?:^|[?&])terminal=1(?:&|$)/.test(window.location.search)) document.body.classList.add("terminal");

  var vivo = null;   // { modo, reco, gen, audio, hablando, pensando, ultimo, bloqueo, vistos, flujo, ac, an, buf, grab, timerVAD, escucha }
  var esperaDormir = 20000, timerDormir = null;
  function cancelarDormir() { if (timerDormir) { clearTimeout(timerDormir); timerDormir = null; } }
  function venceDormir() {
    timerDormir = null;
    if (!vivo) return;
    if (vivo.hablando || vivo.pensando) { tocarDormir(); return; }
    pantalla("dormir");   // el celu se apaga (el APK baja el tiempo de apagado a 10 s: Android no deja apagarlo directo)
    dormirSinCerrar();    // suelta el micrófono pero deja el orbe a la vista: volver al chat antes de que se apague se ve feo
  }

  /**
   * Suelta el micrófono y deja el orbe quieto, sin volver al chat. La pantalla se apaga sola y recién
   * ahí la app cierra el modo voz (`onStop` del APK): si se cerrara antes, el dueño ve el chat con una
   * franja negra durante los 10 s que tarda el sistema en apagar.
   */
  function dormirSinCerrar() {
    cancelarDormir();
    vigia("reanudar");   // el micrófono vuelve a ser del wake word
    var s = vivo; vivo = null;
    if (s) {
      s.gen++;
      if (s.reco) { try { s.reco.onend = null; s.reco.stop(); } catch (_) { /* nada */ } }
      apagarVAD(s);
      if (s.flujo) { s.flujo.getTracks().forEach(function (t) { t.stop(); }); s.flujo = null; }
      if (s.ac) { try { s.ac.close(); } catch (_) { /* nada */ } s.ac = null; }
      if (s.audio) { try { s.audio.pause(); } catch (_) { /* nada */ } s.audio = null; }
      if (s.bloqueo) { try { s.bloqueo.release(); } catch (_) { /* nada */ } s.bloqueo = null; }
    }
    nivelEl.hidden = true;
    orbe(null); subtitulo("", ""); estado(null);
    btn.classList.remove("activo"); btn.setAttribute("aria-pressed", "false"); form.classList.remove("en-vivo");
  }
  function tocarDormir() {
    cancelarDormir();
    if (!vivo) return;
    vivo.ultimoToque = Date.now();   // techo duro: el ruido de fondo no puede mantener el modo voz para siempre
    timerDormir = setTimeout(venceDormir, esperaDormir);
  }
  var btn = h("button", { class: "icon-btn conv-btn", type: "button", "aria-label": "Hablar en vivo", title: "Hablar en vivo (manos libres)" }, J.icono("onda"));
  form.insertBefore(btn, form.querySelector(".dict-btn") || enviar);
  var sub = h("div", { class: "conv-sub", role: "status", "aria-live": "polite", hidden: true });
  form.parentNode.insertBefore(sub, form);
  var nivelEl = h("span", { class: "conv-nivel", hidden: true },   // medidor de nivel: fuera de `sub` porque subtitulo() usa textContent
    h("i", { class: "conv-nivel-barra" }), h("i", { class: "conv-nivel-barra" }), h("i", { class: "conv-nivel-barra" }),
    h("i", { class: "conv-nivel-barra" }), h("i", { class: "conv-nivel-barra" }));
  form.parentNode.insertBefore(nivelEl, form);
  var NIVEL_MUL = [0.7, 1.0, 1.25, 1.0, 0.7];   // simétrico: sube igual de los dos lados
  function medidorNivel(n) {
    var escala = Math.min(1, n * 6), barras = nivelEl.children;
    for (var i = 0; i < barras.length; i++) barras[i].style.height = Math.round(4 + 18 * escala * NIVEL_MUL[i]) + "px";
  }

  var TAM = Math.max(160, Math.round(Math.min(window.innerHeight * 0.5, window.innerWidth * 0.4)));
  var nodoEscena = window.JVEscena.crear();
  var vozPantalla = h("div", { id: "voz-pantalla", class: "voz-pantalla", hidden: true });
  var vozTira = h("div", { class: "voz-tira" });
  // qué está haciendo Astra ahora, en una palabra: escuchando / te escuché / pensando / hablando / sin conexión
  var estadoEl = h("div", { class: "conv-estado", role: "status", "aria-live": "polite", hidden: true });
  var ESTADOS = { prepara: "Preparando el micrófono…", escucha: "Escuchando", oyo: "Te escuché", piensa: "Pensando…", habla: "Hablando",
    sinred: "Sin conexión con el servidor", mic: "Sin micrófono, reintentando…" };
  function estado(clave) {
    estadoEl.hidden = !clave;
    estadoEl.textContent = clave ? ESTADOS[clave] || "" : "";
    estadoEl.setAttribute("data-estado", clave || "");
  }
  var orbeGrande = window.JVOrbe.crear({ tam: TAM });   // el orbe de la pantalla de voz: sigue el estado y el volumen
  var orbeCont = h("div", { class: "voz-orbe" }, orbeGrande);
  vozPantalla.append(
    orbeCont,
    h("div", { class: "voz-escena" }, nodoEscena),
    vozTira
  );

  function escena(fase, detalle) { if (nodoEscena) window.JVEscena.poner(nodoEscena, fase, detalle); }
  if (sub.parentNode) sub.parentNode.removeChild(sub);
  vozTira.appendChild(estadoEl);
  vozTira.appendChild(sub);
  if (nivelEl.parentNode) nivelEl.parentNode.removeChild(nivelEl);
  vozTira.appendChild(nivelEl);
  document.body.appendChild(vozPantalla);
  // tocar el orbe vuelve a escuchar: sirve en los ~10 s que el sistema tarda en apagar la pantalla,
  // cuando el modo voz ya soltó el micrófono pero la pantalla sigue prendida
  vozPantalla.addEventListener("click", function () { if (!vivo) prender(); });

  function subtitulo(texto, clase) {
    sub.hidden = !texto;
    sub.className = "conv-sub" + (clase ? " " + clase : "");
    sub.textContent = texto || "";
    sub.scrollTop = sub.scrollHeight;
  }
  function orbe(e) {
    if (J.estadoOrbe) J.estadoOrbe(e);
    if (orbeGrande) window.JVOrbe.estado(orbeGrande, e);
    if (!e) nivelOrbe(0);
  }
  /* El volumen mueve la tormenta del orbe: el del micrófono al escuchar, el de la voz de Astra al hablar. Respeta el interruptor
     "Orbe: Completas | Sobrias" (sobrias = el orbe de siempre: en escucha no se mueve con el volumen) y prefers-reduced-motion. */
  function nivelOrbe(n) {
    try {
      if (!window.JVOrbe || !window.JVOrbe.nivel) return;
      var quieto = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.JVOrbe.nivel(quieto ? 0 : n);
    } catch (_) { /* sin orbe */ }
  }
  function orbeSobrio() { return !!(window.JVOrbeVivo && window.JVOrbeVivo.modo() === "sobrias"); }
  function seguirVoz(s, gen) {   // mientras Astra habla: el volumen real de su voz (analizador de app.js) mueve el orbe
    if (!J.nivelDeVoz) return;
    var paso = function () {
      if (vivo !== s || gen !== s.gen || !s.hablando) { nivelOrbe(0); return; }
      nivelOrbe(J.nivelDeVoz());
      requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
  }
  /* En el APK del celu el wake word corre en un servicio aparte: hay que avisarle cuándo el micrófono
     pasa a ser del WebView (hablar con Astra) y cuándo vuelve a ser suyo (dormido). En el navegador
     `JVCelu` no existe y no pasa nada. */
  function vigia(accion) {
    try {
      if (!window.JVCelu || !window.JVCelu.vigia) return;
      window.JVCelu.vigia(accion);
      if (window.JVCelu.log) window.JVCelu.log(accion === "pausar" ? "VOZ-PRENDIDA" : "VOZ-APAGADA");
    } catch (_) { /* sin APK */ }
  }
  /* Diagnóstico en el APK: deja en el logcat lo que ve el VAD y lo que contesta Whisper (una línea por
     segundo como mucho). Sin APK no hace nada. */
  var INST = Math.random().toString(36).slice(2, 6);   // identifica esta ejecución del módulo en el logcat
  function diag(texto) {
    try { if (window.JVCelu && window.JVCelu.log) window.JVCelu.log(texto); } catch (_) { /* sin APK */ }
  }
  /* Pantalla del celu: "dormir" la apaga al quedarse dormido Astra, "despertar" devuelve el tiempo de
     apagado normal. En el navegador no existe `JVCelu.pantalla` y no pasa nada. */
  function pantalla(accion) {
    try { if (window.JVCelu && window.JVCelu.pantalla) window.JVCelu.pantalla(accion); } catch (_) { /* sin APK */ }
  }

  /* Escucha con Whisper (UI-VOZ): el micrófono se corta solo por silencio (volumen del AnalyserNode, sin depender del reconocimiento del
     navegador, que se cae a los ~1-2 min y no entiende deletreos ni términos técnicos). Cada tramo de habla (pausa de 0,7 s) va a
     POST /api/dictado y su texto se suma al subtítulo en vivo; con 1,4 s de silencio la frase termina y sale a Astra. Sin Whisper en el
     server o sin micrófono grabable, queda el reconocimiento del navegador de siempre (`escucharNavegador`). */
  /* Esperas del modo voz, todas en ms. Cada una dice por qué vale lo que vale: se bajan sólo con una medida detrás. */
  var PAUSA_TRAMO = 700;      // silencio que cierra un tramo y lo manda a Whisper; más corto parte las frases en pedazos
  var PAUSA_FRASE = 1400;     // silencio que cierra la frase. La espera real es max(PAUSA_FRASE, PAUSA_TRAMO + lo que tarde Whisper en el último tramo): Whisper tarda
                              // ~0,5-1 s, así que bajar esto sin bajar Whisper casi no acorta nada y sí corta al dueño a mitad de frase
  var MIN_HABLA = 350;        // menos habla que esto en un tramo es un golpe o un soplido: no se manda
  var MAX_FRASE = 300000;     // una frase no pasa de 5 min
  var MAX_SILENCIO = 20000;   // sin nadie hablando, la grabación se renueva cada 20 s para que no crezca
  var MAX_SIN_VOZ = 90000;    // techo del modo voz: sin una frase reconocida en 90 s, el celu se apaga igual
  var MIC_SIN_AUDIO = 4000;   // el WebView tarda ~2 s en entregar audio (medido en el Moto); a los 4 s mudo se reabre el micrófono
  var MIC_REABRIR_MAX = 2;    // reaperturas por micrófono mudo antes de rendirse y devolverle el micrófono al vigía
  var MIC_REINTENTOS = [1000, 2000, 4000, 8000, 15000];   // espera creciente si el micrófono no abre (otra app lo tiene, el vigía no lo soltó)
  var RED_REINTENTOS = [3000, 6000, 12000, 20000];        // espera creciente tras un fallo de red o del server; se vuelve a escuchar siempre
  var OYO_ANTES_DE_PENSAR = 600;   // "Te escuché" se ve este rato antes de pasar a "Pensando…" (si no, parpadea)
  var PRIMER_TROZO_MAX = 90;       // si la respuesta empieza con una frase larga, la primera voz se pide sola: Fish tarda más cuanto más texto
  var modoWhisper = null;   // null = sin averiguar; true/false según GET /api/dictado
  function hayWhisper() {
    if (!puedeGrabar) return Promise.resolve(false);
    if (modoWhisper !== null) return Promise.resolve(modoWhisper);
    return J.api("/api/dictado").then(function (r) { return (modoWhisper = !!(r && r.whisper)); }, function () { return !Reconocer; });   // sin red: no se sabe; sin reconocedor del navegador (WebView) no hay otra que Whisper
  }
  function flujoDe(s) {
    if (s.flujo) return Promise.resolve(s.flujo);
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (f) {
      if (vivo !== s) { f.getTracks().forEach(function (t) { t.stop(); }); throw new Error("apagado"); }
      s.flujo = f;
      var Ctx = window.AudioContext || window.webkitAudioContext;
      s.ac = new Ctx(); var an = s.an = s.ac.createAnalyser(); an.fftSize = 1024;
      if (s.ac.state === "suspended") { try { s.ac.resume(); } catch (_) { /* nada */ } }
      s.ac.createMediaStreamSource(f).connect(an);
      s.buf = new Uint8Array(an.fftSize);
      return f;
    });
  }
  function nivel(s) {   // volumen RMS 0..1 del instante
    s.an.getByteTimeDomainData(s.buf);
    var acc = 0; for (var i = 0; i < s.buf.length; i++) { var v = (s.buf[i] - 128) / 128; acc += v * v; }
    return Math.sqrt(acc / s.buf.length);
  }
  function nuevoRec(s) {
    var tipo = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].filter(function (t) { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t); })[0] || "";
    var rec = new MediaRecorder(s.flujo, tipo ? { mimeType: tipo, audioBitsPerSecond: 32000 } : undefined), trozos = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) trozos.push(e.data); };
    rec.start(250);
    return { rec: rec, trozos: trozos, tipo: rec.mimeType || tipo || "audio/webm" };
  }
  function cerrarRec(g) {   // promesa del Blob de esa grabación
    return new Promise(function (ok) {
      g.rec.onstop = function () { ok(g.trozos.length ? new Blob(g.trozos, { type: g.tipo }) : null); };
      try { g.rec.stop(); } catch (_) { ok(null); }
    });
  }
  function apagarVAD(s) {
    if (s.timerVAD) { clearInterval(s.timerVAD); s.timerVAD = null; }
    if (s.grab) { try { s.grab.rec.onstop = null; s.grab.rec.stop(); } catch (_) { /* nada */ } s.grab = null; }
  }
  /* Red caída o server sin poder procesar (sin internet en su casa, sin cupo): se dice en pantalla en vez de quedar mudo, y se
     reintenta con espera creciente sin que el dueño tenga que hacer nada. */
  function esRed(e) { return !e || !e.status || e.status >= 500; }
  function avisarRed(s, e) {
    if (!esRed(e)) return;
    s.sinRed = true; s.redFallos = (s.redFallos || 0) + 1;
    diag("RED-FALLA " + (e && e.status) + " n=" + s.redFallos);
    estado("sinred"); orbe(null);
    subtitulo(e && e.status ? "El servidor no puede procesar la voz ahora." : "Sin conexión con el servidor.", "error");
  }
  function redOk(s) {
    if (!s.sinRed) return;
    s.sinRed = false; s.redFallos = 0; diag("RED-OK");
    subtitulo("", ""); estado("escucha");
  }
  function esperarRed(s, siga) {   // `siga` corre cuando ya no hay fallo pendiente o el server vuelve a contestar
    if (!s.sinRed) { siga(); return; }
    var espera = RED_REINTENTOS[Math.min((s.redFallos || 1) - 1, RED_REINTENTOS.length - 1)];
    subtitulo((sub.textContent || "Sin conexión con el servidor.").replace(/\s*Reintento en \d+ s…$/, "") + " Reintento en " + Math.round(espera / 1000) + " s…", "error");
    setTimeout(function () {
      if (vivo !== s || s.hablando || s.pensando) return;
      J.api("/api/dictado").then(function () { redOk(s); siga(); }, function (e) { avisarRed(s, e); esperarRed(s, siga); });
    }, espera);
  }
  function escucharWhisper(s) {
    apagarVAD(s);
    nivelEl.hidden = false;   // medidor de nivel visible mientras escucha
    var ses = s.escucha = (s.escucha || 0) + 1;
    flujoDe(s).then(function () {
      if (vivo !== s || s.escucha !== ses || s.hablando) return;
      var f = { textos: [], enVuelo: 0, habla: 0, silencio: 0, hablando: false, t0: Date.now(), piso: 0.004, pico: 0, cierre: false, fallos: 0, listo: false };
      s.grab = nuevoRec(s);
      // el stream del WebView tarda ~2 s en entregar audio: hasta que llega, no digas "Escuchando…"
      subtitulo("Preparando el micrófono…", "escuchando"); orbe("escucha"); estado("prepara");
      var vivoTexto = function () {
        var t = f.textos.join(" ").trim();
        subtitulo((t + (f.enVuelo || f.hablando ? (t ? " " : "") + "…" : "")).trim() || "Escuchando…", "escuchando");
      };
      var mandar = function (blob, n) {   // tramo -> Whisper; el orden se guarda por posición
        var pos = f.textos.length; f.textos.push(""); f.enVuelo++;
        var fin = function (txt) { f.enVuelo--; if (txt != null) f.textos[pos] = txt; if (vivo === s && s.escucha === ses) { vivoTexto(); revisar(); } };
        if (!blob || blob.size < 1500) { diag("DICTADO tramo corto " + (blob ? blob.size : 0)); return fin(""); }
        J.api("/api/dictado", { method: "POST", body: blob }).then(function (r) { var t = (r && r.texto || "").trim(); diag("DICTADO " + blob.size + " -> " + t.length); redOk(s); fin(t); },
          function (e) {
            f.fallos++; diag("DICTADO-FALLA " + (e && e.status) + " " + (e && e.message || ""));
            // 503 = el server no puede transcribir ahora (sin internet, sin cupo). Pasar al reconocedor del navegador sólo si existe: en el WebView
            // del celu no existe, y quedarse mudo con `new Reconocer()` roto era "se queda sordo"
            if (e && e.status === 503 && Reconocer) { modoWhisper = false; s.modo = "navegador"; }
            else avisarRed(s, e);
            fin("");
          });
      };
      var cortarTramo = function () {   // cierra la grabación actual y arranca otra al instante
        var g = s.grab; s.grab = nuevoRec(s);
        var hablado = f.habla; f.habla = 0;
        cerrarRec(g).then(function (b) { mandar(hablado >= MIN_HABLA ? b : null); });
      };
      var revisar = function () {
        if (f.cierre || vivo !== s || s.escucha !== ses) return;
        var largo = Date.now() - f.t0;
        if (!f.enVuelo && !f.hablando && f.silencio >= PAUSA_FRASE && f.textos.length || largo > MAX_FRASE) terminar();
        else if (!f.textos.length && !f.enVuelo && !f.hablando && f.silencio >= MAX_SILENCIO) { cerrarRec(s.grab).then(function () {}); s.grab = nuevoRec(s); f.silencio = 0; f.t0 = Date.now(); }
      };
      var terminar = function () {
        f.cierre = true; s.usuarioHablando = false; apagarVAD(s);
        var texto = f.textos.join(" ").replace(/\s+/g, " ").trim();
        if (!texto) {
          if (f.fallos) { if (!s.sinRed) J.toast("No pude transcribir lo que dijo."); esperarRed(s, function () { escucharWhisper(s); }); return; }
          escucharWhisper(s); return;
        }
        if (texto === s.dicho && Date.now() - s.cuando < 8000) { escucharWhisper(s); return; }
        s.dicho = texto; s.cuando = Date.now(); decir(texto);
      };
      s.timerVAD = setInterval(function () {
        if (vivo !== s || s.escucha !== ses || s.hablando || s.pensando) return;
        var n = nivel(s), umbral = Math.max(0.0035, f.piso * 1.4);   // medido en el Moto: voz p99 0.0177, ruido 0.0056; con 1.8x el umbral (0.0101) quedaba arriba de la voz normal
        medidorNivel(n);   // el medidor se mueve con el volumen de este instante
        nivelOrbe(orbeSobrio() ? 0 : Math.min(1, n * 6));   // y el orbe, salvo en "Sobrias"
        if (n > f.pico) f.pico = n;
        if (!f.listo && n > 0) {   // el micrófono ya entrega audio: recién ahora se puede hablar
          f.listo = true; s.micFallos = 0;
          diag("T MIC-LISTO ms=" + (Date.now() - (s.tPrender || f.t0)));   // desde que se prendió (o desde que empezó esta escucha)
          estado(s.sinRed ? "sinred" : "escucha");
          if (!f.textos.length) subtitulo("Escuchando…", "escuchando");
        }
        if (!f.listo && Date.now() - f.t0 > MIC_SIN_AUDIO) {   // stream mudo (el vigía no soltó el micrófono a tiempo): reabrirlo en vez de quedar sordo
          if ((s.reaperturas = (s.reaperturas || 0) + 1) > MIC_REABRIR_MAX) { J.toast("El micrófono no entrega audio."); apagar(); return; }
          diag("MIC-MUDO reabro " + s.reaperturas);
          estado("mic"); subtitulo("El micrófono no responde, lo reabro…", "error");
          apagarVAD(s);
          if (s.flujo) { s.flujo.getTracks().forEach(function (t) { t.stop(); }); s.flujo = null; }
          if (s.ac) { try { s.ac.close(); } catch (_) { /* nada */ } s.ac = null; }
          escucharWhisper(s); return;
        }
        if (Date.now() - (f.diag || 0) > 1000) { f.diag = Date.now(); diag("VAD " + INST + " n=" + n.toFixed(5) + " pico=" + f.pico.toFixed(5) + " u=" + umbral.toFixed(4) + " modo=" + s.modo + " piso=" + f.piso.toFixed(4)); f.pico = 0; }
        // Techo duro: 90 s sin una frase reconocida (el ruido de la pieza corría el plazo de 20 s y la
        // pantalla no se apagaba nunca). Se mide desde la última frase que salió a Astra (`s.cuando`),
        // no desde el último ruido: si no, el ruido de fondo renovaba el techo y no dormía nunca.
        if (!s.hablando && !s.pensando && Date.now() - (s.cuando || 0) > MAX_SIN_VOZ) {
          cancelarDormir(); pantalla("dormir"); dormirSinCerrar(); return;
        }
        if (n > umbral) {
          if (!f.hablando) { f.hablando = true; s.usuarioHablando = true; vivoTexto(); }
          f.habla += 50; f.silencio = 0;
        } else {
          f.piso = n > 0 ? f.piso * 0.98 + n * 0.02 : f.piso;   // el ruido de fondo se aprende solo (con el stream mudo no baja)
          f.silencio += 50;
          if (f.hablando && f.silencio >= PAUSA_TRAMO) { f.hablando = false; s.usuarioHablando = false; cortarTramo(); vivoTexto(); }
        }
        if (f.hablando || f.silencio % 250 === 0) revisar();
      }, 50);
      tocarDormir();
    }, function (e) {
      if (vivo !== s) return;
      if (e && e.message === "apagado") return;
      if (e && (e.name === "NotAllowedError" || e.name === "SecurityError")) { J.toast("Sin permiso para el micrófono: activalo en los ajustes del sitio."); apagar(); return; }
      // cualquier otro error (micrófono ocupado, el vigía todavía no lo soltó): no quedarse sordo, reintentar con espera creciente
      var espera = MIC_REINTENTOS[Math.min(s.micFallos || 0, MIC_REINTENTOS.length - 1)];
      s.micFallos = (s.micFallos || 0) + 1;
      diag("MIC-FALLA " + (e && e.name) + " intento=" + s.micFallos + " espera=" + espera);
      if (s.micFallos > MIC_REINTENTOS.length) { J.toast("No pude abrir el micrófono."); apagar(); return; }   // apagar() se lo devuelve al vigía
      estado("mic"); orbe(null); subtitulo("Reintento en " + Math.round(espera / 1000) + " s…", "error");
      setTimeout(function () { if (vivo === s && s.escucha === ses && !s.hablando && !s.pensando) escucharWhisper(s); }, espera);
    });
  }

  function modoListo(s) {   // resuelve el modo de esta sesión: Whisper si el server lo tiene, navegador como respaldo
    if (modoWhisper !== null) { s.modo = modoWhisper ? "whisper" : "navegador"; return Promise.resolve(s.modo); }
    return hayWhisper().then(function (w) {
      if (vivo === s) s.modo = w ? "whisper" : "navegador";
      return s.modo;
    });
  }

  function escuchar() {
    if (!vivo || vivo.hablando) return;
    var s = vivo;
    tocarDormir();
    modoListo(s).then(function (modo) {
      if (vivo !== s || s.hablando || s.pensando) return;
      if ((modo === "whisper" || !Reconocer) && puedeGrabar) escucharWhisper(s);   // el WebView no trae reconocedor: `new Reconocer()` lo mataría en silencio
      else escucharNavegador(s);
    });
  }

  function escucharNavegador(s) {
    if (s.flujo) { s.flujo.getTracks().forEach(function (t) { t.stop(); }); s.flujo = null; if (s.ac) { try { s.ac.close(); } catch (_) { /* nada */ } s.ac = null; } }   // el reconocedor usa el suyo
    if (s.reco) { var previo = s.reco; s.reco = null; try { previo.onend = null; previo.stop(); } catch (_) { /* ya parado */ } }
    var r = s.reco = new Reconocer();
    r.lang = "es-AR"; r.continuous = true; r.interimResults = true;
    var partes = [];
    r.onresult = function (e) {
      if (vivo !== s || s.reco !== r || s.hablando || s.pensando) return;   // un reconocedor ya cerrado puede soltar resultados tardíos: no se cuentan
      var prov = T.leerResultados(e, partes);
      var visto = (partes.map(T.puntuar).join(" ") + " " + (prov ? T.puntuar(prov).replace(/\.\s*$/, "") : "")).trim();
      subtitulo(visto, "escuchando");
      if (partes.length && !prov) {   // pausa: la frase terminó
        var dicho = partes.map(T.puntuar).join(" ").trim();
        partes = [];
        s.reco = null;
        try { r.onend = null; r.stop(); } catch (_) { /* ya parado */ }
        if (dicho && !(dicho === s.dicho && Date.now() - s.cuando < 8000)) { s.dicho = dicho; s.cuando = Date.now(); decir(dicho); } else escuchar();
      }
    };
    r.onerror = function (e) {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { J.toast("Sin permiso para el micrófono: activalo en los ajustes del sitio."); apagar(); }
    };
    r.onend = function () { if (vivo === s && !s.hablando && !s.pensando) { try { r.start(); } catch (_) { /* se retoma en el próximo toque */ } } };
    try { r.start(); subtitulo("Escuchando…", "escuchando"); orbe("escucha"); tocarDormir(); } catch (_) { /* ya estaba escuchando */ }
  }

  function decir(texto) {
    var s = vivo; if (!s || s.pensando || s.hablando) return;
    s.pensando = true; orbe("piensa"); subtitulo(texto, "dicho"); tocarDormir();
    var t0 = s.tFrase = Date.now(); diag("T FRASE-SALE");
    estado("oyo"); setTimeout(function () { if (vivo === s && s.pensando) estado("piensa"); }, OYO_ANTES_DE_PENSAR);
    J.api("/api/conversa", { method: "POST", body: { texto: texto, hilo: "dia" } }).then(function (r) {
      if (vivo !== s) return;
      s.pensando = false; redOk(s);
      diag("T RESPUESTA ms=" + (Date.now() - t0));
      s.ultimo = r.texto;
      hablar(r.texto, function () { subtitulo("", ""); escuchar(); });
    }, function (e) {
      if (vivo !== s) return;
      s.pensando = false;
      if (esRed(e)) { avisarRed(s, e); esperarRed(s, escuchar); return; }   // el server no contesta: se avisa en pantalla y se reintenta
      J.toast(J.textoError(e, "No pude hablar con Astra."));
      orbe(null); escuchar();
    });
  }

  function primeraCorta(trozos) {   // la primera voz sale antes si es una sola frase corta: Fish tarda más cuanto más texto se le pide
    var t = trozos[0] || "", m = t.length > PRIMER_TROZO_MAX ? /^(.{20,}?[.;?!])\s+(\S[\s\S]*)$/.exec(t) : null;
    return m ? [m[1], m[2]].concat(trozos.slice(1)) : trozos;
  }

  // La voz de Astra, trozo por trozo: el siguiente se pide mientras suena el actual; un fallo se reintenta una vez.
  function hablar(texto, alTerminar) {
    var s = vivo; if (!s) return;
    var trozos = primeraCorta(J.partirFrases ? J.partirFrases(texto) : [texto]), gen = ++s.gen;
    s.hablando = true; apagarVAD(s); tocarDormir(); estado("piensa"); seguirVoz(s, gen);
    nivelEl.hidden = true;   // mientras Astra habla no hay medidor: no se escucha al dueño
    var audioDe = function (i, otra) {
      if (i >= trozos.length) return null;
      var a = new Audio("/api/voz?m=charla&t=" + encodeURIComponent(trozos[i]) + (otra ? "&r=" + Date.now() : ""));
      a.preload = "auto";   // el siguiente trozo se baja entero mientras suena el actual (el WebView a veces sólo pide los metadatos)
      return a;
    };
    var siguiente = audioDe(0);
    var fin = function () { if (vivo === s && gen === s.gen) { s.hablando = false; s.audio = null; orbe(null); if (alTerminar) alTerminar(); } };
    var tocar = function (i, reintento) {
      if (vivo !== s || gen !== s.gen) return;
      if (i >= trozos.length) { fin(); return; }
      var a = (!reintento && siguiente) || audioDe(i, true), listo = false;
      if (!reintento) siguiente = audioDe(i + 1);
      s.audio = a; J.conectarVoz(a); orbe("piensa");
      var pasar = function (error) {
        if (listo || vivo !== s || gen !== s.gen) return;
        listo = true;
        if (!error) tocar(i + 1); else if (!reintento) tocar(i, true); else sinVoz();
      };
      a.onplaying = function () { if (vivo === s && gen === s.gen) { orbe("habla"); estado("habla"); if (!i && s.tFrase) { diag("T VOZ-SUENA ms=" + (Date.now() - s.tFrase)); s.tFrase = 0; } } };
      a.onwaiting = function () { if (vivo === s && gen === s.gen) { orbe("piensa"); estado("piensa"); } };
      a.onended = function () { pasar(false); };
      a.onerror = function () { pasar(true); };
      var p = a.play();
      if (p && p.catch) p.catch(function (e) {
        if (e && e.name === "NotAllowedError") { listo = true; J.toast("Tocá el botón para que Astra hable."); fin(); } else pasar(true);
      });
    };
    // Fish no contesta (sin internet en el server): nunca la voz del navegador; se muestra el texto el tiempo de leerlo
    var sinVoz = function () {
      if (vivo !== s || gen !== s.gen) return;
      diag("VOZ-FALLA");
      estado("sinred"); orbe(null); subtitulo(texto.slice(0, 600), "dicho");
      setTimeout(function () { fin(); }, Math.min(10000, 2000 + texto.length * 45));
    };
    tocar(0);
  }

  function cortar() {   // tocar mientras habla: se calla y vuelve a escuchar
    var s = vivo; if (!s) return;
    s.gen++; s.hablando = false;
    if (s.audio) { try { s.audio.pause(); } catch (_) { /* nada */ } s.audio = null; }
    orbe(null); subtitulo("", ""); escuchar();
  }

  function apagar() {
    cancelarDormir();
    vigia("reanudar");   // el micrófono vuelve a ser del wake word
    var s = vivo; vivo = null;
    if (s) {
      s.gen++;
      if (s.reco) { try { s.reco.onend = null; s.reco.stop(); } catch (_) { /* nada */ } }
      apagarVAD(s);
      if (s.flujo) { s.flujo.getTracks().forEach(function (t) { t.stop(); }); s.flujo = null; }
      if (s.ac) { try { s.ac.close(); } catch (_) { /* nada */ } s.ac = null; }
      if (s.audio) { try { s.audio.pause(); } catch (_) { /* nada */ } }
      if (s.bloqueo) { try { s.bloqueo.release(); } catch (_) { /* nada */ } }
    }
    document.body.classList.remove("en-voz");
    vozPantalla.hidden = true;
    btn.classList.remove("activo"); btn.setAttribute("aria-pressed", "false"); form.classList.remove("en-vivo");
    nivelEl.hidden = true;
    orbe(null); subtitulo("", ""); estado(null);
    // el WebView en horizontal no repinta solo al sacar una capa fija a pantalla completa (queda una
    // franja negra): forzar el reflow y avisar del tamaño nuevo
    void document.body.offsetHeight;
    try { window.dispatchEvent(new Event("resize")); } catch (_) { /* nada */ }
  }

  function prender() {
    diag("PRENDER " + INST + (vivo ? " repetido" : ""));   // diagnóstico: dos prendidas = dos voces
    if (vivo) { tocarDormir(); return; }   // ya está en modo voz: no saludar ni abrir un segundo micrófono
    vigia("pausar");   // el wake word suelta el micrófono mientras se habla con Astra
    pantalla("despertar");   // devuelve el tiempo de apagado normal si venía dormido
    vivo = { modo: puedeGrabar ? "whisper" : "navegador", reco: null, gen: 0, audio: null, hablando: false, pensando: false, usuarioHablando: false, ultimo: "", bloqueo: null, vistos: {}, dicho: "", cuando: Date.now(), flujo: null, ac: null, an: null, buf: null, grab: null, timerVAD: null, escucha: 0, ultimoToque: Date.now(), tPrender: Date.now(), sinRed: false, redFallos: 0, micFallos: 0, reaperturas: 0 };
    tocarDormir();
    var w = window.innerWidth || (typeof innerWidth !== "undefined" ? innerWidth : 0);
    var h = window.innerHeight || (typeof innerHeight !== "undefined" ? innerHeight : 0);
    var tam = Math.max(180, Math.round(Math.min(h * 0.6, w * 0.45)));
    var cont = orbeCont || (vozPantalla && vozPantalla.children && vozPantalla.children[0]);
    if (cont && tam !== TAM) {   // sólo si cambió el tamaño (rotar): recrear el orbe en cada prendida lo hace parpadear
      TAM = tam;
      var nuevo = orbeGrande = window.JVOrbe.crear({ tam: TAM });
      if (cont.replaceChildren) cont.replaceChildren(nuevo);
      else { cont.children.length = 0; cont.append(nuevo); }
    }
    var este = vivo;
    hayWhisper().then(function (w) { if (vivo === este && !w && !Reconocer) { J.toast("Este navegador no puede escuchar."); apagar(); } });
    document.body.classList.add("en-voz");
    vozPantalla.hidden = false;
    btn.classList.add("activo"); btn.setAttribute("aria-pressed", "true"); form.classList.add("en-vivo");
    try {
      if (navigator.wakeLock) navigator.wakeLock.request("screen").then(function (b) { if (vivo) vivo.bloqueo = b; else b.release(); }, function () { /* sin bloqueo */ });
    } catch (_) { /* sin bloqueo */ }
    // el micrófono se abre mientras suena el saludo: el WebView tarda ~2 s en entregar audio y así no se suman a la espera de escuchar
    if (puedeGrabar && modoWhisper !== false) flujoDe(este).catch(function () { /* se reintenta al empezar a escuchar */ });
    hablar("Escucho, señor.", function () { escuchar(); });   // el primer sonido sale del toque: desbloquea el audio en iOS y Android
  }

  // sólo el celu en modo voz (?terminal=1): el chat de la PC no abre la pantalla de voz.
  // Con la pantalla apagada no hay que prenderse: el WebView se quedaría con el micrófono y el wake
  // word no escucha (era el "digo astra y no pasa nada"). `visibilityState` no sirve: en el WebView
  // del celu sigue diciendo "visible" con la pantalla apagada, así que se le pregunta al sistema.
  function pantallaPrendida() {
    try {
      if (window.JVCelu && window.JVCelu.interactiva) return !!window.JVCelu.interactiva();
    } catch (_) { /* nada: sin el puente, se usa la visibilidad de la página */ }
    return document.visibilityState !== "hidden";
  }

  function terminal() {
    if (!vivo && pantallaPrendida() && document.body.classList.contains("terminal")) prender();
  }

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") {
      if (vivo) apagar();   // otra app encima: el micrófono vuelve al vigía
    } else {
      terminal();           // al volver a la vista, esta pantalla abre en modo voz
    }
  });

  btn.addEventListener("click", function () {
    if (!vivo) prender();
    else if (vivo.hablando) cortar();
    else apagar();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && vivo) apagar(); });

  // Lo que el CEO termina después (o cualquier mensaje de Astra que llegue mientras se conversa) también se dice en voz alta.
  window.JVConversa = {
    prender: prender,
    apagar: apagar,   // lo llama la app del celu cuando se apaga la pantalla: suelta el micrófono
    /**
     * Lo llama el APK al oír la palabra clave. Si quedó un modo voz viejo (la pantalla se apagó y el
     * JavaScript del WebView no llegó a correr, así que `vivo` nunca se limpió), lo cierra primero:
     * si no, `prender()` vería "ya está en modo voz" y no abriría el micrófono.
     */
    despertar: function () {
      if (vivo) apagar();
      prender();
    },
    alMensaje: function (m) {
      var s = vivo;
      if (!s || !m || m.rol !== "astra" || !m.texto || m.texto === s.ultimo || s.hablando || s.pensando || s.vistos[m.id]) return;
      s.vistos[m.id] = 1;
      if (s.reco) { var viejo = s.reco; s.reco = null; try { viejo.onend = null; viejo.stop(); } catch (_) { /* nada */ } }
      hablar(m.texto.slice(0, 600), function () { escuchar(); });
    },
    escena: escena,
    terminal: terminal,
    dormir: function (ms) {
      if (ms === undefined || ms === null || ms === "") ms = 20000;
      esperaDormir = +ms;
      if (isNaN(esperaDormir) || esperaDormir < 0) esperaDormir = 20000;
      if (vivo) tocarDormir();
      return esperaDormir;
    }
  };
})();
