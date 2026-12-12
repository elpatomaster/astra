/* Vista terminal: Terminal (modo </>) de Code.
   Extraída de app.js (Fase 1.3) sin reescribir: mismos nombres internos. Lo compartido del núcleo viene de JV.nucleo;
   lo de otras vistas se pide por delegadores (se resuelven al llamar, así el orden de carga entre módulos no importa). */
var JV = window.JV, NU = JV.nucleo;
// del núcleo
var $ = NU.$, S = NU.S, api = NU.api, armar = NU.armar, boton = NU.boton, entrar = NU.entrar, h = NU.h, icono = NU.icono, ls = NU.ls;
var origen = NU.origen, poner = NU.poner, textoError = NU.textoError, toast = NU.toast;
// de otras vistas (delegadores)
function accion() { return NU.accion.apply(null, arguments); }
function copiar() { return NU.copiar.apply(null, arguments); }

/* ---------- Terminal (modo </>) ---------- */
// Cada terminal es una sesión tmux de dev en el server (las de pca/pcb entran por ssh). Los iframes quedan vivos al cambiar de pestaña.
function cargarCode() {
  return api("/api/term/lista").then(function (d) { S.term = d; S.termError = null; }).catch(function (e) {
    S.termError = e.codigo === "sin_huella" ? "huella" : textoError(e, "No pude cargar las terminales.");
  }).then(function () { if (S.vista === "code") pintarCode(); });
}
function nuevaTerminal(pc) {
  return api("/api/term/crear", { method: "POST", body: { pc: pc } }).then(function (r) {
    S.termActiva[pc] = r.terminal.id; return cargarCode();
  }).catch(function (e) { toast(textoError(e, "No pude abrir la terminal.")); });
}
function cerrarTerminal(t) {
  return api("/api/term/cerrar", { method: "POST", body: { id: t.id } }).then(function () {
    if (S.termActiva[t.pc] === t.id) delete S.termActiva[t.pc];
    return cargarCode();
  }).catch(function (e) { toast(textoError(e, "No pude cerrar la terminal.")); });
}
/* Barra de la terminal para el celu: el teclado del celu no tiene flechas, Esc ni Ctrl, y xterm no deja seleccionar con el dedo.
   Habla con `window.term` del iframe de ttyd (mismo origen): `input` manda teclas, `paste` pega, `getSelection` copia;
   "Texto" abre la pantalla como texto común, donde el celu selecciona y copia con su menú nativo. */
function termActual() {
  var f = $("#term-marcos").querySelector("iframe:not([hidden])");
  try { return f && f.contentWindow && f.contentWindow.term || null; } catch (_) { return null; }
}
function termTexto(t) {
  var b = t.buffer.active, l = [];
  for (var i = 0; i < b.length; i++) { var x = b.getLine(i); l.push(x ? x.translateToString(true) : ""); }
  while (l.length && !l[l.length - 1]) l.pop();
  return l.join("\n");
}
function termVerTexto(t) {
  var cuerpo = h("pre", { class: "term-txt", tabindex: "0", text: termTexto(t) });
  var capa = h("div", { class: "term-capa" },
    h("div", { class: "term-capa-cab" }, h("span", { class: "grow", text: "Tocá y mantené para seleccionar" }),
      boton("Copiar todo", "ghost", function () { return copiar(cuerpo.textContent).then(function () { toast("Copiado"); }, function () { toast("No se pudo copiar."); }); }),
      boton("Cerrar", "primary", function () { capa.remove(); })), cuerpo);
  $("#v-code").append(capa);
  cuerpo.scrollTop = cuerpo.scrollHeight;
}

/* ---- Teclado de la terminal como en las terminales modernas (2026-11-14) ----
   Se engancha a la `term` (xterm.js) del iframe de ttyd, mismo origen: Ctrl+C copia si hay selección y si no interrumpe; Ctrl+V y
   Ctrl+Shift+V pegan (por el evento `paste` nativo, sin pedir permiso del portapapeles); clic derecho pega; soltar el mouse con
   texto seleccionado copia; pegar varias líneas pide confirmar; F2 pasa de la caja de edición al teclado directo. */
var TERM_HIST = "jv_term_hist";
function esTactil() { return !!(window.matchMedia && (window.matchMedia("(pointer: coarse)").matches || window.matchMedia("(max-width: 700px)").matches)); }
function termModo() { return ls.get("jv_term_modo") || (esTactil() ? "directo" : "caja"); }
function termTeclas() { var v = ls.get("jv_term_teclas"); return v === "1" ? true : v === "0" ? false : esTactil(); }
function termCopiar(f, texto) {   // por el portapapeles del iframe (es el documento que tiene el foco); si no, el viejo execCommand
  var w = f.contentWindow, d = f.contentDocument;
  function viejo() {
    var a = d.createElement("textarea"); a.value = texto; a.style.cssText = "position:fixed;opacity:0"; d.body.appendChild(a); a.select();
    var ok = false; try { ok = d.execCommand("copy"); } catch (_) { } a.remove(); return ok ? Promise.resolve() : Promise.reject(new Error("copiar"));
  }
  return w.navigator.clipboard && w.navigator.clipboard.writeText ? w.navigator.clipboard.writeText(texto).catch(viejo) : viejo();
}
function termPegar(t, texto) {   // varias líneas: confirmar, para que un comando que no es no se ejecute sin querer
  texto = String(texto || "");
  if (!texto) return;
  var lineas = texto.replace(/\r?\n$/, "").split(/\r?\n/).length;
  if (lineas > 1 && !window.confirm("Vas a pegar " + lineas + " líneas en la terminal. ¿Pegar?")) return;
  t.paste(texto); t.focus();
}
function colorApp(nombre, defecto, alfa) {   // el color de la app (variable CSS) en rgb(), que xterm entiende siempre
  var e = document.createElement("span"), v = getComputedStyle(document.documentElement).getPropertyValue(nombre).trim() || defecto;
  e.style.color = v; document.body.appendChild(e);
  var rgb = getComputedStyle(e).color; e.remove();
  return alfa == null ? rgb : rgb.replace(/^rgb\(/, "rgba(").replace(/\)$/, ", " + alfa + ")");
}
function termOpcion(t, k, v) { try { t.options[k] = v; } catch (_) { try { t.setOption(k, v); } catch (__) { } } }
function termAspecto(f, t) {   // colores de la app, tipografía legible, cursor y selección con el acento
  termOpcion(t, "theme", { background: colorApp("--bg", "#232321"), foreground: colorApp("--fg", "#ebe8e1"), cursor: colorApp("--accent", "#8fb0e8"),
    cursorAccent: colorApp("--bg", "#232321"), selectionBackground: colorApp("--accent", "#8fb0e8", 0.38) });
  termOpcion(t, "fontFamily", getComputedStyle(document.documentElement).getPropertyValue("--mono").trim() || "monospace");
  termOpcion(t, "fontSize", esTactil() ? 14 : 15);
  termOpcion(t, "cursorBlink", true);
  try { f.contentDocument.documentElement.style.background = colorApp("--bg", "#232321"); f.contentDocument.body.style.background = colorApp("--bg", "#232321"); } catch (_) { }
  try { f.contentWindow.dispatchEvent(new Event("resize")); } catch (_) { }   // ttyd vuelve a ajustar columnas con el tamaño nuevo
}
function termEnganchar(f) {
  var t; try { t = f.contentWindow && f.contentWindow.term; } catch (_) { return false; }
  if (!t || typeof t.attachCustomKeyEventHandler !== "function") return false;
  if (t.__jv) return true;
  t.__jv = true;
  var doc = f.contentDocument;
  t.attachCustomKeyEventHandler(function (e) {
    if (e.type !== "keydown") return true;
    var k = String(e.key || "").toLowerCase();
    if (e.key === "F2") { e.preventDefault(); termAlternarModo(); return false; }
    if (e.ctrlKey && !e.altKey && !e.metaKey && k === "c") {
      var sel = t.hasSelection && t.hasSelection() ? t.getSelection() : "";
      if (sel) { e.preventDefault(); termCopiar(f, sel).then(function () { toast("Copiado"); }, function () { toast("No se pudo copiar."); }); t.clearSelection(); return false; }
      return !e.shiftKey;   // sin selección: Ctrl+C interrumpe (llega ^C); Ctrl+Shift+C sin selección no hace nada
    }
    if (e.ctrlKey && !e.altKey && !e.metaKey && k === "v") return false;   // el pegado lo hace el evento `paste` nativo (abajo): xterm no manda ^V
    return true;
  });
  doc.addEventListener("paste", function (e) {
    var x = e.clipboardData && e.clipboardData.getData("text");
    e.preventDefault(); e.stopPropagation(); termPegar(t, x);
  }, true);
  doc.addEventListener("contextmenu", function (e) {   // clic derecho pega
    e.preventDefault(); e.stopPropagation();
    var cp = f.contentWindow.navigator.clipboard;
    (cp && cp.readText ? cp.readText() : Promise.reject()).then(function (x) { termPegar(t, x); }, function () { toast("Usá Ctrl+V: el navegador no me dejó leer el portapapeles."); });
  }, true);
  doc.addEventListener("mouseup", function () {   // seleccionar con el mouse copia al soltar (con tmux, Shift+arrastrar)
    setTimeout(function () {
      var sel = t.hasSelection && t.hasSelection() ? t.getSelection() : "";
      if (sel) termCopiar(f, sel).then(function () { toast("Copiado"); }, function () { });
    }, 0);
  });
  try {   // lo que copia tmux (modo copia con el mouse) viaja por OSC 52: se lleva al portapapeles
    t.parser.registerOscHandler(52, function (datos) {
      var m = /^[a-z]*;([A-Za-z0-9+/=]+)$/.exec(datos); if (!m) return true;
      try { var bin = atob(m[1]), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); termCopiar(f, new TextDecoder().decode(u)).then(function () { toast("Copiado"); }, function () { }); } catch (_) { }
      return true;
    });
  } catch (_) { }
  termAspecto(f, t);
  return true;
}
function termCuandoEste(f) {   // ttyd arma la `term` unos instantes después de cargar: se espera hasta 20 s
  var n = 0, iv = setInterval(function () { if (!f.isConnected || termEnganchar(f) || ++n > 66) clearInterval(iv); }, 300);
}
function termAlternarModo() {
  ls.set("jv_term_modo", termModo() === "caja" ? "directo" : "caja");
  pintarCajaTerm(); pintarCode();
  var t = termActual(), c = $("#term-caja-txt");
  if (termModo() === "caja" && c) c.focus(); else if (t) t.focus();
}
function termAlternarTeclas() { ls.set("jv_term_teclas", termTeclas() ? "0" : "1"); pintarCode(); }
// Caja de edición: una línea (crece hasta 4) donde se edita el comando antes de mandarlo. Ctrl+A, Supr, flechas y Ctrl+flechas son del navegador.
var cajaHist = null, cajaPos = -1;
function termHistorial() { try { return JSON.parse(ls.get(TERM_HIST) || "[]"); } catch (_) { return []; } }
function termMandarCaja() {
  var c = $("#term-caja-txt"), t = termActual(); if (!c || !t) return toast("La terminal no está lista.");
  var v = c.value.replace(/\r?\n$/, "");
  if (!v) { t.input("\r", true); return; }
  if (/\n/.test(v)) { if (!window.confirm("Vas a mandar " + v.split("\n").length + " líneas a la terminal. ¿Mandar?")) return; t.paste(v); }
  else t.input(v, true);
  t.input("\r", true);
  var h = termHistorial().filter(function (x) { return x !== v; }); h.push(v); ls.set(TERM_HIST, JSON.stringify(h.slice(-50)));
  c.value = ""; cajaPos = -1; c.style.height = "auto";
}
function terminalPrefill() {   // un comando que la charla no corrió (sudo, editores...): llega escrito en la caja, sin mandar
  var c = $("#term-caja-txt"), v = ""; if (!c) return;
  try { v = sessionStorage.getItem("jv_term_prefill") || ""; if (v) sessionStorage.removeItem("jv_term_prefill"); } catch (_) { }
  if (v) { c.value = v; c.dispatchEvent(new Event("input")); c.focus(); }
}
function pintarCajaTerm() {
  var caja = $("#term-caja");
  setTimeout(terminalPrefill, 0);
  if (caja.firstChild) { caja.hidden = !(S.vista === "code" && !!termActual() && termModo() === "caja") && caja.hidden; return; }
  var c = h("textarea", { id: "term-caja-txt", class: "field", rows: "1", placeholder: "Escribí el comando y Enter. F2: teclado directo", "aria-label": "Comando para la terminal",
    autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
  c.addEventListener("input", function () { c.style.height = "auto"; c.style.height = Math.min(c.scrollHeight, 96) + "px"; });
  c.addEventListener("keydown", function (e) {
    if (e.key === "F2") { e.preventDefault(); termAlternarModo(); return; }
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); termMandarCaja(); return; }
    if (e.ctrlKey && !e.shiftKey && !e.altKey && String(e.key).toLowerCase() === "c" && c.selectionStart === c.selectionEnd) {   // sin selección: interrumpe
      e.preventDefault(); var t = termActual(); if (t) t.input("\x03", true); c.value = ""; return;
    }
    var arriba = e.key === "ArrowUp" && c.value.lastIndexOf("\n", c.selectionStart - 1) < 0 && !e.shiftKey;
    var abajo = e.key === "ArrowDown" && c.value.indexOf("\n", c.selectionEnd) < 0 && !e.shiftKey;
    if (arriba || abajo) {   // ↑ trae los últimos comandos, ↓ vuelve
      var hist = termHistorial(); if (!hist.length) return;
      if (cajaPos < 0) { cajaHist = c.value; cajaPos = hist.length; }
      var n = cajaPos + (arriba ? -1 : 1);
      if (n < 0 || n > hist.length) return;
      e.preventDefault(); cajaPos = n; c.value = n === hist.length ? cajaHist : hist[n]; c.dispatchEvent(new Event("input"));
      c.setSelectionRange(c.value.length, c.value.length);
    }
  });
  caja.append(c, h("button", { class: "btn small primary", type: "button", text: "Enviar", onclick: function () { termMandarCaja(); c.focus(); } }),
    h("button", { class: "btn small ghost", type: "button", text: "Directo", title: "Teclado directo (F2): para htop, vim y programas interactivos", onclick: termAlternarModo }));
  caja.addEventListener("submit", function (e) { e.preventDefault(); });
}
function pintarBarra(on) {
  var barra = $("#term-barra");
  on = on && termTeclas();   // la botonera de teclas táctiles: en PC va oculta (se prende con "Teclas")
  barra.hidden = !on;
  if (!on) { barra.replaceChildren(); return; }
  if (barra.firstChild) return;
  var tecla = function (rotulo, seq, etiqueta) {   // `seq` se manda tal cual; en modo cursor de aplicación las flechas cambian la letra
    var b = h("button", { class: "dia", type: "button", text: rotulo, "aria-label": etiqueta || rotulo });
    b.addEventListener("pointerdown", function (e) { e.preventDefault(); });   // no le saca el foco al teclado
    b.addEventListener("click", function () {
      var t = termActual(); if (!t) return toast("La terminal no está lista.");
      if (typeof seq === "function") return seq(t);
      var app = t.modes && t.modes.applicationCursorKeysMode;
      t.input(app && /^\x1b\[[A-D]$/.test(seq) ? "\x1bO" + seq.slice(2) : seq, true);
      t.focus();
    });
    return b;
  };
  poner(barra, [
    tecla("Esc", "\x1b"), tecla("Tab", "\t"),
    tecla("←", "\x1b[D", "Izquierda"), tecla("→", "\x1b[C", "Derecha"), tecla("↑", "\x1b[A", "Arriba"), tecla("↓", "\x1b[B", "Abajo"),
    tecla("Inicio", "\x1b[H"), tecla("Fin", "\x1b[F"), tecla("Pal←", "\x1bb", "Palabra anterior"), tecla("Pal→", "\x1bf", "Palabra siguiente"),
    tecla("Borrar pal.", "\x17", "Borrar palabra"), tecla("Borrar línea", "\x15"), tecla("Ctrl+C", "\x03"), tecla("Ctrl+D", "\x04"),
    tecla("Pegar", function (t) {
      (navigator.clipboard && navigator.clipboard.readText ? navigator.clipboard.readText() : Promise.reject()).then(function (x) { if (x) termPegar(t, x); },
        function () { toast("El celu no me dejó leer el portapapeles."); });
    }),
    tecla("Copiar", function (t) {
      var x = t.getSelection(); if (!x) return toast("Seleccioná antes, o usá Texto.");
      copiar(x).then(function () { toast("Copiado"); }, function () { toast("No se pudo copiar."); });
    }),
    tecla("Texto", termVerTexto, "Ver la pantalla como texto para seleccionar")]);
}
function pintarCode() {
  var cab = $("#term-cab"), marcos = $("#term-marcos"), d = S.term;
  if (!d) {
    marcos.replaceChildren(); pintarBarra(false);
    poner(cab, S.termError === "huella"
      ? h("div", { class: "vacio" }, h("b", { text: "La terminal pide huella o código" }), "Entre con la huella, o confirme con el código de su autenticador.",
        h("div", null, boton("Usar código del autenticador", "", function () { window.JV.usarCodigo().then(function (v) { if (v) { S.termError = null; pintarCode(); cargarCode(); } }); })))
      : S.termError ? h("div", { class: "vacio" }, h("b", { text: "No pude cargar las terminales" }), S.termError,
        h("div", null, boton("Reintentar", "ghost", function () { S.termError = null; pintarCode(); return cargarCode(); })))
      : h("div", { class: "esqueleto" }));
    return;
  }
  if (!d.pcs.some(function (p) { return p.id === S.termPc; })) S.termPc = d.pcs[0].id;
  var pc = d.pcs.filter(function (p) { return p.id === S.termPc; })[0];
  var mias = d.terminales.filter(function (t) { return t.pc === pc.id; });
  if (!mias.some(function (t) { return t.id === S.termActiva[pc.id]; })) S.termActiva[pc.id] = mias.length ? mias[mias.length - 1].id : null;
  var activa = mias.filter(function (t) { return t.id === S.termActiva[pc.id]; })[0];
  var prendida = pc.estado === "encendida";

  var fila = h("div", { class: "term-grupo", role: "group", "aria-label": "Computadora" }, d.pcs.map(function (p) {
    var punto = p.estado === "encendida" ? "ok" : p.estado === "prendiendo" ? "warn" : "idle";
    return h("button", { class: "dia", type: "button", "aria-current": p.id === pc.id ? "true" : null,
      onclick: function () { S.termPc = p.id; ls.set("jv_term_pc", p.id); pintarCode(); } },
      h("span", { class: "dot " + punto }), p.id);
  }));
  var pestanas = h("div", { class: "term-grupo term-tabs", role: "group", "aria-label": "Terminales de " + pc.id },
    mias.map(function (t) {
      return h("button", { class: "dia", type: "button", "aria-current": activa && t.id === activa.id ? "true" : null, text: "#" + t.id.split("-")[1],
        onclick: function () { S.termActiva[pc.id] = t.id; pintarCode(); } });
    }),
    prendida ? h("button", { class: "dia", type: "button", "aria-label": "Nueva terminal", onclick: function () { nuevaTerminal(pc.id); } }, icono("plus")) : null);
  var herr = activa && prendida ? [
    h("button", { class: "dia", type: "button", id: "term-teclas", "aria-pressed": termTeclas() ? "true" : "false", text: "Teclas", title: "Botonera de teclas (Esc, Tab, flechas, Ctrl+C...)", onclick: termAlternarTeclas }),
    h("button", { class: "dia", type: "button", id: "term-modo", "aria-pressed": termModo() === "caja" ? "true" : "false", text: termModo() === "caja" ? "Caja" : "Directo",
      title: "Caja de edición o teclado directo (F2)", onclick: termAlternarModo })] : [];
  var cerrar = activa ? armar("Cerrar", "¿Cerrar #" + activa.id.split("-")[1] + "?", function () { return cerrarTerminal(activa); }, "ghost") : null;
  var fila1 = h("div", { class: "dias term-fila" }, [fila, activa || prendida ? h("span", { class: "term-sep", "aria-hidden": "true" }) : null, pestanas, h("span", { class: "grow" }), herr, cerrar]);
  var aviso = !prendida
    ? h("div", { class: "vacio" }, h("b", { text: pc.estado === "prendiendo" ? pc.id + " está prendiendo" : pc.id + " está apagada" }),
      pc.estado === "prendiendo" ? "Tarda un minuto." : "Prendela para abrir una terminal.",
      pc.estado === "prendiendo" ? null : h("div", null, boton("Prender", "primary", function () {
        return accion("prender", pc.id).then(cargarCode);
      })))
    : !mias.length ? h("div", { class: "vacio" }, h("b", { text: "Sin terminales en " + pc.id }),
      h("div", null, boton("Nueva terminal", "primary", function () { return nuevaTerminal(pc.id); })))
    : null;
  poner(cab, aviso ? [fila1, aviso] : [fila1]);

  var vivas = d.terminales.map(function (t) { return t.id; });
  Array.prototype.slice.call(marcos.children).forEach(function (f) { if (vivas.indexOf(f.dataset.id) < 0) f.remove(); });
  if (activa && prendida && !marcos.querySelector('[data-id="' + activa.id + '"]')) {
    marcos.append(h("iframe", { "data-id": activa.id, title: "Terminal " + activa.id, allow: "clipboard-read; clipboard-write", src: "/term/?arg=" + d.tag + "&arg=" + encodeURIComponent(activa.id) }));
  }
  Array.prototype.slice.call(marcos.children).forEach(function (f) { f.hidden = !(activa && prendida && f.dataset.id === activa.id); });
  pintarBarra(!!(activa && prendida));
  var caja = $("#term-caja");   // la caja de edición: solo en modo Caja y con una terminal a la vista
  if (!caja.firstChild) pintarCajaTerm();
  caja.hidden = !(activa && prendida && termModo() === "caja");
  var fr = activa && marcos.querySelector('[data-id="' + activa.id + '"]');
  if (fr && !fr.__jvCarga) { fr.__jvCarga = true; fr.addEventListener("load", function () { termCuandoEste(fr); }); termCuandoEste(fr); }
}

// lo que usan el núcleo y otras vistas
Object.assign(NU, {
  cargarCode: cargarCode, pintarCode: pintarCode
});
JV.vistas.registrar({
  id: "terminal", titulo: "Terminal",   // no la monta el router: la pide Code por JV.terminal()
  montar: function (raiz, ctx) { pintarCode(); cargarCode(); },
  desmontar: function () { }
});
