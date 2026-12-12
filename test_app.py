import hashlib
import http.client
import json
import os
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

base = Path(tempfile.mkdtemp())
CLAVE = "clave-larga-de-prueba"
os.environ.update(DB_PATH=str(base / "t.db"), CLIPS_COLA=str(base / "cola"), AGENTE_TOKEN="tok", APP_DOMINIO="astra.test",
                  APP_ORIGEN="https://astra.test", APP_DIR=str(Path(__file__).resolve().parent / "app"))   # antes de importar
import app_web
import canal
import panel_web
import pcs
import webpush
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

recibidas = []


class FalsaPC(BaseHTTPRequestHandler):
    def do_POST(self):
        recibidas.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        self.send_response(200)
        self.send_header("Content-Length", "2")
        self.end_headers()
        self.wfile.write(b"ok")

    def log_message(self, *a):
        pass


pcb = ThreadingHTTPServer(("127.0.0.1", 0), FalsaPC)
threading.Thread(target=pcb.serve_forever, daemon=True).start()
os.environ["PCB_URL"] = f"http://127.0.0.1:{pcb.server_address[1]}"
ordenes = lambda: [o for o in recibidas if o["op"] != "ping"]  # noqa: E731

os.environ["PANEL_HASH"] = panel_web.hacer_hash(CLAVE, vueltas=1000)
avisos_decir, atendidos, botones_tocados, cambios_panel = [], [], [], []
app_web._decir = lambda texto, *a, **k: avisos_decir.append(texto)
app_web._atender = lambda texto, hilo="dia": atendidos.append((texto, hilo))
app_web._comandos = [{"nombre": "vaciar", "texto": "Vacía el chat"}]
app_web._boton = lambda m, b: botones_tocados.append((m["id"], b))
pcs.al_cambiar = lambda: cambios_panel.append(1)
srv = ThreadingHTTPServer(("127.0.0.1", 0), app_web.App)
threading.Thread(target=srv.serve_forever, daemon=True).start()
PUERTO = srv.server_address[1]
UA = {"User-Agent": "Mozilla/5.0 (Linux; Android 15; Pixel) Chrome/130"}


def pedir(metodo, ruta, cuerpo=None, cookie=None, csrf=None, ip=None, extra=None, crudo=False):
    c = http.client.HTTPConnection("127.0.0.1", PUERTO, timeout=15)
    h = {"Content-Type": "application/json", **UA, **(extra or {})}
    if cookie:
        h["Cookie"] = cookie
    if csrf:
        h["X-CSRF"] = csrf
    if ip:
        h["X-Forwarded-For"] = "9.9.9.9, " + ip
    c.request(metodo, ruta, json.dumps(cuerpo) if cuerpo is not None else None, h)
    r = c.getresponse()
    datos = r.read()
    return r.status, r, datos if crudo else (json.loads(datos) if datos and r.getheader("Content-Type", "").startswith("application/json") else datos)


def cookies(r):
    return "; ".join(v.split(";")[0] for k, v in r.getheaders() if k.lower() == "set-cookie")


def esperar(cond, seg=3):
    t = time.time()
    while time.time() - t < seg:
        if cond():
            return True
        time.sleep(0.05)
    return False


# estaticos: la app, con CSP; nada fuera de app/
st, r, cuerpo = pedir("GET", "/", crudo=True)
assert st == 200 and b"<html" in cuerpo.lower() and "default-src 'self'" in r.getheader("Content-Security-Policy"), st
st, r, _ = pedir("GET", "/sw.js", crudo=True)
assert st == 200 and r.getheader("Service-Worker-Allowed") == "/" and "javascript" in r.getheader("Content-Type")
assert pedir("GET", "/manifest.json", crudo=True)[1].getheader("Content-Type").startswith("application/manifest+json")
assert pedir("GET", "/..%2fbot.py", crudo=True)[0] == 404 and pedir("GET", "/%2e%2e/bot.py", crudo=True)[0] == 404
assert "Python" not in (pedir("GET", "/", crudo=True)[1].getheader("Server") or "")
# estaticos: ETag + 304 + gzip (Fase 4.1)
import gzip
st, r, crudo_html = pedir("GET", "/", crudo=True)
etag = r.getheader("ETag")
assert st == 200 and etag and r.getheader("Content-Encoding") is None and r.getheader("Cache-Control") == "no-cache"
assert pedir("GET", "/", extra={"If-None-Match": etag}, crudo=True)[::2] == (304, b"")
assert pedir("GET", "/", extra={"If-None-Match": '"otro"'}, crudo=True)[0] == 200
st, r, comp = pedir("GET", "/", extra={"Accept-Encoding": "gzip, br"}, crudo=True)
assert st == 200 and r.getheader("Content-Encoding") == "gzip" and r.getheader("Vary") == "Accept-Encoding" and len(comp) < len(crudo_html)
assert gzip.decompress(comp) == crudo_html and r.getheader("ETag") != etag and "default-src 'self'" in r.getheader("Content-Security-Policy")
assert pedir("GET", "/", extra={"Accept-Encoding": "gzip", "If-None-Match": r.getheader("ETag")}, crudo=True)[::2] == (304, b"")
assert "default-src 'self'" in pedir("GET", "/", extra={"If-None-Match": etag}, crudo=True)[1].getheader("Content-Security-Policy")
st, r, _ = pedir("GET", "/sw.js", extra={"Accept-Encoding": "gzip"}, crudo=True)
assert r.getheader("Service-Worker-Allowed") == "/" and r.getheader("Content-Encoding") == "gzip"
for img in sorted((app_web.ESTATICOS).rglob("*.png"))[:1] + sorted(app_web.ESTATICOS.rglob("*.woff2"))[:1]:   # binarios no se comprimen
    st, r, _ = pedir("GET", "/" + img.relative_to(app_web.ESTATICOS).as_posix(), extra={"Accept-Encoding": "gzip"}, crudo=True)
    assert st == 200 and r.getheader("Content-Encoding") is None and r.getheader("ETag"), img

# sin sesion no se ve nada
for m, ruta in (("GET", "/api/sesion"), ("GET", "/api/mensajes"), ("GET", "/api/panel"), ("GET", "/api/estado"), ("GET", "/api/archivo/1"), ("POST", "/api/chat")):
    assert pedir(m, ruta, {} if m == "POST" else None)[0] == 401, ruta
assert pedir("GET", "/api/no-existe")[0] == 404

# login: clave mala, bloqueo por IP, entrada, cookie
for _ in range(5):
    st, _, d = pedir("POST", "/api/login", {"clave": "mala"}, ip="1.1.1.1")
    assert st == 401 and d["error"] == "clave", d
st, _, d = pedir("POST", "/api/login", {"clave": CLAVE}, ip="1.1.1.1")
assert st == 429 and d["error"] == "limite" and d["reintentar_en"] > 0
assert any("intentos fallidos desde 1.1.1.1" in a for a in avisos_decir), avisos_decir
st, r, d = pedir("POST", "/api/login", {"clave": CLAVE}, ip="2.2.2.2")
assert st == 200 and d["csrf"] and all(x in r.getheader("Set-Cookie") for x in ("HttpOnly", "Secure", "SameSite=Strict", f"Max-Age={app_web.SESION_SEG}"))
cookie, csrf = cookies(r), d["csrf"]
assert not any("Entraron" in a for a in avisos_decir)
assert any("2.2.2.2" in a["texto"] for a in canal.avisos()[0]) and canal.avisos()[0][0]["mensaje"] is None
st, _, d = pedir("GET", "/api/sesion", cookie=cookie)
assert st == 200 and d["csrf"] == csrf and d["dispositivo"] == "Chrome en Android" and d["huella"] is False
assert pedir("POST", "/api/chat", {"texto": "x"}, cookie=cookie)[0] == 403                # sin CSRF
assert pedir("POST", "/api/chat", {"texto": "x"}, cookie=cookie, csrf="falso")[0] == 403
S = dict(cookie=cookie, csrf=csrf)

# sesion deslizante: se renueva con el uso, pero no en cada pedido
token_r, csrf_r = app_web.crear_sesion("test")
hash_r = app_web._hash(token_r)
cookie_r = "jv=" + token_r


def expira_r():
    with canal.db() as c:
        return c.execute("SELECT expira FROM sesiones WHERE hash=?", (hash_r,)).fetchone()["expira"]


# recien creada: no renueva ni reemite la cookie
exp0 = expira_r()
st, r, _ = pedir("GET", "/api/sesion", cookie=cookie_r)
assert st == 200 and not cookies(r) and expira_r() == exp0

# le faltan menos de 2 dias: extiende la sesion y reemite la misma cookie
with canal.db() as c:
    c.execute("UPDATE sesiones SET expira=? WHERE hash=?", (time.time() + 3600, hash_r))
st, r, _ = pedir("GET", "/api/sesion", cookie=cookie_r)
assert st == 200 and f"jv={token_r}" in cookies(r) and f"Max-Age={app_web.SESION_SEG}" in r.getheader("Set-Cookie")
assert expira_r() > time.time() + app_web.SESION_SEG - 60

# vencida: 401 y la app pide entrar de nuevo
with canal.db() as c:
    c.execute("UPDATE sesiones SET expira=? WHERE hash=?", (time.time() - 1, hash_r))
st, _, d = pedir("GET", "/api/sesion", cookie=cookie_r)
assert st == 401 and d["error"] == "sin_sesion"

# chat: guarda, no duplica por cid, rechaza vacio, atiende en un hilo
st, _, d = pedir("POST", "/api/chat", {"texto": "Hola Astra", "cid": "k1"}, **S)
assert st == 200 and d["mensaje"]["texto"] == "Hola Astra" and d["mensaje"]["rol"] == "yo" and d["mensaje"]["cid"] == "k1"
primero = d["mensaje"]["id"]
assert esperar(lambda: atendidos == [("Hola Astra", "dia")])
assert pedir("POST", "/api/chat", {"texto": "Hola Astra", "cid": "k1"}, **S)[2]["mensaje"]["id"] == primero
time.sleep(0.2)
assert len(atendidos) == 1
assert pedir("POST", "/api/chat", {"texto": "  "}, **S)[0] == 400 and pedir("POST", "/api/chat", {"texto": "x" * 9000}, **S)[0] == 400
canal.avisar("Respuesta", aviso=False)
st, _, d = pedir("GET", "/api/mensajes?limite=40", cookie=cookie)
assert [m["texto"] for m in d["mensajes"]] == ["Hola Astra", "Respuesta"] and not d["hay_mas"] and d["ultimo"] > 0
assert pedir("GET", "/api/mensajes?limite=1", cookie=cookie)[2]["hay_mas"] is True
assert pedir("GET", "/api/mensajes?antes=abc", cookie=cookie)[0] == 400

# dias: el chat se filtra por dia y /api/dias lista los que tienen mensajes
hoy = canal.ahora()[:10]
with canal.db() as c:
    c.execute("INSERT INTO mensajes (rol, ts, texto) VALUES ('astra', '2020-01-02T10:00:00', 'Viejo')")
assert [m["texto"] for m in pedir("GET", "/api/mensajes?dia=2020-01-02", cookie=cookie)[2]["mensajes"]] == ["Viejo"]
assert [m["texto"] for m in pedir("GET", "/api/mensajes?dia=" + hoy, cookie=cookie)[2]["mensajes"]] == ["Hola Astra", "Respuesta"]
assert pedir("GET", "/api/mensajes?dia=ayer", cookie=cookie)[0] == 400
assert pedir("GET", "/api/dias", cookie=cookie)[2]["dias"] == [hoy, "2020-01-02"]
assert pedir("GET", "/api/dias")[0] == 401
with canal.db() as c:
    c.execute("DELETE FROM mensajes WHERE texto='Viejo'")

# vaciar: oculta los mensajes de hoy (no los borra), avisa `vaciado` y se deshace; otro dia no se ve afectado
vaciados = []
app_web._vaciar = lambda hilo="dia": (canal.vaciados_push(hilo, {"dia": hoy, "desde": canal.ultimo_mensaje(), "sesion": None, "charla": {}}), vaciados.append(hilo))
app_web._recuperar = lambda hilo="dia": canal.vaciados_pop(hilo)
assert pedir("POST", "/api/chat/vaciar", {})[0] == 401
assert pedir("POST", "/api/chat/vaciar", {}, **S)[0] == 200 and vaciados
d = pedir("GET", "/api/mensajes?dia=" + hoy, cookie=cookie)[2]
assert d["mensajes"] == [] and d["vaciado"] is True and d["vaciados"] == 1
canal.avisar("Despues", aviso=False)
d = pedir("GET", "/api/mensajes?dia=" + hoy, cookie=cookie)[2]
assert [m["texto"] for m in d["mensajes"]] == ["Despues"] and d["vaciado"] is True
assert pedir("GET", "/api/mensajes?dia=2020-01-02", cookie=cookie)[2]["vaciado"] is False
assert canal.vaciado_piso("2020-01-02") is None
assert pedir("POST", "/api/chat/recuperar", {}, **S)[0] == 200
d = pedir("GET", "/api/mensajes?dia=" + hoy, cookie=cookie)[2]
assert [m["texto"] for m in d["mensajes"]] == ["Hola Astra", "Respuesta", "Despues"] and d["vaciado"] is False and d["vaciados"] == 0
with canal.db() as c:
    c.execute("DELETE FROM mensajes WHERE texto='Despues'")

# dos chats por dia: `hilo` en chat, mensajes, dias, vaciar y recuperar; comandos para el "/"
st, _, d = pedir("POST", "/api/chat", {"texto": "Plata uno", "hilo": "plata"}, **S)
assert st == 200 and d["mensaje"]["hilo"] == "plata" and esperar(lambda: ("Plata uno", "plata") in atendidos)
assert pedir("POST", "/api/chat", {"texto": "x", "hilo": "otro"}, **S)[0] == 400
assert [m["texto"] for m in pedir("GET", "/api/mensajes?hilo=plata&dia=" + hoy, cookie=cookie)[2]["mensajes"]] == ["Plata uno"]
assert "Plata uno" not in [m["texto"] for m in pedir("GET", "/api/mensajes?dia=" + hoy, cookie=cookie)[2]["mensajes"]]
assert pedir("GET", "/api/mensajes?hilo=otro", cookie=cookie)[0] == 400 and pedir("GET", "/api/dias?hilo=otro", cookie=cookie)[0] == 400
assert pedir("GET", "/api/dias?hilo=plata", cookie=cookie)[2]["dias"] == [hoy]
assert pedir("POST", "/api/chat/vaciar", {"hilo": "plata"}, **S)[0] == 200 and vaciados[-1] == "plata"
d = pedir("GET", "/api/mensajes?hilo=plata&dia=" + hoy, cookie=cookie)[2]
assert d["mensajes"] == [] and d["vaciados"] == 1
assert pedir("GET", "/api/mensajes?dia=" + hoy, cookie=cookie)[2]["vaciados"] == 0
assert pedir("POST", "/api/chat/recuperar", {"hilo": "plata"}, **S)[0] == 200
assert pedir("GET", "/api/mensajes?hilo=plata&dia=" + hoy, cookie=cookie)[2]["vaciados"] == 0
assert pedir("GET", "/api/comandos", cookie=cookie)[2] == {"comandos": [{"nombre": "vaciar", "texto": "Vacía el chat"}]} and pedir("GET", "/api/comandos")[0] == 401
with canal.db() as c:
    c.execute("DELETE FROM mensajes WHERE texto='Plata uno'")
atendidos.clear()

# eventos: el long-poll se despierta con un mensaje nuevo; cursor viejo = 410
ultimo = d["ultimo"]
threading.Timer(0.3, lambda: canal.avisar("Nuevo", aviso=False)).start()
t0 = time.time()
st, _, d = pedir("GET", f"/api/eventos?desde={ultimo}&espera=10", cookie=cookie)
assert st == 200 and time.time() - t0 < 4 and d["eventos"][0]["tipo"] == "mensaje" and d["eventos"][0]["mensaje"]["texto"] == "Nuevo"
# latido: vencida la espera sin novedades llega un solo evento `ping` (sin id, con hora) y el cursor no se mueve
st, _, v = pedir("GET", f"/api/eventos?desde={d['ultimo']}&espera=1", cookie=cookie)
assert st == 200 and v["ultimo"] == d["ultimo"] and len(v["eventos"]) == 1 and v["eventos"][0]["tipo"] == "ping" and "id" not in v["eventos"][0] and v["eventos"][0]["ts"]
# el evento `aviso` trae el Aviso entero (el front puede pintarlo sin pedir /api/avisos)
canal.avisar("Aviso en vivo", titulo="Titulo vivo", aviso=True, con_push=False)
st, _, v = pedir("GET", f"/api/eventos?desde={d['ultimo']}&espera=5", cookie=cookie)
av = [e for e in v["eventos"] if e["tipo"] == "aviso"]
assert av and av[0]["aviso"]["titulo"] == "Titulo vivo" and av[0]["aviso"]["texto"] == "Aviso en vivo" and av[0]["aviso"]["id"] and av[0]["aviso"]["ts"] and av[0]["aviso"]["clase"] == "info", av
d = {"ultimo": v["ultimo"]}
assert pedir("GET", "/api/eventos?desde=99999&espera=0", cookie=cookie)[2]["error"] == "desfasado"

# botones: se resuelven una sola vez, aunque se toquen dos veces
m = canal.avisar("Clip", botones=[{"id": "pub:20261013-130000", "texto": "Publicar ahora", "estilo": "primario"}], aviso=False)
st, _, d = pedir("POST", "/api/boton", {"mensaje": m["id"], "boton": "pub:20261013-130000"}, **S)
assert st == 200 and d["mensaje"]["botones"] == [] and d["mensaje"]["resultado"]["estado"] == "pendiente"
assert esperar(lambda: botones_tocados == [(m["id"], "pub:20261013-130000")])
pedir("POST", "/api/boton", {"mensaje": m["id"], "boton": "pub:20261013-130000"}, **S)
time.sleep(0.2)
assert len(botones_tocados) == 1
assert pedir("POST", "/api/boton", {"mensaje": 99999, "boton": "x"}, **S)[0] == 404

# M2: lo subido solo se abre en línea si es de un tipo seguro; html, svg y lo raro se bajan
for mime_, nombre_ in (("text/html", "x.html"), ("image/svg+xml", "x.svg"), ("application/javascript", "x.js")):
    j = canal.archivo_guardar(b"<script>1</script>", nombre_, mime_)
    st, r, _ = pedir("GET", f"/api/archivo/{j}", cookie=cookie, crudo=True)
    assert st == 200 and r.getheader("Content-Type") == "application/octet-stream" and r.getheader("Content-Disposition").startswith("attachment"), (mime_, r.getheaders())
j = canal.archivo_guardar(b"\x89PNG", "f.png", "image/png")
st, r, _ = pedir("GET", f"/api/archivo/{j}", cookie=cookie, crudo=True)
assert r.getheader("Content-Type") == "image/png" and r.getheader("Content-Disposition").startswith("inline"), r.getheaders()
# M3: los .md de app/ (CONTRATO, AGENTS) no se sirven sin sesión; lo demás sí
assert pedir("GET", "/CONTRATO.md", crudo=True)[0] == 404 and pedir("GET", "/AGENTS.md", crudo=True)[0] == 404
assert pedir("GET", "/app.js", crudo=True)[0] == 200 and pedir("GET", "/", crudo=True)[0] == 200

# archivos: con Range para el <video>
i = canal.archivo_guardar(b"0123456789", "clip.mp4", "video/mp4")
st, r, cuerpo = pedir("GET", f"/api/archivo/{i}", cookie=cookie, crudo=True)
assert st == 200 and cuerpo == b"0123456789" and r.getheader("Content-Type") == "video/mp4" and r.getheader("Accept-Ranges") == "bytes"
st, r, cuerpo = pedir("GET", f"/api/archivo/{i}", cookie=cookie, extra={"Range": "bytes=2-5"}, crudo=True)
assert st == 206 and cuerpo == b"2345" and r.getheader("Content-Range") == "bytes 2-5/10"
assert pedir("GET", f"/api/archivo/{i}", cookie=cookie, extra={"Range": "bytes=-3"}, crudo=True)[2] == b"789"
assert pedir("GET", f"/api/archivo/{i}", cookie=cookie, extra={"Range": "bytes=7-"}, crudo=True)[2] == b"789"
assert pedir("GET", f"/api/archivo/{i}", cookie=cookie, extra={"Range": "bytes=50-60"}, crudo=True)[0] == 416
assert pedir("GET", "/api/archivo/9999", cookie=cookie)[0] == 404


def crudo_post(ruta, cuerpo, tipo):
    c = http.client.HTTPConnection("127.0.0.1", PUERTO, timeout=15)
    c.request("POST", ruta, cuerpo, {"Content-Type": tipo, "Cookie": S["cookie"], "X-CSRF": S["csrf"], **UA})
    r = c.getresponse()
    d = r.read()
    return r.status, json.loads(d) if d else {}


assert pedir("POST", "/api/subir", {}, **S)[0] == 400   # sin multipart
mp = (b'--XX\r\nContent-Disposition: form-data; name="archivo"; filename="foto.jpg"\r\nContent-Type: image/jpeg\r\n\r\n\xff\xd8JPG\r\n'
      b'--XX\r\nContent-Disposition: form-data; name="texto"\r\n\r\nResistencia 10k\r\n--XX--\r\n')
est, r = crudo_post("/api/subir", mp, "multipart/form-data; boundary=XX")
assert est == 200 and r["mensaje"]["texto"] == "" and r["mensaje"]["adjunto"]["tipo"] == "imagen" \
    and r["mensaje"]["adjunto"]["ficha"] == "Resistencia 10k", (est, r)   # la ficha va en el adjunto, no como texto del mensaje
est, _, crudo_img = pedir("GET", r["mensaje"]["adjunto"]["url"], cookie=S["cookie"], crudo=True)
assert est == 200 and crudo_img == b"\xff\xd8JPG"
import ia
ia.identificar = lambda jpeg: "Resistor 10k\nBanda marrón-negro-naranja"
est, r = crudo_post("/api/identificar", b"\xff\xd8x", "image/jpeg")
assert est == 200 and r["ficha"].startswith("Resistor"), (est, r)
ia.identificar = lambda jpeg: (_ for _ in ()).throw(RuntimeError("sin cupo"))
assert crudo_post("/api/identificar", b"\xff\xd8x", "image/jpeg")[0] == 503

# panel: PCs con su etiqueta; el ping no se espera: la primera respuesta trae lo que se sabia y, cuando pcb contesta, avisa el cambio
st, _, d = pedir("GET", "/api/panel", cookie=cookie)
assert st == 200 and {p["id"]: p["estado"] for p in d["pcs"]} == {"pca": "apagada", "pcb": "apagada"}, d["pcs"]
for _ in range(50):
    if pcs.etiqueta("pcb")[0] == "encendida":
        break
    time.sleep(0.1)
st, _, d = pedir("GET", "/api/panel", cookie=cookie)   # pca sin URL = apagada, pcb contesta
assert d["corrida"] is None and d["cola"] == {"total": 0, "siguiente": None, "proxima_oferta": d["cola"]["proxima_oferta"]}
assert d["corrida_diaria"]["pc"] == pcs.PC_CLIPS and d["campanas"] == [] and d["publicados"] == [] and cambios_panel
pcs.senal("pcb", "suspendida")
assert {p["id"]: p["estado"] for p in pedir("GET", "/api/panel", cookie=cookie)[2]["pcs"]}["pcb"] == "suspendida"

# acciones: apagar pide confirmacion, las desconocidas no pasan, el rechazo normal vuelve con ok false
pcs.senal("pcb", "prendida")
assert pedir("POST", "/api/accion", {"accion": "apagar", "arg": "pcb"}, **S)[0] == 409 and not ordenes()
assert pedir("POST", "/api/accion", {"accion": "borrar_todo", "arg": ""}, **S)[0] == 400
st, _, d = pedir("POST", "/api/accion", {"accion": "apagar", "arg": "pcb", "confirmado": True}, **S)
assert st == 200 and d["ok"] is True and ordenes() == [{"op": "apagar", "c": ""}], d
st, _, d = pedir("POST", "/api/accion", {"accion": "prender", "arg": "pca"}, **S)
assert st == 200 and d["ok"] is False and "No tengo como prender" in d["texto"], d

# avisos
canal.marcar_leidos(todos=True)   # el aviso de IP nueva del login
canal.avisar("Prueba de Matemática\nJueves 15", titulo="Prueba de Matemática")
st, _, d = pedir("GET", "/api/avisos?limite=50", cookie=cookie)
assert d["sin_leer"] == 1 and d["avisos"][0]["titulo"] == "Prueba de Matemática" and not d["avisos"][0]["leido"]
assert pedir("POST", "/api/avisos/leidos", {"ids": [d["avisos"][0]["id"]]}, **S)[2] == {"sin_leer": 0}

# passkey: registro, entrada y todos los rechazos
clave = ec.generate_private_key(ec.SECP256R1())
spki = clave.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
b64 = app_web.b64e
CRED = b64(os.urandom(32))


def cliente(tipo, challenge, origen="https://astra.test"):
    return json.dumps({"type": tipo, "challenge": challenge, "origin": origen}).encode()


def aserto(contador=1, flags=0x05, origen="https://astra.test", rp="astra.test", firmar_otro=False):
    st, _, o = pedir("POST", "/api/passkey/opciones", {})
    assert st == 200 and o["publicKey"]["rpId"] == "astra.test" and o["publicKey"]["userVerification"] == "required"
    cdj = cliente("webauthn.get", o["publicKey"]["challenge"], origen)
    auth = hashlib.sha256(rp.encode()).digest() + bytes([flags]) + contador.to_bytes(4, "big")
    firma = clave.sign(auth + (b"otro" if firmar_otro else hashlib.sha256(cdj).digest()), ec.ECDSA(hashes.SHA256()))
    return o["reto"], {"reto": o["reto"], "id": CRED, "clientDataJSON": b64(cdj), "authenticatorData": b64(auth), "signature": b64(firma),
                       "userHandle": ""}


st, _, o = pedir("POST", "/api/passkey/registro/opciones", {}, **S)
assert st == 200 and o["publicKey"]["rp"]["id"] == "astra.test" and o["publicKey"]["excludeCredentials"] == []
assert pedir("POST", "/api/passkey/registro/opciones", {})[0] == 401
reg = {"reto": o["reto"], "id": CRED, "clientDataJSON": b64(cliente("webauthn.create", "otro-desafio")), "attestationObject": "",
       "clavePublica": b64(spki), "alg": -7, "nombre": "Pixel", "clave": CLAVE}
assert pedir("POST", "/api/passkey/registro", reg, **S)[0] == 400                                   # desafio que no es el nuestro
st, _, o = pedir("POST", "/api/passkey/registro/opciones", {}, **S)
reg.update(reto=o["reto"], clientDataJSON=b64(cliente("webauthn.create", o["publicKey"]["challenge"], "https://malo.test")))
assert pedir("POST", "/api/passkey/registro", reg, **S)[0] == 400                                   # origen equivocado
st, _, o = pedir("POST", "/api/passkey/registro/opciones", {}, **S)
reg.update(reto=o["reto"], clientDataJSON=b64(cliente("webauthn.create", o["publicKey"]["challenge"])))
# A1 (revisión de seguridad, decisión del dueño 2026-11-14): sin la contraseña no se registra una huella, aunque haya sesión; con mala clave, tampoco
sin_clave = {k: v for k, v in reg.items() if k != "clave"}
st, _, d = pedir("POST", "/api/passkey/registro", sin_clave, **S)
assert st == 401 and d["error"] == "clave", (st, d)
st, _, d = pedir("POST", "/api/passkey/registro", dict(reg, clave="mala-clave"), **S)
assert st == 401 and d["error"] == "clave", (st, d)
with canal.db() as c:
    assert c.execute("SELECT COUNT(*) FROM passkeys").fetchone()[0] == 0, "se registró una huella sin la clave"
n_av = len(canal.avisos()[0])
st, r, d = pedir("POST", "/api/passkey/registro", reg, **S)
assert st == 200 and d["dispositivo"]["nombre"] == "Pixel" and "jh=" in r.getheader("Set-Cookie"), d
av = [a for a in canal.avisos()[0] if a["titulo"] == "Huella nueva"]
assert len(av) == 1 and "dueno" in av[0]["texto"] and av[0]["clase"] == "error" and len(canal.avisos()[0]) == n_av + 1, av   # el dueño se entera
assert pedir("GET", "/api/sesion", cookie=cookie)[2]["huella"] is True
assert pedir("POST", "/api/passkey/registro", reg, **S)[0] == 400                                   # el reto ya se uso

reto, bueno = aserto(contador=5)
st, r, d = pedir("POST", "/api/passkey/entrar", bueno, ip="3.3.3.3")
assert st == 200 and d["csrf"] and "jv=" in r.getheader("Set-Cookie")
cookie2 = cookies(r)
st, _, d = pedir("GET", "/api/sesion", cookie=cookie2)
assert st == 200 and d["huella"] is True
assert pedir("POST", "/api/passkey/entrar", bueno, ip="3.3.3.3")[0] == 401                          # el reto es de un solo uso
for nombre, kw in (("contador viejo", {"contador": 5}), ("sin huella (UV)", {"flags": 0x01}), ("origen", {"origen": "https://malo.test"}),
                   ("rpId", {"rp": "malo.test"}), ("firma", {"firmar_otro": True})):
    st, _, d = pedir("POST", "/api/passkey/entrar", aserto(**kw)[1], ip="4.4.4.4")
    assert st == 401 and d["error"] == "sin_sesion", nombre
desconocida = aserto(contador=6)[1]
desconocida["id"] = b64(os.urandom(32))
assert pedir("POST", "/api/passkey/entrar", desconocida, ip="5.5.5.5")[0] == 401
assert pedir("POST", "/api/passkey/entrar", aserto(contador=6)[1], ip="6.6.6.6")[0] == 200          # y sigue andando con el contador al dia

# terminal: solo una sesion abierta con passkey; la de contrasena que registro la huella no
time.sleep(1.1)                                                                                       # la huella es anterior a la sesion
st, r, d = pedir("POST", "/api/passkey/entrar", aserto(contador=7)[1], ip="6.6.6.6")
cookie3, csrf3 = cookies(r), d["csrf"]
S3 = dict(cookie=cookie3, csrf=csrf3)
st, _, d = pedir("GET", "/api/term/lista", cookie=cookie3)
assert st == 200 and [p["id"] for p in d["pcs"]] == ["servidor", "pca", "pcb"] and d["pcs"][0]["estado"] == "encendida" and d["terminales"] == [], d
tag = d["tag"]
assert pedir("GET", "/api/term/lista", cookie=cookie)[0] == 403
assert pedir("POST", "/api/term/crear", {"pc": "servidor"}, **S)[0] == 403
assert pedir("POST", "/api/term/crear", {"pc": "pc9; rm"}, **S3)[0] == 400
assert pedir("POST", "/api/term/crear", {"pc": "pca"}, **S3)[2]["terminal"] == {"id": "pca-1", "pc": "pca"}
assert pedir("POST", "/api/term/crear", {"pc": "pca"}, **S3)[2]["terminal"]["id"] == "pca-2"
assert pedir("POST", "/api/term/crear", {"pc": "servidor"}, **S3)[2]["terminal"]["id"] == "servidor-1"
assert [t["id"] for t in pedir("GET", "/api/term/lista", cookie=cookie3)[2]["terminales"]] == ["pca-1", "pca-2", "servidor-1"]
ws = {"X-Forwarded-Uri": f"/term/ws?arg={tag}&arg=pca-2", "Origin": "https://astra.test"}
assert pedir("GET", "/api/term/auth", cookie=cookie3, extra=ws)[0] == 200
assert pedir("GET", "/api/term/auth", extra=ws)[0] == 401
for nombre, uri in (("tag ajeno", "arg=" + "0" * 64 + "&arg=pca-2"), ("tag raro", "arg=%C3%B1&arg=pca-2"), ("sin terminal", f"arg={tag}"),
                    ("terminal que no existe", f"arg={tag}&arg=pca-9"), ("de mas", f"arg={tag}&arg=pca-2&arg=x")):
    assert pedir("GET", "/api/term/auth", cookie=cookie3, extra={**ws, "X-Forwarded-Uri": "/term/ws?" + uri})[0] == 403, nombre
for nombre, origen in (("origen", "https://malo.test"), ("sin origen", "")):
    assert pedir("GET", "/api/term/auth", cookie=cookie3, extra={**ws, "Origin": origen})[0] == 403, nombre
assert pedir("GET", "/api/term/auth", cookie=cookie2, extra=ws)[0] == 403                           # el tag es de otra sesion
assert pedir("GET", "/api/term/auth", cookie=cookie3, extra={"X-Forwarded-Uri": "/term/"})[0] == 200

# --- código del autenticador (TOTP): contraseña + código abre la terminal sin passkey ---
panel_web._fallos.clear(); panel_web._fallos_total.clear()    # los tests de arriba ya llenaron el freno global
st, r, d = pedir("POST", "/api/login", {"clave": CLAVE}, ip="8.8.8.8")
cookie_t, csrf_t = cookies(r), d["csrf"]
ST = dict(cookie=cookie_t, csrf=csrf_t)
assert pedir("GET", "/api/term/lista", cookie=cookie_t)[0] == 403 and pedir("GET", "/api/sesion", cookie=cookie_t)[2]["totp"] is False
assert pedir("POST", "/api/totp/verificar", {"codigo": "123456"}, **ST)[2]["error"] == "sin_totp"
assert pedir("POST", "/api/totp/preparar", {"clave": "mala-clave"}, **ST)[2]["error"] == "clave"
st, _, d = pedir("POST", "/api/totp/preparar", {"clave": CLAVE}, **ST)
assert st == 200 and d["uri"].startswith("otpauth://totp/Astra:") and d["secreto"] in d["uri"], d
secreto = d["secreto"]
assert pedir("POST", "/api/totp/activar", {"codigo": "000000"}, **ST)[2]["error"] == "codigo"
import time as _t
paso = int(_t.time() // 30)
st, _, d = pedir("POST", "/api/totp/activar", {"codigo": app_web.totp_codigo(secreto, paso)}, **ST)
assert st == 200, d
assert pedir("GET", "/api/term/lista", cookie=cookie_t)[0] == 200 and pedir("GET", "/api/sesion", cookie=cookie_t)[2]["totp"] is True
assert pedir("POST", "/api/totp/preparar", {"clave": CLAVE}, **ST)[0] == 409                        # ya hay uno: no se pisa
st, r, d = pedir("POST", "/api/login", {"clave": CLAVE}, ip="8.8.4.4")
cookie_u, csrf_u = cookies(r), d["csrf"]
assert pedir("GET", "/api/term/lista", cookie=cookie_u)[0] == 403                                   # otra sesión: sin código no hay terminal
assert pedir("POST", "/api/totp/verificar", {"codigo": app_web.totp_codigo(secreto, paso)}, cookie=cookie_u, csrf=csrf_u)[0] == 401   # el mismo código no sirve dos veces
assert pedir("POST", "/api/totp/verificar", {"codigo": app_web.totp_codigo(secreto, paso + 1)}, cookie=cookie_u, csrf=csrf_u)[0] == 200
assert pedir("GET", "/api/term/lista", cookie=cookie_u)[0] == 200
panel_web._fallos.clear(); panel_web._fallos_total.clear()    # que mis fallos de prueba no frenen los tests que siguen
assert pedir("GET", "/api/term/auth", cookie=cookie, extra={"X-Forwarded-Uri": "/term/"})[0] == 403
assert pedir("GET", f"/api/term/vigente?t={tag}&s=pca-2")[0] == 200
assert pedir("GET", f"/api/term/vigente?t={tag}&s=pca-2", ip="1.2.3.4")[0] == 403                    # por Caddy no
assert pedir("GET", "/api/term/vigente?t=%C3%B1&s=pca-2")[0] == 410
assert pedir("POST", "/api/term/cerrar", {"id": "pca-2"}, **S3)[0] == 200
assert pedir("GET", f"/api/term/vigente?t={tag}&s=pca-2")[0] == 404                                  # cerrada: vigia mata la sesion tmux
assert pedir("GET", "/api/term/auth", cookie=cookie3, extra=ws)[0] == 403
assert pedir("POST", "/api/term/crear", {"pc": "pca"}, **S3)[2]["terminal"]["id"] == "pca-3"           # el numero no se reusa
assert pedir("POST", "/api/salir", {}, **S3)[0] == 200
assert pedir("GET", f"/api/term/vigente?t={tag}&s=pca-1")[0] == 410                                  # logout: vigia corta

# dispositivos: se listan y se borran; borrar la sesion propia la cierra
st, _, d = pedir("GET", "/api/dispositivos", cookie=cookie2)
nombres = [x["nombre"] for x in d["dispositivos"]]
assert "Pixel (huella)" in nombres and any(x["actual"] and "sesión" in x["nombre"] for x in d["dispositivos"]), d
csrf2 = pedir("GET", "/api/sesion", cookie=cookie2)[2]["csrf"]
actual = next(x["id"] for x in d["dispositivos"] if x["actual"] and "sesión" in x["nombre"])
st, r, _ = pedir("POST", "/api/dispositivos/borrar", {"id": actual}, cookie=cookie2, csrf=csrf2)
assert st == 200 and "Max-Age=0" in r.getheader("Set-Cookie") and pedir("GET", "/api/sesion", cookie=cookie2)[0] == 401
assert pedir("POST", "/api/dispositivos/borrar", {"id": "../x"}, **S)[0] == 400
pk = next(x["id"] for x in pedir("GET", "/api/dispositivos", cookie=cookie)[2]["dispositivos"] if x["nombre"] == "Pixel (huella)")
assert pedir("POST", "/api/dispositivos/borrar", {"id": pk}, **S)[0] == 200
assert pedir("GET", "/api/sesion", cookie=cookie)[0] == 401                                           # la sesion de esa huella se cierra
assert pedir("POST", "/api/passkey/entrar", aserto(contador=7)[1], ip="7.7.7.7")[0] == 401           # sin la huella registrada
st, r, d = pedir("POST", "/api/login", {"clave": CLAVE}, ip="8.8.8.8")
cookie, csrf = cookies(r), d["csrf"]
S = dict(cookie=cookie, csrf=csrf)

# push: sin claves no hay; con claves, el payload viaja cifrado y el navegador lo puede abrir
assert pedir("GET", "/api/push/clave", cookie=cookie)[0] == 501
priv, pub = webpush.generar_claves()
os.environ.update(VAPID_PRIVADA=priv, VAPID_PUBLICA=pub, VAPID_SUB="mailto:t@t.test")
assert pedir("GET", "/api/push/clave", cookie=cookie)[2] == {"clave": pub}
ua = ec.generate_private_key(ec.SECP256R1())
ua_pub = ua.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
auth_secret = os.urandom(16)
sub = {"endpoint": "https://fcm.googleapis.com/abc", "keys": {"p256dh": b64(ua_pub), "auth": b64(auth_secret)}}
assert pedir("POST", "/api/push/suscribir", {"endpoint": "http://inseguro", "keys": sub["keys"]}, **S)[0] == 400
for malo in ("https://127.0.0.1/x", "https://169.254.169.254/latest", "https://fcm.googleapis.com.evil.test/x", "https://evil.test/fcm.googleapis.com"):
    assert pedir("POST", "/api/push/suscribir", dict(sub, endpoint=malo), **S)[0] == 400, malo        # revisión de seguridad M8: no a cualquier https
assert pedir("POST", "/api/push/suscribir", sub, **S)[0] == 200
enviados, respuesta = [], [201]
webpush._post = lambda url, cab, cuerpo: (enviados.append((url, cab, cuerpo)), respuesta[0])[1]
webpush.enviar("Clip listo", "Campaña A, tramo 06.", 410, 32, sincrono=True)
url, cab, cuerpo = enviados[0]
assert url == "https://fcm.googleapis.com/abc" and cab["Content-Encoding"] == "aes128gcm" and cab["TTL"]
sal, idlen = cuerpo[:16], cuerpo[20]
as_pub, cifrado = cuerpo[21:21 + idlen], cuerpo[21 + idlen:]
ikm = HKDF(hashes.SHA256(), 32, auth_secret, b"WebPush: info\0" + ua_pub + as_pub).derive(
    ua.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_pub)))
cek = HKDF(hashes.SHA256(), 16, sal, b"Content-Encoding: aes128gcm\0").derive(ikm)
nonce = HKDF(hashes.SHA256(), 12, sal, b"Content-Encoding: nonce\0").derive(ikm)
plano = AESGCM(cek).decrypt(nonce, cifrado, None)
assert plano[-1] == 2 and json.loads(plano[:-1]) == {"titulo": "Clip listo", "texto": "Campaña A, tramo 06.", "mensaje": 410, "aviso": 32}
jwt, k = cab["Authorization"].removeprefix("vapid t=").split(", k=")
cabeza, carga, firma = jwt.split(".")
assert k == pub and json.loads(app_web.b64d(carga))["aud"] == "https://fcm.googleapis.com"
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
raw = app_web.b64d(firma)
ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), app_web.b64d(pub)).verify(
    encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big")), f"{cabeza}.{carga}".encode(), ec.ECDSA(hashes.SHA256()))
respuesta[0] = 410                                  # el navegador dio de baja la suscripcion: se borra
webpush.enviar("x", "y", 1, 1, sincrono=True)
with canal.db() as c:
    assert c.execute("SELECT COUNT(*) FROM suscripciones").fetchone()[0] == 0
assert pedir("POST", "/api/push/baja", {"endpoint": "https://fcm.googleapis.com/abc"}, **S)[0] == 200

# sugeridos: lo que repetis 3 veces o mas, agrupado sin mayusculas ni puntuacion; lo largo y los links no cuentan
for txt in ("Abrime parsec", "abrime parsec.", "ABRIME PARSEC", "captura", "captura", "> cita", "> cita", "> cita", "https://x.y/z", "https://x.y/z", "https://x.y/z"):
    canal.mensaje_nuevo("yo", txt)
canal.mensaje_nuevo("yo", "x" * 61); canal.mensaje_nuevo("yo", "x" * 61); canal.mensaje_nuevo("yo", "x" * 61)
st, _, d = pedir("GET", "/api/sugeridos", **S)
assert st == 200 and d == {"sugeridos": [{"texto": "ABRIME PARSEC", "veces": 3}]}, d

# recordatorios: listar, posponer, hecho y borrar
import pruebas
from datetime import datetime, timedelta
pruebas.agregar_recordatorio("Tomar agua", datetime.fromisoformat(canal.ahora()) + timedelta(hours=2))
pruebas.agregar_recordatorio("Gimnasio", datetime.fromisoformat(canal.ahora()) + timedelta(hours=3), diario=True)
st, _, d = pedir("GET", "/api/recordatorios", **S)
agua, gym = d["recordatorios"][0], d["recordatorios"][1]
assert st == 200 and agua["texto"] == "Tomar agua" and gym["diario"] is True
st, _, d = pedir("POST", "/api/recordatorios/accion", {"id": agua["id"], "accion": "posponer", "minutos": 60}, **S)
assert st == 200 and d["recordatorios"][0]["cuando"] > agua["cuando"] or d["recordatorios"][-1]["cuando"] > agua["cuando"]
assert pedir("POST", "/api/recordatorios/accion", {"id": agua["id"], "accion": "posponer", "minutos": 7}, **S)[0] == 400
st, _, d = pedir("POST", "/api/recordatorios/accion", {"id": gym["id"], "accion": "hecho"}, **S)
assert [r for r in d["recordatorios"] if r["id"] == gym["id"]][0]["cuando"][:10] > gym["cuando"][:10]   # el diario pasa a mañana
st, _, d = pedir("POST", "/api/recordatorios/accion", {"id": agua["id"], "accion": "hecho"}, **S)
assert [r["texto"] for r in d["recordatorios"]] == ["Gimnasio"]
st, _, d = pedir("POST", "/api/recordatorios/accion", {"id": gym["id"], "accion": "borrar"}, **S)
assert st == 200 and d["recordatorios"] == []
assert pedir("POST", "/api/recordatorios/accion", {"id": gym["id"], "accion": "borrar"}, **S)[0] == 404

# salir cierra la sesion en el server
assert pedir("POST", "/api/salir", {}, **S)[0] == 200 and pedir("GET", "/api/sesion", cookie=cookie)[0] == 401

# salir en todos lados cierra todas las sesiones, la propia tambien
otras = []
for ip in ("8.8.8.8", "9.9.9.9"):
    st, r, d = pedir("POST", "/api/login", {"clave": CLAVE}, ip=ip)
    otras.append((cookies(r), d["csrf"]))
assert pedir("POST", "/api/salir/todo", {}, cookie=otras[0][0], csrf=otras[0][1])[0] == 200
assert all(pedir("GET", "/api/sesion", cookie=c)[0] == 401 for c, _ in otras)

# S3: usuarios separados. Invitado (permiso code, máquina laptop-invitado) no ve nada del dueño, y al revés
CLAVE_INVITADO = "otra-clave-de-invitado"
app_web.guardar_usuario("invitado", CLAVE_INVITADO, "code", ["laptop-invitado"])
for malo in (("dueno", CLAVE_INVITADO, "code", []), ("invitado", "corta", "code", []), ("invitado", CLAVE_INVITADO, "admin", []), ("Invitado Rm", CLAVE_INVITADO, "code", [])):
    try:
        app_web.guardar_usuario(*malo)
        raise AssertionError(f"guardar_usuario aceptó {malo[:3]}")
    except ValueError:
        pass
st, r, d = pedir("POST", "/api/login", {"clave": CLAVE_INVITADO}, ip="7.7.7.7")
assert st == 200 and d["usuario"] == "invitado" and d["permiso"] == "code", d
SC = dict(cookie=cookies(r), csrf=d["csrf"])
assert pedir("GET", "/api/sesion", cookie=SC["cookie"])[2]["permiso"] == "code"
st, r, d = pedir("POST", "/api/login", {"clave": CLAVE}, ip="7.7.7.8")
assert st == 200 and d["usuario"] == "dueno" and d["permiso"] == "todo", d
SD = dict(cookie=cookies(r), csrf=d["csrf"])
assert pedir("GET", "/api/sesion", cookie=SD["cookie"])[2]["permiso"] == "todo"

# push de Code en castellano (UI-PULIDO): título = la sesión, cuerpo = qué pasa, clase para el ícono de sw.js
t_, c_, k_ = app_web.texto_aviso_code({"tipo": "necesita", "rid": "r", "titulo": "Handoff", "herramienta": "external_directory", "detalle": "/home/usuario/notas/Informes/*"})
assert (t_, c_, k_) == ("Handoff", "Pide permiso para usar una carpeta fuera del proyecto: ~/notas/Informes", "permiso"), (t_, c_, k_)
assert app_web.texto_aviso_code({"tipo": "necesita", "rid": "r", "titulo": "X", "herramienta": "Bash", "detalle": "Borrar\nrm -rf build/"})[1] == "Pide permiso para correr un comando:\nBorrar\nrm -rf build/"
c_ = app_web.texto_aviso_code({"tipo": "necesita", "rid": "r", "titulo": "X", "herramienta": "Bash",
                               "detalle": "git add app/code.js\ngit commit -m \"x\"\ntail -3\ngit push\ntail -3"})[1]
assert c_.startswith("Pide permiso para correr un comando:\ngit add app/code.js\n") and c_.endswith("git push\ntail -3"), c_   # el comando entero, no la última línea
assert app_web.texto_aviso_code({"tipo": "termino", "titulo": "X"})[2] == "termino"
assert app_web.texto_aviso_code({"tipo": "necesita", "titulo": "X"})[2] == "pregunta"
# token de agente (app de escritorio): GET /api/mensajes pasa (el cliente toma `ultimo`); una ruta fuera de RUTAS_AGENTE da 403
AG = {"extra": {"Authorization": "Bearer tok"}}
st, _, d = pedir("GET", "/api/mensajes?limite=1", **AG)
assert st == 200 and "ultimo" in d, (st, d)
assert pedir("GET", "/api/dispositivos", **AG)[0] == 403
# GET /api/estado (pantalla Hoy): forma, datos reales de pruebas/recordatorios/eventos, y permisos (dueño y visión sí, Invitado no)
import re
from datetime import date as _date, datetime as _dt, timedelta as _td
_hoy = _dt.fromisoformat(canal.ahora()).date()
for _mat, _d in (("Lengua", 9), ("Fisica", 5), ("Matematica", 2), ("Historia", 20)):
    app_web.pruebas.agregar(_mat, _hoy + _td(days=_d), _dt.fromisoformat(canal.ahora()))
for _h in (5, 2, 9, 3):
    app_web.pruebas.agregar_recordatorio(f"rec{_h}", _dt.fromisoformat(canal.ahora()) + _td(hours=_h))
st, r, e = pedir("GET", "/api/estado", cookie=SD["cookie"])
assert st == 200 and r.getheader("Cache-Control") == "no-store", (st, e)
assert set(e) == {"version", "ahora", "astra", "pcs", "pruebas", "recordatorios"}, set(e)
assert e["version"] == re.search(r'VERSION\s*=\s*"([^"]+)"', (app_web.ESTATICOS / "sw.js").read_text(encoding="utf-8")).group(1)
assert e["ahora"] == canal.ahora()[:16] + e["ahora"][16:] and len(e["ahora"]) == 19 and "+" not in e["ahora"] and "Z" not in e["ahora"]   # naive
assert e["astra"] == {"estado": "libre"}, e["astra"]
assert [p["id"] for p in e["pcs"]] == list(app_web.pcs.PCS) and all(set(p) == {"id", "estado", "desde"} for p in e["pcs"])
assert [(p["materia"], p["dias"]) for p in e["pruebas"]] == [("Matematica", 2), ("Fisica", 5), ("Lengua", 9)], e["pruebas"]   # 3, por fecha; Historia queda afuera
assert set(e["pruebas"][0]) == {"id", "materia", "fecha", "dias"} and e["pruebas"][0]["fecha"] == (_hoy + _td(days=2)).isoformat()
assert 0 < len(e["recordatorios"]) <= 3 and set(e["recordatorios"][0]) == {"id", "texto", "cuando", "diario"}
assert [x["texto"] for x in e["recordatorios"]] == ["rec2", "rec3", "rec5"]
assert [x["cuando"] for x in e["recordatorios"]] == sorted(x["cuando"] for x in e["recordatorios"])
assert "cupo" not in e
canal.emitir("escribiendo", valor=True, fase="web", detalle="example.com")
assert pedir("GET", "/api/estado", cookie=SD["cookie"])[2]["astra"] == {"estado": "pensando", "fase": "web"}
canal.emitir("escribiendo", valor=False)
assert pedir("GET", "/api/estado", cookie=SD["cookie"])[2]["astra"] == {"estado": "libre"}
assert pedir("GET", "/api/estado", cookie=SC["cookie"])[0] == 403 and ("GET", "/api/estado") not in app_web.RUTAS_CODE      # Invitado: son datos del dueño
assert ("GET", "/api/estado") not in app_web.RUTAS_AGENTE
# cada ruta que no es de Code le da 403 (la lista sale de RUTAS: una ruta nueva queda cerrada sola)
assert not any(rr.startswith("/api/term/") for _, rr in app_web.RUTAS_CODE)
# R06 punto 10: el pizarrón manda encargos al laboratorio por el pasamanos del puente
assert ("POST", "/api/code/encargo") in app_web.RUTAS, "falta la ruta de encargos"
assert ("POST", "/api/code/encargo") in app_web.RUTAS_CODE, "la ruta de encargos no es de Code"
assert all(rr.startswith(("/api/code/", "/api/sesion", "/api/salir", "/api/passkey/registro", "/api/totp/", "/api/dispositivos", "/api/push/", "/api/proyecto_subir", "/api/fichas/"))
           for _, rr in app_web.RUTAS_CODE), app_web.RUTAS_CODE
for (m, rr), (f, publica) in app_web.RUTAS.items():
    if publica or (m, rr) in app_web.RUTAS_CODE:
        continue
    st = pedir(m, rr.replace("*", "1"), {} if m == "POST" else None, **SC)[0]
    assert st == 403, (m, rr, st)

# usuario "vision" (agentes que miran la app real): lee todo como el dueño, no escribe nada, sin terminal ni memoria, sin pedir huella
CLAVE_V = "clave-vision-de-prueba"
app_web.guardar_usuario("vision", CLAVE_V, "vision", ["servidor", "pca", "pcb"])
st, r, d = pedir("POST", "/api/login", {"clave": CLAVE_V}, ip="7.7.7.20")
assert st == 200 and d["usuario"] == "vision" and d["permiso"] == "vision", d
SV = dict(cookie=cookies(r), csrf=d["csrf"])
assert pedir("GET", "/api/sesion", cookie=SV["cookie"])[2]["permiso"] == "vision"
assert ("GET", "/api/estado") in app_web.RUTAS_VISION and pedir("GET", "/api/estado", cookie=SV["cookie"])[0] == 200   # solo lectura: la ve visión
assert pedir("POST", "/api/estado", {}, **SV)[0] in (403, 404, 405)
assert not any(m != "GET" for m, rr in app_web.RUTAS_VISION if rr != "/api/salir"), "visión deja pasar un POST"
assert not any(rr.startswith("/api/term/") and rr != "/api/term/lista" or rr == "/api/memoria" for _, rr in app_web.RUTAS_VISION)
st, _, d = pedir("GET", "/api/term/lista", cookie=SV["cookie"])
assert st == 200 and d["tag"] == "0" * 64 and "terminales" in d, (st, d)       # ve la pantalla, con un tag que no abre nada
assert pedir("GET", "/api/term/auth", cookie=SV["cookie"], extra={"X-Forwarded-Uri": "/term/"})[0] == 403, "visión pasa el forward_auth de /term"
for (m, rr), (f, publica) in app_web.RUTAS.items():
    if publica or (m, rr) in app_web.RUTAS_VISION:
        continue
    st = pedir(m, rr.replace("*", "1"), {} if m == "POST" else None, **SV)[0]
    assert st == 403, ("visión", m, rr, st)
enviados = []
code_real = app_web._code
app_web._code = lambda op, datos, alcance_=None: enviados.append((op, datos, alcance_)) or {"agentes": [], "vivas": [], "anteriores": []}
assert pedir("GET", "/api/code/sesiones", cookie=SV["cookie"])[0] == 200, "visión no lee las sesiones (¿pide huella?)"
assert enviados[-1][2]["permiso"] == "todo" and "pca" in enviados[-1][2]["maquinas"], enviados[-1]   # el puente la ve como el dueño: solo por GET
for ruta in ("/api/code/mandar", "/api/code/crear", "/api/code/responder", "/api/code/ejecutar", "/api/accion", "/api/chat", "/api/boton", "/api/auto"):
    n = len(enviados)
    st, _, d = pedir("POST", ruta, {"texto": "x"}, **SV)
    assert st == 403 and d["error"] == "solo_lectura" and len(enviados) == n, (ruta, st, d)
app_web._code = code_real
assert pedir("POST", "/api/salir", {}, **SV)[0] == 200

# huella de Invitado: queda a su nombre y la sesión que abre es de Invitado
clave_c = ec.generate_private_key(ec.SECP256R1())
spki_c = clave_c.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
CRED_C = b64(os.urandom(32))
st, _, o = pedir("POST", "/api/passkey/registro/opciones", {}, **SC)
assert st == 200 and o["publicKey"]["user"]["name"] == "invitado" and o["publicKey"]["excludeCredentials"] == [], o
cuerpo_c = {"reto": o["reto"], "id": CRED_C, "attestationObject": "", "alg": -7, "nombre": "Notebook",
            "clientDataJSON": b64(cliente("webauthn.create", o["publicKey"]["challenge"])), "clavePublica": b64(spki_c)}
assert pedir("POST", "/api/passkey/registro", cuerpo_c, **SC)[0] == 401, "Invitado registró una huella sin clave"
assert pedir("POST", "/api/passkey/registro", dict(cuerpo_c, clave=CLAVE), **SC)[0] == 401, "con la clave del dueño no vale: es la suya"
st, r, d = pedir("POST", "/api/passkey/registro", dict(cuerpo_c, clave=CLAVE_INVITADO), **SC)
assert st == 200, d
assert [a for a in canal.avisos()[0] if a["titulo"] == "Huella nueva" and "invitado" in a["texto"] and a["clase"] == "error"], "el aviso al dueño por la huella de Invitado"
st, _, o = pedir("POST", "/api/passkey/registro/opciones", {}, **SD)
assert CRED_C not in [x["id"] for x in o["publicKey"]["excludeCredentials"]], "el dueño ve la huella de Invitado"
time.sleep(1.1)                                                                                       # la huella es anterior a la sesion
st, _, o = pedir("POST", "/api/passkey/opciones", {})
cdj = cliente("webauthn.get", o["publicKey"]["challenge"])
auth = hashlib.sha256(b"astra.test").digest() + bytes([0x05]) + (1).to_bytes(4, "big")
st, r, d = pedir("POST", "/api/passkey/entrar", {"reto": o["reto"], "id": CRED_C, "clientDataJSON": b64(cdj), "authenticatorData": b64(auth),
                                                  "signature": b64(clave_c.sign(auth + hashlib.sha256(cdj).digest(), ec.ECDSA(hashes.SHA256()))),
                                                  "userHandle": ""}, ip="7.7.7.9")
assert st == 200 and d["usuario"] == "invitado" and d["permiso"] == "code", d
SCH = dict(cookie=cookies(r), csrf=d["csrf"])
assert pedir("GET", "/api/term/lista", cookie=SCH["cookie"])[0] == 403, "Invitado con huella abre la terminal"
assert pedir("GET", "/api/term/auth", cookie=SCH["cookie"], extra={"X-Forwarded-Uri": "/term/"})[0] == 403, "Invitado pasa el forward_auth de /term"

# modo Code: el alcance lo pone app_web (lo que manda el cliente se pisa) y el pizarrón no junta las PCs del dueño
enviados = []
code_real = app_web._code
app_web._code = lambda op, datos, alcance_=None: enviados.append((op, datos, alcance_)) or {"agentes": [], "sesion": {}}
falso = {"usuario": "dueno", "permiso": "todo", "maquinas": ["servidor"]}
assert pedir("POST", "/api/code/crear", {"maquina": "servidor", "_alcance": falso}, **SCH)[0] == 200
assert enviados[-1][2] == {"usuario": "invitado", "permiso": "code", "maquinas": ["laptop-invitado"]}, enviados[-1]
app_web._VIVOS_PC["pca"] = (time.time(), [{"id": "pca-claude", "maquina": "pca", "ultimo": time.time()}])
assert not [a for a in pedir("GET", "/api/code/agentes", cookie=SCH["cookie"])[2]["agentes"] if a.get("maquina") == "pca"], "Invitado ve pca"
# el feed de agentes viaja por diferencia: la segunda vuelta del mismo cliente no repite lo que no cambió
app_web._code = lambda op, datos, alcance_=None: {"agentes": [{"id": "a", "ultimo": 1}, {"id": "b", "ultimo": 2}]}
st, _, d1 = pedir("GET", "/api/code/agentes?cli=delta-1", cookie=SCH["cookie"])
st2, _, d2 = pedir("GET", "/api/code/agentes?cli=delta-1", cookie=SCH["cookie"])
assert st == 200 and st2 == 200 and d1.get("completo") and len(d1["agentes"]) == 2, d1
assert d2["agentes"] == [] and d2["completo"] is False, d2
app_web._code = code_real
app_web._VIVOS_PC.pop("pca")
import inspect      # sin puente en el test (y en Windows no hay socket unix): se chequea que _code pise el _alcance
assert '"_alcance": alcance_ or alcance(DUENO)' in inspect.getsource(code_real).replace("'", '"'), "_code no pisa el _alcance"

# dispositivos, salir de todos lados y push: cada uno lo suyo
nombres = [x["nombre"] for x in pedir("GET", "/api/dispositivos", cookie=SCH["cookie"])[2]["dispositivos"]]
assert "Notebook (huella)" in nombres and "Pixel (huella)" not in nombres, nombres
assert "Notebook (huella)" not in [x["nombre"] for x in pedir("GET", "/api/dispositivos", cookie=SD["cookie"])[2]["dispositivos"]]
PK_DUENO = "duenoPKdelTest" + "x" * 10        # una huella del dueño (la de arriba ya se borró en el test de dispositivos)
with canal.db() as c:
    c.execute("INSERT INTO passkeys (id, nombre, clave, alg, contador, creado, usuario) VALUES (?,?,?,?,0,?,?)",
              (PK_DUENO, "Pixel", "x", -7, "2026-01-01T00:00:00", "dueno"))
assert pedir("POST", "/api/dispositivos/borrar", {"id": "p_" + PK_DUENO[:10]}, **SCH)[0] == 200
with canal.db() as c:
    assert c.execute("SELECT 1 FROM passkeys WHERE id=?", (PK_DUENO,)).fetchone(), "Invitado borró la huella del dueño"
assert pedir("POST", "/api/push/suscribir", {"endpoint": "https://fcm.googleapis.com/invitado", "keys": {"p256dh": "x", "auth": "y"}}, **SCH)[0] == 200
assert pedir("POST", "/api/push/suscribir", {"endpoint": "https://fcm.googleapis.com/dueno", "keys": {"p256dh": "x", "auth": "y"}}, **SD)[0] == 200
# M8: dar de baja es solo de lo propio: Invitado no borra la suscripción del dueño
assert pedir("POST", "/api/push/baja", {"endpoint": "https://fcm.googleapis.com/dueno"}, **SCH)[0] == 200
with canal.db() as c:
    assert c.execute("SELECT 1 FROM suscripciones WHERE endpoint=?", ("https://fcm.googleapis.com/dueno",)).fetchone(), "Invitado dio de baja la suscripción del dueño"
mandados = []
mandar_real, webpush._mandar = webpush._mandar, lambda e, p, a, payload: mandados.append(e)
webpush.enviar("Aviso del dueño", "x", None, None, sincrono=True)
assert "https://fcm.googleapis.com/invitado" not in mandados and "https://fcm.googleapis.com/dueno" in mandados, mandados
mandados.clear()
webpush.enviar("Code · algo", "x", None, None, sincrono=True, usuarios=["invitado"])
assert mandados == ["https://fcm.googleapis.com/invitado"], mandados
webpush._mandar = mandar_real
assert pedir("POST", "/api/salir/todo", {}, **SC)[0] == 200
assert pedir("GET", "/api/sesion", cookie=SCH["cookie"])[0] == 401, "salir/todo de Invitado no cerró la suya"
assert pedir("GET", "/api/sesion", cookie=SD["cookie"])[0] == 200, "salir/todo de Invitado cortó al dueño"

# un usuario borrado no entra ni con la sesión ni con la huella
st, r, d = pedir("POST", "/api/login", {"clave": CLAVE_INVITADO}, ip="7.7.7.10")
SC2 = dict(cookie=cookies(r), csrf=d["csrf"])
with canal.db() as c:
    c.execute("DELETE FROM usuarios WHERE nombre='invitado'")
    c.execute("DELETE FROM suscripciones WHERE endpoint LIKE 'https://fcm.googleapis.com/%'")
assert pedir("GET", "/api/sesion", cookie=SC2["cookie"])[0] == 401
assert pedir("POST", "/api/login", {"clave": CLAVE_INVITADO}, ip="7.7.7.11")[0] == 401

# sudo del ! de Code: sin ventana 403 sudo_clave; clave mala 401; clave buena abre 10 min; dev/sandbox no la piden
_tag, _code0, vistos = app_web.tag_terminal, app_web._code, []
app_web.tag_terminal = lambda s: "t"                                  # como si entrara con huella
app_web._code = lambda op, d, alc: vistos.append((op, d.get("modo"))) or {"item": {}}
st, r, d = pedir("POST", "/api/login", {"clave": CLAVE}, ip="7.7.8.1")
SD = dict(cookie=cookies(r), csrf=d["csrf"])
assert pedir("POST", "/api/code/ejecutar", {"id": "x", "comando": "id", "modo": "sudo"}, ip="7.7.8.1", **SD)[2]["error"] == "sudo_clave"
assert pedir("POST", "/api/code/ejecutar", {"id": "x", "comando": "id", "modo": "dev"}, ip="7.7.8.1", **SD)[0] == 200
assert pedir("POST", "/api/code/sudo", {"clave": "mala"}, ip="7.7.8.1", **SD)[0] == 401
assert pedir("POST", "/api/code/ejecutar", {"id": "x", "comando": "id", "modo": "sudo"}, ip="7.7.8.1", **SD)[0] == 403
assert pedir("POST", "/api/code/sudo", {"clave": CLAVE}, ip="7.7.8.2", **SD)[2]["minutos"] == 10
assert pedir("POST", "/api/code/ejecutar", {"id": "x", "comando": "id", "modo": "sudo"}, ip="7.7.8.2", **SD)[0] == 200
app_web._sudo_hasta.clear()                                           # ventana vencida (o server reiniciado)
assert pedir("POST", "/api/code/ejecutar", {"id": "x", "comando": "id", "modo": "sudo"}, ip="7.7.8.2", **SD)[0] == 403
assert [v for v in vistos if v[1] == "sudo"] == [("ejecutar", "sudo")], vistos
# archivo de mensajes del dueño (Fase 6F): lo que escribe en la pantalla de Code queda en prompts/; el relevo y el CEO no pasan por esta ruta
import glob as _glob
_carpeta_pr = os.path.join(os.path.dirname(os.path.abspath(pruebas.DB)), "prompts")
_antes = sum(len(open(f, encoding="utf-8").readlines()) for f in _glob.glob(_carpeta_pr + "/*.jsonl"))
app_web._code = lambda op, d, alc: {"item": "u:1"}
assert pedir("POST", "/api/code/mandar", {"id": "ses_t", "texto": "PRUEBA-MANDAR-OWNER hacelo"}, ip="7.7.8.2", **SD)[0] == 200
assert pedir("POST", "/api/code/ejecutar", {"id": "ses_t", "comando": "id", "modo": "dev"}, ip="7.7.8.2", **SD)[0] == 200
_lin = [json.loads(l) for f in _glob.glob(_carpeta_pr + "/*.jsonl") for l in open(f, encoding="utf-8")]
assert len(_lin) == _antes + 1 and _lin[-1]["texto"] == "PRUEBA-MANDAR-OWNER hacelo" and _lin[-1]["origen"] == "app-code" and _lin[-1]["sesion"] == "code:ses_t", _lin[-2:]
app_web.tag_terminal, app_web._code = _tag, _code0

# contador de uso local: anota con la sesión; vista inválida da error; apagado no anota
st, r, d = pedir("POST", "/api/login", {"clave": CLAVE}, ip="7.7.9.1")
SU = dict(cookie=cookies(r), csrf=d["csrf"])
antes = sum(n for _v, _t, n in canal.uso_resumen("2000-01-01T00:00:00"))
assert pedir("POST", "/api/uso", {"vista": "chat", "ms": 4200}, ip="7.7.9.1", **SU)[2] == {"ok": True}
assert sum(n for _v, _t, n in canal.uso_resumen("2000-01-01T00:00:00")) == antes + 1
for malo in ({"vista": "x" * 41, "ms": 5}, {"vista": "a b!", "ms": 5}, {"vista": "chat", "ms": -1}, {"vista": "chat", "ms": 86400001}, {"vista": "chat", "ms": "9"}, {"ms": 5}):
    assert pedir("POST", "/api/uso", malo, ip="7.7.9.1", **SU)[0] == 400, malo
canal.kv_guardar("uso_medir", "0")
assert pedir("POST", "/api/uso", {"vista": "chat", "ms": 100}, ip="7.7.9.1", **SU)[2] == {"ok": True}
assert sum(n for _v, _t, n in canal.uso_resumen("2000-01-01T00:00:00")) == antes + 1
canal.kv_guardar("uso_medir", "1")

# sin PANEL_HASH no arranca
os.environ.pop("PANEL_HASH")
app_web.iniciar(lambda *a, **k: None, lambda *a: None, lambda *a: None)
print("ok app")
