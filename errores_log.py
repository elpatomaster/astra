"""Errores legibles por `dev` (Fase 13, F3): el journal del servicio `asistente` no lo puede leer el usuario dev, así que las excepciones
no atrapadas (y los 500 de la app) se anotan en <carpeta de la base>/errores/errores-AAAA-MM.jsonl, mismo criterio que canal.prompts_guardar
(carpeta 755, archivos 644). Una línea JSON por error: {"ts","maquina","origen","tipo","frames":["archivo.py:123 funcion"],"msg"?}.

PRIVACIDAD: nunca se guarda el cuerpo de un pedido, ni la query, ni el texto de la excepción (puede traer datos del usuario). Solo la clase,
la pila (archivo:línea función) y, para clases del sistema (OSError, sqlite3, timeouts), el mensaje cortado a 160 caracteres.
Rotación: un archivo por mes; pasado 1 MB deja de escribir en ese archivo (anota una vez "tope") y los de más de 6 meses se borran.
Nunca rompe el flujo: cualquier falla al escribir se traga. Lo puede leer cualquier herramienta externa y lo cuenta
app_dev/deploy_guard.py (errores nuevos tras un deploy). Solo stdlib."""
import json
import os
import sqlite3
import subprocess
import sys
import threading
import time
import traceback

TOPE_BYTES = 1024 * 1024
MESES_VIDA = 6
_lock = threading.Lock()
_MSG_OK = (OSError, sqlite3.Error, subprocess.TimeoutExpired, TimeoutError)


def carpeta():
    d = os.environ.get("ERRORES_DIR")
    if d:
        return d
    import pruebas      # la base vive en /var/lib/asistente (server) o en la carpeta de la PC
    return os.path.join(os.path.dirname(os.path.abspath(pruebas.DB)), "errores")


def _frames(tb, n=12):
    out = []
    for f in traceback.extract_tb(tb)[-n:]:
        out.append("%s:%d %s" % (os.path.basename(f.filename), f.lineno, f.name))
    return out


def registrar(origen, exc=None, ruta=None):
    """Anota la excepción `exc` (o la que se está manejando). `origen`: quién la vio ("app_web GET /api/x", "hilo:avisos"). Devuelve True si escribió."""
    try:
        if exc is None:
            exc = sys.exc_info()[1]
        if exc is None:
            return False
        ts = time.strftime("%Y-%m-%dT%H:%M:%S")
        r = {"ts": ts, "maquina": os.environ.get("ROL") or (os.uname().nodename if hasattr(os, "uname") else ""),
             "origen": str(origen)[:120], "tipo": exc.__class__.__name__, "frames": _frames(exc.__traceback__)}
        if isinstance(exc, _MSG_OK):
            r["msg"] = str(exc)[:160]
        linea = (json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
        d = ruta or carpeta()
        with _lock:
            os.makedirs(d, mode=0o755, exist_ok=True)
            f = os.path.join(d, "errores-%s.jsonl" % ts[:7])
            if os.path.exists(f) and os.path.getsize(f) + len(linea) > TOPE_BYTES:
                return False
            fd = os.open(f, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o644)
            try:
                os.write(fd, linea)
            finally:
                os.close(fd)
            _podar(d, ts[:7])
        return True
    except Exception:  # noqa: BLE001  anotar un error no puede ser otro error
        return False


def _podar(d, mes_actual):
    try:
        i = int(mes_actual[:4]) * 12 + int(mes_actual[5:7]) - 1 - MESES_VIDA
        corte = "errores-%04d-%02d.jsonl" % (i // 12, i % 12 + 1)
        for n in os.listdir(d):
            if n.startswith("errores-") and n.endswith(".jsonl") and n < corte:
                os.remove(os.path.join(d, n))
    except (OSError, ValueError):
        pass


def instalar(nombre):
    """Engancha sys.excepthook y threading.excepthook (excepciones que nadie atrapó) para este proceso; deja el comportamiento por defecto."""
    previo, previo_h = sys.excepthook, threading.excepthook

    def global_(tipo, valor, tb):
        if valor is not None and not isinstance(valor, KeyboardInterrupt):
            registrar("%s:proceso" % nombre, valor)
        previo(tipo, valor, tb)

    def hilo(args):
        if args.exc_value is not None and not isinstance(args.exc_value, SystemExit):
            registrar("%s:hilo %s" % (nombre, getattr(args.thread, "name", "?")), args.exc_value)
        previo_h(args)
    sys.excepthook, threading.excepthook = global_, hilo
