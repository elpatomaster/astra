# Astra

Asistente personal de un solo dueño, servido como **app web instalable (PWA)**: chat, avisos, recordatorios, panel de equipos y notificaciones push. Esta es una **extracción pública del núcleo** de un proyecto que corre en producción para uso personal; está pensada para leerse como muestra de ingeniería y de seguridad, no como producto listo para instalar.

> **Cómo se hizo.** Astra se desarrolló con asistentes de IA (Claude y Gemini) dirigidos por el autor, que definió la arquitectura, los requisitos y las decisiones de seguridad, y revisó y probó los cambios. El código está cubierto por pruebas automáticas que se incluyen aquí.

## Capturas

<img src="docs/capturas/conversacion-real.png" alt="Conversación con Astra sobre pendientes y recordatorios" width="100%">

<p>
<img src="docs/capturas/inicio-real.png" width="49%" alt="Inicio de Astra con recordatorio y estado de equipos">
<img src="docs/capturas/code-real.png" width="49%" alt="Vista Code de Astra">
</p>

Capturas de la app personal en producción, que evoluciona por separado de esta extracción pública. Para proteger datos personales, se recortaron y se sustituyeron el recordatorio y la conversación por ejemplos ilustrativos. La vista Code pertenece al proyecto completo y su funcionalidad no está incluida en este repositorio.

## Qué incluye (y qué hace de verdad)

| Pieza | Archivo | Qué hace |
|---|---|---|
| Servidor web + API | `app_web.py` | HTTP en `127.0.0.1` detrás de un proxy TLS; sirve la PWA y una API JSON (~125 rutas, contrato en `app/CONTRATO.md`). Solo stdlib, salvo `cryptography` para passkeys y push. |
| Login | `panel_web.py`, `app_web.py` | Contraseña con PBKDF2-SHA256 (600 000 vueltas), freno de intentos fallidos, sesiones por dispositivo (cookie `HttpOnly; Secure; SameSite=Strict`, guardada como hash en SQLite) y token CSRF en cada POST. |
| Passkeys (WebAuthn) | `app_web.py` | Registro y entrada con ES256 y RS256, retos de un solo uso, verificación de origen, `rpId`, user-verification y contador de firmas. Registrar una huella nueva exige la contraseña y avisa al dueño. |
| TOTP | `app_web.py` | Segundo factor por código de un solo uso (RFC 6238) para las operaciones sensibles. |
| Web Push | `webpush.py` | RFC 8030 + VAPID (RFC 8292) + cifrado `aes128gcm` (RFC 8291) implementados sobre `cryptography`, con lista de servicios de push permitidos (anti-SSRF). |
| Canal y base | `canal.py`, `pruebas.py` | Mensajes, avisos, eventos (long-poll) y recordatorios sobre SQLite. |
| Permisos por ruta | `app_web.py`, `permisos.json`, `politicas.py` | Cada ruta se clasifica explícitamente por tipo de cuenta (dueño, invitado, solo lectura, agente); una ruta nueva queda cerrada hasta que se clasifica (`test_permisos.py`). Las acciones de riesgo piden confirmación. |
| Despliegue con guardia | `app_dev/deploy_guard.py` | Copia previa, verificación posterior (hashes, servicios, humo, errores nuevos) y **vuelta atrás automática** si algo falla. La lógica está separada del transporte y se prueba contra una carpeta temporal. |
| Servicio | `asistente.service` | Unidad de systemd con `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome` y `PrivateTmp`. |
| Revisión de seguridad | `docs/SEGURIDAD.md` | Metodología y hallazgos ya corregidos, con su prueba. |
| Interfaz | `app/` | PWA en JavaScript sin frameworks: service worker, push, passkeys, voz en el navegador. |

## Qué NO incluye

Se omitió todo lo que depende de la vida personal del autor o de servicios privados: el orquestador conversacional (`bot.py`), el modo de sesiones de código, integración con plataformas externas, producción de video/clips, gestión de clientes y tareas programadas. Esos módulos aparecen como **stubs mínimos** (`clips.py`, `voz.py`, `ia.py`, …; cada uno lo declara en su primera línea), por lo que las pantallas de la interfaz que los usan responden «no disponible». `astra_servidor.py` es una entrada mínima que levanta solo la web y responde repitiendo lo que escribís.

## Probar

Requisitos: Python 3.10+ y `python3-cryptography` (`pip install cryptography`). Cada prueba es un script autónomo que crea su propia base temporal:

```
for t in test_*.py app_dev/test_*.py; do python3 "$t" || echo "FALLA $t"; done
```

Levantar la app local:

```
python3 panel_web.py                      # genera PANEL_HASH a partir de una contraseña
export PANEL_HASH='pbkdf2:...' APP_DOMINIO=localhost APP_ORIGEN=http://localhost:8768 DB_PATH=/tmp/astra.db
python3 astra_servidor.py                 # escucha en 127.0.0.1:8768
```

(Passkeys y las cookies `Secure` necesitan HTTPS; en local conviene un proxy con TLS. Ver `.env.example`.)

## Arquitectura

```
 navegador / PWA ──HTTPS──> proxy TLS ──> app_web.py (127.0.0.1) ──> SQLite (canal.py)
                                            │  └─ webpush.py ──> servicio push del navegador
                                            └─ pcs.py ──red privada──> PCs (órdenes con token)
```

El servidor es el dueño de la base. Las PCs se hablan con él por una red privada (VPN) con un token de agente. El despliegue copia el código al servidor, reinicia lo que cambió y verifica; si no verifica, revierte.

## Estado y límites

- Proyecto de uso personal: no hay garantías ni soporte.
- Las pruebas de `pcs.py` no se incluyen (dependen del módulo de clips omitido).
- Licencia: MIT (ver `LICENSE`).
