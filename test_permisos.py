"""Permisos por ruta: cada ruta de RUTAS tiene su clasificación en app_web.PERMISOS_RUTA, y la efectiva es la de antes del cambio
(4.5, test_permisos_antes.json: sacada de las listas RUTAS_AGENTE/CODE/VISION previas, ruta por ruta)."""
import json
import os
import tempfile
from pathlib import Path

base = Path(tempfile.mkdtemp())
os.environ.update(DB_PATH=str(base / "t.db"), CLIPS_COLA=str(base / "cola"), AGENTE_TOKEN="tok", APP_DOMINIO="astra.test",
                  APP_ORIGEN="https://astra.test", APP_DIR=str(Path(__file__).resolve().parent / "app"))
import app_web

antes = json.loads((Path(__file__).resolve().parent / "test_permisos_antes.json").read_text(encoding="utf-8"))
rutas = {"%s %s" % k for k in app_web.RUTAS}

sin = sorted("%s %s" % k for k in app_web.RUTAS if k not in app_web.PERMISOS_RUTA)
assert not sin, "rutas sin clasificar en PERMISOS_RUTA: %s" % sin
sobran = sorted("%s %s" % k for k in app_web.PERMISOS_RUTA if k not in app_web.RUTAS)
assert not sobran, "PERMISOS_RUTA clasifica rutas que no existen: %s" % sobran
for k, p in app_web.PERMISOS_RUTA.items():
    assert isinstance(p, str) and set(p) <= set("acv") and len(set(p)) == len(p), (k, p)

assert rutas == set(antes), (sorted(rutas ^ set(antes)))
nombres = {"a": "agente", "c": "code", "v": "vision"}
for k in app_web.RUTAS:
    efectiva = sorted(n for n, s in (("agente", app_web.RUTAS_AGENTE), ("code", app_web.RUTAS_CODE), ("vision", app_web.RUTAS_VISION)) if k in s)
    assert efectiva == antes["%s %s" % k], (k, efectiva, antes["%s %s" % k])
    assert efectiva == sorted(nombres[c] for c in app_web.PERMISOS_RUTA[k]), k
print("ok permisos (%d rutas)" % len(rutas))
