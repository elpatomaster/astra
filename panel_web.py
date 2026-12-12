"""Contrasena de la app (PANEL_HASH), bloqueo por intentos fallidos y las acciones de PCs/clips que usa app_web. Solo stdlib.

Generar el hash:  python3 panel_web.py
Formato de PANEL_HASH: pbkdf2:<vueltas>:<sal hex>:<hash hex>   (con ':' porque systemd no toca los ':' del EnvironmentFile)
"""
import getpass
import hashlib
import hmac
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone

import clips
import pcs

MAX_FALLOS, VENTANA_FALLOS, MAX_FALLOS_TOTAL = 5, 900, 20   # por IP / en total, dentro de VENTANA_FALLOS segundos
_fallos = {}     # ip -> [instantes]
_fallos_total = []
_decir = lambda *a, **k: None   # noqa: E731
AR = timezone(timedelta(hours=-3))


def hacer_hash(clave, vueltas=600_000):
    sal = os.urandom(16)
    return f"pbkdf2:{vueltas}:{sal.hex()}:{hashlib.pbkdf2_hmac('sha256', clave.encode(), sal, vueltas).hex()}"


def verificar(clave, guardado):
    try:
        _, vueltas, sal, h = guardado.split(":")
        calc = hashlib.pbkdf2_hmac("sha256", clave.encode(), bytes.fromhex(sal), int(vueltas)).hex()
    except ValueError:
        return False
    return hmac.compare_digest(calc, h)


def _bloqueado(ip):
    ahora = time.time()
    _fallos_total[:] = [t for t in _fallos_total if ahora - t < VENTANA_FALLOS]
    _fallos[ip] = [t for t in _fallos.get(ip, []) if ahora - t < VENTANA_FALLOS]
    return len(_fallos[ip]) >= MAX_FALLOS or len(_fallos_total) >= MAX_FALLOS_TOTAL


def nombre_clip(carpeta):
    """'20261011-120000-CampanaC-14_-_I_m_going' -> 'CampanaC · 14 - I m going'"""
    campana, _, resto = carpeta[16:].partition("-")
    return f"{campana} · {resto.replace('_-_', ' - ').replace('_', ' ')}"[:90]


def proxima_oferta():
    ahora = datetime.now(AR)
    for h in clips.HORAS:
        if ahora.hour < h:
            return f"hoy {h}:00"
    return f"mañana {clips.HORAS[0]}:00"


def ejecutar(accion, arg):
    if accion == "prender":
        return pcs.prender(arg)
    if accion in ("apagar", "suspender"):
        return pcs.ordenar(arg, accion)
    if accion == "hacer_clips":
        return pcs.hacer_clips(carpetas=[arg] if arg else None)
    m = re.fullmatch(r"([A-Za-z0-9_-]+):([01])", arg) if accion == "autopiloto" else None
    if m:
        clips.ajustar(m.group(1), automatica=m.group(2) == "1")
        return f"Autopiloto de {m.group(1)} {'encendido' if m.group(2) == '1' else 'apagado'}."
    if accion == "publicar" and re.fullmatch(r"\d{8}-\d{6}", arg):
        r = clips.pulsar(arg, _decir)
        return "Publicando: te aviso con los links." if r == "ok" else f"No publico: {r}"
    if accion == "plataforma" and re.fullmatch(r"\d{8}-\d{6}", arg):
        return clips.marcar_plataforma(arg)
    return "Acción desconocida."


if __name__ == "__main__":
    a, b = getpass.getpass("Contraseña del panel: "), getpass.getpass("Repetila: ")
    if a != b or len(a) < 10:
        sys.exit("No coinciden o tiene menos de 10 caracteres.")
    print("PANEL_HASH=" + hacer_hash(a))
