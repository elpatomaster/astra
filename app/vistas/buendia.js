/* Vista buendia: el informe de la mañana con el orbe grande.
   Extraída de app.js (Fase 1.3) sin reescribir: mismos nombres internos. Lo compartido del núcleo viene de JV.nucleo;
   lo de otras vistas se pide por delegadores (se resuelven al llamar, así el orden de carga entre módulos no importa). */
import { marco, vacioNodo } from "./lista.js";

var JV = window.JV, NU = JV.nucleo;
// del núcleo
var $ = NU.$, S = NU.S, api = NU.api, boton = NU.boton, h = NU.h, icono = NU.icono, narraEstado = NU.narraEstado, poner = NU.poner;
var textoError = NU.textoError, toast = NU.toast;
// de otras vistas (delegadores)
function enviar() { return NU.enviar.apply(null, arguments); }
function narrar() { return NU.narrar.apply(null, arguments); }

/* ---------- Buen día: el informe de la mañana con el orbe grande, el subtítulo y las noticias citadas ---------- */
var BD = { inf: null, boton: null };
function seccionDe(secs, trozo) {   // en qué párrafo cae el trozo que suena (la voz se narra entera: así sale de la caché)
  var normal = function (s) { return String(s || "").replace(/\s+/g, " ").trim(); }, t = normal(trozo).slice(0, 40);
  for (var k = 0; k < secs.length; k++) if (normal(secs[k].voz).indexOf(t) >= 0) return k;
  return -1;
}
function bdQuieto() {   // lo que dice el subtítulo mientras no suena: cuántas noticias y cuánto dura (~150 palabras por minuto)
  var n = BD.inf.noticias.length, min = Math.max(1, Math.round(BD.inf.voz.split(/\s+/).length / 150));
  return n + (n === 1 ? " noticia" : " noticias") + (min === 1 ? ", un minuto." : ", unos " + min + " minutos.");
}
function bdTrozo(i, trozo) {
  var v = $("#v-buendia"), sub = v.querySelector(".bd-sub");
  if (!sub || !BD.inf) return;
  var k = i < 0 ? -1 : seccionDe(BD.inf.secciones, trozo), citas = k >= 0 ? BD.inf.secciones[k].citas : [], primera = null;
  sub.textContent = i < 0 ? bdQuieto() : trozo;
  sub.classList.toggle("quieto", i < 0);
  v.querySelectorAll(".bd-card").forEach(function (c) {
    var activa = citas.indexOf(+c.dataset.id) >= 0;
    c.classList.toggle("activa", activa);
    if (activa && !primera) primera = c;
  });
  if (primera) primera.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
function tarjetaNoticia(n) {
  return h("a", { class: "bd-card", href: n.url, target: "_blank", rel: "noopener", "data-id": n.id },
    n.imagen ? h("img", { onerror: function (e) { var img = e.currentTarget; if (img.dataset.failed) return; img.dataset.failed = "1"; img.replaceWith(h("span", { class: "bd-sin-foto" }, icono("book"))); }, src: n.imagen, alt: "", loading: "lazy" }) : h("span", { class: "bd-sin-foto" }, icono("book")),
    h("span", { class: "bd-card-t" }, h("small", { text: n.fuente }), h("span", { text: n.titulo })));
}
var bdEspera = null;   // el sondeo de "Pedir el buen día": se corta al salir o cuando llega
function bdPreparando(m, texto) {
  m.sub("");
  m.poner("cargando", vacioNodo("cargando", { titulo: "Preparando su buen día", texto: texto || "Estoy juntando las noticias de hoy. Tarda unos segundos." }));
}
function pintarBuenDia(narrarlo) {
  var v = $("#v-buendia"), m = marco(v, { titulo: "Buen día", clase: "buendia" });
  if (BD.boton && BD.boton.isConnected && narraEstado.boton === BD.boton) return;   // está sonando: no se rearma (cortaría la voz)
  var orbe = function () { var o = window.JVOrbe.crear({ tam: 96 }); o.id = "bd-orbe"; o.classList.add("bd-orbe"); return o; };
  clearTimeout(bdEspera);
  if (m.cuerpo.dataset.estado !== "listo") bdPreparando(m, "Buscando el informe de hoy.");
  function pedir() {   // sin informe todavía: se le pide a Astra y se espera a que aparezca (hasta ~1 minuto)
    enviar("buen día");
    bdPreparando(m);
    var n = 0;
    (function sondear() {
      bdEspera = setTimeout(function () {
        if (S.vista !== "buendia") return;
        api("/api/informe/hoy").then(function (r) {
          if (r.informe) { pintarBuenDia(false); return; }
          if (++n < 15) sondear();
          else m.vacio({ titulo: "Tarda más de lo esperado", texto: "El informe de hoy todavía no está. Puede volver a pedirlo.", accion: "Pedir otra vez", alAccion: pedir });
        }).catch(function () { if (++n < 15) sondear(); });
      }, 4000);
    })();
  }
  api("/api/informe/hoy").then(function (r) {
    BD.inf = r.informe;
    if (!BD.inf) {
      m.sub("");
      m.vacio({ titulo: "Todavía no está el informe de hoy", texto: "Puede pedirle a Astra que lo prepare ahora.", accion: "Pedir el buen día", alAccion: pedir });
      return;
    }
    BD.boton = boton("Escuchar", "primary", function () { narrar(BD.inf.voz, BD.boton, bdTrozo); });
    m.sub(new Date(BD.inf.fecha + "T12:00:00").toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" }));
    m.contenido(h("div", { class: "bd" },
      h("div", { class: "bd-hero" }, orbe(),
        h("p", { class: "bd-sub quieto", "aria-live": "polite", text: bdQuieto() }),
        h("div", { class: "bd-ctrl" }, BD.boton, boton("Ir al chat", "ghost", function () { location.hash = "#chat"; }))),
      h("div", { class: "bd-cards" }, BD.inf.noticias.map(tarjetaNoticia))));
    if (narrarlo) {
      BD.boton.click();
      setTimeout(function () { if (narraEstado.boton !== BD.boton) BD.boton.classList.add("pide-toque"); }, 800);   // sin gesto puede no sonar
    }
  }).catch(function (e) {
    m.sub("");
    m.error({ texto: textoError(e, "No se pudo cargar el informe."), alAccion: function () { pintarBuenDia(narrarlo); } });
  });
}

// lo que usan el núcleo y otras vistas
Object.assign(NU, {
  pintarBuenDia: pintarBuenDia
});
JV.vistas.registrar({
  id: "buendia", titulo: "Buen día",
  montar: function (raiz, ctx) { pintarBuenDia(S.bdNarrar); S.bdNarrar = false; },
  desmontar: function () { clearTimeout(bdEspera); }
});
