/* Service worker de Astra: cache de la cáscara de la app (para abrir sin red) y notificaciones push.
   Nunca toca /api/* ni /term/*: el chat, el panel, los avisos y la terminal siempre van a la red. */
const VERSION = "astra-v346";
const CASCARA = ["/", "/tokens.css", "/css/base.css", "/css/cascara.css", "/css/pantallas/entrada.css", "/css/componentes.css", "/css/cascara-barra.css", "/css/pantallas/chat.css", "/css/componentes-listas.css", "/css/componentes-orbe.css", "/css/pantallas/chat-acciones.css", "/css/pantallas/terminal.css", "/css/pantallas/code.css", "/css/pantallas/proyectos.css", "/css/pantallas/mapa.css", "/css/pantallas/chat-pie.css", "/css/pantallas/buendia.css", "/css/pantallas/informes.css", "/css/pantallas/dictado.css", "/css/cascara-pulido.css", "/css/pantallas/paleta.css", "/css/pantallas/mostrar.css", "/css/pantallas/detalles.css", "/css/pantallas/archivos.css", "/css/componentes-codigo.css", "/css/pantallas/memoria.css", "/css/pantallas/encargos.css", "/css/pantallas/camara.css", "/css/pantallas/proyectos-detalle.css", "/css/componentes-sistema.css", "/css/pantallas/orbe-vivo.css", "/css/pantallas/tablero2.css", "/css/pantallas/orbe-vivo-2.css", "/css/cascara-vidrio.css", "/css/cascara-riel.css", "/css/pantallas/listas.css", "/css/pantallas/hoy.css", "/css/pantallas/cuentas.css", "/css/transiciones.css", "/css/globo.css", "/luz.js", "/globo.js", "/sonido.js", "/fondo.js", "/cascara.js", "/app.js", "/code.js", "/camara.js", "/mapa.js", "/tablero2.js", "/md.js", "/informes.js", "/rutas.js", "/manifest.json", "/icons/icon-192.png", "/icons/icon-512.png",
  "/fonts/geist-latin.woff2", "/fonts/geist-mono-latin.woff2", "/fonts/instrument-serif-latin.woff2", "/actualizar.js", "/dictado.js", "/conversa.js", "/memoria.js", "/encargos.js", "/orbe.js", "/escena.js", "/paleta.js", "/orbe_vivo.js", "/codigo.js", "/mostrar.js", "/paneles.js", "/detalles.js", "/archivos.js", "/proyectos.js", "/fichas.js", "/fichas.css", "/programadas.js", "/programadas.css", "/estudio.js", "/estudio.css", "/vistas/voz.js", "/vistas/reproductor.js", "/vistas/chat.js", "/vistas/buendia.js", "/vistas/avisos.js", "/vistas/panel.js", "/vistas/ajustes.js", "/vistas/terminal.js", "/vistas/cuentas.js", "/vistas/hoy.js", "/vistas/lista.js", "/orbe_grande.js", "/movimiento.js", "/vida/vida.js", "/vida/escenas/horizonte.js", "/vida/escenas/senal.js", "/vida/escenas/bruma.js", "/comp/dom.js", "/comp/componentes.js", "/comp/estado-vista.js", "/comp/componentes.css",
  "/icons/badge-96.png", "/icons/aviso-permiso.png", "/icons/aviso-listo.png", "/icons/aviso-error.png", "/icons/aviso-necesita.png"];

self.addEventListener("install", (e) => {
  // La cáscara se pide a la red (cache:"reload", sin la cache HTTP) y se guarda de a uno:
  // si algún archivo falla, la instalación falla y no queda un archivo viejo en la caché nueva.
  e.waitUntil(
    caches.open(VERSION).then((c) =>
      Promise.all(CASCARA.map((url) =>
        fetch(url, { cache: "reload" }).then((r) => {
          if (!r.ok) throw new Error("cáscara " + url + ": " + r.status);
          return r;
        })
      )).then((rs) => Promise.all(rs.map((r, i) => c.put(CASCARA[i], r))))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/term/")) return;

  if (req.mode === "navigate") {
    // Con red, la página fresca (también cuando viene de "compartir" con ?title=...). Sin red, la guardada.
    e.respondWith(
      fetch(req).then((r) => {
        if (r.ok && !url.search) caches.open(VERSION).then((c) => c.put("/", r.clone()));
        return r;
      }).catch(() => caches.match("/", { ignoreSearch: true }))
    );
    return;
  }

  // Estáticos: sale lo guardado y se actualiza de fondo para la próxima vez.
  e.respondWith(
    caches.open(VERSION).then((c) =>
      c.match(req).then((guardado) => {
        const red = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; });
        if (guardado) { red.catch(() => {}); return guardado; }
        return red;
      })
    )
  );
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { texto: e.data ? e.data.text() : "" }; }
  const titulo = d.titulo || "Astra";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ws) => {
      // la app abierta ya lo muestra en el chat; de Code, "te necesita" sale igual (d.siempre)
      if (!d.siempre && ws.some((w) => w.visibilityState === "visible")) return;
      // UI-PULIDO: el ícono grande es el punto de Astra del color del estado (ámbar pide permiso, verde terminó, rojo
      // error, azul te necesita); el badge sigue siendo el disco. Una por sesión (tag), con la hora del evento.
      const ICONO = { permiso: "aviso-permiso", pregunta: "aviso-necesita", termino: "aviso-listo", error: "aviso-error", cupo: "aviso-necesita", mostro: "aviso-necesita" };
      const pide = d.clase === "permiso" || d.clase === "pregunta";
      const opciones = {
        body: d.texto || "",
        tag: d.aviso ? "aviso-" + d.aviso : d.code ? "code-" + d.code : undefined,
        renotify: !!d.code,
        icon: "/icons/" + (ICONO[d.clase] || "icon-192") + ".png",
        badge: "/icons/badge-96.png",
        timestamp: Date.now(),
        requireInteraction: pide,                 // en la PC, lo que espera una respuesta no se va solo
        vibrate: pide ? [90, 70, 90] : [60],
        image: d.imagen || undefined,             // astra-mostrar: la captura adentro (Android la muestra grande al desplegarla)
        data: { mensaje: d.mensaje || null, code: d.code || null, rid: d.rid || null }
      };
      if (d.rid) {
        // botones para contestar sin abrir la app (si el sistema no los soporta, la notificación se toca igual)
        opciones.actions = [{ action: "si", title: "Permitir" }];
        if (d.permite_siempre && Notification.maxActions >= 3) opciones.actions.push({ action: "siempre", title: "Siempre" });
        opciones.actions.push({ action: "no", title: "Rechazar" });
      }
      return self.registration.showNotification(titulo, opciones);
    })
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const d = e.notification.data || {}, m = d.mensaje;
  const hash = d.code ? "#code=" + d.code : m ? "#m=" + m + "&narrar" : "#avisos";   // &narrar: si es el briefing, la app lo lee
  if (d.rid && (e.action === "si" || e.action === "siempre" || e.action === "no")) {
    // botón de la notificación: contesta el permiso sin abrir la app
    e.waitUntil(
      fetch("/api/sesion").then((r) => r.ok ? r.json() : Promise.reject(new Error("sesion " + r.status)))
        .then((s) => fetch("/api/code/responder", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF": s.csrf },
          body: JSON.stringify({ id: d.code, rid: d.rid, decision: e.action }) }))
        .then((r) => { if (!r.ok) throw new Error("responder " + r.status); })
        .catch(() => self.registration.showNotification("No pude responder", {
          body: "Abrí la app para contestar.", tag: "code-" + d.code, icon: "/icons/icon-192.png", badge: "/icons/badge-96.png",
          data: { mensaje: null, code: d.code || null }   // sin rid: tocarla abre el chat
        }))
    );
    return;
  }
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ws) => {
      const w = ws[0];
      if (w) { w.postMessage({ tipo: "abrir", hash }); return w.focus(); }
      return self.clients.openWindow("/" + hash);
    })
  );
});
