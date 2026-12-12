/* Bloques de código con atajos (UI-PULIDO): "Copiar" en cada bloque, el lenguaje a la vista y, en los de terminal
   (bash/sh), "Correr" (lo corre con el `!` de Code). Tocar un `código en línea` de una charla lo copia. Lo usan code.js
   (charlas y herramientas) e informes.js. Sin innerHTML. */
(function () {
  "use strict";
  if (!window.JV) return;
  var J = window.JV, h = J.h;
  var SHELL = /^(bash|sh|shell|zsh|console|terminal|powershell|ps1|cmd)$/i;

  function copiar(texto, boton) {
    var hecho = function () {
      J.toast("Copiado");
      if (boton) { boton.classList.add("copiado"); setTimeout(function () { boton.classList.remove("copiado"); }, 1400); }
    };
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(texto).then(hecho, function () { aMano(texto) && hecho(); });
    if (aMano(texto)) hecho();
    return Promise.resolve();
  }
  function aMano(texto) {   // sin clipboard API (http o permiso negado): el textarea de siempre
    var t = h("textarea", { class: "oculto", "aria-hidden": "true" }); t.value = texto; document.body.append(t); t.select();
    var ok = false; try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
    t.remove();
    if (!ok) J.toast("No pude copiar: mantené apretado el texto.");
    return ok;
  }
  // Para un comando de terminal: lo que se copia o se corre es el comando, sin el "$ " de adelante.
  function limpio(texto, lenguaje) { return SHELL.test(lenguaje || "") ? texto.replace(/^\s*[$>]\s+/gm, "") : texto; }

  /* ---------- Resaltado de sintaxis (tokenizador chico, sin librería): devuelve nodos <span class="tk-…"> y texto ---------- */
  var KW = {
    js: "async await break case catch class const continue default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield true false null undefined",
    py: "and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield True False None self",
    sh: "if then else elif fi for while until do done case esac in function return exit export local source cd echo set unset",
    css: "important",
    json: "true false null"
  };
  var ALIAS = { javascript: "js", jsx: "js", mjs: "js", cjs: "js", ts: "js", tsx: "js", typescript: "js", node: "js", js: "js", python: "py", python3: "py", py: "py",
    bash: "sh", shell: "sh", zsh: "sh", console: "sh", terminal: "sh", sh: "sh", json: "json", jsonc: "json", css: "css", scss: "css", html: "html", xml: "html", svg: "html", vue: "html" };
  var STR_DQ = '"(?:[^"\\\\\\n]|\\\\.)*"?', STR_SQ = "'(?:[^'\\\\\\n]|\\\\.)*'?", NUM = "\\b\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?\\b";
  var REGLAS = {   // [clase, fuente] en orden de prioridad; "id" (identificador) se clasifica aparte
    js: [["nota", "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)"], ["cadena", STR_DQ + "|" + STR_SQ + "|`(?:[^`\\\\]|\\\\[\\s\\S])*`?"], ["numero", NUM], ["id", "[A-Za-z_$][\\w$]*"]],
    py: [["nota", "#[^\\n]*"], ["cadena", "\"\"\"[\\s\\S]*?(?:\"\"\"|$)|'''[\\s\\S]*?(?:'''|$)|" + STR_DQ + "|" + STR_SQ], ["numero", NUM], ["id", "[A-Za-z_]\\w*"]],
    sh: [["nota", "(?:^|\\s)#[^\\n]*"], ["cadena", STR_DQ + "|" + STR_SQ], ["clave", "\\$\\{?[A-Za-z_]\\w*\\}?|\\$[0-9?@#]"], ["numero", NUM], ["id", "[A-Za-z_][\\w-]*"]],
    json: [["cadena", STR_DQ], ["numero", "-?" + NUM], ["id", "[A-Za-z]+"]],
    css: [["nota", "\\/\\*[\\s\\S]*?(?:\\*\\/|$)"], ["cadena", STR_DQ + "|" + STR_SQ], ["numero", "#[0-9a-f]{3,8}\\b|\\b\\d+(?:\\.\\d+)?(?:px|rem|em|%|s|ms|vh|vw|deg)?"], ["clave", "--[\\w-]+|[.#][A-Za-z_][\\w-]*|@[\\w-]+"], ["id", "[A-Za-z-]+"]],
    html: [["nota", "<!--[\\s\\S]*?(?:-->|$)"], ["clave", "<\\/?[A-Za-z][\\w:-]*|\\/?>"], ["cadena", STR_DQ + "|" + STR_SQ], ["id", "[A-Za-z_:][\\w:-]*(?==)"]]
  };
  var COMPILADO = {};
  function compilar(l) {
    if (COMPILADO[l]) return COMPILADO[l];
    var reglas = REGLAS[l], kw = {};
    (KW[l] || "").split(" ").forEach(function (k) { if (k) kw[k] = 1; });
    COMPILADO[l] = { re: new RegExp(reglas.map(function (r) { return "(" + r[1] + ")"; }).join("|"), "gm" + (l === "css" || l === "html" ? "i" : "")), clases: reglas.map(function (r) { return r[0]; }), kw: kw };
    return COMPILADO[l];
  }
  var TOPE_RESALTADO = 30000;   // un texto gigante no se tokeniza: se muestra liso
  // texto + lenguaje (o nombre de archivo) -> array de nodos; sin lenguaje conocido, el texto solo
  function resaltar(texto, lenguaje) {
    texto = String(texto == null ? "" : texto);
    var l = ALIAS[String(lenguaje || "").toLowerCase().replace(/^.*\./, "")];
    if (!l || texto.length > TOPE_RESALTADO) return [document.createTextNode(texto)];
    var c = compilar(l), out = [], i = 0, m, re = c.re;
    re.lastIndex = 0;
    while ((m = re.exec(texto))) {
      if (!m[0]) { re.lastIndex++; continue; }
      var k = 1; while (k < m.length && m[k] == null) k++;
      var cls = c.clases[k - 1], fin = re.lastIndex, ini = m.index, tx = m[0];
      if (cls === "nota" && l === "sh" && /^\s/.test(tx)) { ini += tx.length - tx.replace(/^\s+/, "").length; tx = texto.slice(ini, fin); }   // el espacio de antes del # no se pinta
      if (cls === "id") {
        if (c.kw[tx]) cls = "clave";
        else if (l === "css") cls = texto.charAt(fin) === ":" ? "funcion" : null;
        else if (l === "html") cls = "funcion";
        else if (l === "json") cls = null;
        else cls = texto.charAt(fin) === "(" ? "funcion" : null;
      }
      if (l === "json" && cls === "cadena") { var j = fin; while (texto.charAt(j) === " ") j++; if (texto.charAt(j) === ":") cls = "funcion"; }   // la clave
      if (!cls) continue;
      if (ini > i) out.push(document.createTextNode(texto.slice(i, ini)));
      out.push(h("span", { class: "tk-" + cls, text: tx }));
      i = fin;
    }
    if (i < texto.length) out.push(document.createTextNode(texto.slice(i)));
    return out;
  }

  // "Correr" en dos toques (el primero arma, el segundo corre) y vuelve a estar listo cuando termina.
  function botonCorrer(fn) {
    var b = h("button", { class: "cb-b cb-correr", type: "button", title: "Correr en la carpeta de la sesión (como con !)" }, J.icono("reproducir"), h("span", { text: "Correr" })), t = 0;
    b.addEventListener("click", function (e) {
      e.stopPropagation();
      if (!b.classList.contains("armado")) {
        b.classList.add("armado"); b.lastChild.textContent = "¿Correr?";
        t = setTimeout(function () { b.classList.remove("armado"); b.lastChild.textContent = "Correr"; }, 3000);
        return;
      }
      clearTimeout(t); b.classList.remove("armado"); b.lastChild.textContent = "Corriendo…"; b.disabled = true;
      Promise.resolve(fn()).catch(function () { }).then(function () { b.disabled = false; b.lastChild.textContent = "Correr"; });
    });
    return b;
  }
  // opts: {correr: fn(texto) | null} — "Correr" solo para bloques de terminal y si hay dónde correrlo.
  function bloque(texto, lenguaje, opts) {
    opts = opts || {};
    var lang = String(lenguaje || "").trim().split(/\s+/)[0], shell = SHELL.test(lang) && !/^(powershell|ps1|cmd)$/i.test(lang);
    var bCopiar = h("button", { class: "cb-b", type: "button", "aria-label": "Copiar el código", title: "Copiar" }, J.icono("copy"), h("span", { text: "Copiar" }));
    bCopiar.addEventListener("click", function (e) { e.stopPropagation(); copiar(limpio(texto, lang), bCopiar); });
    var acciones = [bCopiar];
    if (shell && opts.correr) acciones.unshift(botonCorrer(function () { return opts.correr(limpio(texto, lang)); }));
    return h("div", { class: "cb" + (shell ? " cb-shell" : "") },
      h("div", { class: "cb-cab" }, h("span", { class: "cb-lang", text: lang || "código" }), h("span", { class: "cb-acc" }, acciones)),
      h("pre", null, h("code", null, resaltar(texto, lang))));
  }

  // tocar un `código en línea` de una charla (o de un informe) lo copia
  document.addEventListener("click", function (e) {
    var c = e.target.closest && e.target.closest(".cd-md code, .inf-texto code");
    if (!c || c.closest("pre") || window.getSelection().toString()) return;
    copiar(c.textContent);
    c.classList.add("copiado"); setTimeout(function () { c.classList.remove("copiado"); }, 900);
  });

  window.JVCodigo = { copiar: copiar, bloque: bloque, resaltar: resaltar, esShell: function (l) { return SHELL.test(l || ""); } };
})();
