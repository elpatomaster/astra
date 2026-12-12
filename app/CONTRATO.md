# Contrato app <-> server

Lo que el frontend (`app/`) espera del backend. Si algo de acá cambia, se cambia primero este archivo. El servidor de prueba `app_dev/servidor_falso.py` cumple este contrato con datos de ejemplo.

## Reglas generales
- Todo `/api/*` es JSON UTF-8 (salvo `/api/archivo/*`, `/api/subir` y `/api/voz`). Los estáticos de `app/` se sirven sin sesión y sin cache largo para `index.html` y `sw.js`.
- Sesión: cookie `jv` (`HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=345600`, 4 días de inactividad, **se renueva con el uso**: cuando le faltan menos de 2 días, el server extiende la sesión y reemite la cookie; una por dispositivo). Los POST llevan el header `X-CSRF` con el `csrf` que devolvió el login; si falta o no coincide: `403 {"error":"csrf"}`.
- Sin sesión (o vencida) cualquier `/api/*` protegido responde `401 {"error":"sin_sesion"}`. La app vuelve a la pantalla de entrada.
- Errores: `{"error":"<codigo>","texto":"<mensaje en español para mostrar>"}`. Códigos usados: `sin_sesion` 401, `csrf` 403, `clave` 401, `limite` 429 (con `reintentar_en` en segundos), `confirmar` 409, `desfasado` 410, `invalido` 400, `no_existe` 404, `prohibido` 403, `no_soportado` 501.
- Permiso: cada sesión tiene un `usuario` y un `permiso` (`"todo"` el dueño, `"code"` los demás). Con `"code"` el server da `403 {"error":"prohibido","texto":"No tenés permiso para esto."}` a todo lo que no sea `/api/code/*`, sesión, passkey, dispositivos y push: la app muestra solo Code, mapa y ajustes.
- Permiso `"vision"` (agentes que miran la app real, `app_dev/real_abrir.js`): ve todo igual que el dueño pero **solo por GET**. Todo POST (menos `/api/salir`) da `403 {"error":"solo_lectura","texto":"Modo visión: se mira, no se toca."}`. Sin `/api/memoria` ni `/api/term/*` salvo `GET /api/term/lista` (la pantalla se ve, con un `tag` falso: el shell no abre). No pide huella para `/api/code/*`. Se da de alta con `python3 app_web.py --usuario vision --permiso vision --maquinas servidor,pca,pcb --clave-archivo ~/.config/astra-vision.env`.
- Token de agente (`Authorization: Bearer <AGENTE_TOKEN>`, app de escritorio; sin cookie ni CSRF): solo `POST /api/chat`, `GET /api/eventos`, `GET /api/mensajes`, `GET /api/sesion`, `POST /api/dictado`, `GET /api/voz` y `GET /api/aviso/voz` (`RUTAS_AGENTE`); lo demás da `403 prohibido`.
- Fechas: `"2026-10-13T08:30:00"`, naive, hora de Argentina (como `bot.TZ`). La app no convierte zonas: muestra esa hora.
- Los ids de mensajes y avisos son enteros crecientes.
- Botones y textos: español rioplatense.

## Objetos

**Mensaje**
```json
{
  "id": 412,
  "cid": "k3j9x2" ,
  "rol": "yo",
  "ts": "2026-10-13T13:00:05",
  "texto": "Hola\n\nSegundo párrafo",
  "adjunto": null,
  "botones": [],
  "resultado": null,
  "hilo": "dia",
  "fijado": false
}
```
- `rol`: `"yo"` (lo escribió el dueño, desde la app, Telegram o la PC) o `"astra"`.
- `hilo`: `"dia"` (el chat de todos los días) o `"plata"` (el de clips y publicaciones). Cada hilo tiene su propio historial y sus propios días; el default es `"dia"`.
- `fijado`: `true` si el mensaje está fijado. Los fijados salen arriba del chat, en la barra "Fijados", y se ponen o se sacan con `POST /api/mensaje/fijar`.
- `cid`: id que generó la app al enviarlo; `null` si no vino de la app. Sirve para no duplicar el eco.
- `texto`: puede ser `""` si hay adjunto. `\n\n` separa párrafos. Las URLs `https://` se vuelven links.
- `botones`: `[{"id":"publicar","texto":"Publicar ahora","estilo":"primario"}]`. `estilo`: `primario`, `fantasma` o `peligro`. Mientras `resultado` sea `null` la app los muestra.
- `resultado`: `null` o `{"texto":"Publicado en Instagram.","estado":"pendiente|ok|error"}`. Cuando se toca un botón el server lo escribe (`pendiente`), vacía `botones` y emite el mensaje de nuevo; cuando termina lo reescribe en `ok` o `error`.
- `adjunto`: `null` o uno de:
  - `{"tipo":"video","url":"/api/archivo/88","titulo":"Campaña A","lineas":["Tramo 06","Instagram y YouTube Shorts"],"duracion":34}`
  - `{"tipo":"imagen","url":"/api/archivo/90","titulo":"Captura de pcb"}`
  - `{"tipo":"archivo","url":"/api/archivo/91","titulo":"informe.pdf","bytes":48211}`

**Aviso**
```json
{"id": 31, "titulo": "Prueba de Matemática", "texto": "Jueves 15 a las 8:00.", "ts": "2026-10-13T08:30:00", "leido": false, "mensaje": 410}
```
`mensaje` es el id del mensaje del chat al que lleva tocarlo (`null` si no hay).

## Entrada

### `GET /api/sesion`
Con sesión: `200 {"csrf":"...","dispositivo":"Pixel de Dueño","huella":true,"usuario":"dueno","permiso":"todo"}`. `huella` dice si este dispositivo tiene passkey registrada; `usuario` y `permiso` son los de la sesión. Sin sesión: `401`.

### `POST /api/login`
Sin CSRF (todavía no hay). Cuerpo `{"clave":"..."}`. Éxito: `200 {"csrf":"...","usuario":"dueno","permiso":"todo"}` y `Set-Cookie: jv`. Clave mala: `401 {"error":"clave","texto":"Contraseña incorrecta."}`. Rate limit (el que ya usa `_bloqueado`): `429 {"error":"limite","texto":"Demasiados intentos.","reintentar_en":300}`.

### `POST /api/salir`
Borra la sesión del servidor y la cookie. `200 {}`.

### `POST /api/salir/todo`
"Cerrar sesión en todos lados": borra todas las sesiones (esta también) y la cookie. Las terminales abiertas se cortan en 5 s. `200 {}`.

### Passkey (WebAuthn)
Todos los binarios viajan en base64url sin relleno. `rpId` es el dominio de dominio-dinamico. `reto` es un id opaco que el server asocia al desafío; la app lo devuelve tal cual.

`POST /api/passkey/opciones` (sin sesión, cuerpo `{}`):
```json
{"reto":"r81f","publicKey":{"challenge":"...","rpId":"astra.example","timeout":60000,"userVerification":"required","allowCredentials":[{"type":"public-key","id":"..."}]}}
```
`POST /api/passkey/entrar` (sin sesión):
```json
{"reto":"r81f","id":"...","clientDataJSON":"...","authenticatorData":"...","signature":"...","userHandle":"..."}
```
Éxito igual que `/api/login`: `200 {"csrf":"...","usuario":"dueno","permiso":"todo"}` + cookie. Falla: `401 {"error":"sin_sesion","texto":"No pude verificar la huella."}`.

`POST /api/passkey/registro/opciones` (con sesión, cuerpo `{}`):
```json
{"reto":"r82a","publicKey":{"challenge":"...","rp":{"id":"astra.example","name":"Astra"},"user":{"id":"...","name":"dueno","displayName":"Dueño"},"pubKeyCredParams":[{"type":"public-key","alg":-7},{"type":"public-key","alg":-257}],"authenticatorSelection":{"residentKey":"preferred","userVerification":"required"},"attestation":"none","timeout":60000,"excludeCredentials":[{"type":"public-key","id":"..."}]}}
```
`POST /api/passkey/registro` (con sesión):
```json
{"reto":"r82a","id":"...","clientDataJSON":"...","attestationObject":"...","clavePublica":"<SPKI DER>","alg":-7,"nombre":"Android","clave":"<contraseña del usuario>"}
```
`clave` es obligatoria (2026-11-14, decisión del dueño): registrar una huella nueva pide la contraseña del usuario aunque ya haya sesión; si falta o es mala, `401 {"error":"clave"}` (con el mismo freno de intentos que el login) y no se registra nada. Al registrarse, el server avisa al dueño (`canal.avisar`, clase `error`, título "Huella nueva": "Se registró una huella nueva para <usuario> desde <dispositivo> (<IP>)"), también cuando la registra Invitado.
`clavePublica` y `alg` salen de `response.getPublicKey()` y `getPublicKeyAlgorithm()`: el server puede cargarla con `cryptography` sin parsear CBOR. Igual debe verificar `clientDataJSON` (tipo, desafío, origen). Éxito: `200 {"dispositivo":{"id":"c1","nombre":"Android","creado":"2026-10-13T09:00:00"}}`.

### `GET /api/dispositivos` (con sesión)
`200 {"dispositivos":[{"id":"s_ab12cd34ef","nombre":"Chrome en Android (sesión)","creado":"2026-10-13T09:00:00","ultimo":"2026-11-11T18:40:00","actual":true}]}`. Lista las sesiones y passkeys de cada dispositivo. `ultimo` es el último uso de esa sesión (hora de Argentina, como `creado`; se mueve al usarla, como mucho cada 5 minutos); las huellas no lo traen.

### `POST /api/dispositivos/borrar` (con sesión)
`{"id":"c1"}` -> `200 {}`. Si es el actual, la sesión se cierra.

## Chat

### `GET /api/dias?hilo=dia`
`200 {"dias":["2026-10-13","2026-10-12"]}`. Días (hora de Argentina) que tienen mensajes de ese `hilo`, del más nuevo al más viejo (hasta 90). La app los muestra como selector arriba del chat: Hoy, Ayer y "12 de octubre". `hilo` (`"dia"`|`"plata"`, default `"dia"`); otro valor: `400 invalido`.

### `GET /api/mensajes?antes=<id>&limite=40&dia=2026-10-13&hilo=dia`
Historial en orden ascendente. Sin `antes`: los últimos `limite`. Con `dia`: solo los mensajes de ese día (la app siempre lo manda; el chat de cada día es un historial aparte). `hilo` (`"dia"`|`"plata"`, default `"dia"`); otro valor: `400 invalido`. Formato inválido: `400 invalido`. `200 {"mensajes":[Mensaje],"hay_mas":true,"ultimo":530,"vaciados":0,"vaciado":false}`. `ultimo` es el cursor de eventos con el que se arranca el long-poll. `vaciado` (bool) es true si ese `dia` de ese `hilo` está vaciado (solo puede estarlo el de hoy): los mensajes anteriores al vaciado no vienen, y la app muestra "Este chat fue borrado" con "Recuperar chat". Al otro día el chat vuelve completo. `vaciados` (entero) es cuántos vaciados se pueden recuperar hoy en ese chat del `hilo` (0 si no se manda `dia`).

### `GET /api/mensajes/fijados?limite=20`
`200 {"fijados":[Mensaje]}`. Los mensajes fijados, del más nuevo al más viejo (tope `limite`, default 20, máximo 100). La app los muestra en la barra "Fijados", arriba del chat. Sin sesión: `401`.

### `GET /api/mensajes/buscar?q=<texto>&hilo=dia&limite=30`
`200 {"resultados":[Mensaje]}`. Busca `q` en el texto de los mensajes del `hilo` (sin distinguir mayúsculas ni tildes), del más nuevo al más viejo (tope `limite`, default 30, máximo 100). `q` de menos de 2 caracteres devuelve lista vacía. No trae lo que quedó debajo de un vaciado. `hilo` (`"dia"`|`"plata"`, default `"dia"`); otro valor: `400 invalido`. Sin sesión: `401`.
### `POST /api/mensaje/fijar`
`{"id":412,"fijado":true}` -> `200 {"mensaje":Mensaje}` con `fijado` ya actualizado. El server vuelve a emitir el evento `mensaje` de ese id, así la app lo actualiza en vivo (también desde otro dispositivo). `id` que no es un entero: `400 invalido`. Mensaje que no existe: `404 no_existe`. Sin sesión: `401`; sin `X-CSRF`: `403`.

### `POST /api/chat`
`{"texto":"Pasame una captura de pcb","cid":"k3j9x2","hilo":"dia"}` -> `200 {"mensaje":Mensaje}` (el mensaje del usuario ya guardado, con su `id`). `hilo` (`"dia"`|`"plata"`, default `"dia"`); otro valor: `400 invalido`. Si llega dos veces el mismo `cid` (reintento por red), devuelve el mensaje ya guardado y no lo procesa de nuevo. La respuesta de Astra NO viene acá: llega por `/api/eventos`. Texto vacío: `400 invalido`.

### `POST /api/conversa`
`{"texto":"Anotá la prueba de mate el viernes","hilo":"dia"}` -> `200 {"texto":"Enseguida, señor.","delegado":true}`. `hilo` (`"dia"`|`"plata"`, default `"dia"`); otro valor: `400 invalido`. Texto vacío o de más de 2000 caracteres: `400 invalido`. El modelo rápido contesta en vivo (una o dos frases) y guarda ambos mensajes en el chat; si el pedido requiere una acción, `delegado:true` y el pedido se delega al CEO en segundo plano (su respuesta llega por `/api/eventos`). Si el modelo rápido no está disponible: `503 {"error":"sin_conversa"}`. Sin sesión: `401`; sin `X-CSRF`: `403`.

Citas (Responder): la app manda la cita dentro de `texto`, como un párrafo con cada línea prefijada con `> ` (la primera línea es el autor, `Yo` o `Astra`), una línea en blanco y la respuesta. El server no la interpreta: Astra la lee como contexto y la app la dibuja como cita.

### `GET /api/sugeridos?limite=12`
`200 {"sugeridos":[{"texto":"Abrime Parsec","veces":9}]}`. Lo que el usuario más repite en el chat (3 veces o más, hasta 60 caracteres, sin citas ni links), agrupado sin mayúsculas ni puntuación final y de más a menos usado. `texto` es la versión más reciente.

### `GET /api/comandos`
`200 {"comandos":[{"nombre":"vaciar","texto":"Vacía el chat"}]}`. Los comandos de la barra `/` de la charla (los llena el bot al arrancar). Sin sesión: `401`.

### `POST /api/chat/vaciar` y `POST /api/chat/recuperar`
Cuerpo `{}` o `{"hilo":"plata"}` (`"dia"`|`"plata"`, default `"dia"`; otro valor: `400 invalido`), responden `200 {}`. Vaciar oculta el chat de hoy de ese `hilo` (no borra nada) y reinicia la charla con Gemini; recuperar lo deshace. Ambos emiten el evento `vaciado` con el `hilo` que cambió: la app recarga el chat si está en ese hilo y en el día de hoy.

### `GET /api/eventos?desde=<ultimo>&espera=25` (long-poll)
Se queda abierto hasta `espera` segundos (la app pide 25, tope 30; Caddy y el proxy tienen que aguantarlo). Responde apenas hay eventos con `id > desde`, o al vencer con un único evento `ping`:
```json
{"ultimo":534,"eventos":[
  {"id":533,"tipo":"escribiendo","valor":true},
  {"id":534,"tipo":"mensaje","mensaje":{ "...Mensaje..." }}
]}
```
Tipos:
- `mensaje`: mensaje nuevo o actualizado (mismo `id` = reemplazar; así se resuelven los botones). También trae los mensajes propios mandados desde otro dispositivo o Telegram.
- `escribiendo`: `valor` true/false, Astra está pensando. Efímero. Con `valor` true puede traer, opcionales (un cliente que no los conoce los ignora), `fase` (`pensando|archivos|web|pc|memoria|delegando`: la herramienta en curso) y `detalle` (SOLO el nombre de la carpeta o el dominio; nunca rutas ni consultas). Se repite el evento solo cuando cambia la fase. La app dibuja la escena de esa fase (`app/escena.js`) y deja cada una al menos 700 ms.
- `aviso`: un Aviso nuevo o actualizado; trae `aviso` con el objeto **Aviso** completo (mismo `id` = reemplazar), así la app puede pintarlo sin volver a pedir `/api/avisos`. Si el aviso ya no existe, `aviso` es `null`.
- `ping`: latido. Si vence la espera sin eventos, la respuesta trae `"eventos":[{"tipo":"ping","ts":"2026-10-13T08:30:00"}]` (sin `id`, no se guarda; `ultimo` no cambia): le dice a la app que la conexión vive. Un cliente que no conoce el tipo lo ignora.
- `parcial` (chat en streaming; solo si el pedido trae `p`): el texto que Astra va escribiendo, mientras lo escribe: `{"tipo":"parcial","n":1731859200123,"hilo":"dia","pid":"p:<id del bloque>","texto":"...acumulado..."}`. `texto` es el ACUMULADO (reemplaza, no suma: tolera eventos perdidos); si el nuevo no continúa al anterior (otro bloque de texto), la app reinicia la burbuja. `n` crece siempre (también tras reiniciar el server); la app manda el mayor que vio en `p` (`GET /api/eventos?desde=..&espera=25&p=<n>`) y el server solo devuelve parciales con `n > p`. Sin `p` (clientes viejos) no se envían parciales. Efímero y sin `id`: vive solo en memoria (uno por hilo, nada en la base ni en `kv`), no mueve `ultimo` ni despierta nada al reconectar. Lo reemplaza el `mensaje` final de ese `hilo` (que es lo único que se guarda); también se descarta con `escribiendo` `valor:false`, a los 30 s sin novedad (el server) y a los 20 s sin novedad (la app). Máximo ~8 por segundo. Solo lo emite el cerebro opencode en `dia`/`plata`; con Gemini de respaldo no hay parciales (la app simula el escrito palabra a palabra). Mismo permiso que el resto de `/api/eventos` (`agente`, `vision`; Invitado recibe 403).
- `vaciado`: se vació o recuperó un chat; trae `hilo` (`"dia"`|`"plata"`). La app recarga el chat si está en ese hilo y en el día de hoy.
- `panel`: cambió algo del panel (una PC, una corrida, la cola). Sin datos; la app vuelve a pedir `/api/panel` si lo tiene abierto.

Si `desde` es más viejo de lo que el server guarda: `410 {"error":"desfasado"}` y la app recarga `/api/mensajes`, `/api/avisos` y el panel. La app reintenta con espera creciente (1, 2, 4... hasta 15 s) ante cualquier error de red.

### `POST /api/boton`
`{"mensaje":412,"boton":"publicar"}` -> `200 {"mensaje":Mensaje}` con `resultado` ya en `pendiente` y `botones` vacío. El resultado final llega como evento `mensaje`. Si el botón ya estaba resuelto (doble toque, otro dispositivo), responde `200` con el mensaje tal como está: es idempotente.

### `POST /api/subir`
`multipart/form-data` con campo `archivo` (hasta 12 MB) y, opcional, `texto` (en la cámara es la ficha). `200 {"mensaje":Mensaje}` con `adjunto` `imagen` (jpeg/png/webp) o `archivo`; no dispara respuesta de Astra. Con `texto` en una imagen, el mensaje queda sin texto y la ficha va en `adjunto.ficha` (string): la app la muestra solo al tocar la foto (visor) o su símbolo (PC). `400 invalido` si falta o pesa de más.

### `POST /api/identificar`
Cuerpo: el JPEG crudo (hasta 6 MB, `Content-Type: image/jpeg`). `200 {"ficha":"..."}`: hasta 3 líneas cortas de qué es lo que se ve (Gemini con visión, `ia.identificar`). `503 sin_vision` si no hay cupo: la app adjunta la foto igual, sin ficha.

### `GET /api/archivo/<id>`
Sirve el adjunto con la sesión. Tiene que aceptar `Range` (el `<video>` lo usa para avanzar). Debe mandar `Content-Type` correcto. Solo se abre en línea (`inline`) lo de tipo seguro (jpeg, png, webp, gif, mp4, webm, mov, audio, pdf, texto plano); html, svg, js y cualquier otro tipo salen como `application/octet-stream` con `attachment`.

## Panel

### `GET /api/panel`
```json
{
  "ts": "2026-10-13T13:10:00",
  "pcs": [
    {"id":"pca","estado":"encendida","desde":"2026-10-13T09:12:00"},
    {"id":"pcb","estado":"apagada","desde":"2026-10-12T23:40:00"}
  ],
  "corrida": null,
  "cuenta_comun": "@dueno.clips",
  "campanas": [
    {"carpeta":"CampanaA","nombre":"Campaña A","cola":4,"objetivo":6,"automatica":true,
     "cuenta":{"usuario":"@dueno.clips","dedicada":false,"lista":true},
     "instagram":true,"youtube":false,
     "plataforma":{"restante":3820.5,"cpm":6,"scanned":"2026-10-18T21:20:00"}},
    {"carpeta":"CampanaB","nombre":"CampanaB","cola":0,"objetivo":6,"automatica":false,
     "cuenta":{"usuario":null,"dedicada":true,"lista":true},
     "instagram":false,"youtube":false,
     "plataforma":null}
  ],
  "corrida_diaria": {"hora":4,"pc":"pcb"},
  "cola": {"total":6,"siguiente":{"id":"20261013-130000","titulo":"Campaña A, tramo 06"},"proxima_oferta":"hoy 18:00"},
  "publicados": [{"id":"20261012-220000","titulo":"Campaña A, tramo 05","red":"Instagram","ts":"2026-10-12T22:00:00","link":"https://www.instagram.com/reel/...","plataforma":{"marcado":false,"limite":"22:41","tarde":false}}]
}
```
- `pcs[].estado`: `encendida`, `apagada`, `suspendida` o `prendiendo`. La app ofrece Suspender y Apagar si `encendida`, Prender si `apagada` o `suspendida`, nada si `prendiendo`.
- `corrida`: `null` o `{"pc":"pcb","fase":"cortando","min":12,"campanas":["Campaña A"],"hechas":[]}`.
- `campanas[].cuenta.dedicada` con `lista:false` significa tokens faltantes: esa campaña no publica.
- `campanas[].plataforma` sale del caché `CLIPS_COLA/plataforma.json` (restante y cpm en USD, mantenido por el análisis de Plataforma del server); `scanned` es la fecha del último análisis en hora argentina ISO; `null` si no se analizó o el nombre no matchea.
- `cola.siguiente` puede ser `null` (cola vacía). `publicados`: los últimos 5.
- `publicados[].plataforma.limite`: hora límite (`HH:MM`) de la ventana de 30 min para anotar el link como mandado a Plataforma (`null` si el clip se publicó antes de que existiera el registro). `plataforma.tarde`: el link se anotó fuera de la ventana.

### `POST /api/accion`
`{"accion":"apagar","arg":"pcb","confirmado":true}`. Las mismas acciones que `panel_web.ejecutar`:

| accion | arg | nota |
|---|---|---|
| `prender` | `pca`, `pcb` | |
| `suspender` | `pca`, `pcb` | |
| `apagar` | `pca`, `pcb` | destructiva: sin `confirmado:true` responde `409 {"error":"confirmar"}` |
| `hacer_clips` | carpeta de campaña (o `""` para todas) | |
| `autopiloto` | `carpeta:0` o `carpeta:1` | |
| `publicar` | id del clip (`20261013-130000`) | destructiva igual que `apagar` |
| `plataforma` | id del clip (`20261013-130000`) | marca el link como enviado a Plataforma; no destructiva |

Éxito: `200 {"ok":true,"texto":"Orden enviada a pcb."}`. Rechazo normal (por ejemplo, "No publico: ..."): `200 {"ok":false,"texto":"..."}`. La app muestra `texto` en un aviso breve y vuelve a pedir `/api/panel`. Los cambios lentos (la PC que termina de prender) llegan como evento `panel`.

## Estado (pantalla Hoy)

### `GET /api/estado`
Una sola llamada barata para la pantalla Hoy: junta lo que ya existe en otras rutas, sin inventar datos. Con sesión.
```json
{
  "version": "astra-v291",
  "ahora": "2026-11-17T09:30:12",
  "astra": {"estado": "pensando", "fase": "archivos"},
  "pcs": [
    {"id":"pca","estado":"encendida","desde":"2026-11-17T09:12:00"},
    {"id":"pcb","estado":"apagada","desde":"2026-11-16T23:40:00"}
  ],
  "pruebas": [{"id":4,"materia":"Matemática","fecha":"2026-11-19","dias":2}],
  "recordatorios": [{"id":7,"texto":"Tomar la pastilla","cuando":"2026-11-17T21:00:00","diario":true}]
}
```
- `version`: el `VERSION` de `app/sw.js` (la versión de la app que sirve el server; el front la compara con la suya). Si no se puede leer, la clave no va.
- `ahora`: la hora del server, naive, hora de Argentina (la misma convención de todas las fechas de la API).
- `astra.estado`: `"pensando"` si el último evento `escribiendo` (los de `/api/eventos`, hasta 10 min de antigüedad) tiene `valor:true`; si no, `"libre"`. `astra.fase` (`pensando|archivos|web|pc|memoria|delegando`) solo va si está pensando y el evento la trae. Es la misma señal del indicador del chat, no la del nodo del Pizarrón.
- `pcs`: igual que `pcs` de `/api/panel` (`estado`: `encendida|apagada|suspendida|prendiendo`), pero sin sondear: es el último estado que conoce el server.
- `pruebas`: hasta 3, las más próximas desde hoy (inclusive), por fecha. `dias` = días que faltan (0 = hoy). Lista vacía si no hay.
- `recordatorios`: hasta 3, los más próximos que todavía van a sonar (misma forma que `GET /api/recordatorios`). Lista vacía si no hay.
- **No incluye cupo**: hoy el cupo solo lo sabe el puente de Code y viaja en `GET /api/code/sesiones` (`cupo`, solo permiso `todo`); traerlo acá obligaría a pasar por el puente en cada pedido. Si la pantalla Hoy lo necesita, lo toma de esa ruta.
- Permisos: sesión normal del dueño; `vision` lo ve (es GET, solo lectura, igual que `/api/panel` y `/api/recordatorios`); un usuario con permiso `code` (Invitado) recibe `403 prohibido`: trae las pruebas de la escuela y los recordatorios del dueño. El token de agente tampoco. Sin sesión: `401`.

## Avisos

### `GET /api/avisos?limite=50`
`200 {"avisos":[Aviso],"sin_leer":2}`, del más nuevo al más viejo.

### `POST /api/avisos/leidos`
`{"ids":[31]}` marca esos avisos; `{"hasta":31}` marca todos los `id <= hasta`; `{"todos":true}` marca todos. La app usa `ids` (al tocar un aviso) y `todos`. `200 {"sin_leer":0}`.

### `POST /api/uso` (con sesión)
Contador de uso local: la app lo manda al cambiar de pantalla y el server lo anota en la tabla `uso` de la SQLite local (nada sale del server). Cuerpo `{"vista":"chat","ms":4200}`: `vista` es la pantalla (letras, números, `_` o `-`, hasta 40 caracteres) y `ms` los milisegundos que estuvo en ella (entero de 0 a 86400000). `200 {"ok":true}`. Cuerpo inválido: `400 {"error":"invalido","texto":"Uso inválido."}`. Se apaga guardando `0` en la clave `uso_medir` de `kv` (`kv uso_medir 0`): sigue contestando `{"ok":true}` pero no anota. Sin sesión: `401`; sin `X-CSRF`: `403`.

### `GET/POST /api/uso/medir` (con sesión)
Interruptor del contador de uso (solo del dueño; el usuario `code` recibe `403` como en `/api/uso`). `GET` devuelve `200 {"medir":true}` si está prendido o `200 {"medir":false}` si está apagado. `POST` con cuerpo `{"medir":false}` lo apaga (guarda `uso_medir`=`"0"` en `kv`) y `{"medir":true}` lo prende (`"1"`); responde igual que el `GET`. Cuerpo sin booleano: `400 {"error":"invalido","texto":"Falta si medir o no."}`. Sin sesión: `401`; sin `X-CSRF` en el POST: `403`.

## Buen día

### `GET /api/informe/hoy` (con sesión)
El informe de la mañana (`kv informe_hoy`, lo arma `bot.briefing_ahora`). Si no hay o es de otro día: `200 {"informe":null}`. Si no:
`200 {"informe":{"fecha":"2026-10-24","voz":"<texto entero sin citas, el que se pregenera>","secciones":[{"texto":"párrafo con [n]","voz":"párrafo sin citas","citas":[1,2]}],"noticias":[{"id":1,"titulo":"…","url":"https://…","fuente":"Anthropic","resumen":"…","imagen":"/api/archivo/7"|null}]}}`.
Una sección por párrafo (o línea) del texto; `citas` son los `id` de `noticias` que nombra, sin repetir y en orden. La voz pregenerada está en caché por los trozos de `voz` entero (`voz.trozos`): para que suene al toque, narrar `voz` y ubicar en qué sección va cada trozo.

## Recordatorios

### `GET /api/recordatorios`
`200 {"recordatorios":[{"id":7,"texto":"Tomar agua","cuando":"2026-10-13T21:00:00","diario":false}]}`. Los que todavía van a sonar, del más próximo al más lejano. Se crean por chat ("recordame...").

### `POST /api/recordatorios/accion`
`{"id":7,"accion":"hecho"}` | `"borrar"` | `"posponer"` con `"minutos":10|60` o `"manana":true` (mañana a las 9:00). Un diario marcado `hecho` pasa a mañana. Responde `200 {"recordatorios":[...]}` con la lista nueva; `404 no_existe` si ya no está; `400 invalido` si el pedido no cierra.

## Terminal (modo `</>`)

Solo con una sesión abierta con huella (no con contraseña, ni con una huella registrada en esa misma sesión): si no, `403 sin_huella`. Cada terminal es una sesión tmux de `dev` en el server; las de `pca`/`pcb` corren `ssh <pc>` adentro.

**Teclado y aspecto de la terminal (2026-11-14, solo front + el script de arranque).** La app se engancha a la `term` (xterm.js) del iframe de ttyd (mismo origen, `app/app.js`, "Teclado de la terminal"): Ctrl+C copia si hay texto seleccionado y si no interrumpe; Ctrl+V y Ctrl+Shift+V pegan (evento `paste` nativo, sin permiso de portapapeles); clic derecho pega; seleccionar con el mouse y soltar copia (con tmux en modo mouse, Shift+arrastrar; lo que copia tmux llega por OSC 52); pegar o mandar varias líneas pide confirmar. Debajo de la terminal hay una **caja de edición** (modo "Caja", por defecto en PC): Ctrl+A, Supr, flechas y Ctrl+flechas son del navegador, Enter manda, ↑/↓ recorren los últimos 50 comandos (`localStorage jv_term_hist`), Ctrl+C sin selección interrumpe; **F2** (o el botón Caja/Directo) pasa al teclado directo, para htop o vim. La botonera de teclas (Esc, Tab, flechas...) es solo de pantallas táctiles o angostas; en PC se prende con el botón "Teclas". Colores, tipografía y cursor salen de las variables CSS de la app (`term.options`). El estilo de la barra de tmux está en `~/.config/astra-term.tmux` del server (opciones solo de la sesión; no toca `~/.tmux.conf`) y lo carga `~/bin/term-vigia.sh`; copias en `app_dev/terminal_server/`. Check: `app_dev/terminal_check.js`.

### `GET /api/term/lista`
`200 {"tag":"<64 hex>","pcs":[{"id":"servidor","estado":"encendida"},{"id":"pca","estado":"apagada"}],"terminales":[{"id":"pca-2","pc":"pca"}]}`. La terminal se abre en un iframe en `/term/?arg=<tag>&arg=<id>` (ttyd detrás de Caddy).

### `POST /api/term/crear` y `POST /api/term/cerrar`
`{"pc":"pca"}` -> `200 {"terminal":{"id":"pca-3","pc":"pca"}}` (el número no se reusa); `400 invalido` si la PC no existe. `{"id":"pca-3"}` -> `200 {}`; la sesión tmux muere en 5 s o menos.

### Internas (no las usa la app)
`GET /api/term/auth`: `forward_auth` de Caddy en cada pedido a `/term/*`. `GET /api/term/vigente?t=<tag>&s=<id>`: solo desde el server (sin `X-Forwarded-For`), `200`, `410 vencida` o `404 cerrada`.

## Code (chat con Claude)

Mismo permiso que la terminal (`403 sin_huella`). Lo atiende `code_puente.py` (como `dev`); si no anda, `503 sin_puente`. Errores del puente: `400 code` con el `texto` para mostrar. Rutas de la app: `#code` (bandeja), `#code-nueva`, `#code=<id>` (chat), `#code-term` (terminal).

La **máquina** es dónde corre la sesión: `servidor` (el server) o `pca` (la PC del dueño). En el Orchestrator llega al `serve` de opencode de esa máquina por un túnel SSH (`127.0.0.1:49376`); en Claude corre un listener propio en `127.0.0.1:49377`, que necesita `cl_base` en la fila de `maquinas.json` del server y el mismo `AGENTE_TOKEN` de los dos lados. El password/token de cada máquina vive en el server, nunca en la app: la app solo elige el nombre. La máquina vale para los dos agentes (Claude y Orchestrator).

Sesión (`resumen`): `{"id":"<uuid>","cwd":"/srv/astra","titulo":"...","modelo":"opus|sonnet|haiku|opusplan","esfuerzo":"low|medium|high|xhigh|max","modo":"auto|manual|acceptEdits|plan|bypassPermissions","estado":"reposo|pensando|herramienta|escribiendo|necesita|error|termino","ocupado":true,"viva":true,"turno":<epoch inicio del turno>,"contexto":31756,"ventana":1000000,"cache_hasta":<epoch>,"todos":[{"texto","estado"}],"ultimo":<epoch>,"seq":12,"fondo":<cuántas tareas en segundo plano siguen vivas>,"sugerencia":"<texto>"|null}`; `"sugerencia"` es lo que Claude sugiere que escribas después (modo tui): se ve gris en el cuadro, Tab la acepta; `"maquina"` viene siempre (`"servidor"` o `"pca"`); en una sesión Orchestrator `modelo` es `"orchestrator"` y suma `"oc_modelo":"auto"`, `"variante":""`, `"madre"`, `"agente"` y `"lectura"`. Cupo: `{"5h":{"uso":0.45,"reset":<epoch>,"medido":<epoch de la medición>},"semana":{...}}`.

### `GET /api/code/sesiones`
`200 {"vivas":[resumen],"anteriores":[{"id","cwd","titulo","fecha"}],"escondidas":[{"id","cwd","titulo","fecha"}],"cupo":{...},"agentes":[fila de agente],"cierres":[{"texto","cerradas":[{"id","titulo","motivo"}]}]}`. `cierres` (opcional): los avisos de cierre automático de este grupo, entregados una sola vez y luego descartados; cada aviso trae `texto` (lo que se cerró, sin nombrar lo que quedó) y `cerradas` con el id, título y motivo de cada sesión cerrada. Anteriores: transcripts en disco que no están abiertos, sin las escondidas; escondidas: las que el dueño escondió con `/api/code/esconder`, en el mismo orden de fecha (el transcript sigue en disco). Agentes: las primeras 30 filas de `/api/code/agentes` (la app ya no las usa acá).

### `POST /api/code/esconder`
`{"id","oculta":true|false}` o `{"ids":["<id>",...],"oculta":true|false}` (`oculta` omitido = `true`) -> `200 {}`. Solo "anteriores" en disco (no sesiones abiertas): las saca de `anteriores` y las pasa a `escondidas`, o al revés con `"oculta":false`. Con `ids` es atómico: si uno no es una anterior, no cambia ninguna y contesta `400`. No borra nada: el transcript queda en disco y se puede retomar como siempre. Sin permiso `todo` o con un id que no existe, `400 code` (`No encontré esa sesión.`).

### `GET /api/code/agentes?desde=<seq>&espera=25` (long-poll, pestaña Agentes)
`200 {"seq","agentes":[fila]}`, la más nueva primero. Sin `desde` contesta ya; con `desde`, espera a que cambie algo en cualquier sesión y después 1 s más (contesta a lo sumo una vez por segundo). Corta con 401 si la sesión se cerró mientras esperaba. Fila: `{"id","sesion":"<id a abrir con #code=>","item":"<id de la tarjeta en esa charla o null>","tipo":"opencode|zen|subagente|fondo|lab","titulo","agente","madre":"<id o null>","titulo_madre":"<título o carpeta de la charla, o null>","maquina":"pca o ''","ocupado","activo":<true|false, solo el lab>,"tema":"<tema del día del lab, solo el lab>","inicio":<epoch>,"ultimo":<epoch>,"acciones":["Leyó MAPA.md","Pensando","Editó app.js"],"ultimo_informe":{"ruta":"Laboratorio/<archivo>.md","mtime":<epoch>,"titulo":"…"} o {},"necesita":"<por qué espera al dueño, una línea de hasta 120, o \"\">"}` (`necesita`: sale del permiso, la pregunta o el plan que de verdad sigue pendiente en la sesión ("Pide permiso para Edit: app/code.js", la pregunta misma, "Plan para aprobar"; con varios, el primero y "(+N)"); `""` si no espera nada, y siempre `""` en subagentes, tareas y el lab; `acciones`: hasta 3, la actual al final; `ultimo_informe`: el último informe del laboratorio, con la ruta relativa a la carpeta de informes y la hora en que se escribió, para el punto de "informe nuevo"; el laboratorio es el único `tipo: "lab"` y no es una charla). `opencode`/`zen` tienen vista propia (`sesion` = su id, `item` null); `subagente`/`fondo` son de una charla de Claude: `sesion` = la charla e `item` = su tarjeta. Terminados: solo la última hora. La respuesta trae también `"mensajes":[{"n","de","a","ts","texto"}]`: hasta 30, los últimos mensajes entre agentes y aclaraciones del dueño (`de` es el origen del mensaje o `"dueño"` en las aclaraciones, `a` el id de la sesión destino, `texto` los primeros 80 caracteres; el Pizarrón los dibuja como rayito entre las dos sesiones en la vista Lista).

**Nodo ASTRA (2026-11-14, solo del dueño: permiso `todo`; Invitado no lo recibe).** El feed trae siempre una fila fija `{"id":"astra","sesion":"astra","tipo":"astra","titulo":"Astra","agente":"astra","madre":null,"ocupado":<true si piensa>,"estado_astra":"reposo|charlando|pensando|esperando","acciones":["En reposo"|"Charlando"|"Pensando"|"Esperándote"],...}` (`code_puente._fila_astra`). `esperando`: a Astra o a un encargo suyo le falta una respuesta del dueño; `pensando`: su charla trabaja; `charlando`: habló en los últimos 3 min. Todo encargo lanzado por Astra (chat o CEO: `ceo.encargar` manda `origen:"astra"` en `crear`, se guarda en la sesión y sobrevive al reinicio) sale en el feed con `"madre":"astra"` y `"titulo_madre":"Astra"`: es hijo del nodo y se apaga como los demás cuando termina. Las aclaraciones (`encargo_aclarar`) entran en `mensajes` con `"de":"dueño"`: el front dibuja el rayito desde el nodo `astra`. El nodo no se abre como charla. Front: `app/tablero2.js` (arriba de todo, orbe chico y estado) y `app/mapa.js` (primero en la lista). Tests: `test_mensajes_agentes.py`, `app_dev/piz_tablero_check.js`, `app_dev/piz_lista_check.js`.

### `GET /api/code/carpetas?ruta=&maquina=`
`200 {"ruta","padre":null|"..."|"","carpetas":["a","b"],"recientes":["..."]}`. Sin `maquina` (o con `maquina=servidor`) lista dentro del home de `dev` en el server y las rutas son tipo Unix. Con `"maquina":"pca"` lista las carpetas de pca por el `fs/list` del `serve` de esa máquina: solo directorios, nombres pelados, dentro de las raíces permitidas de pca (configurables con `raices` en el `maquinas.json` de pca; por defecto `C:\Datos\Usuario` y `D:\`); `ruta` y `padre` vuelven como rutas Windows y la app navega con `\`. El `cwd` de una sesión de pca es esa carpeta elegida dentro de las raíces (una ruta que empieza con `/` — del server — se ignora con pca y cae al default). Si la carpeta pedida es el tope de las raíces, `padre` vuelve `""` (como en la raíz de un disco): la app muestra el `..` y "subir" vuelve al nivel 0, la lista de carpetas habilitadas. `padre:null` queda solo para el nivel 0.

### Explorador de archivos: `/api/code/fs_lista`, `fs_bajar`, `fs_subir`, `fs_carpeta`, `fs_mover`, `fs_borrar`

Las seis van por el mismo camino que el resto de Code y respetan el alcance del usuario: la máquina
tiene que estar en `_alcance` y toda ruta cae dentro de las `raices` de esa máquina (igual que el
picker de carpetas). A diferencia del picker, si la máquina pedida no está en el alcance **fallan**
(`400 code`): no coaccionan a otra máquina. La máquina de servidor usa el disco del server; las demás,
el `serve` de opencode (listar/leer/escribir) y su shell para crear carpeta y mover. En las máquinas
remotas las raíces se validan sobre la ruta pedida: el `serve` no resuelve symlinks del otro lado, así
que un link dentro de una raíz que apunte afuera no se detecta (la app no los navega y el explorador es
para las máquinas del propio usuario).

- `GET /api/code/fs_lista?maquina=&ruta=` -> `200 {"ruta","padre":null|"…","sep":"/"|"\\","entradas":[{"n":"nombre","t":"d"|"f"|"l","tam":<bytes o null>,"mtime":<epoch o null>}],"hay_mas":bool}`.
  Sin `ruta` (o con la ruta del server en una máquina remota) devuelve el nivel 0: las raíces como
  entradas `d`. Orden: carpetas primero, después archivos, alfabético sin distinguir mayúsculas.
  Tope 1000 entradas (`hay_mas` avisa si hay más). En remoto `tam`/`mtime` van en `null` (el `fs/list`
  de opencode no los trae). Un `l` es un symlink: se lista pero no se navega (la app no lo abre).
- `GET /api/code/fs_bajar?maquina=&ruta=` -> `200 {"nombre","tam","datos":"<base64>"}`. Hasta 16 MB
  (si pesa más, `400 code` con el texto). Tiene que ser un archivo regular dentro de las raíces.
  `app_web` lo devuelve al navegador como descarga (`/api/code/fs_bajar` responde el archivo crudo con
  `Content-Disposition`), así el celu lo guarda como cualquier archivo.
- `POST /api/code/fs_subir` (multipart: `archivo`, `maquina`, `ruta`, `reemplazar`=`1`|`""`) ->
  `200 {"archivo":{"n","tam"}}`. `ruta` es la carpeta destino (tiene que existir y estar en las
  raíces); el nombre sale del archivo. Hasta 8 MB. Si ya existe y no viene `reemplazar`, `400 code`
  (`Ya existe.`). Se escribe a un `.part` hermano y se renombra al final (nunca un archivo a medias).
- `POST /api/code/fs_carpeta` `{"maquina","ruta"}` -> `200 {}`. `ruta` es la carpeta nueva, absoluta,
  dentro de las raíces, con la padre existente; si ya existe, `400 code` (`Ya existe.`).
- `POST /api/code/fs_mover` `{"maquina","ruta","destino"}` -> `200 {}`. Renombra/mueve; `destino` es
  la ruta completa nueva, dentro de las raíces, y no puede existir (`400 code`, `Ya existe.`).
- `POST /api/code/fs_borrar` `{"maquina","ruta"}` -> `200 {"papelera":"<ruta nueva>"}`. **No borra:
  mueve a la papelera de la raíz que contiene el archivo**: `<raíz>/.papelera/<AAAAMMDD-HHMMSS>/<nombre>`
  (si dos borrados caen en el mismo segundo, agrega `-2`, `-3`…). Sirve para archivos y carpetas.
  Vaciar la papelera queda fuera de alcance.

Nombres: el nombre de un archivo/carpeta nuevo no puede tener `\ / : * ? " < > |` ni caracteres de
control, ni terminar en espacio o punto; hasta 255 caracteres. Rutas: absolutas, hasta 1024, sin
segmentos `..`. Todo lo que cambia (subir, carpeta, mover, borrar) deja una línea en
`<ESTADO>/fs.log` (hora, usuario, máquina, op, ruta, resultado); sin claves.

### `POST /api/code/crear` y `POST /api/code/retomar`
`{"cwd","modelo","esfuerzo","modo"}` o `{"id"}` -> `200 {"sesion":resumen}`. Hasta 4 sesiones andando a la vez. Con `"modelo":"orchestrator"` se suman `"oc_modelo"` (id de un modelo de opencode, default `auto`) y `"variante"` (esfuerzo de ese modelo, `""` = el de por defecto); `modo` se traduce a reglas de permisos de opencode. Con cualquier agente se elige `"maquina"`: `"servidor"` (default, omitible) o `"pca"`; en Claude el proceso corre en el listener de esa máquina y en Orchestrator en su `serve` de opencode. Si el server no tiene esa máquina configurada, `400 sin_maquina` (Claude en pca: `400` `sin_listener` si la fila no tiene `cl_base`).

### `GET /api/code/informes`
`200 {"informes":[{"ruta":"Laboratorio/2026-10-26 tema.md","titulo":"...","fecha":"2026-10-26","primera":"...","tam":<bytes>,"mtime":<segundos epoch, la última vez que se escribió el archivo>}]}`: los `.md` de la carpeta de informes del server (`~/notas/Informes`, también en subcarpetas; hasta 200), la más nueva arriba (orden por `fecha` y, dentro del día, por `mtime` —la hora en que se subió—, descendente). `ruta` es relativa a esa carpeta. `titulo` es el primer `# ` (o el nombre sin el `YYYY-MM-DD `), **sin la fecha ni los paréntesis técnicos** (ej.: `(solo lectura)`, `(prueba)`, `(LAB-N2, solo lectura)`, `(lunes)`), **sin el prefijo `Laboratorio` (`Laboratorio :`/`Laboratorio —`) y sin la cola después de un separador** (`—`, ` | `, `: `) y con la primera letra en mayúscula; si el `# ` era solo la fecha, va el nombre del archivo. `fecha` sale del nombre y si no tiene es la del archivo, y `primera` es la primera línea con texto que no sea título, separador, `Propuestas:`, tabla ni código (la misma regla que la tarjeta del laboratorio), recortada a 160 caracteres. `fecha` sale del nombre y `mtime` del archivo: pueden no coincidir si el informe se renombró. Sin la carpeta o sin permiso de lectura, `informes` vacío: la app muestra vacío, no rompe.

### `GET /api/code/informe?ruta=<ruta relativa>`
`200 {"ruta","titulo","fecha","texto","tam","mtime":<segundos epoch, la última vez que se escribió el archivo>}`: el informe entero, tal cual está en disco (utf-8). `ruta` va relativa a la carpeta de informes y tiene que ser un `.md` de adentro, de hasta 512 KB. Sin `ruta`, con una ruta absoluta, con `..`, con `:` o con algo que resuelva fuera de la carpeta, `400 {"error":"code","texto":"..."}` (como el resto del modo Code: el mensaje va en `texto`): la pantalla muestra ese texto y no hay excepción del otro lado.

### `GET /api/informes` y `GET /api/informe?ruta=<ruta relativa>` (sesión normal, sin huella)
Las mismas dos respuestas y el mismo error (`400 {"error":"code","texto":"..."}`) que las de `/api/code/*` de arriba, con el mismo cuerpo: son un pasamanos a las ops `informes`/`informe` del puente. La diferencia es el permiso: piden **sesión normal** (la contraseña alcanza; no hace falta la huella) porque la pestaña Informes no es modo Code. Al revés que las de Code, **no** están en el permiso `"code"`: un dispositivo con solo permiso de Code recibe `403 prohibido`. Si el puente no anda: `503 sin_puente`. Ahora cada item trae además `estado` (`"nuevo"`, `"visto"` o `"hecho"`), `nota` (texto o `""`), `estado_inv` (`"incompleto"`, `"completo"`, `"primera ronda"` o `""`), `rondas` (entero o `null`) e `investigacion` (segunda carpeta de la ruta o `""`).

### `POST /api/informe/estado`
`200 {"ok":true,"estados":{"<ruta>":{"estado":"visto"|"hecho"|"encargado"|"descartado","nota":"..."}}}`: marca uno o varios informes como `visto`, `hecho`, `encargado` o `descartado`. Cuerpo: `{"rutas":["<ruta>",...],"estado":"visto"|"hecho"|"encargado"|"descartado","nota":"<opcional>"}`. `visto` guarda el `mtime` actual del `.md` y borra la nota; sobre un `hecho`, `encargado` o `descartado` lo deshace (queda visto). `hecho`, `encargado` y `descartado` guardan la nota recortada a 500 caracteres. Regla de estado que ve la app: `hecho`, `encargado` o `descartado` si está guardado así (aunque el `.md` cambie después); `visto` si está guardado como visto y el `mtime` guardado es >= el `mtime` actual; `nuevo` en cualquier otro caso. Se guarda en `INFORMES/.estado.json` (los `.md` no se tocan). `descartado` deja además un rastro: agrega (append) a las lecciones del laboratorio la línea `- <fecha> · <ruta> · <nota>` en `LAB_LECCIONES` (default `~/lab/metodo/LECCIONES.md`, lo crea con su carpeta si no está). `encargado` deja la línea `- [ ] Del informe <ruta>: <nota o título>` al final de la sección `## Pending` de `ASTRA_PENDIENTES` (default `~/notas/Projects/Astra.md`); si el archivo no existe o no tiene `## Pending`, no hace nada. Ningún efecto hace fallar la op. Rutas inválidas, estado desconocido o rutas vacías/no lista dan `400 {"error":"code","texto":"..."}` y no escriben nada. Sesión normal; va por el puente.

### `GET /api/servicios`
`200 {"servicios":{"<nombre>":{"activo":<bool>,"arranque":<epoch>,"desfasado":[archivos],"sin_desplegar":[archivos]}}}` o `{"error":"..."}`: estado de los servicios del server (servicios.py), una fila por servicio. Sesión normal; va por el puente.

### `GET /api/auto`
`200 {"grupos":[{"id":"<grupo>","nombre":"<nombre>","activo":true|false|null,"faltan":["<timer>"],"timers":["<timer>"]},...],"maestro":true,"aviso":"<aviso>"}` o `{"error":"..."}`: estado actual del auto_fondo (auto_fondo.py). `grupos`: cada grupo que define lo que corre solo (`jefes`, `modelos`, `laboratorio`, `red`, `orden`, `clips`) con su `id`, `nombre`, `activo` (`true`=todos activos, `false`=al menos uno desactivado, `null`=sin instalar), `faltan` (si activo es false/null, los que no están instalados) y `timers` (los timers que la definen). `maestro` es `true` si ningún grupo está `false` (todos activos o sin instalar). `aviso` es `null` o una cadena con un aviso (ej. `"jefe@astra queda parado: hay una sesión de Code abierta"`). GET no cambia nada. Sesión normal; va por el puente.

### `POST /api/auto`
`{"accion":"pausar"|"reactivar","grupo":"<id>"|"todo"}` -> `200 {"grupos":[{"id":"<grupo>","nombre":"<nombre>","activo":true|false|null,"faltan":["<timer>"],"timers":["<timer>"]},...],"maestro":true,"aviso":"<aviso>"}` o `{"error":"..."}`: cambia el estado de uno o todos los grupos (`pausar` desactiva, `reactivar` activa). Si `grupo` no existe o `accion` es inválida: `400 {"error":"code","texto":"..."}` (como el resto de las rutas por el puente). POST devuelve el nuevo estado (igual que GET) para que la UI actualice la tarjeta sin un pedido extra. Sesión normal; va por el puente.

### `GET /api/ajustes/ceo` (con sesión)
`200 {"agente":"astra","modelo":"auto","pensar":"auto","pensar_max":10,"gasto_pensar":0,"mandato":null,"presencia":"activo"}`. Ajustes del CEO en el chat del día: `agente` (`"ceo"` si lo atiende el CEO en prueba, `"astra"` el asistente de siempre), `modelo` (modelo de opencode del CEO, `"auto"` = el de por defecto), `pensar` (`"auto"`|`"preguntar"`|`"nunca"`, política de consulta a Opus), `pensar_max` (tope diario de pensar, 1 a 50), `gasto_pensar` (consultas de hoy ya hechas), `mandato` (texto del mandato "seguí solo" vigente o `null`) y `presencia` (`"activo"`|`"intermedio"`|`"ausente"`|`"autonomo"`). Sin sesión: `401`.

### `POST /api/ajustes/ceo` (con sesión)
Aplica solo las claves presentes y responde `200` con el mismo dict del GET. Claves: `{"agente":"ceo"|"astra"}` (igual que `/cerebro ceo`|`/cerebro astra`: cambia quién atiende el chat del día y arranca sesión nueva), `{"pensar":"auto"|"preguntar"|"nunca"}`, `{"pensar_max":5}` (entero de 1 a 50), `{"modelo":"<texto no vacío>"}` (se guarda y, si hay sesión viva del chat, se aplica a esa sesión) y `{"limpiar_mandato":true}` (termina el mandato vigente). Valor inválido: `400 {"error":"invalido","texto":"<motivo>"}` sin cambiar nada. Sin sesión: `401`; sin `X-CSRF`: `403`; sin callback del lado del bot: `501 no_soportado`.

### `GET /api/encargos` (con sesión)
`200 {"encargos":[{"id":"e1a2b3c4","sesion":"<id de la sesión de Code>","objetivo":"...","estado":"trabajando","creado":"<iso>","actualizado":"<iso>","ultimo":"...","pregunta":false},...]}`. Tarjetas de encargos del chat: los encargos del CEO activos (`delegada`, `esperando`, `respondida`, `trabajando`) y los que terminaron hace menos de 12 horas (`reposo` = entregó su informe, `fallada`, `cancelada`), el más nuevo primero. `pregunta` es verdadero si el Orchestrator espera una respuesta del dueño. Los encargos terminados (`reposo`, `fallada`) llevan `verificado`: `{"cmd": "<última prueba que corrió>", "ok": true|false}` o `null` si no corrió ninguna (la deduce el servidor de los comandos de prueba que corrió el Orchestrator); los demás no traen la clave. Sin sesión: `401`; sin callback del lado del bot: `501 no_soportado`.

### `GET /api/memoria` (con sesión)
`200 {"entradas":[{"id":"#1","texto":"...","tipo":"hecho","estado":"activa","nivel":"libre","fuente":"visor","ts":"<iso>","tema":null,"entidades":["Tomás"],"vecinos":["#2"]},...]}`. Visor de memoria (MEM-3): lo guardado, ordenado por id numérico ascendente. Cada entrada lleva `id`, `texto` (si es de nivel `claude`, el texto completo del privado, que solo ve el dueño), `tipo`, `estado` (`"activa"` o `"cuarentena"` si lo inferió el modelo sin confirmar), `nivel`, `fuente`, `ts`, `tema`, `entidades` (nombres propios del texto) y `vecinos` (ids de las entradas que comparten al menos una entidad; simétrico, sin repetidos ni sí misma; una entidad en más de 4 entradas no genera vecinos). Sin sesión: `401`; sin callback del lado del bot: `501 no_soportado`.

### `POST /api/memoria` (con sesión)
`{"olvidar":"#1"}` o `{"confirmar":"#2"}` -> `200 {"entradas":[...]}` (igual que el GET, ya actualizado). Olvida o confirma (saca de cuarentena) la entrada indicada. Si el id no existe o el pedido no trae ninguna de las dos claves: `400 {"error":"invalido","texto":"<motivo>"}` (`"pedido inválido"` si no trae `olvidar` ni `confirmar`). Sin sesión: `401`; sin `X-CSRF`: `403`; sin callback del lado del bot: `501 no_soportado`.

### `GET /api/informe/asset?ruta=&src=`
`200 {"mime":"image/png","tam":<bytes>,"b64":"<base64>"}` o `200 {"error":"<motivo>"}`: una imagen de un
informe, para el `![]()` del markdown. `ruta` es el `.md` relativo a la carpeta de informes y `src` la
imagen relativa a ese `.md`. Sólo `.png`, `.jpg`, `.jpeg`, `.webp` y `.gif`, hasta 3 MB, y **sólo dentro**
de la carpeta de informes: `..`, rutas absolutas y otros tipos dan `{"error"}`. Sesión normal (como
`/api/informes`); va por el puente porque la carpeta de informes es de `dev`.

### `GET /api/code/modelos_oc`
`200 {"modelos":[{"id":"auto","nombre":"Auto","variantes":["low","high"]}]}`: los modelos de opencode (provider `opencode`) que puede usar una sesión Orchestrator, con los `variants` (esfuerzo) de cada uno; `variantes` vacío = ese modelo no tiene esfuerzo. Suma `"maquinas":["servidor","pca"]`: las máquinas con servicio de Orchestrator; servidor siempre, y las demás (pca) cuando el server las tiene en `maquinas.json`. pca llega por un túnel SSH server→pca al `serve` de la máquina, que queda en `127.0.0.1:49376` del server. Caché de 60 s en el puente.

### `GET /api/code/eventos?id=&desde=<seq>&espera=25` (long-poll)
`200 {"seq","epoca","items":[item],"sesion":resumen,"cupo","cola":["<item id>"]}` (`epoca`: cambia en cada arranque del puente; si cambia, `seq` volvió a 0 y los ids de los mensajes mandados en vivo cambian, así que la app descarta lo que tiene y pide `desde=0`; cada item trae `ts`, la hora en que pasó): solo los items que cambiaron después de `desde`, cada uno en su última versión (reemplazar por `id`). Si la sesión se relevó por contexto viene además `"siguio_en":"<id>"`: la charla (con lo anterior y el divisor `rotacion`) sigue en esa sesión, la app pasa a `#code=<id>` sin dejar historial y la vieja no sale en `/api/code/sesiones`. Items por `tipo`: `usuario {texto, imagenes, estado: enviando|enviado|cola|recuperado|fallo}`, `texto {texto}` (markdown), `pensamiento {texto, segundos}`, `herramienta {nombre, entrada, salida, estado: preparando|corriendo|ok|error, padre}` (`padre` = herramienta Agent del subagente), `subagente {herramienta, descripcion, agente, prompt, estado, ultimo, usos, tokens, resumen, fondo, inicio, actividad}` (`fondo` = si va en segundo plano, `inicio` = epoch del arranque, `actividad` = texto de avance; en Claude, `ultimo`/`actividad`/`usos`/`tokens` salen de `system/task_progress`, y el texto propio del subagente no viaja), `fondo {id, herramienta, descripcion, estado: corriendo|completed|failed|killed|cortada, salida, inicio}` (`salida` = las últimas 3 líneas, `inicio` = epoch del arranque), `permiso {rid, herramienta, nombre, descripcion, entrada, siempre, agente, estado: pendiente|permitido|siempre|rechazado|vencido}`, `pregunta {rid, preguntas, estado, respuestas}`, `plan {rid, plan, estado}`, `error {texto}`.

En Orchestrator la pregunta del agente llega como form de opencode (`form.created` con `metadata.kind == "question"`, y `form.replied`/`form.cancelled` la cierran): se muestra como el mismo item `pregunta` (id `p:<tool.id>`, `rid` = id del form) y la herramienta `question` no deja tarjeta propia. `POST /api/code/responder` la contesta por `/form/<rid>/reply` (el `answer` va con la key de cada campo, `multiselect` como lista) o la cancela por `DELETE /form/<rid>?message=`.

### `POST /api/code/mandar`
`{"id","texto","imagenes":[{"mime":"image/jpeg","datos":"<base64>"}]}` (hasta 4, 8 MB el pedido) -> `200 {"item"}`. Si hay un turno andando, queda en la cola.

### `POST /api/code/ejecutar`
`{"id","comando":"<comando>","modo":"auto|sandbox|dev|sudo"}` -> `200 {"item"}` **enseguida**: el comando corre en segundo plano en el server (donde vive
`code_puente.py`) y el item `{tipo:"comando", comando, salida, estado, modo, incluir}` se va completando solo por los eventos
(`salida` en vivo; al terminar `estado: ok|error`, `rc`, `dur` en segundos, `cortado`). `estado` es `corriendo` | `ok` | `error` | `terminal`.
`terminal` = no se corrió porque pide clave, editor o pantalla (`sudo`, `su`, `nano`, `less`, `ssh` sin `-n`, consola de python/node, `git commit`
sin `-m`, `docker -it`, `read -s`...): el item trae `motivo` y la app ofrece "Abrir en la terminal" (el permiso `code` no tiene terminal: solo copiar).
Tope de 10 min por comando. No se envía a opencode/Claude. Pide permiso `"todo"` o `"code"`.

`modo` (opcional, default `auto`): `auto` corre en sandbox y, si el comando toca fuera de la carpeta de la sesión (servicios, paquetes, `git push/pull`,
rutas absolutas o `~` con verbos que escriben), como `dev`; `sandbox`; `dev` (sin sandbox); `sudo` (como root, no se detecta nada). `dev` y `sudo` los puede usar
cualquier cuenta con acceso a Code, Invitado incluida (decisión explícita del dueño, 2026-11-14). `sudo` pide la ventana abierta: sin ella `403 {"error":"sudo_clave"}`.
Una cuenta no dueña (Invitado) corre como su usuario Linux, con el `cd` a la carpeta de la sesión hecho adentro y probando la grafía tal cual, NFC y NFD
(el acento compuesto o descompuesto no cambia la carpeta).

### `POST /api/code/sudo`
`{"clave":"<clave del panel>"}` -> `200 {"minutos":10}`: abre la ventana de sudo de esta sesión (10 min desde el último comando sudo; en memoria, reiniciar el server la cierra). Pide huella y la clave del propio usuario (Invitado también puede). Clave mala: `401 {"error":"clave"}` con el mismo freno de intentos que el login.

### `POST /api/code/responder`
`{"id","rid","decision":"si|siempre|no","mensaje":"(si no)","respuestas":{"<pregunta>":"<label o texto>"}}` -> `200 {}`.

### `POST /api/code/encargo`
`{"texto":"<qué tiene que hacer el laboratorio>"}` -> `200 {"ruta","id"}`: el pizarrón deja un encargo en la cola del laboratorio. Escribe un `.md` en `~/lab/encargos/` del server (`LAB_ENCARGOS` lo cambia) con la forma que `~/lab/lab.py` levanta en `candidatos()` (`id:` + `estado: nueva` + el `### ` con el título después), así que el laboratorio lo toma solo en su próxima corrida: acá no se lanza nada. `ruta` es el nombre del archivo (`<YYYY-MM-DD> <slug>.md`, con `(2)`, `(3)`… si ya existe) y `id` es `E-<YYYYMMDD>-<n>`, el siguiente número libre de ese día. El título es la primera línea del texto, recortada a 80. Si el texto tiene menos de 10 caracteres o más de 4000, `400 {"error":"code","texto":"..."}` (como el resto del modo Code).

### `POST /api/code/accion` y `POST /api/code/ajustar`
`{"id","accion":"parar|cerrar|mandar_ya|recuperar","item"}` (`recuperar` devuelve `{"texto"}`). `{"id","modelo"|"modo"|"esfuerzo"}` -> `200 {"sesion"}` (el esfuerzo relanza claude con `--resume`). En una sesión Orchestrator el agente (`modelo`) es fijo; se ajustan `"oc_modelo"` (cambia el modelo y vuelve el esfuerzo al de por defecto), `"variante"` (el esfuerzo del modelo actual, `""` = por defecto) y `"modo"` (reemplaza las reglas de permisos de la sesión viva). Claude rechaza `oc_modelo` y `variante`.
`cerrar` borra la ficha SIEMPRE (también si el parar falla: proceso resistente o túnel caído) y responde `200 {}`; si el parar falló, `200 {"aviso": "<texto de la falla>"}`.

### `GET /api/code/comandos?id=`
`200 {"comandos":[{"nombre","texto","args"}]}`: comandos y skills de la sesión (los da claude al arrancar; en Orchestrator, los de opencode, pedidos la primera vez). Un mensaje de Orchestrator que empieza con `/<comando>` corre ese comando de opencode.

### `GET /api/code/proy_lista`
`200 {"proyectos":[{id,nombre,maquina,carpeta,creado,sesiones:[ids],ultimo,recursos:[{id,tipo,titulo,creado,largo?}]}]}`: los proyectos del usuario cuya máquina está en su alcance, con las sesiones vivas dentro de su carpeta. Ordenados por el último acceso, el más nuevo primero. Con permiso `"code"` solo se ven los proyectos de esa máquina y con alcance sobre ella. Los recursos del proyecto vienen listados, pero los planes no traen `texto` (solo `largo`); el texto sale con `POST /api/code/proy_rec_ver`.

### `POST /api/code/proy_nuevo`
`{"nombre","maquina","carpeta"}` -> `200 {"proyecto":{id,nombre,maquina,carpeta,creado}}`. `nombre`: entre 1 y 60 caracteres; `maquina`: debe estar en el alcance del usuario y existir; `carpeta`: ruta válida para esa máquina (misma reglas que `op_crear`). No se crea ninguna sesión. Falla con `{"texto":...}` en español si el nombre está vacío, la máquina es inválida, la carpeta no existe o ya hay un proyecto con esa máquina y carpeta.

### `POST /api/code/proy_borrar`
`{"id"}` -> `200 {"ok":true}`. Borra un proyecto del propio usuario (si no es suyo o no existe, falla con "No encontré ese proyecto."). No toca sesiones ni carpetas.

### `POST /api/code/proy_rec_agregar`
`{"id","tipo","titulo",...}` -> `200 {"recurso":{id,tipo,titulo,creado,...}}`. Agrega un recurso al proyecto (propio y dentro del alcance). `tipo`: `"plan"` (requiere `texto`, hasta 20000 chars), `"fuente"` (requiere `ref` URL http/https), `"imagen"` o `"archivo"` (requieren `ref` con forma `/api/archivo/<id>`). `titulo`: 1 a 80 caracteres. Tope de 100 recursos por proyecto. Falla con `{"error":"code","texto":...}` si algo no valida.

### `POST /api/code/proy_rec_borrar`
`{"id","rid"}` -> `200 {"ok":true}`. Borra un recurso del proyecto propio. Falla si no existe.

### `POST /api/code/proy_rec_ver`
`{"id","rid"}` -> `200 {"recurso":{...}}`. Devuelve el recurso completo; los planes incluyen `texto` (que no viene en `proy_lista`, donde solo sale `largo`).

### `POST /api/proyecto_subir`
Multipart `multipart/form-data` con `archivo` (obligatorio), `proyecto` (id, obligatorio) y `titulo` (opcional, default: nombre del archivo). Sube el archivo al proyecto y devuelve `200 {"recurso":{id,tipo,titulo,creado,...}}`. Tipo `imagen` si el mime es jpeg/png/webp, si no `archivo`. El archivo queda disponible en `/api/archivo/<id>`. También entra en `RUTAS_CODE` (permiso `"code"`).

## Push (Web Push)

### `GET /api/push/clave`
`200 {"clave":"<VAPID pública, base64url>"}`.

### `POST /api/push/suscribir`
Con sesión. Cuerpo: el `PushSubscription.toJSON()` del navegador: `{"endpoint":"https://fcm.googleapis.com/...","keys":{"p256dh":"...","auth":"..."}}`. `200 {}`. El `endpoint` tiene que ser de un servicio de push conocido (`fcm.googleapis.com`, `push.services.mozilla.com`, `push.apple.com`, `notify.windows.com`); otro host: `400`.

### `POST /api/push/baja`
`{"endpoint":"..."}` -> `200 {}`. Solo borra la suscripción del propio usuario.

### `GET/POST /api/push/niveles`
Solo del dueño (no entra en las rutas de permiso `code`). `GET` -> `200 {"niveles":{clase:nivel},"opciones":["siempre","pedido","nunca"]}` con el nivel efectivo de cada clase de aviso de Code. `POST` con `{"niveles":{clase:nivel}}` guarda los cambiados y responde igual que el GET; ignora las clases que no existen y los niveles que no están en `opciones`; sin `niveles` dict -> `400 {"error":"invalido","texto":"Faltan los niveles."}`. Defaults: `permiso`, `pregunta`, `error` -> `siempre`; `termino` -> `pedido` (solo suena si la sesión del aviso es de algún encargo); `cupo`, `mostro`, `otro` -> `nunca`. Clase desconocida o nivel inválido guardado: cae al default.

### Payload que manda el server (cifrado aes128gcm), JSON
```json
{"titulo":"Clip listo para publicar","texto":"Campaña A, tramo 06.","mensaje":410,"aviso":32}
```
`sw.js` lo muestra con `tag` = `aviso-<id>` (así un reintento no duplica). Al tocarlo abre `/#m=410` (enfoca la app si ya está abierta). Si llega sin `mensaje`, abre `/#avisos`. Los de Code traen `"code":"<id de sesión>"` (tag `code-<id>`, abre `/#code=<id>`) y `"siempre":true` cuando Claude te necesita: ese sale aunque la app esté a la vista.
Desde UI-PULIDO (2026-11-03) los de Code traen el título de la sesión como `titulo`, el cuerpo en castellano
(`app_web.texto_aviso_code`: "Pide permiso para usar una carpeta fuera del proyecto: ~/notas/…", "Terminó. Tocá para ver
qué hizo.") y `"clase"`: `permiso` | `pregunta` | `termino` | `error` | `cupo` | `otro`. `sw.js` elige con ella el ícono
grande (`/icons/aviso-{permiso,necesita,listo,error}.png`: el punto con brillo de la app en ámbar, azul, verde o rojo),
`requireInteraction` y la vibración; el `badge` sigue siendo el disco de `/icons/badge-96.png` (el dueño lo quiere así). La app cierra la notificación de una sesión al abrirla y las de avisos al entrar al Chat o a Avisos.

## Compartir (Web Share Target)
`manifest.json` declara `share_target` con `action:"/"`, `method:"GET"` y los parámetros `title`, `text`, `url`. Android abre `/?title=...&text=...&url=...`. La app (después de entrar, si hace falta) los junta en un texto, lo manda por `POST /api/chat` una sola vez y limpia la URL. **No hace falta ninguna ruta `/compartir` en el server**: alcanza con que `/` sirva `index.html` con los parámetros.

## Armado (fichas, piezas y pedidos)
Datos en `fichas.py` (SQLite de la app), rutas en `fichas_web.py`. Los dos usuarios (dueño y Invitado, permiso `code`) ven y operan
todo, **también precios y proveedor** (decisión 2026-11-12: `docs/INVITADO.md` no dice que la plata sea solo del dueño). Borrar es solo del
dueño (`403 prohibido` para Invitado). El modo visión puede leer. Errores de datos: `400 invalido {"texto"}`; id que no existe: `404`.
Pieza: `{"id","nombre","cantidad","ubicacion","precio","proveedor","link","precio_fecha","nota","actualizado"}`. Ficha: `{"id","nombre",
"descripcion","estado":"borrador|lista","aviso","materiales":[{"pieza","nombre","cantidad","ubicacion","stock"}],"pasos":[{"texto","imagen"}],
"herramientas":[""],"tiempo_min","notas_prueba"}`. Pedido: `{"id","ficha","ficha_nombre","cantidad","para","estado":"pendiente|armando|listo|entregado",
"creado","actualizado","descontado","tildes":{"m":[ids de pieza],"p":[índices de paso]},"necesita":[{"pieza","nombre","ubicacion","necesita","stock","falta"}],"faltan":[…]}`.
- `GET /api/fichas/todo` → `{"piezas":[…],"fichas":[resumen],"pedidos":[…]}` (resumen de ficha: `id,nombre,estado,descripcion,aviso,n_materiales,n_pasos,tiempo_min`; pedidos activos más los últimos 20 entregados).
- `GET /api/fichas/ficha?id=` → la ficha. `GET /api/fichas/pedido?id=` → el pedido con `"ficha"` (completa).
- `POST /api/fichas/pieza {"id"?,…campos}` crea (sin `id`) o edita; con `"sumar": n` ajusta el stock (se puede combinar con otros campos) → la pieza.
- `POST /api/fichas/ficha_guardar {"id"?,…campos}` → la ficha. `POST /api/fichas/pedido_nuevo {"ficha","cantidad","para"}` → el pedido (solo fichas `lista`).
- `POST /api/fichas/pedido_estado {"id","estado"}` → el pedido. Pasar a `listo`/`entregado` descuenta el stock (nunca bajo 0) y agrega `"faltaron":[{"nombre","faltaron"}]`; la app pide confirmar antes.
- `POST /api/fichas/pedido_deshacer {"id"}` repone lo descontado y vuelve a `armando`. `POST /api/fichas/pedido_tildar {"id","tipo":"m|p","clave","valor":true|false}`.
- Solo dueño: `POST /api/fichas/pieza_borrar`, `/api/fichas/ficha_borrar`, `/api/fichas/pedido_borrar` con `{"id"}` → `{"ok":true}`.

## Tareas programadas
Datos y lógica en `programadas.py` (SQLite de la app), rutas en `programadas_web.py`, herramientas de Astra en `programadas_tools.py`. Una tarea
programada es un encargo guardado con cuándo corre: al llegar la hora el loop del server (`bot.vigilar_equipo`, cada 15 s) lo lanza con
`ceo.encargar` (Orchestrator, aparece en el Pizarrón como cualquier encargo con `"programada": <id>`) y `ceo.vigilar` avisa preguntas e informe.
**Solo el dueño** (permiso `todo`) las crea y toca; vision las lee; Invitado (permiso `code`) recibe `403` en todas, también en las de lectura. Errores
de datos: `400 invalido {"texto"}`; tarea inexistente: `404`. Hora siempre de Argentina, sin zona.
Tarea: `{"id","titulo","texto","modo":"normal|lectura","repeticion":"una|diaria|dias|semanal|mensual","hora":"HH:MM","fecha":"AAAA-MM-DD" (solo una),
"dias":[0..6, lunes=0] (dias y semanal), "dia_mes":1..31 (mensual; si el mes es más corto, su último día),"activa","proxima","ultima","ultimo_estado":
"|corriendo|esperando|ok|fallo|cancelada","ultimo_resultado","fallos","creado"}`. Corrida: `{"id","prog","inicio","fin","estado":"corriendo|esperando|ok|fallo|cancelada|saltada",
"resultado","tid" (encargo),"sesion" (se abre en #code=<sesion>),"manual"}`.
Reglas: si el server estuvo apagado y se pasó la hora corre UNA vez al volver si pasaron menos de 6 h, si no se saltea (corrida `saltada` con el motivo);
nunca dos corridas de la misma tarea a la vez (la nueva queda `saltada`); mínimo 15 min entre corridas; máximo 20 tareas activas; 3 fallos seguidos la
pausan y avisan; si ya hay 3 encargos activos espera su turno sin contar fallo. `modo:"lectura"` abre la sesión en modo `plan` (cada edición o comando pide permiso).
Una tarea que pregunta algo queda `esperando` y avisa con botones: el CEO autónomo no la contesta solo. No puede desplegar, borrar, publicar, gastar ni escribir a terceros (va escrito en el encargo).
- `GET /api/programadas` → `{"ahora","maximo","programadas":[tarea]}` (activas primero, por próxima corrida). `GET /api/programadas/ver?id=` → la tarea con `"corridas":[las últimas 10, nuevas primero]`.
- `POST /api/programadas/guardar {"id"?,…campos}` crea (sin `id`) o edita (solo los campos enviados) → la tarea.
- `POST /api/programadas/pausar {"id","activa":true|false}` → la tarea (reanudar recalcula la próxima desde ahora y reinicia `fallos`).
- `POST /api/programadas/correr {"id"}` lanza ahora sin mover la próxima → la tarea con la corrida `manual`. `POST /api/programadas/borrar {"id"}` → `{"ok":true}` (la app pide confirmar).

## Estudio (especialidades, subida de material y trabajos)
Solo el dueño (permiso `todo`; visión solo lee; Invitado recibe 403). Corre en `estudio.py` dentro del puente (`code_puente`, usuario dev); las rutas web están en `estudio_web.py`.
- `GET /api/estudio` → `{"tope","especialidades":[{tema,titulo,estado,para,piezas,flujo,acepta,entrada}]}` (una tarjeta por especialidad, leída de la red real de `especialidades.py`). `GET /api/estudio/trabajos?tema=&proyecto=` → `{"trabajos":[…]}`. `GET /api/estudio/proyectos?tema=` → `{"contrato":bool,"proyectos":[{proyecto,etapa,estado,espera_aprobacion}]}` (`[]` y `contrato:false` si la especialidad no implementa el contrato de abajo).
- Subida por partes de ~4 MB, reanudable: `POST /api/estudio/subir/iniciar {"tema","nombre","tam","proyecto"?}` → `{"id","parte","total","recibidas":[…]}` (la misma subida a medias se retoma); `POST /api/estudio/subir/parte?id=&i=` (cuerpo crudo) ; `POST …/subir/cerrar {"id"}` → `{"nombre","trabajo","bytes"}`; `POST …/subir/cancelar {"id"}`. Nombre sin rutas, tipo por lista blanca de la especialidad, tope `ESTUDIO_TOPE`, espacio libre verificado; nada de lo subido se ejecuta (modo 0640). `POST /api/estudio/aprobar {"tema","trabajo","formatos"?,"proyecto"?}`. `GET /api/estudio/archivo?tema=&trabajo=&nombre=&proyecto=` con `Range`.
- **Contrato con la especialidad** (lo implementa cada especialidad; Estudio NO conoce rutas de disco fuera de `estudio.carpetas`, el único adaptador): si el kit trae `scripts/estudio_contrato.sh`, Estudio lo ejecuta (`bash`, sin shell, 15 s, stdout JSON, exit 0):
  - `estudio_contrato.sh donde <proyecto>` → `{"entrada": "<ruta absoluta dentro de ~>", "salida": "<ruta absoluta dentro de ~>"}`: dónde va el material del proyecto (p. ej. `~/videos/<proyecto>/01_material`). Estudio crea las carpetas si faltan y rechaza lo que salga de `~`.
  - `estudio_contrato.sh proyectos` → `{"proyectos":[{"proyecto":"<nombre sin rutas>","etapa":"02_ver","estado":"listo|en_curso|error","espera_aprobacion":true|false}]}`: qué proyectos hay, en qué etapa están y cuál espera aprobación del dueño (control humano entre etapas). Forma ICM (icm-architect, 2026-12-07): un proyecto es una carpeta con `CONTEXT.md` en la raíz (los viejos, `MAPA.md`) y una `NN_etapa/CONTEXT.md` por etapa (los viejos, `contexto.md`); el kit lee los dos nombres con `_icm/estado.py` (una etapa está hecha con su salida, `check.md` en `pass` y, si pide al dueño, `APROBADO`). La red tiene `AGENTS.md` (entrada) y `CONTEXT.md` (índice) generados por `especialidades.py`, y las piezas en `_shared/` (antes `_piezas/`, que se sigue leyendo).
  - `estudio_contrato.sh entregas <proyecto>` → `{"entregas":[{"id":"<sin rutas>","nombre","version","resumen","video":"<ruta absoluta en ~>","hoja":"<ruta absoluta en ~>","formato":"vertical|horizontal (opcional, default horizontal)","aprobable":true|false (opcional),"aviso":"<una línea, opcional>"}]}` (`video` puede venir vacío si hay `hoja`: la previa de un clip es solo su hoja de cuadros; `aprobable` deja aprobar esa entrega aunque la etapa no espere al dueño): lo que hay para mirar, de cualquier kit (no solo videos). Estudio lo muestra como trabajos del proyecto (`GET /api/estudio/trabajos?tema=&proyecto=`) y sirve la hoja (`nombre=hoja_final_h.jpg`) y el video (`nombre=final_h.mp4`) de `GET /api/estudio/archivo?...&proyecto=`: la ruta sale de esta lista (validada dentro de `~` y existente), nunca del cliente.
  - `estudio_contrato.sh aprobar <proyecto> <id de la entrega>` → `{"aprobado":"<etapa>"}` o `{"error":"..."}` (el kit `clientes` con `previa-NN` corre `dirigir.py aprobar_previa <proyecto> NN --por dueño`): el kit escribe el archivo de aprobación de la etapa que espera al dueño (`APROBADO`). `POST /api/estudio/aprobar {tema, proyecto, trabajo: <id de una entrega>}` lo delega acá; un trabajo que no es una entrega sigue el camino viejo (corte.txt + render). Test: `test_estudio.py` (bloque 14) y `app_dev/estudio_proyecto_check.js` (proyecto de prueba, nunca el real).
  - Sin el script, o si falla, se usan las rutas actuales (`~/videos/{entrada,salida}`, `~/estudio/<tema>/{entrada,salida}`): no se rompe nada mientras la especialidad no lo implemente. Test: `test_estudio.py` (bloque 13).

## Cuentas (ventanilla de login)
Solo el dueño (permiso `todo`; visión y Invitado reciben 403, también en los GET: las capturas muestran datos privados). Las rutas están en `cuentas_web.py`; las ops corren en `cuentas.py` dentro del puente (`code_puente`, usuario dev, dueño del Chromium de opencli). El texto de `/escribir` (la contraseña) nunca se loguea ni se guarda.
- `GET /api/cuentas?id=` → `{"pedidos":[{id,servicio,cuenta,motivo,por,estado,creado,actualizado}],"servicios":[{servicio,oauth}],"cuentas":[{cuenta,servicio,lista,guardada}]}` (con `id`, solo ese pedido; `estado` ∈ `abierta|lista|cerrada`; `cuentas` son las cuentas conocidas por los pedidos y `lista` es el estado del último pedido de esa cuenta; `guardada` dice si hay usuario y clave cifrados en disco, nunca los devuelve).
- `GET /api/cuentas/pantalla?id=` → `200 image/png` (la pestaña de login en vivo) con `Cache-Control: no-store`. El pedido tiene que estar `abierta`; si no, 400.
- `POST /api/cuentas/pedir {"servicio","motivo","por","cuenta"?}` → `{"id","link","estado"}` (abre la pestaña de esa cuenta y avisa a la app; `cuenta` es el perfil de opencli, `^[a-z0-9][a-z0-9-]{0,29}$`, por defecto el servicio; si no empieza con `<servicio>` se le antepone `<servicio>-`; `principal` no se puede y Correo lo ignora). Si la cuenta ya tiene credenciales guardadas y el servicio entra solo, intenta el login antes de avisar: si queda `lista`, devuelve `estado:"lista"` y NO manda aviso; si no, avisa como siempre. Los agentes usan la sesión con `OPENCLI_PROFILE=<cuenta> opencli ...`.
- `POST /api/cuentas/tocar {"id","x","y"}` con `x` e `y` normalizados 0..1 → `{"ok":true}`.
- `POST /api/cuentas/escribir {"id","texto"}` (1..500 caracteres) → `{"ok":true}`; el texto no se guarda ni aparece en logs.
- `POST /api/cuentas/tecla {"id","tecla"}` con `Enter|Backspace|Tab|Escape` → `{"ok":true}`.
- `POST /api/cuentas/listo {"id"}` → `{"ok":true,"estado":"lista"}` si el servicio ya tiene sesión; si no, `{"ok":false,"texto":"..."}`.
- `POST /api/cuentas/cerrar {"id"}` → `{"ok":true}` (cierra la pestaña; en un pedido oauth no hay pestaña).
- Correo (`oauth`): Google rechaza el Chromium del server, así que `pedir correo` no abre pestaña: el pedido trae `"oauth":true` y `"url_oauth"` (consentimiento de Google; `GET /api/cuentas` la devuelve para el botón "Abrir Google"). El dueño la abre en su celu; Google lo manda a `http://localhost:8080/?code=...` (da error en el celu: es esperado) y pega esa dirección en la app. `pantalla/tocar/escribir/tecla/listo` sobre un pedido oauth responden error ("Este pedido se aprueba desde Google.").
- `POST /api/cuentas/codigo {"id","url"}` (`url` 1..2000 caracteres: la dirección pegada o solo el `code`) → `{"ok":true,"estado":"lista"}`; el pedido tiene que estar `abierta` y ser oauth. Sin code en la dirección o si Google rechaza el canje, error con texto fijo (nunca incluye el code ni la respuesta de Google; el code y el token no se guardan en `pedidos.json`).
- `POST /api/cuentas/credenciales {"id","usuario","clave"}` (`usuario` y `clave` de 1..200 caracteres; el pedido tiene que estar `abierta`, no ser oauth y el servicio tiene que entrar solo, hoy Instagram) → guarda usuario y clave cifrados en `<dir>/credenciales/<cuenta>.bin` (clave Fernet en `<dir>/clave`, ambos 0600) y prueba el login: `{"ok":true,"estado":"lista"}` o `{"ok":false,"texto":"Guardé los datos, pero <Servicio> pide algo más: miralo en la pantalla."}` (típico código 2FA; la pestaña queda abierta). Ni el usuario ni la clave vuelven en ninguna respuesta ni se escriben en `pedidos.json`.
- `POST /api/cuentas/cookies {"id","cookies":[{name,value,domain,path,secure,httpOnly,sameSite,expires}]}` (1..200 cookies, cuerpo hasta 512 KB; el pedido tiene que estar `abierta`, no ser oauth y el servicio con `dominios`: Instagram y Pinterest) → `{"ok":true,"estado":"lista"}` o `{"ok":false,"texto":...}`. Las manda la extensión del dueño (T7). El server descarta las de otros dominios y las pasa por stdin a `cuentas_cookies.py`, que para la unidad de la cuenta, abre el perfil con `--remote-debugging-pipe` (sin puerto de red), las carga y la vuelve a arrancar. Nada se guarda en archivos ni logs.
- `POST /api/cuentas/olvidar {"cuenta"}` → `{"ok":true}`: borra las credenciales guardadas de esa cuenta (`guardada` pasa a `false`).

Cuerpo o id inválido → 400 `{"error":"invalido","texto":...}`. Más de 5 pedidos por segundo → 429 `{"error":"despacio","texto":...}`. Sin sesión → 401; permiso distinto de `todo` → 403 `{"error":"prohibido","texto":...}`.

## API de agentes

`POST /api/agente` (ruta de máquina: sin cookie ni CSRF; `Authorization: Bearer <AGENTE_TOKEN>`; la usa `app_dev/astra_mcp.py`). Cuerpo `{"op", "agente"?, ...}`; `agente` queda como `claude:<valor>` en el log de la herramienta.
- `{"op":"herramientas"}` -> `{"herramientas":[declaraciones]}`, solo `AGENTE_PERMITIDAS` (`clientes`, `pc_trabajo`, `encender_pc`).
- `{"op":"llamar","name","args"}` -> `{"resultado"}`, `{"error"}` o `{"preguntar"}` (el dueño confirma en el chat); otro `name`: 403 `prohibido`.
- `{"op":"avisar","texto"}` -> `{"ok":true}` (aviso con push).
- Sin token o token malo 401; sin `AGENTE_TOKEN` en el server 503; op desconocida 400; más de 30 pedidos por minuto 429 `limite`.

## Estáticos que sirve el server
`/` (`index.html`), `/app.css`, `/app.js`, `/sw.js` (con `Service-Worker-Allowed: /`), `/manifest.json` (`application/manifest+json`), `/icons/*.png`, `/fonts/*.woff2`. CSP sugerida: `default-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; worker-src 'self'; style-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'`. La app no usa estilos ni scripts en línea ni recursos de otros dominios.

### `GET /api/voz?t=<texto>`
`200 audio/mpeg`: ese texto (hasta 600 caracteres) con la voz de Astra clonada (Fish Audio, modelo `s2.1-pro-free`,
`voz.py`), de la caché o generado en el momento (3 a 18 s la primera vez). `400 invalido` sin texto o muy largo;
`503 sin_voz` si no hay `FISH_KEYS`, falta el clip o Fish no respondió con ninguna key. La app lo usa en "Escuchar" con
`<audio src>` (mismo origen: la CSP no deja `blob:`), trozo por trozo con los cortes de `partirFrases`; ante error o
15 s sin arrancar, sigue con la voz del navegador. El briefing se pregenera con `voz.trozos` antes del push.

### `GET /api/aviso/voz?id=<id>`
`200 {"texto"}`: versión hablada del aviso (1 a 3 oraciones sin código ni rutas, de usted; Gemini vía `ia.aviso_hablado`, caché kv `aviso_voz:<id>:<hash>`). `400 invalido` id no entero, `404 no_existe`, `503 sin_voz_aviso` si Gemini falla o tarda (>8 s): el cliente usa su limpieza local. Entra el token de agente.

### `GET /api/dictado` · `POST /api/dictado`
Dictado del micrófono (`dictado.py`, Groq Whisper `whisper-large-v3-turbo` con las `GROQ_KEYS` del server).
`GET` → `200 {"whisper": true|false}`: si el server transcribe. `POST` con el audio crudo del `MediaRecorder` como cuerpo
(`Content-Type: audio/webm`, `audio/mp4`, `audio/ogg`…; hasta 8 MB) y `X-CSRF` → `200 {"texto": "¿Qué tengo para
mañana? Anotá la prueba."}`, ya puntuado (comas, puntos, ¿?, ¡!; las alucinaciones típicas sobre silencio salen como
`""`). `400 invalido` sin audio o muy largo; `503 sin_dictado` sin keys o si Groq no respondió con ninguna. Solo
permiso `todo` (el usuario de Code recibe 403). Sin Whisper (503, 403 o sin `MediaRecorder`) la app dicta con el
`SpeechRecognition` del navegador y le pone la puntuación ella (`app/dictado.js: puntuar`). El fake lo cumple; con
`FALSO_DICTADO=navegador` contesta como un server sin Whisper.

### astra-mostrar: `GET /api/code/mostrado` · `POST /api/code/mostrar_responder`
Un agente de Code corre `astra-mostrar` (`astra_mostrar.py`, en `~/.local/bin` de dev) y el pedido aparece en la charla
como un ítem de `/api/code/eventos`:
`{"id":"m:<pedido>","tipo":"mostrar","sub":"archivo|galeria|pelicula|elegir|comparar|checklist|grafico","texto":"…",
"archivos":[{"f":"<archivo>","nombre":"captura.png","mime":"image/png","tam":18362}],"lista":["ítem del checklist"],
"grafico":{"titulo","tipo":"barras|lineas","etiquetas":[…],"series":[{"nombre","valores":[…]}]},"respuesta":null|{…},"ts":…}`.
- `GET /api/code/mostrado?id=<sesión>&f=<archivo>` → el archivo crudo (imágenes, video, PDF inline; texto como
  `text/plain`; HTML y lo demás como descarga). Con sesión, o sin cookie con `&h=<vence>&t=<firma>` (la URL firmada
  que va en el push, 2 días). Hasta 3 MB. Un relevo copia el ítem a la sesión nueva pero los archivos quedan en la
  carpeta de la anterior: si no están en la de `id`, el puente los busca en las demás del buzón (el nombre es único).
- `POST /api/code/mostrar_responder {"id":"<sesión>","pedido":"<id sin m:>","respuesta":{"opcion":1,"nota":"…"}}` (elegir)
  o `{"respuesta":{"marcas":[{"ok":true|false|null,"nota":"…"}]}}` (checklist) → `{"ok":true,"texto":"Elijo la opción B…"}`.
  `400` si ya estaba contestado. Si el comando no la leyó con `--esperar` en 3 s, le llega a la charla como mensaje del dueño.
- Push: `{"clase":"mostro"|"pregunta","imagen":"<url firmada>"}` para lo mostrado; el "terminó" lleva `imagen` si en ese
  turno mostró una captura. `sw.js` la pone en `image` (Android la muestra grande al desplegar).
- La sesión trae `"rama"` (git de la carpeta, para el panel Detalles).

### El `!` de Code (`POST /api/code/ejecutar`) y las salidas pendientes
Como el `!` de Claude Code: el comando corre ya, sin mensaje de por medio, y su bloque aparece en la charla. La salida terminada queda en la sesión
(`"comandos_pend":["c:…"]` en el resumen) y el puente la pone delante del próximo mensaje que le llega al agente (Claude u Orchestrator:
"Corrí esto en la terminal de la sesión:
```
$ ls -la
…
```

<mensaje>"). Una sesión de otra máquina responde `400` con el aviso.
`POST /api/code/accion` con `{"id","item":"c:…","accion"}`:
- `comando_excluir` / `comando_incluir`: la salida de ese comando NO va / sí va con el próximo mensaje (también vale mientras corre).
- `comando_cortar`: corta el comando que está corriendo (`400` si ya terminó).
- `olvidar_comandos`: descarta todas las pendientes.
"Mandársela ahora" es `POST /api/code/mandar` con `texto:""`: vale sin texto cuando hay salidas pendientes y manda el turno con ellas.
El primer mensaje a un Orchestrator lleva una nota con `astra-mostrar --sesion <id>`.

## Estudios de un proyecto (receta, Fase 16)
- Un proyecto (`/api/code/proy_nuevo`, `proy_lista`) guarda `estudios`: lista de slugs de especialidades que EXISTEN (hasta 8, sin repetir; si no, 400 "La especialidad X no existe"). `POST /api/code/proy_estudios {id, estudios}` la cambia (lista vacía = sin receta); solo proyectos propios.
- Cada alta o cambio deja `_recetas/<proyecto>.md` en la red de especialidades (kits y piezas sin repetir).
- Carpetas de producto (ICM): una por estudio, en la carpeta propia de cada especialidad (`Proyectos en:` de su kit), NO dentro del proyecto; `estudio_contrato.sh` y la página de Estudio no cambian. El proyecto solo nombra qué estudios usa.
- Kits combinados: `op_especialidad` (herramienta `especialidad` de Astra) acepta en `temas` el nombre o el id de un proyecto con receta y carga todos sus estudios juntos. Las sesiones de Code que corren dentro de la carpeta del proyecto reciben, antepuesta a su primer mensaje, una nota con qué kits cargar.
- La app (`app/proyectos.js`): chips de multiselección en el alta y en la ficha; "Crear uno nuevo para…" manda al chat el pedido del método `CREAR.md` v2 (el estudio queda en borrador). Sin permiso de Estudio (Invitado) no se muestra.
