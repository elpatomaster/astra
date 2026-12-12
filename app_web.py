"""La app de Astra (PWA): sirve los estaticos de app/ y la API JSON de app/CONTRATO.md. Escucha en 127.0.0.1 detras de Caddy.

Sesion por dispositivo (cookie `jv`, 3 horas desde el login, sin renovarse, guardada como hash en SQLite). La primera vez se entra con la contrasena del panel
(PANEL_HASH) y despues con passkey. Passkeys y Web Push usan `cryptography` (solo en el server, importada recien cuando se necesita).
Sin PANEL_HASH no arranca. Variables: APP_PUERTO (8768), APP_DOMINIO (rpId, el dominio de dominio-dinamico), APP_ORIGEN (default https://<dominio>).
"""
import base64
import email
import email.policy
import gzip
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import socket
import struct
import subprocess
import sys
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import canal
import claude_vivos
import errores_log
import fichas_web
import programadas_web
import estudio_web
import cuentas_web
import voz
import dictado
import noticias
import clips
import panel_web
import pcs
import pruebas
import webpush

PUERTO = int(os.environ.get("APP_PUERTO", "8768"))
DOMINIO = os.environ.get("APP_DOMINIO", "localhost")
ORIGEN = os.environ.get("APP_ORIGEN") or f"https://{DOMINIO}"
ESTATICOS = Path(os.environ.get("APP_DIR") or Path(__file__).resolve().parent / "app")
RELEASES = Path(os.environ.get("ASTRA_RELEASES") or "/opt/asistente/releases")
AGENTE_TOKEN = os.environ.get("AGENTE_TOKEN", "")  # máquina a máquina (app de escritorio): alternativa a la cookie jv
SESION_SEG = 4 * 24 * 3600          # 4 días de inactividad: se renueva con el uso
RENOVAR_ANTES = SESION_SEG // 2     # renueva cuando le faltan menos de 2 días
CSP = ("default-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; worker-src 'self'; style-src 'self'; "
       "font-src 'self'; frame-ancestors 'none'; base-uri 'none'")
CONFIRMAR = ("apagar", "publicar")          # acciones destructivas: sin confirmado:true responden 409
ACCIONES = ("prender", "suspender", "apagar", "hacer_clips", "autopiloto", "publicar", "plataforma")
MAX_CUERPO = 64 * 1024
RETO_SEG = 120
_retos = {}                                  # reto -> (challenge b64url, tipo, expira)
_lock_boton = threading.Lock()
_lock_term = threading.Lock()
TERM_PCS = ("servidor", *pcs.PCS)             # donde se puede abrir una terminal: el server y, por ssh desde el server, cada PC
DUENO = "dueno"                              # el dueño: clave PANEL_HASH, permiso "todo"; los demás usuarios están en canal.db
MAQUINAS_DUENO = ("servidor", "pca", "pcb")   # explícitas: así no ve las máquinas de otro usuario (laptop-invitado)
PERMISOS = ("todo", "code", "vision")        # "code": solo el modo Code y el pizarrón de sus máquinas; "vision": ve TODO como el dueño pero sin tocar nada (agentes que miran la app)
_decir = lambda *a, **k: None                # noqa: E731  bot.decir
_atender = lambda texto, hilo="dia": None    # noqa: E731  bot.atender
_boton = lambda mensaje, boton_id: None      # noqa: E731  bot.boton_app
_herramienta = lambda d: {"error": "sin bot"}   # noqa: E731  bot.herramienta (API de agentes)
_vaciar = lambda hilo="dia": None            # noqa: E731  bot.vaciar_charla
_recuperar = lambda hilo="dia": None         # noqa: E731  bot.recuperar_charla
_comandos = []                               # comandos del "/" que llena bot al arrancar
_ajustes_ceo = None                          # bot.ajustes_ceo (ajustes del CEO, CEO-4A)
_encargos_vista = None                        # bot.encargos_vista (tarjetas de encargos del chat)
_memoria_visor = None                         # bot.memoria_visor (visor de memoria, MEM-3)
_conversa = None                             # bot.conversa (modo conversación, CONV-1)


class Error(Exception):
    def __init__(self, codigo, error, texto="", **extra):
        super().__init__(texto)
        self.codigo, self.cuerpo = codigo, {"error": error, "texto": texto, **extra}


def b64e(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def b64d(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def iso(t):
    return datetime.fromtimestamp(t, canal.AR).replace(tzinfo=None).isoformat(timespec="seconds")


# ---------- sesiones ----------
def _hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def crear_sesion(dispositivo, credencial=None, usuario=DUENO):
    token, csrf, t = secrets.token_urlsafe(32), secrets.token_urlsafe(16), time.time()
    with canal.db() as c:
        c.execute("DELETE FROM sesiones WHERE expira < ?", (t,))
        c.execute("INSERT INTO sesiones (hash, csrf, dispositivo, creado, expira, ultimo, credencial, usuario) VALUES (?,?,?,?,?,?,?,?)",
                  (_hash(token), csrf, dispositivo, iso(t), t + SESION_SEG, t, credencial, usuario))
    return token, csrf


def buscar_sesion(token):
    """La sesión vigente con su `alcance` (el del usuario). Un usuario que ya no existe no tiene sesión."""
    if not token:
        return None
    with canal.db() as c:
        f = c.execute("SELECT * FROM sesiones WHERE hash=? AND expira > ?", (_hash(token), time.time())).fetchone()
    s = dict(f) if f else None
    if s:
        s["alcance"] = alcance(s["usuario"])
    return s if s and s["alcance"] else None


# ---------- usuarios ----------
def usuarios():
    """{nombre: {hash, permiso, maquinas}}: el dueño (PANEL_HASH) y los de canal.db."""
    todos = {DUENO: {"hash": os.environ.get("PANEL_HASH", ""), "permiso": "todo", "maquinas": list(MAQUINAS_DUENO)}}
    with canal.db() as c:
        for f in c.execute("SELECT * FROM usuarios"):
            if f["nombre"] != DUENO and f["permiso"] in PERMISOS:
                todos[f["nombre"]] = {"hash": f["hash"], "permiso": f["permiso"], "maquinas": json.loads(f["maquinas"] or "[]")}
    return todos


def alcance(nombre):
    """Lo que puede ver ese usuario: {usuario, permiso, maquinas}; None si no existe. "vision" ve las máquinas del dueño."""
    u = usuarios().get(nombre)
    return {"usuario": nombre, "permiso": u["permiso"], "maquinas": u["maquinas"]} if u else None


def guardar_usuario(nombre, clave, permiso, maquinas):
    if nombre == DUENO or not re.fullmatch(r"[a-z][a-z0-9_-]{1,30}", nombre) or permiso not in PERMISOS or len(clave) < 10:
        raise ValueError("usuario, permiso o clave inválidos (la clave: 10 caracteres o más)")
    with canal.db() as c:
        c.execute("INSERT OR REPLACE INTO usuarios VALUES (?,?,?,?)", (nombre, panel_web.hacer_hash(clave), permiso, json.dumps(list(maquinas))))


def sesion_agente():
    """Sesión sin cookie para el agente (app de escritorio): mismo alcance que el dueño, sin CSRF (máquina a máquina)."""
    ahora = time.time()
    return {"hash": "agente", "csrf": "", "dispositivo": "app de escritorio", "creado": iso(ahora), "expira": ahora + SESION_SEG,
            "ultimo": ahora, "credencial": None, "usuario": DUENO, "agente": True, "alcance": alcance(DUENO)}


def nombre_dispositivo(ua):
    """El navegador y el sistema del User-Agent: "Chrome en Android" (antes, solo el sistema: "Android")."""
    navegador = next((n for clave, n in (("Edg/", "Edge"), ("OPR/", "Opera"), ("Firefox/", "Firefox"),
                                         ("Chrome/", "Chrome"), ("Safari/", "Safari")) if clave in ua), "")
    sistema = next((n for clave, n in (("Android", "Android"), ("iPhone", "iPhone"), ("Windows", "Windows"),
                                       ("Macintosh", "Mac"), ("Linux", "Linux")) if clave in ua), "")
    return f"{navegador} en {sistema}" if navegador and sistema else navegador or sistema or "Navegador"


# ---------- passkeys ----------
def _reto(tipo):
    t = time.time()
    for k in [k for k, v in _retos.items() if v[2] < t]:
        _retos.pop(k, None)
    reto, challenge = secrets.token_urlsafe(8), b64e(secrets.token_bytes(32))
    _retos[reto] = (challenge, tipo, t + RETO_SEG)
    return reto, challenge


def _usar_reto(reto, tipo):
    """Un reto sirve una sola vez y vence a los 2 minutos."""
    r = _retos.pop(reto, None)
    if not r or r[1] != tipo or r[2] < time.time():
        raise ValueError("reto vencido o desconocido")
    return r[0]


def _client_data(cdj, tipo, challenge):
    raw = b64d(cdj)
    d = json.loads(raw)
    if d.get("type") != tipo or not hmac.compare_digest(str(d.get("challenge")), challenge) or d.get("origin") != ORIGEN:
        raise ValueError("clientDataJSON no coincide (tipo, desafio u origen)")
    return raw


def verificar_aserto(d):
    """Valida un login con passkey (WebAuthn get). Devuelve el id de la credencial; levanta ValueError si algo no cierra."""
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
    challenge = _usar_reto(d.get("reto", ""), "get")
    cred = d.get("id", "")
    with canal.db() as c:
        f = c.execute("SELECT * FROM passkeys WHERE id=?", (cred,)).fetchone()
    if not f:
        raise ValueError("credencial desconocida")
    cdj = _client_data(d["clientDataJSON"], "webauthn.get", challenge)
    auth = b64d(d["authenticatorData"])
    if len(auth) < 37 or auth[:32] != hashlib.sha256(DOMINIO.encode()).digest():
        raise ValueError("rpIdHash no coincide")
    if auth[32] & 0x05 != 0x05:   # UP (presencia) y UV (huella o PIN)
        raise ValueError("falta verificacion del usuario")
    pub = serialization.load_der_public_key(b64d(f["clave"]))
    firma, datos = b64d(d["signature"]), auth + hashlib.sha256(cdj).digest()
    try:
        if f["alg"] == -7 and isinstance(pub, ec.EllipticCurvePublicKey):
            pub.verify(firma, datos, ec.ECDSA(hashes.SHA256()))
        elif f["alg"] == -257 and isinstance(pub, rsa.RSAPublicKey):
            pub.verify(firma, datos, padding.PKCS1v15(), hashes.SHA256())
        else:
            raise ValueError("algoritmo no soportado")
    except ValueError:
        raise
    except Exception as e:  # noqa: BLE001  InvalidSignature y compania
        raise ValueError("firma invalida") from e
    contador = int.from_bytes(auth[33:37], "big")
    if (contador or f["contador"]) and contador <= f["contador"]:   # algunos celus siempre mandan 0: ahi no se controla
        raise ValueError("contador retrocedio (credencial clonada?)")
    with canal.db() as c:
        c.execute("UPDATE passkeys SET contador=? WHERE id=?", (contador, cred))
    return cred


def registrar_passkey(d, nombre, usuario=DUENO):
    """Valida el registro (WebAuthn create) y guarda la clave publica. Levanta ValueError si algo no cierra."""
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec, rsa
    challenge = _usar_reto(d.get("reto", ""), "create")
    _client_data(d["clientDataJSON"], "webauthn.create", challenge)
    pub, alg = b64d(d["clavePublica"]), d.get("alg")
    clave = serialization.load_der_public_key(pub)
    if not ((alg == -7 and isinstance(clave, ec.EllipticCurvePublicKey)) or (alg == -257 and isinstance(clave, rsa.RSAPublicKey))):
        raise ValueError("algoritmo no soportado")
    cred = d["id"]
    if not re.fullmatch(r"[A-Za-z0-9_-]{16,512}", cred):
        raise ValueError("id invalido")
    with canal.db() as c:
        if c.execute("SELECT 1 FROM passkeys WHERE id=? AND usuario<>?", (cred, usuario)).fetchone():
            raise ValueError("esa credencial es de otro usuario")
        c.execute("INSERT OR REPLACE INTO passkeys (id, nombre, clave, alg, contador, creado, usuario) VALUES (?,?,?,?,0,?,?)",
                  (cred, nombre[:40] or "Dispositivo", b64e(pub), alg, iso(time.time()), usuario))
    return cred


def _passkeys_ids(usuario=None):
    with canal.db() as c:
        return [f["id"] for f in c.execute("SELECT id, usuario FROM passkeys") if usuario in (None, f["usuario"])]


def _usuario_passkey(cred):
    with canal.db() as c:
        f = c.execute("SELECT usuario FROM passkeys WHERE id=?", (cred,)).fetchone()
    return f["usuario"] if f else None


# ---------- panel ----------
def _pcs_vista():
    """[{id, estado, desde}] con lo último que sabe el server de cada PC (sin sondear)."""
    out = []
    for pc in pcs.PCS:
        estado, desde = pcs.etiqueta(pc)
        out.append({"id": pc, "estado": estado, "desde": iso(desde) if desde else None})
    return out


def armar_panel():
    for pc in pcs.PCS:   # un ping a una PC apagada tarda 2 s: no se espera, si cambia algo pcs.al_cambiar le avisa a la app
        threading.Thread(target=pcs.viva, args=(pc,), daemon=True).start()
    e = pcs.estado()
    pcs_ = _pcs_vista()
    campanas = []
    ks = clips.campanas()
    cuentas = ["", *(k["carpeta"] for k in ks)]
    with ThreadPoolExecutor(len(cuentas)) as ex:   # cada @usuario es una consulta a Instagram cuando vence su cache de 1 h
        usuarios = dict(zip(cuentas, ex.map(clips.usuario_ig, cuentas)))
    plataforma_ts, _ = clips.plataforma_server()
    for k in ks:
        cuenta = k.get("cuenta") or {}
        ig, yt = clips.credenciales(k["carpeta"])
        w = clips.plataforma_de(k.get("nombre", k["carpeta"]))
        campanas.append({"carpeta": k["carpeta"], "nombre": k.get("nombre", k["carpeta"]), "cola": k["en_cola"],
                         "objetivo": k.get("cola_objetivo", 6), "automatica": bool(k.get("automatica")),
                         "cuenta": {"usuario": usuarios[k["carpeta"]], "dedicada": bool(cuenta.get("dedicada")),
                                    "lista": bool(k["cuenta_lista"])},
                         "instagram": bool(ig), "youtube": bool(yt),
                         "plataforma": {"restante": w.get("restante"), "cpm": w.get("cpm_usd"),
                                  "scanned": iso(plataforma_ts) if plataforma_ts else None} if w else None})
    pend = clips.pendientes()
    publicados = []
    if clips.PUBLICADOS.is_dir():
        for p in sorted((p for p in clips.PUBLICADOS.iterdir() if p.is_dir()), reverse=True)[:5]:
            try:
                marca = p / ".subido_ig"
                link, t = marca.read_text(encoding="utf-8").split("\t")[-1].strip(), marca.stat().st_mtime
            except OSError:
                link, t = "", p.stat().st_mtime
            marca = p / ".plataforma"
            try:
                limite = float((p / ".plataforma_limite").read_text(encoding="utf-8"))
            except (OSError, ValueError):
                limite = None
            plataforma = {"marcado": marca.is_file(),
                    "limite": datetime.fromtimestamp(limite, clips.AR).strftime("%H:%M") if limite else None,
                    "tarde": marca.is_file() and "tarde" in marca.read_text(encoding="utf-8")}
            publicados.append({"id": p.name, "titulo": panel_web.nombre_clip(p.name), "red": "Instagram" if link else "YouTube Shorts",
                               "ts": iso(t), "link": link if link.startswith("https://") else None, "plataforma": plataforma})
    return {"ts": canal.ahora(), "pcs": pcs_, "corrida": e["corrida"], "cuenta_comun": usuarios[""], "campanas": campanas,
            "corrida_diaria": {"hora": pcs.HORA_CORRIDA, "pc": pcs.PC_CLIPS},
            "cola": {"total": len(pend),
                     "siguiente": {"id": pend[0].name[:15], "titulo": panel_web.nombre_clip(pend[0].name)} if pend else None,
                     "proxima_oferta": panel_web.proxima_oferta()},
            "publicados": publicados}


def hacer_accion(accion, arg):
    """(ok, texto). Las mismas acciones que el panel viejo."""
    try:
        texto = panel_web.ejecutar(accion, arg)
    except Exception as e:  # noqa: BLE001
        return False, f"Falló: {type(e).__name__}: {e}"
    return not re.match(r"(No |Ya hay |Orden desconocida|Acción desconocida)|.*no esta prendida", texto), texto


# ---------- HTTP ----------
_ESTATICO_CACHE = {}   # ruta -> (mtime_ns, tamano, cuerpo, etag, comprimido o None)
_ESTATICO_SIN_GZIP = (".woff2", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".mp3", ".mp4", ".webm", ".gz", ".zip")


def _estatico_cache(f):
    """(cuerpo, etag, gzip|None) de un estatico; se recalcula solo si cambia mtime o tamano."""
    st = f.stat()
    hit = _ESTATICO_CACHE.get(str(f))
    if hit and hit[0] == st.st_mtime_ns and hit[1] == st.st_size:
        return hit[2], hit[3], hit[4]
    cuerpo = f.read_bytes()
    etag = '"' + hashlib.sha256(cuerpo).hexdigest()[:20] + '"'
    comp = None
    if f.suffix.lower() not in _ESTATICO_SIN_GZIP and len(cuerpo) > 512:
        comp = gzip.compress(cuerpo, 6, mtime=0)
        if len(comp) >= len(cuerpo):
            comp = None
    _ESTATICO_CACHE[str(f)] = (st.st_mtime_ns, st.st_size, cuerpo, etag, comp)
    return cuerpo, etag, comp


class App(BaseHTTPRequestHandler):
    server_version, sys_version = "astra", ""

    # --- utilidades ---
    def _ip(self):
        xff = self.headers.get("X-Forwarded-For")
        return xff.rsplit(",", 1)[-1].strip() if xff else self.client_address[0]   # Caddy agrega la IP real al final

    def _cookie(self, nombre):
        for parte in (self.headers.get("Cookie") or "").split(";"):
            k, _, v = parte.strip().partition("=")
            if k == nombre:
                return v
        return None

    def _cabeceras(self, extra=()):
        for k, v in (("Content-Security-Policy", CSP), ("X-Content-Type-Options", "nosniff"), ("Referrer-Policy", "no-referrer"),
                     ("X-Frame-Options", "DENY"), *extra):
            self.send_header(k, v)

    def _enviar(self, cuerpo, tipo, codigo=200, extra=()):
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(cuerpo)))
        self._cabeceras((*extra, *getattr(self, "_extra_sesion", ())))
        self.end_headers()
        self.wfile.write(cuerpo)

    def _json(self, obj, codigo=200, extra=()):
        self._enviar(json.dumps(obj, ensure_ascii=False).encode(), "application/json; charset=utf-8", codigo,
                     (("Cache-Control", "no-store"), *extra))

    def _cuerpo(self, maximo=MAX_CUERPO):
        n = int(self.headers.get("Content-Length") or 0)
        if n > maximo:
            raise Error(400, "invalido", "Demasiado grande.")
        if not n:
            return {}
        try:
            d = json.loads(self.rfile.read(n))
        except ValueError:
            raise Error(400, "invalido", "No entendí el pedido.")
        if not isinstance(d, dict):
            raise Error(400, "invalido", "No entendí el pedido.")
        return d

    def _cookie_sesion(self, token, borrar=False):
        return ("Set-Cookie", f"jv={'' if borrar else token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age={0 if borrar else SESION_SEG}")

    def _cookie_huella(self, cred):
        return ("Set-Cookie", f"jh={cred}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=31536000")

    # --- despacho ---
    def do_GET(self):  # noqa: N802
        self._despachar("GET")

    def do_POST(self):  # noqa: N802
        self._despachar("POST")

    def _despachar(self, metodo):
        ruta = urllib.parse.urlparse(self.path)
        self._extra_sesion = ()      # la renovación de la sesión se manda solo en la respuesta de este pedido
        try:
            if metodo == "GET" and not ruta.path.startswith("/api/"):
                return self._estatico(ruta.path)
            if not ruta.path.startswith("/api/"):
                raise Error(404, "no_existe", "No existe.")
            h = RUTAS.get((metodo, ruta.path)) or (RUTAS.get((metodo, "/api/archivo/*")) if ruta.path.startswith("/api/archivo/") else None)
            if not h:
                raise Error(404, "no_existe", "No existe.")
            funcion, publica = h
            s = None if publica else self._exigir_sesion(metodo)
            if s and s.get("agente") and (metodo, ruta.path) not in RUTAS_AGENTE:
                raise Error(403, "prohibido", "Ese token es solo para la app de escritorio.")
            if s and s["alcance"]["permiso"] == "vision":
                if (metodo, ruta.path) not in RUTAS_VISION:
                    raise Error(403, "solo_lectura", "Modo visión: se mira, no se toca.")
            elif s and s["alcance"]["permiso"] != "todo" and (metodo, ruta.path) not in RUTAS_CODE:
                raise Error(403, "prohibido", "No tenés permiso para esto.")
            funcion(self, s, urllib.parse.parse_qs(ruta.query), ruta.path)
        except Error as e:
            self._json(e.cuerpo, e.codigo)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:  # noqa: BLE001
            print(f"app_web: {metodo} {ruta.path}: {e!r}", file=sys.stderr, flush=True)
            errores_log.registrar("app_web %s %s" % (metodo, ruta.path), e)    # F3: sin query ni cuerpo
            try:
                self._json({"error": "interno", "texto": "Se rompió algo del lado del server."}, 500)
            except OSError:
                pass

    def _exigir_sesion(self, metodo):
        s = buscar_sesion(self._cookie("jv"))
        if s:
            if metodo == "POST" and not hmac.compare_digest(self.headers.get("X-CSRF", ""), s["csrf"]):
                raise Error(403, "csrf", "Sesión inválida, recargá la app.")
            self._tocar_sesion(s)
            return s
        if self._token_agente():
            return sesion_agente()
        raise Error(401, "sin_sesion", "Entrá de nuevo.")

    def _token_agente(self):
        """True si viene Authorization: Bearer <AGENTE_TOKEN>: la app de escritorio no usa cookie ni CSRF."""
        esquema, _, token = (self.headers.get("Authorization") or "").partition(" ")
        return bool(AGENTE_TOKEN) and esquema.lower() == "bearer" and hmac.compare_digest(token.strip().encode(), AGENTE_TOKEN.encode())

    def _tocar_sesion(self, s):
        """Renovación deslizante: si le faltan menos de RENOVAR_ANTES, la extiende y reemite la cookie."""
        ahora = time.time()
        if ahora - (s.get("ultimo") or 0) > 300:     # "ultimo uso": como mucho un UPDATE cada 5 min, no uno por pedido
            with canal.db() as c:
                c.execute("UPDATE sesiones SET ultimo=? WHERE hash=?", (ahora, s["hash"]))
            s["ultimo"] = ahora
        if s["expira"] - ahora > RENOVAR_ANTES:
            return
        with canal.db() as c:
            c.execute("UPDATE sesiones SET expira=? WHERE hash=?", (ahora + SESION_SEG, s["hash"]))
        s["expira"] = ahora + SESION_SEG
        self._extra_sesion = [self._cookie_sesion(self._cookie("jv"))]

    def _estatico(self, ruta):
        if ruta.startswith("/actualizador/"):
            nombre = urllib.parse.unquote(ruta[len("/actualizador/"):])
            if (not nombre or "/" in nombre or "\\" in nombre or "\x00" in nombre or nombre in (".", "..")
                    or Path(nombre).suffix.lower() not in (".json", ".exe", ".sig", ".zip")):
                return self._json({"error": "no_existe", "texto": "No existe."}, 404)
            f = (RELEASES / nombre).resolve()
            if RELEASES.resolve() not in f.parents or not f.is_file():
                return self._json({"error": "no_existe", "texto": "No existe."}, 404)
            tipo = {".json": "application/json", ".exe": "application/octet-stream",
                    ".zip": "application/octet-stream", ".sig": "application/octet-stream"}[Path(nombre).suffix.lower()]
            cuerpo = f.read_bytes()
            return self._enviar(cuerpo, tipo, extra=(("Cache-Control", "no-cache"),))
        nombre = "index.html" if ruta in ("", "/") else urllib.parse.unquote(ruta).lstrip("/")
        f = (ESTATICOS / nombre).resolve()
        if ESTATICOS.resolve() not in f.parents or not f.is_file() or f.suffix.lower() == ".md":   # CONTRATO.md y AGENTS.md no se sirven sin sesión (revisión de seguridad M3)
            return self._json({"error": "no_existe", "texto": "No existe."}, 404)
        tipo = {".js": "text/javascript", ".json": "application/manifest+json", ".woff2": "font/woff2"}.get(f.suffix) \
            or mimetypes.guess_type(f.name)[0] or "application/octet-stream"
        if f.suffix == ".js" or f.suffix in (".html", ".css", ".json"):
            tipo += "; charset=utf-8"
        cache = "public, max-age=604800" if f.suffix in (".woff2", ".png") else "no-cache"
        extra = [("Cache-Control", cache), ("Vary", "Accept-Encoding")] + ([("Service-Worker-Allowed", "/")] if f.name == "sw.js" else [])
        cuerpo, etag, comprimido = _estatico_cache(f)
        usar_gz = comprimido is not None and "gzip" in (self.headers.get("Accept-Encoding") or "").lower()
        etag_resp = etag[:-1] + '-gz"' if usar_gz else etag
        extra.append(("ETag", etag_resp))
        previos = [x.strip() for x in (self.headers.get("If-None-Match") or "").split(",")]
        if etag_resp in previos or "*" in previos:
            self.send_response(304)
            self._cabeceras(extra)
            self.end_headers()
            return
        if usar_gz:
            extra.append(("Content-Encoding", "gzip"))
        self._enviar(comprimido if usar_gz else cuerpo, tipo, extra=extra)

    def log_message(self, *a):
        pass


# ---------- rutas ----------
def r_sesion(h, s, q, ruta):
    huella = bool(s["credencial"]) or (h._cookie("jh") in _passkeys_ids(s["usuario"]) if h._cookie("jh") else False)
    h._json({"csrf": s["csrf"], "dispositivo": s["dispositivo"], "huella": huella, "usuario": s["usuario"],
             "permiso": s["alcance"]["permiso"], "maquinas": s["alcance"]["maquinas"],
             "totp": bool((canal.kv_leer("totp:" + s["usuario"]) or {}).get("activo"))})


def _entrar(h, credencial=None, usuario=DUENO):
    token, csrf = crear_sesion(nombre_dispositivo(h.headers.get("User-Agent", "")), credencial, usuario)
    extra = [h._cookie_sesion(token)] + ([h._cookie_huella(credencial)] if credencial else [])
    ip = h._ip()
    vistas = canal.kv_leer("ips_vistas", [])
    if ip not in vistas and ip not in ("127.0.0.1", "::1"):
        canal.kv_guardar("ips_vistas", vistas + [ip])
        canal.aviso_silencioso("IP nueva en la app", f"Entraron desde {ip} ({canal.ahora()[11:16]}, usuario {usuario}).")
    h._json({"csrf": csrf, "usuario": usuario, "permiso": alcance(usuario)["permiso"]}, extra=extra)


def _fallo(ip, h):
    panel_web._fallos.setdefault(ip, []).append(time.time())
    panel_web._fallos_total.append(time.time())
    if len(panel_web._fallos[ip]) == panel_web.MAX_FALLOS:
        threading.Thread(target=lambda: _decir(f"App: {panel_web.MAX_FALLOS} intentos fallidos desde {ip}. Bloqueada 15 min."), daemon=True).start()


def _limite(ip):
    if panel_web._bloqueado(ip):
        raise Error(429, "limite", "Demasiados intentos.", reintentar_en=300)


def r_login(h, s, q, ruta):
    ip, d = h._ip(), h._cuerpo()
    _limite(ip)
    clave = str(d.get("clave", ""))
    nombre = next((n for n, u in usuarios().items() if u["hash"] and panel_web.verificar(clave, u["hash"])), None)
    if not nombre:
        _fallo(ip, h)
        raise Error(401, "clave", "Contraseña incorrecta.")
    _entrar(h, usuario=nombre)


def r_salir(h, s, q, ruta):
    with canal.db() as c:
        c.execute("DELETE FROM sesiones WHERE hash=?", (s["hash"],))
    h._json({}, extra=[h._cookie_sesion("", borrar=True)])


def r_salir_todo(h, s, q, ruta):
    """Revocar todo: borra todas las sesiones, esta tambien. Las terminales abiertas se cortan en 5 s (term-vigia recibe 410)."""
    with canal.db() as c:
        c.execute("DELETE FROM sesiones WHERE usuario=?", (s["usuario"],))    # las del propio usuario: no corta a los demás
    h._json({}, extra=[h._cookie_sesion("", borrar=True)])


def r_pk_opciones(h, s, q, ruta):
    h._cuerpo()
    reto, challenge = _reto("get")
    h._json({"reto": reto, "publicKey": {"challenge": challenge, "rpId": DOMINIO, "timeout": 60000, "userVerification": "required",
                                         "allowCredentials": [{"type": "public-key", "id": i} for i in _passkeys_ids()]}})


def r_pk_entrar(h, s, q, ruta):
    ip, d = h._ip(), h._cuerpo()
    _limite(ip)
    try:
        cred = verificar_aserto(d)
    except (ValueError, KeyError, TypeError) as e:
        print(f"app_web: passkey: {e}", file=sys.stderr, flush=True)
        _fallo(ip, h)
        raise Error(401, "sin_sesion", "No pude verificar la huella.")
    usuario = _usuario_passkey(cred)
    if not alcance(usuario):     # la passkey de un usuario que se borró
        raise Error(401, "sin_sesion", "No pude verificar la huella.")
    _entrar(h, cred, usuario)


def r_pk_reg_opciones(h, s, q, ruta):
    h._cuerpo()
    reto, challenge = _reto("create")
    h._json({"reto": reto, "publicKey": {
        "challenge": challenge, "rp": {"id": DOMINIO, "name": "Astra"},
        "user": {"id": b64e(hashlib.sha256(b"astra-dueno" if s["usuario"] == DUENO else ("astra-" + s["usuario"]).encode()).digest()[:16]),
                 "name": s["usuario"], "displayName": s["usuario"].capitalize()},
        "pubKeyCredParams": [{"type": "public-key", "alg": -7}, {"type": "public-key", "alg": -257}],
        "authenticatorSelection": {"residentKey": "preferred", "userVerification": "required"},
        "attestation": "none", "timeout": 60000,
        "excludeCredentials": [{"type": "public-key", "id": i} for i in _passkeys_ids(s["usuario"])]}})


def r_pk_registro(h, s, q, ruta):
    """Registra una huella nueva. Pide la contraseña del usuario aunque ya haya sesión (revisión de seguridad A1, decisión del dueño
    2026-11-14) y avisa al dueño con nivel error, también cuando la registra Invitado."""
    d = h._cuerpo()
    ip = h._ip()
    _limite(ip)
    guardado = usuarios().get(s["usuario"], {}).get("hash", "")
    if not (guardado and panel_web.verificar(str(d.get("clave", "")), guardado)):
        _fallo(ip, h)
        raise Error(401, "clave", "Para registrar una huella hay que volver a poner la contraseña.")
    try:
        cred = registrar_passkey(d, str(d.get("nombre", "")), s["usuario"])
    except (ValueError, KeyError, TypeError) as e:
        print(f"app_web: registro passkey: {e}", file=sys.stderr, flush=True)
        raise Error(400, "invalido", "No pude registrar la huella.")
    with canal.db() as c:
        f = c.execute("SELECT * FROM passkeys WHERE id=?", (cred,)).fetchone()
        c.execute("UPDATE sesiones SET credencial=? WHERE hash=?", (cred, s["hash"]))
    try:
        canal.avisar(f"Se registró una huella nueva para {s['usuario']} desde {s['dispositivo']} ({ip}).", sistema=True, clase="error", titulo="Huella nueva")
    except Exception as e:  # noqa: BLE001  el aviso no frena el registro
        print(f"app_web: aviso de huella nueva: {e!r}", file=sys.stderr, flush=True)
    h._json({"dispositivo": {"id": "p_" + cred[:10], "nombre": f["nombre"], "creado": f["creado"]}}, extra=[h._cookie_huella(cred)])


# ---------- código del autenticador (TOTP, RFC 6238): alternativa a la passkey cuando el equipo no tiene Windows Hello ----------
def totp_codigo(secreto, contador):
    clave = base64.b32decode(secreto + "=" * (-len(secreto) % 8))
    mac = hmac.new(clave, struct.pack(">Q", contador), hashlib.sha1).digest()
    o = mac[-1] & 15
    return "%06d" % ((struct.unpack(">I", mac[o:o + 4])[0] & 0x7FFFFFFF) % 1000000)


def _totp_ok(usuario, codigo, ahora=None):
    """Acepta el código de ahora y el de 30 s antes o después; un código ya usado no sirve otra vez."""
    d = canal.kv_leer("totp:" + usuario) or {}
    codigo = re.sub(r"\D", "", str(codigo))
    if not d.get("secreto") or len(codigo) != 6:
        return False
    c0 = int((ahora if ahora is not None else time.time()) // 30)
    for c in (c0 - 1, c0, c0 + 1):
        if c > d.get("ultimo", -1) and hmac.compare_digest(totp_codigo(d["secreto"], c), codigo):
            canal.kv_guardar("totp:" + usuario, {**d, "ultimo": c})
            return True
    return False


def _totp_sesion(s):
    with canal.db() as c:
        c.execute("UPDATE sesiones SET credencial='totp' WHERE hash=?", (s["hash"],))


def r_totp_preparar(h, s, q, ruta):
    """Crea el secreto para el autenticador de Google. Pide la contraseña y avisa al dueño, igual que registrar una huella."""
    d = h._cuerpo()
    ip = h._ip()
    _limite(ip)
    guardado = usuarios().get(s["usuario"], {}).get("hash", "")
    if not (guardado and panel_web.verificar(str(d.get("clave", "")), guardado)):
        _fallo(ip, h)
        raise Error(401, "clave", "Para registrar el autenticador hay que volver a poner la contraseña.")
    if (canal.kv_leer("totp:" + s["usuario"]) or {}).get("activo"):
        raise Error(409, "ya", "Ya hay un autenticador registrado.")
    secreto = base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")
    canal.kv_guardar("totp:" + s["usuario"], {"secreto": secreto, "activo": False, "ultimo": -1})
    h._json({"secreto": secreto, "uri": "otpauth://totp/Astra:%s?secret=%s&issuer=Astra" % (urllib.parse.quote(s["usuario"]), secreto)})


def r_totp_activar(h, s, q, ruta):
    d = h._cuerpo()
    ip = h._ip()
    _limite(ip)
    if (canal.kv_leer("totp:" + s["usuario"]) or {}).get("activo") is not False:
        raise Error(400, "invalido", "Primero pedí el secreto.")
    if not _totp_ok(s["usuario"], d.get("codigo", "")):
        _fallo(ip, h)
        raise Error(401, "codigo", "Ese código no es válido. Revisá la hora del celular.")
    canal.kv_guardar("totp:" + s["usuario"], {**canal.kv_leer("totp:" + s["usuario"]), "activo": True})
    _totp_sesion(s)
    try:
        canal.avisar(f"Se registró el autenticador de códigos para {s['usuario']} desde {s['dispositivo']} ({ip}).", sistema=True, clase="error", titulo="Autenticador nuevo")
    except Exception as e:  # noqa: BLE001  el aviso no frena el registro
        print(f"app_web: aviso de autenticador nuevo: {e!r}", file=sys.stderr, flush=True)
    h._json({})


def r_totp_verificar(h, s, q, ruta):
    d = h._cuerpo()
    ip = h._ip()
    _limite(ip)
    if not (canal.kv_leer("totp:" + s["usuario"]) or {}).get("activo"):
        raise Error(404, "sin_totp", "Todavía no hay un autenticador registrado.")
    if not _totp_ok(s["usuario"], d.get("codigo", "")):
        _fallo(ip, h)
        raise Error(401, "codigo", "Ese código no es válido.")
    _totp_sesion(s)
    h._json({})


def r_dispositivos(h, s, q, ruta):
    actual_cred = s["credencial"] or h._cookie("jh")
    with canal.db() as c:
        sesiones = c.execute("SELECT * FROM sesiones WHERE expira > ? AND usuario=? ORDER BY creado DESC", (time.time(), s["usuario"])).fetchall()
        claves = c.execute("SELECT * FROM passkeys WHERE usuario=? ORDER BY creado DESC", (s["usuario"],)).fetchall()
    out = [{"id": "s_" + f["hash"][:10], "nombre": f"{f['dispositivo']} (sesión)", "creado": f["creado"], "actual": f["hash"] == s["hash"],
            "ultimo": iso(f["ultimo"] or (f["expira"] - SESION_SEG))}
           for f in sesiones]
    out += [{"id": "p_" + f["id"][:10], "nombre": f"{f['nombre']} (huella)", "creado": f["creado"], "actual": f["id"] == actual_cred}
            for f in claves]
    h._json({"dispositivos": out})


def r_dispositivos_borrar(h, s, q, ruta):
    i = str(h._cuerpo().get("id", ""))
    if not re.fullmatch(r"[sp]_[A-Za-z0-9_-]{1,12}", i):
        raise Error(400, "invalido", "Dispositivo inválido.")
    propia = False
    with canal.db() as c:
        if i[0] == "s":
            propia = s["hash"].startswith(i[2:])
            c.execute("DELETE FROM sesiones WHERE hash LIKE ? AND usuario=?", (i[2:] + "%", s["usuario"]))
        else:
            creds = [f["id"] for f in c.execute("SELECT id FROM passkeys WHERE id LIKE ? AND usuario=?", (i[2:] + "%", s["usuario"]))]
            propia = s["credencial"] in creds
            for cred in creds:
                c.execute("DELETE FROM passkeys WHERE id=?", (cred,))
                c.execute("DELETE FROM sesiones WHERE credencial=?", (cred,))
    h._json({}, extra=[h._cookie_sesion("", borrar=True)] if propia else ())


def _entero(q, clave, defecto):
    try:
        return int(q.get(clave, [defecto])[0])
    except ValueError:
        raise Error(400, "invalido", "Parámetro inválido.")


def _hilo(valor):
    """"dia" o "plata"; vacío cae en "dia" (el default del server)."""
    valor = valor or "dia"
    if valor not in ("dia", "plata"):
        raise Error(400, "invalido", "Parámetro inválido.")
    return valor


def r_mensajes(h, s, q, ruta):
    antes = _entero(q, "antes", 0) or None
    dia = q.get("dia", [None])[0]
    hilo = _hilo(q.get("hilo", [None])[0])
    if dia is not None and not re.fullmatch(r"\d{4}-\d\d-\d\d", dia):
        raise Error(400, "invalido", "Parámetro inválido.")
    msgs, hay_mas = canal.historial_msgs(antes, _entero(q, "limite", 40), dia, hilo)
    vaciado = canal.vaciado_piso(dia, hilo) is not None
    h._json({"mensajes": msgs, "hay_mas": hay_mas, "ultimo": canal.ultimo_evento(),
             "vaciados": canal.vaciados(dia, hilo) if dia else 0, "vaciado": vaciado})


def r_fijados(h, s, q, ruta):
    h._json({"fijados": canal.fijados(_entero(q, "limite", 20))})


def r_buscar(h, s, q, ruta):
    h._json({"resultados": canal.buscar(q.get("q", [""])[0], _hilo(q.get("hilo", [None])[0]), _entero(q, "limite", 30))})


def r_fijar(h, s, q, ruta):
    d = h._cuerpo()
    id_ = d.get("id")
    if not isinstance(id_, int) or isinstance(id_, bool):
        raise Error(400, "invalido", "Mensaje inválido.")
    valor = d.get("fijado", False)
    if not isinstance(valor, bool):
        if not (isinstance(valor, int) and valor in (0, 1)):
            raise Error(400, "invalido", "Mensaje inválido.")
        valor = bool(valor)
    m = canal.fijar(id_, valor)
    if not m:
        raise Error(404, "no_existe", "Ese mensaje no existe.")
    h._json({"mensaje": m})


def r_dias(h, s, q, ruta):
    h._json({"dias": canal.dias_con_mensajes(hilo=_hilo(q.get("hilo", [None])[0]))})


def r_vaciar(h, s, q, ruta):
    _vaciar(_hilo(h._cuerpo().get("hilo")))
    h._json({})


def r_recuperar(h, s, q, ruta):
    _recuperar(_hilo(h._cuerpo().get("hilo")))
    h._json({})


def r_chat(h, s, q, ruta):
    d = h._cuerpo()
    texto, cid = str(d.get("texto", "")).strip(), d.get("cid")
    hilo = _hilo(d.get("hilo"))
    if not texto or len(texto) > 8000 or (cid is not None and not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", str(cid))):
        raise Error(400, "invalido", "Escribí algo.")
    m, nuevo = canal.mensaje_nuevo("yo", texto, cid=str(cid) if cid else None, hilo=hilo)
    if nuevo:
        threading.Thread(target=_atender, args=(texto, hilo), daemon=True).start()
    h._json({"mensaje": m})


def r_sugeridos(h, s, q, ruta):
    h._json({"sugeridos": canal.sugeridos(min(max(_entero(q, "limite", 12), 1), 30))})


def _recordatorios():
    return [{"id": i, "texto": t, "cuando": w.isoformat(timespec="seconds"), "diario": d} for i, t, w, d, _ in pruebas.recordatorios_activos()]


def r_fichas(h, s, q, ruta):
    codigo, obj = fichas_web.atender(h.command, ruta, q, h._cuerpo() if h.command == "POST" else {}, s["alcance"]["permiso"])
    h._json(obj, codigo)


def r_programadas(h, s, q, ruta):
    ahora = datetime.fromisoformat(canal.ahora())
    codigo, obj = programadas_web.atender(h.command, ruta, q, h._cuerpo() if h.command == "POST" else {}, s["alcance"]["permiso"], ahora)
    h._json(obj, codigo)


def _programada_correr(id, ahora):
    import ceo
    import programadas
    return programadas.correr_ahora(id, ahora, _code, ceo.KV(canal.kv_leer, canal.kv_guardar), canal.avisar)


programadas_web.correr = _programada_correr


def r_estudio(h, s, q, ruta):
    """Estudio: especialidades, subida por partes (cuerpo crudo de ~4 MB), trabajos, aprobar y archivos con Range. Todo pasa por el puente (dev)."""
    permiso, alc = s["alcance"]["permiso"], _alcance_code(s)

    def op(nombre, datos):
        return _code("estudio_" + nombre, datos, alc)
    if ruta == "/api/estudio/archivo":
        cod, cab, trozos = estudio_web.archivo(q, h.headers.get("Range"), permiso, op)
        h.send_response(cod)
        for k, v in cab.items():
            h.send_header(k, v)
        h._cabeceras()
        h.end_headers()
        for t in trozos:
            h.wfile.write(t)
        return
    d = {}
    if h.command == "POST":
        if ruta == "/api/estudio/subir/parte":
            n = int(h.headers.get("Content-Length") or 0)
            if n > estudio_web.MAX_PARTE:
                raise Error(400, "invalido", "La parte es demasiado grande.")
            d = {"_bytes": h.rfile.read(n)}
        else:
            d = h._cuerpo()
    cod, obj = estudio_web.atender(h.command, ruta, q, d, permiso, op)
    h._json(obj, cod)


def r_cuentas(h, s, q, ruta):
    """Cuentas: la pantalla del login (capturas y toques) y los pedidos. Solo el dueño; todo pasa por el puente (dev)."""
    permiso, alc = s["alcance"]["permiso"], _alcance_code(s)

    def op(nombre, datos):
        return _code("cuentas_" + nombre, datos, alc)
    if ruta == "/api/cuentas/pantalla":
        cod, cab, datos = cuentas_web.pantalla(q, permiso, op)
        h.send_response(cod)
        for k, v in cab.items():
            h.send_header(k, v)
        h._cabeceras()
        h.end_headers()
        h.wfile.write(datos)
        return
    d = h._cuerpo(512 * 1024 if ruta == "/api/cuentas/cookies" else MAX_CUERPO) if h.command == "POST" else {}
    cod, obj = cuentas_web.atender(h.command, ruta, q, d, permiso, op)
    h._json(obj, cod)


def r_recordatorios(h, s, q, ruta):
    h._json({"recordatorios": _recordatorios()})


def r_recordatorio_accion(h, s, q, ruta):
    d = h._cuerpo()
    id_, accion = d.get("id"), d.get("accion")
    if accion not in ("hecho", "borrar", "posponer") or not isinstance(id_, int) or isinstance(id_, bool):
        raise Error(400, "invalido", "Pedido inválido.")
    if id_ not in [r["id"] for r in _recordatorios()]:
        raise Error(404, "no_existe", "Ese recordatorio ya no está.")
    if accion == "borrar":
        pruebas.borrar_recordatorio(id_)
    elif accion == "hecho":
        pruebas.hacer_recordatorio(id_)
    else:
        ahora, minutos = datetime.fromisoformat(canal.ahora()), d.get("minutos")
        if d.get("manana") is True:
            cuando = (ahora + timedelta(days=1)).replace(hour=9, minute=0, second=0, microsecond=0)
        elif minutos in (10, 60):
            cuando = ahora + timedelta(minutes=minutos)
        else:
            raise Error(400, "invalido", "Pedido inválido.")
        pruebas.posponer_recordatorio(id_, cuando)
    h._json({"recordatorios": _recordatorios()})


def r_eventos(h, s, q, ruta):
    try:
        ultimo, evs = canal.eventos(_entero(q, "desde", 0), _entero(q, "espera", 25), _entero(q, "p", 0) if "p" in q else None)
    except canal.Desfasado:
        raise Error(410, "desfasado", "Hay que recargar.")
    if not evs:    # latido: venció la espera sin novedades; el front ignora los tipos que no conoce
        evs = [{"tipo": "ping", "ts": canal.ahora()}]
    h._json({"ultimo": ultimo, "eventos": evs})


def r_boton(h, s, q, ruta):
    d = h._cuerpo()
    boton = str(d.get("boton", ""))
    with _lock_boton:   # dos toques (o dos dispositivos) a la vez: gana uno solo
        m = canal.mensaje_por_id(d.get("mensaje") if isinstance(d.get("mensaje"), int) else -1)
        if not m:
            raise Error(404, "no_existe", "Ese mensaje no existe.")
        if m["resultado"] or not any(b["id"] == boton for b in m["botones"]):
            return h._json({"mensaje": m})
        m = canal.actualizar(m["id"], botones=[], resultado={"texto": "Procesando...", "estado": "pendiente"})
    threading.Thread(target=_boton, args=(m, boton), daemon=True).start()
    h._json({"mensaje": m})


AGENTE_PERMITIDAS = ("clientes", "pc_trabajo", "encender_pc")   # lo único que alcanza un agente de Claude por /api/agente
AGENTE_LIMITE = 30            # pedidos por minuto por token
_agente_pedidos = []          # instantes de los últimos pedidos (en memoria)
_lock_agente = threading.Lock()


def r_agente(h, s, q, ruta):
    """API de agentes (MCP de Claude Code): ruta de máquina con Bearer AGENTE_TOKEN, sin sesión ni CSRF. Lista blanca fija."""
    if not AGENTE_TOKEN:
        raise Error(503, "sin_token", "El server no tiene AGENTE_TOKEN.")
    if not h._token_agente():
        raise Error(401, "sin_sesion", "Token inválido.")
    ahora = time.time()
    with _lock_agente:
        _agente_pedidos[:] = [t for t in _agente_pedidos if ahora - t < 60]
        if len(_agente_pedidos) >= AGENTE_LIMITE:
            raise Error(429, "limite", "Demasiados pedidos, esperá un minuto.")
        _agente_pedidos.append(ahora)
    d = h._cuerpo()
    op = d.get("op")
    quien = "claude:" + re.sub(r"[^\w.-]", "", str(d.get("agente") or ""))[:40]
    if op == "herramientas":
        r = _herramienta({"op": "herramientas"})
        return h._json({"herramientas": [x for x in r.get("herramientas", []) if x.get("name") in AGENTE_PERMITIDAS]})
    if op == "llamar":
        if d.get("name") not in AGENTE_PERMITIDAS:
            raise Error(403, "prohibido", "Esa herramienta no está habilitada para agentes.")
        args = d.get("args")
        return h._json(_herramienta({"op": "llamar", "name": d["name"], "args": args if isinstance(args, dict) else {}, "agente": quien}))
    if op == "avisar":
        return h._json(_herramienta({"op": "avisar", "texto": str(d.get("texto") or ""), "clave": None, "clase": None, "sistema": False}))
    raise Error(400, "invalido", "Op desconocida.")


MAX_SUBIDA = 12 * 1024 * 1024
MAX_SUBIDA_CHAT = 50 * 1024 * 1024   # adjuntos del chat; el resto del sobre multipart se suma aparte


def r_subir(h, s, q, ruta):
    """Adjunta un archivo al chat: multipart con `archivo` y `texto` opcional (la ficha de la foto). Las imágenes salen como foto."""
    n = int(h.headers.get("Content-Length") or 0)
    if not n or n > MAX_SUBIDA_CHAT + 1024 * 1024:
        raise Error(400, "invalido", "El archivo está vacío o pesa más de 50 MB.")
    ct = h.headers.get("Content-Type") or ""
    if not ct.startswith("multipart/form-data"):
        raise Error(400, "invalido", "No entendí el pedido.")
    msg = email.message_from_bytes(b"Content-Type: " + ct.encode() + b"\r\nMIME-Version: 1.0\r\n\r\n" + h.rfile.read(n), policy=email.policy.HTTP)
    partes = {p.get_param("name", header="content-disposition"): p for p in msg.iter_parts()} if msg.is_multipart() else {}
    arch = partes.get("archivo")
    if arch is None:
        raise Error(400, "invalido", "Falta el archivo.")
    datos = arch.get_payload(decode=True) or b""
    if len(datos) > MAX_SUBIDA_CHAT:
        raise Error(400, "invalido", "El archivo pesa más de 50 MB.")
    nombre = os.path.basename(arch.get_filename() or "archivo")[:80]
    mime = arch.get_content_type()
    texto = ""
    if partes.get("texto") is not None:
        texto = (partes["texto"].get_payload(decode=True) or b"").decode("utf-8", "replace").strip()[:2000]
    if mime in ("image/jpeg", "image/png", "image/webp"):
        adj = {"tipo": "imagen", "titulo": nombre}
        if texto:
            adj["ficha"] = texto   # la ficha no se muestra como mensaje: la app la abre al tocar la foto o su símbolo
            texto = ""
    else:
        adj = {"tipo": "archivo", "titulo": nombre, "bytes": len(datos)}
    adj["url"] = "/api/archivo/%d" % canal.archivo_guardar(datos, nombre, mime)
    m, _ = canal.mensaje_nuevo("yo", texto, adjunto=adj)
    h._json({"mensaje": m})


def r_proyecto_subir(h, s, q, ruta):
    """Sube un archivo/imagen a un proyecto (multipart: archivo, proyecto, titulo opcional)."""
    n = int(h.headers.get("Content-Length") or 0)
    if not n or n > MAX_SUBIDA:
        raise Error(400, "invalido", "El archivo está vacío o pesa más de 12 MB.")
    ct = h.headers.get("Content-Type") or ""
    if not ct.startswith("multipart/form-data"):
        raise Error(400, "invalido", "No entendí el pedido.")
    msg = email.message_from_bytes(b"Content-Type: " + ct.encode() + b"\r\nMIME-Version: 1.0\r\n\r\n" + h.rfile.read(n), policy=email.policy.HTTP)
    partes = {p.get_param("name", header="content-disposition"): p for p in msg.iter_parts()} if msg.is_multipart() else {}
    arch = partes.get("archivo")
    if arch is None:
        raise Error(400, "invalido", "Falta el archivo.")
    datos = arch.get_payload(decode=True) or b""
    nombre = os.path.basename(arch.get_filename() or "archivo")[:80]
    mime = arch.get_content_type()
    proyecto = ""
    if partes.get("proyecto") is not None:
        proyecto = (partes["proyecto"].get_payload(decode=True) or b"").decode("utf-8", "replace").strip()
    if not proyecto:
        raise Error(400, "invalido", "Falta el proyecto.")
    titulo = nombre
    if partes.get("titulo") is not None:
        t = (partes["titulo"].get_payload(decode=True) or b"").decode("utf-8", "replace").strip()
        if t:
            titulo = t[:80]
    if mime in ("image/jpeg", "image/png", "image/webp"):
        tipo = "imagen"
    else:
        tipo = "archivo"
    archivo_id = canal.archivo_guardar(datos, nombre, mime)
    try:
        r = _code("proy_rec_agregar", {"id": proyecto, "tipo": tipo, "titulo": titulo,
                                       "ref": "/api/archivo/%d" % archivo_id}, _alcance_code(s))
    except Exception:
        info = canal.archivo(archivo_id)
        if info and info.get("ruta"):
            try:
                os.remove(info["ruta"])
            except OSError:
                pass
        raise
    h._json(r)


def r_fs_bajar(h, s, q, ruta):
    """Baja un archivo: llama al puente, decodifica base64 y responde el archivo crudo con Content-Disposition attachment."""
    if _vision(s):
        raise Error(403, "solo_lectura", "Modo visión: se mira, no se baja.")
    _exigir_terminal(s)
    d = {k: v[0] for k, v in q.items()}
    r = _code("fs_bajar", d, _alcance_code(s))
    datos = base64.b64decode(r["datos"])
    nombre = r["nombre"]
    h.send_response(200)
    h.send_header("Content-Type", "application/octet-stream")
    h.send_header("Content-Length", str(len(datos)))
    h.send_header("Cache-Control", "no-store")
    h.send_header("Content-Disposition", "attachment; filename*=UTF-8''" + urllib.parse.quote(nombre))
    h._cabeceras()
    h.end_headers()
    h.wfile.write(datos)


def r_code_adjuntar(h, s, q, ruta):
    """Archivo cualquiera para una sesión de Code (multipart: id, archivo). Tope 50 MB; el puente lo guarda donde corre Claude."""
    _exigir_terminal(s)
    n = int(h.headers.get("Content-Length") or 0)
    if not n or n > 50 * 1024 * 1024 + 1024 * 1024:   # el resto es el sobre multipart
        raise Error(400, "invalido", "El archivo está vacío o pesa más de 50 MB.")
    ct = h.headers.get("Content-Type") or ""
    if not ct.startswith("multipart/form-data"):
        raise Error(400, "invalido", "No entendí el pedido.")
    msg = email.message_from_bytes(b"Content-Type: " + ct.encode() + b"\r\nMIME-Version: 1.0\r\n\r\n" + h.rfile.read(n), policy=email.policy.HTTP)
    partes = {p.get_param("name", header="content-disposition"): p for p in msg.iter_parts()} if msg.is_multipart() else {}
    arch = partes.get("archivo")
    if arch is None:
        raise Error(400, "invalido", "Falta el archivo.")
    datos = arch.get_payload(decode=True) or b""
    if not datos or len(datos) > 50 * 1024 * 1024:
        raise Error(400, "invalido", "El archivo está vacío o pesa más de 50 MB.")
    sid = (partes["id"].get_payload(decode=True) or b"").decode("utf-8", "replace").strip() if partes.get("id") is not None else ""
    nombre = os.path.basename(arch.get_filename() or "archivo")[:120]
    h._json(_code("adjuntar", {"id": sid, "nombre": nombre, "datos": base64.b64encode(datos).decode()}, _alcance_code(s)))


def r_fs_subir(h, s, q, ruta):
    """Sube un archivo al explorador: multipart con archivo, maquina, ruta, reemplazar. Tope 8 MB."""
    _exigir_terminal(s)   # como bajar: escribir en el home del server o de las PCs pide la huella (revisión de seguridad C3)
    n = int(h.headers.get("Content-Length") or 0)
    if not n or n > 8 * 1024 * 1024 + 1024 * 1024:   # el archivo es de 8 MB: el resto es el sobre multipart
        raise Error(400, "invalido", "El archivo está vacío o pesa más de 8 MB.")
    ct = h.headers.get("Content-Type") or ""
    if not ct.startswith("multipart/form-data"):
        raise Error(400, "invalido", "No entendí el pedido.")
    msg = email.message_from_bytes(b"Content-Type: " + ct.encode() + b"\r\nMIME-Version: 1.0\r\n\r\n" + h.rfile.read(n), policy=email.policy.HTTP)
    partes = {p.get_param("name", header="content-disposition"): p for p in msg.iter_parts()} if msg.is_multipart() else {}
    arch = partes.get("archivo")
    if arch is None:
        raise Error(400, "invalido", "Falta el archivo.")
    datos = arch.get_payload(decode=True) or b""
    if not datos:
        raise Error(400, "invalido", "El archivo está vacío.")
    if len(datos) > 8 * 1024 * 1024:
        raise Error(400, "invalido", "El archivo pesa más de 8 MB.")
    nombre = os.path.basename(arch.get_filename() or "archivo")[:255]
    maquina = ""
    if partes.get("maquina") is not None:
        maquina = (partes["maquina"].get_payload(decode=True) or b"").decode("utf-8", "replace").strip()
    ruta_carpeta = ""
    if partes.get("ruta") is not None:
        ruta_carpeta = (partes["ruta"].get_payload(decode=True) or b"").decode("utf-8", "replace").strip()
    reemplazar = False
    if partes.get("reemplazar") is not None:
        reemplazar = (partes["reemplazar"].get_payload(decode=True) or b"").decode("utf-8", "replace").strip() == "1"
    d = {"maquina": maquina, "ruta": ruta_carpeta, "nombre": nombre, "datos": base64.b64encode(datos).decode(), "reemplazar": reemplazar}
    r = _code("fs_subir", d, _alcance_code(s))
    h._json(r)


def r_identificar(h, s, q, ruta):
    """Ficha de lo que hay en una foto: el cuerpo es el JPEG crudo. 503 si no hay cupo de visión (la app adjunta igual, sin ficha)."""
    n = int(h.headers.get("Content-Length") or 0)
    if not n or n > 6 * 1024 * 1024:
        raise Error(400, "invalido", "La foto está vacía o es demasiado grande.")
    import ia
    try:
        ficha = ia.identificar(h.rfile.read(n))
    except Exception as e:
        print("identificar:", type(e).__name__, str(e)[:200], file=sys.stderr, flush=True)
        raise Error(503, "sin_vision", "No pude identificar la foto ahora.")
    h._json({"ficha": ficha})


def r_comandos(h, s, q, ruta):
    """Los comandos del "/" de la charla (los llena bot al arrancar)."""
    h._json({"comandos": _comandos})


ARCHIVO_INLINE = ("image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm", "video/quicktime", "audio/mpeg", "audio/mp4",
                  "audio/webm", "audio/ogg", "audio/wav", "audio/x-wav", "audio/aac", "audio/x-m4a", "application/pdf", "text/plain")


def r_archivo(h, s, q, ruta):
    try:
        a = canal.archivo(int(ruta.rsplit("/", 1)[1]))
    except ValueError:
        a = None
    if not a or not os.path.isfile(a["ruta"]):
        raise Error(404, "no_existe", "No existe.")
    total = os.path.getsize(a["ruta"])
    ini, fin, codigo = 0, total - 1, 200
    rango = h.headers.get("Range")
    if rango:
        m = re.fullmatch(r"bytes=(\d*)-(\d*)", rango.strip())
        if not m or not (m[1] or m[2]):
            return _sin_rango(h, total)
        if m[1]:
            ini, fin = int(m[1]), min(int(m[2]) if m[2] else total - 1, total - 1)
        else:
            ini = max(total - int(m[2]), 0)
        if ini > fin or ini >= total:
            return _sin_rango(h, total)
        codigo = 206
    h.send_response(codigo)
    seguro = (a["mime"] or "").split(";")[0].strip().lower() in ARCHIVO_INLINE   # html, svg y lo desconocido se bajan: no se abren en el origen de la app (M2)
    for k, v in (("Content-Type", a["mime"] if seguro else "application/octet-stream"), ("Content-Length", str(fin - ini + 1)), ("Accept-Ranges", "bytes"),
                 ("Cache-Control", "private, max-age=3600"),
                 ("Content-Disposition", ("inline" if seguro else "attachment") + "; filename*=UTF-8''" + urllib.parse.quote(a["nombre"] or "archivo"))):
        h.send_header(k, v)
    if codigo == 206:
        h.send_header("Content-Range", f"bytes {ini}-{fin}/{total}")
    h._cabeceras()
    h.end_headers()
    with open(a["ruta"], "rb") as f:
        f.seek(ini)
        resto = fin - ini + 1
        while resto > 0:
            b = f.read(min(65536, resto))
            if not b:
                break
            h.wfile.write(b)
            resto -= len(b)


def r_dictado(h, s, q, ruta):
    """Dictado: GET dice si el server transcribe (Groq Whisper); POST recibe el audio crudo (el Content-Type es el del
    MediaRecorder) y devuelve el texto ya puntuado. 503 si no hay dictado: la app usa el reconocimiento del navegador."""
    if h.command == "GET":
        return h._json({"whisper": dictado.disponible()})
    n = int(h.headers.get("Content-Length") or 0)
    if not n:
        raise Error(400, "invalido", "No llegó audio.")
    if n > dictado.MAX_AUDIO:
        raise Error(400, "invalido", "El audio es demasiado largo.")
    audio = h.rfile.read(n)
    t0 = time.time()
    try:
        texto = dictado.transcribir(audio, h.headers.get("Content-Type") or "audio/webm")
    except dictado.SinDictado as e:
        voz.tiempo("dictado", t0, bytes=n, ok=0)
        raise Error(503, "sin_dictado", str(e))
    voz.tiempo("dictado", t0, bytes=n, modelo=dictado.MODELO, ok=1)
    h._json({"texto": texto})


def r_voz(h, s, q, ruta):
    """El mp3 de un trozo de texto con la voz de Astra (Fish Audio, `voz.py`). La app lo usa en "Escuchar":
    `<audio src="/api/voz?t=...">`, mismo origen (la CSP no deja `blob:`). 503 si no hay voz: la app lee con el navegador."""
    texto = (q.get("t", [""])[0] or "").strip()
    if not texto or len(texto) > voz.MAX_TEXTO:
        raise Error(400, "invalido", "Texto inválido.")
    if q.get("wav", [""])[0] == "1":   # PCM para un cliente sin decodificador de mp3 (app de escritorio de Windows)
        try:
            datos = voz.generar_wav(texto)
        except voz.SinVoz as e:
            raise Error(503, "sin_voz", str(e))
        return h._enviar(datos, "audio/wav", extra=(("Cache-Control", "private, max-age=86400"),))
    charla = q.get("m", [""])[0] == "charla"
    if charla:   # streaming de la cuenta paga: el primer audio sale mientras Fish sigue generando (sin Content-Length: HTTP/1.0 corta al cerrar)
        t0 = time.time()
        try:
            flujo = voz.generar_flujo(texto)
            voz.tiempo("sintesis_ttfb", t0, cache=int(isinstance(flujo, bytes)), chars=len(texto))
        except voz.SinVoz:
            flujo = None   # sin paga o sin saldo: abajo cae a la gratis
        if isinstance(flujo, bytes):
            return h._enviar(flujo, "audio/mpeg", extra=(("Cache-Control", "private, max-age=86400"),))
        if flujo is not None:
            h.send_response(200)
            h.send_header("Content-Type", "audio/mpeg")
            h._cabeceras((("Cache-Control", "private, max-age=86400"), ("X-Accel-Buffering", "no"), *getattr(h, "_extra_sesion", ())))
            h.end_headers()
            try:
                for c in flujo:
                    h.wfile.write(c)
                    h.wfile.flush()
            except OSError:
                pass   # el navegador cortó (otra frase, apagó el modo): el generador se cierra solo
            finally:
                flujo.close()
            return
    try:
        datos = voz.generar(texto, charla=charla)
    except voz.SinVoz as e:
        raise Error(503, "sin_voz", str(e))
    h._enviar(datos, "audio/mpeg", extra=(("Cache-Control", "private, max-age=86400"),))


def _voz_previa(texto):
    """Hilo de `canal.avisar`: el primer trozo del mensaje nuevo queda en caché, así "Escuchar" arranca al toque
    (el resto se pide mientras suena). Un fallo solo se loguea: la app cae a la voz del navegador."""
    t = voz.trozos(texto)
    try:
        if t:
            voz.generar(t[0])
    except voz.SinVoz as e:
        print(f"app_web: voz previa: {e}", file=sys.stderr, flush=True)


def _sin_rango(h, total):
    h.send_response(416)
    h.send_header("Content-Range", f"bytes */{total}")
    h.send_header("Content-Length", "0")
    h.end_headers()


def r_panel(h, s, q, ruta):
    h._json(armar_panel())


def armar_estado():
    """Lo de la pantalla Hoy en un solo pedido (app/CONTRATO.md "Estado"). Solo datos que ya existen; sin cupo (vive en el puente)."""
    ahora = datetime.fromisoformat(canal.ahora())
    out = {}
    try:
        m = re.search(r'VERSION\s*=\s*"([^"]+)"', (ESTATICOS / "sw.js").read_text(encoding="utf-8"))
        if m:
            out["version"] = m.group(1)
    except OSError:
        pass
    out["ahora"] = ahora.isoformat(timespec="seconds")
    astra = {"estado": "libre"}
    with canal.db() as c:   # misma señal que el indicador del chat: el ultimo evento `escribiendo`
        f = c.execute("SELECT datos, ts FROM eventos WHERE tipo='escribiendo' ORDER BY id DESC LIMIT 1").fetchone()
    if f and time.time() - f["ts"] < 600:
        try:
            d = json.loads(f["datos"])
        except ValueError:
            d = {}
        if d.get("valor"):
            astra = {"estado": "pensando", **({"fase": d["fase"]} if d.get("fase") else {})}
    out["astra"] = astra
    out["pcs"] = _pcs_vista()
    hoy = ahora.date()
    out["pruebas"] = [{"id": i, "materia": m, "fecha": f.isoformat(), "dias": (f - hoy).days} for i, m, f in pruebas.listar(hoy)[:3]]
    out["recordatorios"] = _recordatorios()[:3]
    return out


def r_estado(h, s, q, ruta):
    h._json(armar_estado())


def r_accion(h, s, q, ruta):
    d = h._cuerpo()
    accion, arg = str(d.get("accion", "")), str(d.get("arg", ""))
    if accion not in ACCIONES:
        raise Error(400, "invalido", "Acción desconocida.")
    if accion in CONFIRMAR and d.get("confirmado") is not True:
        raise Error(409, "confirmar", "Confirmá la acción.")
    ok, texto = hacer_accion(accion, arg)
    canal.emitir("panel")
    h._json({"ok": ok, "texto": texto})


def r_avisos(h, s, q, ruta):
    lista, n = canal.avisos(_entero(q, "limite", 50))
    h._json({"avisos": lista, "sin_leer": n, "sin_leer_accion": canal.sin_leer_accion(),
             "sistema_abiertos": canal.abiertos_sistema()})


def r_aviso_voz(h, s, q, ruta):
    """Versión hablada de un aviso (Gemini, `ia.aviso_hablado`), cacheada en kv `aviso_voz:<id>:<hash del texto>`.
    404 si no existe; 503 si Gemini falla o tarda (el cliente usa su limpieza local)."""
    try:
        i = int(q.get("id", [""])[0])
    except ValueError:
        raise Error(400, "invalido", "id inválido.")
    import ia
    a = canal.aviso_por_id(i)
    if not a:
        raise Error(404, "no_existe", "No existe ese aviso.")
    base = (a.get("titulo") or "") + "|" + (a.get("texto") or "")
    clave = f"aviso_voz:{i}:{hashlib.sha1(base.encode('utf-8')).hexdigest()[:12]}"
    texto = canal.kv_leer(clave)
    if not isinstance(texto, str) or not texto:
        try:
            texto = ia.aviso_hablado(a.get("titulo"), a.get("texto"))
        except Exception as e:
            raise Error(503, "sin_voz_aviso", f"No pude preparar la versión hablada ({type(e).__name__}).")
        canal.kv_guardar(clave, texto)
    h._json({"texto": texto})


def r_informe_hoy(h, s, q, ruta):
    """El informe de buen día (kv informe_hoy de bot.briefing_ahora), solo si es de hoy, partido por párrafo."""
    inf = canal.kv_leer("informe_hoy")
    if not inf or inf.get("fecha") != canal.ahora()[:10]:
        h._json({"informe": None})
        return
    ids = {n.get("id") for n in inf.get("noticias") or []}
    secciones = []
    for p in (x.strip() for x in re.split(r"\n+", inf.get("texto") or "")):
        if p:
            citas = sorted({int(c) for c in re.findall(r"\[(\d+)\]", p)} & ids)
            secciones.append({"texto": p, "voz": re.sub(r" {2,}", " ", noticias.limpiar_citas(p, 0)).strip(), "citas": citas})
    nots = [{**n, "imagen": "/api/archivo/%s" % n["imagen"] if n.get("imagen") else None} for n in inf.get("noticias") or []]
    h._json({"informe": {"fecha": inf["fecha"], "voz": inf.get("voz") or "", "secciones": secciones, "noticias": nots}})


def r_laboratorio_activo(h, s, q, ruta):
    """Lee o guarda la bandera que activa/para el laboratorio (switch de la pestaña Informes).
    GET devuelve el estado; POST lo guarda y, si se activa, arranca lab.py en un hilo."""
    if h.command == "GET":
        band = canal.kv_leer("laboratorio_activo") or {}
        if isinstance(band, dict):
            h._json({"activo": bool(band.get("activo")), "desde": band.get("desde"), "ciclos": int(band.get("ciclos") or 3)})
        else:
            h._json({"activo": False, "desde": None, "ciclos": 3})
        return
    d = h._cuerpo()
    activo = bool(d.get("activo"))
    ciclos = int(d.get("ciclos") or 3)
    ahora = datetime.now()
    canal.kv_guardar("laboratorio_activo", {"activo": activo, "desde": ahora.isoformat(timespec="minutes"), "ciclos": ciclos})
    if activo:
        lab_py = Path.home() / "lab" / "lab.py"
        if lab_py.is_file():
            threading.Thread(target=lambda: subprocess.run([sys.executable, str(lab_py), "--agenda"], capture_output=True, text=True, timeout=120), daemon=True).start()
            threading.Thread(target=lambda: subprocess.run([sys.executable, str(lab_py), "--ciclos", str(ciclos)], capture_output=True, text=True, timeout=ciclos * 60 * 60), daemon=True).start()
    h._json({"ok": True, "activo": activo})


def r_leidos(h, s, q, ruta):
    d = h._cuerpo()
    try:
        n = canal.marcar_leidos(ids=d.get("ids"), hasta=d.get("hasta"), todos=d.get("todos") is True)
    except (ValueError, TypeError):
        raise Error(400, "invalido", "Avisos inválidos.")
    h._json({"sin_leer": n})


def r_uso(h, s, q, ruta):
    d = h._cuerpo()
    vista = d.get("vista")
    ms = d.get("ms")
    if not isinstance(vista, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", vista) \
            or not isinstance(ms, int) or isinstance(ms, bool) or not (0 <= ms <= 86400000):
        raise Error(400, "invalido", "Uso inválido.")
    if str(canal.kv_leer("uso_medir", "1")) != "0":
        canal.uso_anotar(s["usuario"], vista, ms)
    h._json({"ok": True})


def r_uso_medir(h, s, q, ruta):
    """Interruptor del contador de uso (solo del dueño): GET devuelve si mide, POST lo prende o apaga."""
    if h.command == "POST":
        medir = h._cuerpo().get("medir")
        if not isinstance(medir, bool):
            raise Error(400, "invalido", "Falta si medir o no.")
        canal.kv_guardar("uso_medir", "1" if medir else "0")
    h._json({"medir": str(canal.kv_leer("uso_medir", "1")) != "0"})


def r_push_clave(h, s, q, ruta):
    if not webpush.configurado():
        raise Error(501, "no_soportado", "Las notificaciones no están configuradas en el server.")
    h._json({"clave": webpush.clave_publica()})


PUSH_HOSTS = ("fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com")   # servicios de push de los navegadores


def _endpoint_push_ok(endpoint):
    """El server hace POST a lo que diga la suscripción: solo a los servicios de push conocidos (revisión de seguridad M8, SSRF ciego)."""
    host = (urllib.parse.urlparse(endpoint).hostname or "").lower()
    return any(host == x or host.endswith("." + x) for x in PUSH_HOSTS)


def r_push_suscribir(h, s, q, ruta):
    d = h._cuerpo()
    k = d.get("keys") or {}
    if not (isinstance(d.get("endpoint"), str) and d["endpoint"].startswith("https://") and k.get("p256dh") and k.get("auth")
            and _endpoint_push_ok(d["endpoint"])):
        raise Error(400, "invalido", "Suscripción inválida.")
    with canal.db() as c:
        c.execute("INSERT OR REPLACE INTO suscripciones (endpoint, p256dh, auth, usuario) VALUES (?,?,?,?)",
                  (d["endpoint"], k["p256dh"], k["auth"], s["usuario"]))
    h._json({})


def r_push_baja(h, s, q, ruta):
    with canal.db() as c:
        c.execute("DELETE FROM suscripciones WHERE endpoint=? AND usuario=?", (str(h._cuerpo().get("endpoint", "")), s["usuario"]))
    h._json({})


def r_push_niveles(h, s, q, ruta):
    """Niveles de push de Code (solo del dueño): GET devuelve el nivel efectivo de cada clase, POST guarda los cambiados."""
    if h.command == "POST":
        d = h._cuerpo().get("niveles")
        if not isinstance(d, dict):
            raise Error(400, "invalido", "Faltan los niveles.")
        nuevos = {c: n for c, n in d.items() if c in NIVEL_PUSH_DEFECTO and n in NIVELES_PUSH}
        guardados = canal.kv_leer("push_niveles", {}) or {}
        canal.kv_guardar("push_niveles", {**(guardados if isinstance(guardados, dict) else {}), **nuevos})
    h._json({"niveles": _niveles_push(), "opciones": list(NIVELES_PUSH)})


# ---------- terminal (/term: ttyd de dev detras de Caddy forward_auth) ----------
def tag_terminal(s):
    """Tag de la terminal de una sesion. Solo si se abrio con passkey: no alcanza la contrasena, ni registrar una huella en esa misma sesion."""
    if not s or not s["credencial"]:
        return None
    if s["credencial"] == "totp":    # entró con contraseña y después con el código del autenticador (dos factores)
        return hmac.new(s["csrf"].encode(), b"term", hashlib.sha256).hexdigest()
    with canal.db() as c:
        f = c.execute("SELECT creado FROM passkeys WHERE id=?", (s["credencial"],)).fetchone()
    if not f or f["creado"] >= s["creado"]:
        return None
    return hmac.new(s["csrf"].encode(), b"term", hashlib.sha256).hexdigest()


def _vision(s):
    return bool(s) and s["alcance"]["permiso"] == "vision"


def _alcance_code(s):
    """Lo que se le manda al puente. Visión mira lo mismo que el dueño (el puente no distingue "vision"); como RUTAS_VISION
    solo deja pasar GET, no puede crear, mandar, responder ni cerrar nada."""
    return alcance(DUENO) if _vision(s) else s["alcance"]


def _exigir_terminal(s):
    tag = tag_terminal(s)
    if not tag:
        raise Error(403, "sin_huella", "Para la terminal entrá con la huella.")
    return tag


def _terminales():
    return canal.kv_leer("terminales", [])     # [{"id": "pca-2", "pc": "pca"}]; cada una es una sesion tmux de dev en el server


def r_term_lista(h, s, q, ruta):
    tag = "0" * 64 if _vision(s) else _exigir_terminal(s)    # visión ve la pantalla (pestañas, PCs), pero el tag es falso: /term/ le da 403 y el shell no se abre
    for pc in pcs.PCS:   # como en armar_panel: si cambia el estado, pcs.al_cambiar le avisa a la app
        threading.Thread(target=pcs.viva, args=(pc,), daemon=True).start()
    estados = [{"id": TERM_PCS[0], "estado": "encendida"}] + [{"id": pc, "estado": pcs.etiqueta(pc)[0]} for pc in pcs.PCS]
    h._json({"tag": tag, "pcs": estados, "terminales": _terminales()})


def r_term_crear(h, s, q, ruta):
    _exigir_terminal(s)
    pc = h._cuerpo().get("pc")
    if pc not in TERM_PCS:
        raise Error(400, "invalido", "Esa PC no existe.")
    with _lock_term:
        ts, ultimo = _terminales(), canal.kv_leer("terminales_n", {})    # el numero no se reusa: tmux puede tener viva la vieja
        n = ultimo.get(pc, 0) % 999 + 1
        t = {"id": f"{pc}-{n}", "pc": pc}
        canal.kv_guardar("terminales_n", {**ultimo, pc: n})
        canal.kv_guardar("terminales", ts + [t])
    h._json({"terminal": t})


def r_term_cerrar(h, s, q, ruta):
    _exigir_terminal(s)
    i = h._cuerpo().get("id")
    with _lock_term:
        canal.kv_guardar("terminales", [t for t in _terminales() if t["id"] != i])
    h._json({})


def r_term_auth(h, s, q, ruta):
    """forward_auth de Caddy en cada pedido a /term/*. El WebSocket ademas tiene que venir del dominio, con el tag de esta sesion
    y una terminal de la lista (ttyd le pasa los dos `arg` a term-vigia.sh)."""
    tag = tag_terminal(s)
    uri = urllib.parse.urlparse(h.headers.get("X-Forwarded-Uri", ""))
    if uri.path.endswith("/ws"):
        args = urllib.parse.parse_qs(uri.query).get("arg") or []
        ok = (tag and h.headers.get("Origin") == ORIGEN and len(args) == 2 and re.fullmatch("[0-9a-f]{64}", args[0])
              and hmac.compare_digest(args[0], tag) and args[1] in [t["id"] for t in _terminales()])
    else:
        ok = bool(tag)
    if not ok:
        raise Error(403, "sin_huella", "Sin permiso de terminal.")
    h._json({})


def r_term_vigente(h, s, q, ruta):
    """Lo pregunta term-vigia.sh cada 5 s desde el server; por Caddy (con X-Forwarded-For) no se contesta.
    410: la sesion ya no vale (corta el WebSocket). 404: cerraron la terminal desde la app (ademas mata la sesion tmux)."""
    if h.headers.get("X-Forwarded-For") or h.client_address[0] != "127.0.0.1":
        raise Error(403, "solo_local", "Solo local.")
    t, i = (q.get("t") or [""])[0], (q.get("s") or [""])[0]
    with canal.db() as c:
        sesiones = [dict(f) for f in c.execute("SELECT * FROM sesiones WHERE expira > ?", (time.time(),))]
    if not re.fullmatch("[0-9a-f]{64}", t) or not any(hmac.compare_digest(tag_terminal(x) or "", t) for x in sesiones):
        raise Error(410, "vencida", "La sesión ya no vale.")
    if i not in [x["id"] for x in _terminales()]:
        raise Error(404, "cerrada", "Esa terminal se cerró.")
    h._json({})


# ---------- modo Code (code_puente.py corre como dev: socket abstracto y cada lado chequea el uid del otro) ----------
CODE_SOCKET = os.environ.get("CODE_SOCKET", "astra-code")
CODE_DUENO = os.environ.get("CODE_DUENO", "dev")


def _code(op, datos, alcance_=None):
    """Un pedido al puente. `_alcance` (qué máquinas y qué permiso) lo pone siempre app_web: lo que mande el cliente se pisa.
    Sin alcance (los internos, como el cerebro de bot) es el del dueño."""
    import pwd      # solo Linux: en la PC no hay modo Code
    datos = {**datos, "_alcance": alcance_ or alcance(DUENO)}
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as c:
            c.settimeout(45)
            c.connect("\0" + CODE_SOCKET)
            uid = struct.unpack("3i", c.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i")))[1]
            if uid != pwd.getpwnam(CODE_DUENO).pw_uid:
                raise OSError(f"del otro lado esta el uid {uid}, no {CODE_DUENO}")
            c.sendall(json.dumps({**datos, "op": op}, ensure_ascii=False).encode() + b"\n")
            r = json.loads(c.makefile("rb").readline())
    except (OSError, ValueError, KeyError) as e:
        raise Error(503, "sin_puente", "El modo Code no está andando en el server.") from e
    if "error" in r:
        raise Error(400, "code", r["error"])
    return r


_VIVOS_PC = {}      # lo último que empujó cada PC: pc -> (cuando, filas)


def vivos_pc(pc, filas):
    """Guarda las sesiones de Claude que empuja una PC; el pizarrón las junta con las del puente."""
    if pc in ("pca", "pcb") and isinstance(filas, list):
        _VIVOS_PC[pc] = (time.time(), filas)


_AG_VISTO = {}      # cliente -> (cuándo, {id: fila}): lo último que se le mandó, para no repetir lo que no cambió


def _delta_agentes(cli, filas):
    """El feed por diferencia: solo las filas que cambiaron desde el pedido anterior de ESE cliente, más las que se
    fueron. Son ~140 filas y la app lo pide cada uno o dos segundos: mandarlo entero costaba 60 KB por vuelta.
    Va acá, no en el puente, porque acá se agrega el `activo` del laboratorio y lo que empujan las PCs."""
    if not cli:     # sin identificador (tests, clientes viejos): va todo, como siempre
        return {"agentes": filas}
    cli = str(cli)[:32]
    if len(_AG_VISTO) > 8:      # se olvidan los clientes que no volvieron
        for k, _ in sorted(_AG_VISTO.items(), key=lambda x: x[1][0])[:len(_AG_VISTO) - 8]:
            _AG_VISTO.pop(k, None)
    prev = _AG_VISTO.get(cli, (0, {}))[1]
    nuevas = {f["id"]: f for f in filas if isinstance(f, dict) and f.get("id")}
    cambian = [f for i, f in nuevas.items() if prev.get(i) != f]
    bajas = [i for i in prev if i not in nuevas]
    _AG_VISTO[cli] = (time.time(), nuevas)
    return {"agentes": cambian, "bajas": bajas, "completo": not prev}   # sin foto previa (o server recién reiniciado): vale todo


SUDO_VENTANA = 600   # el sudo del ! queda abierto 10 min desde el último comando; después pide la clave del panel de nuevo
_sudo_hasta = {}     # hash de sesión -> hasta cuándo (en memoria: reiniciar el server la cierra)


def r_code_sudo(h, s, q, ruta):
    """Abre la ventana de sudo del `!`: pide la clave del panel del dueño (con el mismo freno de intentos que el login)."""
    _exigir_terminal(s)
    ip, d = h._ip(), h._cuerpo()
    _limite(ip)
    guardado = usuarios().get(s["usuario"], {}).get("hash", "")
    if not (guardado and panel_web.verificar(str(d.get("clave", "")), guardado)):
        _fallo(ip, h)
        raise Error(401, "clave", "Clave incorrecta.")
    _sudo_hasta[s["hash"]] = time.time() + SUDO_VENTANA
    h._json({"minutos": SUDO_VENTANA // 60})


def r_code(h, s, q, ruta):
    """Pasamanos a code_puente; el puente valida cada campo. Fotos: base64 dentro del JSON (la app las achica)."""
    if not _vision(s):      # visión: solo lee (RUTAS_VISION solo deja pasar GET), así que no pide huella
        _exigir_terminal(s)
    op = ruta.rsplit("/", 1)[1]
    d = h._cuerpo(8 * 1024 * 1024 if op == "mandar" else MAX_CUERPO) if h.command == "POST" else {k: v[0] for k, v in q.items()}
    if op == "ejecutar" and d.get("modo") == "sudo":
        if _sudo_hasta.get(s["hash"], 0) < time.time():
            raise Error(403, "sudo_clave", "Poné la clave para usar sudo.")
        _sudo_hasta[s["hash"]] = time.time() + SUDO_VENTANA
    r = _code(op, d, _alcance_code(s))
    if op == "mandar" and s["usuario"] == DUENO and not _vision(s):     # lo que el dueño escribe en la pantalla de Code (no el CEO ni el relevo)
        canal.prompts_guardar(d.get("texto"), "app-code", "code:" + str(d.get("id")), "astra-code")
    if op == "carpetas":    # diagnóstico del picker: qué máquina y qué ruta pidió el front, y qué contestó el puente
        print("code-carpetas maquina=%r ruta=%r -> ruta=%r %s carpetas" % (
            str(d.get("maquina"))[:20], str(d.get("ruta"))[:120], str(r.get("ruta"))[:120],
            len(r.get("carpetas") or [])), flush=True)
    if op in ("eventos", "agentes") and not buscar_sesion(h._cookie("jv")):    # el long-poll espera: "cerrar sesión en todos lados" corta aca
        raise Error(401, "sin_sesion", "Entrá de nuevo.")
    if op == "agentes":     # el feed del pizarrón: lo del puente más lo que empuja cada PC
        filas = claude_vivos.juntar(r.get("agentes") or [],
                                    {pc: v for pc, v in _VIVOS_PC.items() if pc in s["alcance"]["maquinas"]})
        band = canal.kv_leer("laboratorio_activo")   # la bandera vive en esta base: el puente corre con otro DB_PATH
        if isinstance(band, str):                    # tolera las banderas viejas guardadas con json.dumps
            try:
                band = json.loads(band)
            except (ValueError, TypeError):
                band = {}
        for f in filas:                              # solo la fila del laboratorio (tipo "lab")
            if isinstance(f, dict) and f.get("tipo") == "lab":
                f["activo"] = bool(isinstance(band, dict) and band.get("activo"))
        r.update(_delta_agentes(d.get("cli"), filas))   # la app pide solo lo que cambió (y las bajas)
    h._json(r)


def r_informes(h, s, q, ruta):
    """Los informes del laboratorio, solo lectura. Sesión normal: la pestaña Informes no es modo Code."""
    op = ruta.rsplit("/", 1)[1]
    h._json(_code(op, {k: v[0] for k, v in q.items()}, _alcance_code(s)))


def r_informe_asset(h, s, q, ruta):
    """La imagen de un informe, en base64 (va por el puente: la notas es de dev). Sesión normal."""
    h._json(_code("informe_asset", {k: v[0] for k, v in q.items()}, _alcance_code(s)))


# ---------- astra-mostrar: los archivos que un agente le mostró al dueño (UI-PULIDO) ----------
# Se sirven crudos (<img>, <video>) con sesión; la notificación los carga sin cookie con una firma que vence en 2 días.
INLINE_MOSTRADO = ("image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml", "video/mp4", "video/webm", "application/pdf")
TEXTO_MOSTRADO = ("text/plain", "text/markdown", "text/csv", "application/json")
_clave_mostrado = None


def _clave_mostrar():
    global _clave_mostrado
    if _clave_mostrado is None:
        k = canal.kv_leer("clave_mostrado")
        if not isinstance(k, str) or len(k) < 32:
            k = secrets.token_hex(32)
            canal.kv_guardar("clave_mostrado", k)
        _clave_mostrado = k.encode()
    return _clave_mostrado


def _firma_mostrado(sesion, f, hasta):
    return hmac.new(_clave_mostrar(), f"{sesion}|{f}|{hasta}".encode(), hashlib.sha256).hexdigest()[:40]


def url_mostrado(sesion, f, firmada=False):
    q = {"id": sesion, "f": f}
    if firmada:
        q["h"] = str(int(time.time()) + 2 * 86400)
        q["t"] = _firma_mostrado(sesion, f, q["h"])
    return "/api/code/mostrado?" + urllib.parse.urlencode(q)


def r_mostrado(h, s, q, ruta):
    """El archivo crudo. Pública en RUTAS, pero pide sesión salvo que venga con una firma vigente (la de la notificación)."""
    d = {k: v[0] for k, v in q.items()}
    firma_ok = False
    try:
        firma_ok = int(d.get("h") or 0) > time.time() and hmac.compare_digest(
            str(d.get("t") or ""), _firma_mostrado(str(d.get("id") or ""), str(d.get("f") or ""), d.get("h")))
    except ValueError:
        firma_ok = False
    if firma_ok:
        alc = alcance(DUENO)
    else:
        s = h._exigir_sesion("GET")
        if not _vision(s):
            _exigir_terminal(s)
        alc = _alcance_code(s)
    r = _code("mostrado", {"id": d.get("id"), "f": d.get("f")}, alc)
    if r.get("error"):
        raise Error(404, "no_existe", "Ese archivo ya no está.")
    crudo = base64.b64decode(r["b64"])
    mime, nombre = r.get("mime") or "application/octet-stream", re.sub(r'[^\w. -]', "_", r.get("nombre") or "archivo")
    if mime in INLINE_MOSTRADO:
        disp = f'inline; filename="{nombre}"'
    elif mime in TEXTO_MOSTRADO:
        mime, disp = "text/plain; charset=utf-8", f'inline; filename="{nombre}"'
    else:   # html y lo demás: se baja, nunca se abre en la app
        mime, disp = "application/octet-stream", f'attachment; filename="{nombre}"'
    h._enviar(crudo, mime, extra=(("Cache-Control", "private, max-age=604800"), ("Content-Disposition", disp)))


def r_informe_estado(h, s, q, ruta):
    """Marca informes como visto/hecho. Sesión normal."""
    h._json(_code("informe_estado", h._cuerpo(), s["alcance"]))


def r_servicios(h, s, q, ruta):
    """Estado de los servicios (servicios.py) expuesto a la app. Pasa por el puente."""
    h._json(_code("servicios", {}))


def r_auto(h, s, q, ruta):
    """Estado o cambio del auto_fondo (auto_fondo.py) expuesto a la app. Pasa por el puente."""
    if h.command == "GET":
        h._json(_code("auto", {"accion": "estado"}))
    else:  # POST
        h._json(_code("auto", h._cuerpo()))


def r_conversa(h, s, q, ruta):
    """Modo conversación (bot.conversa): el modelo rápido contesta en vivo, sin esperar al CEO."""
    if _conversa is None:
        raise Error(501, "no_soportado", "Todavía no se puede conversar.")
    d = h._cuerpo()
    texto = str(d.get("texto", "")).strip()
    hilo = _hilo(d.get("hilo"))
    if not texto or len(texto) > 2000:
        raise Error(400, "invalido", "Escribí algo.")
    r = _conversa(texto, hilo)
    if isinstance(r, dict) and r.get("error"):
        raise Error(503, "sin_conversa", str(r["error"]))
    h._json(r)


def r_ajustes_ceo(h, s, q, ruta):
    """Ajustes del CEO (bot.ajustes_ceo): GET devuelve el estado, POST aplica claves parciales. Sesión normal."""
    if _ajustes_ceo is None:
        raise Error(501, "no_soportado", "Todavía no se pueden ajustar el CEO.")
    if h.command == "GET":
        h._json(_ajustes_ceo())
    else:  # POST
        r = _ajustes_ceo(h._cuerpo())
        if isinstance(r, dict) and r.get("error"):
            raise Error(400, "invalido", r["error"])
        h._json(r)


def r_encargos(h, s, q, ruta):
    """Tarjetas de encargos del chat (bot.encargos_vista). Sesión normal."""
    if _encargos_vista is None:
        raise Error(501, "no_soportado", "Todavía no se pueden ver los encargos.")
    h._json(_encargos_vista())


def r_memoria(h, s, q, ruta):
    """Visor de memoria (bot.memoria_visor): GET lista lo guardado, POST olvida/confirma. Sesión normal."""
    if _memoria_visor is None:
        raise Error(501, "no_soportado", "Todavía no se puede ver la memoria.")
    if h.command == "GET":
        h._json(_memoria_visor())
    else:  # POST
        r = _memoria_visor(h._cuerpo())
        if isinstance(r, dict) and r.get("error"):
            raise Error(400, "invalido", r["error"])
        h._json(r)


# Lo que pide una herramienta, dicho para una notificación (UI-PULIDO): "external_directory: /home/usuario/notas/x/*" se
# leía como un log. Claves: los nombres de Claude (Bash, Edit…) y los de opencode tal como llegan.
PIDE = {"bash": "correr un comando", "shell": "correr un comando", "edit": "editar", "write": "escribir", "multiedit": "editar",
        "notebookedit": "editar un notebook", "read": "leer", "glob": "buscar archivos en", "grep": "buscar en",
        "webfetch": "abrir una página", "websearch": "buscar en internet", "task": "lanzar un subagente",
        "external_directory": "usar una carpeta fuera del proyecto", "doom_loop": "seguir aunque repite lo mismo"}


def _corta_ruta(t):
    t = re.sub(r"/home/[^/\s]+", "~", str(t or "").strip())
    return re.sub(r"/\*+$", "", t) or t


def texto_aviso_code(a):
    """(título, cuerpo, clase) del push de un aviso de Code. clase: permiso | pregunta | termino | error | cupo | otro;
    sw.js elige el ícono con ella. El título es el de la sesión; el cuerpo, qué pasa, en castellano."""
    titulo = (a.get("titulo") or "Sesión de Code").strip()
    tipo = a.get("tipo")
    if tipo == "necesita" and a.get("rid"):
        herr = str(a.get("herramienta") or "").strip()
        que = PIDE.get(herr.lower()) or PIDE.get(herr.lower().replace("_", ""))
        lineas = [x.strip() for x in str(a.get("detalle") or "").splitlines() if x.strip()]
        lineas = [x for x in lineas if not x.startswith("{")] or lineas   # el JSON crudo de la entrada no va al celu
        if herr.lower() in ("bash", "shell") and lineas:
            # un comando puede venir en varias líneas (git add / git commit / tail / git push): la primera línea dice qué
            # pide (es lo que se ve con la notificación cerrada) y abajo va el comando entero, hasta 6 líneas
            cuerpo = "Pide permiso para correr un comando:\n" + "\n".join(x[:120] for x in lineas[:6]) + ("\n…" if len(lineas) > 6 else "")
            return titulo, cuerpo[:600], "permiso"
        objeto = _corta_ruta(lineas[-1]) if lineas else ""
        cuerpo = "Pide permiso para " + (que or "usar " + (herr or "una herramienta")) + (": " + objeto if objeto else "")
        return titulo, cuerpo[:300], "permiso"
    if tipo == "necesita":
        return titulo, "Te necesita: tiene una pregunta o un plan para que mires.", "pregunta"
    if tipo == "mostro":
        que = {"elegir": "Te pregunta cuál preferís", "checklist": "Te pasó un checklist para probar", "comparar": "Te muestra un antes y después",
               "grafico": "Te muestra un gráfico", "pelicula": "Te muestra un video corto", "galeria": "Te muestra unas capturas"}.get(a.get("sub"), "Te muestra algo")
        texto = str(a.get("texto_mostrar") or "").strip()
        return titulo, que + (": " + texto if texto else "."), "pregunta" if a.get("sub") in ("elegir", "checklist") else "mostro"
    textos = {"termino": ("Terminó. Tocá para ver qué hizo.", "termino"), "error": ("Se cortó con un error.", "error"),
              "reanudando": ("Se cortó por cupo (429): reintento solo en unos segundos.", "cupo"),
              "reanudo": ("Se cortó por cupo y se reanudó solo: siguió trabajando.", "otro"),
              "cupo429": ("Se cortó por cupo (429) y no pude reanudar: espera a que vuelva.", "error"),
              "cupo": ("Usaste el 90 % del cupo de 5 h: pedile el handoff.", "cupo"),
              "sin_cupo": ("Sin cupo: lo manda sola cuando vuelva.", "cupo"), "volvio": ("Volvió el cupo: siguió con lo pendiente.", "termino")}
    cuerpo, clase = textos.get(tipo, (str(tipo or "Novedad"), "otro"))
    return titulo, cuerpo, clase


NIVELES_PUSH = ("siempre", "pedido", "nunca")
NIVEL_PUSH_DEFECTO = {"permiso": "siempre", "pregunta": "siempre", "error": "siempre", "termino": "pedido",
                      "cupo": "nunca", "mostro": "nunca", "otro": "nunca"}


def _nivel_push(clase):
    """El nivel de push de una clase de aviso de Code: lo guardado (canal.kv "push_niveles") si es válido, si no el default."""
    guardados = canal.kv_leer("push_niveles", {}) or {}
    if isinstance(guardados, dict) and guardados.get(clase) in NIVELES_PUSH:
        return guardados[clase]
    return NIVEL_PUSH_DEFECTO.get(clase, "nunca")


def _niveles_push():
    """{clase: nivel efectivo} de todas las clases de aviso de Code (para el ajuste del dueño)."""
    return {c: _nivel_push(c) for c in NIVEL_PUSH_DEFECTO}


def _push_aviso_code(a):
    """Manda el push de un aviso de Code si su clase lo permite (nivel siempre|pedido|nunca). Devuelve True si salió."""
    if not webpush.configurado():
        return False
    titulo, texto, clase = texto_aviso_code(a)
    nivel = _nivel_push(clase)
    if nivel == "nunca":
        return False
    if nivel == "pedido":     # solo suena si la sesión del aviso es de algún encargo del CEO
        tareas = canal.kv_leer("ceo_tareas", {}) or {}
        sesiones = {t.get("sesion") for t in tareas.values() if isinstance(t, dict)}
        if a.get("sesion") not in sesiones:
            return False
    extra = {"code": a["sesion"], "siempre": a["tipo"] in ("necesita", "cupo", "volvio"), "clase": clase}
    if a.get("imagen"):   # la captura adentro de la notificación (Android la muestra grande al desplegarla)
        extra["imagen"] = url_mostrado(a["sesion"], a["imagen"], firmada=True)
    if a.get("rid"):
        extra["rid"] = a["rid"]
        extra["permite_siempre"] = a.get("permite_siempre", False)
    maquina = a.get("maquina") or "servidor"     # cada aviso, solo a quien ve esa máquina
    webpush.enviar(titulo, texto, None, None, extra=extra,
                   usuarios=[n for n, u in usuarios().items() if maquina in u["maquinas"]])
    return True


def _code_avisos():
    """Push de Code: "te necesita" siempre; termino/error solo si la app no esta a la vista (lo decide sw.js)."""
    desde, caido = None, False
    while True:
        try:
            r = _code("avisos", {"desde": desde, "espera": 25})
            caido = False
        except Error as e:
            if not caido:
                print(f"app_web: code avisos: {e.__cause__!r}", file=sys.stderr, flush=True)
            caido, desde = True, None
            time.sleep(30)
            continue
        if desde is not None and webpush.configurado():
            for a in r["avisos"]:
                _push_aviso_code(a)
        desde = r["seq"]


RUTAS = {   # (metodo, ruta) -> (funcion, publica)
    ("GET", "/api/sesion"): (r_sesion, False), ("POST", "/api/login"): (r_login, True), ("POST", "/api/salir"): (r_salir, False),
    ("POST", "/api/salir/todo"): (r_salir_todo, False),
    ("POST", "/api/passkey/opciones"): (r_pk_opciones, True), ("POST", "/api/passkey/entrar"): (r_pk_entrar, True),
    ("POST", "/api/passkey/registro/opciones"): (r_pk_reg_opciones, False), ("POST", "/api/passkey/registro"): (r_pk_registro, False),
    ("POST", "/api/totp/preparar"): (r_totp_preparar, False), ("POST", "/api/totp/activar"): (r_totp_activar, False),
    ("POST", "/api/totp/verificar"): (r_totp_verificar, False),
    ("GET", "/api/dispositivos"): (r_dispositivos, False), ("POST", "/api/dispositivos/borrar"): (r_dispositivos_borrar, False),
    ("GET", "/api/mensajes"): (r_mensajes, False), ("GET", "/api/mensajes/fijados"): (r_fijados, False),
    ("GET", "/api/mensajes/buscar"): (r_buscar, False),
    ("POST", "/api/mensaje/fijar"): (r_fijar, False),
    ("GET", "/api/dias"): (r_dias, False), ("POST", "/api/chat"): (r_chat, False),
    ("POST", "/api/chat/vaciar"): (r_vaciar, False), ("POST", "/api/chat/recuperar"): (r_recuperar, False), ("GET", "/api/eventos"): (r_eventos, False),
    ("GET", "/api/comandos"): (r_comandos, False),
    ("POST", "/api/boton"): (r_boton, False), ("POST", "/api/subir"): (r_subir, False), ("POST", "/api/identificar"): (r_identificar, False), ("GET", "/api/archivo/*"): (r_archivo, False),
    ("GET", "/api/voz"): (r_voz, False), ("GET", "/api/aviso/voz"): (r_aviso_voz, False), ("GET", "/api/informe/hoy"): (r_informe_hoy, False),
    ("GET", "/api/dictado"): (r_dictado, False), ("POST", "/api/dictado"): (r_dictado, False),
    ("GET", "/api/code/mostrado"): (r_mostrado, True), ("POST", "/api/code/mostrar_responder"): (r_code, False),
    ("GET", "/api/panel"): (r_panel, False), ("GET", "/api/estado"): (r_estado, False), ("POST", "/api/accion"): (r_accion, False),
    ("GET", "/api/sugeridos"): (r_sugeridos, False), ("GET", "/api/recordatorios"): (r_recordatorios, False),
    ("POST", "/api/recordatorios/accion"): (r_recordatorio_accion, False),
    ("GET", "/api/avisos"): (r_avisos, False), ("POST", "/api/avisos/leidos"): (r_leidos, False),
    ("POST", "/api/uso"): (r_uso, False), ("POST", "/api/agente"): (r_agente, True),
    ("GET", "/api/uso/medir"): (r_uso_medir, False), ("POST", "/api/uso/medir"): (r_uso_medir, False),
    ("GET", "/api/push/clave"): (r_push_clave, False), ("POST", "/api/push/suscribir"): (r_push_suscribir, False),
    ("POST", "/api/push/baja"): (r_push_baja, False),
    ("GET", "/api/push/niveles"): (r_push_niveles, False), ("POST", "/api/push/niveles"): (r_push_niveles, False),
    ("GET", "/api/term/lista"): (r_term_lista, False), ("POST", "/api/term/crear"): (r_term_crear, False),
    ("POST", "/api/term/cerrar"): (r_term_cerrar, False), ("GET", "/api/term/auth"): (r_term_auth, False),
    ("GET", "/api/term/vigente"): (r_term_vigente, True),
    ("GET", "/api/code/sesiones"): (r_code, False), ("GET", "/api/code/carpetas"): (r_code, False),
    ("GET", "/api/code/comandos"): (r_code, False), ("GET", "/api/code/eventos"): (r_code, False),
    ("GET", "/api/code/agentes"): (r_code, False), ("GET", "/api/code/modelos_oc"): (r_code, False),
    ("GET", "/api/code/informes"): (r_code, False), ("GET", "/api/code/informe"): (r_code, False),
    ("GET", "/api/code/fs_lista"): (r_code, False), ("POST", "/api/code/fs_carpeta"): (r_code, False),
    ("POST", "/api/code/fs_mover"): (r_code, False), ("POST", "/api/code/fs_borrar"): (r_code, False),
    ("GET", "/api/informes"): (r_informes, False), ("GET", "/api/informe"): (r_informes, False),
    ("GET", "/api/servicios"): (r_servicios, False),
    ("GET", "/api/auto"): (r_auto, False), ("POST", "/api/auto"): (r_auto, False),
    ("GET", "/api/ajustes/ceo"): (r_ajustes_ceo, False), ("POST", "/api/ajustes/ceo"): (r_ajustes_ceo, False),
    ("GET", "/api/encargos"): (r_encargos, False),
    ("GET", "/api/memoria"): (r_memoria, False), ("POST", "/api/memoria"): (r_memoria, False),
    ("POST", "/api/conversa"): (r_conversa, False),
    ("GET", "/api/laboratorio/activo"): (r_laboratorio_activo, False), ("POST", "/api/laboratorio/activo"): (r_laboratorio_activo, False),
    ("GET", "/api/informe/asset"): (r_informe_asset, False), ("POST", "/api/informe/estado"): (r_informe_estado, False),
    ("POST", "/api/code/crear"): (r_code, False), ("POST", "/api/code/retomar"): (r_code, False),
    ("POST", "/api/code/mandar"): (r_code, False), ("POST", "/api/code/adjuntar"): (r_code_adjuntar, False), ("POST", "/api/code/ejecutar"): (r_code, False), ("POST", "/api/code/sudo"): (r_code_sudo, False), ("POST", "/api/code/responder"): (r_code, False),
    ("POST", "/api/code/accion"): (r_code, False), ("POST", "/api/code/ajustar"): (r_code, False),
    ("POST", "/api/code/esconder"): (r_code, False), ("POST", "/api/code/encargo"): (r_code, False),
    ("GET", "/api/code/proy_lista"): (r_code, False), ("POST", "/api/code/proy_nuevo"): (r_code, False),
    ("POST", "/api/code/proy_borrar"): (r_code, False),
    ("POST", "/api/code/proy_estudios"): (r_code, False),
    ("POST", "/api/code/proy_rec_agregar"): (r_code, False),
    ("POST", "/api/code/proy_rec_borrar"): (r_code, False),
    ("POST", "/api/code/proy_rec_ver"): (r_code, False),
    ("POST", "/api/proyecto_subir"): (r_proyecto_subir, False),
    ("GET", "/api/code/fs_bajar"): (r_fs_bajar, False), ("POST", "/api/code/fs_subir"): (r_fs_subir, False),
}
# Permisos por ruta, declarados en UN solo lugar. Cada ruta de RUTAS (también las enganchadas abajo) tiene que estar acá:
# el valor es el conjunto de quienes la alcanzan ADEMÁS del dueño (permiso "todo", que entra a todo): a = token de agente
# (app de escritorio), c = usuario con permiso "code" (Invitado), v = usuario "vision" (solo lectura). "" = solo el dueño.
# Una ruta sin clasificar queda cerrada para todos menos el dueño, y test_permisos.py falla.
PERMISOS_RUTA = {
    ("GET", "/api/sesion"): "acv", ("POST", "/api/login"): "", ("POST", "/api/salir"): "cv", ("POST", "/api/salir/todo"): "c",
    ("POST", "/api/passkey/opciones"): "", ("POST", "/api/passkey/entrar"): "", ("POST", "/api/passkey/registro/opciones"): "c",
    ("POST", "/api/passkey/registro"): "c", ("POST", "/api/totp/preparar"): "c", ("POST", "/api/totp/activar"): "c",
    ("POST", "/api/totp/verificar"): "c", ("GET", "/api/dispositivos"): "cv", ("POST", "/api/dispositivos/borrar"): "c",
    ("GET", "/api/mensajes"): "av", ("GET", "/api/mensajes/fijados"): "v", ("GET", "/api/mensajes/buscar"): "v", ("POST", "/api/mensaje/fijar"): "",
    ("GET", "/api/dias"): "v", ("POST", "/api/chat"): "a", ("POST", "/api/chat/vaciar"): "", ("POST", "/api/chat/recuperar"): "",
    ("GET", "/api/eventos"): "av", ("GET", "/api/comandos"): "v", ("POST", "/api/boton"): "", ("POST", "/api/subir"): "",
    ("POST", "/api/identificar"): "", ("GET", "/api/archivo/*"): "v", ("GET", "/api/voz"): "av", ("GET", "/api/aviso/voz"): "av", ("GET", "/api/informe/hoy"): "v",
    ("GET", "/api/dictado"): "v", ("POST", "/api/dictado"): "a", ("GET", "/api/code/mostrado"): "cv", ("POST", "/api/code/mostrar_responder"): "c",
    ("GET", "/api/panel"): "v", ("GET", "/api/estado"): "v", ("POST", "/api/accion"): "", ("GET", "/api/sugeridos"): "v",
    ("GET", "/api/recordatorios"): "v", ("POST", "/api/recordatorios/accion"): "", ("GET", "/api/avisos"): "v", ("POST", "/api/avisos/leidos"): "",
    ("POST", "/api/uso"): "", ("POST", "/api/agente"): "", ("GET", "/api/uso/medir"): "v", ("POST", "/api/uso/medir"): "", ("GET", "/api/push/clave"): "cv",
    ("POST", "/api/push/suscribir"): "c", ("POST", "/api/push/baja"): "c", ("GET", "/api/push/niveles"): "v", ("POST", "/api/push/niveles"): "",
    ("GET", "/api/term/lista"): "v", ("POST", "/api/term/crear"): "", ("POST", "/api/term/cerrar"): "", ("GET", "/api/term/auth"): "",
    ("GET", "/api/term/vigente"): "", ("GET", "/api/code/sesiones"): "cv", ("GET", "/api/code/carpetas"): "cv", ("GET", "/api/code/comandos"): "cv",
    ("GET", "/api/code/eventos"): "cv", ("GET", "/api/code/agentes"): "cv", ("GET", "/api/code/modelos_oc"): "cv",
    ("GET", "/api/code/informes"): "cv", ("GET", "/api/code/informe"): "cv", ("GET", "/api/code/fs_lista"): "cv",
    ("POST", "/api/code/fs_carpeta"): "c", ("POST", "/api/code/fs_mover"): "c", ("POST", "/api/code/fs_borrar"): "c", ("GET", "/api/informes"): "v",
    ("GET", "/api/informe"): "v", ("GET", "/api/servicios"): "v", ("GET", "/api/auto"): "v", ("POST", "/api/auto"): "",
    ("GET", "/api/ajustes/ceo"): "v", ("POST", "/api/ajustes/ceo"): "", ("GET", "/api/encargos"): "v", ("GET", "/api/memoria"): "",
    ("POST", "/api/memoria"): "", ("POST", "/api/conversa"): "a", ("GET", "/api/laboratorio/activo"): "v", ("POST", "/api/laboratorio/activo"): "",
    ("GET", "/api/informe/asset"): "v", ("POST", "/api/informe/estado"): "", ("POST", "/api/code/crear"): "c", ("POST", "/api/code/retomar"): "c",
    ("POST", "/api/code/mandar"): "c", ("POST", "/api/code/adjuntar"): "c", ("POST", "/api/code/ejecutar"): "c", ("POST", "/api/code/sudo"): "c", ("POST", "/api/code/responder"): "c",
    ("POST", "/api/code/accion"): "c", ("POST", "/api/code/ajustar"): "c", ("POST", "/api/code/esconder"): "c", ("POST", "/api/code/encargo"): "c",
    ("GET", "/api/code/proy_lista"): "cv", ("POST", "/api/code/proy_nuevo"): "c", ("POST", "/api/code/proy_borrar"): "c",
    ("POST", "/api/code/proy_estudios"): "c", ("POST", "/api/code/proy_rec_agregar"): "c", ("POST", "/api/code/proy_rec_borrar"): "c",
    ("POST", "/api/code/proy_rec_ver"): "c", ("POST", "/api/proyecto_subir"): "c", ("GET", "/api/code/fs_bajar"): "c",
    ("POST", "/api/code/fs_subir"): "c", 
    
    ("GET", "/api/estudio"): "v", ("GET", "/api/estudio/trabajos"): "v",
    ("GET", "/api/estudio/proyectos"): "v", ("GET", "/api/estudio/archivo"): "v", ("POST", "/api/estudio/subir/iniciar"): "",
    ("POST", "/api/estudio/subir/parte"): "", ("POST", "/api/estudio/subir/cerrar"): "", ("POST", "/api/estudio/subir/cancelar"): "",
    ("POST", "/api/estudio/aprobar"): "", ("GET", "/api/cuentas"): "", ("GET", "/api/cuentas/pantalla"): "",
    ("POST", "/api/cuentas/pedir"): "", ("POST", "/api/cuentas/tocar"): "", ("POST", "/api/cuentas/escribir"): "",
    ("POST", "/api/cuentas/tecla"): "", ("POST", "/api/cuentas/listo"): "", ("POST", "/api/cuentas/cerrar"): "",
    ("POST", "/api/cuentas/codigo"): "", ("POST", "/api/cuentas/credenciales"): "", ("POST", "/api/cuentas/olvidar"): "", ("POST", "/api/cuentas/cookies"): "",
    
    
    
    
}
for _k in programadas_web.RUTAS:    # tareas programadas: solo el dueño; vision lee (su clasificación va en PERMISOS_RUTA)
    RUTAS[_k] = (r_programadas, False)

for _k in [("GET", "/api/estudio"), ("GET", "/api/estudio/trabajos"), ("GET", "/api/estudio/proyectos"), ("GET", "/api/estudio/archivo"), ("POST", "/api/estudio/subir/iniciar"),
           ("POST", "/api/estudio/subir/parte"), ("POST", "/api/estudio/subir/cerrar"), ("POST", "/api/estudio/subir/cancelar"), ("POST", "/api/estudio/aprobar")]:
    RUTAS[_k] = (r_estudio, False)    # Estudio: solo el dueño; visión solo lee

for _k in [("GET", "/api/cuentas"), ("GET", "/api/cuentas/pantalla"), ("POST", "/api/cuentas/pedir"), ("POST", "/api/cuentas/tocar"),
           ("POST", "/api/cuentas/escribir"), ("POST", "/api/cuentas/tecla"), ("POST", "/api/cuentas/listo"), ("POST", "/api/cuentas/cerrar"),
           ("POST", "/api/cuentas/codigo"), ("POST", "/api/cuentas/credenciales"), ("POST", "/api/cuentas/olvidar"), ("POST", "/api/cuentas/cookies")]:
    RUTAS[_k] = (r_cuentas, False)    # Cuentas: solo el dueño (ni visión ve las capturas)

for _k in fichas_web.RUTAS:    # armado: las ven dueño y Invitado (permiso code); borrar es solo del dueño (lo exige fichas_web)
    RUTAS[_k] = (r_fichas, False)

RUTAS_AGENTE = {k for k, p in PERMISOS_RUTA.items() if "a" in p}      # lo único que alcanza el token de agente
RUTAS_CODE = {k for k, p in PERMISOS_RUTA.items() if "c" in p}        # lo único que puede tocar un usuario "code"; el resto 403
RUTAS_VISION = {k for k, p in PERMISOS_RUTA.items() if "v" in p}      # "vision": solo leer


def iniciar(decir, atender, boton, vaciar=None, recuperar=None, comandos=None, ajustes_ceo=None, memoria_visor=None, encargos_vista=None, conversa=None, herramienta=None):
    """Server: levanta la app en 127.0.0.1:APP_PUERTO. Sin PANEL_HASH no arranca (como el panel)."""
    global _decir, _atender, _boton, _herramienta, _vaciar, _recuperar, _comandos, _ajustes_ceo, _memoria_visor, _encargos_vista, _conversa
    if not os.environ.get("PANEL_HASH"):
        print("app_web: sin PANEL_HASH, la app no arranca", file=sys.stderr, flush=True)
        return
    _decir, _atender, _boton = decir, atender, boton
    _vaciar, _recuperar = vaciar or _vaciar, recuperar or _recuperar
    _comandos = comandos or _comandos
    _ajustes_ceo = ajustes_ceo or _ajustes_ceo
    _memoria_visor = memoria_visor or _memoria_visor
    _encargos_vista = encargos_vista or _encargos_vista
    _conversa = conversa or _conversa
    _herramienta = herramienta or _herramienta
    panel_web._decir = decir
    pcs.al_cambiar = lambda: canal.emitir("panel")
    if webpush.configurado():
        canal.push = webpush.enviar
    if voz.claves():
        canal.voz = _voz_previa
    voz.alerta = lambda texto: canal.avisar(texto, titulo="Voz de Astra")
    errores_log.instalar("app_web")
    srv = ThreadingHTTPServer(("127.0.0.1", PUERTO), App)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    if sys.platform == "linux" and os.environ.get("ASTRA_CODE_AVISOS"):    # solo con el puente de sesiones (no incluido)
        threading.Thread(target=_code_avisos, daemon=True).start()


if __name__ == "__main__":    # alta de un usuario: python3 app_web.py --usuario invitado --permiso code --maquinas laptop-invitado
    import argparse
    import getpass
    p = argparse.ArgumentParser()
    p.add_argument("--usuario", required=True)
    p.add_argument("--permiso", choices=PERMISOS, default="code")
    p.add_argument("--maquinas", default="", help="separadas por coma")
    p.add_argument("--clave-archivo", help="lee la clave de un archivo (una línea) en vez de pedirla; para el usuario vision")
    a = p.parse_args()
    if a.clave_archivo:
        clave = next((l.split("=", 1)[1].strip() for l in open(a.clave_archivo) if l.startswith("VISION_CLAVE=")), "")
    else:
        clave = getpass.getpass(f"Clave para {a.usuario}: ")
        if clave != getpass.getpass("Otra vez: "):
            sys.exit("No coinciden.")
    guardar_usuario(a.usuario, clave, a.permiso, [m for m in a.maquinas.split(",") if m])
    print(f"Listo: {a.usuario} ({a.permiso}, {a.maquinas or 'sin máquinas'}).")
