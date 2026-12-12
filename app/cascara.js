/* Cáscara: lo que se mueve en el riel (PC) y en la barra flotante (celu). app.js sigue siendo el router: pone aria-current en la
   fila activa y aria-pressed en el modo; este módulo solo MIRA eso y coloca
     - la píldora que se desliza detrás de la fila activa del riel (una sola, con transform; no hay fondo por fila),
     - el grupo "Más" plegable del riel (se abre solo si la sección activa está adentro),
     - la píldora de la barra inferior del celu y el estado del botón "Más" (abre la hoja de secciones y sesiones),
     - el puntito de "Más" cuando hay avisos o informes sin ver y el grupo está plegado.
   Copiado del muestrario (js/cascara.js), adaptado a los ids de la app. Solo CSSOM y clases: nada inline. */
import { dur } from "./movimiento.js";

const $ = s => document.querySelector(s);
const nav = $("#nav"), filas = $("#riel-filas"), pildora = $("#riel-pildora"), bMas = $("#nav-mas"), cont = $("#nav-mas-cont");
const barra = $("#modo"), ind = $("#barra-pildora"), bMasCel = $("#modo-mas"), app = $("#app");

if (nav && filas && pildora && bMas && cont && barra && ind && bMasCel && app) {
  const PC = matchMedia("(min-width: 820px)");
  let grupoAbierto = false, pildoraVisible = false;
  const activa = () => nav.querySelector('button[data-go][aria-current="page"]');

  function punto() {
    const hay = ["badge", "badge-inf"].some(id => { const e = document.getElementById(id); return e && !e.hidden; });
    $("#mas-punto").hidden = !(hay && !grupoAbierto);
    $("#modo-mas-punto").hidden = !hay;
  }

  function pintar() {
    const f = activa(), enMas = !!f && cont.contains(f);
    /* riel: la píldora va detrás de la fila activa; si esa fila está en un grupo plegado no hay píldora y "Más" queda marcado */
    const sitio = PC.matches && f && f.offsetParent && (grupoAbierto || !enMas);
    if (sitio) {
      const y = f.getBoundingClientRect().top - filas.getBoundingClientRect().top;
      if (!pildoraVisible) { pildora.classList.add("nueva"); }
      pildora.style.height = f.offsetHeight + "px";
      pildora.style.transform = "translateY(" + Math.round(y) + "px)";
      if (!pildoraVisible) { void pildora.offsetWidth; pildora.classList.remove("nueva"); pildora.classList.add("visible"); pildoraVisible = true; }
    } else if (pildoraVisible) { pildora.classList.remove("visible"); pildoraVisible = false; }
    bMas.classList.toggle("activa", !!enMas && !grupoAbierto);
    /* barra del celu: la píldora sigue al modo apretado; en una sección de "Más" se marca ese botón */
    const m = barra.querySelector('button[data-modo][aria-pressed="true"]');
    if (m && barra.offsetWidth && m.offsetWidth) {
      ind.style.width = m.offsetWidth + "px";
      ind.style.transform = "translateX(" + m.offsetLeft + "px)";
      ind.classList.add("visible");
    } else ind.classList.remove("visible");
    bMasCel.classList.toggle("activa", !m && !!f);
  }

  function abrirGrupo(si) {
    grupoAbierto = si;
    cont.dataset.abierto = si ? "1" : "0";
    bMas.setAttribute("aria-expanded", String(si));
    bMas.classList.toggle("abierto", si);
    punto(); pintar();
    setTimeout(pintar, dur(3) + 40);   // el grupo se despliega: la fila activa llega a su lugar al terminar
  }
  function alCambiar() {
    const f = activa();
    if (f && cont.contains(f) && !grupoAbierto && PC.matches) { abrirGrupo(true); return; }
    pintar();
  }

  bMas.addEventListener("click", () => abrirGrupo(!grupoAbierto));
  bMasCel.addEventListener("click", () => { (app.classList.contains("ver-lado") ? $("#lado-velo") : $("#lado-abrir")).click(); });
  new MutationObserver(() => { const a = app.classList.contains("ver-lado"); bMasCel.setAttribute("aria-expanded", String(a)); bMasCel.classList.toggle("abierto", a); })
    .observe(app, { attributes: true, attributeFilter: ["class"] });
  new MutationObserver(alCambiar).observe(nav, { subtree: true, attributes: true, attributeFilter: ["aria-current", "hidden"] });
  new MutationObserver(pintar).observe(barra, { subtree: true, attributes: true, attributeFilter: ["aria-pressed", "hidden"] });
  for (const id of ["badge", "badge-inf"]) { const e = document.getElementById(id); if (e) new MutationObserver(punto).observe(e, { attributes: true, attributeFilter: ["hidden"] }); }
  const ro = new ResizeObserver(pintar); ro.observe(filas); ro.observe(barra);
  document.addEventListener("jv-vista", () => setTimeout(alCambiar, 0));
  window.addEventListener("resize", pintar);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(pintar);
  alCambiar(); punto();
}
