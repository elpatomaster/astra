/* Estudio en tres niveles: inicio (grilla de especialidades + "Te esperan N"), una especialidad (proyectos como filas con sus etapas) y un proyecto
   (etapas, entrega en revisión grande, acciones en una fila, material plegado con la subida por partes). Datos: app/CONTRATO.md "Estudio".
   Solo el dueño. Nada de innerHTML: todo con h() y textContent. Ruta por hash: #estudio (los niveles son estado interno, no cambian la URL). */
(function () {
  "use strict";

  var J = window.JV, h = J.h, poner = J.poner, api = J.api, toast = J.toast, textoError = J.textoError;
  var v = document.querySelector("#v-estudio");
  if (!v) return;

  var ETAPAS = 8;   // el formato ICM (Fase 14) numera 01…08
  var ICONOS = { videos: "play", apps: "code" };
  var E = { esp: null, tope: 0, parte: 4194304, trabajos: {}, proy: {}, sub: {}, abierto: {}, zonas: {}, firma: "", vista: { n: "inicio" }, mas: {}, mat: {}, sel: {} }, timer = 0, gen = 0;

  function el(tag, clase, texto) { return h(tag, { class: clase, text: texto }); }
  function mb(n) { return n >= 1048576 ? (n / 1048576).toFixed(n >= 104857600 ? 0 : 1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
  function url(tema, trabajo, nombre, bajar, proy) {
    return "/api/estudio/archivo?tema=" + encodeURIComponent(tema) + "&trabajo=" + encodeURIComponent(trabajo) + "&nombre=" + encodeURIComponent(nombre) + (proy ? "&proyecto=" + encodeURIComponent(proy) : "") + (bajar ? "&bajar=1" : "");
  }
  function aChat(texto) { J.enviar(texto); if (location.hash !== "#chat") location.hash = "#chat"; }   // el pedido sale en el chat y la URL acompaña
  function post(ruta, cuerpo) { return api("/api/estudio/" + ruta, { method: "POST", body: cuerpo }); }
  function plural(n, uno, varios) { return n + " " + (n === 1 ? uno : varios); }
  function esp(tema) { return (E.esp || []).filter(function (e) { return e.tema === tema; })[0]; }
  function ir(vista) { E.vista = vista; pintar(); v.scrollTop = 0; }
  function ic(id) { return J.icono(id); }
  // Marco común de vista (app/vistas/lista.js): cabecera con H1 serif, acciones y estados cargando / error. El módulo carga después: import dinámico.
  function lt() { return (J.nucleo && J.nucleo.lista) || null; }
  function marco(titulo, subt) { return lt().marco(v, { titulo: titulo || "Estudio", sub: subt || "", clase: "estudio" }); }
  function voz(t) { return String(t || "").replace(/\bsu aprobación/g, "tu aprobación"); }   // el kit/server dice "su aprobación"; la interfaz va en voseo

  /* ---------- Carga ---------- */
  function cargar() {
    if (!lt()) { var g0 = gen; import("/vistas/lista.js").then(function () { if (g0 === gen) cargar(); }); return; }
    var g = ++gen;
    if (!E.esp) marco("Estudio", "Elegí qué querés hacer y mirá acá cómo va.").cargando(3);   // primera carga: esqueleto, no en blanco
    api("/api/estudio").then(function (d) {
      if (g !== gen) return;
      E.esp = d.especialidades; E.tope = d.tope; E.parte = d.parte;
      return Promise.all(E.esp.map(function (e) {
        return api("/api/estudio/trabajos?tema=" + encodeURIComponent(e.tema)).then(function (r) { E.trabajos[e.tema] = r.trabajos; }).catch(function () { E.trabajos[e.tema] = E.trabajos[e.tema] || []; })
          .then(function () {   // proyectos con etapas (kit con contrato): cada uno con lo que hay para mirar
            return api("/api/estudio/proyectos?tema=" + encodeURIComponent(e.tema)).then(function (r) {
              return Promise.all((r.proyectos || []).map(function (p) {
                return api("/api/estudio/trabajos?tema=" + encodeURIComponent(e.tema) + "&proyecto=" + encodeURIComponent(p.proyecto)).then(function (x) { p.trabajos = x.trabajos; }, function () { p.trabajos = []; }).then(function () { return p; });
              }));
            }).then(function (ps) { E.proy[e.tema] = ps; }, function () { E.proy[e.tema] = E.proy[e.tema] || []; });
          });
      })).then(function () {
        if (g !== gen) return;
        var f = JSON.stringify([E.esp, E.trabajos, E.proy]);
        if (f !== E.firma || !v.firstChild) { E.firma = f; pintar(); }
        var ocupado = Object.keys(E.trabajos).some(function (t) { return E.trabajos[t].some(function (x) { return /_en_curso$/.test(x.estado); }); });
        clearTimeout(timer);
        timer = setTimeout(function () { if (!v.hidden) cargar(); }, ocupado ? 5000 : 20000);
      });
    }).catch(function (e) {
      if (g !== gen) return;
      if (E.esp) { clearTimeout(timer); timer = setTimeout(function () { if (!v.hidden) cargar(); }, 20000); return; }   // ya hay datos: se sigue mostrando lo último y se reintenta solo
      marco("Estudio", "").error({ texto: textoError(e, "No se pudo cargar."), alAccion: cargar });
    });
  }
  function salir() { gen++; clearTimeout(timer); }

  /* ---------- Subida por partes con reanudación ---------- */
  function subir(e, proy, archivo, ui) {
    var k = e.tema + "/" + proy, s = E.sub[k] = { cancelar: false, id: null };
    ui.estado("Preparando…", 0);
    if (archivo.size > E.tope) { delete E.sub[k]; ui.fin("Pesa " + mb(archivo.size) + " y el tope es " + mb(E.tope) + "."); return; }
    post("subir/iniciar", { tema: e.tema, nombre: archivo.name, tam: archivo.size, proyecto: proy || undefined }).then(function (r) {
      s.id = r.id;
      var hechas = {}; r.recibidas.forEach(function (i) { hechas[i] = true; });
      var n = r.recibidas.length, i = 0;
      function sigue() {
        if (s.cancelar) return Promise.reject({ cancelado: true });
        while (i < r.total && hechas[i]) i++;
        if (i >= r.total) return Promise.resolve();
        var j = i++;
        return parte(j, 0).then(function () { n++; ui.estado("Subiendo " + Math.round(100 * n / r.total) + " % · " + mb(Math.min(n * r.parte, archivo.size)) + " de " + mb(archivo.size), n / r.total); return sigue(); });
      }
      function parte(j, intento) {
        var trozo = archivo.slice(j * r.parte, Math.min((j + 1) * r.parte, archivo.size));
        return api("/api/estudio/subir/parte?id=" + s.id + "&i=" + j, { method: "POST", body: trozo }).catch(function (er) {
          if (er && er.status && er.status < 500) throw er;       // un 4xx no se arregla reintentando
          if (intento >= 3 || s.cancelar) throw er;
          return new Promise(function (ok) { setTimeout(ok, 1500 * (intento + 1)); }).then(function () { return parte(j, intento + 1); });
        });
      }
      return sigue().then(function () { ui.estado("Armando el archivo…", 1); return post("subir/cerrar", { id: s.id }); });
    }).then(function (r) {
      delete E.sub[k]; ui.fin("Listo: " + r.nombre + " (" + mb(r.bytes) + ")."); toast("Material subido."); cargar();
    }).catch(function (er) {
      delete E.sub[k];
      if (er && er.cancelado) { if (s.id) post("subir/cancelar", { id: s.id }).catch(function () { }); ui.fin("Subida cancelada."); return; }
      ui.fin(er && er.status ? (er.texto || "No se pudo subir.") : "Se cortó la conexión. Elegí el mismo archivo otra vez y sigue donde quedó.");
    });
  }

  function zonaSubida(e, proy) {
    var k = e.tema + "/" + proy;
    if (E.zonas[k]) return E.zonas[k];   // el mismo nodo en cada repintado: no se pierde el avance de una subida en curso
    var info = el("p", "est-sub est-info", "");
    var barra = h("div", { class: "est-barra", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": "0", hidden: "" }, h("div", { class: "est-barra-int" }));
    var cancel = h("button", { class: "btn ghost", type: "button", hidden: "", text: "Cancelar", onclick: function () { if (E.sub[k]) E.sub[k].cancelar = true; } });
    var entrada = h("input", { type: "file", class: "est-archivo", accept: e.acepta.join(","), "aria-label": "Elegir material para " + e.titulo });
    var boton = h("button", { class: "btn est-subir", type: "button", onclick: function () {
      info.textContent = "Hasta " + mb(E.tope) + ". Se sube por partes: si se corta, elegí el mismo archivo y sigue donde quedó."; entrada.click();
    } }, ic("subir"), "Subir más material");
    var ui = {
      estado: function (txt, f) {
        info.textContent = txt; barra.hidden = false; cancel.hidden = false; boton.disabled = true;
        barra.firstChild.style.width = Math.round(100 * f) + "%"; barra.setAttribute("aria-valuenow", String(Math.round(100 * f)));
      },
      fin: function (txt) { info.textContent = txt; barra.hidden = true; cancel.hidden = true; boton.disabled = false; entrada.value = ""; }
    };
    entrada.addEventListener("change", function () { if (entrada.files && entrada.files[0]) subir(e, proy, entrada.files[0], ui); });
    return (E.zonas[k] = h("div", { class: "est-subida" }, h("div", { class: "est-fila" }, boton, cancel, entrada), info, barra));
  }

  /* ---------- Piezas chicas ---------- */
  function etapaNum(p) { var m = /^(\d+)/.exec(p.etapa || ""); return m ? parseInt(m[1], 10) : 0; }
  function etapaNombre(p) { return (p.etapa || "").replace(/^\d+_/, "").replace(/_/g, " "); }
  function puntos(p) {   // las etapas numeradas: hechas rellenas, la actual resaltada
    var n = etapaNum(p), total = Math.max(ETAPAS, n);
    var fila = h("div", { class: "est-puntos", role: "img", "aria-label": "Etapa " + n + " de " + total });
    for (var i = 1; i <= total; i++) fila.append(h("i", { class: i < n ? "hecha" : i === n ? "actual" : "" }));
    return fila;
  }
  function chipProy(p) {
    if (p.espera_aprobacion) return el("span", "est-chip est-espera", "Espera tu aprobación");
    if (p.estado === "error") return el("span", "est-chip est-error", "Falló");
    return null;
  }
  function esMaterial(t) { return t.estado === "subido"; }
  function enRevision(t) { return t.estado === "espera" && t.puede_aprobar; }

  /* ---------- Una entrega (lo que se revisa) ---------- */
  function aprobar(e, t, b, proy) {
    b.disabled = true;
    var previa = /^previa-/.test(t.id);   // la previa de un clip (kit clientes): el render final lo sigue Astra
    post("aprobar", { tema: e.tema, trabajo: t.id, proyecto: proy || undefined }).then(function () { toast(previa ? "Previa aprobada. Cuando estén todas, pídale a Astra que siga con los clips." : "Aprobado: se está armando el video."); cargar(); })
      .catch(function (er) { b.disabled = false; toast(textoError(er, "No se pudo aprobar.")); });
  }
  function vistaEntrega(e, t, proy) {   // el contenido grande: reproductor o la hoja a buen tamaño, ampliable al tocar
    var final = t.finales[0], hoja = t.hojas.length ? t.hojas[t.hojas.length - 1] : null;
    var cuerpo = [];
    if (t.aviso) cuerpo.push(el("div", "est-aviso", t.aviso));
    if (final) {
      cuerpo.push(h("video", { class: "est-video", controls: "", playsinline: "", preload: "none", poster: hoja ? url(e.tema, t.id, hoja, false, proy) : null, src: url(e.tema, t.id, final.nombre, false, proy) }));
      cuerpo.push(el("div", "est-sub", "Video " + final.formato + " · " + mb(final.bytes)));
    } else if (t.hojas.length) {
      cuerpo.push(h("div", { class: "est-hojas" }, t.hojas.map(function (n) {
        return h("img", { class: "est-hoja", src: url(e.tema, t.id, n, false, proy), alt: n.indexOf("final") >= 0 ? "Hoja del resultado" : "Hoja del material original", loading: "lazy", tabindex: "0", title: "Tocar para ampliar",
          onclick: function (ev) { ev.currentTarget.classList.toggle("grande"); } });
      })));
    }
    if (t.corte) cuerpo.push(h("pre", { class: "est-corte", hidden: "", text: t.corte }));
    return h("div", { class: "est-entrega", "data-estado": t.estado }, cuerpo);
  }
  function acciones(e, t, proy, host) {   // UNA fila: Aprobar (primaria), Pedir cambios (secundaria), ⋯ con Ver corte / Bajar
    var enCurso = /_en_curso$/.test(t.estado);
    var apr = t.puede_aprobar && !enCurso ? h("button", { class: "btn primary est-aprobar", type: "button", text: t.estado === "listo" ? "Aprobar de nuevo" : "Aprobar", onclick: function () { aprobar(e, t, apr, proy); } }) : null;
    var cambiar = h("button", { class: "btn est-cambiar", type: "button", text: "Pedir cambios", onclick: function () {
      aChat("Quiero cambiar el trabajo «" + t.id + "» de la especialidad «" + e.titulo + "»" + (proy ? " (proyecto " + proy + ")" : " (carpeta ~/videos/salida/" + t.id + ")") + ". Mirá la hoja y el corte y preguntame qué querés cambiar.");
    } });
    var items = [];
    if (t.corte) items.push(h("button", { type: "button", role: "menuitem", class: "est-item-corte", text: "Ver corte", onclick: function () {
      var pre = host.querySelector(".est-corte"); if (pre) pre.hidden = !pre.hidden; menu.hidden = true;
    } }));
    t.finales.forEach(function (f) { items.push(h("a", { role: "menuitem", class: "est-bajar", href: url(e.tema, t.id, f.nombre, true, proy), download: "" }, "Bajar video " + f.formato)); });
    t.hojas.forEach(function (n) { items.push(h("a", { role: "menuitem", href: url(e.tema, t.id, n, false, proy), target: "_blank", rel: "noopener" }, n.indexOf("final") >= 0 ? "Abrir hoja del resultado" : "Abrir hoja del original")); });
    var menu = h("div", { class: "est-menu", role: "menu", hidden: "" }, items);
    var mas = items.length ? h("button", { class: "btn ghost est-mas", type: "button", "aria-label": "Más acciones", "aria-haspopup": "menu", onclick: function () { menu.hidden = !menu.hidden; } }, "⋯") : null;
    return h("div", { class: "est-acciones" }, apr, cambiar, mas, menu);
  }

  /* ---------- Nivel 1: inicio ---------- */
  function esperan() {   // [{tema, proy}] lo que espera al dueño
    var out = [];
    (E.esp || []).forEach(function (e) {
      (E.proy[e.tema] || []).forEach(function (p) { if (p.espera_aprobacion) out.push({ tema: e.tema, proy: p.proyecto }); });
      (E.trabajos[e.tema] || []).forEach(function (t) { if (enRevision(t)) out.push({ tema: e.tema, proy: "" }); });
    });
    return out;
  }
  function empezar(e) {
    aChat("Quiero empezar algo nuevo con la especialidad «" + e.titulo + "». Cargá el kit (astra_especialidad " + e.tema + ") y haceme la primera pregunta, de a una y con tu recomendación.");
  }
  function tarjetaEsp(e) {
    var n = (E.proy[e.tema] || []).length;
    var esperando = (E.proy[e.tema] || []).filter(function (p) { return p.espera_aprobacion; }).length;
    return h("button", { class: "est-esp", type: "button", "data-tema": e.tema, onclick: function () { ir({ n: "esp", tema: e.tema }); } },
      h("span", { class: "est-icono" }, ic(ICONOS[e.tema] || "lapiz")),
      h("span", { class: "est-esp-txt" },
        el("span", "est-h2", e.titulo),
        e.para_que ? el("span", "est-linea", e.para_que) : null,
        h("span", { class: "est-meta" }, el("span", "est-chip est-" + e.estado, e.estado === "probada" ? "Probada" : "Borrador"),
          el("span", "est-faint", n ? plural(n, "proyecto", "proyectos") : "Sin proyectos"),
          esperando ? el("span", "est-punto", "") : null)));
  }
  function inicio() {
    var w = esperan();
    var franja = w.length ? h("button", { class: "est-franja", type: "button", onclick: function () { ir(w.length === 1 ? { n: "proy", tema: w[0].tema, proy: w[0].proy } : { n: "esp", tema: w[0].tema }); } },
      el("span", "est-punto", ""), el("span", "est-grow", "Te esperan " + w.length), el("span", "est-faint", "Ver"), ic("chev")) : null;
    return [franja,
      h("div", { class: "est-grid" }, (E.esp || []).map(tarjetaEsp),
        h("button", { class: "est-esp est-otra", type: "button", onclick: function () { aChat("Quiero hacer algo que no está en las especialidades. Usá el método general (astra_metodo) y haceme la primera pregunta."); } },
          h("span", { class: "est-icono" }, ic("plus")), h("span", { class: "est-esp-txt" }, el("span", "est-h2", "Otra cosa"), el("span", "est-linea", "Astra te pregunta de a una cosa y recién ahí investiga."))))];
  }

  /* ---------- Nivel 2: una especialidad ---------- */
  function atras(texto, vista) { return h("button", { class: "est-atras", type: "button", onclick: function () { ir(vista); } }, ic("izq"), texto); }
  function pagEspecialidad(e) {
    var ps = E.proy[e.tema] || [], sueltos = E.trabajos[e.tema] || [];
    var masAbierto = !!E.mas[e.tema];
    var detalle = h("div", { class: "est-detalle", hidden: masAbierto ? null : "" }, e.para_que ? el("p", "est-txt", e.para_que) : null,
      e.piezas.length ? h("ul", { class: "est-piezas" }, e.piezas.map(function (p) { return h("li", {}, el("span", "est-pieza", p.id.split("/")[1].replace(/-/g, " ")), p.texto ? " · " + p.texto : ""); })) : null);
    var filas = ps.map(function (p) {
      return h("button", { class: "est-fila-proy", type: "button", "data-proyecto": p.proyecto, onclick: function () { ir({ n: "proy", tema: e.tema, proy: p.proyecto }); } },
        h("span", { class: "est-grow" }, el("span", "est-t", p.proyecto), el("span", "est-sub est-bloque", "Etapa " + etapaNum(p) + " · " + etapaNombre(p)), puntos(p)), chipProy(p), ic("chev"));
    });
    if (sueltos.length || e.flujo) {
      var espSueltos = sueltos.filter(enRevision).length;
      filas.push(h("button", { class: "est-fila-proy est-sueltos", type: "button", "data-proyecto": "", onclick: function () { ir({ n: "proy", tema: e.tema, proy: "" }); } },
        h("span", { class: "est-grow" }, el("span", "est-t", "Sin proyecto"), el("span", "est-sub est-bloque", sueltos.length ? plural(sueltos.length, "archivo", "archivos") + " sueltos" : "Material y videos sueltos")),
        espSueltos ? el("span", "est-chip est-espera", "Espera tu aprobación") : null, ic("chev")));
    }
    return [
      h("div", { class: "est-fila" }, h("button", { class: "btn primary est-empezar", type: "button", text: "Empezar algo nuevo", onclick: function () { empezar(e); } }),
        h("button", { class: "btn ghost est-mas-btn", type: "button", "aria-expanded": masAbierto ? "true" : "false", text: masAbierto ? "Menos" : "Más", onclick: function (ev) {
          E.mas[e.tema] = detalle.hidden; detalle.hidden = !detalle.hidden; ev.currentTarget.textContent = detalle.hidden ? "Más" : "Menos"; ev.currentTarget.setAttribute("aria-expanded", detalle.hidden ? "false" : "true");
        } })),
      detalle,
      filas.length ? [el("h3", "est-h3", "Proyectos"), h("div", { class: "est-filas" }, filas)]
        : h("div", { class: "est-vacio" }, el("p", "est-txt", "Todavía no hay proyectos en " + e.titulo + "."), el("p", "est-sub", "Cuando empiece uno, aparece acá con sus etapas."))];
  }

  /* ---------- Nivel 3: un proyecto ---------- */
  function lineaTiempo(p) {
    var n = etapaNum(p), total = Math.max(ETAPAS, n);
    var fila = h("ol", { class: "est-etapas", "aria-label": "Etapas" });
    for (var i = 1; i <= total; i++) fila.append(h("li", { class: i < n ? "hecha" : i === n ? "actual" : "", "aria-current": i === n ? "step" : null }, h("i", {})));
    return h("div", { class: "est-linea-tiempo" }, fila, el("span", "est-etapa-nombre", "Etapa " + n + " de " + total + " · " + etapaNombre(p)));
  }
  function material(e, proy, lista) {
    var abierto = !!E.mat[e.tema + "/" + proy];
    var cuerpo = h("div", { class: "est-material-cuerpo", hidden: abierto ? null : "" },
      lista.length ? h("div", { class: "est-mat-grilla" }, lista.map(function (t) {
        return h("span", { class: "est-mat-item", title: t.nombre }, ic(/\.(jpe?g|png|webp|gif)$/i.test(t.nombre) ? "img" : "play"), el("span", "est-mat-nombre", t.nombre));
      })) : el("p", "est-sub", "Todavía no subiste material."),
      zonaSubida(e, proy));
    var cab = h("button", { class: "est-material-cab", type: "button", "aria-expanded": abierto ? "true" : "false", onclick: function (ev) {
      cuerpo.hidden = !cuerpo.hidden; E.mat[e.tema + "/" + proy] = !cuerpo.hidden; ev.currentTarget.setAttribute("aria-expanded", cuerpo.hidden ? "false" : "true"); ev.currentTarget.classList.toggle("abierto", !cuerpo.hidden);
    } }, el("span", "est-grow", "Material: " + plural(lista.length, "archivo", "archivos")), ic("chev"));
    if (abierto) cab.classList.add("abierto");
    return h("div", { class: "est-material" }, cab, cuerpo);
  }
  function pagProyecto(e, vs) {
    var p = vs.proy ? (E.proy[e.tema] || []).filter(function (x) { return x.proyecto === vs.proy; })[0] : null;
    var trabajos = vs.proy ? (p ? p.trabajos || [] : []) : (E.trabajos[e.tema] || []);
    var mat = trabajos.filter(esMaterial), entregas = trabajos.filter(function (t) { return !esMaterial(t); });
    var clave = e.tema + "/" + vs.proy, sel = Math.min(E.sel[clave] || 0, Math.max(0, entregas.length - 1)), activa = entregas[sel];
    var cuerpo;
    if (!entregas.length) {
      cuerpo = h("div", { class: "est-vacio" }, el("p", "est-txt", "Todavía no hay nada para revisar."), el("p", "est-sub", mat.length ? "Astra prepara la primera entrega con el material que subió." : "Subí material y Astra prepara la primera entrega."));
    } else {   // pestañas (si hay varias) y la entrega elegida grande, con UNA fila de acciones
      var host = h("div", { class: "est-activa", "data-id": activa.id });
      host.append(h("div", { class: "est-cab" }, h("div", { class: "est-grow" }, el("div", "est-t", activa.nombre), activa.resumen ? el("div", "est-sub", activa.resumen) : null),
        el("span", "est-chip est-" + (/_en_curso$/.test(activa.estado) ? "corre" : activa.estado), voz(activa.texto))), vistaEntrega(e, activa, vs.proy), acciones(e, activa, vs.proy, host));
      cuerpo = [entregas.length > 1 ? h("div", { class: "est-tabs", role: "tablist" }, entregas.map(function (t, i) {
        return h("button", { class: "est-tab", type: "button", role: "tab", "aria-selected": i === sel ? "true" : "false", text: t.nombre, onclick: function () { E.sel[clave] = i; pintar(); } });
      })) : null, host];
    }
    return [p ? lineaTiempo(p) : null, cuerpo, material(e, vs.proy, mat)];
  }

  function pintar() {
    var vs = E.vista, e = vs.tema ? esp(vs.tema) : null, contenido, titulo, subt = "", acc = null, volver = null;
    if (!E.esp) return;
    if (vs.n !== "inicio" && !e) { E.vista = vs = { n: "inicio" }; }
    if (vs.n === "proy") {
      var p = vs.proy ? (E.proy[e.tema] || []).filter(function (x) { return x.proyecto === vs.proy; })[0] : null;
      contenido = pagProyecto(e, vs); titulo = vs.proy || "Sin proyecto";
      subt = p ? "Etapa " + etapaNum(p) + " · " + etapaNombre(p) : "Material y videos que no son de un proyecto";
      acc = p ? chipProy(p) : null; volver = atras(e.titulo, { n: "esp", tema: e.tema });
    } else if (vs.n === "esp") {
      contenido = pagEspecialidad(e); titulo = e.titulo; acc = el("span", "est-chip est-" + e.estado, e.estado === "probada" ? "Probada" : "Borrador"); volver = atras("Estudio", { n: "inicio" });
    } else { contenido = inicio(); titulo = "Estudio"; subt = "Elegí qué querés hacer y mirá acá cómo va."; }
    var m = marco(titulo, subt), t = m.cab.querySelector(".lt-titulo");
    if (t) t.classList.add("est-h1");
    [].forEach.call(m.nodo.querySelectorAll(":scope > .est-atras"), function (n) { n.remove(); });
    if (volver) m.nodo.insertBefore(volver, m.cab);
    m.acciones(acc ? h("span", { class: "est-cab est-cab-chip" }, acc) : null);
    m.contenido(h("div", { class: "est-cuerpo est-n-" + vs.n }, contenido));
  }

  // abrir(tema): la página de esa especialidad (lo usa la ficha de un proyecto desde sus estudios); firma vacía fuerza el repintado
  function abrir(tema) { E.vista = { n: "esp", tema: tema }; E.firma = ""; location.hash = "#estudio"; }
  window.JVEstudio = { cargar: cargar, salir: salir, abrir: abrir };
  // estudio.js carga después de que app.js resolvió la ruta: si la vista ya quedó elegida (recarga en #estudio), su cargar() no llegó (igual que fichas.js y programadas.js)
  var vEst = document.getElementById("v-estudio");
  if (vEst && !vEst.hidden) cargar();
})();
