/* Paleta de comandos y aviso de atención (UI-PULIDO, ideas de Codex, Claude Desktop, Cursor, Conductor y Linear).
   - Paleta (Ctrl/⌘+Shift+P o el botón de la barra): buscar e ir a una sección, una sesión de Code o un agente vivo,
     y acciones (sesión nueva, terminal, dictar, buscar en el chat, vistas del Pizarrón). Flechas + Enter, Esc cierra;
     es una capa (el atrás del celu la cierra). Ctrl+K sigue siendo "Sesión nueva" dentro de Code (pcapp_teclas_check).
   - Atención: cada 15 s mira las sesiones de Code; si una pasa a "te necesita" o termina mientras estás en otro lado,
     sale un aviso tocable arriba, el botón </> lleva un punto y el título de la pestaña la cuenta: "(1) Astra".
   Se carga después de app.js (usa window.JV) y antes de code.js. */
(function () {
  "use strict";
  if (!window.JV) return;
  var J = window.JV, h = J.h;

  /* ---------- Buscar: sin tildes ni mayúsculas, letras en orden (subsecuencia); gana lo que empieza igual ---------- */
  function normal(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); }
  function puntaje(texto, q) {
    if (!q) return 1;
    var t = normal(texto), i = t.indexOf(q);
    if (i === 0) return 100 - t.length / 100;
    if (i > 0) return (/\s/.test(t[i - 1]) ? 80 : 60) - i / 100;
    var j = 0, k = 0, salto = 0;
    for (; j < t.length && k < q.length; j++) { if (t[j] === q[k]) k++; else if (k) salto++; }
    return k === q.length ? 30 - salto / 10 : 0;
  }

  /* ---------- Lo que se puede hacer ---------- */
  var SECCIONES = [["Chat", "#chat", "chat", "Alt+1"], ["Panel", "#panel", "panel", "Alt+2"], ["Avisos", "#avisos", "bell", "Alt+3"],
    ["Informes", "#informes", "book", "Alt+4"], ["Ajustes", "#ajustes", "gear", "Alt+5"], ["Code", "#code", "terminal", "Alt+6"],
    ["Pizarrón", "#mapa", "mapa", "Alt+7"], ["Buen día", "#buendia", "play", ""]];
  var sesiones = [];   // lo último de /api/code/sesiones (lo refresca el vigía de atención)

  function ir(hash) { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent("hashchange")); else location.hash = hash; }
  function clickCuando(sel, hash) {   // ir a una vista y tocar un botón suyo cuando exista
    ir(hash);
    var n = 0;
    (function prueba() { var b = document.querySelector(sel); if (b && b.offsetParent) b.click(); else if (n++ < 20) setTimeout(prueba, 100); })();
  }
  function opciones() {
    var soloCode = J.soloCode && J.soloCode(), lista = [];
    var enCode = /^#code/.test(location.hash);
    lista.push({ grupo: "Acciones", txt: "Sesión nueva de Code", ico: "plus", atajo: enCode ? "Ctrl+K" : "", fn: function () { ir("#code-nueva"); }, peso: enCode ? 3 : 0 });
    if (!soloCode) lista.push({ grupo: "Acciones", txt: "Terminal", ico: "terminal", fn: function () { ir("#code-term"); } });
    var forms = Array.prototype.slice.call(document.querySelectorAll("form.composer[data-dictado]")).filter(function (f) { return f.offsetParent; });
    if (forms.length && forms[0]._dictar) lista.push({ grupo: "Acciones", txt: "Dictar", ico: "mic", atajo: "Alt+M", fn: function () { setTimeout(function () { forms[0]._dictar(); }, 60); } });
    if (!soloCode) lista.push({ grupo: "Acciones", txt: "Buscar en el chat", ico: "buscar", fn: function () { clickCuando("#btn-buscar", "#chat"); } });
    [["Pizarrón: Lista", "mapa-vista-lista"], ["Pizarrón: Tablero", "mapa-vista-tablero"], ["Pizarrón: Archivos", "mapa-vista-archivos"]].forEach(function (p) {
      lista.push({ grupo: "Acciones", txt: p[0], ico: "mapa", fn: function () { clickCuando("#" + p[1], "#mapa"); } });
    });
    SECCIONES.forEach(function (s) {
      if (soloCode && ["#code", "#mapa", "#ajustes"].indexOf(s[1]) < 0) return;
      lista.push({ grupo: "Ir a", txt: s[0], ico: s[2], atajo: s[3], fn: function () { ir(s[1]); } });
    });
    sesiones.forEach(function (s) {
      var estado = s.estado === "necesita" ? "Te necesita" : s.ocupado ? "Trabajando" : "", meta = [estado, (s.cwd || "").replace(/^(?:\/home\/|\/Users\/|[A-Za-z]:[\\/]+Users[\\/]+)[^\\/]+/, "~").replace(/\\/g, "/")].filter(Boolean).join(" · ");
      lista.push({ grupo: "Sesiones de Code", txt: s.titulo || "Sesión", meta: meta, ico: "chat", aviso: s.estado === "necesita",
        fn: function () { ir("#code=" + s.id); }, peso: s.estado === "necesita" ? 2 : s.ocupado ? 1 : 0 });
    });
    var ags = window.JVCode && window.JVCode.agentes ? window.JVCode.agentes() : [];
    ags.filter(function (a) { return a.ocupado && a.tipo !== "equipo" && a.tipo !== "lab"; }).slice(0, 30).forEach(function (a) {
      lista.push({ grupo: "Agentes corriendo", txt: a.titulo || a.agente || "Agente", meta: [a.agente, a.maquina].filter(Boolean).join(" · "), ico: "mapa",
        fn: function () { if (window.JVCode.abrirAgente) window.JVCode.abrirAgente({ sesion: a.sesion || a.id, item: a.item }); } });
    });
    return lista;
  }

  /* ---------- La paleta ---------- */
  var caja = null, entrada = null, cuerpo = null, elegidos = [], cursor = 0, abierta = false;
  function armar() {
    entrada = h("input", { class: "pal-q", type: "search", placeholder: "Ir a… o hacer…", "aria-label": "Buscar comando, sección o sesión", autocomplete: "off", enterkeyhint: "go", spellcheck: "false" });
    cuerpo = h("div", { class: "pal-lista", role: "listbox", id: "pal-lista" });
    entrada.setAttribute("aria-controls", "pal-lista");
    caja = h("div", { class: "pal", role: "dialog", "aria-modal": "true", "aria-label": "Paleta de comandos", hidden: true },
      h("div", { class: "pal-fondo", onclick: cerrar }),
      h("div", { class: "pal-panel" }, h("div", { class: "pal-cab" }, J.icono("buscar"), entrada, h("kbd", { class: "pal-esc", text: "Esc" })), cuerpo,
        h("div", { class: "pal-pie" }, h("span", { text: "↑↓ elegir" }), h("span", { text: "↵ abrir" }), h("span", { text: "Ctrl+Shift+P" }))));
    document.body.append(caja);
    entrada.addEventListener("input", function () { cursor = 0; pintar(); });
    entrada.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); mover(e.key === "ArrowDown" ? 1 : -1); }
      else if (e.key === "Enter") { e.preventDefault(); ejecutar(elegidos[cursor]); }
      else if (e.key === "Tab") { e.preventDefault(); mover(e.shiftKey ? -1 : 1); }
    });
  }
  function mover(d) { if (!elegidos.length) return; cursor = (cursor + d + elegidos.length) % elegidos.length; marcar(); }
  function marcar() {
    Array.prototype.forEach.call(cuerpo.querySelectorAll(".pal-it"), function (el, i) {
      var si = i === cursor;
      el.setAttribute("aria-selected", String(si));
      if (si) { el.scrollIntoView({ block: "nearest" }); entrada.setAttribute("aria-activedescendant", el.id); }
    });
  }
  function pintar() {
    var q = normal(entrada.value.trim()), todos = opciones();
    elegidos = todos.map(function (o) { return { o: o, p: Math.max(puntaje(o.txt, q), puntaje(o.grupo + " " + o.txt, q) * 0.8, o.meta ? puntaje(o.meta, q) * 0.6 : 0) }; })
      .filter(function (x) { return x.p > 0; })
      .sort(function (a, b) { return q ? b.p - a.p || (b.o.peso || 0) - (a.o.peso || 0) : 0; })
      .slice(0, 40).map(function (x) { return x.o; });
    if (!q) {   // sin búsqueda: primero lo que te necesita, después en el orden de los grupos
      var orden = ["Acciones", "Sesiones de Code", "Agentes corriendo", "Ir a"];
      elegidos.sort(function (a, b) { return (b.aviso ? 1 : 0) - (a.aviso ? 1 : 0) || orden.indexOf(a.grupo) - orden.indexOf(b.grupo) || (b.peso || 0) - (a.peso || 0); });
    }
    var nodos = [], grupo = null;
    elegidos.forEach(function (o, i) {
      if (!q && o.grupo !== grupo) { grupo = o.grupo; nodos.push(h("div", { class: "pal-grupo", role: "presentation", text: o.aviso ? "Te necesita" : grupo })); }
      nodos.push(h("button", { class: "pal-it" + (o.aviso ? " aviso" : ""), id: "pal-it-" + i, type: "button", role: "option", "aria-selected": "false",
        onclick: function () { ejecutar(o); }, onpointermove: function () { if (cursor !== i) { cursor = i; marcar(); } } },
        h("span", { class: "pal-ico" }, J.icono(o.ico || "chev")),
        h("span", { class: "pal-txt" }, h("b", { text: o.txt }), o.meta ? h("small", { text: o.meta }) : null),
        o.atajo ? h("kbd", { text: o.atajo }) : null));
    });
    if (!elegidos.length) nodos.push(h("p", { class: "pal-vacio", text: "Nada con «" + entrada.value.trim() + "»" }));
    J.poner(cuerpo, nodos);
    cursor = Math.min(cursor, Math.max(0, elegidos.length - 1));
    marcar();
  }
  function abrir() {
    if (abierta) return;
    if (!caja) armar();
    abierta = true; caja.hidden = false; entrada.value = ""; cursor = 0;
    pintar(); refrescar();
    requestAnimationFrame(function () { caja.classList.add("in"); entrada.focus(); });
    J.abrirCapa(function () { abierta = false; caja.classList.remove("in"); caja.hidden = true; });
  }
  function cerrar() { if (abierta) J.cerrarCapa(); }
  function ejecutar(o) {
    if (!o) return;
    // primero se cierra la capa (history.back) y recién en el popstate se navega: si no, el atrás se come la navegación
    var hecho = false, correr = function () { if (hecho) return; hecho = true; window.removeEventListener("popstate", correr); o.fn(); };
    window.addEventListener("popstate", correr);
    cerrar();
    setTimeout(correr, 250);
  }
  document.addEventListener("keydown", function (e) {
    var p = (e.key === "p" || e.key === "P" || e.code === "KeyP") && (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey;
    if (!p) return;
    e.preventDefault();
    if (abierta) cerrar(); else abrir();
  });
  var boton = document.getElementById("btn-paleta");
  if (boton) boton.addEventListener("click", abrir);

  /* ---------- Atención: sesiones de Code que te necesitan o terminaron mientras estabas en otro lado ---------- */
  var antes = null, cartel = null, cartelT = 0;
  function refrescar() {
    if (document.hidden) return Promise.resolve();
    return J.api("/api/code/sesiones").then(function (d) {
      sesiones = (d.vivas || []).concat((d.anteriores || []).slice(0, 15));
      document.dispatchEvent(new CustomEvent("jv-red", { detail: { ok: true } }));   // orbe_vivo.js: hay conexión
      revisar(d.vivas || []);
      if (abierta) pintar();
    }).catch(function (e) {   // sin sesión o sin red: se reintenta en la próxima vuelta
      if (!e || !e.status) document.dispatchEvent(new CustomEvent("jv-red", { detail: { ok: false } }));   // sin respuesta del server = sin conexión (un 401/403 no lo es)
    });
  }
  function revisar(vivas) {
    var ahora = {}, necesitan = 0;
    vivas.forEach(function (s) { ahora[s.id] = s; if (s.estado === "necesita") necesitan++; });
    document.title = (necesitan ? "(" + necesitan + ") " : "") + "Astra";
    document.dispatchEvent(new CustomEvent("jv-code", { detail: {   // orbe_vivo.js: lo que corre, lo que te necesita y lo que falló
      ocupadas: vivas.filter(function (s) { return s.ocupado && s.estado !== "necesita"; }).length,   /* una que espera tu respuesta no está corriendo */ necesitan: necesitan, fallaron: vivas.filter(function (s) { return s.estado === "error" && antes && !(antes[s.id] && antes[s.id].estado === "error"); }).length } }));   // solo los que fallaron desde la vuelta anterior: un error viejo no tiñe de rojo lo que termina bien
    var bc = document.querySelector('#modo button[data-modo="code"]'), fc = document.querySelector('#nav button.fila-modo[data-go="code"]');
    if (fc) fc.classList.toggle("atencion", !!necesitan);
    if (bc) { bc.classList.toggle("atencion", !!necesitan); bc.setAttribute("aria-label", necesitan ? "Code: " + necesitan + (necesitan === 1 ? " sesión te necesita" : " sesiones te necesitan") : "Code"); }
    if (antes) {
      vivas.forEach(function (s) {
        var a = antes[s.id], mirando = location.hash === "#code=" + s.id && !document.hidden;
        if (mirando || !a) return;
        if (s.estado === "necesita" && a.estado !== "necesita") avisar("Te necesita", s);
        else if (a.ocupado && !s.ocupado && s.estado !== "necesita") avisar("Terminó", s);
      });
    }
    antes = ahora;
  }
  function avisar(que, s) {
    if (cartel) cartel.remove();
    clearTimeout(cartelT);
    cartel = h("button", { class: "atencion-cartel" + (que === "Te necesita" ? " necesita" : ""), type: "button", role: "status",
      onclick: function () { quitar(); ir("#code=" + s.id); } },
      h("span", { class: "atencion-punto", "aria-hidden": "true" }),
      h("span", { class: "atencion-txt" }, h("b", { text: que }), h("span", { text: s.titulo || "Sesión de Code" })),
      h("span", { class: "atencion-ver", text: "Ver" }));
    document.body.append(cartel);
    try { if (navigator.vibrate) navigator.vibrate(que === "Te necesita" ? [12, 60, 12] : 10); } catch (_) { /* sin vibración */ }
    cartelT = setTimeout(quitar, que === "Te necesita" ? 12000 : 6000);
  }
  function quitar() { if (!cartel) return; var c = cartel; cartel = null; c.classList.add("fuera"); setTimeout(function () { c.remove(); }, 250); }
  // Notificaciones que ya no hacen falta: al mirar una sesión se cierra la suya (tag code-<id>); al entrar al Chat o
  // a Avisos, las de avisos. Así no quedan apiladas en el celu cosas que ya viste o contestaste en la app.
  function limpiarNotificaciones() {
    if (!("serviceWorker" in navigator) || document.hidden) return;
    var hs = location.hash, ses = (/^#code=([\w:.-]+)/.exec(hs) || [])[1], avisos = /^#(chat|avisos|m=)/.test(hs) || hs === "";
    if (!ses && !avisos) return;
    navigator.serviceWorker.getRegistration().then(function (r) { return r ? r.getNotifications() : []; }).then(function (ns) {
      ns.forEach(function (n) {
        var tag = n.tag || "";
        if ((ses && tag === "code-" + ses) || (avisos && (/^aviso-/.test(tag) || !tag))) n.close();
      });
    }).catch(function () { /* sin permiso de notificaciones */ });
  }
  window.addEventListener("hashchange", limpiarNotificaciones);
  document.addEventListener("visibilitychange", limpiarNotificaciones);
  setTimeout(limpiarNotificaciones, 1500);
  setInterval(refrescar, 15000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) refrescar(); });
  setTimeout(refrescar, 3000);

  window.JVPaleta = { abrir: abrir, cerrar: cerrar, refrescar: refrescar };
})();
