"""Módulo omitido en la versión pública (depende de servicios y datos personales del autor). Stub mínimo: la función falta."""
MODELO = ""
MAX_AUDIO = 0


class SinDictado(Exception):
    pass


def disponible():
    return False


def transcribir(audio, tipo):
    raise SinDictado("el dictado no está en esta versión")
