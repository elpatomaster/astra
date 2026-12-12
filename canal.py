"""Canal unico de Astra hacia la app: mensajes, avisos y eventos en SQLite. Solo stdlib.

Todo lo que Astra le dice a el dueño pasa por `avisar`: queda como mensaje del chat, genera un Aviso y un push si hace falta.
El long-poll de la app lee `eventos`.
"""
import hashlib
import json
import os
import re
import shutil
import sqlite3
import threading
import unicodedata
import time
from datetime import datetime, timedelta, timezone

import pruebas

AR = timezone(timedelta(hours=-3))
EVENTO_TTL = 86400          # s que se guardan los eventos del long-poll
_cond = threading.Condition()
push = None                 # app_web.py: fn(titulo, texto, mensaje_id, aviso_id)
voz = None                  # app_web.py: fn(texto), pregenera la voz en un hilo (que "Escuchar" salga de la caché)
hook_aviso = None           # bot.py: fn(texto, titulo, clave, sistema, origen), encola el aviso para el CEO autónomo


class Desfasado(Exception):
    """El cursor de eventos de la app es mas viejo de lo que se guarda."""


def ahora():
    return datetime.now(AR).replace(tzinfo=None).isoformat(timespec="seconds")


_esquema_listo = set()     # rutas de base con el esquema ya creado en este proceso
_esquema_lock = threading.Lock()
esquemas_creados = 0       # cuantas veces se corrio _esquema (lo mira el test)


def db():
    c = sqlite3.connect(pruebas.DB, factory=pruebas._Con, timeout=10)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA busy_timeout=10000")
    ruta = os.path.abspath(pruebas.DB)
    if ruta not in _esquema_listo or not os.path.exists(ruta):   # una vez por proceso (y por si borraron el archivo)
        with _esquema_lock:
            if ruta not in _esquema_listo or not os.path.exists(ruta):
                try:
                    c.execute("PRAGMA journal_mode=WAL")   # persistente en el archivo: lectores y escritor no se bloquean
                except sqlite3.DatabaseError:
                    pass
                _esquema(c)
                _esquema_listo.add(ruta)
    return c


def _esquema(c):
    global esquemas_creados
    esquemas_creados += 1
    for sql in (
        "CREATE TABLE IF NOT EXISTS mensajes (id INTEGER PRIMARY KEY AUTOINCREMENT, cid TEXT, rol TEXT, ts TEXT, texto TEXT, "
        "adjunto TEXT, botones TEXT, resultado TEXT)",
        "CREATE TABLE IF NOT EXISTS avisos (id INTEGER PRIMARY KEY AUTOINCREMENT, titulo TEXT, texto TEXT, ts TEXT, "
        "leido INTEGER DEFAULT 0, mensaje INTEGER, clave TEXT, veces INTEGER DEFAULT 1, resuelto TEXT, clase TEXT DEFAULT 'info', sistema INTEGER DEFAULT 0)",
        "CREATE TABLE IF NOT EXISTS eventos (id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT, datos TEXT, ts REAL)",
        "CREATE TABLE IF NOT EXISTS archivos (id INTEGER PRIMARY KEY AUTOINCREMENT, ruta TEXT, nombre TEXT, mime TEXT)",
        "CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)",
        "CREATE TABLE IF NOT EXISTS sesiones (hash TEXT PRIMARY KEY, csrf TEXT, dispositivo TEXT, creado TEXT, expira REAL, "
        "ultimo REAL, credencial TEXT)",
        "CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, nombre TEXT, clave TEXT, alg INTEGER, contador INTEGER DEFAULT 0, "
        "creado TEXT)",
        "CREATE TABLE IF NOT EXISTS suscripciones (endpoint TEXT PRIMARY KEY, p256dh TEXT, auth TEXT)",
        "CREATE TABLE IF NOT EXISTS usuarios (nombre TEXT PRIMARY KEY, hash TEXT, permiso TEXT, maquinas TEXT)",
        "CREATE TABLE IF NOT EXISTS uso (ts TEXT, usuario TEXT, vista TEXT, ms INTEGER)",
        "CREATE UNIQUE INDEX IF NOT EXISTS mensajes_cid ON mensajes(cid) WHERE cid IS NOT NULL",
    ):
        c.execute(sql)
    if "hilo" not in [f[1] for f in c.execute("PRAGMA table_info(mensajes)")]:   # migracion: lo viejo queda en el chat "dia"
        c.execute("ALTER TABLE mensajes ADD COLUMN hilo TEXT NOT NULL DEFAULT 'dia'")
    if "fijado" not in [f[1] for f in c.execute("PRAGMA table_info(mensajes)")]:   # migracion: los mensajes fijados
        c.execute("ALTER TABLE mensajes ADD COLUMN fijado INTEGER NOT NULL DEFAULT 0")
    for tabla in ("sesiones", "passkeys", "suscripciones"):   # migracion: lo de antes es del dueño
        if "usuario" not in [f[1] for f in c.execute(f"PRAGMA table_info({tabla})")]:
            c.execute(f"ALTER TABLE {tabla} ADD COLUMN usuario TEXT NOT NULL DEFAULT 'dueno'")
    if "ultimo" not in [f[1] for f in c.execute("PRAGMA table_info(sesiones)")]:   # migracion: ultimo uso
        c.execute("ALTER TABLE sesiones ADD COLUMN ultimo REAL")
    # migracion: avisos con incidente (clave), clase accion/info y contador
    _cols_av = [f[1] for f in c.execute("PRAGMA table_info(avisos)")]
    if "clave" not in _cols_av:
        c.execute("ALTER TABLE avisos ADD COLUMN clave TEXT")
    if "veces" not in _cols_av:
        c.execute("ALTER TABLE avisos ADD COLUMN veces INTEGER DEFAULT 1")
    if "resuelto" not in _cols_av:
        c.execute("ALTER TABLE avisos ADD COLUMN resuelto TEXT")
    if "clase" not in _cols_av:
        c.execute("ALTER TABLE avisos ADD COLUMN clase TEXT DEFAULT 'info'")
    if "sistema" not in _cols_av:
        c.execute("ALTER TABLE avisos ADD COLUMN sistema INTEGER DEFAULT 0")
    c.commit()


def kv_leer(k, defecto=None):
    with db() as c:
        f = c.execute("SELECT v FROM kv WHERE k=?", (k,)).fetchone()
    if not f:
        return defecto
    try:
        v = json.loads(f["v"])
    except (ValueError, TypeError):
        return defecto
    # tolerancia a doble serialización (escritores que pasaron json.dumps ya serializado)
    if isinstance(v, str):
        try:
            v = json.loads(v)
        except (ValueError, TypeError):
            pass
    return v


def kv_guardar(k, v):
    with db() as c:
        c.execute("INSERT INTO kv VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (k, json.dumps(v)))


# ---------- uso local ----------
def uso_anotar(usuario, vista, ms):
    with db() as c:
        c.execute("INSERT INTO uso VALUES (?,?,?,?)", (ahora(), usuario, vista, ms))


def uso_resumen(desde_iso):
    with db() as c:
        return [tuple(f) for f in c.execute(
            "SELECT vista, SUM(ms), COUNT(*) FROM uso WHERE ts >= ? GROUP BY vista ORDER BY SUM(ms) DESC", (desde_iso,))]


# ---------- eventos ----------
_parcial = {}          # hilo -> {"n", "pid", "texto", "ts"}: el texto de la respuesta que Astra está escribiendo (solo memoria, uno por hilo)
_parcial_n = 0
PARCIAL_TTL = 30       # s sin novedad: el parcial se descarta solo (el bot murió a mitad)


def parcial(hilo, pid, texto):
    """Deja el texto acumulado de la respuesta en curso (reemplaza al anterior del hilo) y despierta los long-polls. No toca la base."""
    global _parcial_n
    with _cond:
        _parcial_n = max(_parcial_n + 1, int(time.time() * 1000))    # crece aunque el server reinicie: el cliente guarda el último visto
        _parcial[hilo] = {"n": _parcial_n, "pid": pid, "texto": texto, "ts": time.time()}
        _cond.notify_all()


def parcial_limpiar(hilo=None):
    with _cond:
        if hilo is None:
            _parcial.clear()
        else:
            _parcial.pop(hilo, None)


def _parciales_nuevos(visto):
    with _cond:
        return [{"tipo": "parcial", "n": v["n"], "hilo": h, "pid": v["pid"], "texto": v["texto"]}
                for h, v in sorted(_parcial.items(), key=lambda x: x[1]["n"]) if v["n"] > visto and time.time() - v["ts"] < PARCIAL_TTL]


def emitir(tipo, **datos):
    if tipo == "escribiendo" and not datos.get("valor"):
        parcial_limpiar()    # terminó el turno (o falló): no queda texto a medias
    with db() as c:
        c.execute("INSERT INTO eventos (tipo, datos, ts) VALUES (?,?,?)", (tipo, json.dumps(datos), time.time()))
        piso = c.execute("SELECT MAX(id) FROM eventos WHERE ts < ?", (time.time() - EVENTO_TTL,)).fetchone()[0]
        if piso:
            c.execute("DELETE FROM eventos WHERE id <= ?", (piso,))
            c.execute("INSERT INTO kv VALUES ('evento_piso', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (json.dumps(piso),))
    with _cond:
        _cond.notify_all()


def ultimo_evento():
    with db() as c:
        return c.execute("SELECT COALESCE(MAX(id), 0) FROM eventos").fetchone()[0]


def eventos(desde, espera=25, p=None):
    """(ultimo, [evento]) con id > desde; espera hasta `espera` s si no hay. Levanta Desfasado si el cursor ya no existe.
    `p` (último `n` de parcial que vio el cliente; None = el cliente no los quiere): suma los eventos `parcial` en memoria, antes que los de la tabla."""
    espera = min(max(espera, 0), 30)
    fin = time.time() + espera
    while True:
        if desde < kv_leer("evento_piso", 0) or desde > ultimo_evento():
            raise Desfasado()
        with db() as c:
            filas = c.execute("SELECT id, tipo, datos FROM eventos WHERE id > ? ORDER BY id LIMIT 100", (desde,)).fetchall()
        nuevos = _parciales_nuevos(p) if p is not None else []
        if filas:
            out = list(nuevos)    # los parciales van primero: un mensaje final de la misma tanda los reemplaza
            for f in filas:
                d = json.loads(f["datos"])
                if f["tipo"] == "mensaje":
                    d = {"mensaje": mensaje_por_id(d["id"])}
                elif f["tipo"] == "aviso":
                    d = {"aviso": aviso_por_id(d["id"])}
                out.append({"id": f["id"], "tipo": f["tipo"], **d})
            return filas[-1]["id"], out
        if nuevos:
            return desde, nuevos
        resto = fin - time.time()
        if resto <= 0:
            return desde, []
        with _cond:
            _cond.wait(min(resto, 2))   # el tope de 2 s cubre eventos escritos por otro proceso


# ---------- mensajes ----------
def _msg(f):
    return {"id": f["id"], "cid": f["cid"], "rol": f["rol"], "ts": f["ts"], "texto": f["texto"], "hilo": f["hilo"],
            "fijado": bool(f["fijado"]),
            "adjunto": json.loads(f["adjunto"]) if f["adjunto"] else None,
            "botones": json.loads(f["botones"]) if f["botones"] else [],
            "resultado": json.loads(f["resultado"]) if f["resultado"] else None}


def mensaje_por_id(i):
    with db() as c:
        f = c.execute("SELECT * FROM mensajes WHERE id=?", (i,)).fetchone()
    return _msg(f) if f else None


PROMPTS_MAQUINA = os.environ.get("PROMPTS_MAQUINA", "servidor")
_PROMPTS_CLAVES = [re.compile(p) for p in (
    r"\b(?:sk|pk|rk)-[A-Za-z0-9_\-]{16,}", r"\bgh[pousr]_[A-Za-z0-9]{20,}", r"\bgithub_pat_[A-Za-z0-9_]{20,}", r"\bAIza[0-9A-Za-z_\-]{30,}",
    r"\bxox[abprs]-[A-Za-z0-9\-]{10,}", r"\bAKIA[0-9A-Z]{16}\b", r"\beyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}",
    r"(?i)\bBearer\s+[A-Za-z0-9._\-]{16,}")]
_PROMPTS_ASIGNADA = re.compile(r"(?i)\b((?:[\w\-]*(?:api[_\-]?key|apikey|token|secret|password|passwd|contrase\S*|clave|key))\s*[:=]\s*)(['\"]?)([^\s'\"]{8,})\2")


def prompts_guardar(texto, origen, sesion, proyecto):
    """Archivo de los mensajes que escribe el dueño (Fase 6F): una línea JSONL en <carpeta de la base>/prompts/<maquina>-app-vivo-AAAA-MM.jsonl.
    Una tarea externa puede copiar ese archivo a otro lado.
    Nunca rompe el flujo: cualquier falla se traga. Solo se llama con lo que escribió el dueño (nunca Invitado ni agentes)."""
    try:
        t = str(texto or "").strip()[:20000]
        if not t:
            return
        for rx in _PROMPTS_CLAVES:
            t = rx.sub("[CLAVE]", t)
        t = _PROMPTS_ASIGNADA.sub(lambda m: m.group(1) + m.group(2) + "[CLAVE]" + m.group(2), t)
        ts = ahora()
        r = {"ts": ts, "maquina": PROMPTS_MAQUINA, "origen": origen, "sesion": str(sesion), "proyecto": str(proyecto), "texto": t,
             "sha": hashlib.sha1(re.sub(r"\s+", " ", t).strip().lower().encode("utf-8", "replace")).hexdigest()[:16], "captura": "vivo"}
        if len(t) > 3000 or "<pasted_content" in t:
            r["pegado"] = True
        carpeta = os.path.join(os.path.dirname(os.path.abspath(pruebas.DB)), "prompts")
        os.makedirs(carpeta, mode=0o711, exist_ok=True)
        fd = os.open(os.path.join(carpeta, "%s-app-vivo-%s.jsonl" % (PROMPTS_MAQUINA, ts[:7])), os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o644)
        try:
            os.write(fd, (json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
        finally:
            os.close(fd)
    except Exception:  # noqa: BLE001  archivar no puede tumbar el chat
        pass


def mensaje_nuevo(rol, texto, cid=None, adjunto=None, botones=None, hilo="dia"):
    """Guarda un mensaje y lo emite. Si llega un cid ya guardado (reintento de red), devuelve el que estaba."""
    with db() as c:
        if cid:
            f = c.execute("SELECT * FROM mensajes WHERE cid=?", (cid,)).fetchone()
            if f:
                return _msg(f), False
        i = c.execute("INSERT INTO mensajes (cid, rol, ts, texto, adjunto, botones, hilo) VALUES (?,?,?,?,?,?,?)",
                      (cid, rol, ahora(), texto, json.dumps(adjunto) if adjunto else None,
                       json.dumps(botones) if botones else None, hilo)).lastrowid
    if rol != "yo":
        parcial_limpiar(hilo)    # el mensaje final reemplaza al parcial
    emitir("mensaje", id=i)
    if rol == "yo":
        prompts_guardar(texto, "app-chat", "chat:" + str(hilo), "astra-app")    # lo que escribe el dueño (o dicta) en la app
    return mensaje_por_id(i), True


def actualizar(i, **campos):
    """Cambia `botones`, `resultado` y/o `adjunto` de un mensaje y lo vuelve a emitir (mismo id: la app lo reemplaza)."""
    sets = {k: (json.dumps(v) if v else None) for k, v in campos.items() if k in ("botones", "resultado", "adjunto")}
    if sets:
        with db() as c:
            c.execute(f"UPDATE mensajes SET {', '.join(k + '=?' for k in sets)} WHERE id=?", (*sets.values(), i))
        emitir("mensaje", id=i)
    return mensaje_por_id(i)


def fijar(i, fijado):
    """Pone `fijado` (0/1) en el mensaje `i` y lo vuelve a emitir (mismo id: la app lo reemplaza). None si ese id no existe."""
    with db() as c:
        if not c.execute("SELECT 1 FROM mensajes WHERE id=?", (i,)).fetchone():
            return None
        c.execute("UPDATE mensajes SET fijado=? WHERE id=?", (1 if fijado else 0, i))
    emitir("mensaje", id=i)
    return mensaje_por_id(i)


def fijados(limite=20):
    """Los mensajes fijados, del mas nuevo al mas viejo. Los que quedaron debajo de un vaciado no se muestran."""
    limite = min(max(limite, 1), 100)
    with db() as c:
        filas = c.execute("SELECT * FROM mensajes WHERE fijado=1 ORDER BY id DESC").fetchall()
    out, pisos = [], {}
    for f in filas:
        clave = ((f["ts"] or "")[:10], f["hilo"])
        if clave not in pisos:
            pisos[clave] = vaciado_piso(clave[0], f["hilo"]) or 0
        if f["id"] > pisos[clave]:
            out.append(_msg(f))
            if len(out) >= limite:
                break
    return out


def _normalizar_buscar(s):
    return "".join(c for c in unicodedata.normalize("NFD", s or "") if not unicodedata.combining(c)).casefold()


def buscar(q, hilo="dia", limite=30):
    """Busca `q` en los mensajes del hilo (sin mayusculas ni tildes), del mas nuevo al mas viejo. No trae lo vaciado."""
    q = (q or "").strip()
    if len(q) < 2:
        return []
    qn = _normalizar_buscar(q)
    if len(qn) < 2:
        return []
    limite = min(max(limite, 1), 100)
    with db() as c:
        filas = c.execute("SELECT * FROM mensajes WHERE hilo=? AND texto IS NOT NULL AND texto <> '' ORDER BY id DESC",
                          (hilo,)).fetchall()
    out, pisos = [], {}
    for f in filas:
        if qn not in _normalizar_buscar(f["texto"]):
            continue
        clave = ((f["ts"] or "")[:10], f["hilo"])
        if clave not in pisos:
            pisos[clave] = vaciado_piso(clave[0], f["hilo"]) or 0
        if f["id"] <= pisos[clave]:
            continue
        out.append(_msg(f))
        if len(out) >= limite:
            break
    return out


def historial_msgs(antes=None, limite=40, dia=None, hilo="dia"):
    """Mensajes en orden ascendente; con `dia` ("2026-10-13", hora de Argentina) solo los de ese dia."""
    limite = min(max(limite, 1), 100)
    piso = vaciado_piso(dia, hilo) or 0
    with db() as c:
        filas = c.execute("SELECT * FROM mensajes WHERE id < ? AND id > ? AND hilo = ? AND (? IS NULL OR ts LIKE ?) "
                          "ORDER BY id DESC LIMIT ?",
                          (antes or 1 << 60, piso, hilo, dia, (dia or "") + "%", limite + 1)).fetchall()
    return [_msg(f) for f in reversed(filas[:limite])], len(filas) > limite


def _pila(hilo):
    """Vaciados guardados del hilo, del mas viejo al mas nuevo. Migra el `vaciado` viejo (un solo dict) al hilo "dia"."""
    pila = kv_leer("vaciados:" + hilo, [])
    if hilo == "dia":
        v = kv_leer("vaciado")
        if v:
            pila.append({"dia": v["dia"], "desde": v["desde"], "sesion": None, "charla": v["charla"]})
            kv_guardar("vaciados:" + hilo, pila)
            kv_guardar("vaciado", None)
    return pila


def vaciados_push(hilo, entrada):
    pila = _pila(hilo)
    pila.append(entrada)
    kv_guardar("vaciados:" + hilo, pila)


def vaciados_pop(hilo):
    pila = _pila(hilo)
    if not pila:
        return None
    e = pila.pop()
    kv_guardar("vaciados:" + hilo, pila)
    return e


def vaciados(dia, hilo="dia"):
    """Cuantos vaciados hay en ese dia del hilo."""
    return sum(1 for e in _pila(hilo) if e["dia"] == dia)


def vaciado_piso(dia, hilo="dia"):
    """Id del ultimo mensaje que habia al vaciar el chat de `dia` (None si ese dia no esta vaciado). Solo oculta; recuperar baja al piso anterior."""
    if not dia:
        return None
    ds = [e["desde"] for e in _pila(hilo) if e["dia"] == dia]
    return max(ds) if ds else None


def ultimo_mensaje():
    with db() as c:
        return c.execute("SELECT COALESCE(MAX(id), 0) FROM mensajes").fetchone()[0]


def dias_con_mensajes(limite=90, hilo="dia"):
    """Dias ("2026-10-13") que tienen mensajes, del mas nuevo al mas viejo."""
    with db() as c:
        return [f[0] for f in c.execute("SELECT DISTINCT substr(ts, 1, 10) d FROM mensajes WHERE hilo=? ORDER BY d DESC LIMIT ?", (hilo, limite))]


def sugeridos(limite=12, minimo=3, largo=60):
    """Lo que el dueño mas repite en el chat: [{"texto","veces"}] de mas a menos usado. Agrupa sin mayusculas ni puntuacion final."""
    cuentas = {}
    with db() as c:
        for (t,) in c.execute("SELECT texto FROM mensajes WHERE rol='yo' AND length(texto) BETWEEN 1 AND ? ORDER BY id DESC", (largo,)):
            t = (t or "").strip()
            clave = " ".join(t.lower().split()).strip(".!?¡¿ ")
            if not clave or t.startswith(">") or "http" in clave:
                continue
            cuentas.setdefault(clave, [0, t])[0] += 1   # el texto que queda es el mas reciente
    orden = sorted(((n, t) for n, t in cuentas.values() if n >= minimo), key=lambda x: -x[0])   # estable: a igual uso, el mas reciente primero
    return [{"texto": t, "veces": n} for n, t in orden[:limite]]


def quitar_botones(i):
    m = mensaje_por_id(i)
    return m if not m or not m["botones"] else actualizar(i, botones=[])


def mensaje_con_botones(boton_id):
    """Ultimo mensaje que todavia tiene un boton con ese id (para resolver un boton tocado)."""
    with db() as c:
        for f in c.execute("SELECT * FROM mensajes WHERE botones IS NOT NULL ORDER BY id DESC LIMIT 20"):
            if any(b["id"] == boton_id for b in json.loads(f["botones"])):
                return _msg(f)
    return None


# ---------- avisos ----------
def corto(texto, n=60):
    """Corta `texto` a `n` caracteres: si entra, tal cual; si no, corta en el ultimo espacio antes de `n`,
    saca los signos sueltos del final (`(`, `,`, `-`) y agrega `…`."""
    texto = texto or ""
    if len(texto) <= n:
        return texto
    s = texto[:n]
    idx = s.rfind(" ")
    if idx != -1:
        s = s[:idx]
    s = s.rstrip(" (,-")
    return s + "…"


def _subtitulo_de(f):
    texto = f["texto"] or ""
    titulo = f["titulo"] or ""
    lineas = texto.splitlines()
    idx = next((i for i, ln in enumerate(lineas) if (ln or "").strip()), None)
    if idx is None:
        return ""
    primera = lineas[idx].strip()
    if not (corto(primera, 60) == titulo or primera == titulo):
        return ""
    resto = lineas[idx + 1:]
    return "\n".join(resto).strip()


def _aviso(f):
    clase = f["clase"]
    if clase is None:
        clase = "info"
    veces = f["veces"]
    try:
        veces = int(veces) if veces is not None else 1
    except (TypeError, ValueError):
        veces = 1
    return {"id": f["id"], "titulo": f["titulo"], "texto": f["texto"], "ts": f["ts"], "leido": bool(f["leido"]),
            "mensaje": f["mensaje"], "clave": f["clave"], "clase": clase, "veces": veces,
            "resuelto": f["resuelto"], "subtitulo": _subtitulo_de(f), "sistema": bool(f["sistema"])}


def aviso_por_id(i):
    with db() as c:
        f = c.execute("SELECT * FROM avisos WHERE id=?", (i,)).fetchone()
    return _aviso(f) if f else None


def sin_leer_accion():
    with db() as c:
        return c.execute("SELECT COUNT(*) FROM avisos WHERE leido=0 AND clase='accion'").fetchone()[0]


def abiertos_sistema():
    """Avisos de sistema que el dueño todavía no vio: los que no tienen `clave` nunca se resuelven (vigia, oc_doctor),
    así que la cuenta es por leído; un incidente que vuelve se reabre con leido=0 (avisar) y resolver lo marca leído."""
    with db() as c:
        return c.execute("SELECT COUNT(*) FROM avisos WHERE sistema=1 AND leido=0").fetchone()[0]


def avisos(limite=50):
    limite = min(max(limite, 1), 200)
    corte = (datetime.now(AR).replace(tzinfo=None) - timedelta(days=7))
    with db() as c:
        for f in c.execute("SELECT id, ts FROM avisos WHERE clase='info' AND leido=0"):
            try:
                if datetime.fromisoformat(f["ts"]) < corte:
                    c.execute("UPDATE avisos SET leido=1 WHERE id=?", (f["id"],))
            except (ValueError, TypeError):
                pass
        filas = c.execute("SELECT * FROM avisos ORDER BY id DESC LIMIT ?", (limite,)).fetchall()
        n = c.execute("SELECT COUNT(*) FROM avisos WHERE leido=0").fetchone()[0]
    return [_aviso(f) for f in filas], n


def marcar_leidos(ids=None, hasta=None, todos=False):
    with db() as c:
        if todos:
            c.execute("UPDATE avisos SET leido=1")
        elif hasta is not None:
            c.execute("UPDATE avisos SET leido=1 WHERE id <= ?", (int(hasta),))
        elif ids:
            c.execute(f"UPDATE avisos SET leido=1 WHERE id IN ({','.join('?' * len(ids))})", [int(x) for x in ids])
        return c.execute("SELECT COUNT(*) FROM avisos WHERE leido=0").fetchone()[0]


def resolver(clave):
    with db() as c:
        cur = c.execute("UPDATE avisos SET resuelto=?, leido=1 WHERE clave=? AND (resuelto IS NULL OR resuelto='')",
                        (ahora(), clave))
        return cur.rowcount


# ---------- archivos ----------
def archivo_guardar(origen, nombre, mime):
    """Copia (o enlaza) el archivo junto a la base y devuelve su id; asi publicar/mover el original no rompe el adjunto."""
    carpeta = os.path.join(os.path.dirname(os.path.abspath(pruebas.DB)), "archivos")
    os.makedirs(carpeta, exist_ok=True)
    with db() as c:
        i = c.execute("INSERT INTO archivos (ruta, nombre, mime) VALUES ('', ?, ?)", (nombre, mime)).lastrowid
        destino = os.path.join(carpeta, str(i))
        if isinstance(origen, bytes):
            with open(destino, "wb") as f:
                f.write(origen)
        else:
            try:
                os.link(origen, destino)
            except OSError:
                shutil.copyfile(origen, destino)
        c.execute("UPDATE archivos SET ruta=? WHERE id=?", (destino, i))
    return i


def archivo(i):
    with db() as c:
        f = c.execute("SELECT * FROM archivos WHERE id=?", (i,)).fetchone()
    return dict(f) if f else None


# ---------- el canal ----------
def aviso_silencioso(titulo, texto):
    """Un Aviso en la lista de la app: sin mensaje en el chat y sin push."""
    with db() as c:
        a = c.execute("INSERT INTO avisos (titulo, texto, ts) VALUES (?,?,?)", (titulo, texto[:500], ahora())).lastrowid
    emitir("aviso", id=a)


def avisar(texto, botones=None, adjunto=None, titulo=None, aviso=True, hilo="dia", con_push=True,
           sistema=False, clave=None, clase=None, origen=None):
    """Astra le dice algo a el dueño. `aviso=False`: respuesta del chat (sin Aviso ni push); `con_push=False`: deja el Aviso pero no despierta el teléfono. `sistema=True`: crea el Aviso (y push) pero no mensaje en el hilo. `clave`: dedup de incidentes abiertos. `origen`: quién generó el aviso (para el CEO autónomo). Devuelve el mensaje, o el aviso (dict) si `sistema=True`."""
    if clase is None:
        clase = "accion" if botones else "info"
    lineas = [ln for ln in (texto or "").splitlines() if (ln or "").strip()]
    if titulo is None:
        titulo = corto(lineas[0].strip(), 60) if lineas else "Astra"
    if not titulo:
        titulo = "Astra"

    # dedup por clave: si hay un incidente abierto con esa clave, se actualiza en vez de abrir otro
    abierta = None
    if clave and aviso:
        with db() as c:
            f = c.execute("SELECT * FROM avisos WHERE clave=? AND (resuelto IS NULL OR resuelto='') ORDER BY id DESC LIMIT 1",
                          (clave,)).fetchone()
            if f:
                abierta = f

    if abierta is not None:
        with db() as c:
            c.execute("UPDATE avisos SET texto=?, titulo=?, ts=?, veces=veces+1, leido=0, clase=?, clave=?, sistema=? WHERE id=?",
                      ((texto or "")[:500], titulo, ahora(), clase, clave, 1 if sistema else 0, abierta["id"]))
        emitir("aviso", id=abierta["id"])
        fila = aviso_por_id(abierta["id"])
        if sistema:
            return fila
        return None

    # voz (no para sistema)
    if (not sistema) and voz and (texto or "").strip():
        threading.Thread(target=voz, args=(texto,), daemon=True).start()

    if not aviso:
        # respuesta del chat: mensaje, sin Aviso ni push
        m, _ = mensaje_nuevo("astra", texto, botones=botones, adjunto=adjunto, hilo=hilo)
        if m is not None:
            m["clase"] = clase
        return m

    # crear mensaje (salvo sistema)
    m = None
    if not sistema:
        m, _ = mensaje_nuevo("astra", texto, botones=botones, adjunto=adjunto, hilo=hilo)
        if m is not None:
            m["clase"] = clase

    with db() as c:
        a = c.execute("INSERT INTO avisos (titulo, texto, ts, mensaje, clave, clase, veces, resuelto, sistema) VALUES (?,?,?,?,?,?,?,?,?)",
                      (titulo, (texto or "")[:500], ahora(), (m["id"] if m else None), clave, clase, 1, None, 1 if sistema else 0)).lastrowid
    emitir("aviso", id=a)
    if hook_aviso is not None:      # solo avisos nuevos: las respuestas del chat y el dedup no pasan
        try:
            hook_aviso(texto=texto, titulo=titulo, clave=clave, sistema=sistema, origen=origen)
        except Exception as e:  # noqa: BLE001  un hook que falla no rompe el aviso
            print(f"canal: hook_aviso: {e!r}", flush=True)
    if push and con_push:
        try:
            push(titulo, (texto or "")[:140], (m["id"] if m else None), a)
        except Exception as e:  # noqa: BLE001  un push que falla no frena el aviso
            print(f"canal: push: {e!r}", flush=True)
    if sistema:
        return aviso_por_id(a)
    return m
