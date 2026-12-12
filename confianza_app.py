"""Escalera de confianza dentro de la app (solo lectura, stdlib).

La escalera vive fuera del repo (confianza.py), que el servicio de la app (usuario asistente) no lee. Cada deploy deja al lado de este
archivo una foto, `confianza_reglas.json` (la genera `confianza.py exportar`): categoría -> nivel actual y si pasa siempre por el dueño.
Acá solo se lee. Regla de seguridad: si la foto falta, está rota o tiene más de VIDA_MAX días, TODA categoría se trata como nivel 0
(propone, el dueño decide), y la categoría de datos / seguridad / plata / terceros pasa SIEMPRE por el dueño, diga lo que diga la foto.

    decidir(categoria, largo=False) -> {"permitido": bool, "nivel": int, "categoria": str, "razon": str}
    categoria_de_texto(texto)       -> "datos_seguridad_plata_terceros" si el pedido toca algo sensible; si no, "servidor_produccion"
"""
import json
import os
import re
from datetime import date
from pathlib import Path

RESTRICTIVA = "datos_seguridad_plata_terceros"
VIDA_MAX = 14   # días: más viejo que esto, la foto no vale (los deploys la renuevan; sin deploys en 2 semanas, el dueño decide)

SENSIBLE = re.compile(
    r"\b(borr(ar|á|a|e|es|ame|en)|elimin(ar|á|a|e|es)|vaci(ar|á|a|e)|drop|truncate|migr(ar|á|a|e)|contrase\w+|clave|claves|password|token|tokens|"
    r"secret\w*|credencial\w*|permisos?|pag(ar|á|o|os|ue|ues)|transfer(ir|í|encia\w*)|compr(ar|á|e)|cobr(ar|á|o)|reembols\w+|factur(ar|á|a)|"
    r"(mand(ar|á|ale)|envi(ar|á|ale)|escrib(ir|í|ile)) (un |el |le |les )?(mail|correo|mensaje|whatsapp)\w*|push --force|reset --hard|review_ok|"
    r"despleg(ar|á|ue)|deploy|producci(ó|o)n)\b|\.env\b", re.I)


def ruta():
    return Path(os.environ.get("CONFIANZA_REGLAS_APP") or Path(__file__).with_name("confianza_reglas.json"))


def _foto(hoy=None):
    """La foto, o None si falta / está rota / es vieja."""
    hoy = hoy or date.today()
    try:
        d = json.loads(ruta().read_text(encoding="utf-8"))
        edad = (hoy - date.fromisoformat(str(d["generado"]))).days
        cats = d["categorias"]
    except (OSError, ValueError, KeyError, TypeError):
        return None
    if not isinstance(cats, dict) or edad > VIDA_MAX or edad < -1:
        return None
    return d


def categoria_de_texto(texto):
    return RESTRICTIVA if SENSIBLE.search(str(texto or "")) else "servidor_produccion"


def decidir(categoria, largo=False, hoy=None):
    """¿Puede correr sola? Nivel 1 alcanza para ejecutar; hace falta nivel 2 para encadenar entregas largas."""
    foto = _foto(hoy)
    cats = (foto or {}).get("categorias", {})
    cat = categoria if categoria in cats else RESTRICTIVA
    fila = cats.get(cat) or {}
    if cat == RESTRICTIVA or fila.get("siempre_dueno"):
        return {"permitido": False, "nivel": 0, "categoria": cat, "razon": "datos, seguridad, plata o terceros: pasa siempre por el dueño"}
    if foto is None:
        return {"permitido": False, "nivel": 0, "categoria": cat,
                "razon": "no hay una foto vigente de la escalera de confianza: se asume el nivel más bajo (propone, el dueño decide)"}
    try:
        niv = int(fila.get("nivel", 0))
    except (TypeError, ValueError):
        niv = 0
    necesario = 2 if largo else 1
    ok = niv >= necesario
    return {"permitido": ok, "nivel": niv, "categoria": cat,
            "razon": "nivel %d" % niv if ok else "nivel %d: para %s hace falta el nivel %d, lo decide el dueño" % (niv, "encadenar tareas largas" if largo else "ejecutar sola", necesario)}
