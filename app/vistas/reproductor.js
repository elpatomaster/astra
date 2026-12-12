/* Vista reproductor: reproductor de video y visor de fotos; servicio del chat.
   Extraída de app.js (Fase 1.3) sin reescribir: mismos nombres internos. Lo compartido del núcleo viene de JV.nucleo;
   lo de otras vistas se pide por delegadores (se resuelven al llamar, así el orden de carga entre módulos no importa). */
var JV = window.JV, NU = JV.nucleo;
// del núcleo
var abrirCapa = NU.abrirCapa, cerrarCapa = NU.cerrarCapa, h = NU.h, icono = NU.icono, mmss = NU.mmss, toast = NU.toast;
// de otras vistas (delegadores)
function compartirArchivo() { return NU.compartirArchivo.apply(null, arguments); }
function guardarArchivo() { return NU.guardarArchivo.apply(null, arguments); }

/* ---------- Reproductor de video ---------- */
var rep = null, VELS = [1, 1.5, 2];
function repAbierto() { return !!rep; }
function repTecla(e) {
  if (e.key === " " || e.key === "k") { e.preventDefault(); rep.alternar(); }
  else if (e.key === "ArrowLeft") rep.saltar(-5);
  else if (e.key === "ArrowRight") rep.saltar(5);
}
var visor = null;
function verFoto(f) {   // la foto en grande y, abajo, su ficha corta ({url, titulo, ficha})
  if (visor) return;
  var cerrar = h("button", { class: "rep-btn", type: "button", "aria-label": "Cerrar", onclick: function () { cerrarCapa(); } }, icono("x"));
  var el = h("div", { class: "visor", role: "dialog", "aria-label": "Foto" },
    h("div", { class: "visor-tope" }, cerrar, h("div", { class: "rep-titulo", text: f.titulo || "Foto" })),
    h("img", { class: "visor-img", src: f.url, alt: f.titulo || "Foto" }),
    f.ficha ? h("div", { class: "visor-ficha" }, h("b", { text: "Ficha" }), h("p", { text: f.ficha })) : null);
  var img = el.querySelector(".visor-img"), z = 1, tx = 0, ty = 0, pts = {}, d0 = 0, z0 = 1, gesto = false, ultimo = 0;
  function aplicar() {
    if (z <= 1) { z = 1; tx = 0; ty = 0; }
    img.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + z + ")";
  }
  function dist() { var k = Object.keys(pts); return k.length < 2 ? 0 : Math.hypot(pts[k[0]].x - pts[k[1]].x, pts[k[0]].y - pts[k[1]].y); }
  img.addEventListener("pointerdown", function (e) {
    pts[e.pointerId] = { x: e.clientX, y: e.clientY }; img.setPointerCapture(e.pointerId); gesto = false;
    if (Object.keys(pts).length === 2) { d0 = dist(); z0 = z; }
  });
  img.addEventListener("pointermove", function (e) {
    var p = pts[e.pointerId]; if (!p) return;
    var n = Object.keys(pts).length;
    if (n === 2) {
      p.x = e.clientX; p.y = e.clientY;
      if (d0) { z = Math.min(6, Math.max(1, z0 * dist() / d0)); gesto = true; aplicar(); }
    } else if (n === 1 && z > 1) {
      tx += e.clientX - p.x; ty += e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; gesto = true; aplicar();
    }
  });
  function soltar(e) {
    delete pts[e.pointerId];
    var k = Object.keys(pts); if (k.length === 1) { d0 = 0; }
    if (!k.length) {
      var t = Date.now();
      if (!gesto && t - ultimo < 300) { z = z > 1 ? 1 : 2.5; tx = 0; ty = 0; aplicar(); ultimo = 0; gesto = true; }
      else if (!gesto) ultimo = t;
      setTimeout(function () { gesto = false; }, 0);
    }
  }
  img.addEventListener("pointerup", soltar); img.addEventListener("pointercancel", soltar);
  el.addEventListener("click", function (e) {
    if (gesto || z > 1) return;
    if (e.target === el || e.target === img) cerrarCapa();
  });
  document.body.append(el); visor = el;
  abrirCapa(function () { el.remove(); visor = null; });
}
function abrirReproductor(a) {
  if (rep) return;
  var v = h("video", { src: a.url, playsinline: true, preload: "auto" });
  var rango = h("input", { type: "range", min: 0, max: 1000, value: 0, step: 1, "aria-label": "Posición del video" });
  var tAct = h("span", { text: "0:00" }), tDur = h("span", { text: a.duracion ? mmss(a.duracion) : "0:00" });
  var vel = h("button", { class: "rep-btn rep-vel", type: "button", "aria-label": "Velocidad de reproducción", text: "1x" });
  var play = h("button", { class: "rep-play", type: "button", "aria-label": "Reproducir o pausar" }, icono("reproducir"), icono("pausa"));
  var salto = h("div", { class: "rep-salto", "aria-hidden": "true" });
  var tap = h("div", { class: "rep-tap" });
  var cerrar = h("button", { class: "rep-btn", type: "button", "aria-label": "Cerrar" }, icono("x"));
  var tope = h("div", { class: "rep-tope" }, cerrar, h("div", { class: "rep-titulo", text: a.titulo || "Video" }), vel,
    h("button", { class: "rep-btn", type: "button", "aria-label": "Guardar el video", onclick: function () { guardarArchivo(a); } }, icono("save")),
    navigator.share ? h("button", { class: "rep-btn", type: "button", "aria-label": "Compartir el video", onclick: function () { compartirArchivo(a); } }, icono("share")) : null);
  var pie = h("div", { class: "rep-pie" }, tAct, rango, tDur);
  var el = h("div", { class: "rep pausa", role: "dialog", "aria-label": "Reproductor" }, v, tap, h("div", { class: "rep-espera" }), salto, tope, play, pie);
  var oculta = 0, buscando = false, d1 = 0, dT = 0, y0 = 0, x0 = 0, arrastra = false, movio = false;

  function dur() { return isFinite(v.duration) && v.duration > 0 ? v.duration : a.duracion || 0; }
  function relleno() { rango.style.setProperty("--p", rango.value / 10 + "%"); }
  function mostrar() {
    el.classList.remove("oculto"); clearTimeout(oculta);
    if (!v.paused && !buscando) oculta = setTimeout(function () { el.classList.add("oculto"); }, 3200);
  }
  function alternar() { if (v.paused || v.ended) { if (v.ended) v.currentTime = 0; v.play().catch(function () { }); } else v.pause(); mostrar(); }
  function saltar(s) { v.currentTime = Math.max(0, Math.min(dur() || 1e9, v.currentTime + s)); mostrar(); }
  function avisoSalto(txt, lado) {
    salto.textContent = txt; salto.className = "rep-salto " + lado; void salto.offsetWidth; salto.classList.add("va");
  }
  function restablecer() { v.style.transition = "transform .25s var(--ease)"; v.style.transform = ""; el.style.background = ""; }

  v.addEventListener("loadedmetadata", function () { if (!a.duracion || Math.abs(dur() - a.duracion) > 1) tDur.textContent = mmss(dur()); });
  v.addEventListener("timeupdate", function () {
    tAct.textContent = mmss(v.currentTime);
    if (!buscando && dur()) { rango.value = Math.round(v.currentTime / dur() * 1000); relleno(); }
  });
  v.addEventListener("play", function () { el.classList.remove("pausa"); mostrar(); });
  v.addEventListener("pause", function () { el.classList.add("pausa"); el.classList.remove("oculto"); clearTimeout(oculta); });
  v.addEventListener("waiting", function () { el.classList.add("espera"); });
  ["playing", "canplay", "seeked"].forEach(function (n) { v.addEventListener(n, function () { el.classList.remove("espera"); }); });
  v.addEventListener("error", function () { toast("No se pudo reproducir el video."); cerrarCapa(); });
  rango.addEventListener("input", function () { buscando = true; relleno(); if (dur()) v.currentTime = rango.value / 1000 * dur(); tAct.textContent = mmss(v.currentTime); mostrar(); });
  rango.addEventListener("change", function () { buscando = false; mostrar(); });
  play.addEventListener("click", alternar);
  cerrar.addEventListener("click", cerrarCapa);
  vel.addEventListener("click", function () {
    var i = (VELS.indexOf(v.playbackRate) + 1) % VELS.length; v.playbackRate = VELS[i];
    vel.textContent = String(VELS[i]).replace(".", ",") + "x"; mostrar();
  });

  tap.addEventListener("pointerdown", function (e) {
    x0 = e.clientX; y0 = e.clientY; arrastra = false; movio = false; v.style.transition = "none";
    try { tap.setPointerCapture(e.pointerId); } catch (_) { /* sin captura */ }
  });
  tap.addEventListener("pointermove", function (e) {
    var dy = e.clientY - y0, dx = e.clientX - x0;
    if (Math.abs(dy) > 10 || Math.abs(dx) > 10) movio = true;
    if (!arrastra && dy > 12 && dy > Math.abs(dx) * 1.5) arrastra = true;
    if (arrastra) {
      var k = Math.min(Math.max(dy, 0), 400) / 400;
      v.style.transform = "translateY(" + dy + "px) scale(" + (1 - k * .25) + ")"; el.style.background = "rgba(0,0,0," + (1 - k * .85) + ")";
    }
  });
  tap.addEventListener("pointerup", function (e) {
    if (arrastra) { if (e.clientY - y0 > 120) cerrarCapa(); else restablecer(); return; }
    if (movio) return;
    var ahora = Date.now(), x = e.clientX / window.innerWidth;
    if (ahora - d1 < 300) {   // doble toque: los costados saltan 10 s, el centro pausa
      clearTimeout(dT); d1 = 0;
      if (x < .4) { saltar(-10); avisoSalto("−10 s", "izq"); } else if (x > .6) { saltar(10); avisoSalto("+10 s", "der"); } else alternar();
      return;
    }
    d1 = ahora;
    dT = setTimeout(function () { d1 = 0; if (el.classList.contains("oculto")) mostrar(); else if (!v.paused) { el.classList.add("oculto"); clearTimeout(oculta); } else mostrar(); }, 260);
  });
  tap.addEventListener("pointercancel", function () { arrastra = false; restablecer(); });

  document.body.append(el);
  rep = { alternar: alternar, saltar: saltar };
  abrirCapa(function () { clearTimeout(oculta); clearTimeout(dT); v.pause(); v.removeAttribute("src"); v.load(); el.remove(); rep = null; });
  requestAnimationFrame(function () { el.classList.add("in"); });
  v.play().catch(function () { });
}

// lo que usan el núcleo y otras vistas
Object.assign(NU, {
  abrirReproductor: abrirReproductor, repAbierto: repAbierto, repTecla: repTecla, verFoto: verFoto
});
