/* Pizarrón (modo Mapa): el modelo del feed en vivo de /api/code/agentes (quién generó a quién, `madre`) y sus tres vistas:
   Tablero (lo pinta tablero2.js, HTML + SVG), Lista y Archivos. Ya no hay canvas: el Tablero se desplaza con el dedo o la rueda.
   Los datos los provee code.js (window.JVCode.agentes()), que mantiene el long-poll en vivo. */
(function () {
  "use strict";

  var ORIGENES = { claude: ["CLAUDE"], opencode: ["OPENCODE"], equipo: ["EQUIPO"], astra: ["ASTRA"] };   // los colores salen de --origen-* vía JVColores (tablero2.js)
  var ESTADO_ORBE = { reposo: "reposo", charlando: "habla", pensando: "piensa", esperando: "escucha" };   // estado de Astra -> estado del orbe
  function orbeChico(d) {   // el orbe chico del nodo ASTRA (el mismo de la barra), con el estado de Astra
    if (!window.JVOrbe) return null;
    var cont = document.createElement("span"); cont.className = "ml-orbe"; cont.setAttribute("aria-hidden", "true");
    cont.appendChild(window.JVOrbe.crear({ tam: 18, mini: true, estado: ESTADO_ORBE[d.estadoAstra] || "reposo" }));
    return cont;
  }
  var TIPO_ETIQUETA = { subagente: "subagente", fondo: "en segundo plano", zen: "zen", opencode: "", charla: "charla" };
  var nodos, modo, elegido, raizDe;
  var activo = false, ultimaFirma = "";
  var masArboles = 0, caidoAntes = false, terminadosAbiertos = false, podados = new Set();
  var popFicha = null;
  var observaBarra = null, conectadoFiltros = false;
  var vistaMapa = "tablero", vistaResuelta = false, desplegados = new Set();
  var irALista = null;   // lo engancha `conectar`: el contador "+N más" abre la Lista (donde entran todos)
  var filtroOrigen = "todos";
  var busqueda = "";
  function coincide(d, q) {
    if (!q) return true;
    return [d.titulo, d.agente, d.cwd, d.maquina, d.veredicto].join(" ").toLowerCase().indexOf(q.toLowerCase()) >= 0;
  }

  // El origen va en el recuadro (siempre su color); el fallo se lee en el punto de estado.
  function colorOrigen(d) { return window.JVColores.origen(d.origen in ORIGENES ? d.origen : "opencode"); }
  function origenDe(tipo) { if (tipo === "equipo" || tipo === "astra") return tipo; return tipo === "claude" || tipo === "subagente" || tipo === "fondo" ? "claude" : "opencode"; }
  function estado(d) { return d.fallo ? "fallo" : d.ocupado && d.ultimo && (d.tipo === "opencode" || d.tipo === "zen") && ahora() - d.ultimo > 10 * 60 * 1000 ? "sin señal" : d.ocupado ? "corriendo" : "terminó"; }

  function ahora() { return Date.now(); }

  function leer() {
    var filas = window.JVCode && window.JVCode.agentes ? window.JVCode.agentes() : [];
    return (filas || []).map(function (a) {
      return {
        id: String(a.id),
        titulo: a.titulo || a.agente || "Agente",
        agente: a.agente || "?",
        madre: a.madre ? String(a.madre) : null,
        maquina: a.maquina || "",
        tipo: a.tipo || "opencode",
        origen: origenDe(a.tipo),
        fallo: Boolean(a.fallo || a.error),
        ocupado: Boolean(a.ocupado),
        acciones: (a.acciones || []).slice(),
        inicio: (a.inicio || 0) * 1000,
        ultimo: (a.ultimo || 0) * 1000,
        sesion: a.sesion || null,
        item: a.item || null,
        arnes: a.arnes === false ? false : a.arnes === true ? true : null,
        cerrado: a.cerrado === true,
        veredicto: a.veredicto || "",
        cwd: a.cwd || "",
        modelo: a.modelo || "",
        tokens: a.tokens || 0,
        pedido: a.pedido || "",
        necesita: typeof a.necesita === "string" ? a.necesita : "",
        archivos: Array.isArray(a.archivos) ? a.archivos.slice() : [],
        activo: a.activo === true,
        tema: a.tema || "",
        estadoAstra: a.estado_astra || "",
        informe: a.ultimo_informe && a.ultimo_informe.ruta ? { ruta: a.ultimo_informe.ruta, titulo: a.ultimo_informe.titulo || "", mtime: a.ultimo_informe.mtime || 0 } : null
      };
    });
  }

  function firma(filas) {
    return filas.map(function (f) { return f.id + ":" + (f.ocupado ? 1 : 0) + ":" + (f.acciones[f.acciones.length - 1] || "") + ":" + (f.fallo ? 1 : 0) + ":" + f.veredicto + ":" + f.modelo + ":" + f.tokens + ":" + f.pedido + ":" + (f.madre || "") + ":" + f.tipo + ":" + f.titulo + ":" + (f.item || "") + ":" + f.archivos.map(function (a) { return a.ruta + "|" + a.op + "|" + a.ts; }).join(",") + ":" + (f.informe ? f.informe.mtime : 0) + ":" + (f.activo ? 1 : 0) + ":" + (f.tema || "") + ":" + (f.arnes === false ? 0 : 1) + ":" + (f.cerrado ? 1 : 0) + ":" + f.necesita; }).join("|");
  }

  function abrir(id) {
    var nodo = nodos.get(id);
    if (!nodo) return;
    if (nodo.datos.tipo === "equipo" || nodo.datos.tipo === "lab" || nodo.datos.tipo === "astra") return;   // el laboratorio y ASTRA no son una charla
    var sesion = nodo.datos.sesion || nodo.datos.id;
    if (window.JVCode && window.JVCode.abrirAgente) window.JVCode.abrirAgente({ sesion: sesion, item: nodo.datos.item });
    else location.hash = "#code=" + sesion;
  }



  function raizSesion(id) {
    if (raizDe.has(id)) return raizDe.get(id);
    var camino = [], actual = id, guardas = 0;
    while (guardas++ < 80) {
      var nodo = nodos.get(actual);
      var padre = nodo && nodo.datos ? nodo.datos.madre : null;
      if (!padre || !nodos.has(padre)) break;
      camino.push(actual);
      actual = padre;
    }
    camino.forEach(function (paso) { raizDe.set(paso, actual); });
    raizDe.set(id, actual);
    return actual;
  }

  function arboles() {
    var mapa = new Map();
    nodos.forEach(function (nodo, id) {
      var raiz = raizSesion(id);
      var arbol = mapa.get(raiz);
      if (!arbol) {
        arbol = { raiz: raiz, ids: [], activo: false, actualizado: 0, titulo: nodo.datos.titulo, agente: nodo.datos.agente };
        mapa.set(raiz, arbol);
      }
      arbol.ids.push(id);
      arbol.activo = arbol.activo || nodo.datos.ocupado;
      arbol.actualizado = Math.max(arbol.actualizado, nodo.datos.ultimo || 0);
    });
    return mapa;
  }

  // Filtro de origen (chips de la barra): "todos", "claude" u "opencode".
  // Un equipo entra si alguno de sus miembros es del origen elegido.
  function pasaFiltro(d) {
    if (filtroOrigen === "todos" || d.tipo === "astra") return true;   // el nodo ASTRA está siempre
    if (d.tipo === "equipo") {
      var hay = false;
      nodos.forEach(function (nodo) {
        if (!hay && nodo.datos.madre === d.id && nodo.datos.origen === filtroOrigen) hay = true;
      });
      return hay;
    }
    return d.origen === filtroOrigen;
  }

  function coincideHijo(id, q) {
    var hay = false;
    nodos.forEach(function (otro) {
      if (!hay && otro.datos.madre === id && coincide(otro.datos, q)) hay = true;
    });
    return hay;
  }

  // El Tablero muestra lo que pasa, no el historial: por padre quedan los que corren, los que fallaron y los
  // 3 últimos terminados hace menos de 20 min. Un podado se lleva su descendencia (no deja nietos huérfanos).
  function podar(salida, ahoraMs) {
    var hijos = new Map(), raices = [];
    salida.forEach(function (id) {
      var madre = nodos.get(id).datos.madre;
      if (madre && salida.has(madre)) {
        if (!hijos.has(madre)) hijos.set(madre, []);
        hijos.get(madre).push(id);
      } else raices.push(id);
    });
    function sacar(id) { salida.delete(id); podados.add(id); (hijos.get(id) || []).forEach(sacar); }
    function bajar(id) {
      var suyos = hijos.get(id) || [], cupo = 3;
      suyos.slice().sort(function (a, b) { return (nodos.get(b).datos.ultimo || 0) - (nodos.get(a).datos.ultimo || 0); })
        .forEach(function (h) {
          var d = nodos.get(h).datos;
          // Un ítem del tablero o el laboratorio no terminan: existen mientras están abiertos (se van con `cerrado`).
          if (d.tipo === "equipo" || d.tipo === "lab") return;
          if (d.ocupado || d.fallo) return;   // lo que corre o falló no se esconde hasta que se lo mira
          if (cupo > 0 && d.ultimo > 0 && ahoraMs - d.ultimo < 20 * 60 * 1000) { cupo--; return; }
          sacar(h);
        });
      suyos.forEach(function (h) { if (salida.has(h)) bajar(h); });
    }
    raices.forEach(bajar);
  }

  function visibles() {
    var todos = arboles(), ahoraMs = ahora(), elegidos = [];
    podados = new Set();
    // El laboratorio es una entidad fija del tablero, no una sesión que termina: en "1h" entra aunque su
    // último ciclo sea viejo. En "vivo" sigue necesitando estar corriendo.
    var deLab = function (arbol) {
      return arbol.ids.some(function (id) { return (nodos.get(id).datos || {}).tipo === "lab"; });
    };
    todos.forEach(function (arbol) {
      var reciente = ahoraMs - arbol.actualizado < 60 * 60 * 1000;
      var entra = arbol.raiz === "astra" || (modo === "vivo" ? arbol.activo : modo === "todo" ? true : arbol.activo || reciente || deLab(arbol));
      if (entra) elegidos.push(arbol);
    });
    elegidos.sort(function (a, b) { if ((a.raiz === "astra") !== (b.raiz === "astra")) return a.raiz === "astra" ? -1 : 1; return b.actualizado - a.actualizado; });   // el árbol de ASTRA, arriba de todo
    var entra = function (d) {
      if (d.tipo === "astra") return true;
      if (modo !== "todo" && d.cerrado) return false;
      return pasaFiltro(d) && (coincide(d, busqueda) || (d.tipo === "equipo" && coincideHijo(d.id, busqueda)));
    };
    var conAlguno = elegidos.filter(function (arbol) {
      return arbol.ids.some(function (id) { return entra(nodos.get(id).datos); });
    });
      var tope = conAlguno.length;   // el Tablero y la Lista muestran todos: el ancho se usa, no se esconde nadie
    masArboles = Math.max(0, conAlguno.length - tope);
    var salida = new Set();
    conAlguno.slice(0, tope).forEach(function (arbol) {
      arbol.ids.forEach(function (id) { if (entra(nodos.get(id).datos)) salida.add(id); });
    });
    if (modo !== "todo") podar(salida, ahoraMs);   // en "todo" está la escapatoria para ver el historial
    return salida;
  }







  var vistasFilas = new Map();   // id -> {fila, cuando}: lo que terminó no desaparece por una hora

  function conRetenidas(filas) {
    var ahoraMs = ahora(), ids = new Set(filas.map(function (f) { return f.id; }));
    filas.forEach(function (f) { vistasFilas.set(f.id, { fila: f, cuando: ahoraMs }); });
    var salida = filas.slice();
    vistasFilas.forEach(function (v, id) {
      if (ids.has(id)) return;
      if (ahoraMs - v.cuando > 60 * 60 * 1000) { vistasFilas.delete(id); return; }
      if (!v.fila.madre) return;   // raices sueltas: no se resucitan
      salida.push(Object.assign({}, v.fila, { ocupado: false }));
    });
    return salida;
  }

  function ponerDatos() {
    var caido = sinConexion();
    if (caido !== caidoAntes) { caidoAntes = caido; ultimaFirma = ""; }
    var filas = conRetenidas(leer());
    var nueva = firma(filas);
    if (nueva === ultimaFirma) return false;
    ultimaFirma = nueva;
    raizDe.clear();
    var vienen = new Map();
    filas.forEach(function (f) { vienen.set(f.id, f); });
    nodos.forEach(function (nodo, id) { if (!vienen.has(id)) nodos.delete(id); });
    vienen.forEach(function (datos, id) {
      var nodo = nodos.get(id);
      if (nodo) { nodo.datos = datos; return; }
      nodo = { datos: datos };
      nodos.set(id, nodo);
    });
    if (modo === "todo" && nodos.size > 60) {
      var sobran = Array.from(nodos.keys()).slice(60);
      sobran.forEach(function (id) { nodos.delete(id); });
    }
    pintarLista();
    pintarT2();
    pintarArchivos();
    pintarCuenta();
    return true;
  }

  function textoCuenta(ocupados, mas, caido) {
    if (caido) return "Sin conexión · reintentando";
    return (ocupados ? ocupados + " corriendo" : "nada corriendo") + (mas ? " · +" + mas + " más" : "");
  }

  function textoVacio(modo, caido) {
    if (caido) return "No llegó al servidor. Reintento solo.";
    if (modo === "vivo") return "Nada corriendo.";
    return "Nada corriendo. Los últimos terminados aparecen acá por una hora.";
  }

  function sinConexion() { return Boolean(window.JVCode && window.JVCode.conectado && !window.JVCode.conectado()); }

  function pintarCuenta() {
    var cuenta = document.getElementById("mapa-cuenta");
    if (!cuenta) return;
    var ocupados = 0;
    nodos.forEach(function (nodo) { if (nodo.datos.ocupado) ocupados++; });
    cuenta.textContent = textoCuenta(ocupados, masArboles, sinConexion());
    cuenta.classList.toggle("vivo", ocupados > 0 && !sinConexion());
    cuenta.classList.toggle("mal", sinConexion());
    // Con "+N más" el contador no es un cartel: abre la Lista, que es donde están esos.
    if (masArboles) {
      cuenta.onclick = function () { if (irALista) irALista(); };
      cuenta.onkeydown = function (evento) {
        if (evento.key !== "Enter" && evento.key !== " ") return;
        evento.preventDefault();
        if (irALista) irALista();
      };
      cuenta.setAttribute("role", "button");
      cuenta.setAttribute("tabindex", "0");
      cuenta.setAttribute("title", "Ver las " + masArboles + " sesiones que no entran");
    } else {
      cuenta.onclick = null;
      cuenta.onkeydown = null;
      cuenta.removeAttribute("role");
      cuenta.removeAttribute("tabindex");
      cuenta.removeAttribute("title");
    }
  }

  // Vista Lista: las mismas filas agrupadas por árbol, para el celular. Se elige con ?vista=lista.
  function pintarLista() {
    if (vistaMapa !== "lista") return;
    var cont = document.getElementById("mapa-lista");
    if (!cont) return;
    var h = window.JV.h;
    var vistos = visibles(), grupos = [];
    arboles().forEach(function (arbol) {
      var ids = arbol.ids.filter(function (id) { return vistos.has(id); });
      if (!ids.length) return;
      var fallo = ids.some(function (id) { return (nodos.get(id).datos || {}).fallo; });
      grupos.push({ raiz: arbol.raiz, ids: ids, activo: arbol.activo, actualizado: arbol.actualizado, fallo: fallo, astra: arbol.raiz === "astra" });
    });
    grupos.sort(function (a, b) {
      if (a.astra !== b.astra) return a.astra ? -1 : 1;   // ASTRA, primero en la lista
      if (a.activo !== b.activo) return a.activo ? -1 : 1;
      if (a.fallo !== b.fallo) return a.fallo ? -1 : 1;
      return b.actualizado - a.actualizado;
    });
    function bloqueDe(grupo) {
      var dentro = new Set(grupo.ids), hijos = new Map(), raices = [];
      grupo.ids.forEach(function (id) {
        var madre = (nodos.get(id).datos || {}).madre;
        if (madre && dentro.has(madre)) {
          if (!hijos.has(madre)) hijos.set(madre, []);
          hijos.get(madre).push(id);
        } else raices.push(id);
      });
      var porInicio = function (a, b) { return (nodos.get(a).datos.inicio || 0) - (nodos.get(b).datos.inicio || 0); };
      var orden = [];
      raices.sort(porInicio);
      raices.forEach(function (raiz, ri) {
        (function bajar(id, prof, ult) {
          var chicos = (hijos.get(id) || []).slice().sort(porInicio); orden.push({ id: id, prof: prof, chicos: chicos, ult: ult });
          var tope = nodos.get(id).datos.tipo === "equipo" && !desplegados.has(id) ? 3 : chicos.length;
          var hay = chicos.length > tope;
          chicos.slice(0, tope).forEach(function (crudo, i) { bajar(crudo, prof + 1, ult.concat([i === tope - 1 && !hay])); });
          if (hay) orden.push({ mas: chicos.length - tope, id: id, prof: prof + 1, ult: ult.concat([true]) });
        })(raiz, 0, [ri === raices.length - 1]);
      });
      // el hilo: una celda por nivel; "l" codo (último hermano), "t" derivación, "v" tramo vertical que sigue
      function hilo(o) {
        var celdas = [];
        for (var i = 0; i < o.prof; i++) celdas.push(h("span", { class: "ml-niv " + (i === o.prof - 1 ? (o.ult[o.prof] ? "l" : "t") : (o.ult[i + 1] ? "" : "v")), "aria-hidden": "true" }));
        return h("span", { class: "ml-gut" }, celdas);
      }
      var filas = orden.map(function (o) {
        if (o.mas) return h("div", { class: "ml-f" }, hilo(o), h("button", { class: "ml-mas", type: "button", text: "+" + o.mas + " más",
          onclick: function () { desplegados.add(o.id); pintarLista(); } }));
        var d = nodos.get(o.id).datos, est = estado(d), chicos = o.chicos;
        var meta = d.tipo === "equipo" ? (chicos.length === 1 ? "1 miembro" : chicos.length + " miembros") + (desplegados.has(o.id) || chicos.length <= 3 ? "" : " · +" + (chicos.length - 3) + " más")
          : o.prof ? "" : [(chicos.length ? (chicos.length === 1 ? "1 hijo" : chicos.length + " hijos") : ""), d.ultimo ? "hace " + hace(d.ultimo) : ""].filter(Boolean).join(" · ");
        var clase = est === "fallo" ? "fallo" : est === "sin señal" ? "sin" : est === "corriendo" ? "corriendo" : "fin";
        var tarj = h("button", {
          class: "ml-fila " + clase + (o.prof ? "" : " raiz") + (d.tipo === "equipo" ? " eq" : "") + (d.tipo === "astra" ? " jv" : "") + (d.necesita ? " atn" : "") + (o.id === elegido ? " elegido" : ""),
          type: "button", style: "--origen:" + colorOrigen(d), "data-id": o.id, "data-madre": d.madre || "",
          onclick: function (evento) { ficha(o.id, evento.currentTarget.getBoundingClientRect()); }
        }, h("span", { class: "ml-ins" }, d.tipo === "astra" ? orbeChico(d) : null, h("span", { text: ORIGENES[d.origen][0] })), h("b", { text: nombreMiembro(d) || d.titulo, title: d.titulo }),
          h("span", { class: "ml-der" }, h("span", { class: "ml-punto" }), meta ? h("span", { class: "ml-meta", text: meta }) : null));
        return h("div", { class: "ml-f" }, hilo(o), tarj);
      });
      return h("div", { class: "ml-grupo" }, filas);
    }
    var principales = [], terminados = [];
    grupos.forEach(function (grupo) {
      if (!grupo.activo && !grupo.fallo && !grupo.astra) terminados.push(grupo);
      else principales.push(grupo);
    });
    var bloques = principales.map(bloqueDe);
    var esperan = [];   // la franja de arriba: lo que espera algo del dueño (dato real `necesita` del feed)
    nodos.forEach(function (n, id) { if (n.datos.necesita && vistos.has(id)) esperan.push({ id: id, d: n.datos }); });
    if (esperan.length) {
      bloques.unshift(h("div", { class: "ml-atn" }, h("div", { class: "ml-atn-t", text: esperan.length === 1 ? "1 te necesita" : esperan.length + " te necesitan" }),
        esperan.map(function (e) {
          return h("div", { class: "ml-atn-i" }, h("span", { class: "ml-punto" }), h("span", { class: "ml-atn-n", text: nombreMiembro(e.d) || e.d.titulo, title: e.d.titulo }),
            h("span", { class: "ml-atn-p", text: e.d.necesita, title: e.d.necesita }),
            h("button", { class: "btn small", type: "button", text: "Abrir", onclick: function () { abrir(e.id); } }));
        })));
    }
    if (terminados.length) {
      bloques.push(h("button", {
        class: "ml-terminados",
        type: "button",
        text: "Terminados (" + terminados.length + ")",
        onclick: function () { terminadosAbiertos = !terminadosAbiertos; pintarLista(); }
      }));
      if (terminadosAbiertos) bloques = bloques.concat(terminados.map(bloqueDe));
    }
    if (!grupos.length) {
      var vacio = h("div", { class: "ml-vacio" }, busqueda ? "Sin resultados para «" + busqueda + "»" : textoVacio(modo, sinConexion()));
      if (sinConexion() && window.JVCode && window.JVCode.reintentar) {
        vacio.append(h("button", { class: "btn ghost small", type: "button", text: "Reintentar", onclick: function () { window.JVCode.reintentar(); } }));
      }
      bloques.push(vacio);
    } else if (masArboles) {
      bloques.push(h("div", { class: "ml-vacio", text: "+" + masArboles + " árboles más sin mostrar" }));
    }
    window.JV.poner(cont, bloques);
    ajustarLista();
    rayosLista();
  }

  // Vista Lista: el rayito. Cuando el feed trae un mensaje nuevo entre dos sesiones (`mensajes` de /api/code/agentes), una
  // chispa con estela viaja por el borde derecho de la lista de la fila que manda a la que recibe. Si una de las dos no
  // está a la vista, solo destella la que sí. Sin animación (reduced-motion) queda el destello quieto.
  var msgVisto = -1;
  // Tablero (tablero2.js): le pasa las filas visibles, los mensajes entre agentes y cómo abrir una sesión.
  // Un miembro de un equipo ("PIZ-10a · coder 2 · 948d33") se muestra solo como su rol ("coder 2"): la tanda ya es la caja y el
  // código no le dice nada a nadie; el título entero queda en la ficha. null si no es miembro de un equipo.
  function nombreMiembro(d) {
    var madre = d.madre ? nodos.get(d.madre) : null;
    var m = madre && madre.datos.tipo === "equipo" ? /^.+ · ([a-z][a-z-]*(?: [\d.]+)?) · [0-9a-z]{4,8}$/i.exec(String(d.titulo || "")) : null;
    return m ? m[1] : null;
  }
  // El título sin el nonce del arnés ("VIVO-1 · coder 1 · a1b2c3" -> "VIVO-1 · coder 1"); un miembro de equipo, solo el rol.
  function rotuloTarjeta(d) { return nombreMiembro(d) || String(d.titulo || "").replace(/ · [0-9a-f]{6}$/i, "") || d.agente || "Agente"; }
  function sinMovimiento() { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }
  function pintarT2() {
    if (vistaMapa !== "tablero" || !window.JVTablero2) return;
    var cont = document.getElementById("mapa-tablero2"), barra = document.querySelector(".mapa-barra");
    if (!cont) return;
    var ids = visibles(), lista = [];
    nodos.forEach(function (n, id) { if (ids.has(id) && n.datos.tipo !== "lab") lista.push(Object.assign({}, n.datos, { rotulo: rotuloTarjeta(n.datos) })); });
    window.JVTablero2.pintar(cont, lista, window.JVCode && window.JVCode.mensajes ? window.JVCode.mensajes() : [], abrir, 0);
  }

  function rayosLista() {
    var cont = document.getElementById("mapa-lista");
    if (!cont || vistaMapa !== "lista" || !window.JVCode || !window.JVCode.mensajes) return;
    var msgs = window.JVCode.mensajes() || [];
    var tope = msgs.reduce(function (m, x) { return Math.max(m, Number(x.n) || 0); }, 0);
    if (msgVisto < 0) { msgVisto = tope; return; }   // lo que ya estaba al abrir no se repite
    var nuevos = msgs.filter(function (x) { return (Number(x.n) || 0) > msgVisto; });
    msgVisto = Math.max(msgVisto, tope);
    nuevos.slice(-3).forEach(function (m) { rayoLista(cont, String(m.de) === "dueño" && nodos.has("astra") ? "astra" : String(m.de), String(m.a)); });   // la aclaración del dueño sale de Astra
  }
  function rayoLista(cont, de, a) {
    var A = cont.querySelector('.ml-fila[data-id="' + CSS.escape(de) + '"]'), B = cont.querySelector('.ml-fila[data-id="' + CSS.escape(a) + '"]');
    function marca(n, clase) { if (!n) return; n.classList.add(clase); window.setTimeout(function () { n.classList.remove(clase); }, 900); }
    marca(A, "manda"); marca(B, "recibe");
    if (!A || !B || A === B || sinMovimiento()) return;
    var SVGNS = "http://www.w3.org/2000/svg", r0 = cont.getBoundingClientRect(), ra = A.getBoundingClientRect(), rb = B.getBoundingClientRect();
    var sy = cont.scrollTop, x0 = Math.max(ra.right, rb.right) - r0.left, ya = ra.top + ra.height / 2 - r0.top + sy, yb = rb.top + rb.height / 2 - r0.top + sy;
    var svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("class", "ml-rayo"); svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("width", String(cont.clientWidth)); svg.setAttribute("height", String(cont.scrollHeight));
    var cam = document.createElementNS(SVGNS, "path");
    cam.setAttribute("d", "M" + (ra.right - r0.left) + "," + ya + " C" + (x0 + 36) + "," + ya + " " + (x0 + 36) + "," + yb + " " + (rb.right - r0.left) + "," + yb);
    cam.setAttribute("fill", "none"); cam.setAttribute("stroke", "var(--accent)"); cam.setAttribute("stroke-width", "2.5"); cam.setAttribute("stroke-linecap", "round");
    var punta = document.createElementNS(SVGNS, "circle"); punta.setAttribute("r", "3.2"); punta.setAttribute("fill", "var(--fg)");
    svg.appendChild(cam); svg.appendChild(punta); cont.appendChild(svg);
    var L = cam.getTotalLength(), estela = Math.min(70, L * 0.4), t0 = performance.now(), dur = 900;
    (function paso(ts) {
      var t = Math.min(1, (ts - t0) / dur), x = L * (1 - Math.pow(1 - t, 2)), pt = cam.getPointAtLength(x);
      cam.setAttribute("stroke-dasharray", estela + " " + (L + 10)); cam.setAttribute("stroke-dashoffset", String(estela - x));
      punta.setAttribute("cx", pt.x); punta.setAttribute("cy", pt.y);
      if (t < 1 && svg.isConnected) window.requestAnimationFrame(paso); else if (svg.parentNode) svg.parentNode.removeChild(svg);
    })(t0);
  }

  // La barra flota sobre la lista: el relleno de arriba sale de su alto real, que crece con la búsqueda.
  function ajustarLista() {
    var barra = document.querySelector(".mapa-barra");
    if (!barra || !barra.offsetHeight) return;
    ["mapa-lista", "mapa-archivos"].forEach(function (id) {
      var cont = document.getElementById(id);
      if (cont) cont.style.paddingTop = "var(--e-2)";
    });
  }

  // Vista Archivos: agrupa por ruta todo lo que leyeron, editaron o crearon los agentes.
  // El equipo no toca archivos: sus filas quedan afuera. Pura, sin DOM (la usa el check).
  function porArchivo(filas) {
    var grupos = new Map();
    (filas || []).forEach(function (f) {
      if (!f || f.tipo === "equipo" || f.origen === "equipo") return;
      (f.archivos || []).forEach(function (a) {
        if (!a || !a.ruta) return;
        var ts = Number(a.ts) || 0, grupo = grupos.get(a.ruta);
        if (!grupo) {
          grupo = { ruta: a.ruta, ts: ts, toques: [] };
          grupos.set(a.ruta, grupo);
        }
        grupo.ts = Math.max(grupo.ts, ts);
        grupo.toques.push({ id: f.id, titulo: f.titulo, origen: f.origen, op: a.op, ts: ts });
      });
    });
    var salida = Array.from(grupos.values());
    salida.forEach(function (g) {
      var corte = Math.max(g.ruta.lastIndexOf("/"), g.ruta.lastIndexOf("\\"));
      g.nombre = corte >= 0 ? g.ruta.slice(corte + 1) : g.ruta;
      g.carpeta = corte > 0 ? g.ruta.slice(0, corte) : "";
      g.toques.sort(function (a, b) { return b.ts - a.ts; });
    });
    salida.sort(function (a, b) { return b.ts - a.ts; });
    return salida;
  }

  // Vista Archivos: un grupo por archivo, con un chip por agente que lo tocó. Tocar el chip abre su ficha.
  function pintarArchivos() {
    if (vistaMapa !== "archivos") return;
    var cont = document.getElementById("mapa-archivos");
    if (!cont) return;
    var h = window.JV.h;
    var grupos = porArchivo(conRetenidas(leer()));
    function vivo(id, ts) {
      var nodo = nodos && nodos.get(id);
      return Boolean(nodo && nodo.datos.ocupado) && ts > 0 && ahora() - ts * 1000 < 60 * 1000;
    }
    var bloques = grupos.map(function (g) {
      var chips = g.toques.map(function (t) {
        return h("button", {
          class: "ma-chip" + (vivo(t.id, t.ts) ? " vivo" : ""),
          type: "button",
          style: "--origen:" + window.JVColores.origen(t.origen),
          title: t.titulo + " · " + t.op + " · hace " + hace(t.ts * 1000),
          onclick: function (evento) { ficha(t.id, evento.currentTarget.getBoundingClientRect()); }
        }, h("span", { class: "ma-op", text: t.op }), h("span", { text: t.titulo }));
      });
      return h("div", { class: "ma-grupo" },
        h("div", { class: "ma-cabeza" }, h("b", { text: g.nombre }), g.carpeta ? h("span", { class: "ma-carpeta", text: g.carpeta }) : null),
        h("div", { class: "ma-chips" }, chips));
    });
    if (!grupos.length) bloques.push(h("div", { class: "ml-vacio", text: "Todavía no hay archivos." }));
    window.JV.poner(cont, bloques);
    ajustarLista();
  }

  /* ---------- dibujo ---------- */
  // PIZ-T: "◷ 21:04 → ahora · 12m 3s" de uno o varios agentes (del inicio más viejo al último movimiento, o ahora si sigue).
  function tramo(lista) {
    var inicios = lista.map(function (d) { return d.inicio; }).filter(Boolean);
    if (!inicios.length) return "";
    var vivo = lista.some(function (d) { return d.ocupado; }), desde = Math.min.apply(null, inicios);
    var hasta = vivo ? ahora() : Math.max.apply(null, lista.map(function (d) { return d.ultimo || d.inicio || 0; }));
    return "◷ " + horaCorta(desde) + " → " + (vivo ? "ahora" : horaCorta(hasta)) + " · " + duracion(hasta - desde);
  }
  function horaCorta(ms) { var f = new Date(ms); return ("0" + f.getHours()).slice(-2) + ":" + ("0" + f.getMinutes()).slice(-2); }
  function duracion(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    return s < 60 ? s + "s" : s < 3600 ? Math.floor(s / 60) + "m " + s % 60 + "s" : Math.floor(s / 3600) + "h " + Math.floor(s % 3600 / 60) + "m";
  }

  function hace(ms) {
    if (!ms) return "";
    var s = Math.max(0, Math.round((ahora() - ms) / 1000));
    if (s < 60) return s + "s";
    if (s < 3600) return Math.round(s / 60) + "m";
    return Math.round(s / 3600) + "h";
  }
  function tokens(n) { return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(n || 0); }

  // El contrato con Informes ya está escrito: `inf-visto` es {"<ruta>": mtime en segundos} (app/informes.js).
  // Si la clave no existe todavía, no hay puntos: nunca se abrió Informes.
  function informeNuevo(inf) {
    if (!inf) return false;
    var crudo = null;
    try { crudo = window.localStorage.getItem("inf-visto"); } catch (e) { return false; }
    if (!crudo) return false;
    var visto;
    try { visto = JSON.parse(crudo); } catch (e) { return false; }
    if (!visto || typeof visto !== "object") return false;
    return !(typeof visto[inf.ruta] === "number" && visto[inf.ruta] >= inf.mtime);
  }












  /* ---------- interacción ---------- */

  function iconoX() {
    var NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), u = document.createElementNS(NS, "use");
    s.setAttribute("class", "i"); u.setAttribute("href", "#i-x"); s.append(u); return s;
  }

  // Una sesión de Claude de terminal no se controla desde la app: se retoma con su id.
  // Un subagente (c:<id>/<aid>) retoma la sesión madre.
  function comandoRetomar(d) {
    var sid = String(d.id || "");
    if (sid.indexOf("c:") !== 0) return "";
    var sesion = sid.slice(2).split("/")[0];
    return sesion ? "claude --resume " + sesion : "";
  }

  function copiarComando(cmd) {
    if (!navigator.clipboard) { window.JV.toast("No se pudo copiar"); return; }
    navigator.clipboard.writeText(cmd).then(function () { window.JV.toast("Copiado"); }, function () { window.JV.toast("No se pudo copiar"); });
  }

  // El popover de la ficha: uno solo, reusado, pegado a lo que se tocó (el detalle sale de donde tocaste).
  function cerrarPop() {
    if (popFicha) popFicha.hidden = true;
  }

  // Debajo del ancla; arriba si no entra; siempre con 12 px de margen y la flecha apuntándole.
  function ubicarPop(ancla) {
    var M = 12, anchoPop = Math.min(320, window.innerWidth - 24);
    popFicha.style.width = anchoPop + "px";
    var altoPop = popFicha.offsetHeight, abajo = true;
    var top = ancla.bottom + 10;
    if (top + altoPop > window.innerHeight - M && ancla.top - 10 - altoPop >= M) {
      abajo = false;
      top = ancla.top - 10 - altoPop;
    }
    top = Math.min(Math.max(M, top), Math.max(M, window.innerHeight - altoPop - M));
    var left = Math.min(Math.max(M, ancla.left), Math.max(M, window.innerWidth - anchoPop - M));
    popFicha.style.top = top + "px";
    popFicha.style.left = left + "px";
    popFicha.classList.toggle("arriba", !abajo);
    var flecha = Math.min(Math.max(16, ancla.left + ancla.width / 2 - left), anchoPop - 16);
    popFicha.style.setProperty("--flecha", flecha + "px");
  }

  function ficha(id, ancla) {
    var nodo = nodos.get(id);
    if (!nodo) { cerrarPop(); return; }
    elegido = id;
    var d = nodo.datos, h = window.JV.h, est = estado(d);
    if (!popFicha) {
      popFicha = h("div", { class: "mf-pop", role: "dialog" });
      popFicha.hidden = true;
      document.body.append(popFicha);
      document.addEventListener("pointerdown", function (evento) {
        if (!popFicha.hidden && !popFicha.contains(evento.target)) cerrarPop();
      });
      document.addEventListener("keydown", function (evento) {
        if (evento.key === "Escape") cerrarPop();
      });
    }
    var chip = h("span", { class: "chip" + (d.ocupado ? " ok" : est === "fallo" ? " mal" : "") }, h("span", { class: "dot" }), est);
    var meta = [d.agente && d.agente !== "?" ? d.agente : "", d.maquina, d.ultimo ? "hace " + hace(d.ultimo) : ""].filter(Boolean).join(" · ");
    var haciendo = d.tipo === "equipo" ? (d.veredicto || "") : (d.acciones.length ? d.acciones[d.acciones.length - 1] : "");
    if (!haciendo || haciendo === est) haciendo = null;
    var cmd = d.tipo === "equipo" ? "" : comandoRetomar(d);
    var principal = null;
    if (d.tipo !== "equipo" && d.tipo !== "lab" && d.tipo !== "astra") principal = h("button", { class: "btn primary small", type: "button", text: "Abrir", onclick: function () { cerrarPop(); abrir(id); } });
    var retomar = cmd ? h("button", { class: "btn ghost small", type: "button", text: "Copiar comando", onclick: function () { copiarComando(cmd); } }) : null;
    var verTodo = h("button", { class: "btn ghost small", type: "button", text: "Ver todo", onclick: function () { detalleCompleto(id); } });
    window.JV.poner(popFicha, [
      h("div", { class: "mf-cab" }, h("div", { class: "mf-tit" }, h("b", { text: d.titulo, title: d.titulo })), chip),
      h("p", { class: "mf-meta", text: meta }),
      tramo([d]) ? h("p", { class: "mf-meta", text: tramo([d]) }) : null,
      haciendo ? h("p", { class: "mf-haciendo", text: haciendo, title: haciendo }) : null,
      h("div", { class: "mf-pop-pie" }, verTodo, retomar, principal)].filter(Boolean));
    popFicha.hidden = false;
    ubicarPop(ancla || { left: 12, top: 12, bottom: 12, width: 0 });
    pintarLista();
  }

  // El detalle completo (la hoja/panel #mapa-ficha): se abre solo desde "Ver todo".
  function detalleCompleto(id) {
    var cont = document.getElementById("mapa-ficha"), nodo = nodos.get(id);
    if (!cont) return;
    cerrarPop();
    if (!nodo) { cont.hidden = true; return; }
    elegido = id;
    var d = nodo.datos;
    var fecha = function (ms) { return ms ? new Date(ms).toLocaleString("es-AR", { hour12: false }) : ""; };
    var h = window.JV.h;
    var esFallo = estado(d) === "fallo";
    var cerrar = h("button", { class: "btn ghost small mf-x", id: "mapa-ficha-x", type: "button", "aria-label": "Cerrar" }, iconoX());
    function cerrarFicha() { cont.hidden = true; elegido = null; }
    function par(etiqueta, valor, clase) { return valor ? [h("dt", { text: etiqueta }), h("dd", { class: clase || "", text: valor })] : []; }
    if (d.tipo === "equipo") {
      var filas = par("veredicto", d.veredicto);
      var miembros = [];
      nodos.forEach(function (otro) { if (otro.datos.madre === id) miembros.push(otro.datos); });
      if (miembros.length) filas = filas.concat([h("dt", { text: "miembros" })], miembros.map(function (m) { return h("dd", { text: m.titulo + " · " + estado(m) }); }));
      cont.replaceChildren(
        h("div", { class: "mf-cab" }, h("div", { class: "mf-tit" }, h("b", { text: d.titulo, title: d.titulo })), cerrar),
        h("dl", {}, filas));
      cont.hidden = false;
      cerrar.onclick = cerrarFicha;
      return;
    }
    var cmd = comandoRetomar(d);
    var chipEstado = h("span", { class: "chip" + (d.ocupado ? " ok" : esFallo ? " mal" : "") }, h("span", { class: "dot" }), estado(d));
    var padre = nodos.get(d.madre);
    var filas = par("haciendo", d.acciones.length ? d.acciones[d.acciones.length - 1] : "").concat(par("le pidieron", d.pedido), par("carpeta", d.cwd, "mf-mono"), par("modelo", d.modelo));
    filas = filas.concat(par("tiempo", d.inicio ? fecha(d.inicio) + " → " + (d.ocupado ? "ahora" : fecha(d.ultimo)) : ""), par("tokens", d.tokens ? tokens(d.tokens) : ""), par("padre", padre ? padre.datos.titulo : ""));
    filas = filas.concat(par("acciones", d.acciones.slice(-5).join(" · ")), par("archivos", d.archivos.slice(0, 5).map(function (a) { return a.op + " " + a.ruta; }).join(" · ")));
    if (d.informe) filas = filas.concat(par("último informe", d.informe.titulo + " · hace " + hace(d.informe.mtime * 1000) + (informeNuevo(d.informe) ? " · nuevo" : "")));
    var cuerpo = [
      h("div", { class: "mf-cab" }, h("div", { class: "mf-tit" }, h("b", { text: d.titulo, title: d.titulo }), h("small", { text: [d.agente, d.maquina].filter(Boolean).join(" · ") })), chipEstado, cerrar),
      h("dl", {}, filas)];
    if (cmd) cuerpo.push(h("p", { class: "mf-nota", text: "Este agente corre en la terminal de " + (d.maquina || "pca") + "; la app lo muestra pero no lo controla." }));
    if (d.tipo !== "lab" && d.tipo !== "astra") {   // el laboratorio y ASTRA no son una charla: la ficha no lleva botón de abrir
      cuerpo.push(h("button", { class: "btn primary small", id: "mapa-ficha-ir", type: "button", text: "Abrir" }));
      if (cmd) cuerpo.push(h("button", { class: "btn ghost small", id: "mapa-ficha-retomar", type: "button", text: "Copiar comando para retomar" }));
    }
    cont.replaceChildren.apply(cont, cuerpo);
    cont.hidden = false;
    var ir = document.getElementById("mapa-ficha-ir");
    if (ir) ir.onclick = function () { cont.hidden = true; abrir(id); };
    var retomar = document.getElementById("mapa-ficha-retomar");
    if (retomar) retomar.onclick = function () { copiarComando(cmd); };
    cerrar.onclick = cerrarFicha;
    pintarLista();
  }

  function conectar() {
    var filtrosBtn = document.getElementById("mapa-filtros");
    var filtrosPanel = document.querySelector(".mapa-barra .mapa-filtros");
    function pintarFiltros() { if (filtrosBtn) filtrosBtn.setAttribute("aria-pressed", String(modo === "vivo" || filtroOrigen !== "todos")); }
    var todoBtn = document.getElementById("mapa-todo");
    if (todoBtn) {
      var pintarModo = function () {
        todoBtn.setAttribute("aria-pressed", String(modo === "vivo"));
        pintarFiltros();
      };
      todoBtn.onclick = function () {
        modo = modo === "vivo" ? "1h" : "vivo";
        try { localStorage.setItem("jv-mapa-modo", modo); } catch (e) { }
        pintarModo();
        ultimaFirma = "";
        ponerDatos();
      };
      pintarModo();
    }
    var listaBtn = document.getElementById("mapa-vista-lista");
    var tableroBtn = document.getElementById("mapa-vista-tablero");
    var archivosBtn = document.getElementById("mapa-vista-archivos");
    function pintarConmutador() {
      if (listaBtn) listaBtn.setAttribute("aria-pressed", String(vistaMapa === "lista"));
      if (tableroBtn) tableroBtn.setAttribute("aria-pressed", String(vistaMapa === "tablero"));
      if (archivosBtn) archivosBtn.setAttribute("aria-pressed", String(vistaMapa === "archivos"));
    }
    function cambiarVista(nueva) {
      vistaMapa = nueva;
      try { localStorage.setItem("jv-mapa-vista", nueva); } catch (e) { }
      pintarConmutador();
      aplicarVista();
      pintarLista();
      pintarT2();
      pintarArchivos();
      pintarCuenta();   // el contador depende de la vista: en la Lista no queda nada afuera
    }
    if (listaBtn) listaBtn.onclick = function () { cambiarVista("lista"); };
    if (tableroBtn) tableroBtn.onclick = function () { cambiarVista("tablero"); };
    if (archivosBtn) archivosBtn.onclick = function () { cambiarVista("archivos"); };
    irALista = function () { cambiarVista("lista"); };
    pintarConmutador();
    var lupaBtn = document.getElementById("mapa-lupa");
    var buscarInput = document.getElementById("mapa-buscar");
    if (lupaBtn && buscarInput) {
      var cerrarBusqueda = function () {
        buscarInput.value = "";
        busqueda = "";
        ultimaFirma = "";
        ponerDatos();
        ajustarLista();
        lupaBtn.focus();
      };
      lupaBtn.onclick = function () {
        var abrirCampo = buscarInput.hidden;
        buscarInput.hidden = !abrirCampo;
        lupaBtn.setAttribute("aria-expanded", String(abrirCampo));
        ajustarLista();
        if (abrirCampo) buscarInput.focus();
        else cerrarBusqueda();
      };
      buscarInput.oninput = function () {
        busqueda = buscarInput.value.trim();
        ultimaFirma = "";
        ponerDatos();
      };
    }
    if (filtrosBtn && filtrosPanel) {
      var cerrarFiltros = function () { filtrosPanel.hidden = true; filtrosBtn.setAttribute("aria-expanded", "false"); };
      filtrosBtn.onclick = function () {
        var abrir = filtrosPanel.hidden;
        filtrosPanel.hidden = !abrir;
        filtrosBtn.setAttribute("aria-expanded", String(abrir));
      };
      if (!conectadoFiltros) {
        conectadoFiltros = true;
        document.addEventListener("click", function (evento) {
          if (!filtrosPanel.hidden && !filtrosPanel.contains(evento.target) && !filtrosBtn.contains(evento.target)) cerrarFiltros();
        });
        document.addEventListener("keydown", function (evento) {
          if (evento.key === "Escape" && !filtrosPanel.hidden) { cerrarFiltros(); filtrosBtn.focus(); }
        });
      }
      pintarFiltros();
    }
    var chips = document.querySelectorAll(".mapa-chips .chip");
    Array.prototype.forEach.call(chips, function (chip) {
      chip.onclick = function () {
        filtroOrigen = chip.dataset.origen || "todos";
        Array.prototype.forEach.call(chips, function (otro) {
          otro.setAttribute("aria-pressed", String((otro.dataset.origen || "todos") === filtroOrigen));
        });
        ultimaFirma = "";
        ponerDatos();
        pintarFiltros();
      };
    });
  }

  function aplicarVista() {
    cerrarPop();
    if (!vistaResuelta) {
      vistaResuelta = true;
      var pedida = new URLSearchParams(location.search).get("vista");
      if (pedida === "lista" || pedida === "tablero" || pedida === "archivos") {
        vistaMapa = pedida;
      } else {
        var guardada = "";
        try { guardada = localStorage.getItem("jv-mapa-vista") || ""; } catch (e) { guardada = ""; }
        if (guardada === "lista" || guardada === "tablero" || guardada === "archivos") vistaMapa = guardada;
        else vistaMapa = window.innerWidth <= 640 ? "lista" : "tablero";
      }
    }
    var lista = document.getElementById("mapa-lista");
    var archivosCont = document.getElementById("mapa-archivos");
    if (lista) lista.hidden = vistaMapa !== "lista";
    if (archivosCont) archivosCont.hidden = vistaMapa !== "archivos";
    var t2El = document.getElementById("mapa-tablero2");
    if (t2El) t2El.hidden = vistaMapa !== "tablero";
  }

  function mostrar() {
    if (activo) return;
    activo = true;
    if (!document.getElementById("mapa-tablero2")) { activo = false; return; }
    armarSondeo();
    aplicarVista();
    nodos = nodos || new Map();
    raizDe = raizDe || new Map();
    if (!modo) {
      var pedido = new URLSearchParams(location.search).get("modo");
      try { modo = pedido || localStorage.getItem("jv-mapa-modo") || "1h"; } catch (e) { modo = pedido || "1h"; }
      if (["vivo", "1h", "todo"].indexOf(modo) < 0) modo = "1h";
    }
    conectar();
    // La barra cambia de alto por su cuenta (wrap de chips, búsqueda, ancho nuevo): observarla una sola vez.
    if (!observaBarra && window.ResizeObserver) {
      var b = document.querySelector(".mapa-barra");
      if (b) {
        observaBarra = new ResizeObserver(function () { if (activo) ajustarLista(); });
        observaBarra.observe(b);
      }
    }
    ponerDatos();
    pintarLista();
    pintarArchivos();
    var vuelta = memoria && Date.now() - memoria.t < 15 * 60 * 1000 ? memoria : null;
    memoria = null;
    if (vuelta) {
      var listaEl = document.getElementById("mapa-lista"), archEl = document.getElementById("mapa-archivos");
      if (listaEl) listaEl.scrollTop = vuelta.lista;
      if (archEl) archEl.scrollTop = vuelta.archivos;
      if (window.JVTablero2) window.JVTablero2.desplazar(vuelta.tabx, vuelta.taby);
    }
  }

  // Lo que se ve al irse (zoom y lugar del tablero si lo moviste, scroll de Lista y Archivos): al volver de un agente
  // con "atrás" queda todo donde estaba, no re-encuadrado. Vence a los 15 min o si cambió la disposición.
  var memoria = null;
  function salir() {
    if (activo) {
      var lista = document.getElementById("mapa-lista"), arch = document.getElementById("mapa-archivos"), tab = window.JVTablero2 ? window.JVTablero2.desplazamiento() : { x: 0, y: 0 };
      memoria = { t: Date.now(), lista: lista ? lista.scrollTop : 0, archivos: arch ? arch.scrollTop : 0, tabx: tab.x, taby: tab.y };
    }
    activo = false;
    cortarSondeo();
    cerrarPop();
  }

  // Mientras está a la vista, refresca el modelo con el feed que mantiene code.js (sin pedidos nuevos).
  // En el celu baja a 2 s: menos batería para lo mismo.
  // El sondeo solo existe con la vista abierta: mostrar() lo arma y salir() lo corta (antes giraba siempre, cada 0,7 s).
  // Con la pestaña oculta no pide nada: al volver, el evento visibilitychange lo reanuda.
  var sondeoT = 0;
  function sondeo() {
    sondeoT = 0;
    if (!activo || document.hidden) return;
    ponerDatos();
    rayosLista(); pintarT2();
    sondeoT = setTimeout(sondeo, window.matchMedia("(max-width: 700px)").matches ? 2000 : 700);
  }
  function armarSondeo() { if (!sondeoT && activo && !document.hidden) sondeoT = setTimeout(sondeo, 700); }
  function cortarSondeo() { clearTimeout(sondeoT); sondeoT = 0; }
  document.addEventListener("visibilitychange", function () { if (document.hidden) cortarSondeo(); else armarSondeo(); });

  var esperaResize = 0;
  window.addEventListener("resize", function () {
    if (!activo) return;
    cerrarPop();
    clearTimeout(esperaResize);
    esperaResize = setTimeout(function () {
      if (!activo) return;
      if (vistaMapa === "lista") cablesLista(document.getElementById("mapa-lista"));
      ajustarLista();
      pintarT2();
    }, 180);
  });

  // Lectura para el chequeo: dónde quedó cada tarjeta del Tablero (coordenadas del lienzo) y cuánto está desplazado.
  function geometria() {
    var cuerpo = document.querySelector("#mapa-tablero2 .t2-cuerpo"), lienzo = document.querySelector("#mapa-tablero2 .t2-lienzo"), lista = [];
    Array.prototype.forEach.call(document.querySelectorAll("#mapa-tablero2 .t2-nodo"), function (e) {
      var n = nodos && nodos.get(e.getAttribute("data-id")), r = e.getBoundingClientRect();
      lista.push({ id: e.getAttribute("data-id"), tipo: n ? n.datos.tipo : "", madre: n ? n.datos.madre || null : null, x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight, pantalla: { x: r.left, y: r.top, w: r.width, h: r.height } });
    });
    return { scroll: { x: cuerpo ? cuerpo.scrollLeft : 0, y: cuerpo ? cuerpo.scrollTop : 0, maxX: cuerpo ? cuerpo.scrollWidth - cuerpo.clientWidth : 0, maxY: cuerpo ? cuerpo.scrollHeight - cuerpo.clientHeight : 0 }, cuerpo: { ancho: cuerpo ? cuerpo.clientWidth : 0, alto: cuerpo ? cuerpo.clientHeight : 0 },
      lienzo: { ancho: lienzo ? lienzo.offsetWidth : 0, alto: lienzo ? lienzo.offsetHeight : 0 }, nodos: lista };
  }

  window.JVMapa = { mostrar: mostrar, salir: salir, abrir: abrir, geometria: geometria };
  // Si la app ya eligió la vista mapa antes de que cargara este archivo (recarga en #mapa), su mostrar() no llegó.
  var vistaMapa0 = document.querySelector(".view.mapa");
  if (vistaMapa0 && !vistaMapa0.hidden) mostrar();
})();
