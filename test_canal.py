import os
import tempfile
import threading
import time

base = tempfile.mkdtemp()
os.environ["DB_PATH"] = os.path.join(base, "t.db")   # antes de importar
import canal

# mensajes: orden, cid duplicado, paginado
m1, nuevo = canal.mensaje_nuevo("yo", "hola", cid="a1")
assert nuevo and m1["rol"] == "yo" and m1["cid"] == "a1"
m1b, nuevo = canal.mensaje_nuevo("yo", "hola", cid="a1")
assert not nuevo and m1b["id"] == m1["id"]
for i in range(5):
    canal.mensaje_nuevo("astra", f"m{i}")
msgs, hay_mas = canal.historial_msgs(limite=3)
assert [m["texto"] for m in msgs] == ["m2", "m3", "m4"] and hay_mas
msgs, hay_mas = canal.historial_msgs(antes=msgs[0]["id"], limite=10)
assert [m["texto"] for m in msgs] == ["hola", "m0", "m1"] and not hay_mas

# avisar: mensaje + aviso + push; sin aviso no hay push
salidas = []
canal.push = lambda *a: salidas.append(("push", a))
m = canal.avisar("Clip listo\nsegunda linea", botones=[{"id": "pub:1", "texto": "Publicar ahora", "estilo": "primario"}], titulo="Clip")
assert [s[0] for s in salidas] == ["push"] and salidas[0][1][2] == m["id"]
lista, sin_leer = canal.avisos()
assert sin_leer == 1 and lista[0]["titulo"] == "Clip" and lista[0]["mensaje"] == m["id"]
salidas.clear()
canal.avisar("respuesta del chat", aviso=False)
assert salidas == [] and canal.avisos()[1] == 1
assert canal.marcar_leidos(ids=[lista[0]["id"]]) == 0

# botones: se buscan por id y se resuelven
assert canal.mensaje_con_botones("pub:1")["id"] == m["id"]
r = canal.actualizar(m["id"], botones=[], resultado={"texto": "Publicando", "estado": "pendiente"})
assert r["botones"] == [] and r["resultado"]["estado"] == "pendiente" and canal.mensaje_con_botones("pub:1") is None

# eventos: long-poll devuelve apenas hay uno; vacio al vencer; cursor viejo o futuro = desfasado
cur = canal.ultimo_evento()
t0 = time.time()
assert canal.eventos(cur, espera=1) == (cur, []) and time.time() - t0 >= 0.9
threading.Timer(0.3, lambda: canal.mensaje_nuevo("astra", "tarde")).start()
t0 = time.time()
ultimo, evs = canal.eventos(cur, espera=10)
assert time.time() - t0 < 3 and evs[0]["tipo"] == "mensaje" and evs[0]["mensaje"]["texto"] == "tarde" and ultimo > cur
try:
    canal.eventos(ultimo + 50, espera=0)
    raise AssertionError("tenia que ser desfasado")
except canal.Desfasado:
    pass
canal.kv_guardar("evento_piso", ultimo)
try:
    canal.eventos(ultimo - 1, espera=0)
    raise AssertionError("tenia que ser desfasado")
except canal.Desfasado:
    pass

# archivos: sobreviven a que el original se borre
orig = os.path.join(base, "clip.mp4")
open(orig, "wb").write(b"video")
i = canal.archivo_guardar(orig, "clip.mp4", "video/mp4")
os.remove(orig)
assert open(canal.archivo(i)["ruta"], "rb").read() == b"video"
assert open(canal.archivo(canal.archivo_guardar(b"jpg", "c.jpg", "image/jpeg"))["ruta"], "rb").read() == b"jpg"

# hilos: dos chats por dia, cada uno con sus mensajes y sus dias
assert m1["hilo"] == "dia"
a, _ = canal.mensaje_nuevo("yo", "en plata", hilo="plata")
assert a["hilo"] == "plata" and canal.mensaje_por_id(a["id"])["hilo"] == "plata"
assert [m["texto"] for m in canal.historial_msgs(limite=100, hilo="plata")[0]] == ["en plata"]
assert "en plata" not in [m["texto"] for m in canal.historial_msgs(limite=100)[0]]
assert canal.dias_con_mensajes(hilo="plata") == [a["ts"][:10]]
assert canal.avisar("clip", aviso=False, hilo="plata")["hilo"] == "plata"

# pila de vaciados: cada vaciado sube el piso, cada recuperar baja al anterior
hoy = canal.ahora()[:10]
assert canal.vaciados(hoy, "dia") == 0 and canal.vaciado_piso(hoy, "dia") is None
u1 = canal.ultimo_mensaje()
canal.vaciados_push("dia", {"dia": hoy, "desde": u1, "sesion": "ses_1", "charla": None})
canal.mensaje_nuevo("yo", "despues del primero")
u2 = canal.ultimo_mensaje()
canal.vaciados_push("dia", {"dia": hoy, "desde": u2, "sesion": "ses_2", "charla": None})
assert canal.vaciados(hoy, "dia") == 2 and canal.vaciado_piso(hoy, "dia") == u2
assert canal.historial_msgs(limite=100, dia=hoy)[0] == [] and canal.vaciados(hoy, "plata") == 0
assert canal.vaciados_pop("dia")["sesion"] == "ses_2" and canal.vaciado_piso(hoy, "dia") == u1
assert [m["texto"] for m in canal.historial_msgs(limite=100, dia=hoy)[0]] == ["despues del primero"]
assert canal.vaciados_pop("dia")["sesion"] == "ses_1" and canal.vaciado_piso(hoy, "dia") is None
assert canal.vaciados_pop("dia") is None
# el vaciado unico de antes (la clave kv "vaciado") se migra a la pila del hilo dia
canal.kv_guardar("vaciado", {"dia": hoy, "desde": u1, "charla": {"historial": [], "hechos": [], "pend": None}})
assert canal.vaciados(hoy, "dia") == 1 and canal.vaciado_piso(hoy, "dia") == u1 and canal.kv_leer("vaciado") is None
assert canal.vaciados_pop("dia")["desde"] == u1

# voz previa: cada mensaje de Astra con texto la pide en un hilo (sin texto, no)
pedidos = []
canal.voz = pedidos.append
canal.avisar("Hola. Segunda frase.", aviso=False)
canal.avisar("", aviso=False)
time.sleep(0.2)
assert pedidos == ["Hola. Segunda frase."], pedidos
canal.voz = None

# kv
canal.kv_guardar("h", [{"role": "user"}])
assert canal.kv_leer("h") == [{"role": "user"}] and canal.kv_leer("nada", 7) == 7
# uso local: anotar y resumir
canal.uso_anotar("dueno", "chat", 5000)
canal.uso_anotar("dueno", "chat", 2500)
canal.uso_anotar("dueno", "avisos", 1000)
res = {v: (t, n) for v, t, n in canal.uso_resumen("2000-01-01T00:00:00")}
assert res == {"chat": (7500, 2), "avisos": (1000, 1)}, res
assert canal.uso_resumen("2999-01-01T00:00:00") == []
# archivo de mensajes del dueño (Fase 6F): solo lo que escribe él ("yo"), una línea por mensaje, claves enmascaradas, sin romper el chat
import glob
import json
carpeta_pr = os.path.join(base, "prompts")
def lineas_pr():
    return [json.loads(l) for f in sorted(glob.glob(carpeta_pr + "/*.jsonl")) for l in open(f, encoding="utf-8")]
n0 = len(lineas_pr())
canal.mensaje_nuevo("astra", "respuesta de Astra, no se archiva")
canal.mensaje_nuevo("yo", "")                                   # foto sin texto: no se archiva
canal.mensaje_nuevo("yo", "PRUEBA-ARCHIVO hacé esto con sk-abcdefghijklmnopqrstuvwxyz123456", cid="pr1", hilo="plata")
canal.mensaje_nuevo("yo", "PRUEBA-ARCHIVO hacé esto con sk-abcdefghijklmnopqrstuvwxyz123456", cid="pr1", hilo="plata")   # reintento de red: no duplica
L = lineas_pr()[n0:]
assert len(L) == 1, L
assert L[0]["origen"] == "app-chat" and L[0]["sesion"] == "chat:plata" and L[0]["captura"] == "vivo" and L[0]["maquina"] == "servidor", L[0]
assert "[CLAVE]" in L[0]["texto"] and "sk-abc" not in L[0]["texto"] and len(L[0]["sha"]) == 16 and "T" in L[0]["ts"], L[0]
assert os.path.basename(glob.glob(carpeta_pr + "/*.jsonl")[0]).startswith("servidor-app-vivo-")
canal.prompts_guardar("x" * 3100, "app-code", "code:s1", "astra-code")
assert lineas_pr()[-1].get("pegado") is True and lineas_pr()[-1]["origen"] == "app-code"
canal.prompts_guardar("   ", "app-code", "code:s1", "p")
canal.prompts_guardar(None, "app-code", "code:s1", "p")
assert len(lineas_pr()) == n0 + 2
_mk = os.makedirs
os.makedirs = lambda *a, **k: (_ for _ in ()).throw(OSError("disco lleno"))
try:
    canal.prompts_guardar("no tiene que romper", "app-chat", "chat:dia", "p")        # una falla de disco no tumba el chat
    m, nuevo = canal.mensaje_nuevo("yo", "sigue andando aunque falle el archivo")
    assert nuevo and m["texto"].startswith("sigue andando")
finally:
    os.makedirs = _mk
# canal.db: esquema una vez por proceso, WAL y sin "database is locked" con escritor + lectores concurrentes
import sqlite3
antes = canal.esquemas_creados
for _ in range(20):
    canal.kv_leer("x")
assert canal.esquemas_creados == antes, "el esquema se creo de nuevo en conexiones posteriores"
with canal.db() as c:
    assert c.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
    assert c.execute("PRAGMA busy_timeout").fetchone()[0] >= 5000
    assert c.execute("SELECT COUNT(*) FROM sqlite_master WHERE name IN ('mensajes','avisos','eventos','kv','sesiones')").fetchone()[0] == 5
errores = []
def _escribe():
    try:
        for i in range(150):
            canal.kv_guardar(f"w{i % 5}", i)
            canal.mensaje_nuevo("astra", f"conc{i}")
    except Exception as e:
        errores.append(("escritor", repr(e)))
def _lee():
    try:
        for _ in range(300):
            canal.kv_leer("w0")
            canal.historial_msgs(limite=5)
    except Exception as e:
        errores.append(("lector", repr(e)))
hilos = [threading.Thread(target=_escribe)] + [threading.Thread(target=_lee) for _ in range(3)]
# lector con transaccion de lectura abierta mientras el escritor escribe (en WAL no bloquea)
lector_abierto = canal.db()
lector_abierto.execute("BEGIN")
lector_abierto.execute("SELECT COUNT(*) FROM mensajes").fetchone()
for h in hilos:
    h.start()
for h in hilos:
    h.join(60)
lector_abierto.close()
assert not errores, errores
assert canal.esquemas_creados == antes
print("ok canal")
