/* Puente al h() de la app (app.js:28, window.JV): no se duplica. Los módulos de comp/ se cargan con <script type="module"> DESPUÉS de app.js.
   Solo cuando se prueban solos (app_dev/piezas.html) piezas.js instala un JV mínimo. */
export const h = (...a) => window.JV.h(...a);
export const icono = (id, clase) => { const s = window.JV.icono(id); if (clase) s.setAttribute("class", "i " + clase); return s; };
export const limitar = (v, a, b) => v < a ? a : v > b ? b : v;
