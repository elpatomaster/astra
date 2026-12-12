/* Vista cuentas: la ventanilla de login del dueño.
   La captura es el control: se pide una sola vez por vuelta (nunca dos a la vez), solo con la vista montada y la
   pestaña visible, y cada toque se manda normalizado contra el rect real de la imagen. El texto de "Enviar texto"
   no se guarda en ningún lado (ni localStorage, ni la URL, ni la consola): el campo se vacía antes de mandarlo. */
import { marco, tarjeta, columnas, vacioNodo } from "./lista.js";
import { h, icono } from "../comp/dom.js";
import { chip } from "../comp/componentes.js";
import * as mover from "../movimiento.js";

var JV = window.JV, NU = JV.nucleo;
var $ = NU.$, S = NU.S, api = NU.api, armar = NU.armar, textoError = NU.textoError, toast = NU.toast;

var ESPERA = 800;   // ms entre captura y captura (la siguiente se pide recién cuando llegó la anterior)
var CU = { id: "", servicio: "", cuenta: "", vivo: false, gen: 0, lazo: null, img: null, pantalla: null, ratio: "", fallos: 0, marca: null, m: null, campo: null };

function limitar(v, a, b) { return v < a ? a : v > b ? b : v; }
function nombreServicio(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }
function hace(ts) {   // hora relativa corta para los pedidos
  var t = typeof ts === "number" ? (ts > 1e12 ? ts : ts * 1000) : Date.parse(ts);
  if (!t) return "";
  var s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return "hace un momento";
  var m = Math.round(s / 60); if (m < 60) return "hace " + m + " min";
  var hh = Math.round(m / 60); if (hh < 24) return "hace " + hh + " h";
  var d = Math.round(hh / 24); return d === 1 ? "ayer" : "hace " + d + " días";
}

/* ---------- el lazo de la captura ---------- */
function alVolver() { if (CU.vivo && !document.hidden && !CU.lazo && CU.pantalla) pedirPantalla(); }
function alRedimensionar() {   // el teclado del celu achica el viewport: el campo enfocado no se puede quedar abajo
  if (CU.campo && document.activeElement === CU.campo) CU.campo.scrollIntoView({ block: "center" });
}

function pedirPantalla() {
  CU.lazo = null;
  if (!CU.vivo || document.hidden || !CU.pantalla || !CU.pantalla.isConnected) return;
  var pre = new Image(), hecho = false, gen = CU.gen;
  function fin(ok) {
    if (hecho) return; hecho = true;
    if (gen !== CU.gen || !CU.vivo) return;   // un re-montaje durante la carga: esta vuelta ya no vale
    if (ok && pre.naturalWidth > 1) {
      CU.fallos = 0;
      if (!CU.ratio) {   // el alto real varía: la proporción sale de la imagen, no de un número fijo
        CU.ratio = pre.naturalWidth + " / " + pre.naturalHeight;
        CU.pantalla.style.setProperty("aspect-ratio", CU.ratio);
      }
      pre.className = "cu-img";
      pre.alt = "Pantalla de " + CU.servicio;
      pre.setAttribute("draggable", "false");
      pre.addEventListener("click", tocar);
      if (CU.img && CU.img.parentNode === CU.pantalla) CU.img.replaceWith(pre);
      else CU.pantalla.prepend(pre);
      CU.img = pre;
    } else if (++CU.fallos >= 3) {
      CU.vivo = false;
      if (CU.m) CU.m.error({ texto: "No pude ver la pantalla.", alAccion: function () { montar($("#v-cuentas")); } });
      return;
    }
    CU.lazo = setTimeout(pedirPantalla, ESPERA);
  }
  pre.onload = function () { fin(true); };
  pre.onerror = function () { fin(false); };
  pre.src = "/api/cuentas/pantalla?id=" + encodeURIComponent(CU.id) + "&t=" + Date.now();   // la cookie jv viaja sola
}

function tocar(e) {
  if (!CU.img) return;
  var r = CU.img.getBoundingClientRect();
  if (!r.width || !r.height) return;
  var x = limitar((e.clientX - r.left) / r.width, 0, 1), y = limitar((e.clientY - r.top) / r.height, 0, 1);
  marcar(x, y);
  api("/api/cuentas/tocar", { method: "POST", body: { id: CU.id, x: x, y: y } }).catch(function (err) {
    toast(textoError(err, "No se pudo tocar la pantalla."));
  });
}

function marcar(x, y) {
  if (!CU.pantalla) return;
  if (CU.marca && CU.marca.parentNode) CU.marca.parentNode.removeChild(CU.marca);
  var s = h("span", { class: "cu-marca", "aria-hidden": "true" });
  s.style.setProperty("left", (x * 100) + "%");
  s.style.setProperty("top", (y * 100) + "%");
  CU.pantalla.append(s);
  CU.marca = s;
  mover.aclarar(s);
  setTimeout(function () {
    if (s.parentNode) s.parentNode.removeChild(s);
    if (CU.marca === s) CU.marca = null;
  }, 600);
}

/* ---------- superficie 1: el pedido abierto ---------- */
function botonOjo(campo, clase) {
  var ojo = h("button", { class: "bt bt-vidrio " + (clase || "cu-ojo"), type: "button", "aria-label": "Mostrar el texto", "aria-pressed": "false" }, icono("ojo"));
  function alternar() {
    var ver = campo.type === "password";
    campo.type = ver ? "text" : "password";
    ojo.setAttribute("aria-pressed", String(ver));
    ojo.setAttribute("aria-label", ver ? "Ocultar el texto" : "Mostrar el texto");
    ojo.replaceChildren(icono(ver ? "ojo-tachado" : "ojo"));
  }
  // el pointerdown va antes del blur (que en el celu encoge la vista y corre el botón); el click queda para teclado
  ojo.addEventListener("pointerdown", alternar);
  ojo.addEventListener("click", function (e) { if (e.detail === 0) alternar(); });
  return ojo;
}

function tarjetaTexto(m) {
  var campo = h("input", { class: "field cu-campo", type: "password", autocomplete: "off", autocapitalize: "none", spellcheck: "false", enterkeyhint: "send", "aria-label": "Texto para la sesión" });
  CU.campo = campo;
  var ojo = botonOjo(campo);
  var enviar = h("button", { class: "bt bt-vidrio cu-enviar", type: "button", text: "Enviar texto" });
  enviar.addEventListener("click", function () { mandarTexto(campo, enviar); });
  campo.addEventListener("focus", function () { campo.scrollIntoView({ block: "nearest" }); });
  campo.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); mandarTexto(campo, enviar); } });
  return tarjeta("Escribir", h("div", { class: "cu-pie" }, h("div", { class: "cu-campo-fila" }, campo, ojo), enviar));
}

function mandarTexto(campo, enviar) {
  var texto = campo.value;
  campo.value = "";   // primero se limpia: el texto no queda en el DOM ni viaja a ningún estado
  if (!texto) { campo.focus(); return; }
  enviar.disabled = true;
  api("/api/cuentas/escribir", { method: "POST", body: { id: CU.id, texto: texto } })
    .catch(function (e) { toast(textoError(e, "No se pudo escribir.")); })
    .then(function () { campo.value = ""; enviar.disabled = false; campo.focus(); });
}

/* Instagram entra solo: usuario y contraseña una vez. El <form> real es lo que hace que el gestor de contraseñas
   de Chrome ofrezca los datos guardados; la clave nunca sale del campo hacia otro lado que no sea el POST. */
function tarjetaCredenciales(m, guardada) {
  var usuario = h("input", { class: "field cu-cred-input", name: "username", type: "text", autocomplete: "username", autocapitalize: "none", spellcheck: "false", enterkeyhint: "next" });
  var clave = h("input", { class: "field cu-cred-input", name: "password", type: "password", autocomplete: "current-password", enterkeyhint: "done" });
  var ojo = botonOjo(clave, "cu-ojo-cred");
  var nota = h("p", { class: "cu-cred-nota" });
  var entrar = h("button", { class: "bt bt-primario cu-cred-entrar", type: "submit", text: "Entrar" });
  var form = h("form", { class: "cu-cred", autocomplete: "on", method: "post", action: "#" },
    h("label", { class: "cu-cred-campo" }, h("span", { text: "Usuario o correo" }), usuario),
    h("div", { class: "cu-cred-fila" }, h("label", { class: "cu-cred-campo" }, h("span", { text: "Contraseña" }), clave), ojo),
    entrar,
    nota);
  var olvidar = null;
  function sinDatos() {
    nota.textContent = "Se guarda cifrado en servidor y Astra entra solo cuando la sesión vence.";
    if (olvidar && olvidar.parentNode) olvidar.parentNode.removeChild(olvidar);
    olvidar = null;
  }
  function conDatos() {
    nota.textContent = "Ya hay datos guardados para esta cuenta; mandá otros para reemplazarlos.";
    if (olvidar) return;
    olvidar = armar("Olvidar datos", "Sí, olvidar", function () {
      return api("/api/cuentas/olvidar", { method: "POST", body: { cuenta: CU.cuenta } }).then(function () {
        toast("Datos olvidados."); sinDatos();
      }).catch(function (e) { toast(textoError(e, "No se pudieron olvidar los datos.")); });
    }, "bt-vidrio cu-olvidar");
    form.append(olvidar);
  }
  form.addEventListener("submit", function (e) { e.preventDefault(); enviarCredenciales(usuario, clave, entrar); });
  if (guardada) conDatos(); else sinDatos();
  return tarjeta("Entrar solo", form);
}

function enviarCredenciales(usuario, clave, entrar) {
  var u = usuario.value.trim(), c = clave.value;
  if (!u) { usuario.focus(); return; }
  if (!c) { clave.focus(); return; }
  entrar.disabled = true; entrar.textContent = "Entrando…";
  api("/api/cuentas/credenciales", { method: "POST", body: { id: CU.id, usuario: u, clave: c } }).then(function (r) {
    clave.value = "";   // la contraseña no queda en el DOM
    if (r && r.ok) { sesionLista(); return; }
    entrar.disabled = false; entrar.textContent = "Entrar";
    toast((r && r.texto) || "No pude entrar.");
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();   // cierra el teclado
    setTimeout(function () { if (CU.pantalla) CU.pantalla.scrollIntoView({ block: "center" }); }, 0);   // la captura a la vista
  }).catch(function (e) {
    clave.value = "";
    entrar.disabled = false; entrar.textContent = "Entrar";
    toast(textoError(e, "No se pudo entrar."));
  });
}

/* Extensión de Firefox del dueño (extension_cookies/): la página le pide las cookies por postMessage (mismo origen) y las manda
   con su sesión y CSRF de siempre. Sin extensión la tarjeta no aparece. Las cookies viven solo en variables locales. */
var DOMINIOS_EXT = { instagram: ["instagram.com"], pinterest: ["pinterest.com"] };

function preguntarExt(tipo, extra, respuesta, ms) {
  return new Promise(function (ok) {
    var t = setTimeout(function () { fin(null); }, ms);
    function oir(e) {
      if (e.source !== window || e.origin !== location.origin || !e.data || e.data.tipo !== respuesta) return;
      fin(e.data);
    }
    function fin(d) { clearTimeout(t); window.removeEventListener("message", oir); ok(d); }
    window.addEventListener("message", oir);
    window.postMessage(Object.assign({ tipo: tipo }, extra), location.origin);
  });
}

function tarjetaSesionExt(p) {
  var dominios = DOMINIOS_EXT[p.servicio];
  if (!dominios) return null;
  var boton = h("button", { class: "bt bt-vidrio cu-ext-traer", type: "button", text: "Traer mi sesión de este navegador" });
  var cuerpo = h("div", { class: "cu-ext" },
    h("p", { class: "cu-cred-nota", text: "Entrá a la cuenta en este navegador y tocá acá: Astra copia la sesión. No se guarda ninguna contraseña." }),
    boton);
  var t = tarjeta("Traer mi sesión", cuerpo);
  t.style.display = "none";
  preguntarExt("astra-ext?", {}, "astra-ext", 500).then(function (r) { if (r && r.ok === true) t.style.display = ""; });
  function libre() { boton.disabled = false; boton.textContent = "Traer mi sesión de este navegador"; }
  boton.addEventListener("click", function () {
    boton.disabled = true; boton.textContent = "Trayendo…";
    preguntarExt("astra-cookies?", { dominios: dominios }, "astra-cookies", 8000).then(function (r) {
      var cookies = r && Array.isArray(r.cookies) ? r.cookies : [];
      if (!cookies.length) { libre(); toast("No encontré la sesión en este navegador: entrá primero a la cuenta."); return; }
      return api("/api/cuentas/cookies", { method: "POST", body: { id: CU.id, cookies: cookies } }).then(function (rr) {
        cookies = null;
        if (rr && rr.ok) { sesionLista(); return; }
        libre(); toast((rr && rr.texto) || "No pude cargar la sesión.");
      });
    }).catch(function (e) { libre(); toast(textoError(e, "No pude cargar la sesión.")); });
  });
  return t;
}

function tarjetaTeclas() {
  var fila = h("div", { class: "cv-chips cu-teclas" });
  [["Enter", "Enter"], ["Borrar", "Backspace"], ["Tab", "Tab"]].forEach(function (t) {
    var b = h("button", { class: "bt bt-vidrio", type: "button", text: t[0] });
    b.addEventListener("click", function () {
      api("/api/cuentas/tecla", { method: "POST", body: { id: CU.id, tecla: t[1] } }).catch(function (e) { toast(textoError(e, "No se pudo mandar la tecla.")); });
    });
    fila.append(b);
  });
  return tarjeta("Teclas", fila);
}

function botonCerrar() {
  return armar("Cerrar sin entrar", "Sí, cerrar", function () {
    return api("/api/cuentas/cerrar", { method: "POST", body: { id: CU.id } }).then(function () {
      CU.vivo = false; clearTimeout(CU.lazo); toast("Sesión cerrada."); location.hash = "#cuentas";
    }).catch(function (e) { toast(textoError(e, "No se pudo cerrar.")); });
  }, "bt-vidrio cu-cerrar");
}

function sesionLista() {
  CU.vivo = false; clearTimeout(CU.lazo); toast("Listo, sesión conectada."); location.hash = "#cuentas";
}

function tarjetaTerminar(m) {
  var aviso = h("p", { class: "cu-aviso", role: "status" });
  aviso.hidden = true;
  var listo = h("button", { class: "bt bt-primario bt-grande cu-listo", type: "button", text: "Listo, ya entré" });
  listo.addEventListener("click", function () {
    aviso.hidden = true; listo.disabled = true;
    api("/api/cuentas/listo", { method: "POST", body: { id: CU.id } }).then(function (r) {
      if (r && r.ok) { sesionLista(); return; }
      aviso.textContent = (r && r.texto) || "Todavía no hay sesión.";
      aviso.hidden = false; listo.disabled = false;
    }).catch(function (e) {
      aviso.textContent = textoError(e, "No se pudo comprobar la sesión.");
      aviso.hidden = false; listo.disabled = false;
    });
  });
  return tarjeta("Terminar", h("div", { class: "cu-terminar" }, aviso, listo, botonCerrar()));
}

/* OAuth (Correo): se aprueba en el navegador del dueño. Acá no hay captura ni lazo: el link, el campo para pegar la
   dirección de vuelta y el canje del código. */
function tarjetaOAuth(m, p) {
  var aviso = h("p", { class: "cu-aviso", role: "status" });
  aviso.hidden = true;
  var abrir = h("a", { class: "bt bt-primario cu-google-abrir", href: p.url_oauth || "#", target: "_blank", rel: "noopener noreferrer", text: "Abrir Google" });
  var campo = h("input", { class: "field cu-url", type: "url", autocomplete: "off", autocapitalize: "none", spellcheck: "false", enterkeyhint: "done", "aria-label": "Dirección a la que te llevó Google", placeholder: "http://localhost:8080/?code=..." });
  var conectar = h("button", { class: "bt bt-primario cu-conectar", type: "button", text: "Conectar" });
  function conectarCodigo() {
    var url = campo.value.trim();
    if (!url) { campo.focus(); return; }
    aviso.hidden = true; conectar.disabled = true;
    api("/api/cuentas/codigo", { method: "POST", body: { id: CU.id, url: url } }).then(function (r) {
      if (r && r.ok) { CU.vivo = false; toast("Listo, Correo conectado."); location.hash = "#cuentas"; return; }
      aviso.textContent = (r && r.texto) || "No pude conectar la cuenta.";
      aviso.hidden = false; conectar.disabled = false;   // lo pegado queda en el campo
    }).catch(function (e) {
      aviso.textContent = textoError(e, "No pude conectar la cuenta.");
      aviso.hidden = false; conectar.disabled = false;
    });
  }
  conectar.addEventListener("click", conectarCodigo);
  campo.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); conectarCodigo(); } });
  return tarjeta("Entrar con Google", h("div", { class: "cu-oauth" },
    h("p", { class: "cu-oauth-txt", text: "Tocá Abrir Google, elegí tu cuenta y aceptá. Te va a llevar a una página que no carga: es normal. Copiá esa dirección y pegala acá." }),
    abrir,
    h("div", { class: "cu-campo-fila" }, campo, conectar),
    aviso,
    botonCerrar()));
}

function pintarPedido(m, p, guardada) {
  CU.servicio = p.servicio || "";
  CU.cuenta = p.cuenta || CU.servicio;
  if (p.oauth) {   // sin captura ni lazo: en un pedido oauth no hay pestaña que mirar
    CU.pantalla = null; CU.img = null;
    m.contenido(h("div", { class: "cu-grid" }, tarjetaOAuth(m, p)));
    return;
  }
  var pantalla = h("div", { class: "cu-pantalla" });
  CU.pantalla = pantalla; CU.img = null; CU.ratio = ""; CU.fallos = 0; CU.marca = null;
  var lado = h("div", { class: "cu-lado" });
  if (p.servicio === "instagram") lado.append(tarjetaCredenciales(m, !!guardada));
  var ext = tarjetaSesionExt(p);
  if (ext) lado.append(ext);
  lado.append(tarjetaTexto(m), tarjetaTeclas(), tarjetaTerminar(m));
  m.contenido(h("div", { class: "cu-grid" }, pantalla, lado));
  pedirPantalla();
}

function cerrada(m) {
  CU.vivo = false; clearTimeout(CU.lazo);
  m.vacio({ titulo: "Esta sesión ya está cerrada", texto: "Volvé a Cuentas para ver si hay otra.", accion: "Volver a Cuentas", alAccion: function () { JV.volverA("cuentas"); } });
}

function abrirPedido(m) {
  m.cargando(2);
  api("/api/cuentas?id=" + encodeURIComponent(CU.id)).then(function (r) {
    if (!CU.vivo) return;
    var p = (r.pedidos || [])[0];
    if (!p || p.estado !== "abierta") { cerrada(m); return; }
    var sub = nombreServicio(p.servicio) + " · pidió " + (p.por || "un agente") + (p.motivo ? " · " + p.motivo : "");
    m.sub(sub);
    var s = m.nodo.querySelector(".lt-sub"); if (s) s.title = sub;
    var cuenta = (r.cuentas || []).filter(function (c) { return c.cuenta === p.cuenta; })[0];
    pintarPedido(m, p, cuenta && cuenta.guardada);
  }).catch(function (e) {
    if (!CU.vivo) return;
    if (e.status === 403) { CU.vivo = false; m.vacio({ titulo: "Cuentas es solo del dueño" }); return; }
    m.error({ texto: textoError(e, "No pude abrir la sesión."), alAccion: function () { montar($("#v-cuentas")); } });
  });
}

/* ---------- superficie 2: la lista ---------- */
function irAPedido(id) { location.hash = "#cuentas/" + encodeURIComponent(id); }

function filaServicio(s, pedidos) {
  var mios = pedidos.filter(function (p) { return p.servicio === s.servicio; });
  var abierta = mios.filter(function (p) { return p.estado === "abierta"; })[0];
  var lista = mios.some(function (p) { return p.estado === "lista"; });
  var estado;
  if (s.oauth) estado = h("span", { class: "cv-chip cu-google", text: "Entra por Google" });
  else if (abierta) {
    estado = chip("abierta", { al: function () { irAPedido(abierta.id); } });
    estado.classList.add("cu-abierta");
  } else if (lista) estado = h("span", { class: "cv-chip cu-ok", text: "lista" });
  else estado = h("span", { class: "cv-chip", text: "sin sesión" });
  return h("li", null, h("div", { class: "row" }, h("div", { class: "t grow", text: nombreServicio(s.servicio) }), estado));
}

function filaPedido(p) {
  var detalle = [p.motivo, "pidió " + (p.por || "un agente"), hace(p.creado)].filter(Boolean).join(" · ");
  var chipEstado = h("span", { class: "cv-chip" + (p.estado === "abierta" ? " cu-abierta" : p.estado === "lista" ? " cu-ok" : ""), text: p.estado });
  var fila = h("div", { class: "row" + (p.estado === "abierta" ? " cu-fila-abierta" : "") },
    h("div", { class: "grow" },
      h("div", { class: "t", text: nombreServicio(p.servicio) }),
      h("div", { class: "s cu-motivo", title: detalle, text: detalle })),
    chipEstado);
  if (p.estado === "abierta") {
    fila.append(icono("chev", "cu-flecha"));
    fila.tabIndex = 0;
    fila.setAttribute("role", "button");
    fila.addEventListener("click", function () { irAPedido(p.id); });
    fila.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); irAPedido(p.id); } });
  }
  return h("li", null, fila);
}

function pintarLista(m, pedidos, servicios) {
  var serviciosNodo = tarjeta("Servicios", h("ul", { class: "rows" }, servicios.map(function (s) { return filaServicio(s, pedidos); })));
  var pedidosNodo = pedidos.length
    ? tarjeta("Pedidos recientes", h("ul", { class: "rows" }, pedidos.map(filaPedido)))
    : tarjeta("Pedidos recientes", vacioNodo({ titulo: "Nada pendiente", texto: "Cuando un agente necesite que entres a una cuenta, aparece acá." }));
  m.contenido(columnas(serviciosNodo, pedidosNodo));
}

function lista(m) {
  m.sub("Tus cuentas y los pedidos de los agentes");
  m.cargando(2);
  api("/api/cuentas").then(function (r) {
    if (!CU.vivo) return;
    pintarLista(m, r.pedidos || [], r.servicios || []);
  }).catch(function (e) {
    if (!CU.vivo) return;
    if (e.status === 403) { CU.vivo = false; m.vacio({ titulo: "Cuentas es solo del dueño" }); return; }
    m.error({ texto: textoError(e, "No pude cargar Cuentas."), alAccion: function () { montar($("#v-cuentas")); } });
  });
}

/* ---------- montar / desmontar ---------- */
function montar(raiz) {
  CU.vivo = false; CU.gen++; clearTimeout(CU.lazo); CU.lazo = null;
  var mh = /^#cuentas(?:\/([^/]+))?$/.exec(location.hash);
  CU.id = mh && mh[1] ? decodeURIComponent(mh[1]) : "";
  CU.img = null; CU.pantalla = null; CU.ratio = ""; CU.fallos = 0; CU.marca = null;
  var m = marco(raiz, { titulo: "Cuentas", sub: "", clase: "cuentas" });
  CU.m = m;
  document.removeEventListener("visibilitychange", alVolver);
  document.addEventListener("visibilitychange", alVolver);
  window.removeEventListener("resize", alRedimensionar);
  window.addEventListener("resize", alRedimensionar);
  CU.vivo = true;
  if (CU.id) abrirPedido(m); else lista(m);
}

function desmontar() {
  CU.vivo = false; CU.gen++;
  clearTimeout(CU.lazo); CU.lazo = null;
  document.removeEventListener("visibilitychange", alVolver);
  window.removeEventListener("resize", alRedimensionar);
  CU.img = null; CU.pantalla = null; CU.marca = null; CU.m = null; CU.campo = null;
}

JV.vistas.registrar({ id: "cuentas", titulo: "Cuentas", montar: montar, desmontar: desmontar });
