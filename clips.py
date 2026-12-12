"""Módulo omitido en la versión pública (depende de servicios y datos personales del autor). Stub mínimo: la función falta."""
from datetime import timedelta, timezone
from pathlib import Path

AR = timezone(timedelta(hours=-3))
HORAS = (9, 13, 18)
BASE = Path("/nonexistent/astra-clips")
PUBLICADOS = BASE / "publicados"


def campanas():
    return []


def pendientes():
    return []


def usuario_ig(cuenta):
    return ""


def plataforma_server():
    return 0, {}


def plataforma_de(nombre):
    return {}


def credenciales(carpeta):
    return None, None


def ajustar(carpeta, **kw):
    return None


def pulsar(clip_id, decir):
    return "las campañas de clips no están en esta versión"


def marcar_plataforma(clip_id):
    return "no disponible en esta versión"


def _estado():
    return {}


def _guardar(**kw):
    return None
