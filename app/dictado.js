/* Dictado por voz (UI-PULIDO): el micrófono del composer del chat y de Code.
   - Con Whisper en el server (GET /api/dictado → whisper): graba con MediaRecorder, muestra la onda en vivo y manda
     el audio a POST /api/dictado, que devuelve el texto ya puntuado (comas, puntos, ¿?, ¡!).
   - Sin Whisper: reconocimiento del navegador (SpeechRecognition) en vivo y `puntuar()` le pone la puntuación:
     preguntas con ¿?, comandos dichos ("coma", "punto", "nueva línea"…) y mayúsculas.
   Un toque empieza y otro termina; mantener apretado graba mientras está apretado (soltar termina). Esc cancela.
   En la PC, Alt+M. El texto queda en el cuadro para revisarlo: no se manda solo.
   La parte pura (puntuar, unir) es UMD: app_dev/test_dictado.js la prueba con Node. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JVDictadoTexto = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  var COMANDOS = [   // lo dicho -> el signo (el orden importa: "punto y coma" antes que "punto" y "coma")
    [/\s*\b(?:punto y aparte|punto aparte|nueva l[ií]nea|nuevo p[aá]rrafo)\b[,.]?\s*/gi, ".\n"],
    [/\s*\bpuntos suspensivos\b\s*/gi, "… "],
    [/\s*\bpunto y coma\b\s*/gi, "; "],
    [/\s*\bdos puntos\b\s*/gi, ": "],
    [/\s*\b(?:signo de (?:pregunta|interrogaci[oó]n)|cerrar? (?:la )?pregunta)\b\s*/gi, "? "],
    [/\s*\b(?:abr(?:ir|e) (?:la )?pregunta)\b\s*/gi, " ¿"],
    [/\s*\b(?:signo de exclamaci[oó]n|cerrar? (?:la )?exclamaci[oó]n)\b\s*/gi, "! "],
    [/\s*\bcoma\b\s*/gi, ", "]
  ];
  // "punto" es comando salvo que sea el sustantivo: "el punto de…", "un punto", "a punto de"…
  var PUNTO = /(^|\s)(\S+)\s+punto\b(?!\s+(?:de|del|que|en|final|medio|com|y coma|y aparte|aparte|suspensivos)\b)\s*/gi;
  var NO_ANTES_DE_PUNTO = /^(el|un|ese|este|aquel|al|del|buen|mal|cada|mi|tu|su|qu[eé]|a|otro|primer|segundo|ese|ning[uú]n|alg[uú]n)$/i;
  // (?!\p{L}) en vez de \b: en JS \b no corta después de una vocal con tilde ("qué tengo" no matcheaba)
  var INTERROGATIVAS = /^(qu[eé]|c[oó]mo|cu[aá]ndo|d[oó]nde|ad[oó]nde|qui[eé]n(?:es)?|cu[aá]l(?:es)?|cu[aá]nt[oa]s?|por ?qu[eé])(?!\p{L})/iu;
  var CON_TILDE = /^(qué|cómo|cuándo|dónde|adónde|quién(?:es)?|cuál(?:es)?|cuánt[oa]s?|por qué)(?!\p{L})/iu;
  // un "que/como/cuando/donde" sin tilde abre pregunta si sigue algo que solo se pregunta
  var SIN_TILDE_PREGUNTA = /^(que|como|cuando|donde|cual|cuanto|quien|por que)\s+(hora|tal|onda|anda|and[aá]s|est[aá]s?|va|vas|ten[eé]s|tengo|hay|hago|hac[eé]s|hace|pod[eé]s|puedo|es|son|ser[aá]|fue|quer[eé]s|dijo|dec[ií]s|pas[oó]|pasa|sale|cuesta|te va|le va|se llama|se hace)(?!\p{L})/iu;
  var ABRE_SI_NO = /^(pod[eé]s|podr[ií]as|puedes|me pod[eé]s|me pas[aá]s|me dec[ií]s|me ayud[aá]s|me record[aá]s|sab[eé]s|ten[eé]s|tienes|quer[eé]s|quieres|vas a|te parece|es verdad|viste|hiciste|hay(?= (?!que ))|habr[aá]|ser[aá]|est[aá] bien|anda|funciona|llegaste|terminaste)(?!\p{L})/iu;
  var COLA = /,?\s+(verdad|cierto|no es cierto|no)$/i;   // "…mañana, ¿verdad?"

  var NOMBRES = [[/\bastra\b/gi, "Astra"], [/\bclaude\b/gi, "Claude"], [/\bopencode\b/gi, "opencode"], [/\bpc ?(uno|dos|1|2)\b/gi, function (_, n) { return "pc" + ({ uno: "1", dos: "2" }[n.toLowerCase()] || n); }]];
  function mayuscula(s) { return s.replace(/^(\s*[¿¡"«(]*)(\p{Ll})/u, function (_, a, b) { return a + b.toUpperCase(); }); }

  function esPregunta(oracion) {
    var t = oracion.trim();
    return CON_TILDE.test(t) || SIN_TILDE_PREGUNTA.test(t) || ABRE_SI_NO.test(t);
  }
  function tildar(t) {   // "que hora es" → "qué hora es" (solo la palabra que abre la pregunta)
    var m = { que: "qué", como: "cómo", cuando: "cuándo", donde: "dónde", adonde: "adónde", quien: "quién", quienes: "quiénes", cual: "cuál", cuales: "cuáles", cuanto: "cuánto", cuanta: "cuánta", cuantos: "cuántos", cuantas: "cuántas" };
    return t.replace(/^(por que|\S+)/i, function (p) {
      if (/^por que$/i.test(p)) return p.slice(0, 4) + "qué";
      var low = p.toLowerCase();
      return m[low] ? (p[0] === p[0].toUpperCase() ? m[low][0].toUpperCase() + m[low].slice(1) : m[low]) : p;
    });
  }

  // Una oración (lo que se dijo entre dos pausas, o lo que separaron los comandos): mayúscula y su cierre.
  function cerrar(oracion, fin) {
    var t = oracion.replace(/\s+/g, " ").trim();
    if (!t) return "";
    var yaCierra = /[.?!…:;]$/.test(t);
    if (!yaCierra || fin === "?") {
      if (!/^[¿¡]/.test(t) && (fin === "?" || (!yaCierra && esPregunta(t)))) {
        t = t.replace(/[.?]$/, "");
        if (SIN_TILDE_PREGUNTA.test(t) || INTERROGATIVAS.test(t)) t = tildar(t);
        t = "¿" + mayuscula(t) + "?";
      } else if (!yaCierra && COLA.test(t) && t.split(" ").length >= 4 && !/\bque no$/i.test(t)) {
        t = t.replace(COLA, function (_, w) { return ", ¿" + w.toLowerCase() + "?"; });
      } else if (!yaCierra) t += ".";
    }
    return mayuscula(t);
  }

  // Texto crudo del reconocimiento (sin puntuación) → texto puntuado.
  function puntuar(crudo) {
    var t = " " + String(crudo || "").replace(/\s+/g, " ").trim() + " ";
    if (!t.trim()) return "";
    NOMBRES.forEach(function (n) { t = t.replace(n[0], n[1]); });
    t = t.replace(PUNTO, function (todo, a, previa) { return NO_ANTES_DE_PUNTO.test(previa) ? todo : a + previa + ". "; });
    COMANDOS.forEach(function (c) { t = t.replace(c[0], c[1]); });
    // partir en oraciones por los signos que quedaron y cerrar cada una
    var partes = t.split(/([.?!…]+\s*|\n)/), salida = "", actual = "";
    for (var i = 0; i < partes.length; i++) {
      var p = partes[i];
      if (/^([.?!…]+\s*|\n)$/.test(p)) {
        var signo = p.trim().charAt(0);
        if (actual.trim()) salida += cerrar(actual.trim() + (signo === "?" ? "" : signo), signo === "?" ? "?" : null) + (p.indexOf("\n") >= 0 ? "\n" : " ");
        else if (p.indexOf("\n") >= 0) salida = salida.replace(/\s+$/, "") + "\n";
        actual = "";
      } else actual += p;
    }
    if (actual.trim()) salida += cerrar(actual);
    return salida.replace(/ +([,;:.?!…])/g, "$1").replace(/¿ +/g, "¿").replace(/[ \t]+\n/g, "\n").replace(/\n /g, "\n").replace(/ {2,}/g, " ").trim();
  }

  // Pegar lo dictado en lo que ya había escrito: espacio de por medio y mayúscula solo si arranca oración.
  function unir(previo, nuevo) {
    var a = String(previo || ""), b = String(nuevo || "").trim();
    if (!b) return a;
    if (!a.trim()) return b;
    var abre = /[.?!…\n]\s*$/.test(a);
    if (!abre && /^\p{Lu}\p{Ll}/u.test(b) && !/^(Astra|Claude|PC|Física|Matemática)\b/.test(b)) b = b.charAt(0).toLowerCase() + b.slice(1);
    if (abre) b = mayuscula(b);
    return a.replace(/\s+$/, "") + (/\n$/.test(a) ? "\n" : " ") + b;
  }
  // Lo que suelta SpeechRecognition: en Android cada resultado parcial trae la frase entera (y a veces se repite), así que
  // sumarlos da "¿Cómo estás? ¿Cómo estás? ¿Cómo estás?". Parciales: solo vale el último. Finales: sin repetir al anterior.
  function leerResultados(e, partes) {
    var prov = "";
    for (var i = e.resultIndex; i < e.results.length; i++) {
      var t = (e.results[i][0].transcript || "").trim();
      if (!t) continue;
      if (e.results[i].isFinal) {
        var ult = partes.length ? partes[partes.length - 1].trim() : "";
        if (t === ult || (ult && ult.indexOf(t) === 0)) continue;
        if (ult && t.indexOf(ult) === 0) partes[partes.length - 1] = t; else partes.push(t);
      } else prov = t;
    }
    return prov;
  }

  return { puntuar: puntuar, unir: unir, esPregunta: esPregunta, leerResultados: leerResultados };
});

(function () {
  "use strict";
  if (typeof window === "undefined" || !window.JV || !window.JVDictadoTexto) return;
  var J = window.JV, h = J.h, T = window.JVDictadoTexto;
  var Reconocer = window.SpeechRecognition || window.webkitSpeechRecognition;
  var puedeGrabar = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  var modo = null;            // "whisper" | "navegador" | "" (no hay cómo dictar), se decide la primera vez
  var MAX_SEG = 180;
  var activo = null;          // el dictado en curso (uno a la vez en toda la app)
  var tactil = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;

  function decidirModo() {
    if (modo !== null) return Promise.resolve(modo);
    var fallback = function () { modo = Reconocer ? "navegador" : ""; return modo; };
    if (!puedeGrabar) return Promise.resolve(fallback());
    return J.api("/api/dictado").then(function (r) { modo = r && r.whisper ? "whisper" : fallback(); return modo; }, function () { return fallback(); });
  }
  function icono(id) { return J.icono(id); }
  function mmss(s) { s = Math.floor(s); return Math.floor(s / 60) + ":" + ("0" + s % 60).slice(-2); }
  function vibrar(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) { /* sin vibración */ } }

  // Engancha el micrófono a un composer: `form` (el .composer), su `textarea` y el botón de enviar (va antes).
  function conectar(form, txt, enviar) {
    if (!form || form.dataset.dictado) return;
    form.dataset.dictado = "1";
    var btn = h("button", { class: "icon-btn dict-btn", type: "button", "aria-label": "Dictar", title: "Dictar (Alt+M) · mantené apretado para hablar" }, icono("mic"));
    form.insertBefore(btn, enviar);
    var barra = null;
    decidirModo().then(function (m) { if (!m) btn.hidden = true; });

    function pintarBarra(sesion) {
      if (barra) barra.remove();
      var onda = h("canvas", { class: "dict-onda", "aria-hidden": "true" });
      var vivo = h("span", { class: "dict-vivo" });
      var reloj = h("span", { class: "dict-reloj", text: "0:00" });
      var cancelar = h("button", { class: "icon-btn dict-x", type: "button", "aria-label": "Cancelar el dictado", title: "Cancelar (Esc)", onclick: function () {
        if (sesion.ctl) { sesion.ctl.abort(); sesion.ctl = null; restaurar(sesion); return; }   // ya transcribiendo: se descarta
        terminar(sesion, false);
      } }, icono("x"));
      var conPrevia = sesion.modo === "whisper" && !!Reconocer;   // Whisper da el texto final; el reconocimiento del navegador, la vista previa gris en vivo
      barra = h("div", { class: "dict-barra" + (conPrevia ? " con-previa" : ""), role: "status", "aria-live": "off" }, cancelar,
        h("span", { class: "dict-punto", "aria-hidden": "true" }), sesion.modo === "whisper" ? onda : null, sesion.modo !== "whisper" || conPrevia ? vivo : null, reloj);
      form.insertBefore(barra, txt);
      sesion.onda = onda; sesion.vivo = vivo; sesion.reloj = reloj;
    }

    function empezar(empujar) {
      if (activo) return;
      decidirModo().then(function (m) {
        if (!m) { J.toast("Este navegador no puede dictar."); return; }
        var sesion = { modo: m, form: form, txt: txt, btn: btn, t0: performance.now(), empujar: !!empujar, partes: [], provisorio: "" };
        activo = sesion;
        form.classList.add("dictando");
        btn.classList.add("grabando"); btn.setAttribute("aria-label", "Terminar el dictado"); btn.replaceChildren(icono("stop"));
        pintarBarra(sesion);
        vibrar(12);
        if (m === "whisper") previaVivo(sesion);
        (m === "whisper" ? grabarAudio(sesion) : reconocerVivo(sesion)).catch(function (e) {
          J.toast(e && (e.name === "NotAllowedError" || e.name === "SecurityError" || e.error === "not-allowed")
            ? "Sin permiso para el micrófono: activalo en los ajustes del sitio." : "No pude usar el micrófono.");
          terminar(sesion, false, true);
        });
        sesion.tic = setInterval(function () {
          var s = (performance.now() - sesion.t0) / 1000;
          if (sesion.reloj) sesion.reloj.textContent = mmss(s);
          if (s >= MAX_SEG) { J.toast("Llegaste a los 3 minutos: corto acá."); terminar(sesion, true); }
        }, 250);
      });
    }

    // Whisper: MediaRecorder + la onda del volumen real (AnalyserNode). Al terminar se manda el audio entero.
    function grabarAudio(sesion) {
      return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (flujo) {
        if (activo !== sesion) { flujo.getTracks().forEach(function (t) { t.stop(); }); return; }
        sesion.flujo = flujo;
        var tipo = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].filter(function (t) { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t); })[0] || "";
        var rec = sesion.rec = new MediaRecorder(flujo, tipo ? { mimeType: tipo, audioBitsPerSecond: 32000 } : undefined);
        sesion.trozos = [];
        rec.ondataavailable = function (e) { if (e.data && e.data.size) sesion.trozos.push(e.data); };
        rec.start(250);
        try {
          var Ctx = window.AudioContext || window.webkitAudioContext, ac = sesion.ac = new Ctx(), an = ac.createAnalyser();
          an.fftSize = 512; ac.createMediaStreamSource(flujo).connect(an);
          var datos = new Uint8Array(an.fftSize), niveles = [];
          (function cuadro() {
            if (activo !== sesion || !sesion.onda) return;
            an.getByteTimeDomainData(datos);
            var suma = 0; for (var i = 0; i < datos.length; i++) { var v = (datos[i] - 128) / 128; suma += v * v; }
            var nivel = Math.min(1, Math.sqrt(suma / datos.length) * 4.2);
            niveles.push(nivel);
            dibujarOnda(sesion.onda, niveles);
            sesion.form.style.setProperty("--nivel", nivel.toFixed(3));
            sesion.raf = requestAnimationFrame(cuadro);
          })();
        } catch (_) { /* sin onda: igual graba */ }
      });
    }
    function dibujarOnda(c, niveles) {
      var dpr = window.devicePixelRatio || 1, w = c.clientWidth, alto = c.clientHeight;
      if (!w) return;
      if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(alto * dpr); }
      var g = c.getContext("2d"), paso = 4, n = Math.floor(w / paso), color = getComputedStyle(c).color;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, alto); g.fillStyle = color;
      var desde = Math.max(0, niveles.length - n);
      for (var i = desde; i < niveles.length; i++) {
        var x = w - (niveles.length - i) * paso, bar = Math.max(2, niveles[i] * (alto - 4));
        g.globalAlpha = 0.45 + 0.55 * ((i - desde) / Math.max(1, n));
        g.fillRect(x, (alto - bar) / 2, 2, bar);
      }
      g.globalAlpha = 1;
    }

    // Lo que se ve en gris mientras se habla: cada oración ya cerrada con su puntuación y la que está diciendo ahora,
    // puntuada de nuevo en cada resultado (el "¿…?" aparece o se va según cómo suena la frase). Sin punto final: aún no terminó.
    function textoVivo(sesion) {
      var cerrado = sesion.partes.map(T.puntuar).join(" ");
      var prov = sesion.provisorio ? T.puntuar(sesion.provisorio).replace(/\.\s*$/, "") : "";
      return (cerrado + (cerrado && prov ? " " : "") + prov).trim();
    }
    function verVivo(sesion) {
      if (!sesion.vivo) return;
      sesion.vivo.textContent = textoVivo(sesion) || "Escuchando…";
      sesion.vivo.scrollTop = sesion.vivo.scrollHeight;
    }
    // Con Whisper, el reconocimiento del navegador corre aparte solo para la vista previa: si falla (otro uso del micrófono, sin soporte),
    // queda la onda y el texto final de Whisper de todos modos.
    function previaVivo(sesion) {
      if (!Reconocer || sesion.reco) return;
      try {
        var r = sesion.reco = new Reconocer();
        r.lang = "es-AR"; r.continuous = true; r.interimResults = true;
        r.onresult = function (e) {
          sesion.provisorio = T.leerResultados(e, sesion.partes);
          verVivo(sesion);
        };
        r.onerror = function () { /* la vista previa es un extra */ };
        r.onend = function () { if (activo === sesion && !sesion.cerrando) { try { r.start(); } catch (_) { /* sin previa */ } } };
        r.start();
        if (sesion.vivo) sesion.vivo.textContent = "Escuchando…";
      } catch (_) { sesion.reco = null; }
    }

    // Sin Whisper: el reconocimiento del navegador, en vivo. Cada resultado final es una oración (hubo una pausa).
    function reconocerVivo(sesion) {
      return new Promise(function (ok, mal) {
        var r = sesion.reco = new Reconocer();
        r.lang = "es-AR"; r.continuous = true; r.interimResults = true;
        r.onresult = function (e) {
          sesion.provisorio = T.leerResultados(e, sesion.partes);
          verVivo(sesion);
        };
        r.onerror = function (e) { if (e.error === "not-allowed" || e.error === "service-not-allowed") mal(e); else if (e.error !== "no-speech" && e.error !== "aborted") J.toast("El dictado se cortó (" + e.error + ")."); };
        r.onend = function () { if (activo === sesion && !sesion.cerrando) { try { r.start(); } catch (_) { terminar(sesion, true); } } };   // Chrome corta solo a los ~60 s de silencio: se retoma
        try { r.start(); sesion.vivo.textContent = "Escuchando…"; ok(); } catch (err) { mal(err); }
      });
    }

    function soltarRecursos(sesion) {
      clearInterval(sesion.tic); cancelAnimationFrame(sesion.raf);
      if (sesion.modo === "whisper" && sesion.reco) { try { sesion.reco.onend = null; sesion.reco.stop(); } catch (_) { /* ya parado */ } }
      if (sesion.flujo) sesion.flujo.getTracks().forEach(function (t) { t.stop(); });
      if (sesion.ac) sesion.ac.close().catch(function () { });
      sesion.form.style.removeProperty("--nivel");
    }
    function restaurar(sesion) {
      sesion.form.classList.remove("dictando", "transcribiendo");
      sesion.btn.classList.remove("grabando"); sesion.btn.setAttribute("aria-label", "Dictar"); sesion.btn.replaceChildren(icono("mic"));
      if (barra) { barra.remove(); barra = null; }
      if (activo === sesion) activo = null;
    }
    function poner(texto) {
      if (!texto) return;
      var t = sesion_txt(), ini = t.selectionStart, fin = t.selectionEnd, v = t.value;
      var conCursor = typeof ini === "number" && document.activeElement === t && ini !== v.length;
      if (conCursor) t.value = T.unir(v.slice(0, ini), texto) + (v.slice(fin) ? " " + v.slice(fin).replace(/^\s+/, "") : "");
      else t.value = T.unir(v, texto);
      t.dispatchEvent(new Event("input"));
      if (!tactil) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
    }
    function sesion_txt() { return txt; }

    // guardar: true pone lo dictado en el cuadro; false lo descarta (cancelar).
    function terminar(sesion, guardar, sinAviso) {
      if (!sesion || sesion.cerrando) return;
      sesion.cerrando = true;
      vibrar(guardar ? 8 : [6, 40, 6]);
      if (sesion.modo === "navegador") {
        try { sesion.reco && sesion.reco.stop(); } catch (_) { /* ya parado */ }
        soltarRecursos(sesion);
        var dicho = sesion.partes.concat(sesion.provisorio ? [sesion.provisorio] : []).map(T.puntuar).join(" ");
        restaurar(sesion);
        if (guardar) { if (dicho.trim()) poner(dicho); else if (!sinAviso) J.toast("No escuché nada."); }
        return;
      }
      var rec = sesion.rec;
      var listo = function () {
        soltarRecursos(sesion);
        if (!guardar) { restaurar(sesion); return; }
        var blob = new Blob(sesion.trozos || [], { type: (rec && rec.mimeType) || "audio/webm" });
        if (!blob.size || (performance.now() - sesion.t0) < 450) { restaurar(sesion); if (!sinAviso) J.toast("Mantené apretado o tocá dos veces para dictar."); return; }
        sesion.form.classList.add("transcribiendo");
        if (sesion.reloj) sesion.reloj.textContent = "";
        if (barra) { var e = barra.querySelector(".dict-onda"); if (e) e.replaceWith(h("span", { class: "dict-vivo dict-pensando", text: "Transcribiendo…" })); }
        var ctl = sesion.ctl = new AbortController();
        J.api("/api/dictado", { method: "POST", body: blob, signal: ctl.signal }).then(function (r) {
          if (sesion.ctl !== ctl) return;   // se canceló con la ✕
          sesion.ctl = null;
          restaurar(sesion);
          if (r && r.texto) poner(r.texto); else J.toast("No escuché nada.");
        }, function (err) {
          if (sesion.ctl !== ctl) return;
          sesion.ctl = null;
          restaurar(sesion);
          if (err && err.status === 503) modo = Reconocer ? "navegador" : "";   // el server no tiene Whisper: la próxima, el navegador
          J.toast(J.textoError(err, "No pude transcribir el audio."));
        });
      };
      if (rec && rec.state !== "inactive") { rec.onstop = listo; try { rec.stop(); } catch (_) { listo(); } }
      else listo();
    }

    // Toque: alterna. Mantener (> 350 ms): graba mientras está apretado.
    var apretado = 0, empezoAca = false;
    btn.addEventListener("pointerdown", function (e) {
      if (e.button) return;
      try { btn.setPointerCapture(e.pointerId); } catch (_) { /* sin captura */ }   // soltar cuenta aunque el dedo se corra
      empezoAca = !activo;
      apretado = performance.now();
      if (empezoAca) empezar(true);
    });
    btn.addEventListener("pointerup", function () {
      var largo = performance.now() - apretado > 350;
      if (!activo || activo.form !== form) return;
      if (empezoAca && largo) terminar(activo, true);             // soltó después de hablar con el botón apretado
      else if (!empezoAca) terminar(activo, true);               // segundo toque: termina
      else activo.empujar = false;                                // toque corto: sigue grabando hasta el próximo toque
    });
    btn.addEventListener("click", function (e) { e.preventDefault(); });
    btn.addEventListener("contextmenu", function (e) { e.preventDefault(); });   // mantener apretado en el celu no abre el menú
    btn.addEventListener("keydown", function (e) {   // teclado: Enter/Espacio alternan
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      if (activo) terminar(activo, true); else empezar(false);
    });
    form.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && activo && activo.form === form) { e.preventDefault(); e.stopPropagation(); terminar(activo, false); }
    });
    form._dictar = function () { if (activo) terminar(activo, activo.form === form); else empezar(false); };
  }

  // Alt+M: dicta en el composer que se vea (el del chat o el de Code).
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && activo) { e.preventDefault(); activo.form.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: false })); return; }
    if (!e.altKey || e.ctrlKey || e.metaKey || (e.key !== "m" && e.key !== "M" && e.code !== "KeyM")) return;
    var forms = Array.prototype.slice.call(document.querySelectorAll("form.composer[data-dictado]")).filter(function (f) { return f.offsetParent && !f.hidden; });
    if (!forms.length) return;
    e.preventDefault();
    forms[0]._dictar();
  });

  window.JVDictado = { conectar: conectar };
  var form = document.getElementById("composer");
  if (form) conectar(form, document.getElementById("msg"), document.getElementById("btn-send"));
})();
