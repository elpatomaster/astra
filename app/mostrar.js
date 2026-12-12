/* Lo que un agente le muestra al dueño con `astra-mostrar` (UI-PULIDO): ítems "mostrar" de la charla de Code.
   archivo/galeria: imágenes, videos y archivos en línea · pelicula: video corto que se repite · elegir: 2-4 opciones,
   tocás una y la elección le llega al agente · comparar: antes/después con deslizador · checklist: ✓/✗ por ítem y se
   manda · grafico: barras o líneas en SVG. Tocar una imagen abre el visor, con "Marcar y comentar": tocás puntos, escribís
   (o dictás) y le llega a Claude la captura marcada. Sin innerHTML: todo con J.h y nodos SVG. */
(function () {
  "use strict";
  if (!window.JV) return;
  var J = window.JV, h = J.h, NS = "http://www.w3.org/2000/svg";
  var estado = {};   // id del ítem -> lo que el dueño va tocando (opción elegida, marcas del checklist), sobrevive al repintado

  function url(sid, f) { return "/api/code/mostrado?id=" + encodeURIComponent(sid) + "&f=" + encodeURIComponent(f); }
  function peso(n) { return n >= 1048576 ? (n / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
  function svg(tag, attrs) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); return e; }
  function texto(it) { return it.texto ? h("p", { class: "mo-texto", text: it.texto }) : null; }
  function esImg(a) { return /^image\//.test(a.mime); }
  function esVideo(a) { return /^video\//.test(a.mime); }

  /* ---------- archivos ---------- */
  function miniatura(sid, a, lista, i) {
    if (esImg(a)) {
      var img = h("img", { src: url(sid, a.f), alt: a.nombre, loading: "lazy", decoding: "async" });
      return h("button", { class: "mo-img", type: "button", "aria-label": "Ver " + a.nombre, onclick: function () { visor(sid, lista, i); } }, img);
    }
    if (esVideo(a)) return h("video", { class: "mo-video", src: url(sid, a.f), controls: true, playsinline: true, preload: "metadata" });
    if (a.vista)   // PDF con vista previa: la 1ª página, tocable para abrir el PDF entero
      return h("a", { class: "mo-img mo-pdf", href: url(sid, a.f), target: "_blank", rel: "noopener", "aria-label": "Abrir " + a.nombre },
        h("img", { src: url(sid, a.vista), alt: a.nombre, loading: "lazy", decoding: "async" }));
    return h("a", { class: "mo-arch", href: url(sid, a.f), target: "_blank", rel: "noopener", download: a.mime === "application/pdf" ? null : a.nombre },
      h("span", { class: "mo-arch-ico" }, J.icono(a.mime === "application/pdf" ? "book" : "file")),
      h("span", { class: "mo-arch-txt" }, h("b", { text: a.nombre }), h("small", { text: (a.mime === "application/pdf" ? "PDF" : (a.mime.split("/")[1] || "archivo").toUpperCase()) + " · " + peso(a.tam || 0) })),
      J.icono(a.mime === "application/pdf" ? "ext" : "save"));
  }
  function archivos(it, sid) {
    var imgs = it.archivos.filter(esImg);
    return h("div", { class: "mo-grilla" + (it.archivos.length === 1 ? " una" : "") },
      it.archivos.map(function (a) { return miniatura(sid, a, imgs, imgs.indexOf(a)); }));
  }
  function pelicula(it, sid) {
    var a = it.archivos[0];
    if (!a) return null;
    return h("div", { class: "mo-peli" }, h("video", { src: url(sid, a.f), autoplay: true, muted: true, loop: true, playsinline: true, controls: true, preload: "auto" }));
  }

  /* ---------- elegir ---------- */
  function elegir(it, sid) {
    var st = estado[it.id] = estado[it.id] || { sel: null, nota: "" }, r = it.respuesta, hecho = r && typeof r.opcion === "number";
    var grilla = h("div", { class: "mo-opciones n" + it.archivos.length });
    function pintar() {
      J.poner(grilla, it.archivos.map(function (a, i) {
        var marcada = hecho ? r.opcion === i : st.sel === i;
        var letra = String.fromCharCode(65 + i);
        function ver(e) { e.stopPropagation(); visor(sid, it.archivos, i); }
        return h("div", { class: "mo-op-wrap" },
          h("button", { class: "mo-op" + (marcada ? " sel" : "") + (hecho && !marcada ? " apagada" : ""), type: "button", "aria-pressed": String(marcada), disabled: hecho,
            onclick: function () { st.sel = st.sel === i ? null : i; pintar(); actualizar(); } },   // tocar la elegida otra vez la desmarca
            h("span", { class: "mo-letra", text: letra }),
            esVideo(a) ? h("video", { src: url(sid, a.f), autoplay: true, muted: true, loop: true, playsinline: true, preload: "auto" })
              : h("img", { src: url(sid, a.f), alt: a.nombre, loading: "lazy" }),
            marcada ? h("span", { class: "mo-tilde" }, J.icono("check")) : null),
          esVideo(a) ? null : h("span", { class: "mo-zoom", role: "button", tabindex: "0", "aria-label": "Agrandar la opción " + letra,
            onclick: ver,
            onkeydown: function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ver(e); } } }, J.icono("agrandar")));
      }));
    }
    var nota = h("input", { class: "field mo-nota", type: "text", placeholder: "Algo más (opcional)", value: st.nota, oninput: function () { st.nota = nota.value; } });
    var boton = h("button", { class: "btn small primary", type: "button", disabled: st.sel == null, text: st.sel == null ? "Tocá una opción" : "Elegir la " + String.fromCharCode(65 + st.sel) });
    boton.addEventListener("click", function () {
      boton.disabled = true; boton.classList.add("ocupado");
      J.api("/api/code/mostrar_responder", { method: "POST", body: { id: sid, pedido: it.id.slice(2), respuesta: { opcion: st.sel, nota: st.nota } } })
        .then(function () { J.toast("Listo: le avisé tu elección."); }, function (e) { boton.disabled = false; boton.classList.remove("ocupado"); J.toast(J.textoError(e, "No pude mandar la elección.")); });
    });
    function actualizar() {
      boton.disabled = st.sel == null; boton.textContent = st.sel == null ? "Tocá una opción" : "Elegir la " + String.fromCharCode(65 + st.sel);
    }
    pintar();
    return h("div", null, grilla, hecho ? h("p", { class: "mo-hecho" }, J.icono("check"), "Elegiste la " + String.fromCharCode(65 + r.opcion) + (r.nota ? ": " + r.nota : ""))
      : h("div", { class: "mo-acc" }, nota, boton));
  }

  /* ---------- antes / después ---------- */
  function comparar(it, sid) {
    if (it.archivos.length < 2) return archivos(it, sid);
    var tapa = h("div", { class: "mo-cmp-tapa" }, h("img", { src: url(sid, it.archivos[1].f), alt: "Después", draggable: "false" }));
    var linea = h("div", { class: "mo-cmp-linea" }, h("span", { class: "mo-cmp-tirador" }, J.icono("chev"), J.icono("chev")));
    var caja = h("div", { class: "mo-cmp", role: "slider", tabindex: "0", "aria-label": "Antes y después", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": "50" },
      h("img", { src: url(sid, it.archivos[0].f), alt: "Antes", draggable: "false" }), tapa, linea,
      h("span", { class: "mo-cmp-et izq", text: "Antes" }), h("span", { class: "mo-cmp-et der", text: "Después" }));
    function poner(pct) {
      pct = Math.max(0, Math.min(100, pct));
      tapa.style.clipPath = "inset(0 0 0 " + pct + "%)"; linea.style.left = pct + "%"; caja.setAttribute("aria-valuenow", String(Math.round(pct)));
    }
    var arrastrando = false;
    function mover(e) { var r = caja.getBoundingClientRect(); poner((e.clientX - r.left) / r.width * 100); }
    caja.addEventListener("pointerdown", function (e) { arrastrando = true; caja.setPointerCapture(e.pointerId); mover(e); });
    caja.addEventListener("pointermove", function (e) { if (arrastrando) mover(e); });
    caja.addEventListener("pointerup", function () { arrastrando = false; });
    caja.addEventListener("keydown", function (e) {
      var v = +caja.getAttribute("aria-valuenow");
      if (e.key === "ArrowLeft") { poner(v - 5); e.preventDefault(); } else if (e.key === "ArrowRight") { poner(v + 5); e.preventDefault(); }
    });
    poner(50);
    return caja;
  }

  /* ---------- checklist ---------- */
  function checklist(it, sid) {
    var r = it.respuesta, hecho = r && Array.isArray(r.marcas), lista = it.lista || [];
    var st = estado[it.id] = estado[it.id] || { marcas: lista.map(function () { return { ok: null, nota: "" }; }) };
    var filas = h("div", { class: "mo-check" });
    function pintar() {
      J.poner(filas, lista.map(function (txt, i) {
        var m = hecho ? (r.marcas[i] || {}) : st.marcas[i];
        var nota = h("input", { class: "field mo-nota", type: "text", placeholder: "Qué pasó (opcional)", value: m.nota || "", hidden: hecho || m.ok !== false,
          oninput: function () { st.marcas[i].nota = nota.value; } });
        return h("div", { class: "mo-ck" + (m.ok === true ? " ok" : m.ok === false ? " mal" : "") },
          h("div", { class: "mo-ck-fila" },
            h("span", { class: "mo-ck-txt", text: txt }),
            hecho ? h("span", { class: "mo-ck-est", text: m.ok === true ? "✓" : m.ok === false ? "✗" : "–" }) :
              h("span", { class: "mo-ck-bots" },
                h("button", { class: "mo-ck-b si" + (m.ok === true ? " on" : ""), type: "button", "aria-label": "Anduvo", "aria-pressed": String(m.ok === true), onclick: function () { st.marcas[i].ok = m.ok === true ? null : true; pintar(); listo(); } }, J.icono("check")),
                h("button", { class: "mo-ck-b no" + (m.ok === false ? " on" : ""), type: "button", "aria-label": "No anduvo", "aria-pressed": String(m.ok === false), onclick: function () { st.marcas[i].ok = m.ok === false ? null : false; pintar(); listo(); } }, J.icono("x")))),
          hecho && m.nota ? h("small", { class: "mo-ck-nota", text: m.nota }) : nota);
      }));
    }
    var boton = h("button", { class: "btn small primary", type: "button", text: "Mandar" });
    function listo() { var n = st.marcas.filter(function (m) { return m.ok !== null; }).length; boton.disabled = !n; boton.textContent = n === lista.length ? "Mandar" : "Mandar (" + n + " de " + lista.length + ")"; }
    boton.addEventListener("click", function () {
      boton.disabled = true; boton.classList.add("ocupado");
      J.api("/api/code/mostrar_responder", { method: "POST", body: { id: sid, pedido: it.id.slice(2), respuesta: { marcas: st.marcas } } })
        .then(function () { J.toast("Listo: le mandé lo que probaste."); }, function (e) { boton.disabled = false; boton.classList.remove("ocupado"); J.toast(J.textoError(e, "No pude mandarlo.")); });
    });
    pintar(); listo();
    var hechos = hecho ? r.marcas.filter(function (m) { return m.ok === true; }).length : 0;
    return h("div", null, filas, hecho ? h("p", { class: "mo-hecho" }, J.icono("check"), "Mandado · " + hechos + " de " + lista.length + " anduvieron") : h("div", { class: "mo-acc fin" }, boton));
  }

  /* ---------- gráfico ---------- */
  var COLORES = ["var(--accent)", "var(--ok)", "var(--warn)", "#b08cf8", "var(--bad)", "var(--dim)"];
  function numero(v) { return Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1) + " M" : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(v >= 1e4 ? 0 : 1) + " k" : String(Math.round(v * 10) / 10); }
  function grafico(it) {
    var g = it.grafico || {}, series = g.series || [], et = g.etiquetas || [];
    var n = Math.max(et.length, Math.max.apply(null, series.map(function (s) { return (s.valores || []).length; }).concat([0])));
    if (!n || !series.length) return h("p", { class: "mo-texto", text: "El gráfico vino vacío." });
    var todos = [].concat.apply([], series.map(function (s) { return s.valores || []; })), max = Math.max.apply(null, todos.concat([0])), min = Math.min(0, Math.min.apply(null, todos));
    var paso = Math.pow(10, Math.floor(Math.log10((max - min) || 1))), tope = Math.ceil(max / paso) * paso || 1;
    var W = 320, H = 180, L = 36, B = 22, T = 8, ancho = W - L - 6, alto = H - B - T;
    var s = svg("svg", { viewBox: "0 0 " + W + " " + H, class: "mo-graf", role: "img", "aria-label": (g.titulo || "Gráfico") });
    var y = function (v) { return T + alto - (v - min) / (tope - min) * alto; };
    for (var k = 0; k <= 4; k++) {   // reja horizontal con sus valores
      var v = min + (tope - min) * k / 4, yy = y(v);
      s.append(svg("line", { x1: L, x2: W - 6, y1: yy, y2: yy, class: "mo-g-reja" }));
      var tx = svg("text", { x: L - 6, y: yy + 3.5, "text-anchor": "end", class: "mo-g-eje" }); tx.textContent = numero(v); s.append(tx);
    }
    var cada = ancho / n, salto = Math.ceil(n / 8);
    et.forEach(function (e, i) {
      if (i % salto) return;
      var t = svg("text", { x: L + cada * (i + 0.5), y: H - 6, "text-anchor": "middle", class: "mo-g-eje" }); t.textContent = e; s.append(t);
    });
    series.forEach(function (se, j) {
      var col = COLORES[j % COLORES.length], vals = se.valores || [];
      if (g.tipo === "lineas") {
        var pts = vals.map(function (v, i) { return (L + cada * (i + 0.5)).toFixed(1) + "," + y(v).toFixed(1); });
        s.append(svg("polyline", { points: pts.join(" "), fill: "none", stroke: col, "stroke-width": 2.2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
        vals.forEach(function (v, i) {
          var c = svg("circle", { cx: L + cada * (i + 0.5), cy: y(v), r: 3.2, fill: col });
          var ti = svg("title", {}); ti.textContent = (se.nombre ? se.nombre + " · " : "") + (et[i] || "") + ": " + numero(v); c.append(ti); s.append(c);
        });
      } else {
        var bw = Math.max(2, (cada * 0.72) / series.length);
        vals.forEach(function (v, i) {
          var x = L + cada * i + cada * 0.14 + j * bw, y0 = y(Math.max(0, v)), hh = Math.abs(y(v) - y(0));
          var r = svg("rect", { x: x, y: y0, width: bw - 1, height: Math.max(1, hh), rx: Math.min(3, bw / 3), fill: col });
          var ti = svg("title", {}); ti.textContent = (se.nombre ? se.nombre + " · " : "") + (et[i] || "") + ": " + numero(v); r.append(ti); s.append(r);
        });
      }
    });
    var leyenda = series.length > 1 || series[0].nombre ? h("div", { class: "mo-g-ley" }, series.map(function (se, j) {
      var p = h("span", { class: "mo-g-punto" }); p.style.background = COLORES[j % COLORES.length];
      return h("span", null, p, se.nombre || "Serie " + (j + 1));
    })) : null;
    return h("figure", { class: "mo-g" }, g.titulo ? h("figcaption", { text: g.titulo }) : null, s, leyenda);
  }

  /* ---------- visor con "Marcar y comentar" ---------- */
  function visor(sid, lista, i) {
    if (!lista.length) return;
    var actual = i, marcas = [], marcando = false;
    var img = h("img", { class: "mo-v-img", alt: "", draggable: "false" });
    var capaMarcas = h("div", { class: "mo-v-marcas" });
    var marco = h("div", { class: "mo-v-marco" }, img, capaMarcas);
    var comentario = h("textarea", { class: "mo-v-com", rows: "1", placeholder: "Qué querés que cambie (tocá la imagen para marcar)", "aria-label": "Comentario" });
    var mandar = h("button", { class: "send", type: "submit", "aria-label": "Mandar a Claude" }, J.icono("send"));
    var form = h("form", { class: "composer mo-v-form", hidden: true }, comentario, mandar);
    var cuenta = h("span", { class: "mo-v-cuenta" });
    var bMarcar = h("button", { class: "btn small ghost", type: "button" }, J.icono("pin"), "Marcar y comentar");
    var bajar = h("a", { class: "btn small ghost", download: "" }, J.icono("save"), "Bajar");
    var caja = h("div", { class: "mo-visor", role: "dialog", "aria-modal": "true", "aria-label": "Imagen" },
      h("div", { class: "mo-v-cab" }, cuenta, h("span", { class: "grow" }), bMarcar, bajar,
        h("button", { class: "icon-btn", type: "button", "aria-label": "Cerrar", onclick: function () { J.cerrarCapa(); } }, J.icono("x"))),
      h("div", { class: "mo-v-cuerpo" }, marco), form);
    function pintar() {
      var a = lista[actual];
      img.src = url(sid, a.f); img.alt = a.nombre; bajar.href = url(sid, a.f); bajar.setAttribute("download", a.nombre);
      cuenta.textContent = lista.length > 1 ? (actual + 1) + " de " + lista.length : a.nombre;
      marcas = []; pintarMarcas();
    }
    function pintarMarcas() {
      J.poner(capaMarcas, marcas.map(function (m, k) {
        var p = h("span", { class: "mo-v-marca", text: String(k + 1) }); p.style.left = (m.x * 100) + "%"; p.style.top = (m.y * 100) + "%"; return p;
      }));
    }
    marco.addEventListener("click", function (e) {
      if (!marcando) return;
      var r = img.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom || marcas.length >= 6) return;
      marcas.push({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }); pintarMarcas();
    });
    bMarcar.addEventListener("click", function () {
      marcando = !marcando; caja.classList.toggle("marcando", marcando); form.hidden = !marcando;
      if (marcando) { comentario.focus(); if (window.JVDictado) window.JVDictado.conectar(form, comentario, mandar); }
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var t = comentario.value.trim();
      if (!t && !marcas.length) { J.toast("Marcá algo o escribí qué querés."); return; }
      mandar.disabled = true;
      marcada().then(function (datos) {
        var txt = (marcas.length ? "Sobre la imagen «" + lista[actual].nombre + "» (te la mando con " + marcas.length + (marcas.length === 1 ? " marca numerada" : " marcas numeradas") + "): " : "Sobre la imagen «" + lista[actual].nombre + "»: ") + (t || "mirá lo marcado.");
        return J.api("/api/code/mandar", { method: "POST", body: { id: sid, texto: txt, imagenes: [{ mime: "image/jpeg", datos: datos }] } });
      }).then(function () { J.toast("Listo: le mandé la imagen marcada."); J.cerrarCapa(); },
        function (e) { mandar.disabled = false; J.toast(J.textoError(e, "No pude mandarla.")); });
    });
    // la imagen con las marcas dibujadas (círculo de acento + número), achicada a 1600 px, en JPEG base64
    function marcada() {
      return new Promise(function (ok, mal) {
        var im = new Image();
        im.onload = function () {
          var esc = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.round(im.naturalWidth * esc), hh = Math.round(im.naturalHeight * esc);
          var c = document.createElement("canvas"); c.width = w; c.height = hh;
          var g = c.getContext("2d"); g.fillStyle = "#232321"; g.fillRect(0, 0, w, hh); g.drawImage(im, 0, 0, w, hh);
          var rad = Math.max(14, Math.round(Math.min(w, hh) * 0.035));
          marcas.forEach(function (m, k) {
            var x = m.x * w, y = m.y * hh;
            g.lineWidth = Math.max(3, rad / 4); g.strokeStyle = "#e08a7e"; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.stroke();
            g.fillStyle = "#e08a7e"; g.beginPath(); g.arc(x + rad * 0.85, y - rad * 0.85, rad * 0.62, 0, Math.PI * 2); g.fill();
            g.fillStyle = "#1d1d1b"; g.font = "700 " + Math.round(rad * 0.8) + "px system-ui,sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
            g.fillText(String(k + 1), x + rad * 0.85, y - rad * 0.85 + 1);
          });
          ok(c.toDataURL("image/jpeg", 0.85).split(",")[1]);
        };
        im.onerror = function () { mal(new Error("No pude abrir la imagen.")); };
        im.src = url(sid, lista[actual].f);
      });
    }
    // flechas del teclado y deslizar para pasar entre imágenes
    function ir(d) { if (lista.length > 1) { actual = (actual + d + lista.length) % lista.length; pintar(); } }
    var x0 = null;
    marco.addEventListener("pointerdown", function (e) { x0 = marcando ? null : e.clientX; });
    marco.addEventListener("pointerup", function (e) { if (x0 != null && Math.abs(e.clientX - x0) > 50) ir(e.clientX < x0 ? 1 : -1); x0 = null; });
    function teclas(e) { if (e.key === "ArrowRight" && !marcando) ir(1); else if (e.key === "ArrowLeft" && !marcando) ir(-1); }
    document.addEventListener("keydown", teclas);
    document.body.append(caja);
    requestAnimationFrame(function () { caja.classList.add("in"); });
    pintar();
    J.abrirCapa(function () { document.removeEventListener("keydown", teclas); caja.remove(); });
  }

  /* ---------- el ítem ---------- */
  var CAB = { archivo: "Te muestra", galeria: "Te muestra", pelicula: "Video corto", elegir: "¿Cuál preferís?", comparar: "Antes y después", checklist: "Para que pruebes", grafico: "Gráfico" };
  function nodo(it, sid) {
    var sub = it.sub || "archivo", cuerpo;
    if (sub === "elegir") cuerpo = elegir(it, sid);
    else if (sub === "comparar") cuerpo = comparar(it, sid);
    else if (sub === "checklist") cuerpo = checklist(it, sid);
    else if (sub === "grafico") cuerpo = grafico(it);
    else if (sub === "pelicula") cuerpo = pelicula(it, sid);
    else cuerpo = archivos(it, sid);
    var pendiente = (sub === "elegir" || sub === "checklist") && !it.respuesta;
    return h("div", { class: "mo mo-" + sub + (pendiente ? " pendiente" : "") },
      h("div", { class: "mo-cab" }, J.icono(sub === "checklist" ? "check" : sub === "grafico" ? "panel" : sub === "pelicula" ? "play" : "monitor"),
        h("span", { text: CAB[sub] || "Te muestra" })), texto(it), cuerpo);
  }
  window.JVMostrar = { nodo: nodo, visor: visor, url: url };
})();
