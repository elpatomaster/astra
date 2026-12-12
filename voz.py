"""Módulo omitido en la versión pública (depende de servicios y datos personales del autor). Stub mínimo: la función falta."""
MAX_TEXTO = 0
alerta = None


class SinVoz(Exception):
    pass


def claves():
    return False


def tiempo(*a, **k):
    return None


def trozos(texto):
    return []


def generar(texto, charla=False):
    raise SinVoz("la voz no está en esta versión")


generar_wav = generar_flujo = generar
