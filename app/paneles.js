/* app/paneles.js: paneles laterales arrastrables, retraíbles y expandibles (estilo Claude).
   Sin dependencias ni build. Expone window.JVPaneles.
   - JVPaneles.separador({panel, lado, min, max, clave, variable, ariaLabel, alCambiar})
     crea el separador [data-panel] sobre el borde del panel y lo hace arrastrable con
     pointer events + setPointerCapture y teclado (flechas ±16, Shift ±64, Home/End, Enter/doble clic).
   - El riel se arma solo al cargar si hay #nav y estamos en PC (>= 820 px).
   El ancho se guarda en localStorage (clave) y se restaura al cargar (sin salto).
   Todo lo dinámico va por style.setProperty y clases (CSP: sin style="" ni on*=""). */
(function () {
  "use strict";

  var app = document.getElementById("app");
  if (!app) return;

  // data-panel del separador: se toma del atributo del panel si lo tiene; si no, se deriva de la clave
  // de localStorage quitando el prefijo "jv_ancho_" (jv_ancho_riel -> riel, jv_ancho_detalles -> detalles).
  function dataPanelOf(panel, clave) {
    var dp = panel.getAttribute("data-panel") || clave;
    if (dp.indexOf("jv_ancho_") === 0) dp = dp.replace(/^jv_ancho_/, "");
    return dp;
  }

  var JVPaneles = {
    separador: function (o) {
      var panel = o.panel;
      if (!panel) return;
      var lado = o.lado === "left" ? "left" : "right";
      var min = o.min || 200;
      var max = o.max || 420;
      var clave = o.clave || "jv_ancho";
      var variable = o.variable || "--ancho";
      var panelKey = dataPanelOf(panel, clave);

      var sep = document.createElement("div");
      sep.className = "pn-separador";
      sep.setAttribute("data-panel", panelKey);
      sep.setAttribute("role", "separator");
      sep.setAttribute("aria-orientation", "vertical");
      sep.setAttribute("tabindex", "0");
      sep.setAttribute("aria-label", o.ariaLabel || "Ancho del panel");
      panel.appendChild(sep);

      function anchoRenderizado() {
        var v = parseFloat(getComputedStyle(panel).width) || 0;
        return isFinite(v) ? v : NaN;
      }
      // anchoActual es la fuente de verdad para el teclado y el render (valor clampeado al [min,max]).
      var anchoActual = anchoRenderizado();
      // ultimoBruto guarda el valor sin clamp del arrastre en curso, para decidir el retraer del riel
      // por debajo de 120 px aunque el CSS se clampee al mínimo.
      var ultimoBruto = NaN;
      function setAria(n) {
        sep.setAttribute("aria-valuenow", Math.round(n));
        sep.setAttribute("aria-valuemin", Math.round(min));
        sep.setAttribute("aria-valuemax", Math.round(max));
      }
      function aplicar(n) {
        n = Math.min(max, Math.max(min, n));
        anchoActual = n;
        app.style.setProperty(variable, n + "px");
        try { localStorage.setItem(clave, String(Math.round(n))); } catch (_) {}
        setAria(n);
        if (typeof o.alCambiar === "function") o.alCambiar(n);
      }

      // Restaura el ancho guardado (antes del primer pintado: sin salto).
      var g = NaN;
      try { g = parseInt(localStorage.getItem(clave), 10); } catch (_) {}
      setAria(isFinite(g) ? g : anchoActual);
      if (isFinite(g)) aplicar(g);

      var arrastrando = false, inicioX = 0, inicioAncho = 0;

      function empezar(evt) {
        if (arrastrando) return;
        // Riel retraído: al agarrar el separador se expande (reusa el estado del botón #lado-mini).
        if (panelKey === "riel" && app.classList.contains("lado-mini")) {
          app.classList.remove("lado-mini");
          try { localStorage.ladoPC = "0"; } catch (_) {}
        }
        arrastrando = true;
        app.classList.add("arrastrando");
        inicioX = evt.clientX;
        inicioAncho = anchoActual;
        if (!isFinite(inicioAncho)) inicioAncho = (min + max) / 2;
        ultimoBruto = inicioAncho;
        sep.setPointerCapture(evt.pointerId);

        function mover(e) {
          var nx = lado === "left" ? inicioAncho - (e.clientX - inicioX) : inicioAncho + (e.clientX - inicioX);
          ultimoBruto = nx;
          aplicar(nx);
        }
        function terminar() {
          arrastrando = false;
          app.classList.remove("arrastrando");
          try { sep.releasePointerCapture(evt.pointerId); } catch (_) {}
          sep.removeEventListener("pointermove", mover);
          sep.removeEventListener("pointerup", terminar);
          sep.removeEventListener("pointercancel", terminar);
          if (panelKey === "riel") {
            if (isFinite(ultimoBruto) && ultimoBruto < 120) {   // por debajo de 120 px: retrae a íconos
              app.classList.add("lado-mini");
              try { localStorage.ladoPC = "1"; } catch (_) {}
            }
          }
        }
        sep.addEventListener("pointermove", mover);
        sep.addEventListener("pointerup", terminar);
        sep.addEventListener("pointercancel", terminar);
      }
      sep.addEventListener("pointerdown", empezar);

      // Teclado: flechas ±16 (Shift ±64), Home mínimo, End máximo, Enter alterna.
      sep.addEventListener("keydown", function (e) {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
          e.preventDefault();
          var paso = e.shiftKey ? 64 : 16, n, a = anchoActual;
          if (!isFinite(a)) a = (min + max) / 2;
          if (e.key === "ArrowRight") n = a + (lado === "left" ? -paso : paso);
          else if (e.key === "ArrowLeft") n = a + (lado === "left" ? paso : -paso);
          else if (e.key === "Home") n = min;
          else n = max;
          aplicar(n);
        } else if (e.key === "Enter") {
          e.preventDefault();
          alternar();
        }
      });

      function alternar() {
        if (panelKey !== "riel") return;
        if (app.classList.contains("lado-mini")) {
          app.classList.remove("lado-mini");
          try { localStorage.ladoPC = "0"; } catch (_) {}
          var g2 = NaN;
          try { g2 = parseInt(localStorage.getItem(clave), 10); } catch (_) {}
          aplicar(isFinite(g2) && g2 >= min ? g2 : min);
        } else {
          app.classList.add("lado-mini");
          try { localStorage.ladoPC = "1"; } catch (_) {}
        }
      }
      sep.addEventListener("dblclick", alternar);
    },

    init: function () {
      if (!app) return;
      var nav = document.getElementById("nav");
      if (!nav || nav.querySelector('[data-panel="riel"]')) return;
      if (!matchMedia("(min-width: 820px)").matches) return;
      JVPaneles.separador({
        panel: nav, lado: "right", min: 200, max: 420,
        clave: "jv_ancho_riel", variable: "--riel-ancho",
        ariaLabel: "Ancho del panel lateral",
      });
    }
  };

  window.JVPaneles = JVPaneles;
  JVPaneles.init();
})();
