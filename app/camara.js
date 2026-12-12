/* Cámara en vivo: elige la cámara conectada, vista previa, botón de foto y ficha corta de lo que se ve.
   JVCamara.abrir({ ficha: bool, alFoto: function (archivo, ficha) }) — cada foto sacada se entrega sola. Sin innerHTML. */
(function () {
  "use strict";
  var J = window.JV, h = J.h, icono = J.icono, ls = J.ls;
  var LADO = 1920, CALIDAD = 0.9, abierta = null;

  function dataAJpeg(video, zona) {   // un cuadro del video (o solo `zona`, en píxeles del video, a resolución nativa), achicado a LADO
    var z = zona || { x: 0, y: 0, w: video.videoWidth, h: video.videoHeight }, k = Math.min(1, LADO / Math.max(z.w, z.h));
    var c = document.createElement("canvas"); c.width = Math.round(z.w * k); c.height = Math.round(z.h * k);
    c.getContext("2d").drawImage(video, z.x, z.y, z.w, z.h, 0, 0, c.width, c.height);
    var url = c.toDataURL("image/jpeg", CALIDAD);
    return new Promise(function (ok) { c.toBlob(function (b) { ok({ blob: b, vista: url }); }, "image/jpeg", CALIDAD); });
  }

  function abrir(op) {
    if (abierta) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { J.toast("Este navegador no deja usar la cámara (hace falta https)."); return; }
    var flujo = null, conFicha = op.ficha !== false && ls.get("cam-ficha") !== "0", n = 0;
    var video = h("video", { class: "cam-video", autoplay: true, playsinline: true, muted: true });
    var aviso = h("div", { class: "cam-aviso", text: "Abriendo la cámara…" });
    var marco = h("div", { class: "cam-marco", hidden: true });
    var lista = h("select", { class: "cam-lista", "aria-label": "Cámara" });
    var tira = h("div", { class: "cam-tira" });
    var vuelta = h("button", { class: "icon-btn cam-vuelta", type: "button", "aria-label": "Dar vuelta la cámara", hidden: true, onclick: function () {
      var o = lista.options; if (o.length > 1) { lista.selectedIndex = (lista.selectedIndex + 1) % o.length; prender(lista.value); } } }, icono("refresh"));
    var chkFicha = h("input", { type: "checkbox", id: "cam-ficha" }); chkFicha.checked = conFicha;
    chkFicha.addEventListener("change", function () { conFicha = chkFicha.checked; ls.set("cam-ficha", conFicha ? "1" : "0"); });
    var disparo = h("button", { class: "cam-disparo", type: "button", "aria-label": "Sacar foto", disabled: true, onclick: sacar });
    var capa = h("div", { class: "cam-capa", role: "dialog", "aria-modal": "true", "aria-label": "Cámara" },
      h("div", { class: "cam-barra" }, lista, vuelta, h("button", { class: "icon-btn", type: "button", "aria-label": "Cerrar la cámara", onclick: cerrar }, icono("x"))),
      h("div", { class: "cam-escena" }, video, aviso, marco),
      tira,
      h("div", { class: "cam-pie" },
        h("label", { class: "cam-chk", for: "cam-ficha" }, chkFicha, "Ficha de lo que es"),
        disparo,
        h("button", { class: "btn small primary cam-listo", type: "button", text: n ? "Listo (" + n + ")" : "Listo", onclick: cerrar })));
    var btnListo = capa.querySelector(".cam-listo");
    abierta = capa; document.body.append(capa);
    function onEsc(e) { if (e.key === "Escape") cerrar(); }
    document.addEventListener("keydown", onEsc);

    function parar() { if (flujo) flujo.getTracks().forEach(function (t) { t.stop(); }); flujo = null; }
    function cerrar() { parar(); document.removeEventListener("keydown", onEsc); capa.remove(); abierta = null; }

    function prender(id) {
      parar(); disparo.disabled = true; aviso.hidden = false; aviso.textContent = "Abriendo la cámara…";
      var pedido = { video: id ? { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1080 } }
                               : { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false };
      return navigator.mediaDevices.getUserMedia(pedido).then(function (f) {
        if (!abierta) { f.getTracks().forEach(function (t) { t.stop(); }); return; }
        flujo = f; video.srcObject = f; aviso.hidden = true; disparo.disabled = false;
        var activo = f.getVideoTracks()[0].getSettings().deviceId;
        return navigator.mediaDevices.enumerateDevices().then(function (ds) {   // las etiquetas aparecen recién con el permiso dado
          var cams = ds.filter(function (d) { return d.kind === "videoinput"; });
          poner(lista, cams.map(function (d, i) { var o = h("option", { value: d.deviceId, text: d.label || "Cámara " + (i + 1) }); if (d.deviceId === activo) o.selected = true; return o; }));
          lista.hidden = vuelta.hidden = cams.length < 2;
          if (activo) ls.set("cam-id", activo);
        });
      }).catch(function (e) {
        aviso.hidden = false;
        aviso.textContent = e && e.name === "NotAllowedError" ? "Sin permiso para la cámara. Habilitala en los ajustes del sitio."
          : e && e.name === "NotFoundError" ? "No encuentro ninguna cámara conectada."
          : e && (e.name === "OverconstrainedError" || e.name === "NotReadableError") ? "Esa cámara no está disponible (¿la usa otra app?)."
          : "No pude abrir la cámara.";
      });
    }
    // Recuadro: arrastrar sobre la vista previa elige una zona; la foto sale solo de ahí, a resolución nativa
    // (para leer serigrafía o números chicos). Un toque sin arrastrar lo borra.
    var escena = capa.querySelector(".cam-escena"), zonaPx = null, a0 = null;
    function rectVideo() {   // dónde se dibuja el video dentro de la escena (object-fit: contain)
      var e = escena.getBoundingClientRect(), k = Math.min(e.width / video.videoWidth, e.height / video.videoHeight);
      var w = video.videoWidth * k, hh = video.videoHeight * k;
      return { x: (e.width - w) / 2, y: (e.height - hh) / 2, w: w, h: hh, k: k };
    }
    function pt(ev) { var e = escena.getBoundingClientRect(); return { x: ev.clientX - e.left, y: ev.clientY - e.top }; }
    function dibujar(b) {
      marco.hidden = !b;
      if (b) { marco.style.left = b.x + "px"; marco.style.top = b.y + "px"; marco.style.width = b.w + "px"; marco.style.height = b.h + "px"; }
    }
    escena.addEventListener("pointerdown", function (ev) {
      if (!video.videoWidth || ev.target.closest("button")) return;
      a0 = pt(ev); escena.setPointerCapture(ev.pointerId);
    });
    escena.addEventListener("pointermove", function (ev) {
      if (!a0) return;
      var b = pt(ev); dibujar({ x: Math.min(a0.x, b.x), y: Math.min(a0.y, b.y), w: Math.abs(a0.x - b.x), h: Math.abs(a0.y - b.y) });
    });
    function fin(ev) {
      if (!a0) return;
      var b = pt(ev), r = rectVideo();
      var x1 = Math.max(r.x, Math.min(a0.x, b.x)), y1 = Math.max(r.y, Math.min(a0.y, b.y));
      var x2 = Math.min(r.x + r.w, Math.max(a0.x, b.x)), y2 = Math.min(r.y + r.h, Math.max(a0.y, b.y));
      a0 = null;
      if (x2 - x1 < 24 || y2 - y1 < 24) { zonaPx = null; dibujar(null); return; }   // toque o recuadro diminuto: sin zona
      dibujar({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
      zonaPx = { x: Math.round((x1 - r.x) / r.k), y: Math.round((y1 - r.y) / r.k), w: Math.round((x2 - x1) / r.k), h: Math.round((y2 - y1) / r.k) };
    }
    escena.addEventListener("pointerup", fin); escena.addEventListener("pointercancel", fin);
    var poner = J.poner;
    lista.addEventListener("change", function () { prender(lista.value); });

    function sacar() {
      if (!flujo || !video.videoWidth) return;
      disparo.classList.add("flash"); setTimeout(function () { disparo.classList.remove("flash"); }, 150);
      var quien = ++n; btnListo.textContent = "Listo (" + n + ")";
      var nombre = "foto-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "") + "-" + quien + ".jpg";
      var estado = h("span", { class: "cam-est", text: conFicha ? "Identificando…" : "" });
      var mini = h("span", { class: "cam-mini" }, h("img", { alt: "" }), estado); tira.prepend(mini);
      var quiere = conFicha;
      dataAJpeg(video, zonaPx).then(function (f) {
        mini.querySelector("img").src = f.vista;
        var archivo = new File([f.blob], nombre, { type: "image/jpeg" });
        if (!quiere) { estado.textContent = "✓"; return op.alFoto(archivo, ""); }
        return J.api("/api/identificar", { method: "POST", body: f.blob })
          .then(function (r) { return r.ficha || ""; }, function () { return ""; })
          .then(function (ficha) { estado.textContent = ficha ? "✓ ficha" : "✓"; mini.title = ficha; return op.alFoto(archivo, ficha); });
      }).catch(function () { estado.textContent = "✗"; });
    }
    prender(ls.get("cam-id") || null).then(function () { if (!flujo && ls.get("cam-id")) { ls.del("cam-id"); return prender(null); } });
  }
  window.JVCamara = { abrir: abrir };
})();
