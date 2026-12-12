/* Armado: pedidos, fichas y piezas (banco de trabajo del dueño y de Invitado). API: app/CONTRATO.md "Armado".
   Igual que el resto del front: nada de innerHTML, todo con h() y textContent. Rutas por hash:
   #armado (pestañas), #armado/pedido/<id>, #armado/ficha/<id>. */
(function () {
  "use strict";

  var J = window.JV, h = J.h, poner = J.poner, api = J.api, toast = J.toast, textoError = J.textoError, ls = J.ls;
  var v = document.querySelector("#v-armado");
  if (!v) return;

  var ESTADO = { pendiente: "Pendiente", armando: "Armando", listo: "Listo", entregado: "Entregado" };
  var E = { todo: null, buscar: "", conf: false, faltaron: null, ver: "", editando: null, forms: {}, entregados: false };
  var bloqueo = null, enPedido = false;

  /* ---------- Utilidades ---------- */
  function fallo(e) { toast(textoError(e, "No se pudo guardar.")); }
  function post(ruta, cuerpo) { return api("/api/fichas/" + ruta, { method: "POST", body: cuerpo }); }
  function el(tag, clase, texto) { return h(tag, { class: clase, text: texto }); }
  function plural(n, uno, varios) { return n + " " + (n === 1 ? uno : varios); }
  function num(x) { var n = parseFloat(String(x).replace(",", ".")); return isFinite(n) ? n : null; }
  function campo(etiqueta, input) { return h("label", { class: "arm-campo" }, el("span", "", etiqueta), input); }
  function ruta() {
    var m = /^#armado\/(pedido|ficha)\/(\d+)/.exec(location.hash);
    return m ? { tipo: m[1], id: +m[2] } : null;
  }
  function volver() { return h("button", { class: "btn ghost arm-volver", type: "button", onclick: function () { J.volverA("#armado"); } }, J.icono("volver"), "Armado"); }
  function faltanTxt(faltan) {
    return (faltan.length === 1 ? "Falta 1 pieza: " : "Faltan " + faltan.length + " piezas: ") + faltan.map(function (f) { return f.nombre; }).join(", ");
  }

  /* ---------- Pantalla encendida mientras se arma ---------- */
  function pedirBloqueo() {
    if (!navigator.wakeLock || bloqueo) return;
    navigator.wakeLock.request("screen").then(function (b) { if (enPedido) bloqueo = b; else b.release(); }, function () { });
  }
  function soltarBloqueo() {
    enPedido = false;
    if (bloqueo) { try { bloqueo.release(); } catch (e) { } bloqueo = null; }
  }
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && enPedido) { bloqueo = null; pedirBloqueo(); }
  });

  // Marco común de vista (app/vistas/lista.js): cabecera con H1 serif y la acción primaria a la derecha; estados cargando / vacío / error. El módulo carga después: import dinámico.
  function lt() { return (J.nucleo && J.nucleo.lista) || null; }
  function marco(t, sb) { return lt().marco(v, { titulo: t || "Armado", sub: sb || "", clase: "armado" }); }
  function quitarVolver(m) { [].forEach.call(m.nodo.querySelectorAll(":scope > .arm-volver"), function (n) { n.remove(); }); }
  function detalle(t, sb, nodo) {   // pedido o ficha: el título del marco es el H1; "Armado" para volver va encima
    var m = marco(t, sb); quitarVolver(m); m.acciones(null);
    m.nodo.insertBefore(volver(), m.cab);
    m.contenido(nodo);
  }

  /* ---------- Carga ---------- */
  function cargar() {
    var r = ruta(), h0 = location.hash;
    E.conf = false; E.faltaron = null;
    if (!r) soltarBloqueo();
    var url = r ? "/api/fichas/" + r.tipo + "?id=" + r.id : "/api/fichas/todo";
    if (!lt()) { import("/vistas/lista.js").then(cargar); return; }
    if (r || !E.todo) { var mc = marco("Armado"); quitarVolver(mc); mc.acciones(null); mc.cargando(3); }   // no queda en blanco mientras carga
    api(url).then(function (d) {
      if (location.hash !== h0) return;   // el hash cambió mientras cargaba
      if (!r) { E.todo = d; pintarLista(); }
      else if (r.tipo === "pedido") { E.ver = d; pintarPedido(); }
      else { E.ver = d; pintarFicha(); }
    }).catch(function (e) {
      if (location.hash !== h0) return;
      var me = marco("Armado"); quitarVolver(me); me.acciones(null);
      if (r) me.nodo.insertBefore(volver(), me.cab);
      me.error({ texto: textoError(e, "No se pudo cargar."), alAccion: cargar });
    });
  }
  function salir() { soltarBloqueo(); }

  /* ---------- Lista: pestañas ---------- */
  function pestaña() { var t = ls.get("jv_armado_tab"); return t === "piezas" || t === "fichas" ? t : "pedidos"; }
  function pintarLista() {
    var t = pestaña(), cuerpo = h("div", { class: "arm-cuerpo" });
    var tabs = h("div", { class: "arm-tabs", role: "group", "aria-label": "Armado" }, [["pedidos", "Pedidos"], ["piezas", "Piezas"], ["fichas", "Fichas"]].map(function (x) {
      return h("button", { class: "arm-tab", type: "button", "data-tab": x[0], "aria-pressed": String(x[0] === t), text: x[1], onclick: function () { ls.set("jv_armado_tab", x[0]); pintarLista(); } });
    }));
    var m = marco("Armado", ""); quitarVolver(m);
    m.acciones(t === "pedidos" && !E.forms.pedido ? h("button", { class: "btn primary", id: "arm-nuevo", type: "button", text: "Nuevo pedido", onclick: function () { E.forms.pedido = true; pintarLista(); } })
      : t === "piezas" && !E.forms.pieza ? h("button", { class: "btn primary", id: "arm-pieza-nueva", type: "button", text: "Pieza nueva", onclick: function () { E.forms.pieza = true; pintarLista(); } }) : null);
    m.contenido([tabs, cuerpo]);
    if (t === "pedidos") pintarPedidos(cuerpo);
    else if (t === "piezas") pintarPiezas(cuerpo);
    else pintarFichas(cuerpo);
  }

  /* ---------- Pedidos ---------- */
  function tarjetaPedido(p) {
    return h("div", { class: "arm-pedido arm-" + p.estado },
      h("div", { class: "arm-pedido-cab" },
        h("div", { class: "arm-grow" }, el("div", "arm-titulo", p.ficha_nombre + " × " + p.cantidad), p.para ? el("div", "arm-sub", "para " + p.para) : null),
        el("span", "arm-chip", ESTADO[p.estado])),
      p.faltan.length && p.estado !== "entregado" && !p.descontado ? el("div", "arm-falta", faltanTxt(p.faltan)) : null,
      h("button", { class: "btn arm-abrir", type: "button", text: "Abrir", onclick: function () { location.hash = "#armado/pedido/" + p.id; } }));
  }
  function grupo(titulo, lista) {
    return lista.length ? h("section", { class: "arm-grupo" }, el("h2", "", titulo), lista.map(tarjetaPedido)) : null;
  }
  function pintarPedidos(cuerpo) {
    var ps = E.todo.pedidos, fl = E.todo.fichas.filter(function (f) { return f.estado === "lista"; });
    var abiertos = ps.filter(function (p) { return p.estado === "pendiente" || p.estado === "armando"; });
    var entregados = ps.filter(function (p) { return p.estado === "entregado"; });
    var nodos = [
      grupo("Para armar", abiertos), grupo("Listos", ps.filter(function (p) { return p.estado === "listo"; })),
      entregados.length ? h("section", { class: "arm-grupo" },
        h("button", { class: "btn ghost", type: "button", text: (E.entregados ? "Ocultar" : "Ver") + " entregados (" + entregados.length + ")", onclick: function () { E.entregados = !E.entregados; pintarLista(); } }),
        E.entregados ? entregados.map(tarjetaPedido) : null) : null];
    if (!ps.length) nodos.push(lt().vacioNodo({ titulo: "Sin pedidos", texto: "Cuando llegue uno, aparece acá." }));
    if (E.forms.pedido) nodos.push(formPedido(fl, null, "Nuevo pedido"));
    poner(cuerpo, nodos);
  }
  function formPedido(fichas, fija, titulo) {   // formulario en línea: ficha (o la fija), cantidad, para quién
    if (!E.forms.pedido) return h("button", { class: "btn", id: fija ? "arm-nuevo-pedido" : "arm-nuevo", type: "button", disabled: fija && fija.estado !== "lista", text: titulo,
      onclick: function () { E.forms.pedido = true; refrescar(); } });
    var sel = h("select", { id: "arm-f-ficha" }, fichas.map(function (f) { return h("option", { value: f.id, text: f.nombre }); }));
    var cant = h("input", { id: "arm-f-cant", type: "number", min: "1", value: "1", inputmode: "numeric" }), para = h("input", { id: "arm-f-para", type: "text", placeholder: "Opcional" });
    if (!fija && !fichas.length) return el("p", "arm-vacio", "No hay fichas en estado lista: primero hay que pasar una a lista.");
    return h("form", { class: "arm-form", onsubmit: function (ev) {
      ev.preventDefault();
      post("pedido_nuevo", { ficha: fija ? fija.id : +sel.value, cantidad: parseInt(cant.value, 10) || 1, para: para.value.trim() }).then(function (p) {
        E.forms.pedido = false; location.hash = "#armado/pedido/" + p.id;
      }).catch(fallo);
    } }, fija ? null : campo("Ficha", sel), campo("Cantidad", cant), campo("Para quién", para),
      h("div", { class: "arm-fila" }, h("button", { class: "btn primary", type: "submit", text: "Crear pedido" }),
        h("button", { class: "btn ghost", type: "button", text: "Cancelar", onclick: function () { E.forms.pedido = false; refrescar(); } })));
  }
  function refrescar() { if (ruta()) { if (ruta().tipo === "ficha") pintarFicha(); else pintarPedido(); } else pintarLista(); }

  /* ---------- Un pedido en el banco ---------- */
  function casilla(marcada, alCambiar) {
    var c = h("input", { type: "checkbox" }); c.checked = marcada;
    c.addEventListener("change", function () { alCambiar(c.checked).catch(function (e) { c.checked = !c.checked; fallo(e); }); });
    return c;
  }
  function pintarPedido() {
    var p = E.ver, f = p.ficha, m = p.tildes.m, ps = p.tildes.p;
    enPedido = true; pedirBloqueo();
    var tilde = function (tipo, clave, lista) {
      return function (val) { return post("pedido_tildar", { id: p.id, tipo: tipo, clave: clave, valor: val }).then(function (r) { lista.length = 0; [].push.apply(lista, r.tildes[tipo]); }); };
    };
    var cambiar = function (estado) { return post("pedido_estado", { id: p.id, estado: estado }).then(function (r) { E.faltaron = r.faltaron || null; recargarPedido(); }).catch(fallo); };
    var acciones = [];
    if (p.estado === "pendiente") acciones.push(h("button", { class: "btn primary arm-grande", id: "arm-empezar", type: "button", text: "Empezar a armar", onclick: function () { cambiar("armando"); } }));
    if (p.estado === "armando") acciones.push(h("button", { class: "btn primary arm-grande", id: "arm-listo", type: "button", text: "Marcar listo", onclick: function () { E.conf = true; pintarPedido(); } }));
    if (p.estado === "listo") acciones.push(h("button", { class: "btn primary arm-grande", id: "arm-entregado", type: "button", text: "Entregado", onclick: function () { cambiar("entregado"); } }));
    if (p.descontado) acciones.push(h("button", { class: "btn ghost arm-grande", id: "arm-deshacer", type: "button", text: "Deshacer el descuento",
      onclick: function () { post("pedido_deshacer", { id: p.id }).then(function () { E.faltaron = null; recargarPedido(); }).catch(fallo); } }));
    var conf = null;
    if (E.conf) {
      var pocas = p.faltan;
      conf = h("div", { class: "arm-conf", role: "alert" },
        el("p", "arm-conf-t", "Se descuentan del stock: " + p.necesita.map(function (n) { return n.necesita + " × " + n.nombre; }).join(", ") + "."),
        pocas.length ? el("p", "arm-falta", "No alcanza: " + pocas.map(function (n) { return n.nombre + " (hay " + n.stock + ", hacen falta " + n.necesita + ")"; }).join(", ") + ". Se descuenta lo que haya.") : null,
        h("div", { class: "arm-fila" }, h("button", { class: "btn primary arm-grande", id: "arm-conf-si", type: "button", text: "Confirmar y descontar", onclick: function () { E.conf = false; cambiar("listo"); } }),
          h("button", { class: "btn ghost arm-grande", id: "arm-conf-no", type: "button", text: "Cancelar", onclick: function () { E.conf = false; pintarPedido(); } })));
    }
    detalle(f.nombre + " × " + p.cantidad, p.para ? "para " + p.para : "", h("div", { class: "arm-cuerpo arm-detalle" },
      h("p", { class: "arm-estado" }, "Estado: " + ESTADO[p.estado].toLowerCase()),
      f.aviso ? el("div", "arm-aviso", f.aviso) : null,
      E.faltaron && E.faltaron.length ? el("p", "arm-faltaron", "Faltaron: " + E.faltaron.map(function (x) { return x.nombre + " (" + x.faltaron + ")"; }).join(", ")) : null,
      conf, h("div", { class: "arm-fila" }, acciones),
      el("h2", "", "Materiales"),
      p.necesita.map(function (n) {
        return h("label", { class: "arm-mat" }, casilla(m.indexOf(n.pieza) >= 0, tilde("m", n.pieza, m)),
          h("span", { class: "arm-grow" }, el("span", "arm-cant", n.necesita + " × "), n.nombre, el("span", "arm-ubic", n.ubicacion || "sin ubicación"),
            n.falta > 0 && !p.descontado ? el("span", "arm-falta", "falta " + n.falta) : null));
      }),
      f.herramientas.length ? [el("h2", "", "Herramientas"), el("p", "arm-txt", f.herramientas.join(", "))] : null,
      el("h2", "", "Pasos"),
      f.pasos.length ? f.pasos.map(function (s, i) {
        return h("label", { class: "arm-paso" }, casilla(ps.indexOf(i) >= 0, tilde("p", i, ps)),
          h("span", { class: "arm-grow" }, el("span", "arm-paso-n", String(i + 1)), el("span", "arm-paso-txt", s.texto),
            s.imagen ? h("img", { class: "arm-img", src: s.imagen, alt: "Paso " + (i + 1), loading: "lazy" }) : null));
      }) : el("p", "arm-vacio", "La ficha todavía no tiene pasos."),
      f.notas_prueba ? h("div", { class: "arm-prueba" }, el("h2", "", "Cómo saber que quedó bien"), el("p", "arm-txt", f.notas_prueba)) : null));
  }
  function recargarPedido() {
    api("/api/fichas/pedido?id=" + E.ver.id).then(function (d) { E.ver = d; pintarPedido(); }).catch(fallo);
  }

  /* ---------- Piezas ---------- */
  function faltantes() {
    var tot = {};
    E.todo.pedidos.forEach(function (p) { if (p.estado !== "entregado" && !p.descontado) p.faltan.forEach(function (f) { tot[f.nombre] = (tot[f.nombre] || 0) + f.falta; }); });
    return Object.keys(tot).map(function (k) { return k + " (" + tot[k] + ")"; });
  }
  function pintarPiezas(cuerpo) {
    var lista = h("div", { class: "arm-lista" }), falt = faltantes();
    var buscar = h("input", { id: "arm-buscar", type: "search", placeholder: "Buscar pieza o caja", autocomplete: "off", value: E.buscar });
    buscar.addEventListener("input", function () { E.buscar = buscar.value; pintarFilas(lista); });
    poner(cuerpo, [falt.length ? el("div", "arm-resumen-falta", "Faltan para los pedidos abiertos: " + falt.join(", ")) : null, buscar, lista, formPieza(null)]);
    pintarFilas(lista);
  }
  function pintarFilas(lista) {
    var q = E.buscar.trim().toLowerCase();
    var fs = E.todo.piezas.filter(function (p) { return !q || p.nombre.toLowerCase().indexOf(q) >= 0 || (p.ubicacion || "").toLowerCase().indexOf(q) >= 0; });
    poner(lista, fs.length ? fs.map(filaPieza) : el("p", "arm-vacio", "No hay piezas que coincidan."));
  }
  function ajustar(p, delta, lista) {
    post("pieza", { id: p.id, sumar: delta }).then(function (r) { Object.assign(p, r); pintarFilas(lista); }).catch(fallo);
  }
  function filaPieza(p) {
    var lista = v.querySelector(".arm-lista");
    if (E.editando === p.id) return formPieza(p);
    var pide = E.todo.pedidos.some(function (x) { return x.estado !== "entregado" && !x.descontado && x.faltan.some(function (f) { return f.pieza === p.id; }); });
    var datos = [p.precio != null ? "$" + p.precio : "", p.proveedor].filter(Boolean).join(" · ");
    return h("div", { class: "arm-pieza" + (pide ? " arm-sin" : "") },
      h("div", { class: "arm-grow" }, el("div", "arm-titulo", p.nombre), el("div", "arm-sub", (p.ubicacion || "sin ubicación") + (datos ? " · " + datos : "")),
        p.link ? h("a", { class: "arm-link", href: p.link, target: "_blank", rel: "noopener noreferrer", text: "Link" }) : null,
        p.nota ? el("div", "arm-sub", p.nota) : null),
      h("div", { class: "arm-stock" },
        h("button", { class: "btn arm-menos", type: "button", "aria-label": "Restar uno", disabled: p.cantidad <= 0, text: "−", onclick: function () { ajustar(p, -1, lista); } }),
        el("span", "arm-n", String(p.cantidad)),
        h("button", { class: "btn arm-mas", type: "button", "aria-label": "Sumar uno", text: "+", onclick: function () { ajustar(p, 1, lista); } })),
      h("button", { class: "btn ghost arm-editar", type: "button", text: "Editar", onclick: function () { E.editando = p.id; pintarFilas(lista); } }));
  }
  function formPieza(p) {   // p null = pieza nueva
    var nueva = !p;
    if (nueva && !E.forms.pieza) return null;   // el botón "Pieza nueva" está en la cabecera (pintarLista)
    var f = {
      nombre: h("input", { type: "text", value: p ? p.nombre : "" }), cantidad: h("input", { type: "number", min: "0", value: p ? String(p.cantidad) : "0", inputmode: "numeric" }),
      ubicacion: h("input", { type: "text", value: p ? p.ubicacion : "", placeholder: "caja 3" }), precio: h("input", { type: "text", value: p && p.precio != null ? String(p.precio) : "", inputmode: "decimal" }),
      proveedor: h("input", { type: "text", value: p ? p.proveedor : "" }), link: h("input", { type: "url", value: p ? p.link : "" }), nota: h("input", { type: "text", value: p ? p.nota : "" })
    };
    var cerrar = function () { E.forms.pieza = false; E.editando = null; };
    return h("form", { class: "arm-form", onsubmit: function (ev) {
      ev.preventDefault();
      var d = { nombre: f.nombre.value.trim(), ubicacion: f.ubicacion.value.trim(), precio: num(f.precio.value), proveedor: f.proveedor.value.trim(), link: f.link.value.trim(), nota: f.nota.value.trim() };
      if (nueva) d.cantidad = parseInt(f.cantidad.value, 10) || 0; else d.id = p.id;
      post("pieza", d).then(function (r) {
        if (nueva) E.todo.piezas.push(r); else Object.assign(p, r);
        E.todo.piezas.sort(function (a, b) { return a.nombre.toLowerCase() < b.nombre.toLowerCase() ? -1 : 1; });
        cerrar(); pintarLista();
      }).catch(fallo);
    } }, campo("Nombre", f.nombre), nueva ? campo("Cantidad", f.cantidad) : null, campo("Ubicación", f.ubicacion),
      campo("Precio", f.precio), campo("Proveedor", f.proveedor), campo("Link", f.link), campo("Nota", f.nota),
      h("div", { class: "arm-fila" }, h("button", { class: "btn primary", type: "submit", text: "Guardar" }),
        h("button", { class: "btn ghost", type: "button", text: "Cancelar", onclick: function () { cerrar(); pintarLista(); } })));
  }

  /* ---------- Fichas ---------- */
  function pintarFichas(cuerpo) {
    poner(cuerpo, E.todo.fichas.length ? E.todo.fichas.map(function (f) {
      return h("div", { class: "arm-ficha" },
        h("div", { class: "arm-pedido-cab" }, h("div", { class: "arm-grow" }, el("div", "arm-titulo", f.nombre),
          el("div", "arm-sub", plural(f.n_materiales, "material", "materiales") + " · " + plural(f.n_pasos, "paso", "pasos") + (f.tiempo_min ? " · " + f.tiempo_min + " min" : ""))),
          el("span", "arm-chip" + (f.estado === "borrador" ? " arm-borrador" : ""), f.estado === "borrador" ? "Borrador" : "Lista")),
        f.aviso ? el("div", "arm-aviso", f.aviso) : null,
        h("button", { class: "btn arm-abrir", type: "button", text: "Abrir", onclick: function () { location.hash = "#armado/ficha/" + f.id; } }));
    }) : lt().vacioNodo({ titulo: "Sin fichas todavía", texto: "Pedile a Astra que arme una." }));
  }
  function pintarFicha() {
    var f = E.ver;
    soltarBloqueo();
    detalle(f.nombre, "", h("div", { class: "arm-cuerpo arm-detalle" },
      el("span", "arm-chip" + (f.estado === "borrador" ? " arm-borrador" : ""), f.estado === "borrador" ? "Borrador" : "Lista"),
      f.aviso ? el("div", "arm-aviso", f.aviso) : null, f.descripcion ? el("p", "arm-txt", f.descripcion) : null,
      f.tiempo_min ? el("p", "arm-sub", "Tiempo estimado: " + f.tiempo_min + " min") : null,
      el("h2", "", "Materiales"),
      f.materiales.map(function (m) { return h("div", { class: "arm-mat" }, h("span", { class: "arm-grow" }, el("span", "arm-cant", m.cantidad + " × "), m.nombre, el("span", "arm-ubic", m.ubicacion || "sin ubicación"), el("span", "arm-sub", "stock " + m.stock))); }),
      f.herramientas.length ? [el("h2", "", "Herramientas"), el("p", "arm-txt", f.herramientas.join(", "))] : null,
      el("h2", "", "Pasos"),
      f.pasos.length ? f.pasos.map(function (s, i) {
        return h("div", { class: "arm-paso" }, h("span", { class: "arm-grow" }, el("span", "arm-paso-n", String(i + 1)), el("span", "arm-paso-txt", s.texto),
          s.imagen ? h("img", { class: "arm-img", src: s.imagen, alt: "Paso " + (i + 1), loading: "lazy" }) : null));
      }) : el("p", "arm-vacio", "Todavía no tiene pasos."),
      f.notas_prueba ? h("div", { class: "arm-prueba" }, el("h2", "", "Cómo saber que quedó bien"), el("p", "arm-txt", f.notas_prueba)) : null,
      formPedido([], f, "Nuevo pedido con esta ficha"),
      f.estado !== "lista" ? el("p", "arm-sub", "Primero hay que pasarla a lista.") : null));
  }

  window.JVArmado = { cargar: cargar, salir: salir };
  // fichas.js es el último script: si app.js ya resolvió la ruta (#armado) antes de que este cargara, la vista quedó vacía (2026-11-13)
  var vArm = document.getElementById("v-armado");
  if (vArm && !vArm.hidden) cargar();
})();
