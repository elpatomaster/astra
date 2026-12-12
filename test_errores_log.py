"""F3: errores_log (excepciones no atrapadas -> JSONL legible por dev, sin datos del usuario). Corre solo: `python test_errores_log.py`."""
import json
import os
import sqlite3
import sys
import tempfile
import threading
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix="test_errores_"))
os.environ["ERRORES_DIR"] = str(TMP / "errores")
sys.path.insert(0, str(Path(__file__).resolve().parent))
import errores_log

fallas = []


def ok(c, m):
    print(("OK   " if c else "FALLA ") + m)
    if not c:
        fallas.append(m)


def leer():
    out = []
    for f in sorted((TMP / "errores").glob("errores-*.jsonl")):
        out += [json.loads(x) for x in f.read_text(encoding="utf-8").splitlines()]
    return out


# 1. anota clase y pila; el texto de una excepción cualquiera NO se guarda (puede traer datos del usuario)
try:
    {}["texto-secreto-del-dueño"]
except KeyError as e:
    ok(errores_log.registrar("app_web POST /api/chat", e), "registrar devuelve True")
r = leer()[0]
ok(r["tipo"] == "KeyError" and r["origen"] == "app_web POST /api/chat" and r["frames"] and "test_errores_log.py" in r["frames"][-1], "tipo, origen y pila: %r" % r)
ok("texto-secreto" not in json.dumps(r, ensure_ascii=False) and "msg" not in r, "el texto de la excepción no se guarda")
ok(len(r["ts"]) == 19 and "maquina" in r, "ts ISO y máquina")

# 2. de las clases del sistema sí se guarda el mensaje, cortado
try:
    sqlite3.connect(str(TMP / "no" / "existe" / "x.db"))
except sqlite3.Error as e:
    errores_log.registrar("hilo:avisos", e)
ok(leer()[-1]["tipo"] == "OperationalError" and 0 < len(leer()[-1]["msg"]) <= 160, "sqlite: mensaje presente y <= 160")
errores_log.registrar("x", OSError("a" * 500))
ok(len(leer()[-1]["msg"]) == 160, "OSError: mensaje cortado a 160")

# 3. permisos: carpeta 755 y archivo 644 (legible por dev, que no es el dueño)
if os.name != "nt":
    f = next((TMP / "errores").glob("*.jsonl"))
    ok(oct(f.stat().st_mode & 0o777) == "0o644" and oct((TMP / "errores").stat().st_mode & 0o777) == "0o755", "modos 644/755")

# 4. tope de 1 MB: no crece sin límite
errores_log.TOPE_BYTES = 2000
for i in range(60):
    errores_log.registrar("llenar", ValueError("x"))
tam = sum(f.stat().st_size for f in (TMP / "errores").glob("*.jsonl"))
ok(tam <= 2000, "el archivo no pasa el tope (%d bytes)" % tam)
errores_log.TOPE_BYTES = 1024 * 1024

# 5. rotación: los meses viejos (> 6) se borran, los recientes quedan
d = TMP / "errores"
(d / "errores-2020-01.jsonl").write_text("{}\n")
(d / "errores-2099-01.jsonl").write_text("{}\n")
errores_log.registrar("poda", ValueError("x"))
ok(not (d / "errores-2020-01.jsonl").exists() and (d / "errores-2099-01.jsonl").exists(), "poda de meses viejos")
errores_log._podar(str(d), "2026-03")
ok(True, "poda en enero-junio no explota")

# 6. sin excepción en curso: no escribe; carpeta imposible: no rompe
ok(errores_log.registrar("nada") is False, "sin excepción no escribe")
try:
    raise ValueError("x")
except ValueError as e:
    ok(errores_log.registrar("imposible", e, ruta=str(d / "errores-2099-01.jsonl" / "dentro")) is False, "carpeta imposible: False y sin romper")

# 7. ganchos: excepthook y threading.excepthook anotan y siguen el comportamiento previo
vistos = []
ph, pt = sys.excepthook, __import__("threading").excepthook
sys.excepthook = lambda *a: vistos.append("g")
threading.excepthook = lambda a: vistos.append("h")
errores_log.instalar("prueba")
antes = len(leer())   # (los {} de la prueba 5 no cuentan)
try:
    raise RuntimeError("global")
except RuntimeError as e:
    sys.excepthook(type(e), e, e.__traceback__)
t = threading.Thread(target=lambda: 1 / 0, name="hilo-roto")
t.start()
t.join()
sys.excepthook, threading.excepthook = ph, pt
nuevos = [x for x in leer() if x.get("origen", "").startswith("prueba:")]
ok([x["origen"] for x in nuevos] == ["prueba:proceso", "prueba:hilo hilo-roto"] and vistos == ["g", "h"], "ganchos: anotan y encadenan al previo: %r %r" % ([x["origen"] for x in nuevos], vistos))

import shutil
shutil.rmtree(TMP, ignore_errors=True)
print("ERRORES-OK" if not fallas else "ERRORES-FALLA (%d)" % len(fallas))
sys.exit(1 if fallas else 0)
