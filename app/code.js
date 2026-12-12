/* Modo Code: chat con Claude corriendo en el server (code_puente.py, detrás de /api/code/*). Usa los helpers de app.js (window.JV).
   Igual que app.js: todo lo que llega del server se pone con textContent o nodos de texto, nunca con innerHTML. */
(function () {
  "use strict";

  var J = window.JV, h = J.h, poner = J.poner, icono = J.icono, api = J.api, toast = J.toast, ls = J.ls;
  function soloCode() { return !!(J.soloCode && J.soloCode()); }   // permiso "code": sin terminal y con Orchestrator como único agente
  var raiz = document.getElementById("code-app");
  var MODELOS_TODOS = [["opus", "Opus 5.5"], ["fable", "Fable 5.2"], ["sonnet", "Sonnet 5.5"], ["haiku", "Haiku 5.5"], ["opusplan", "Opus plan"], ["deepseek", "DeepSeek"], ["orchestrator", "Orchestrator"]];   // fable: temporal, sacarlo después del 16-nov
  function modelos() { return soloCode() ? [["orchestrator", "Orchestrator"]] : MODELOS_TODOS; }
  var ESFUERZOS = [["low", "Bajo"], ["medium", "Medio"], ["high", "Alto"], ["xhigh", "Muy alto"], ["max", "Máximo"]];
  var MODOS = [["auto", "Auto"], ["manual", "Manual"], ["acceptEdits", "Aceptar ediciones"], ["plan", "Plan"], ["bypassPermissions", "Bypass"]];
  // Mientras piensa rota una palabra; al terminar queda la misma en pasado.
  var PALABRAS = [["Rumiando", "Rumió"], ["Maquinando", "Maquinó"], ["Cranqueando", "Cranqueó"], ["Chamuyándose el código", "Se chamuyó el código"],
    ["Atando cabos", "Ató cabos"], ["Craneando", "Craneó"], ["Desenredando", "Desenredó"], ["Hilando fino", "Hiló fino"], ["Masticando", "Masticó"]];
  var ESTADOS = { necesita: "Te necesita", herramienta: "Usando", escribiendo: "Escribiendo", error: "Se cortó", reposo: "Listo", sin_cupo: "Sin cupo" };
  // Se muestra en el picker: distingue el front nuevo del cacheado por el service worker. Tiene que
  // coincidir con VERSION de sw.js (lo chequea app_dev/test_picker.js).
  var VER_PICKER = "v346";

  var C = {
    sub: "bandeja", lista: null, error: null, timerLista: 0, pidiendoLista: null,
    id: null, items: new Map(), nodos: new Map(), orden: [], seq: 0, ses: null, cupo: {}, cola: [], gen: 0, ctl: null,
    abiertos: {}, comandos: null, imagenes: [], archivos: [], subiendoArch: 0, carpeta: null, pidiendoCarpeta: false, carpetaReq: 0, palabra: 0, alFondo: true, mostrado: new Map(), animando: {}, revela: new Map(),
    ocModelos: null, ocMaquinas: null, ocPide: "",   // ocPide: la máquina cuyo catálogo se está pidiendo ahora
    ags: [], agSeq: 0, agCtl: null, agBtn: null, agHoja: null, irA: null, agCaido: false, agCuerpo: null, agCuenta: null,
    agMap: {},       // id -> fila del feed: el long-poll manda solo lo que cambió desde la vuelta anterior
    cli: Math.random().toString(36).slice(2),   // quién pide: con esto el puente sabe qué mandar por diferencia
    verEsc: false,   // la bandeja muestra las "anteriores" escondidas (apagadas) o no
    ancho2: false,   // pantalla ancha (>= 820 px): el chat va con la lista de sesiones a la izquierda
    sel: null,       // modo selección: null = apagado; si no, {} con los ids elegidos como claves
    selTxt: false,   // hay selección nativa de texto dentro del log: no forzar scroll ni re-renderizar
    i0: 0, hayMas: false, masBtn: null, viejos: false,   // ventana de la charla: desde qué ítem arranca y qué falta arriba

    armado: 0,       // cuándo se tocó el tachito para confirmar el cierre (0 = sin armar)
    ultima: null,    // la sesión que estaba abierta al salir (la reanuda #code)
    borradores: cargarBorradores()   // id de sesión -> lo escrito sin mandar (persiste en localStorage)
  };

  function cargarBorradores() { try { var raw = ls.get("jv_code_borradores"); if (!raw) return {}; var o = JSON.parse(raw); return (o && typeof o === "object" && !Array.isArray(o)) ? o : {}; } catch (_) { return {}; } }
  function guardarBorradores() { try { ls.set("jv_code_borradores", JSON.stringify(C.borradores || {})); } catch (_) { /* sin almacenamiento */ } }

  function etiqueta(lista, v) { var x = lista.filter(function (p) { return p[0] === v; })[0]; return x ? x[1] : v; }
  // El modelo corto para mostrar: "sonnet" o el id crudo ("claude-sonnet-5-5") -> "Sonnet 5.5".
  function etiquetaModelo(v) {
    var x = String(v || ""), t = etiqueta(modelos(), x);
    if (t !== x) return t;
    var m = /(opusplan|sonnet|haiku|deepseek|orchestrator|opus|fable)/i.exec(x);
    return m ? etiqueta(modelos(), m[1].toLowerCase()) : x;
  }
  function corto(ruta) { return (ruta || "").replace(/^\/home\/[^/]+/, "~").replace(/^[A-Za-z]:\\Users\\[^\\]+/i, "~"); }
  function miles(n) { return n >= 1e6 ? (n / 1e6).toFixed(1).replace(".", ",") + " M" : n >= 1000 ? Math.round(n / 1000) + " k" : String(n); }
  function hace(ts) {
    var s = Date.now() / 1000 - ts;
    return s < 60 ? "recién" : s < 3600 ? Math.floor(s / 60) + " min" : s < 86400 ? Math.floor(s / 3600) + " h" : Math.floor(s / 86400) + " d";
  }
  function hora(ts) { var d = new Date(ts * 1000); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
  function pct(x) { return Math.round((x || 0) * 100) + "%"; }
  function vencido(w) { return w.reset * 1000 < Date.now(); }   // la ventana ya se reinició: lo medido quedó viejo
  function atras() { var i = icono("chev"); i.classList.add("atras"); return i; }

  /* ---------- Modelos de opencode (Orchestrator): lista, esfuerzo y el último que se eligió ---------- */
  var ULT_OC = "jv_code_ocmodelo";    // al tocar Orchestrator sin abrir la lista se usa este
  var ETQ_VARIANTE = { "": "Por defecto", none: "Ninguno", minimal: "Mínimo", low: "Bajo", medium: "Medio", high: "Alto", xhigh: "Muy alto", max: "Máximo" };
  function ultimoOc() { return ls.get(ULT_OC) || "auto"; }
  var OC_MAQ = "";    // de qué máquina es la lista que hay en C.ocModelos ("" = todavía no hay)
  function maquinaElegida() { return (elegido && elegido.maquina) || "servidor"; }
  function traerModelosOc(maq) {
    var maquina = maq || maquinaElegida();
    if (C.ocModelos && OC_MAQ === maquina) return Promise.resolve(C.ocModelos);
    return api("/api/code/modelos_oc?maquina=" + encodeURIComponent(maquina)).then(function (r) {
      C.ocMaquinas = r.maquinas && r.maquinas.length ? r.maquinas : ["servidor"];   // backend viejo sin el campo: queda solo servidor
      if (C.ocMaquinas.indexOf(elegido.maquina) < 0) { elegido.maquina = C.ocMaquinas[0]; ls.set("jv_code_maquina", elegido.maquina); }   // la guardada no es de este usuario
      C.ocModelos = r.modelos && r.modelos.length ? r.modelos : null;   // vacío = esa máquina no contestó: no se cachea
      OC_MAQ = C.ocModelos ? maquina : "";
      if (!C.ocModelos) {
        toast(r.error || "No pude traer los modelos de " + maquina + ".");
        return [];
      }
      if (maquina === maquinaElegida() && !modeloOc(elegido.ocmodelo)) {   // el guardado no está en esta máquina: el primero de la lista (o auto)
        elegido.ocmodelo = modeloOc("auto") ? "auto" : C.ocModelos[0].id;
        ls.set(ULT_OC, elegido.ocmodelo);
      }
      return C.ocModelos;   // el listado de carpetas no se re-pide: el primer pedido ya iba con la máquina elegida
    }, function (e) {   // el pedido falló: no queda cacheada la lista de esa máquina, el próximo reintenta
      if (OC_MAQ === maquina) { C.ocModelos = null; OC_MAQ = ""; }
      C.ocMaquinas = C.ocMaquinas && C.ocMaquinas.length ? C.ocMaquinas : ["servidor"];
      throw e;
    });
  }
  function maquinasOc() { return C.ocMaquinas && C.ocMaquinas.length ? C.ocMaquinas : ["servidor"]; }
  function modeloOc(id) { return (C.ocModelos || []).filter(function (m) { return m.id === id; })[0]; }
  function nombreOc(id) { var m = modeloOc(id); return m ? m.nombre : id; }
  function variantes(id) {   // [valor, etiqueta] del esfuerzo de ese modelo; vacío si no tiene
    var m = modeloOc(id);
    return m && m.variantes.length ? [["", ETQ_VARIANTE[""]]].concat(m.variantes.map(function (v) { return [v, ETQ_VARIANTE[v] || v]; })) : [];
  }
  function listaModelosOc(actual, alElegir, maquina) {
    traerModelosOc(maquina).then(function (ms) {
      if (!ms.length) return;   // esa máquina no contestó: el toast ya avisó, no se abre una lista vacía
      var opciones = [];
      [["Zen", "opencode"], ["Kilo", "kilo"]].forEach(function (g) {   // el grupo es el proveedor real: los ids no traen prefijo
        var del = ms.filter(function (m) { return m.provider === g[1]; });
        if (!del.length) return;   // la máquina no declara ese proveedor: sin grupo vacío
        opciones.push(g[0]);       // un string es el título de la sección en la hoja
        del.forEach(function (m) { opciones.push([m.nombre, m.id, function () { ls.set(ULT_OC, m.id); alElegir(m.id); }, m.id === actual]); });
      });
      opciones.push(["← Volver", "", null, false]);
      hoja("Modelo de Orchestrator", opciones);
    }).catch(function (e) { toast(J.textoError(e, "No pude traer los modelos.")); });
  }

  /* ---------- Markdown chico (bloques de código, títulos, listas, negrita, código y enlaces) ---------- */
  function enLinea(txt) {
    var out = [], re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, m, i = 0;
    while ((m = re.exec(txt))) {
      if (m.index > i) out.push(txt.slice(i, m.index));
      if (m[1]) out.push(h("code", { text: m[1].slice(1, -1) }));
      else if (m[2]) out.push(h("b", { text: m[2].slice(2, -2) }));
      else out.push(h("a", { href: m[4], target: "_blank", rel: "noopener noreferrer", text: m[3] }));
      i = re.lastIndex;
    }
    if (i < txt.length) out.push(txt.slice(i));
    return out;
  }
  function md(txt) {
    var cont = h("div", { class: "cd-md" }), partes = (txt || "").split(/^```([^\n]*)\n?/m), lista = null, sub = null, parrafo = [];   // [texto, lenguaje, código, (cierre), texto, …]
    function cerrarParrafo() { if (parrafo.length) { cont.append(h("p", null, enLinea(parrafo.join("\n")))); parrafo = []; } }
    partes.forEach(function (p, n) {
      // cada fence (la que abre y la que cierra) deja su captura: el ciclo es texto, lenguaje, código, cierre
      if (n % 4 === 1 || n % 4 === 3) return;
      if (n % 4 === 2) {
        cerrarParrafo(); lista = null;
        var codigo = p.replace(/\n$/, ""), lang = partes[n - 1] || "";
        cont.append(window.JVCodigo ? window.JVCodigo.bloque(codigo, lang, { correr: C.ses && !C.ses.lectura ? correrComando : null })
          : h("pre", null, h("code", { text: codigo })));
        return;
      }
      p.split("\n").forEach(function (l) {
        var t = /^(#{1,4})\s+(.*)/.exec(l), li = /^(\s*)(?:[-*]|(\d+)[.)])\s+(.*)/.exec(l);
        if (t) { cerrarParrafo(); lista = sub = null; cont.append(h("h4", null, enLinea(t[2]))); }
        else if (li && li[1].length >= 2 && lista && lista.lastChild) {   // sublista: va adentro del ítem de arriba
          if (!sub) { sub = h(li[2] ? "ol" : "ul"); lista.lastChild.append(sub); }
          sub.append(h("li", null, enLinea(li[3])));
        } else if (li) {
          cerrarParrafo(); sub = null;
          var tipo = li[2] ? "OL" : "UL";
          if (!lista || lista.tagName !== tipo) { lista = h(tipo.toLowerCase(), li[2] && li[2] !== "1" ? { start: li[2] } : null); cont.append(lista); }
          lista.append(h("li", null, enLinea(li[3])));
        } else if (!l.trim()) { cerrarParrafo(); }   // una línea en blanco no corta la lista (sigue la numeración)
        else if (/^\s{2,}\S/.test(l) && lista && lista.lastChild) { sub = null; lista.lastChild.append(h("p", null, enLinea(l.trim()))); }
        else { lista = sub = null; parrafo.push(l); }
      });
      cerrarParrafo();
    });
    return cont;
  }

  /* ---------- Navegación ---------- */
  function mostrar(sub, id) {
    relojar();
    clearInterval(C.timerLista);       // antes de cualquier return: reanudar también sale de la bandeja
    C.ancho2 = matchMedia("(min-width: 820px)").matches;   // a partir de 820 px el chat va con la lista a la izquierda
    raiz.classList.remove("cd-2col");   // solo la charla ancha lo vuelve a poner (armarChat)
    if (sub === "reanudar") {          // #code a secas: se vuelve a la sesión que estaba abierta
      if (!C.ultima) sub = "bandeja";
      else {
        var ses = C.ultima;
        C.sub = "chat";
        // sin entrada nueva: con location.hash, "atrás" volvía a #code, que reanudaba y mandaba adelante otra vez
        if (location.hash !== "#code=" + ses) J.reemplazarHash("#code=" + ses);
        return abrir(ses);
      }
    }
    if (sub === "term" && soloCode()) sub = "bandeja";   // permiso "code": sin terminal
    if (sub !== "chat" && C.ctl) { C.gen++; C.ctl.abort(); C.ctl = null; C.id = null; }
    C.sub = sub;
    var term = sub === "term";
    document.getElementById("term-cab").hidden = !term;
    document.getElementById("term-marcos").hidden = !term;
    document.getElementById("term-barra").hidden = !term;
    document.getElementById("term-caja").hidden = true;   // la prende pintarCode() si hay una terminal y el modo es Caja
    raiz.classList.toggle("en-term", term);
    if (term) { poner(raiz, h("div", { class: "cd-cab" }, volver("Sesiones", "#code-bandeja"), h("span", { class: "cd-tit", text: "Terminal" }))); J.terminal(); return; }
    bucleAgentes();
    if (sub === "nueva") return pintarNueva();
    if (sub === "chat") return abrir(id);
    pintarBandeja(); cargarLista();
    C.timerLista = setInterval(function () { if (!document.hidden) cargarLista(); }, 6000);
  }
  // "‹ Sesiones" vuelve a donde estabas si llegaste desde otro lado (Pizarrón, Avisos, otra charla): dice su nombre
  // y hace history.back(); si se entró directo, va al padre de siempre.
  function volver(txt, hash) {
    var o = J.origen ? J.origen() : null;
    if (o) txt = o.nombre;
    return h("button", { class: "cd-volver", type: "button", "aria-label": "Volver a " + txt,
      onclick: function () { if (J.volverA) J.volverA(hash); else location.hash = hash; } }, atras(), txt);
  }
  // El corte de 820 px se reacomoda solo si cambia el ancho sin navegar (achicar la ventana, girar la tablet).
  // Se registra una sola vez, no dentro de mostrar().
  var anchoPc = matchMedia("(min-width: 820px)");
  anchoPc.addEventListener("change", function (e) {
    C.ancho2 = e.matches;
    if (C.sub === "chat" && C.id) {   // se suelta el ctl: si no, abrir sale temprano por C.id === id
      if (C.ctl) C.ctl.abort();
      C.ctl = null;
      abrir(C.id);
    } else if (C.sub === "bandeja") pintarBandeja();
  });
  // Volver a la app: el long-poll pudo quedar colgado mientras el celu dormía. Se corta y se vuelve a pedir desde el
  // mismo punto (no se rearma la charla: llega solo lo nuevo), y la lista se refresca. Sin tocar el estado "del medio".
  function reenganchar() {
    if (document.hidden) return;
    if (C.sub === "chat" && C.id && C.ctl) { C.gen++; C.ctl.abort(); bucle(C.gen, C.id); }
    if (C.sub === "bandeja" || (C.sub === "chat" && C.ancho2)) cargarLista();
  }
  document.addEventListener("visibilitychange", reenganchar);
  window.addEventListener("pageshow", function (e) { if (e.persisted) reenganchar(); });   // vuelta desde la caché del navegador
  window.addEventListener("online", reenganchar);
  // Ctrl+K (Cmd+K en Mac) abre "Sesión nueva", pero solo con el modo Code a la vista: desde otra vista
  // (Panel, Chat, Pizarrón) no hace nada. Se registra una sola vez, al cargar el módulo.
  document.addEventListener("keydown", function (e) {
    if ((e.key !== "k" && e.key !== "K") || (!e.ctrlKey && !e.metaKey) || e.altKey || e.shiftKey) return;
    if (!raiz.offsetParent) return;   // el modo Code está oculto: el atajo es de esta vista
    e.preventDefault();
    location.hash = "#code-nueva";    // el mismo destino que el botón "Nueva sesión" de la bandeja
  });

  /* ---------- Bandeja: sesiones abiertas y anteriores ---------- */
  function cargarLista() {
    if (C.pidiendoLista) return C.pidiendoLista;   // al entrar la piden la barra y la bandeja a la vez: sale un solo pedido
    C.listaT = Date.now();   // hora del último intento (falle o no): la barra no vuelve a pedir antes de 15 s
    return (C.pidiendoLista = api("/api/code/sesiones").then(function (d) { avisarNecesita(d); C.lista = d; C.error = null; C.cupo = d.cupo || {}; (d.cierres || []).forEach(function (c) { if (c && c.texto) toast(c.texto); }); })
      .catch(function (e) { C.error = e.codigo === "sin_huella" ? "huella" : J.textoError(e, "No pude cargar las sesiones."); })
      .then(function () {
        C.pidiendoLista = null;
        repintarBarra();
        if (C.sub === "bandeja") pintarBandeja();
      }));
  }
  function trabajando(s) { return s.ocupado || s.fondo > 0; }   // una tarea en segundo plano viva también es trabajo
  function avisarNecesita(d) {   // suena (si el dueño lo prendió) cuando una sesión pasa a "te necesita"; la primera carga no suena
    var antes = C.estados, ahora = {};
    (d.vivas || []).forEach(function (s) { ahora[s.id] = s.estado; if (antes && s.estado === "necesita" && antes[s.id] !== "necesita" && window.JVSonido) window.JVSonido.evento("necesita"); });
    C.estados = ahora;
  }
  function rango(s) { return s.estado === "necesita" ? 0 : s.nuevo ? 1 : trabajando(s) ? 2 : 3; }
  // Toque largo (~600 ms) o clic derecho: llama `abrir` y devuelve si el click que sigue tiene que ignorarse.
  // Mismo patrón que los sugeridos de app.js: el flag se limpia en el pointerdown siguiente.
  function conLargo(el, abrir) {
    var t = 0, largo = false;
    el.addEventListener("pointerdown", function () { largo = false; t = setTimeout(function () { largo = true; if (navigator.vibrate) navigator.vibrate(12); abrir(); }, 600); });
    ["pointerup", "pointerleave", "pointercancel"].forEach(function (n) { el.addEventListener(n, function () { clearTimeout(t); }); });
    el.addEventListener("contextmenu", function (e) { e.preventDefault(); clearTimeout(t); if (!largo) abrir(); });
    return function () { return largo; };
  }
  function entrarSel() {   // toque largo (o clic derecho) en una fila: la bandeja pasa a modo selección
    if (C.sub === "chat" && C.ancho2) return;   // el modo selección es de la bandeja: en el lateral ancho no hace nada
    if (!C.sel) { C.sel = {}; pintarBandeja(); }
  }
  // Parte las elegidas: las que hay que esconder (anteriores), cerrar (abiertas) y volver a mostrar (escondidas a la vista).
  function repartir(vivas, anteriores, escondidas, verEsc) {
    var esc = (escondidas || []).map(function (a) { return a.id; });
    var abiertas = (vivas || []).map(function (s) { return s.id; });
    var viejas = (anteriores || []).map(function (a) { return a.id; }).concat(verEsc ? esc : []);
    var elegidas = Object.keys(C.sel || {}).filter(function (id) { return abiertas.indexOf(id) >= 0 || viejas.indexOf(id) >= 0; });
    return {
      n: elegidas.length,
      aEsconder: elegidas.filter(function (id) { return viejas.indexOf(id) >= 0 && esc.indexOf(id) < 0; }),
      aCerrar: elegidas.filter(function (id) { return abiertas.indexOf(id) >= 0; }),
      aMostrar: elegidas.filter(function (id) { return esc.indexOf(id) >= 0; }),
      esc: esc.length
    };
  }
  // Tocar un circulito no repinta la bandeja (eso mandaba la página arriba): se actualiza esa fila y la barra.
  function marcar(id) {
    if (!C.sel) return;
    if (C.sel[id]) delete C.sel[id]; else C.sel[id] = true;
    var d = C.lista || {}, r = repartir(d.vivas, d.anteriores, d.escondidas, C.verEsc);
    var fila = raiz.querySelector('[data-ses="' + id + '"]');
    if (fila) {
      fila.setAttribute("aria-pressed", C.sel[id] ? "true" : "false");
      var radio = fila.querySelector(".cd-radio");
      if (radio) {
        radio.setAttribute("aria-checked", C.sel[id] ? "true" : "false");
        radio.replaceChildren();
        if (C.sel[id]) radio.append(icono("check"));
      }
    }
    var n = raiz.querySelector(".cd-sel-n");
    if (n) n.textContent = r.n + (r.n === 1 ? " seleccionada" : " seleccionadas");
    var bMostrar = raiz.querySelector('[data-sel="mostrar"]');
    if (bMostrar) bMostrar.disabled = !r.aMostrar.length;
    var bBorrar = raiz.querySelector('[data-sel="borrar"]');
    if (bBorrar) {
      bBorrar.disabled = !r.n;
      bBorrar.classList.remove("armed");
      bBorrar.setAttribute("aria-label", r.aCerrar.length ? "Cerrar las abiertas elegidas" : "Esconder las elegidas");
    }
    C.armado = 0;
  }
  function esconder(ids, oculta) {
    C.sel = null;
    return api("/api/code/esconder", { method: "POST", body: { ids: ids, oculta: oculta } })
      .then(cargarLista).catch(function (e) { toast(J.textoError(e, "No pude cambiar la lista.")); });
  }
  function filaViva(s) {
    var punto = s.estado === "necesita" || s.estado === "sin_cupo" ? "warn" : s.estado === "error" ? "bad" : s.nuevo ? "nuevo" : trabajando(s) ? "ok" : "idle";
    var que = s.estado === "necesita" ? "Te necesita" : s.estado === "sin_cupo" ? "Sin cupo hasta las " + hora(s.sin_cupo) : trabajando(s) ? "Trabajando" : s.estado === "error" ? "Se cortó" : s.nuevo ? "Terminó · sin ver" : s.estado === "termino" ? "Terminó" : "En espera";
    var largo = null, marcada = !!(C.sel && C.sel[s.id]);
    var b = h("button", { class: "row cd-ses" + (s.nuevo ? " nuevo" : ""), type: "button", "data-ses": s.id, "aria-pressed": C.sel ? (marcada ? "true" : "false") : null,
      onclick: function () { if (largo && largo()) return; if (C.sel) return marcar(s.id); location.hash = "#code=" + s.id; } },
      C.sel ? h("span", { class: "cd-radio", "aria-checked": marcada ? "true" : "false" }, marcada ? icono("check") : null) : null,
      h("span", { class: "dot " + punto }),
      h("span", { class: "cd-ses-txt" }, h("b", { text: s.titulo || "Sesión nueva" }), h("small", { text: corto(s.cwd) + " · " + etiqueta(modelos(), s.modelo) + (s.modelo === "orchestrator" && s.oc_modelo ? " · " + s.oc_modelo : "") + (s.maquina && s.maquina !== "servidor" ? " · desde " + s.maquina : "") + (s.fondo ? " · " + s.fondo + " en segundo plano" : "") })),
      h("span", { class: "cd-ses-der" }, h("span", { class: punto === "warn" || punto === "bad" || punto === "nuevo" ? punto : "", text: que }), h("small", { text: hace(s.ultimo) })));
    largo = conLargo(b, entrarSel);
    return b;
  }
  function filaVieja(a, oc) {   // una anterior en disco: toque corto la retoma (o la marca en modo selección)
    var largo = null, marcada = !!(C.sel && C.sel[a.id]);
    var b = h("button", { class: "row cd-ses" + (oc ? " escondida" : ""), type: "button", "data-ses": a.id, "aria-pressed": marcada ? "true" : "false",
      onclick: function (e) { if (largo && largo()) return; if (C.sel) marcar(a.id); else retomar(a.id, e.currentTarget); } },
      C.sel ? h("span", { class: "cd-radio", "aria-checked": marcada ? "true" : "false" }, marcada ? icono("check") : null) : null,
      h("span", { class: "dot idle" }),
      h("span", { class: "cd-ses-txt" }, h("b", { text: a.titulo }), h("small", { text: corto(a.cwd) })),
      h("span", { class: "cd-ses-der" }, h("small", { text: hace(a.fecha) })));
    largo = conLargo(b, entrarSel);
    return b;
  }
  function barraSel(d) {   // modo selección: cancelar, cuántas hay, esconder/cerrar las elegidas y volver a mostrar las escondidas
    var r = repartir(d.vivas, d.anteriores, d.escondidas, C.verEsc);
    return h("div", { class: "barra cd-acciones" },
      h("button", { class: "btn ghost", type: "button", onclick: function () { C.sel = null; C.armado = 0; pintarBandeja(); } }, icono("x"), "Cancelar"),
      h("span", { class: "cd-sel-n", text: r.n + (r.n === 1 ? " seleccionada" : " seleccionadas") }),
      h("span", { class: "grow" }),
      r.esc ? h("button", { class: "btn ghost", type: "button", "data-sel": "mostrar", "aria-label": "Volver a mostrar las elegidas", disabled: !r.aMostrar.length,
        onclick: function () { esconder(r.aMostrar, false); } }, icono("volver")) : null,
      h("button", { class: "btn danger" + (C.armado ? " armed" : ""), type: "button", "data-sel": "borrar",
        "aria-label": r.aCerrar.length ? "Cerrar las abiertas elegidas" : "Esconder las elegidas", disabled: !r.n,
        onclick: ejecutarSel }, icono("basura")));
  }
  // El tachito: esconde las anteriores elegidas y cierra las abiertas elegidas. Si hay alguna abierta, el primer toque
  // sólo arma (rojo) y el segundo, dentro de 3 s, cierra: cerrar una sesión en curso no se deshace.
  function ejecutarSel() {
    if (!C.sel) return;
    var d = C.lista || {}, r = repartir(d.vivas, d.anteriores, d.escondidas, C.verEsc);
    if (!r.n) return;
    var armado = C.armado && Date.now() - C.armado < 3000;
    if (r.aCerrar.length && !armado) {
      C.armado = Date.now();
      var b = raiz.querySelector('[data-sel="borrar"]');
      if (b) b.classList.add("armed");
      if (navigator.vibrate) navigator.vibrate(12);
      setTimeout(function () {   // si no vuelve a tocar en 3 s, el tachito vuelve a su estado normal
        if (!C.armado || Date.now() - C.armado < 3000) return;
        C.armado = 0;
        var x = raiz.querySelector('[data-sel="borrar"]');
        if (x) x.classList.remove("armed");
      }, 3100);
      return;
    }
    C.armado = 0;
    C.sel = null;
    var escondidas = 0, cerradas = 0, p = Promise.resolve();
    r.aCerrar.forEach(function (id) {
      p = p.then(function () {
        return api("/api/code/accion", { method: "POST", body: { id: id, accion: "cerrar" } }).then(function () { cerradas++; });
      });
    });
    if (r.aEsconder.length) {
      p = p.then(function () {
        return api("/api/code/esconder", { method: "POST", body: { ids: r.aEsconder, oculta: true } }).then(function () { escondidas = r.aEsconder.length; });
      });
    }
    return p.then(cargarLista).then(function () {
      var partes = [];
      if (escondidas) partes.push(escondidas + (escondidas === 1 ? " escondida" : " escondidas"));
      if (cerradas) partes.push(cerradas + (cerradas === 1 ? " cerrada" : " cerradas"));
      if (partes.length) toast(partes.join(" · "));
    }).catch(function (e) { toast(J.textoError(e, "No pude cambiar la lista.")); });
  }
  // "¿Qué construimos?": lo primero que se ve sin sesión abierta. Un campo grande para contar la idea, la carpeta y el modelo a la vista
  // (tocarlos abre "Sesión nueva" para cambiarlos) y "Empezar", que crea la sesión con lo último elegido y le manda el mensaje.
  function heroNuevo() {
    var cwd = ls.get("jv_code_cwd") || "";
    var campo = h("textarea", { class: "cd-hero-campo", rows: "2", placeholder: "Describí lo que querés construir", "aria-label": "Qué construir", enterkeyhint: "send" });
    var ir = h("button", { class: "cd-hero-ir", type: "button", "aria-label": "Empezar", title: "Empezar", disabled: true }, icono("send"));
    var ocupado = false;
    function lista() { ir.disabled = ocupado || !campo.value.trim(); }
    function empezar() {
      var t = campo.value.trim();
      if (!t || ocupado) return;
      if (!cwd) { C.textoInicial = t; location.hash = "#code-nueva"; return; }   // todavía no eligió carpeta: se la pide con el mensaje guardado
      ocupado = true; lista(); ir.classList.add("ocupado");
      crearSesion(cwd, t).then(function (hecho) { ocupado = false; ir.classList.remove("ocupado"); if (hecho !== false) { campo.value = ""; C.hero = null; } lista(); });   // creada: el campo vuelve a nacer vacío
    }
    campo.addEventListener("input", function () { campo.style.height = "auto"; campo.style.height = Math.min(campo.scrollHeight, 220) + "px"; lista(); });
    campo.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      if (matchMedia("(pointer: coarse)").matches && !e.ctrlKey && !e.metaKey) return;   // en el celu Enter es salto de línea
      e.preventDefault(); empezar();
    });
    ir.addEventListener("click", empezar);
    var aNueva = function () { location.hash = "#code-nueva"; };
    var chipCarpeta = h("span", { class: "cd-hero-chip-t", text: cwd ? corto(cwd) : "Elegir carpeta" });
    var chips = h("div", { class: "cd-hero-chips" },
      h("button", { class: "cd-hero-chip", type: "button", "data-chip": "carpeta", title: "Elegir la carpeta", onclick: function () {
        selectorCarpeta(function (ruta) { cwd = ruta; chipCarpeta.textContent = corto(ruta); });   // la hoja del explorador: elige y el chip queda con la carpeta
      } }, icono("folder"), chipCarpeta),
      soloCode() ? null : h("button", { class: "cd-hero-chip", type: "button", "data-chip": "modelo", title: "Elegir el agente", onclick: aNueva }, icono("config"), h("span", { class: "cd-hero-chip-t", text: etiquetaModelo(elegido.modelo) })));
    return h("section", { class: "cd-hero", "aria-label": "Empezar algo nuevo" },
      h("h2", { class: "cd-hero-titulo", text: "¿Qué construimos?" }),
      h("div", { class: "cd-hero-comp" }, campo, h("div", { class: "cd-hero-pie" }, chips, ir)));
  }
  function pintarBandeja() {
    var sc = raiz.querySelector(".cd-scroll"), top = sc ? sc.scrollTop : 0;
    var d = C.lista, cab = C.sel ? barraSel(d || {}) : h("div", { class: "barra cd-acciones" },
      J.boton("Nueva sesión", "primary", function () { location.hash = "#code-nueva"; }),
      soloCode() ? null : h("button", { class: "btn ghost cd-term-btn", type: "button", "aria-label": "Terminal", onclick: function () { location.hash = "#code-term"; } }, icono("terminal")),
      botonAgentes(), h("span", { class: "grow" }), cupo());
    if (!d) {
      poner(raiz, h("div", { class: "cd-scroll pad" }, cab, C.error === "huella"
        ? h("div", { class: "vacio" }, h("b", { text: "Code pide huella o código" }), "Entre con la huella, o confirme con el código de su autenticador.",
          h("div", null, J.boton("Usar código del autenticador", "", function () { J.usarCodigo().then(function (v) { if (v) { C.error = null; cargarLista(); } }); })))
        : C.error ? h("div", { class: "vacio" }, h("b", { text: "No pude cargar las sesiones" }), C.error,
          h("div", null, J.boton("Reintentar", "ghost", cargarLista)))
        : h("div", { class: "esqueleto" })));
      var s0 = raiz.querySelector(".cd-scroll");
      if (s0) s0.scrollTop = top;
      return;
    }
    var tarj = h("div", { class: "cd-tarjetas" }, C.ancho2 ? listaAtencion(d) : construirLista(d));
    // el campo de "¿Qué construimos?" no se vuelve a crear mientras tenga texto o foco: la bandeja se repinta sola cada pocos
    // segundos (sesiones, agentes) y antes borraba lo que el dueño estaba escribiendo. Se cambia solo lo de alrededor.
    var h0 = C.hero, campo0 = h0 && h0.querySelector(".cd-hero-campo");
    if (!C.sel && h0 && sc && h0.parentNode === sc && sc.children.length === 3 && sc.children[1] === h0 && (campo0.value || h0.contains(document.activeElement))) {
      sc.replaceChild(cab, sc.children[0]); sc.replaceChild(tarj, sc.children[2]);
      return;
    }
    C.hero = C.sel ? null : heroNuevo();
    poner(raiz, h("div", { class: "cd-scroll pad" }, cab, C.hero, tarj));   // ancho: la lista completa vive en el lateral, acá solo "seguir donde quedó"
    var nuevo = raiz.querySelector(".cd-scroll");
    if (nuevo) nuevo.scrollTop = top;
  }
  // Las filas de sesiones (las mismas para la bandeja y el lateral ancho del chat): las devuelve ya armadas.
  // Pantalla ancha: el riel ya lista todas las sesiones, así que la bandeja no las repite; muestra solo lo que pide al dueño (te necesita, sin ver).
  function listaAtencion(d) {
    var vivas = d.vivas.slice().sort(function (a, b) { return rango(a) - rango(b) || b.ultimo - a.ultimo; });
    var pide = vivas.filter(function (s) { return s.estado === "necesita" || s.estado === "sin_cupo" || s.estado === "error" || (s.nuevo && !trabajando(s)); });
    if (!pide.length) return h("p", { class: "cd-al-dia", text: "Todo al día. El resto de tus sesiones está en la lista de la izquierda." });
    return [h("h3", { class: "cd-sec", text: "Te esperan" }), pide.map(filaViva)];
  }
  function construirLista(d, tope) {   // tope: cuántas "anteriores" como máximo (0 = todas)
    var vivas = d.vivas.slice().sort(function (a, b) { return rango(a) - rango(b) || b.ultimo - a.ultimo; });
    var necesitan = [], andando = [], quietas = [], sinVer = [];
    vivas.forEach(function (s) {
      if (s.estado === "necesita" || s.estado === "sin_cupo" || s.estado === "error") necesitan.push(s);
      else if (trabajando(s)) andando.push(s);
      else if (s.nuevo) sinVer.push(s);
      else quietas.push(s);
    });
    var abiertas = [];
    if (necesitan.length) abiertas.push(h("h3", { class: "cd-sec warn", text: "Te necesita" }), necesitan.map(filaViva));
    if (sinVer.length) abiertas.push(h("h3", { class: "cd-sec", text: "Sin ver" }), sinVer.map(filaViva));
    if (andando.length) abiertas.push(h("h3", { class: "cd-sec", text: "Trabajando" }), andando.map(filaViva));
    if (quietas.length) abiertas.push(h("h3", { class: "cd-sec", text: "Abiertas" }), quietas.map(filaViva));
    var viejas = (tope ? d.anteriores.slice(0, tope) : d.anteriores).map(function (a) { return filaVieja(a, false); });
    var esc = d.escondidas || [];
    if (C.verEsc) viejas = viejas.concat(esc.map(function (a) { return filaVieja(a, true); }));
    var pie = esc.length ? h("div", { class: "cd-acciones" }, J.boton((C.verEsc ? "Ocultar las " : "Mostrar las ") + esc.length + " escondidas", "ghost",
      function () { C.verEsc = !C.verEsc; if (C.sub === "chat" && C.ancho2) pintarLateral(); else pintarBandeja(); })) : null;
    return [abiertas.length ? abiertas
        : h("div", { class: "vacio" }, h("b", { text: "No hay sesiones abiertas" }), "Empezá una nueva o retomá una de abajo."),
      viejas.length || pie ? [h("h3", { class: "cd-sec", text: "Anteriores" }), viejas] : null, pie];
  }
  // Lista de sesiones para la barra lateral (nav#nav #lado-ses): completa en modo Code, solo
  // Te necesita / Trabajando en las otras vistas. Reusa filaViva.
  function filasVivas(d) {
    var vivas = (d.vivas || []).slice().sort(function (a, b) { return rango(a) - rango(b) || b.ultimo - a.ultimo; });
    var necesitan = [], andando = [], sinVer = [];
    vivas.forEach(function (s) {
      if (s.estado === "necesita" || s.estado === "sin_cupo" || s.estado === "error") necesitan.push(s);
      else if (trabajando(s)) andando.push(s);
      else if (s.nuevo) sinVer.push(s);
    });
    var out = [];
    if (necesitan.length) out.push(h("h3", { class: "cd-sec warn", text: "Te necesita" }), necesitan.map(filaViva));
    if (sinVer.length) out.push(h("h3", { class: "cd-sec", text: "Sin ver" }), sinVer.map(filaViva));
    if (andando.length) out.push(h("h3", { class: "cd-sec", text: "Trabajando" }), andando.map(filaViva));
    return out;
  }
  function repintarBarra() {
    var cont = document.getElementById("lado-ses");
    if (!cont) return;
    var modo = /^#code/.test(location.hash) || C.sub === "bandeja" ? "code" : "otros";
    pintarEnBarra(cont, modo);
  }
  function pintarEnBarra(contenedor, modo) {   // modo "code": lista completa; "otros": solo Te necesita/Trabajando
    if (!contenedor) return;
    if (C.lista) poner(contenedor, h("div", null, modo === "code" ? construirLista(C.lista) : filasVivas(C.lista)));
    if (Date.now() - (C.listaT || 0) > 15000) cargarLista();   // al terminar repinta la barra; con error no insiste antes de 15 s
  }
  function retomar(id, fila) {
    fila.disabled = true;
    api("/api/code/retomar", { method: "POST", body: { id: id } }).then(function (r) { location.hash = "#code=" + r.sesion.id; })
      .catch(function (e) { fila.disabled = false; toast(J.textoError(e, "No pude retomarla.")); });
  }
  function textoCupo(k) {   // el texto de una ventana de cupo: lo usan el toast y la hoja /usage
    var w = (C.cupo || {})[k];
    if (!w) return "Sin medición todavía";
    var largo = k === "5h" ? "5 h" : "Semana";
    if (vencido(w)) return largo + ": se reinició a las " + hora(w.reset) + ", sin medición nueva";
    var medido = w.medido ? ", medido " + (hace(w.medido) === "recién" ? "recién" : "hace " + hace(w.medido)) : "";
    return largo + ": " + pct(w.uso) + ", vuelve " + (k === "5h" ? "a las " + hora(w.reset)
      : "el " + new Date(w.reset * 1000).toLocaleDateString("es-AR", { weekday: "long" }) + " " + hora(w.reset)) + medido;
  }
  function cupo() {
    var c = C.cupo || {}, ks = ["5h", "semana"].filter(function (k) { return c[k]; });
    if (!ks.length) return null;
    function abreviado(k) { return k === "5h" ? "5 h" : "sem"; }
    function uso(k) { return vencido(c[k]) ? 0 : (c[k].uso || 0); }   // la ventana vencida cuenta 0
    if (matchMedia("(max-width: 499px)").matches) {   // celu: un solo chip fundido con las dos ventanas (sin .cd-cupo: a 390 el check cuenta los sueltos)
      var mayor = ks.reduce(function (a, b) { return uso(b) > uso(a) ? b : a; });
      return h("div", { class: "chips cd-cupos" },
        h("button", { class: "chip cd-cupo-uno", type: "button", "aria-label": ks.map(textoCupo).join(" · "), onclick: abrirPopCupo },
          anillo(uso(mayor), ks.map(function (k) { return pct(c[k].uso); }).join(" · "))));
    }
    return h("div", { class: "chips cd-cupos" }, ks.map(function (k) {
      var w = c[k], v = vencido(w);
      return h("button", { class: "chip cd-cupo", type: "button", "aria-label": textoCupo(k), onclick: function () { toast(textoCupo(k)); } },
        anillo(v ? 0 : w.uso, abreviado(k) + (v ? " ↺" : " " + pct(w.uso))));
    }));
  }
  function anillo(x, txt) {
    var p = Math.max(0, Math.min(1, x || 0)), NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", "0 0 20 20"); s.setAttribute("aria-hidden", "true"); s.setAttribute("class", "cd-anillo" + (p > .85 ? " alto" : p > .6 ? " medio" : ""));
    [["fondo", 1], ["uso", p]].filter(function (a) { return a[1] > 0; }).forEach(function (a) {   // con 0 % el extremo redondo dejaba un punto
      var c = document.createElementNS(NS, "circle");
      c.setAttribute("cx", "10"); c.setAttribute("cy", "10"); c.setAttribute("r", "8"); c.setAttribute("class", a[0]);
      c.setAttribute("stroke-dasharray", (a[1] * 50.27).toFixed(2) + " 60");
      s.append(c);
    });
    return h("span", { class: "cd-anillo-w" }, s, h("small", { text: txt }));
  }

  /* ---------- Popover de cupo (celu): las dos ventanas con su barra ---------- */
  var popCupo = null, chipCupo = null;
  function cerrarPopCupo() {
    if (!popCupo) return;
    popCupo.remove();
    popCupo = null; chipCupo = null;
    document.removeEventListener("keydown", teclaPopCupo);
    document.removeEventListener("pointerdown", fueraPopCupo, true);
  }
  function teclaPopCupo(e) { if (e.key === "Escape") cerrarPopCupo(); }
  function fueraPopCupo(e) {   // toque afuera: el chip aparte lo cierra el suyo (toggle)
    if (popCupo && !popCupo.contains(e.target) && !(chipCupo && chipCupo.contains(e.target))) cerrarPopCupo();
  }
  function abrirPopCupo(ev) {
    if (popCupo) { cerrarPopCupo(); return; }   // tocar de nuevo el chip lo cierra
    var c = C.cupo || {};
    var filas = ["5h", "semana"].filter(function (k) { return c[k]; }).map(function (k) {
      var w = c[k], p = Math.max(0, Math.min(1, vencido(w) ? 0 : (w.uso || 0)));
      return h("div", { class: "cd-cupo-fila" },
        h("b", { text: k === "5h" ? "5 h" : "Semana" }),
        h("div", { class: "cd-cupo-barra" }, h("div", { class: p > .85 ? "alto" : p > .6 ? "medio" : "", style: "width:" + Math.round(p * 100) + "%" })),
        h("small", { text: textoCupo(k) }));
    });
    if (!filas.length) return;
    popCupo = h("div", { class: "cd-cupo-pop", role: "dialog" }, filas);
    chipCupo = ev.currentTarget;
    document.body.append(popCupo);
    var r = chipCupo.getBoundingClientRect(), ancho = popCupo.offsetWidth, alto = popCupo.offsetHeight, margen = 8, sep = 6;
    popCupo.style.right = Math.max(margen, Math.min(innerWidth - r.right, innerWidth - margen - ancho)) + "px";
    popCupo.style.top = (r.bottom + sep + alto <= innerHeight - margen ? r.bottom + sep : Math.max(margen, r.top - sep - alto)) + "px";
    document.addEventListener("keydown", teclaPopCupo);
    document.addEventListener("pointerdown", fueraPopCupo, true);
  }

  /* ---------- Sesión nueva: carpeta, agente, esfuerzo y modo ---------- */
  if (!ls.get("jv_code_def2")) { ls.set("jv_code_modelo", ""); ls.set("jv_code_esfuerzo", ""); ls.set("jv_code_def2", "1"); }   // 2026-11-06: el default pasó a Sonnet/medium (gasta menos cupo); descarta una vez lo recordado
  var elegido = { modelo: ls.get("jv_code_modelo") || "sonnet", esfuerzo: ls.get("jv_code_esfuerzo") || "medium", modo: ls.get("jv_code_modo") || "auto",
    ocmodelo: ultimoOc(), variante: "", maquina: ls.get("jv_code_maquina") || "servidor", relevo_auto: true };
  function elegirOc(id) { elegido.modelo = "orchestrator"; elegido.ocmodelo = id; elegido.variante = ""; ls.set("jv_code_modelo", "orchestrator"); pintarNueva(); }
  function pildoraOc(puesto) {   // Orchestrator: tocar el nombre lo elige con el último modelo; la flechita abre la lista de modelos de opencode
    return h("span", { class: "seg-par" },
      h("button", { class: "seg seg-oc", type: "button", "aria-pressed": String(puesto), text: "Orchestrator" + (puesto ? " · " + nombreOc(elegido.ocmodelo) : ""),
        onclick: function () { if (!puesto) elegirOc(ultimoOc()); } }),
      h("button", { class: "seg seg-flecha", type: "button", "aria-pressed": String(puesto), "aria-label": "Elegir el modelo de opencode",
        onclick: function () { listaModelosOc(puesto ? elegido.ocmodelo : ultimoOc(), elegirOc); } }, icono("chev")));
  }
  function segs(lista, k, titulo) {
    return h("div", { class: "segs cd-segs", role: "group", "aria-label": titulo }, lista.map(function (p) {
      if (k === "modelo" && p[0] === "orchestrator") return pildoraOc(elegido.modelo === "orchestrator");
      return h("button", { class: "seg", type: "button", "aria-pressed": String(elegido[k] === p[0]), text: p[1],
        onclick: function () { elegido[k] = p[0]; if (k !== "variante") ls.set("jv_code_" + k, p[0]);
          pintarNueva(); } });
    }));
  }
  function chipsMaquina() {   // la máquina de la sesión (Claude u Orchestrator), si hay más de una configurada
    var ms = maquinasOc();
    if (ms.length < 2) return h("div", { class: "chips" }, h("span", { class: "chip ok" }, h("span", { class: "dot" }), ms[0]));
    return h("div", { class: "chips", role: "group", "aria-label": "Máquina" }, ms.map(function (m) {
      var on = elegido.maquina === m;
      return h("button", { class: "chip" + (on ? " ok" : ""), type: "button", "aria-pressed": String(on), "aria-label": "Correr en " + m,
        onclick: function () { if (elegido.maquina === m) return;   // la misma máquina: no se pierde la carpeta elegida
          elegido.maquina = m; ls.set("jv_code_maquina", m);
          C.ocModelos = null; OC_MAQ = ""; C.ocPide = "";   // el catálogo es el de la otra máquina: se vuelve a pedir
          pedirCarpetaRaiz();   // cambia la máquina: la carpeta era de la otra, se pide la raíz de la nueva
          pintarNueva(); } },
        on ? h("span", { class: "dot" }) : null, m);
    }));
  }
  function selectorCarpeta(alElegir) {   // el explorador del panel (archivos.js) en modo "solo carpetas", en una hoja; sin él cae a "Sesión nueva"
    if (!window.JVArchivos || !window.JVArchivos.elegirCarpeta) { location.hash = "#code-nueva"; return; }
    window.JVArchivos.elegirCarpeta({ maquina: maquinaElegida(), inicio: ls.get("jv_code_cwd") || "", alElegir: function (ruta) {
      ls.set("jv_code_cwd", ruta);
      C.carpeta = null;   // "Sesión nueva" vuelve a pedir el listado con la carpeta elegida
      alElegir(ruta);
    } });
  }
  function pedirCarpetaRaiz() {   // el listado de la máquina elegida, desde su raíz: no queda el de la otra máquina
    ls.set("jv_code_cwd", "");
    C.carpeta = null; C.errorCarpeta = null;
    C.pidiendoCarpeta = true;   // el pedido sale ahora: el listado viejo no lo pisa
    return cargarCarpeta("");
  }
  function cargarCarpeta(ruta) {
    var m = elegido.maquina || "";   // la máquina elegida va en el pedido; si no hay, el backend contesta por servidor
    var q = (ruta ? "?ruta=" + encodeURIComponent(ruta) : "") + (m ? (ruta ? "&" : "?") + "maquina=" + encodeURIComponent(m) : "");
    C.pidiendoCarpeta = true;
    var t = ++C.carpetaReq;   // cada pedido tiene su número: una respuesta vieja no pisa el listado pedido después
    return api("/api/code/carpetas" + q).then(function (d) {
      if (t !== C.carpetaReq) return;
      C.pidiendoCarpeta = false;
      try {
        C.carpeta = d; C.errorCarpeta = null; ls.set("jv_code_cwd", d.ruta); if (C.sub === "nueva") pintarNueva();
      } catch (err) {   // si el render revienta, se repinta: no queda la pantalla vieja
        console.error("picker: render", err);
        try { pintarNueva(); } catch (_) {}
      }
    }).catch(function (e) {
      if (t !== C.carpetaReq) return;
      // una carga sin ruta ("" = la raíz de la máquina) reintenta una vez desde la raíz; el reintento
      // va con ruta null (sin ruta) y así no vuelve a caer en este catch. Un clic del usuario no se
      // cae a la raíz en silencio: se muestra el error y se elige otra carpeta.
      if (ruta === "") return cargarCarpeta(null);
      C.pidiendoCarpeta = false;
      C.carpeta = null; C.errorCarpeta = J.textoError(e, "No pude leer las carpetas.");
      if (C.sub === "nueva") pintarNueva();
    });
  }
  // Crea la sesión con lo elegido y, si hay un primer mensaje (el de "¿Qué construimos?"), se lo manda antes de abrirla.
  function crearSesion(ruta, primero) {
    var cuerpo = { cwd: ruta, modelo: elegido.modelo, esfuerzo: elegido.esfuerzo, modo: elegido.modo };
    if (elegido.modelo === "orchestrator") { cuerpo.oc_modelo = elegido.ocmodelo; cuerpo.variante = elegido.variante; }
    if (elegido.maquina && elegido.maquina !== "servidor") cuerpo.maquina = elegido.maquina;   // la máquina la valida el backend
    if (!elegido.relevo_auto) cuerpo.relevo_auto = false;   // solo se manda apagado: lo normal es relevar solo
    return api("/api/code/crear", { method: "POST", body: cuerpo })
      .then(function (r) {
        var id = r.sesion.id;
        C.textoInicial = "";
        var ir = function () { location.hash = "#code=" + id; };
        if (!primero) return ir();
        return api("/api/code/mandar", { method: "POST", body: { id: id, texto: primero, imagenes: [] } })
          .then(ir, function (e) { C.borradores[id] = primero; guardarBorradores(); toast(J.textoError(e, "La sesión quedó abierta, pero no se pudo mandar el mensaje.")); ir(); });
      })
      .catch(function (e) { toast(J.textoError(e, "No pude crear la sesión.")); return false; });   // false: el campo conserva el texto
  }
  function pintarNueva() {
    if (soloCode() && elegido.modelo !== "orchestrator") { elegido.modelo = "orchestrator"; ls.set("jv_code_modelo", "orchestrator"); }   // permiso "code": solo Orchestrator
    var d = C.carpeta;
    if (!d) {
      if (C.errorCarpeta) {
        // los chips de máquina van también acá: con el túnel de la máquina caído el error clava la hoja y
        // sin ellos no hay forma de cambiarse. Un chip pide la raíz de la nueva (eso saca del error).
        poner(raiz, h("div", { class: "cd-scroll pad" }, h("div", { class: "cd-cab" }, volver("Sesiones", "#code-bandeja")),
          h("h3", { class: "cd-sec", text: "Máquina" }), chipsMaquina(),
          h("div", { class: "vacio" }, h("b", { text: "No pude leer las carpetas" }), C.errorCarpeta,
            h("div", null, J.boton("Reintentar", "ghost", function () { C.errorCarpeta = null; pintarNueva(); })))));
        return;
      }
      poner(raiz, h("div", { class: "cd-scroll pad" }, h("div", { class: "cd-cab" }, volver("Sesiones", "#code-bandeja")), h("div", { class: "esqueleto" })));
      if (!C.pidiendoCarpeta) cargarCarpeta(ls.get("jv_code_cwd"));   // si ya hay un pedido en vuelo, ese es el que trae el listado
      return;
    }
    var oc = elegido.modelo === "orchestrator", vs = oc ? variantes(elegido.ocmodelo) : null;
    if (C.ocMaquinas && C.ocMaquinas.indexOf(elegido.maquina) < 0) elegido.maquina = C.ocMaquinas[0];   // si la guardada ya no está, vuelve al default
    if (OC_MAQ !== maquinaElegida() && C.ocPide !== maquinaElegida()) {     // la lista de máquinas (y para OC, los nombres y el esfuerzo del modelo)
      C.ocPide = maquinaElegida();
      traerModelosOc().then(function () { if (C.sub === "nueva") pintarNueva(); }, function () { C.ocPide = ""; });
    }
    var crear = J.boton("Empezar", "primary", function () { return crearSesion(d.ruta, C.textoInicial); });
    poner(raiz, [h("div", { class: "cd-scroll pad" },
      h("div", { class: "cd-cab" }, volver("Sesiones", "#code-bandeja"), h("span", { class: "cd-tit", text: "Sesión nueva" })),
      C.textoInicial ? h("p", { class: "nota cd-primero" }, "Va a empezar con: ", h("b", { text: C.textoInicial.length > 140 ? C.textoInicial.slice(0, 140) + "…" : C.textoInicial })) : null,
      h("h3", { class: "cd-sec", text: "Máquina" }), chipsMaquina(),
      h("h3", { class: "cd-sec", text: "Carpeta" }),
      h("div", { class: "cd-ruta" }, h("code", { text: corto(d.ruta) || "Este equipo" })),
      d.recientes.length ? h("div", { class: "chips cd-recientes" }, d.recientes.map(function (r) {
        return h("button", { class: "chip", type: "button", text: corto(r), onclick: function () { cargarCarpeta(r); } });
      })) : null,
      h("button", { class: "btn ghost cd-cambiar", type: "button", "aria-label": "Cambiar la carpeta", onclick: function () {
        selectorCarpeta(function (ruta) { cargarCarpeta(ruta); });
      } }, icono("folder"), "Cambiar carpeta…"),
      h("h3", { class: "cd-sec", text: "Agente" }), segs(modelos(), "modelo", "Agente"),
      vs && !vs.length ? null : [h("h3", { class: "cd-sec", text: "Esfuerzo" }), oc ? segs(vs, "variante", "Esfuerzo") : segs(ESFUERZOS, "esfuerzo", "Esfuerzo")],
      h("h3", { class: "cd-sec", text: "Permisos" }), segs(MODOS, "modo", "Permisos"),
      h("p", { class: "nota", text: "Auto: Claude decide qué es seguro y te pregunta lo demás. Manual: te pregunta todo." }),
      h("h3", { class: "cd-sec", text: "Relevo automático" }),
      h("div", { class: "segs cd-segs", role: "group", "aria-label": "Relevo automático" }, [[true, "Activado"], [false, "Apagado"]].map(function (p) {
        return h("button", { class: "seg", type: "button", "aria-pressed": String(elegido.relevo_auto === p[0]), text: p[1],
          onclick: function () { elegido.relevo_auto = p[0]; pintarNueva(); } });
      })),
      h("p", { class: "nota", text: elegido.relevo_auto ? "Con el contexto lleno, la charla sigue sola en una sesión nueva." : "Sin relevo, el contexto puede llenar la ventana y la sesión se corta." })),
      h("div", { class: "pad cd-pie" }, crear)]);
  }

  /* ---------- Chat de una sesión ---------- */
  var vacioChat, cab, barra, log, vivo, todos, cola, comp, txt, btnEnviar, menuBarra, sugerencias, sugChip, adjuntos, bashPend, bashEtiqueta, btnFondo, tFondo = 0;
  var sugUsada = null, selEscuchado = false;   // sugerencia que ya se mandó: no se muestra hasta que el server traiga otra
  function armarChat() {
    cab = h("div", { class: "cd-cab cd-cab-chat" });
    barra = h("div", { class: "cd-barra" });
    log = h("div", { class: "cd-log", role: "log", "aria-live": "polite" });
    vivo = h("div", { class: "cd-vivo", role: "status" });
    todos = h("div", { class: "cd-todos", hidden: true });
    sugerencias = h("div", { class: "cd-sug", hidden: true });
    sugChip = h("button", { class: "chip cd-sugerencia", type: "button", hidden: true, "aria-label": "Poner la sugerencia en el cuadro" });
    sugChip.addEventListener("click", function () {   // celu: la pone en el cuadro, no la manda
      if (!txt.value.trim() && C.ses && C.ses.sugerencia) { txt.value = C.ses.sugerencia; txt.focus(); txt.dispatchEvent(new Event("input")); }
    });
    adjuntos = h("div", { class: "cd-adj", hidden: true });
    bashPend = h("div", { class: "cd-bashpend", hidden: true });
    bashEtiqueta = h("div", { class: "cd-bash-et", hidden: true });
    menuBarra = h("div", { class: "cd-selec" });
    txt = h("textarea", { rows: "1", placeholder: "Escribile a Claude", "aria-label": "Mensaje para Claude", enterkeyhint: "send" });
    btnEnviar = h("button", { class: "send", type: "submit", "aria-label": "Enviar" }, icono("send"));
    btnEnviar.addEventListener("mousedown", function (e) { e.preventDefault(); });   // tocar Enviar no le saca el foco al cuadro: si no, la barra de abajo reaparece, el botón se corre y el toque se pierde
    comp = h("form", { class: "composer cd-comp", autocomplete: "off" },
      h("button", { class: "icon-btn", type: "button", "aria-label": "Adjuntar", "aria-haspopup": "menu", onclick: function () { window.JV.menuAdjuntar(this, function (fs) { fs.forEach(achicar); }, alFotoCamara, true, subirAdjuntos); } }, icono("plus")),
      txt, btnEnviar, menuBarra);   // las píldoras (agente, esfuerzo, permisos, ?) van dentro del composer, en su segunda fila
    if (window.JVDictado) window.JVDictado.conectar(comp, txt, btnEnviar);   // micrófono: dictado con puntuación
    txt.addEventListener("input", function () { txt.style.height = "auto"; txt.style.height = Math.min(txt.scrollHeight, 140) + "px"; pintarSug(); pintarEnviar(); if (C.id) { if (txt.value) C.borradores[C.id] = txt.value; else delete C.borradores[C.id]; guardarBorradores(); } });
    txt.addEventListener("input", modoBash);
    txt.addEventListener("keydown", function (e) {
      if ((e.key === "ArrowUp" || e.key === "ArrowDown") && txt.value.charAt(0) === "!" && txt.value.indexOf("\n") < 0) {   // historial del !
        var hst = historialBash();
        if (hst.length) {
          e.preventDefault();
          histPos = Math.max(-1, Math.min(hst.length - 1, histPos + (e.key === "ArrowUp" ? 1 : -1)));
          txt.value = "!" + (histPos < 0 ? "" : hst[histPos]); txt.dispatchEvent(new Event("input"));
          return;
        }
      }
      if (e.key === "Enter" && !e.shiftKey && !window.matchMedia("(pointer: coarse)").matches) { e.preventDefault(); comp.requestSubmit(); return; }
      if (e.key === "Tab" && !window.matchMedia("(pointer: coarse)").matches && !txt.value.trim() && C.ses && C.ses.sugerencia) {
        e.preventDefault();   // PC: Tab acepta la sugerencia (la pone en el cuadro, no la manda)
        txt.value = C.ses.sugerencia;
        txt.dispatchEvent(new Event("input"));
      }
    });
    txt.addEventListener("paste", function (e) { if (e.clipboardData && pegarImagenes(e.clipboardData)) e.preventDefault(); });
    comp.addEventListener("submit", function (e) { e.preventDefault(); enviar(); });
    // sigue el texto nuevo solo si estás abajo: subir un poco lo suelta y volver al fondo lo retoma; con el dedo apoyado no se mueve
    var antes = 0;
    log.addEventListener("scroll", function () {
      if (log.scrollTop < antes - 2) C.alFondo = false;
      else if (log.scrollHeight - log.scrollTop - log.clientHeight < 24) C.alFondo = true;
      antes = log.scrollTop;
      pintarFondo();
    }, { passive: true });
    log.addEventListener("touchstart", function () { C.tocando = true; }, { passive: true });
    log.addEventListener("touchend", function () { C.tocando = false; }, { passive: true });
    log.addEventListener("touchcancel", function () { C.tocando = false; }, { passive: true });
    if (!selEscuchado) { selEscuchado = true;
    document.addEventListener("selectionchange", function () {   // selección nativa en el log: no forzar scroll ni re-renderizar
      var s = window.getSelection();
      sujetarSeleccion(s);
      var ahora = !!(s && !s.isCollapsed && log && ((s.anchorNode && log.contains(s.anchorNode)) || (s.focusNode && log.contains(s.focusNode))));
      if (C.selTxt && !ahora) {   // se soltó la selección: re-anunciar animaciones de texto pausadas
        C.items.forEach(function (x) { if (x.tipo === "texto") { var ya = C.mostrado.get(x.id) || 0; if (ya < x.texto.length) animarTexto(x); } });
      }
      C.selTxt = ahora;
      var ch = log && log.closest(".cd-chat");
      if (ch) ch.classList.toggle("cd-seleccionando", ahora);   // el cromo deja pasar el puntero mientras se estira la selección
    }); }
    raiz.classList.remove("cd-2col");
    // La charla va en su columna (.cd-chat): así el panel de Detalles, que cuelga de #code-app, queda a la derecha.
    btnFondo = h("button", { class: "cd-fondo cd-ir-fondo", type: "button", "aria-label": "Ir al último mensaje",
      title: "Ir al último mensaje", hidden: true, onclick: irAlFondo }, icono("down"));
    var panel = raiz.querySelector(".dt-panel");
    vacioChat = h("div", { class: "cd-vacio-chat", hidden: true },
      h("h2", { class: "cd-hero-titulo", text: "¿Qué construimos?" }), h("p", { class: "cd-vacio-sub" }));
    poner(raiz, [h("div", { class: "cd-chat" }, cab, barra, h("div", { class: "cd-log-zona" }, log, vacioChat, btnFondo), todos,
      cola = h("div", { class: "cd-cola", hidden: true }), sugerencias, adjuntos, sugChip, bashPend, bashEtiqueta, comp)]);
    if (panel) raiz.append(panel);   // el panel de Detalles no se pierde al rearmar la charla
    medirCromo(raiz.querySelector(".cd-chat"), [cab, barra], [todos, cola, sugerencias, adjuntos, sugChip, bashPend, bashEtiqueta, comp]);
  }
  // El hilo corre por debajo de la cabecera y del bloque del composer: se mide su alto real y se vuelca a variables CSS (code.css, .cd-log-zona).
  var cromoRO = null;
  function medirCromo(chat, arriba, abajo) {
    if (cromoRO) cromoRO.disconnect();
    if (!chat) return;
    var medir = function () {
      if (!chat.isConnected) return;
      var c = chat.getBoundingClientRect(), a = 0, b = 0;
      arriba.forEach(function (e) { if (e && e.offsetParent) a = Math.max(a, e.getBoundingClientRect().bottom - c.top); });
      var tope = null;
      abajo.forEach(function (e) {
        if (!e || !e.offsetParent) return;
        var r = e.getBoundingClientRect(), t = r.top - (parseFloat(getComputedStyle(e).marginTop) || 0);
        if (tope == null || t < tope) tope = t;
      });
      if (tope != null) b = Math.max(0, c.bottom - tope);
      a = Math.max(0, Math.round(a)); b = Math.round(b);
      if (chat.style.getPropertyValue("--cd-cromo-arriba") === a + "px" && chat.style.getPropertyValue("--cd-cromo-abajo") === b + "px") return;
      chat.style.setProperty("--cd-cromo-arriba", a + "px"); chat.style.setProperty("--cd-cromo-abajo", b + "px");
      if (C.alFondo && log && !C.selTxt) log.scrollTop = log.scrollHeight;
    };
    if (typeof ResizeObserver === "function") {
      cromoRO = new ResizeObserver(medir);
      cromoRO.observe(chat);
      arriba.concat(abajo).forEach(function (e) { if (e) cromoRO.observe(e); });
    }
    medir();
  }
  // El botón de "ir al último mensaje": sale cuando la charla no está abajo y se esconde al volver.
  // Charla sin nada todavía: en vez de un hueco, qué hay que hacer. Se va con el primer mensaje.
  function pintarVacio() {
    if (!vacioChat) return;
    var vacia = !!C.cargado && C.nodos.size === 0 && !!C.ses && !C.ses.lectura;
    vacioChat.hidden = !vacia;
    if (vacia) vacioChat.querySelector(".cd-vacio-sub").textContent = "Claude trabaja en " + (corto(C.ses.cwd) || "la carpeta de la sesión") + ". Contale abajo qué querés lograr.";
  }
  function pintarFondo() {
    if (!btnFondo) return;
    btnFondo.hidden = !!C.alFondo;
  }
  function irAlFondo() {
    if (!log) return;
    C.alFondo = true;
    pintarFondo();
    log.scrollTo({ top: log.scrollHeight, behavior: "smooth" });
    clearTimeout(tFondo);
    tFondo = setTimeout(function () {   // si el scroll suave no llegó, se termina de una
      if (!log) return;
      if (log.scrollHeight - log.scrollTop - log.clientHeight > 24) { log.scrollTop = log.scrollHeight; pintarFondo(); }
    }, 700);
  }
  function abrir(id) {
    if (!C.ancho2) {   // celu: al entrar a una sesión se cierra el drawer de la barra lateral
      var app = document.getElementById("app");
      if (app) app.classList.remove("ver-lado");
    }
    if (C.ancho2) {   // el lateral se refresca como la bandeja; antes del return, así volver a la misma charla lo reanuda
      cargarLista(); clearInterval(C.timerLista);
      C.timerLista = setInterval(function () { if (!document.hidden) cargarLista(); }, 6000);
    }
    if (C.id === id && C.ctl) return;
    C.gen++; if (C.ctl) C.ctl.abort();
    C.id = id; C.items = new Map(); C.nodos = new Map(); C.orden = []; C.seq = 0; C.epoca = null; C.ses = null; C.cola = []; C.comandos = null; C.entorno = null; C.imagenes = []; C.archivos = []; C.subiendoArch = 0; C.alFondo = true; C.selTxt = false;
    C.i0 = 0; C.hayMas = false; C.masBtn = null; C.viejos = false;   // la ventana: lo que falta arriba se pide al tocarlo
    sugUsada = null;
    C.mostrado = new Map(); C.animando = {}; C.revela = new Map(); C.cargado = false;
    armarChat();
    if (C.borradores[id]) { txt.value = C.borradores[id]; pintarSug(); pintarEnviar(); }
    pintarCab(); pintarBarra(); pintarSelectores(); pintarEnviar();
    log.append(h("div", { class: "esqueleto" }));
    bucle(C.gen, id);
  }
  function bucle(gen, id) {
    var ctl = C.ctl = new AbortController();
    var espera = C.seq ? 25 : 0, vencido = false;
    // tope propio: una red que se cortó sin avisar (el celu durmió con el pedido abierto) deja el fetch colgado para
    // siempre; el long-poll del puente espera a lo sumo `espera` s, así que pasados 10 s más se corta y se repite.
    var tope = setTimeout(function () { vencido = true; ctl.abort(); }, (espera + 10) * 1000);
    api("/api/code/eventos?id=" + encodeURIComponent(id) + "&desde=" + C.seq + "&espera=" + espera, { signal: ctl.signal }).then(function (r) {
      clearTimeout(tope);
      if (gen !== C.gen) return;
      if (r.siguio_en) { location.replace("#code=" + r.siguio_en); return; }   // relevo: la charla siguió en otra sesión
      if (r.epoca && C.epoca && r.epoca !== C.epoca) {   // el puente se reinició: el contador volvió a cero y los ids de lo que mandaste cambian; se rearma la charla entera
        C.epoca = r.epoca; C.items = new Map(); C.nodos = new Map(); C.orden = []; C.mostrado = new Map(); C.revela = new Map(); C.seq = 0;
        C.i0 = 0; C.hayMas = false; C.masBtn = null;
        bucle(gen, id); return;
      }
      if (r.epoca) C.epoca = r.epoca;
      if (!C.seq) poner(log, []);
      if (!C.selTxt) {
        C.seq = r.seq; C.ses = r.sesion; C.cupo = r.cupo || C.cupo; C.cola = r.cola || []; C.fallos = 0;
        if (r.i0 != null) { C.i0 = r.i0; C.hayMas = !!r.hay_mas; }   // primera vuelta: dónde arranca la ventana
        r.items.forEach(ponerItem);
        pintarMas();
        C.cargado = true; pintarVacio();
        pintarCab(); pintarVivo(); pintarBarra(); pintarTodos(); pintarSelectores(); pintarEnviar(); pintarBashPend();
        comp.hidden = menuBarra.hidden = !!(C.ses && C.ses.lectura);   // en la vista de un agente no hay input ni selectores
        if (C.alFondo && !C.tocando) log.scrollTop = log.scrollHeight;
        irAItem();
      }
      if (C.ses && C.ses.lectura) setTimeout(function () { if (gen === C.gen) bucle(gen, id); }, 3000);   // solo lectura: el puente contesta ya (no hay long-poll que esperar); re-pedir cada 3 s o era un bucle cerrado
      else bucle(gen, id);
    }).catch(function (e) {
      clearTimeout(tope);
      if (gen !== C.gen || e.status === 401) return;   // 401: app.js vuelve a la entrada
      if (e && e.name === "AbortError" && !vencido) return;   // lo cortó otro (cambio de sesión, reenganche, relevo): no se reintenta
      if (e.status === 400 || e.status === 403) { toast(J.textoError(e, "Esa sesión ya no está.")); if (J.volverA) J.volverA("#code-bandeja"); else location.hash = "#code-bandeja"; return; }   // vuelve a donde estabas, no apila la bandeja
      C.fallos = (C.fallos || 0) + 1;
      if (C.fallos >= 2) pintarVivo();   // a la segunda sin respuesta se avisa; se va con la primera buena
      setTimeout(function () { if (gen === C.gen) bucle(gen, id); }, e.status ? 4000 : 2000);
    });
  }

  // La charla vieja llega por ventana (la primera vuelta trae los últimos N ítems): arriba va el botón que pide
  // la página anterior. Al insertarla se corrige el scroll para no saltar de lugar donde se estaba leyendo.
  function pintarMas() {
    if (!C.hayMas) { if (C.masBtn) { C.masBtn.remove(); C.masBtn = null; } return; }
    if (!C.masBtn) {
      C.masBtn = h("button", { class: "btn ghost small cd-viejos", type: "button", text: "Ver lo anterior", onclick: traerViejos });
    }
    C.masBtn.disabled = !!C.viejos;
    if (log.firstChild !== C.masBtn) log.insertBefore(C.masBtn, log.firstChild);
  }
  function traerViejos() {
    if (C.viejos || !C.hayMas || !C.id) return;
    C.viejos = true; pintarMas();
    var gen = C.gen, id = C.id;
    api("/api/code/eventos?id=" + encodeURIComponent(id) + "&antes=" + C.i0).then(function (r) {
      if (gen !== C.gen) return;
      var alto = log.scrollHeight;
      var frag = document.createDocumentFragment();
      (r.items || []).forEach(function (it) {   // de viejo a nuevo: cada unshift deja la lista en orden
        C.items.set(it.id, it);
        if (C.orden.indexOf(it.id) < 0) C.orden.unshift(it.id);
        var n = nodo(it);
        if (n) { n.dataset.id = it.id; frag.append(n); C.nodos.set(it.id, n); }
      });
      log.insertBefore(frag, log.firstChild);
      C.i0 = r.i0 || 0; C.hayMas = !!r.hay_mas;
      pintarMas();
      log.scrollTop += log.scrollHeight - alto;   // no salta: queda donde estaba leyendo
    }).catch(function (e) { toast(J.textoError(e, "No pude traer lo anterior.")); })
      .then(function () { C.viejos = false; if (C.masBtn) C.masBtn.disabled = false; });
  }

  // Texto que crece: revela lo nuevo de a poco, a ritmo parejo (nunca se atrasa más de ~10 cuadros).
  // El texto que crece se revela de a poco SIN reconstruir el nodo por cuadro: mientras dura la animación el mensaje es un nodo de
  // texto plano al que se le suma el pedazo nuevo (appendData); al terminar se pinta una sola vez con el markdown completo.
  function animarTexto(it) {
    if (C.animando[it.id]) return;
    C.animando[it.id] = true;
    var gen = C.gen;
    requestAnimationFrame(function cuadro() {
      if (C.selTxt) { requestAnimationFrame(cuadro); return; }   // con selección activa pausa el rAF; retoma al soltar
      if (gen !== C.gen) { delete C.animando[it.id]; return; }   // cambió de sesión: se corta
      var act = C.items.get(it.id), total = ((act && act.texto) || "").length, ya = C.mostrado.get(it.id) || 0;
      if (!act) { delete C.animando[it.id]; return; }
      if (ya >= total) {   // terminó: el render final, con markdown, una sola vez
        delete C.animando[it.id]; C.revela.delete(it.id);
        repintar(act);
        if (C.alFondo && !C.tocando && !C.selTxt) log.scrollTop = log.scrollHeight;
        return;
      }
      var hasta = Math.min(total, ya + Math.max(2, Math.ceil((total - ya) / 10)));
      if (hasta < total && /[\uD800-\uDBFF]/.test(act.texto.charAt(hasta - 1))) hasta--;   // no partir un emoji al medio
      C.mostrado.set(it.id, hasta);
      var t = C.revela.get(it.id);
      if (t && t.isConnected && t.length === ya) t.appendData(act.texto.slice(ya, hasta));   // solo lo nuevo, sin tocar el resto
      else repintar(act);                                                                     // no hay nodo vivo: se arma el de texto plano y sigue incremental
      if (C.alFondo && !C.tocando && !C.selTxt) log.scrollTop = log.scrollHeight;
      requestAnimationFrame(cuadro);
    });
  }
  function ponerItem(it) {
    var viejo = C.items.get(it.id), crece = false;
    C.items.set(it.id, it);
    if (!viejo) C.orden.push(it.id);
    if (it.tipo === "texto") {
      var texto = it.texto || "", ya = C.mostrado.get(it.id);
      if (ya == null || !viejo) C.mostrado.set(it.id, texto.length);   // primera vez: entero, sin animación
      else if (texto.length > ya && texto.indexOf(viejo.texto || "") === 0) {   // creció sobre lo viejo: revelar de a poco
        if (document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) C.mostrado.set(it.id, texto.length);   // el rAF no corre en segundo plano
        else { animarTexto(it); var tn = C.revela.get(it.id); crece = !!(tn && tn.isConnected); }   // ya hay un nodo revelándose: el loop le suma el texto, acá no se reconstruye
      }
    }
    if (crece) return;
    if (it.tipo === "comando" && viejo && C.nodos.get(it.id) && ["estado", "salida", "incluir", "enviada", "rc", "dur", "cortado"].every(function (k) { return viejo[k] === it[k]; })) return;   // el mismo comando: no se rehace el bloque (sacaría el botón de debajo del dedo)
    if (it.tipo === "herramienta" && it.padre) {   // herramienta de un subagente: se ve dentro de su tarjeta
      C.items.forEach(function (x) { if (x.tipo === "subagente" && x.herramienta === it.padre) repintar(x); });
      return;
    }
    repintar(it);
    if ((it.tipo === "subagente" || it.tipo === "fondo") && C.items.get("h:" + it.herramienta)) repintar(C.items.get("h:" + it.herramienta));   // la línea de herramienta deja lugar a la tarjeta
  }
  // El cromo es user-select:none y el hilo user-select:text. Cuando el dedo (o el mouse) que estira la selección pasa sobre la cabecera
  // o el composer, Chromium manda ese extremo al principio o al final de toda la charla ("de la nada se selecciona todo").
  // Si un solo extremo salta lejos del hilo visible, se lo sujeta al borde visible: el autoscroll sigue estirándola de a poco.
  var selPrev = null;
  function yDe(nodo, off) {
    try {
      var r = document.createRange(); r.setStart(nodo, off); r.collapse(true);
      var b = r.getBoundingClientRect();
      if (!b.top && !b.bottom) return null;   // sin caja (espacio en blanco, nodo vacío): no se sabe, no se toca
      return (b.top + b.bottom) / 2;
    } catch (_) { return null; }
  }
  function sujetarSeleccion(s) {
    var prev = selPrev;
    selPrev = s && s.rangeCount && !s.isCollapsed ? { aN: s.anchorNode, aO: s.anchorOffset, fN: s.focusNode, fO: s.focusOffset, st: log ? log.scrollTop : 0 } : null;
    if (!prev || !selPrev || !log || !log.isConnected || !log.contains(s.anchorNode) && !log.contains(s.focusNode)) return;
    var ancla = prev.aN === selPrev.aN && prev.aO === selPrev.aO, foco = prev.fN === selPrev.fN && prev.fO === selPrev.fO;
    if (ancla && foco) return;
    if (!ancla && !foco) { devolverPuntaQuieta(s, prev); return; }   // cambiaron los dos: ¿Chrome movió también la punta que no se arrastra?
    var lr = log.getBoundingClientRect(), M = 48;
    // la zona que de verdad se ve: el hilo sin lo que corre por detrás de la cabecera y del composer
    var pa = parseFloat(getComputedStyle(log).paddingTop) - 16 || 0, pb = parseFloat(getComputedStyle(log).paddingBottom) - 12 || 0;
    lr = { top: lr.top + Math.max(0, pa), bottom: lr.bottom - Math.max(0, pb), left: lr.left, width: lr.width, height: lr.height - Math.max(0, pa) - Math.max(0, pb) };
    var lr0 = log.getBoundingClientRect();   // lo que corre por detrás del cromo también vale: la manija puede estar ahí
    var visible = function (y) { return y != null && y >= lr0.top - M && y <= lr0.bottom + M; };
    var yAhora = ancla ? yDe(selPrev.fN, selPrev.fO) : yDe(selPrev.aN, selPrev.aO);
    if (yAhora == null || visible(yAhora)) return;   // el autoscroll legítimo deja el extremo pegado al borde
    var arriba = yAhora < lr.top, pos = null;
    for (var d = 6; d < 120 && !pos; d += 8) for (var k = 0; k < 2 && !pos; k++) {
      var x = k ? lr.left + lr.width / 2 : lr.left + Math.min(40, lr.width / 4), y = arriba ? lr.top + d : lr.bottom - d, c = null;
      if (document.caretRangeFromPoint) { var rg = document.caretRangeFromPoint(x, y); if (rg) c = { n: rg.startContainer, o: rg.startOffset }; }
      else if (document.caretPositionFromPoint) { var cp = document.caretPositionFromPoint(x, y); if (cp) c = { n: cp.offsetNode, o: cp.offset }; }
      if (c && c.n && c.n.nodeType === 3 && /\S/.test(c.n.data) && log.contains(c.n)) pos = c;   // en un texto (no en un ícono ni un botón)
    }
    if (!pos) return;
    try {
      if (ancla) s.setBaseAndExtent(selPrev.aN, selPrev.aO, pos.n, pos.o);
      else s.setBaseAndExtent(pos.n, pos.o, selPrev.fN, selPrev.fO);
    } catch (_) { return; }
    selPrev = { aN: s.anchorNode, aO: s.anchorOffset, fN: s.focusNode, fO: s.focusOffset, st: log.scrollTop };
  }
  // Android: al arrastrar una manija, Chrome recalcula las DOS puntas desde su posición en pantalla. Si la otra manija quedó fuera
  // del hilo visible (debajo de la barra de abajo, encima de la cabecera), ahí no hay texto y esa punta se va al principio (o al final)
  // de toda la charla: "se selecciona todo". Si una punta nueva cae lejos, la otra está a la vista (la del dedo) y antes había una punta
  // fuera de la vista, esa punta vieja era la quieta: se la devuelve. Seleccionar todo (las dos lejos) o una selección nueva (las dos a la vista) no entran.
  function devolverPuntaQuieta(s, prev) {
    var mismo = function (n, o, N, O) { return n === N && o === O; };
    if (mismo(s.anchorNode, s.anchorOffset, prev.fN, prev.fO) && mismo(s.focusNode, s.focusOffset, prev.aN, prev.aO)) return;   // solo se invirtieron
    var lr = log.getBoundingClientRect(), M = 48;
    var vis = function (n, o) { var y = yDe(n, o); return y != null && y >= lr.top - M && y <= lr.bottom + M; };
    var vA = vis(s.anchorNode, s.anchorOffset), vF = vis(s.focusNode, s.focusOffset);
    if (vA === vF) return;
    var pA = vis(prev.aN, prev.aO), pF = vis(prev.fN, prev.fO);
    if (pA === pF) return;
    var quieta = pA ? { n: prev.fN, o: prev.fO } : { n: prev.aN, o: prev.aO }, dedo = vA ? { n: s.anchorNode, o: s.anchorOffset } : { n: s.focusNode, o: s.focusOffset };
    if (!quieta.n || !quieta.n.isConnected || !log.contains(quieta.n)) return;
    try { s.setBaseAndExtent(quieta.n, quieta.o, dedo.n, dedo.o); } catch (_) { return; }
    selPrev = { aN: s.anchorNode, aO: s.anchorOffset, fN: s.focusNode, fO: s.focusOffset, st: log.scrollTop };
  }
  function seleccionTocaNodo(nodo) {
    if (!C.selTxt || !nodo) return false;
    var s = window.getSelection();
    if (!s || s.isCollapsed) return false;
    return !!(s.anchorNode && nodo.contains(s.anchorNode)) || !!(s.focusNode && nodo.contains(s.focusNode));
  }
  function repintar(it) {
    var nuevo = nodo(it), viejo = C.nodos.get(it.id);
    if (nuevo) nuevo.dataset.id = it.id;
    if (viejo && nuevo) {
      if (seleccionTocaNodo(viejo)) {
        return;   // con selección activa dentro del nodo: no destruirlo; se re-pintará al soltar
      }
      viejo.replaceWith(nuevo);
    } else if (viejo) {
      viejo.remove();
    } else if (nuevo) {
      log.insertBefore(nuevo, vivo.parentNode === log ? vivo : null);   // antes del estado: moverlo reinicia su animación
    }
    if (nuevo) C.nodos.set(it.id, nuevo); else C.nodos.delete(it.id);
    pintarVacio();
  }
  function plegable(clave, resumen, cuerpo, clase, alCambiar) {
    var abierto = !!C.abiertos[clave], d = h("div", { class: "cd-pl " + (clase || "") + (abierto ? " abierto" : "") });
    var b = h("button", { class: "cd-pl-cab", type: "button", "aria-expanded": String(abierto) }, resumen, icono("chev"));
    b.addEventListener("click", function () {
      C.abiertos[clave] = !C.abiertos[clave];
      if (alCambiar) alCambiar(); else { var it = C.items.get(clave); if (it) repintar(it); }
    });
    d.append(b);
    if (abierto) d.append(h("div", { class: "cd-pl-cuerpo" }, cuerpo()));
    return d;
  }
  function resumenHerramienta(it) {
    var e = it.entrada || {};
    return e.command || e.file_path || e.pattern || e.url || e.query || e.description || e.skill || e.prompt || "";
  }
  /* Línea de tiempo de herramientas: cada tool use es un paso (ícono, nombre, objetivo, estado) y se despliega con su detalle.
     El diff de Edit/MultiEdit muestra el contexto de arriba y de abajo, lo quitado y lo agregado, con el código resaltado. */
  var ICONO_HERR = { Bash: "terminal", Read: "doc", Edit: "lapiz", MultiEdit: "lapiz", Write: "lapiz", NotebookEdit: "lapiz", Grep: "buscar", Glob: "buscar",
    WebFetch: "globo", WebSearch: "globo", Task: "code", Agent: "code", Skill: "code" };
  var CONTEXTO_DIFF = 2;   // líneas iguales que se muestran antes y después de lo que cambió
  function lineasDiff(viejo, nuevo) {   // [{t: " "|"-"|"+", c}]: se recorta el prefijo y el sufijo comunes y el medio se muestra quitado → agregado
    var a = String(viejo || "").split("\n"), b = String(nuevo || "").split("\n"), i = 0, f = 0, out = [];
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    while (f < a.length - i && f < b.length - i && a[a.length - 1 - f] === b[b.length - 1 - f]) f++;
    for (var k = Math.max(0, i - CONTEXTO_DIFF); k < i; k++) out.push({ t: " ", c: a[k] });
    for (k = i; k < a.length - f; k++) out.push({ t: "-", c: a[k] });
    for (k = i; k < b.length - f; k++) out.push({ t: "+", c: b[k] });
    for (k = a.length - f; k < Math.min(a.length, a.length - f + CONTEXTO_DIFF); k++) out.push({ t: " ", c: a[k] });
    return out;
  }
  function nodoDiff(viejo, nuevo, archivo) {
    var ls = lineasDiff(viejo, nuevo), n = 0;
    return h("div", { class: "cd-dif", role: "table", "aria-label": "Cambios" + (archivo ? " en " + corto(archivo) : "") }, ls.map(function (l) {
      if (l.t !== "+") n++;
      return h("div", { class: "cd-dif-l cd-dif-" + (l.t === "+" ? "mas" : l.t === "-" ? "menos" : "igual"), role: "row" },
        h("span", { class: "cd-dif-n", text: l.t === "+" ? "" : String(n) }),
        h("span", { class: "cd-dif-s", "aria-label": l.t === "+" ? "agregada" : l.t === "-" ? "quitada" : "sin cambios", text: l.t === " " ? "" : l.t }),
        h("span", { class: "cd-dif-c" }, window.JVCodigo ? window.JVCodigo.resaltar(l.c, archivo) : l.c));
    }));
  }
  function cuentaDiff(it) {   // "+3 −2" para el encabezado, o null si no es una edición
    var e = it.entrada || {}, ed = it.nombre === "MultiEdit" && Array.isArray(e.edits) ? e.edits : it.nombre === "Edit" && e.old_string != null ? [e] : null;
    if (!ed) return null;
    var mas = 0, menos = 0;
    ed.forEach(function (x) { lineasDiff(x.old_string, x.new_string).forEach(function (l) { if (l.t === "+") mas++; else if (l.t === "-") menos++; }); });
    return { mas: mas, menos: menos };
  }
  function detalle(it) {
    var e = it.entrada || {}, partes = [];
    if (it.nombre === "Edit" && e.old_string != null) {
      partes.push(nodoDiff(e.old_string, e.new_string, e.file_path));
    } else if (it.nombre === "MultiEdit" && Array.isArray(e.edits)) {
      e.edits.forEach(function (x) { partes.push(nodoDiff(x.old_string, x.new_string, e.file_path)); });
    } else if (it.nombre === "Write" && e.content != null) {
      partes.push(h("pre", { class: "cd-codigo" }, h("code", null, window.JVCodigo ? window.JVCodigo.resaltar(e.content, e.file_path) : e.content)));
    } else if (e.command) {
      partes.push(window.JVCodigo ? window.JVCodigo.bloque(e.command, "bash", {}) : h("pre", { text: "$ " + e.command }));
    } else if (Object.keys(e).length) {
      partes.push(h("pre", { class: "cd-codigo" }, h("code", null, window.JVCodigo ? window.JVCodigo.resaltar(JSON.stringify(e, null, 2), "json") : JSON.stringify(e, null, 2))));
    }
    if (it.salida) partes.push(h("pre", { class: "cd-salida", text: it.salida }));
    return partes;
  }
  function lineaHerramienta(it) {
    var est = it.estado === "error" ? "bad" : it.estado === "ok" ? "ok" : "corre", cnt = cuentaDiff(it);
    return plegable(it.id, [
      h("span", { class: "cd-h-ico", "aria-hidden": "true" }, icono(ICONO_HERR[it.nombre] || "code")),
      h("span", { class: "cd-h-txt" }, h("b", { text: it.nombre }), h("span", { class: "cd-h-res", text: resumenHerramienta(it) })),
      cnt ? h("span", { class: "cd-h-cnt" }, h("span", { class: "cd-h-mas", text: "+" + cnt.mas }), h("span", { class: "cd-h-menos", text: "−" + cnt.menos })) : null,
      h("span", { class: "cd-h-est " + est, role: "img", "aria-label": est === "ok" ? "Listo" : est === "bad" ? "Falló" : "En curso" }, est === "ok" ? icono("check") : est === "bad" ? icono("x") : null)],
      function () { return detalle(it); }, "cd-h");
  }
  function nodo(it) { return nodoBase(it); }
  function nodoBase(it) {
    if (it.descartado) return null;   // lo que un "volver" dejó fuera de la rama
    if (it.tipo === "usuario") {
      if (it.estado === "recuperado" || it.estado === "cola") return null;
      var m = h("div", { class: "msg me" + (it.estado === "enviando" ? " enviando" : "") + (it.estado === "fallo" ? " fallo" : "") },
        it.imagenes ? (vistasDe(it) || h("small", { class: "cd-fotos", text: it.imagenes === 1 ? "1 foto" : it.imagenes + " fotos" })) : null,
        conSalidas(it), it.estado === "fallo" ? h("small", { class: "cd-fallo", text: "No salió" }) : null);
      if (it.estado === "enviado") m.append(botonMas(it));   // el toque largo sobre el texto es de la selección nativa
      return m;
    }
    if (it.tipo === "texto") {
      if (!it.texto) return null;
      var vis = C.mostrado.has(it.id) ? C.mostrado.get(it.id) : it.texto.length;   // se dibuja solo lo ya revelado: el resto lo va sumando el loop
      if (vis < it.texto.length && /[\uD800-\uDBFF]/.test(it.texto.charAt(vis - 1))) vis--;   // no partir un emoji al medio
      if (C.animando[it.id] && vis < it.texto.length) {   // revelándose: texto plano que crece (ver animarTexto)
        var tn = document.createTextNode(it.texto.slice(0, vis)); C.revela.set(it.id, tn);
        return h("div", { class: "cd-texto cd-revela" }, tn);
      }
      return h("div", { class: "cd-texto" }, md(it.texto.slice(0, vis)));
    }
    if (it.tipo === "pensamiento") {
      if (!it.texto && it.segundos != null) return null;
      var en = it.segundos == null ? "Pensando" : "Pensó " + lapso(it.segundos);
      return plegable(it.id, h("span", { text: en }), function () { return h("div", { class: "cd-pensado", text: it.texto }); }, "cd-pens");
    }
    if (it.tipo === "herramienta") {
      if (hayItem(function (x) { return (x.tipo === "subagente" || x.tipo === "fondo") && x.herramienta === it.id.slice(2); })) return null;
      if (it.nombre === "AskUserQuestion" || it.nombre === "ExitPlanMode" || it.nombre === "TodoWrite") return null;
      return lineaHerramienta(it);
    }
    if (it.tipo === "mostrar") return window.JVMostrar ? window.JVMostrar.nodo(it, C.id) : null;   // astra-mostrar (app/mostrar.js)
    if (it.tipo === "subagente") return tarjetaSub(it);
    if (it.tipo === "fondo") return tarjetaFondo(it);
    if (it.tipo === "permiso") return tarjetaPermiso(it);
    if (it.tipo === "pregunta") return tarjetaPregunta(it);
    if (it.tipo === "plan") return tarjetaPlan(it);
    if (it.tipo === "error") return h("div", { class: "cd-error" }, h("pre", { text: it.texto }));
    if (it.tipo === "comando") return terminal(it);
    if (it.tipo === "rotacion") return h("div", { class: "cd-divisor" }, h("span", { text: it.texto || "Contexto lleno: la charla siguió en una sesión nueva." }));
    return null;
  }
  // Un mensaje del dueño que lleva la salida de comandos (el ! de antes): las salidas van plegadas y se ve el mensaje.
  var CON_SALIDAS = /^Corrí esto en la terminal de la sesión:\n```\n([\s\S]*?)\n```\n\n/;
  function conSalidas(it) {
    var m = CON_SALIDAS.exec(it.texto || "");
    if (!m) return it.texto;
    var n = (m[1].match(/^\$ /gm) || []).length || 1;
    return [plegable("s:" + it.id, h("span", { class: "cd-consal" }, icono("terminal"), n === 1 ? "Con la salida de 1 comando" : "Con la salida de " + n + " comandos"),
      function () { return h("pre", { class: "cd-consal-pre", text: m[1] }); }, "cd-consal-pl", function () { var x = C.items.get(it.id); if (x) repintar(x); }),
      it.texto.slice(m[0].length)];
  }
  // El comando corrido con ! (o "Correr"), como un shell en segundo plano: `$ comando`, la salida con sus últimas líneas, y al pie
  // si Claude la va a ver con tu próximo mensaje. Corriendo: spinner y "Cortar"; si pedía clave o pantalla no se corrió y ofrece la terminal.
  var LINEAS_TERM = 6;
  function duracion(seg) { return seg == null ? "" : seg < 1 ? "<1 s" : seg < 60 ? String(seg).replace(".", ",") + " s" : Math.floor(seg / 60) + " min " + Math.round(seg % 60) + " s"; }
  function terminal(it) {
    var sal = it.salida == null ? "" : String(it.salida).replace(/\s+$/, ""), corre = it.estado === "corriendo", sinCorrer = it.estado === "terminal";
    var err = it.estado === "error" || sinCorrer;
    var copiar = function (t) { return function () { if (window.JVCodigo) window.JVCodigo.copiar(t); }; };
    var editable = C.ses && !C.ses.lectura, lineas = sal ? sal.split("\n") : [], clave = "t:" + it.id, abierto = !!C.abiertos[clave];
    var largo = lineas.length > LINEAS_TERM, visible = abierto || !largo ? sal : lineas.slice(-LINEAS_TERM).join("\n");
    var meta = corre ? "corriendo…" : sinCorrer ? "" : [it.cortado ? "cortado" : it.rc != null && it.rc !== 0 ? "salió con " + it.rc : "", duracion(it.dur)].filter(Boolean).join(" · ");
    var cuerpo;
    if (sinCorrer) {
      cuerpo = h("div", { class: "cd-term-vacio cd-term-aviso" }, "No lo corrí: " + (it.motivo || "pide teclado") + ".");
    } else if (sal) {
      cuerpo = h("pre", { class: "cd-term-sal" + (largo && !abierto ? " cd-term-cola" : "") + (abierto ? " abierta" : ""), text: visible });
    } else {
      cuerpo = h("div", { class: "cd-term-vacio", text: corre ? "Sin salida todavía." : err ? "Terminó con error, sin salida." : "Listo, sin salida." });
    }
    var pie = [];
    if (largo) pie.push(h("button", { class: "cd-term-copiar", type: "button", "aria-expanded": String(abierto), onclick: function () { C.abiertos[clave] = !abierto; repintar(it); } },
      icono("chev"), abierto ? "Ver menos" : "Ver las " + lineas.length + " líneas"));
    if (sinCorrer) {
      if (!soloCode()) pie.push(h("button", { class: "cd-term-copiar cd-term-abrir", type: "button", onclick: function () { abrirEnTerminal(it.comando || ""); } }, icono("terminal"), "Abrir en la terminal"));
      pie.push(h("button", { class: "cd-term-copiar", type: "button", onclick: copiar(it.comando || "") }, icono("copy"), "Copiar el comando"));
    } else if (corre) {
      if (editable) pie.push(h("button", { class: "cd-term-copiar cd-term-cortar", type: "button", onclick: function () { accion("comando_cortar", it.id); } }, icono("x"), "Cortar"));
    } else {
      if (sal) pie.push(h("button", { class: "cd-term-copiar", type: "button", onclick: copiar(sal) }, icono("copy"), "Copiar la salida"));
      var quien = C.ses && C.ses.agente ? "Orchestrator" : "Claude";
      if (it.enviada) {
        pie.push(h("span", { class: "cd-term-copiar cd-term-visto" }, icono("check"), quien + " ya la vio"));
      } else if (editable) {
        var va = it.incluir !== false;
        pie.push(h("button", { class: "cd-term-copiar cd-term-incluir" + (va ? " va" : ""), type: "button", "aria-pressed": String(va), onclick: function () { incluirSalida(it, !va); } },
          icono(va ? "check" : "x"), va ? quien + " la va a ver · No mandar" : "No se la mando · Que la vea"));
        pie.push(h("button", { class: "cd-term-copiar cd-term-mandar", type: "button", onclick: function () { mandarSalidas(it); } }, icono("send"), "Mandársela ahora"));
      }
    }
    return h("div", { class: "cd-term" + (err ? " error" : "") + (corre ? " corriendo" : "") + (sinCorrer ? " sin-correr" : "") },
      h("div", { class: "cd-term-cab" }, h("span", { class: "cd-term-est", "aria-hidden": "true" }), h("code", { class: "cd-term-cmd", text: "$ " + (it.comando || "") }),
        meta ? h("small", { class: "cd-term-meta", text: meta }) : null,
        h("span", { class: "cd-term-acc" },
          h("button", { class: "cb-b", type: "button", title: "Copiar el comando", onclick: copiar(it.comando || "") }, icono("copy")),
          editable && !corre && !sinCorrer ? h("button", { class: "cb-b", type: "button", title: "Correrlo de nuevo", onclick: function () { correrComando(it.comando || "").catch(function () { }); } }, icono("refresh")) : null)),
      cuerpo, pie.length ? h("div", { class: "cd-term-pie", onmousedown: function (e) { e.preventDefault(); } }, pie) : null);   // tocar un botón del bloque no le saca el foco al cuadro (la barra de abajo reaparecería y correría el botón)
  }
  function hayItem(fn) { var si = false; C.items.forEach(function (x) { if (fn(x)) si = true; }); return si; }

  function tarjetaSub(it) {
    var hijos = []; C.items.forEach(function (x) { if (x.tipo === "herramienta" && x.padre === it.herramienta) hijos.push(x); });
    var vivo = it.estado === "corriendo";
    return h("div", { class: "cd-card cd-sub" + (vivo ? " vivo" : "") },
      h("div", { class: "cd-sub-cab" }, h("span", { class: "cd-robot", "aria-hidden": "true" }, h("i"), h("i")),
        h("b", { text: it.descripcion || "Subagente" }), h("small", { text: it.agente }), it.fondo ? h("small", { text: "en segundo plano" }) : null),
      h("div", { class: "cd-sub-act", text: vivo ? (it.actividad || (it.ultimo ? "Usando " + it.ultimo : "Arrancando")) + (it.usos ? " · " + it.usos + " herramientas" : "")
        : (it.estado === "completed" ? "Terminó" : it.estado) + (it.usos ? " · " + it.usos + " herramientas" : "") }),
      it.sesion ? h("button", { class: "btn small ghost cd-ver", type: "button", onclick: function () { location.hash = "#code=" + it.sesion; } }, "Ver en vivo") : null,
      plegable(it.id, h("span", { text: "Detalle" }), function () {
        return [h("small", { class: "cd-sec", text: "Lo que le pidió Claude" }), h("pre", { text: it.prompt }),
          hijos.map(function (x) { return h("div", { class: "cd-h-linea" }, h("span", { class: "cd-h-est " + (x.estado === "error" ? "bad" : x.estado === "ok" ? "ok" : "corre") }), h("b", { text: x.nombre }), h("span", { class: "cd-h-res", text: resumenHerramienta(x) })); }),
          it.resumen ? [h("small", { class: "cd-sec", text: "Resultado" }), md(it.resumen)] : null];
      }));
  }
  // Tarea en segundo plano (un Bash o Monitor): mientras corre muestra los segundos y lo último que escribió.
  function tarjetaFondo(it) {
    var vivo = it.estado === "corriendo";
    var est = vivo ? "Corriendo · " + lapso(Date.now() / 1000 - it.inicio)
      : it.estado === "completed" ? "Terminó" : it.estado === "failed" ? "Falló" : "Cortada";
    return h("div", { class: "cd-card cd-sub cd-fondo" + (vivo ? " vivo" : "") },
      h("div", { class: "cd-sub-cab" }, h("span", { class: "cd-fondo-ico", "aria-hidden": "true" }, icono("terminal")),
        h("b", { text: it.descripcion || "Tarea en segundo plano" }), h("small", { text: "en segundo plano" })),
      h("div", { class: "cd-sub-act", text: est }),
      it.salida ? h("pre", { class: "cd-fondo-sal", text: it.salida }) : null);
  }
  function responder(it, decision, extra) {
    return api("/api/code/responder", { method: "POST", body: Object.assign({ id: C.id, rid: it.rid, decision: decision }, extra || {}) })
      .then(function () {
        // ya está contestado: la notificación de esta sesión (la del push) no sirve más
        if (!navigator.serviceWorker) return;
        navigator.serviceWorker.ready.then(function (r) { return r.getNotifications({ tag: "code-" + C.id }); })
          .then(function (ns) { ns.forEach(function (n) { n.close(); }); })
          .catch(function () {});
      })
      .catch(function (e) { toast(J.textoError(e, "No pude mandar la respuesta.")); });
  }
  var NOMBRES_ESTADO = { permitido: "Permitido", siempre: "Permitido siempre", rechazado: "Rechazado", vencido: "Ya no hacía falta", contestada: "Contestada" };
  function tarjetaPermiso(it) {
    if (it.estado !== "pendiente") {
      return h("div", { class: "cd-resuelto " + (it.estado === "rechazado" ? "bad" : "") }, h("b", { text: it.herramienta }), " " + (NOMBRES_ESTADO[it.estado] || it.estado).toLowerCase());
    }
    return h("div", { class: "cd-card cd-pide" },
      h("div", { class: "cd-pide-cab" }, h("b", { text: (C.ses && C.ses.modelo === "orchestrator" ? "opencode" : "Claude") + " quiere usar " + it.herramienta }), it.agente ? h("small", { text: "subagente" }) : null),
      it.descripcion ? h("p", { text: it.descripcion }) : null,
      detalle({ nombre: it.nombre, entrada: it.entrada }),
      h("div", { class: "cd-botones" },
        J.boton("Permitir", "primary", function () { return responder(it, "si"); }),
        it.siempre ? J.boton("Siempre", "ghost", function () { return responder(it, "siempre"); }) : null,
        J.boton("Rechazar", "danger", function () { return responder(it, "no"); })));
  }
  function tarjetaPregunta(it) {
    if (it.estado !== "pendiente") {
      var r = it.respuestas || {}, preguntas = it.preguntas || [];
      if (!preguntas.length) return h("div", { class: "cd-resuelto" }, NOMBRES_ESTADO[it.estado] || it.estado);
      return h("div", { class: "cd-card cd-pide cd-hecha" },
        h("div", { class: "cd-pide-cab" }, h("b", { text: "Pregunta" }), h("small", { text: Object.keys(r).length ? "contestada" : "sin contestar" })),
        preguntas.map(function (q) {
          var v = r[q.question];
          return h("div", { class: "cd-qa" },
            q.header ? h("small", { class: "cd-sec", text: q.header }) : null,
            h("p", { class: "cd-qa-q", text: q.question }),
            v ? h("span", { class: "cd-qa-r" }, icono("check"), h("span", { text: [].concat(v).join(", ") }))
              : h("span", { class: "cd-qa-nada", text: "Sin contestar" }));
        }));
    }
    var sel = {}, otra = {};
    var cuerpo = it.preguntas.map(function (q) {
      sel[q.question] = [];
      var botones = q.options.map(function (o) {
        var b = h("button", { class: "cd-opcion", type: "button", "aria-pressed": "false" }, h("b", { text: o.label }), o.description ? h("small", { text: o.description }) : null);
        b.addEventListener("click", function () {
          var l = sel[q.question], i = l.indexOf(o.label);
          if (q.multiSelect) { if (i < 0) l.push(o.label); else l.splice(i, 1); }
          else sel[q.question] = i < 0 ? [o.label] : [];
          b.parentNode.querySelectorAll(".cd-opcion").forEach(function (x, n) { x.setAttribute("aria-pressed", String(sel[q.question].indexOf(q.options[n].label) >= 0)); });
        });
        return b;
      });
      otra[q.question] = h("input", { class: "field cd-otra", placeholder: "Otra respuesta", "aria-label": "Otra respuesta para " + q.header });
      otra[q.question].addEventListener("input", function () {
        if (!otra[q.question].value.trim()) return;
        sel[q.question] = [];
        botones.forEach(function (x) { x.setAttribute("aria-pressed", "false"); });
      });
      return h("div", { class: "cd-preg" }, h("small", { class: "cd-sec", text: q.header }), h("p", { text: q.question }),
        h("div", { class: "cd-opciones" }, botones), otra[q.question]);
    });
    return h("div", { class: "cd-card cd-pide" }, h("div", { class: "cd-pide-cab" }, h("b", { text: (C.ses && C.ses.modelo === "orchestrator" ? "opencode" : "Claude") + " te pregunta" })), cuerpo,
      h("div", { class: "cd-botones" },
        J.boton("Responder", "primary", function () {
          var resp = {}, falta = false;
          it.preguntas.forEach(function (q) {
            var t = otra[q.question].value.trim(), l = sel[q.question];
            if (t) resp[q.question] = t;
            else if (l.length) resp[q.question] = q.multiSelect ? l.join(", ") : l[0];
            else falta = true;
          });
          if (falta) { toast("Falta contestar alguna."); return; }
          return responder(it, "si", { respuestas: resp });
        }),
        J.boton("No contestar", "ghost", function () { return responder(it, "no"); })));
  }
  function tarjetaPlan(it) {
    if (it.estado !== "pendiente") return h("div", { class: "cd-resuelto" }, h("b", { text: "Plan" }), " " + (it.estado === "rechazado" ? "devuelto para seguir planeando" : "aprobado"));
    var nota = h("textarea", { class: "field cd-nota", rows: "2", placeholder: "Qué cambiarías (opcional)", "aria-label": "Comentario sobre el plan" });
    return h("div", { class: "cd-card cd-pide" }, h("div", { class: "cd-pide-cab" }, h("b", { text: "Plan para aprobar" })), md(it.plan), nota,
      h("div", { class: "cd-botones" },
        J.boton("Aprobar", "primary", function () { return responder(it, "si"); }),
        J.boton("Seguir planeando", "ghost", function () { return responder(it, "no", { mensaje: nota.value.trim() || "Seguí planeando." }); })));
  }

  function cerrarSesion() {
    if (window.JVDetalles && window.JVDetalles.cerrarHoja) window.JVDetalles.cerrarHoja();
    api("/api/code/accion", { method: "POST", body: { id: C.id, accion: "cerrar" } }).then(function (r) { if (r && r.aviso) toast(r.aviso); location.hash = "#code-bandeja"; })
      .catch(function (e) { toast(J.textoError(e, "No pude cerrarla.")); });
  }
  /* ---------- Cabecera, estado vivo y barra de estado ---------- */
  function pintarCab() {
    var s = C.ses;
    if (s && s.lectura) {   // un agente (subagente o corrida suelta) se mira, no se le escribe
      return poner(cab, [volver(s.madre ? "Charla" : "Sesiones", s.madre ? "#code=" + s.madre : "#code-bandeja"),
        h("span", { class: "cd-tit" }, h("b", { text: s.titulo || "Agente" }), h("small", { text: (s.agente || "Claude") + (s.cwd ? " · " + corto(s.cwd) : "") })),
        botonAgentes()]);
    }
    poner(cab, [h("button", { class: "cd-volver", type: "button", "aria-label": "Volver a Sesiones", onclick: function () { location.hash = "#code-bandeja"; } }, atras(), h("span", { class: "cd-volver-txt", text: "Sesiones" })),
      h("span", { class: "cd-tit" }, h("b", { text: s ? s.titulo || "Sesión nueva" : "…" }), s ? h("small", { text: corto(s.cwd) + (s.maquina && s.maquina !== "servidor" ? " · desde " + s.maquina : "") }) : null),
      s && s.contexto ? h("button", { class: "cd-b cd-ctx", type: "button", "aria-label": "Contexto de la sesión", onclick: function () {
        toast("Contexto: " + s.contexto.toLocaleString("es-AR") + " tokens" + (s.ventana ? " de " + s.ventana.toLocaleString("es-AR") : ""));
      } }, s.ventana ? anillo(s.contexto / s.ventana, "") : null, miles(s.contexto)) : null,   // en el celu, a la izquierda de Agentes; en la PC ya está en la fila de abajo
      botonAgentes(),
      window.JVDetalles ? window.JVDetalles.boton() : null,   // panel de la sesión: plan, contexto, salidas, cambios, entorno
      s ? (function () { var b = J.armar("Cerrar", "¿Cerrar?", cerrarSesion, "ghost cd-cerrar"); return b; })() : null]);
  }
  function palabraEstado(s0) {   // s0: una sesión suelta (para los checks); sin ella, la abierta
    var s = s0 || C.ses; if (!s) return "";
    var seg = lapso(Date.now() / 1000 - s.turno), p = PALABRAS[C.palabra % PALABRAS.length];
    if (s.estado === "pensando") return p[0] + " · " + seg;
    if (s.estado === "herramienta") { var ult = null; C.items.forEach(function (x) { if (x.tipo === "herramienta" && !x.padre) ult = x; }); var que = ult ? String(resumenHerramienta(ult) || "").split("\n")[0].replace(/^\/home\/[^/]+/, "~") : "";
      return "Usando " + (ult ? ult.nombre : "una herramienta") + (que ? ": " + (que.length > 44 ? que.slice(0, 43) + "…" : que) : "") + " · " + seg; }   // qué corre, como "Running wc 1m 10s"
    if (s.estado === "escribiendo") return "Escribiendo · " + seg;
    if (s.estado === "termino") return p[1] + " " + lapso(s.ultimo - s.turno);
    if (s.estado === "sin_cupo") return "Sin cupo · sigue sola a las " + hora(s.sin_cupo);
    return ESTADOS[s.estado] || "";
  }
  // El orbe con lo que está haciendo va abajo de todo en el chat, como la línea de estado de Claude.
  function pintarVivo() {
    var est = C.ses ? C.ses.estado : "reposo";
    var sinRed = C.fallos >= 2;
    if (est === "reposo" && !sinRed) return vivo.remove();
    // se arma una vez y después solo cambian la clase y el texto: rearmarlo reinicia las animaciones (se ven cortes)
    if (!vivo.firstChild) vivo.append(window.JVOrbe.crear({ mini: true }), h("span", { class: "cd-palabra" }));
    var estOrbe = sinRed ? "error" : est;
    vivo.firstChild.className = "jv-orbe mini cd-orbe " + estOrbe;   // la clase jv-orbe no se pierde: la pone acá
    window.JVOrbe.estado(vivo.firstChild, ({ pensando: "piensa", herramienta: "piensa", escribiendo: "habla", necesita: "escucha" })[estOrbe]);
    var p = sinRed ? "Sin conexión, reintentando…" : palabraEstado();
    if (vivo.lastChild.textContent !== p) vivo.lastChild.textContent = p;
    if (log.lastChild !== vivo) log.append(vivo);
  }
  function pintarBarra() {
    var s = C.ses; if (!s) return poner(barra, []);
    var falta = s.cache_hasta - Date.now() / 1000, partes = [];
    if (s.contexto) partes.push(h("button", { class: "cd-b" + (relevoPasado(s) ? " warn" : ""), type: "button", onclick: function () {
      toast("Contexto: " + s.contexto.toLocaleString("es-AR") + " tokens" + (s.ventana ? " de " + s.ventana.toLocaleString("es-AR") : "") + (relevoPasado(s) ? ". Relevo apagado: la ventana puede llenarse." : ""));
    } }, s.ventana ? anillo(s.contexto / s.ventana, "") : null, "Contexto " + miles(s.contexto)));
    if (s.cache_hasta) {
      partes.push(h("button", { class: "cd-b" + (falta < 300 ? " warn" : ""), type: "button", onclick: function () {
        toast(falta > 0 ? "El cache dura 1 h desde la última respuesta. Si vence, el próximo mensaje cuesta más cupo." : "El caché venció: el próximo mensaje relee todo" + (s.contexto ? " (~" + miles(s.contexto) + ")" : "") + ".");
      } }, falta > 0 ? "Caché " + Math.floor(falta / 60) + ":" + ("0" + Math.floor(falta % 60)).slice(-2) : "Caché vencido"));
    }
    partes.push(h("span", { class: "grow" }), C.ses.modelo === "orchestrator" || C.ses.modelo === "deepseek" ? null : cupo());   // ni opencode ni deepseek tienen las cuotas de 5 h ni semanales de Claude
    poner(barra, partes);
  }
  function pintarTodos() {
    var l = (C.ses && C.ses.todos) || [];
    todos.hidden = !l.length || l.every(function (t) { return t.estado === "completed"; });
    if (todos.hidden) return;
    var hechos = l.filter(function (t) { return t.estado === "completed"; }).length, ahora = l.filter(function (t) { return t.estado === "in_progress"; })[0];
    poner(todos, plegable("todos", [h("b", { text: hechos + "/" + l.length }), h("span", { text: ahora ? ahora.texto : "Tareas" })], function () {
      return h("ul", null, l.map(function (t) { return h("li", { class: t.estado, text: t.texto }); }));
    }, "cd-todo", pintarTodos));
  }
  // La cola: ya no es lo normal (un mensaje en pleno turno entra directo). Queda para sin cupo, relevo y opencode; "Mandar ya" interrumpe.
  function pintarCola() {
    var en = C.cola.map(function (id) { return C.items.get(id); }).filter(Boolean);
    cola.hidden = !en.length;
    poner(cola, en.map(function (it) {
      return h("div", { class: "cd-encola" }, h("span", { text: it.texto }),
        J.boton("Mandar ya", "ghost", function () { return accion("mandar_ya", it.id); }),
        J.boton("Recuperar", "ghost", function () {
          return accion("recuperar", it.id).then(function (r) { if (r && r.texto != null) { txt.value = r.texto; txt.dispatchEvent(new Event("input")); } });
        }));
    }));
  }
  function accion(a, item) {
    return api("/api/code/accion", { method: "POST", body: { id: C.id, accion: a, item: item } }).catch(function (e) { toast(J.textoError(e, "No se pudo.")); });
  }
  // El toque largo sobre el texto es de la selección nativa del celu/sistema (no se pisa): las acciones del mensaje del dueño
  // (Volver acá) sale del botón "···" del mensaje.
  function botonMas(it) {
    return h("button", { class: "cd-msg-mas", type: "button", "aria-label": "Más acciones del mensaje", title: "Más acciones", onclick: function (e) { e.stopPropagation(); volverA(it); } }, "···");
  }
  function volverA(it) {   // volver la charla a ese mensaje y dejarlo para editar
    hoja("Tu mensaje", [["Volver acá", "Borra lo que vino después y te lo deja para editar", function () {
      return accion("volver", it.id).then(function (r) { if (r && r.texto != null) { txt.value = r.texto; txt.dispatchEvent(new Event("input")); } });
    }]]);
  }

  /* ---------- Selectores (agente, esfuerzo, modo), / y ? ---------- */
  function capa(titulo, contenido, alCerrar, opt) {   // hoja de abajo con lo que se le pase adentro; opt: {clase, cab}
    opt = opt || {};
    var fondo = h("div", { class: "ctx-fondo" }), menu = h("div", { class: "ctx-menu cd-hoja" + (opt.clase ? " " + opt.clase : "") }, opt.cab || h("p", { class: "ctx-q", text: titulo }), contenido);
    var c = h("div", { class: "ctx", role: "dialog", "aria-label": titulo }, fondo, menu);
    fondo.addEventListener("click", J.cerrarCapa);
    document.body.append(c);
    requestAnimationFrame(function () { c.classList.add("in"); });
    J.abrirCapa(function () { c.remove(); if (alCerrar) alCerrar(); });
  }
  function hoja(titulo, opciones) {   // menú de abajo; opciones: [[etiqueta, detalle, fn, marcada]] o un string (título de sección)
    capa(titulo, h("div", { role: "menu" }, opciones.map(function (o) {
      if (typeof o === "string") return h("p", { class: "ctx-q", text: o });
      return h("button", { class: "ctx-it", type: "button", role: "menuitem", onclick: function () {
        if (!o[2]) { J.cerrarCapa(); return; }
        var fired = false;
        var listener = function () { if (fired) return; fired = true; window.removeEventListener("popstate", listener); o[2](); };
        window.addEventListener("popstate", listener);
        J.cerrarCapa();
      } },
        h("span", { class: "cd-hoja-txt" }, h("span", { text: o[0] }), o[1] ? h("small", { text: o[1] }) : null), o[3] ? icono("check") : null);
    })));
  }

  /* ---------- Agentes: todo lo que corre, de todas las charlas y máquinas, en vivo ---------- */
  // Long-poll propio mientras Code está a la vista: el puente contesta a lo sumo una vez por segundo.
  function bucleAgentes() {
    if (C.agCtl) return;
    var ctl = C.agCtl = new AbortController();
    // Pestaña oculta: no se pide nada. El riel y el botón "Agentes" siguen vivos al volver (visibilitychange retoma).
    var retomar = function () { if (!document.hidden && C.agCtl === ctl) { document.removeEventListener("visibilitychange", retomar); C.agPausa = null; vuelta(); } };
    function vuelta() {
      if (document.hidden) { if (!C.agPausa) { C.agPausa = retomar; document.addEventListener("visibilitychange", retomar); } return; }
      var espera = C.agSeq && !C.agCaido ? 25 : 0, vc = new AbortController(), vencido = false;
      var cortar = function () { vc.abort(); };
      var tope = setTimeout(function () { vencido = true; vc.abort(); }, (espera + 10) * 1000);   // red colgada (celu sin señal): fetch no tiene tope propio
      ctl.signal.addEventListener("abort", cortar);
      var listo = function () { clearTimeout(tope); ctl.signal.removeEventListener("abort", cortar); };
      api("/api/code/agentes?desde=" + C.agSeq + "&espera=" + espera + "&cli=" + C.cli, { signal: vc.signal }).then(function (r) {
        listo();
        if (C.agCtl !== ctl) return;
        C.agSeq = r.seq; C.agCaido = false;
        // el puente manda solo las filas que cambiaron (y las bajas): se junta con lo que ya había
        if (r.completo) C.agMap = {};
        (r.agentes || []).forEach(function (a) { C.agMap[a.id] = a; });
        (r.bajas || []).forEach(function (id) { delete C.agMap[id]; });
        if (Array.isArray(r.mensajes)) {   // los últimos mensajes entre agentes: el rayito del Pizarrón y la chispa del orbe
          var topeMsg = r.mensajes.reduce(function (m, x) { return Math.max(m, Number(x.n) || 0); }, 0);
          if (C.msgVisto != null && topeMsg > C.msgVisto) document.dispatchEvent(new CustomEvent("jv-msg", { detail: { n: topeMsg - C.msgVisto } }));
          C.msgVisto = Math.max(C.msgVisto || 0, topeMsg);
          C.msgs = r.mensajes;
        }
        C.ags = Object.keys(C.agMap).map(function (k) { return C.agMap[k]; })
          .sort(function (a, b) { return (b.ultimo || 0) - (a.ultimo || 0); });   // la más nueva primero, como el feed del puente
        pintarBotonAgentes(); pintarHojaAgentes();
        vuelta();
      }).catch(function (e) {
        listo();
        if (C.agCtl !== ctl || (e && e.name === "AbortError" && !vencido)) return;
        if (e.status === 401 || e.status === 403) { C.agCtl = null; return; }   // sin sesión o sin huella: la bandeja ya lo dice
        C.agCaido = true;
        setTimeout(function () { if (C.agCtl === ctl) vuelta(); }, e.status ? 4000 : 2000);
      });
    }
    vuelta();
  }
  function botonAgentes() {   // el mismo botón va en la bandeja y en cada charla
    if (!C.agBtn) {
      C.agBtn = h("button", { class: "cd-agbtn", type: "button", onclick: abrirHojaAgentes },
        h("span", { class: "cd-agbtn-punto", "aria-hidden": "true" }), h("span", { class: "cd-agbtn-txt", text: "Agentes" }), h("b"));
    }
    // al volver a ponerlo en la cabecera el latido arranca de nuevo: se lo sigue en fase con el reloj, así no salta
    C.agBtn.firstChild.style.animationDelay = -(Date.now() % 2000) + "ms";
    pintarBotonAgentes();
    return C.agBtn;
  }
  function pintarBotonAgentes() {
    if (!C.agBtn) return;
    var n = C.ags.filter(function (a) { return a.ocupado && a.tipo !== "lab"; }).length;   // el laboratorio no cuenta acá: la hoja lo pinta aparte
    C.agBtn.classList.toggle("vivo", n > 0);
    C.agBtn.lastChild.textContent = n ? String(n) : "";
    C.agBtn.setAttribute("aria-label", n ? "Agentes: " + n + " trabajando" : "Agentes");
  }
  function abrirHojaAgentes() {
    var cerrar = h("button", { class: "btn ghost mf-x", type: "button", "aria-label": "Cerrar", onclick: J.cerrarCapa }, icono("x"));
    C.agCuenta = h("small", { class: "cd-ags-cuenta" });
    var cab = h("div", { class: "mf-cab" }, h("div", { class: "mf-tit" }, h("b", { text: "Agentes" }), C.agCuenta), cerrar);
    C.agCuerpo = h("div", { class: "cd-ags" });
    C.agHoja = h("div", { class: "cd-ags-hoja-in" }, C.agCuerpo);
    pintarHojaAgentes();
    capa("Agentes", C.agHoja, function () { C.agHoja = C.agCuerpo = C.agCuenta = null; }, { clase: "cd-ags-hoja", cab: cab });
  }
  function lapso(s) {   // los relojes del turno, en corto y con dos unidades como máximo: 42 s, 1m 53s, 1h 2m
    s = Math.max(0, Math.round(s));
    if (s < 60) return s + " s";
    var min = Math.floor(s / 60), seg = s % 60;
    if (min < 60) return seg ? min + "m " + seg + "s" : min + "m";
    var hs = Math.floor(min / 60), rmin = min % 60;
    return rmin ? hs + "h " + rmin + "m" : hs + "h";
  }
  function durar(ts) {   // dos unidades como máximo: 42 s, 23 min, 3 h 40 min, 6 d 14 h
    var s = Math.max(0, Math.round(Date.now() / 1000 - ts));
    if (s < 60) return s + " s";
    var min = Math.floor(s / 60);
    if (min < 60) return min + " min";
    var hs = Math.floor(min / 60), rmin = min % 60;
    if (hs < 24) return rmin ? hs + " h " + rmin + " min" : hs + " h";
    var dias = Math.floor(hs / 24), rhs = hs % 24;
    return rhs ? dias + " d " + rhs + " h" : dias + " d";
  }
  function filaAgente(a) {
    var acc = a.acciones || [], ahora = acc[acc.length - 1];
    var de = a.titulo_madre ? "de " + a.titulo_madre : a.maquina ? "desde " + a.maquina : "suelto";
    var id = String(a.id || ""), terminal = id.indexOf("c:") === 0 || id.indexOf("e:") === 0;
    var titulo = a.titulo || a.agente || "Agente", meta = [a.agente, de].filter(Boolean).join(" · ");
    return h("button", { class: "ml-card " + (a.ocupado ? "corriendo" : "fin"), type: "button", onclick: function () { if (terminal) irAlPizarron(a); else irAgente(a); } },
      h("span", { class: "ml-punto", "aria-hidden": "true" }),
      h("span", { class: "cd-ags-cab" }, h("b", { text: titulo, title: titulo }),
        a.ocupado && a.inicio ? h("small", { "data-inicio": String(a.inicio), text: durar(a.inicio) }) : a.ocupado ? null : h("small", { text: "hace " + hace(a.ultimo) })),
      h("span", { class: "cd-ags-meta", text: meta, title: meta }),
      h("span", { class: "cd-ags-act" },
        acc.slice(0, -1).map(function (x) { return h("span", { class: "cd-ags-linea antes", text: x, title: x }); }),
        ahora ? h("span", { class: "cd-ags-linea", text: ahora, title: ahora }) : null));
  }
  function pintarHojaAgentes() {
    if (!C.agCuerpo) return;
    var labs = C.ags.filter(function (a) { return a.tipo === "lab"; });   // el laboratorio va siempre arriba, fuera del plegable
    var vivos = C.ags.filter(function (a) { return a.ocupado && a.tipo !== "lab"; }), listos = C.ags.filter(function (a) { return !a.ocupado && a.tipo !== "lab"; });
    if (C.agCuenta) {
      C.agCuenta.textContent = !C.agSeq ? "Buscando agentes…" : vivos.length
        ? vivos.length + " corriendo · " + listos.length + (listos.length === 1 ? " terminado" : " terminados") : "Nada corriendo";
      C.agCuenta.classList.toggle("vivo", !!C.agSeq && vivos.length > 0);
    }
    var cuerpo;
    if (!C.agSeq) cuerpo = [h("p", { class: "ml-vacio", text: "Buscando agentes…" })];
    else if (C.agCaido) cuerpo = [h("p", { class: "ml-vacio", text: "Sin conexión. Reintento solo." }),
      J.boton("Reintentar", "ghost", function () { window.JVCode.reintentar(); })];
    else {
      cuerpo = labs.map(filaLab).concat(vivos.map(filaAgente));
      if (!cuerpo.length) cuerpo = [h("p", { class: "ml-vacio", text: "No hay agentes trabajando ahora." })];
    }
    // el encargo va arriba, fuera de los agentes: es un pedido para el laboratorio, no una charla
    poner(C.agCuerpo, [encargoLab()].concat(cuerpo).concat(   // poner aplana un solo nivel
      listos.length ? [plegable("ag-listos", [h("span", { text: "Terminados en la última hora" }), h("b", { text: String(listos.length) })],
        function () { return listos.map(filaAgente); }, "cd-ags-listos", pintarHojaAgentes)] : []));
  }
  // El laboratorio no es una charla: la tarjeta se pinta igual, pero tocarla no navega a ningún lado.
  function filaLab(a) {
    var card = filaAgente(a).cloneNode(true);   // cloneNode no copia el onclick de filaAgente
    card.onclick = function () { toast("El laboratorio corre solo en el server: no es una charla."); };
    return card;
  }
  // Sección para dejar un encargo al laboratorio: un texto y un botón. El ciclo del laboratorio lo toma solo.
  function encargoLab() {
    if (!C.encargo) {
      C.encargo = h("textarea", { class: "field", rows: "3", placeholder: "Qué le pedís al laboratorio (una línea, concreto).", "aria-label": "Encargo al laboratorio" });
    }
    return h("div", { class: "cd-card" },
      h("small", { class: "cd-sec", text: "Dejar un encargo al laboratorio" }), C.encargo,
      h("div", { class: "cd-botones" }, J.boton("Enviar encargo", "primary", function () { return enviarEncargo(); })));
  }
  function enviarEncargo() {
    var texto = (C.encargo && C.encargo.value || "").trim();
    if (!texto) { toast("Escribile algo al laboratorio."); return; }
    return api("/api/code/encargo", { method: "POST", body: { texto: texto } }).then(function (r) {
      toast("Encargo enviado: " + r.id + " (" + r.ruta + ")");
      if (C.encargo) C.encargo.value = "";
    }).catch(function (e) { toast(J.textoError(e, "No se pudo enviar el encargo.")); });
  }
  // Abre la vista del agente; un subagente o tarea de claude no la tiene: se abre su charla en la tarjeta.
  function irAgente(a) {
    var destino = "#code=" + a.sesion;
    C.irA = a.item;
    window.addEventListener("popstate", function ir() {   // después de que se cierre la hoja (cerrarCapa vuelve atrás en el historial)
      window.removeEventListener("popstate", ir);
      if (location.hash === destino) irAItem(); else location.hash = destino;
    });
    J.cerrarCapa();
  }
  // Una fila c: (Claude de terminal) o e: (corrida del arnés) no es una charla: abre el pizarrón.
  function irAlPizarron(a) {
    window.addEventListener("popstate", function ir() {
      window.removeEventListener("popstate", ir);
      location.hash = "#mapa";
    });
    J.cerrarCapa();
    toast("Corre en la terminal de " + (a.maquina || "pca") + ": miralo en el Pizarrón");
  }
  function irAItem() {
    var n = C.irA && C.nodos.get(C.irA);
    if (!n) return;
    C.irA = null; C.alFondo = false;
    pintarFondo();
    n.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function ajustar(k, v) {
    var b = {}; b.id = C.id; b[k] = v;
    return api("/api/code/ajustar", { method: "POST", body: b }).then(function (r) { C.ses = r.sesion; pintarSelectores(); })
      .catch(function (e) { toast(J.textoError(e, "No se pudo cambiar.")); });
  }
  function menuLista(lista, k, titulo) {   // la hoja de un selector; la usan el chip y el comando /model
    hoja(titulo, lista.map(function (p) { return [p[1], null, function () { ajustar(k, p[0]); }, p[0] === C.ses[k]]; }));
  }
  function selector(lista, k, titulo) {
    return h("button", { class: "chip cd-chip", type: "button", text: etiqueta(lista, C.ses[k]), onclick: function () {
      menuLista(lista, k, titulo);
    } });
  }
  function menuModelo() {   // el comando /model abre lo mismo que el chip de agente (u oc_modelo en Orchestrator)
    if (C.ses.modelo === "orchestrator") listaModelosOc(C.ses.oc_modelo, function (id) { ajustar("oc_modelo", id); }, C.ses.maquina || "servidor");
    else menuLista(modelos(), "modelo", "Agente");
  }
  function chipOc() {   // el agente de una sesión Orchestrator es fijo; lo que se elige es el modelo de opencode (su código crudo)
    return h("button", { class: "chip cd-chip", type: "button", text: "Orchestrator · " + C.ses.oc_modelo,
      onclick: menuModelo });
  }
  function chipVariante() {   // el esfuerzo es el del modelo (variants); si el modelo no tiene, no hay chip
    var vs = variantes(C.ses.oc_modelo), v = C.ses.variante || "";
    return vs.length ? h("button", { class: "chip cd-chip", type: "button", text: etiqueta(vs, v), onclick: function () {
      hoja("Esfuerzo", vs.map(function (p) { return [p[1], null, function () { ajustar("variante", p[0]); }, p[0] === v]; }));
    } }) : null;
  }
  function pintarSelectores() {
    if (!C.ses) return poner(menuBarra, []);
    var oc = C.ses.modelo === "orchestrator", maq = C.ses.maquina || "servidor";   // el catálogo es el de la máquina de la sesión
    if (oc && OC_MAQ !== maq && C.ocPide !== maq) { C.ocPide = maq; traerModelosOc(maq).then(pintarSelectores, function () { C.ocPide = ""; }); }
    poner(menuBarra, [oc ? chipOc() : selector(modelos(), "modelo", "Agente"), oc ? chipVariante() : selector(ESFUERZOS, "esfuerzo", "Esfuerzo"), selector(MODOS, "modo", "Permisos"),
      h("span", { class: "grow" }),
      h("button", { class: "chip cd-chip", type: "button", "aria-label": "Comandos y skills", text: "?", onclick: ayuda })].filter(Boolean));
  }
  function traerComandos() {
    if (C.comandos) return Promise.resolve(C.comandos);
    return api("/api/code/comandos?id=" + encodeURIComponent(C.id)).then(function (r) {
      // los que resuelve la app (nativo) van siempre: opencode no los manda en su lista
      var hay = r.comandos.map(function (c) { return c.nombre; }), l = r.comandos.concat(NATIVOS.filter(function (c) { return hay.indexOf(c.nombre) < 0; }));
      C.comandos = l.length ? l : null; C.entorno = r.entorno; return l;
    });
  }
  var NATIVOS = [["clear", "Sesión nueva con la misma carpeta y agente"], ["model", "Cambiar el modelo"], ["context", "Cuánto contexto lleva"],
    ["usage", "Cupo de Claude"], ["resume", "Volver a las sesiones"], ["mcp", "Servidores MCP de la sesión"],
    ["plugins", "Plugins instalados"], ["skills", "Skills disponibles"]].map(function (c) { return { nombre: c[0], texto: c[1], args: "" }; });
  function ayuda() {
    traerComandos().then(function (l) {
      hoja("Comandos y skills de esta sesión", l.map(function (c) {
        return ["/" + c.nombre + (c.args ? " " + c.args : ""), c.texto.replace(/\s*\((user|project|plugin|bundled)\)$/, "").slice(0, 140), function () {
          txt.value = "/" + c.nombre + " "; txt.focus(); txt.dispatchEvent(new Event("input"));
        }];
      }));
    }).catch(function (e) { toast(J.textoError(e, "No pude traer los comandos.")); });
  }
  function pintarSug() {
    var m = /^\/(\S*)$/.exec(txt.value);
    if (!m) { sugerencias.hidden = true; return; }
    traerComandos().then(function (l) {
      var q = m[1].toLowerCase(), f = (l || []).filter(function (c) { return c.nombre.toLowerCase().indexOf(q) >= 0; }).slice(0, 8);
      sugerencias.hidden = !f.length || !/^\/\S*$/.test(txt.value);
      poner(sugerencias, f.map(function (c) {
        return h("button", { class: "cd-sug-it", type: "button", onclick: function () { txt.value = "/" + c.nombre + " "; txt.focus(); sugerencias.hidden = true; pintarEnviar(); } },
          h("b", { text: "/" + c.nombre }), h("small", { text: c.texto.replace(/\s*\((user|project|plugin|bundled)\)$/, "").slice(0, 90) }));
      }));
    }).catch(function () { sugerencias.hidden = true; });
  }

  /* ---------- Mandar, fotos y parar ---------- */
  // La sugerencia de Claude (lo que probablemente escribas después): placeholder gris en el cuadro,
  // Tab la acepta en la PC; en el celu un chip arriba del cuadro la pone en el cuadro (sin mandar).
  function pintarSugerencia() {
    if (!txt || !sugChip) return;
    var s = C.ses || {}, su = s.sugerencia || null;
    if (su !== sugUsada) sugUsada = null;   // llegó otra (o se acabó): se puede mostrar de nuevo
    var mostrar = !!(su && !sugUsada && !txt.value.trim());
    txt.placeholder = mostrar ? su : "Escribile a Claude";
    sugChip.hidden = !(mostrar && !s.ocupado && window.matchMedia("(pointer: coarse)").matches);
    if (su) sugChip.textContent = su;
  }
  function pintarEnviar() {
    if (!btnEnviar) return;
    pintarSugerencia();
    var ocupado = C.ses && C.ses.ocupado, vacio = !txt.value.trim() && !C.imagenes.length && !C.archivos.length;
    var parar = ocupado && vacio;
    btnEnviar.classList.toggle("cd-parar", !!parar);
    btnEnviar.setAttribute("aria-label", parar ? "Parar" : "Enviar");
    poner(btnEnviar, parar ? h("span", { class: "cd-cuadro" }) : icono("send"));
    btnEnviar.disabled = (!parar && vacio) || C.subiendoArch > 0;
    pintarCola();
  }
  function relevoPasado(s) { return s.relevo_auto === false && s.tope_relevo > 0 && s.contexto >= s.tope_relevo; }   // relevo apagado y contexto sobre el tope
  function textoContexto() {   // la fila de /context: tokens en uso y, si se sabe, la ventana y el porcentaje
    var s = C.ses || {};
    if (!s.contexto) return "Todavía sin medir";
    var t = s.contexto.toLocaleString("es-AR") + " tokens";
    return s.ventana ? t + " de " + s.ventana.toLocaleString("es-AR") + " · " + pct(s.contexto / s.ventana) : t;
  }
  var ESTADO_MCP = { connected: "Conectado", failed: "Falló", pending: "Conectando", "needs-auth": "Falta autorizar" };   // otro status se muestra tal cual
  // Filas de las hojas /mcp, /plugins y /skills: salen del entorno que trajo el último init de claude (C.entorno).
  function hojaEntorno(cual) {
    var e = C.entorno || { mcp: [], plugins: [], skills: [] }, filas;
    if (cual === "mcp") {
      filas = (e.mcp || []).map(function (s) {
        var nombre = String(s.name || "").replace(/^plugin:/, "").replace(/^claude\.ai /, "");   // solo para mostrar
        if (!nombre) nombre = s.name || "";
        var estado = ESTADO_MCP[s.status] || s.status || "";
        return [nombre, [estado, s.source].filter(Boolean).join(" · "), function () {}, false];
      });
    } else if (cual === "plugins") {
      filas = (e.plugins || []).map(function (p) {
        return [p.name || "", p.version || p.source || "", function () {}, false];
      });
    } else {   // skills: la fila pone /<nombre> en el cuadro, como ayuda
      filas = (e.skills || []).map(function (n) {
        return [String(n), null, function () {
          txt.value = "/" + n + " "; txt.focus(); txt.dispatchEvent(new Event("input"));
        }, false];
      });
    }
    if (!filas.length) filas = [["Sin datos todavía: mandá un mensaje y probá de nuevo", null, function () {}, false]];
    hoja(cual === "mcp" ? "Servidores MCP" : cual === "plugins" ? "Plugins instalados" : "Skills disponibles", filas);
  }
  // Comandos de Claude Code que abren una pantalla de la app en vez de irse al agente: /model /context /usage
  // /resume /clear /mcp /plugins /skills. Con argumentos ("/model algo") no son comando y siguen su camino. Devuelve true si lo resolvió.
  function nativo(t) {
    if (!C.ses) return false;
    var s = C.ses;
    if (t === "/model") {
      menuModelo();
    } else if (t === "/mcp" || t === "/plugins" || t === "/skills") {
      var cual = t.slice(1);
      traerComandos().then(function () { hojaEntorno(cual); })
        .catch(function (e) { toast(J.textoError(e, "No pude traer el entorno de la sesión.")); });   // como ayuda(): sin hoja, avisando
    } else if (t === "/context") {
      var apagado = (s || {}).relevo_auto === false;
      hoja("Contexto", [["Contexto", textoContexto(), function () {}, false],
        ["Relevo automático", apagado ? ((s && relevoPasado(s)) ? "Apagado y el contexto ya pasó el tope: puede llenarse la ventana" : "Apagado: la charla no sigue sola en otra sesión") : "Activado: con el contexto lleno sigue en una sesión nueva",
          function () { ajustar("relevo_auto", apagado); }, !apagado]]);
    } else if (t === "/usage") {
      var c = C.cupo || {}, ks = ["5h", "semana"].filter(function (k) { return c[k]; });
      hoja("Cupo de Claude", ks.length ? ks.map(function (k) {
        return [k === "5h" ? "5 h" : "Semana", textoCupo(k), function () {}, false];
      }) : [["Sin medición todavía", null, function () {}, false]]);
    } else if (t === "/resume") {
      location.hash = "#code-bandeja";
    } else if (t === "/clear") {
      var cuerpo = { cwd: C.ses.cwd, modelo: s.modelo, esfuerzo: s.esfuerzo, modo: s.modo };
      if (s.modelo === "orchestrator") { cuerpo.oc_modelo = s.oc_modelo; cuerpo.variante = s.variante; cuerpo.agente = s.agente; }
      if (s.maquina && s.maquina !== "servidor") cuerpo.maquina = s.maquina;
      api("/api/code/crear", { method: "POST", body: cuerpo })
        .then(function (r) { location.hash = "#code=" + r.sesion.id; })
        .catch(function (e) { toast(J.textoError(e, "No pude crear la sesión.")); });
    } else {
      return false;
    }
    return true;
  }
  /* ---------- ! (comandos en la carpeta de la sesión, como en Claude Code) ---------- */
  var HIST_BASH = "jv_bash_hist", histPos = -1;
  function historialBash() { try { return JSON.parse(ls.get(HIST_BASH) || "[]"); } catch (_) { return []; } }
  function correrComando(comando) {
    var hst = historialBash().filter(function (x) { return x !== comando; });
    hst.unshift(comando); ls.set(HIST_BASH, JSON.stringify(hst.slice(0, 40))); histPos = -1;
    C.alFondo = true;
    pintarFondo();
    function mandar() {
      return api("/api/code/ejecutar", { method: "POST", body: { id: C.id, comando: comando, modo: modoSel() } }).then(function (r) {
        if (r && r.item && C.ses && !C.items.has(r.item.id)) { ponerItem(r.item); log.scrollTop = log.scrollHeight; }   // sin esperar el evento: ya está corriendo
        return r;
      });
    }
    return mandar().catch(function (e) {
      if (e && e.codigo === "sudo_clave") return pedirClaveSudo().then(mandar);   // sudo pide la clave del panel cada 10 min
      throw e;
    }).catch(function (e) { if (e && e.texto !== "cancelado") toast(J.textoError(e, "No se pudo ejecutar.")); throw e; });
  }
  // Clave del panel para abrir la ventana de sudo (10 min desde el último comando). El campo reemplaza la etiqueta del cuadro.
  function pedirClaveSudo() {
    return new Promise(function (ok, no) {
      var campo = h("input", { type: "password", class: "field", placeholder: "Clave del panel para usar sudo", autocomplete: "current-password" });
      function cerrar() { modoBash(); }
      function enviar() {
        if (!campo.value) return;
        api("/api/code/sudo", { method: "POST", body: { clave: campo.value }, sesion: false }).then(function () { cerrar(); ok(); },
          function (e) { campo.value = ""; toast(J.textoError(e, "No pude verificar la clave.")); });
      }
      campo.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); enviar(); } });
      bashEtiqueta.hidden = false; bashEtiqueta.classList.add("peligro");
      poner(bashEtiqueta, [campo, h("button", { class: "btn small primary", type: "button", text: "Abrir sudo", onclick: enviar }),
        h("button", { class: "btn small ghost", type: "button", text: "Cancelar", onclick: function () { cerrar(); var e = new Error("cancelado"); e.texto = "cancelado"; no(e); } })]);
      campo.focus();
    });
  }
  // Las salidas pendientes las guarda el puente (`comandos_pend` de la sesión) y van delante del próximo mensaje que le
  // llegue al agente, sea Claude u Orchestrator: no dependen de este celu ni se pierden al recargar.
  function pendientes() { return (C.ses && C.ses.comandos_pend) || []; }
  function mandarSalidas(it) {   // "Mandársela ahora": manda el turno con las salidas pendientes (sin texto) y, si esta estaba excluida, la suma
    var antes = it && it.incluir === false ? incluirSalida(it, true) : Promise.resolve();
    return antes.then(function () { return api("/api/code/mandar", { method: "POST", body: { id: C.id, texto: "", imagenes: [] } }); })
      .then(function () { if (C.ses) C.ses.comandos_pend = []; C.alFondo = true; }, function (e) { toast(J.textoError(e, "No se pudo mandar.")); });
  }
  function incluirSalida(it, si) {   // "Claude la va a ver · No mandar": decide si la salida va con tu próximo mensaje
    it.incluir = si;
    var p = (C.ses && C.ses.comandos_pend) || [];
    if (C.ses) C.ses.comandos_pend = si ? (p.indexOf(it.id) < 0 ? p.concat(it.id) : p) : p.filter(function (x) { return x !== it.id; });
    repintar(it);
    return api("/api/code/accion", { method: "POST", body: { id: C.id, accion: si ? "comando_incluir" : "comando_excluir", item: it.id } }).catch(function (e) { toast(J.textoError(e, "No se pudo.")); });
  }
  // Un comando que pide clave o pantalla (sudo, editores...) no se corre en la charla: va a la terminal de la app con el comando ya escrito.
  function abrirEnTerminal(comando) {
    try { sessionStorage.setItem("jv_term_prefill", comando); } catch (_) { }
    if (window.JVCodigo) window.JVCodigo.copiar(comando);   // por si la terminal no está en modo caja: queda para pegar
    location.hash = "#code-term";
  }
  function pintarBashPend() { if (bashPend) bashPend.hidden = true; }   // las salidas pendientes ya no tienen barra aparte: se ven y se manejan en el bloque de cada comando

  // El cuadro en modo comando: color propio y dónde corre. Selector: Auto (sandbox, o dev si el comando toca fuera de la carpeta) /
  // Sandbox (carpeta de la sesión, solo escribe ahí) / dev (sin sandbox) / sudo (como root). Se recuerda en este dispositivo.
  var MODOS_BASH = ["auto", "sandbox", "dev", "sudo"], NOMBRE_MODO = { auto: "Auto", sandbox: "Sandbox", dev: "dev", sudo: "sudo" };
  function modoSel() { var m = ls.get("jv_bash_modo"); return MODOS_BASH.indexOf(m) < 0 ? "auto" : m; }
  function modoBash() {
    var en = txt.value.charAt(0) === "!";
    comp.classList.toggle("modo-bash", en);
    if (bashEtiqueta) {
      bashEtiqueta.hidden = !en;
      if (en) {
        var m = modoSel();
        bashEtiqueta.classList.toggle("peligro", m === "sudo");
        poner(bashEtiqueta, [h("button", { type: "button", class: "cd-bash-modo", title: "Tocá para cambiar: Auto / Sandbox / dev / sudo",
            onmousedown: function (e) { e.preventDefault(); },
            onclick: function () { ls.set("jv_bash_modo", MODOS_BASH[(MODOS_BASH.indexOf(m) + 1) % MODOS_BASH.length]); modoBash(); txt.focus(); } }, NOMBRE_MODO[m] + " ⇄"),
          h("span", { text: " ! corre en " + corto(C.ses ? C.ses.cwd : "") + (m === "auto" ? " (elige solo: sandbox, o dev si toca fuera)" : m === "sandbox" ? " (solo escribe ahí)" : m === "dev" ? " sin sandbox" : " COMO ROOT") + " · ↑ anteriores · Enter corre" })]);
      }
    }
  }
  function enviar() {
    var t = txt.value.trim();
    if (t.charAt(0) === "!") {
      var comando = t.slice(1).trim();
      if (!comando) return;
      txt.value = ""; txt.style.height = "auto"; C.imagenes = []; pintarAdjuntos(); sugerencias.hidden = true; pintarEnviar();
      delete C.borradores[C.id]; guardarBorradores(); modoBash();
      correrComando(comando).catch(function () { if (!txt.value) { txt.value = t; txt.dispatchEvent(new Event("input")); } });
      return;
    }
    if (C.subiendoArch > 0) { toast("Esperá que termine de subir el archivo."); return; }
    if (C.ses && !C.imagenes.length && !C.archivos.length && nativo(t)) {
      txt.value = ""; txt.style.height = "auto"; sugerencias.hidden = true; pintarEnviar();
      delete C.borradores[C.id]; guardarBorradores();
      return;
    }
    if (C.ses && C.ses.ocupado && !t && !C.imagenes.length && !C.archivos.length) { accion("parar"); return; }
    if (!t && !C.imagenes.length && !C.archivos.length) return;
    if (C.archivos.length) {   // los archivos ya están en la máquina de Claude: se le avisa la ruta de cada uno
      t = (t ? t + "\n\n" : "") + C.archivos.map(function (a) { return "Archivo adjunto (" + a.nombre + "): " + a.ruta; }).join("\n");
      C.archivos = [];
    }
    var imgs = C.imagenes.map(function (i) { return { mime: i.mime, datos: i.datos }; });
    guardarVistas(C.id, t, C.imagenes);
    if (C.ses && pendientes().length) C.ses.comandos_pend = [];   // el puente las pone delante de este mensaje
    txt.value = ""; txt.style.height = "auto"; C.imagenes = []; C.archivos = []; pintarAdjuntos(); sugerencias.hidden = true;
    sugUsada = (C.ses && C.ses.sugerencia) || null;   // se manda: la sugerencia no se muestra más (sin esperar al server)
    pintarEnviar();
    delete C.borradores[C.id]; guardarBorradores();
    C.alFondo = true;
    pintarFondo();
    api("/api/code/mandar", { method: "POST", body: { id: C.id, texto: t, imagenes: imgs } }).catch(function (e) {
      toast(J.textoError(e, "No se pudo mandar."));
      if (!txt.value) { txt.value = t; txt.dispatchEvent(new Event("input")); }
    });
  }
  // Foto: FileReader (los blob: fallan en la PWA); decodificable -> JPEG de 1920 px, si no -> original con su mime.
  function foto(f) {
    return new Promise(function (listo, fallo) {
      if (!f) { fallo(new Error("No hay archivo.")); return; }
      var fr = new FileReader();
      fr.onload = function () {
        var dato = String(fr.result || ""), img = new Image();
        img.onload = function () {
          var k = Math.min(1, 1920 / Math.max(img.width, img.height)), c = document.createElement("canvas");
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          var jpeg = c.toDataURL("image/jpeg", 0.85);
          listo({ mime: "image/jpeg", datos: jpeg.split(",")[1], vista: jpeg });
        };
        img.onerror = function () {   // el navegador no la decodifica: no se descarta, se manda original
          if (f.size > 10 * 1024 * 1024) {
            fallo(new Error("La foto pesa " + (f.size / 1048576).toFixed(1) + " MB: el máximo es 10 MB."));
            return;
          }
          listo({ mime: f.type || dato.slice(5, dato.indexOf(";")) || "application/octet-stream", datos: dato.split(",")[1] || "", vista: dato });
        };
        img.src = dato;
      };
      fr.onerror = function () { fallo(new Error("No pude leer el archivo.")); };
      fr.readAsDataURL(f);
    });
  }
  function alFotoCamara(f, ficha) {   // foto de la cámara en vivo: entra sola con su ficha
    achicar(f, ficha);   // la ficha queda con la foto (símbolo / toque para verla); no va al texto ni al chat
  }
  function achicar(f, conFicha) {   // cuenta las 4 fotos, la achica si se puede y repinta
    if (C.imagenes.length >= 4) { toast("Hasta 4 fotos por mensaje."); return; }
    foto(f).then(function (i) {
      if (conFicha) i.ficha = conFicha;
      C.imagenes.push(i);
      pintarAdjuntos(); pintarEnviar();
    }).catch(function (e) { toast(e && e.message ? e.message : "No pude abrir esa imagen."); });
  }
  function pegarImagenes(dt) {   // Ctrl+V: las imágenes del portapapeles entran por el mismo camino que el picker
    if (!dt) return 0;
    var crudos = Array.prototype.slice.call(dt.files || []);
    if (!crudos.length && dt.items) {
      Array.prototype.slice.call(dt.items).forEach(function (it) {
        if (it && it.kind === "file" && /^image\//.test(String(it.type || "")) && it.getAsFile) {
          var f = it.getAsFile();
          if (f) crudos.push(f);
        }
      });
    }
    var fotos = crudos.filter(function (f) { return f && /^image\//.test(String(f.type || "")); });
    var tomadas = 0;
    for (var n = 0; n < fotos.length; n++) {   // el tope se cuenta acá: `achicar` recién suma cuando termina de leer
      if (C.imagenes.length + tomadas >= 4) { toast("Hasta 4 fotos por mensaje."); break; }
      achicar(fotos[n]); tomadas++;
    }
    return fotos.length;   // las encontradas: con el tope lleno igual hay que frenar el pegado del nombre
  }
  // Miniaturas de las fotos de los mensajes enviados: el server solo guarda cuántas fueron, así que
  // quedan en este navegador (chico, tope 24 mensajes) y se buscan por chat + texto + cantidad.
  var CLAVE_VISTAS = "jv.code.fotosenv";
  function leerVistas() { try { return JSON.parse(localStorage.getItem(CLAVE_VISTAS) || "{}"); } catch (e) { return {}; } }
  function claveVistas(id, t, n) { return id + "|" + String(t || "").trim().slice(0, 200) + "|" + n; }
  function guardarVistas(id, t, imgs) {
    if (!imgs.length) return;
    var clave = claveVistas(id, t, imgs.length), fichas = imgs.map(function (i) { return i.ficha || ""; });
    Promise.all(imgs.map(function (i) {
      return new Promise(function (ok) {
        var im = new Image();
        im.onload = function () {
          var k = 160 / Math.max(im.width, im.height, 1), c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(im.width * Math.min(1, k))); c.height = Math.max(1, Math.round(im.height * Math.min(1, k)));
          c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL("image/jpeg", .7));
        };
        im.onerror = function () { ok(null); };
        im.src = i.vista;
      });
    })).then(function (v) {
      guardarOriginales(clave, imgs);
      v = v.filter(Boolean); if (!v.length) return;
      var todo = leerVistas(); delete todo[clave]; todo[clave] = { v: v, f: fichas };
      var ks = Object.keys(todo); while (ks.length > 24) delete todo[ks.shift()];
      try { localStorage.setItem(CLAVE_VISTAS, JSON.stringify(todo)); } catch (e) { }
    });
  }
  // Las originales (JPEG de hasta 1920 px) van a IndexedDB: localStorage no aguanta ese peso. Tope 24 mensajes.
  function bdFotos() {
    return new Promise(function (ok, no) {
      if (!window.indexedDB) { no(); return; }
      var q = indexedDB.open("jv-code-fotos", 1);
      q.onupgradeneeded = function () { q.result.createObjectStore("f"); };
      q.onsuccess = function () { ok(q.result); };
      q.onerror = function () { no(); };
    });
  }
  function guardarOriginales(clave, imgs) {
    bdFotos().then(function (db) {
      var os = db.transaction("f", "readwrite").objectStore("f");
      os.put({ t: Date.now(), v: imgs.map(function (i) { return i.vista; }) }, clave);
      var claves = [];
      os.openCursor().onsuccess = function (e) {
        var c = e.target.result;
        if (c) { claves.push({ k: c.key, t: c.value && c.value.t || 0 }); c.continue(); return; }
        claves.sort(function (a, b) { return a.t - b.t; }).slice(0, Math.max(0, claves.length - 24)).forEach(function (x) { os.delete(x.k); });
      };
    }).catch(function () { });
  }
  function abrirOriginal(it, n, mini, ficha) {   // abre la original; si no está (otro navegador, borrada) queda la miniatura
    var clave = claveVistas(C.id, it.texto, it.imagenes);
    bdFotos().then(function (db) {
      return new Promise(function (ok) {
        var q = db.transaction("f").objectStore("f").get(clave);
        q.onsuccess = function () { ok(q.result && q.result.v && q.result.v[n] || null); };
        q.onerror = function () { ok(null); };
      });
    }).catch(function () { return null; }).then(function (u) {
      window.JV.verFoto({ url: u || mini, titulo: "Foto", ficha: ficha || null });
    });
  }
  function vistasDe(it) {
    var g = leerVistas()[claveVistas(C.id, it.texto, it.imagenes)];
    if (!g) return null;
    return h("span", { class: "cd-fotos-min" }, g.v.map(function (u, n) {
      return h("img", { src: u, alt: "Foto enviada", onclick: function () { abrirOriginal(it, n, u, g.f[n]); } });
    }));
  }
  var MAX_ARCHIVO = 50 * 1024 * 1024;
  function subirAdjuntos(fs) {   // "Archivo": cualquier tipo, hasta 50 MB; se sube a la máquina de la sesión y el mensaje lleva la ruta
    fs.forEach(function (f) {
      if (f.size > MAX_ARCHIVO) { toast(f.name + " pesa más de 50 MB."); return; }
      if (!f.size) { toast(f.name + " está vacío."); return; }
      var id = C.id, fd = new FormData();
      fd.append("id", id); fd.append("archivo", f, f.name);
      C.subiendoArch++; pintarAdjuntos(); pintarEnviar();
      toast("Subiendo " + f.name);
      api("/api/code/adjuntar", { method: "POST", body: fd }).then(function (r) {
        if (C.id === id) C.archivos.push({ nombre: r.nombre || f.name, ruta: r.ruta });
      }).catch(function (e) { toast(J.textoError(e, "No se pudo subir " + f.name + ".")); })
        .then(function () { if (C.id === id) { C.subiendoArch = Math.max(0, C.subiendoArch - 1); pintarAdjuntos(); pintarEnviar(); } });
    });
  }
  function pintarAdjuntos() {
    adjuntos.hidden = !C.imagenes.length && !C.archivos.length && !C.subiendoArch;
    poner(adjuntos, C.archivos.map(function (a, n) {
      return h("span", { class: "cd-mini cd-arch", title: a.nombre }, icono("file"), h("small", { text: a.nombre }),
        h("button", { type: "button", "aria-label": "Quitar el archivo", onclick: function () { C.archivos.splice(n, 1); pintarAdjuntos(); pintarEnviar(); } }, icono("x")));
    }).concat(C.subiendoArch ? [h("span", { class: "cd-mini cd-arch", text: "Subiendo…" })] : [], C.imagenes.map(function (i, n) {
      return h("span", { class: "cd-mini" + (i.ficha ? " con-ficha" : ""), onclick: function (e) { if (!e.target.closest("[aria-label='Quitar la foto']")) window.JV.verFoto({ url: i.vista, titulo: "Foto", ficha: i.ficha || null }); } }, h("img", { src: i.vista, alt: "Ver la foto" }),
        i.ficha ? h("button", { class: "foto-ficha", type: "button", "aria-label": "Ver la ficha de la foto", title: "Ver la ficha" }, icono("ficha")) : null,
        h("button", { type: "button", "aria-label": "Quitar la foto", onclick: function () { C.imagenes.splice(n, 1); pintarAdjuntos(); pintarEnviar(); } }, icono("x")));
    })));
  }

  // Reloj: segundos del estado vivo, cuenta del cache y palabra que rota cada 3 s.
  var relojT = 0;
  function tic() {
    if (!C.sub && !C.agHoja) { clearInterval(relojT); relojT = 0; return; }   // fuera de Code el reloj se apaga solo
    if (C.agHoja) C.agHoja.querySelectorAll("[data-inicio]").forEach(function (x) { x.textContent = durar(+x.dataset.inicio); });
    if (C.sub !== "chat" || !C.ses || document.hidden) return;
    if (C.ses.estado === "pensando" && Date.now() % 3000 < 1000) C.palabra++;
    pintarVivo();
    pintarBarra();
    C.items.forEach(function (x) { if (x.tipo === "fondo" && x.estado === "corriendo") repintar(x); });   // los segundos de la tarjeta
  }
  function relojar() { if (!relojT) relojT = window.setInterval(tic, 1000); }

  function salir() {   // se fue a otra vista de la app: cortar el long-poll y el refresco de la bandeja
    clearInterval(C.timerLista);
    if (C.id && txt) { C.borradores[C.id] = String(txt.value || ""); guardarBorradores(); }
    if (C.sub === "chat" && C.id) C.ultima = C.id;
    C.gen++; if (C.ctl) C.ctl.abort();
    if (C.agCtl) C.agCtl.abort();
    if (C.agPausa) { document.removeEventListener("visibilitychange", C.agPausa); C.agPausa = null; }
    C.ctl = null; C.agCtl = null; C.id = null; C.sub = null;
  }

  // Desde el mapa: a la charla del agente y, si es de una charla, a su tarjeta.
  function abrirAgente(a) {
    if (!a || !a.sesion) return;
    C.irA = a.item || null;
    var destino = "#code=" + a.sesion;
    if (location.hash === destino) { irAItem(); return; }
    location.hash = destino;
  }

  // El mapa de agentes (mapa.js) lee el mismo feed: arranca el long-poll si no corre y devuelve la foto.
  function agentes() {
    bucleAgentes();
    return C.ags || [];
  }

  window.JVCode = { mostrar: mostrar, salir: salir, agentes: agentes, mensajes: function () { return C.msgs || []; }, abrirAgente: abrirAgente, pintarEnBarra: pintarEnBarra, foto: foto, pegar: pegarImagenes, item: nodo,
    imagenes: function () { return C.imagenes; },
    etiquetaModelo: etiquetaModelo,
    conectado: function () { return !C.agCaido; },
    selTxt: function () { return C.selTxt; },
    // para los checks de comportamiento (app_dev/*_check.js): meter un ítem como si llegara del server y medir los relojes
    ponerItem: ponerItem, lapso: lapso, durar: durar, palabra: palabraEstado,
    // para app/detalles.js (panel de la sesión): la charla abierta y el composer
    charla: function () { return C.id && C.sub === "chat" ? { id: C.id, ses: C.ses, items: C.items, orden: C.orden } : null; },
    nodoDe: function (id) { return C.nodos.get(id) || null; },
    ajustar: ajustar,   // el switch de relevo automático del panel de Detalles
    enviarTexto: function (t) { if (!txt || !comp) return; txt.value = t; txt.dispatchEvent(new Event("input")); comp.requestSubmit(); },
    cerrar: cerrarSesion,
    escribir: function (t) { if (!txt) return; txt.value = (txt.value ? txt.value.replace(/\s*$/, "\n") : "") + t; txt.dispatchEvent(new Event("input")); txt.focus(); },
    reintentar: function () { if (C.agCtl) C.agCtl.abort(); if (C.agPausa) { document.removeEventListener("visibilitychange", C.agPausa); C.agPausa = null; } C.agCtl = null; bucleAgentes(); } };
})();
