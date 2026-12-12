/* Rutas del picker: contrato puro (UMD) para testear con Node. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Rutas = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  // Una raíz de disco: "C:", "C:\", "C:/" y todo lo que cuelgue de ella ("C:\Datos").
  var RAIZ_DISCO = /^[A-Za-z]:([\\\/]|$)/;
  var UNIDAD_PELADA = /^[A-Za-z]:$/;

  function texto(x) { return x == null ? "" : String(x); }

  function esRaizDisco(c) { return RAIZ_DISCO.test(texto(c)); }

  function normalizarRaiz(c) {
    var s = texto(c);
    return UNIDAD_PELADA.test(s) ? s + "\\" : s;   // "C:" -> "C:\": la unidad siempre con su barra
  }

  function rutaHija(base, nombre, sep) {
    var n = texto(nombre);
    if (esRaizDisco(n)) return normalizarRaiz(n);   // el disco ya es una ruta: no se le pega la base
    var b = texto(base);
    if (!b) return n;                               // sin base no hay nada que concatenar (ni una barra suelta)
    return /[\\\/]$/.test(b) ? b + n : b + texto(sep == null ? "\\" : sep) + n;
  }
  return { esRaizDisco: esRaizDisco, normalizarRaiz: normalizarRaiz, rutaHija: rutaHija };
});
