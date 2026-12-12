# Revisión de seguridad de Astra (hallazgos corregidos)

Auditoría propia, de solo lectura, hecha sobre el código antes de corregirlo. Cada hallazgo se clasificó por gravedad, se corrigió con un cambio mínimo y quedó fijado por una prueba automática. **Este documento publica solo lo ya corregido**; lo que sigue abierto en un sistema en uso no se describe aquí.

## Metodología

1. **Mapa de superficie.** Se listaron todas las rutas HTTP, quién puede llamarlas (dueño, invitado, solo lectura, agente) y qué tocan (archivos, procesos, red, base).
2. **Cadenas de privilegio.** En vez de mirar rutas sueltas, se buscó qué cosas que *deberían* pedir un segundo factor (huella, TOTP) se pueden hacer solo con la contraseña, y qué cuentas de menor privilegio llegan a datos de mayor privilegio.
3. **Escenario concreto por hallazgo.** Cada uno se escribió como «quién, con qué credencial, hace qué pedido, obtiene qué», con archivo y línea.
4. **Gravedad.** Crítico: lectura o escritura arbitraria o ejecución con una credencial débil. Alto: se evita un control (segundo factor, aislamiento). Medio: fuga limitada, SSRF ciego, contenido servido con tipo no confiable.
5. **Corrección + prueba.** Todo arreglo trae una prueba que falla sin él (`test_seg_explorador.py`, `test_app.py`, `test_permisos.py`).

## Hallazgos corregidos

### Crítico

**C1. Una cuenta de solo lectura podía descargar cualquier archivo.** La clasificación «solo lectura» permitía todo `GET`, y el explorador de archivos es un `GET`; además esa cuenta heredaba el alcance del dueño. Con su contraseña se podían bajar claves y credenciales del usuario del servicio.
Corrección: la ruta de descarga ya no está en la lista de solo lectura (doble candado) y la descarga exige sesión de terminal (autenticada con passkey). Prueba: `test_seg_explorador.py`.

**C3. Subir archivos al explorador no pedía el segundo factor.** Los demás endpoints de sesiones de código sí lo pedían; este no, y con `reemplazar` podía pisar archivos del usuario del servicio (por ejemplo claves SSH autorizadas o código) y ejecutar como él.
Corrección: subir, bajar y adjuntar exigen la sesión de terminal. Prueba: `test_seg_explorador.py`.

### Alto

**A1. El segundo factor (passkey) se evitaba con la contraseña.** Cualquier sesión abierta con contraseña podía registrar una passkey propia, y esa passkey abría luego la terminal «solo con huella»; no había aviso. El control protegía menos de lo que aparentaba.
Corrección: registrar una passkey vuelve a pedir la contraseña del usuario aunque haya sesión, y deja un aviso de clase `error` al dueño («Huella nueva»). Prueba: sección A1 de `test_app.py` (sin contraseña o con contraseña mala no se crea la fila; con la buena, sí, y llega el aviso).

### Medio

**M2. Archivos servidos «en línea» con el tipo que declaró el cliente.** Un `.html` o `.svg` subido se abría dentro del origen de la app. La política CSP frena los scripts en línea, pero el origen sigue siendo el mismo.
Corrección: solo se muestran en línea los tipos seguros; HTML, SVG y tipos raros se descargan. Prueba: sección M2 de `test_app.py`.

**M3. Documentación interna servida sin sesión.** Cualquier `.md` de `app/` (contrato de la API, guías) era un estático público y revelaba rutas, modelo de permisos y trampas.
Corrección: los `.md` de `app/` responden 404. Prueba: sección M3 de `test_app.py`.

**M8. Suscripción push a cualquier URL (SSRF ciego) y baja de suscripciones ajenas.** El servidor hace `POST` al endpoint que trae la suscripción; aceptaba cualquier `https`. Además, dar de baja borraba por endpoint sin mirar el usuario.
Corrección: solo se aceptan servicios de push conocidos y cada usuario solo da de baja lo propio. Pruebas: secciones M8 de `test_app.py`.

## Controles que ya estaban bien (y siguen cubiertos)

- Login con contraseña derivada (PBKDF2), cookies `HttpOnly; Secure; SameSite=Strict`, token CSRF en cada POST y CSP restrictiva (`default-src 'self'`, sin `unsafe-inline`).
- Passkeys: retos de un solo uso, origen y `rpId` verificados, user-verification obligatoria, contador de firmas que no retrocede.
- Clasificación explícita de cada ruta por tipo de cuenta; una ruta nueva queda cerrada hasta que se clasifica (`test_permisos.py`).
- Despliegue con vuelta atrás verificada (`app_dev/deploy_guard.py`, `test_deploy_guard.py`).

## Lecciones generales

- Un permiso de «solo lectura» definido como «todos los `GET`» es un error de diseño: los `GET` también leen archivos. Conviene una lista blanca.
- Los controles de segundo factor valen lo que valga el camino más fácil para saltarlos: auditar cómo se *registra* el factor, no solo cómo se usa.
- Toda ruta que escribe fuera de la base debe pedir el mismo nivel de autenticación que las demás de su grupo; revisar el grupo completo cuando se corrige una.
- Lo que el servidor hace en nombre del cliente (push, descargas) necesita lista de destinos permitidos.
