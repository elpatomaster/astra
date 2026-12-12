"""confianza_app.py: la escalera de confianza dentro de la app. Foto de solo lectura generada hoy (sin fechas fijas).
    python test_confianza_app.py  ->  CONFIANZA-APP-OK"""
import json
import os
import sys
import tempfile
from datetime import date, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
D = Path(tempfile.mkdtemp())
os.environ["CONFIANZA_REGLAS_APP"] = str(D / "foto.json")
import confianza_app as c


def foto(nivel=1, hace=0, siempre=False, crudo=None):
    txt = crudo if crudo is not None else json.dumps({"version": 1, "generado": (datetime.now() - timedelta(days=hace)).strftime("%Y-%m-%d"),
                                                      "categorias": {"servidor_produccion": {"nivel": nivel, "siempre_dueno": False},
                                                                     "pantalla_produccion": {"nivel": 2, "siempre_dueno": False},
                                                                     "datos_seguridad_plata_terceros": {"nivel": 0, "siempre_dueno": siempre or True}}})
    (D / "foto.json").write_text(txt, encoding="utf-8")


fallas = []


def ok(cond, msg):
    print(("OK   " if cond else "FALLA") + " " + msg)
    if not cond:
        fallas.append(msg)


foto(1)
ok(c.decidir("servidor_produccion")["permitido"], "nivel 1 con foto de hoy: ejecuta sola")
ok(not c.decidir("servidor_produccion", largo=True)["permitido"], "nivel 1: encadenar tareas largas pide nivel 2")
ok(c.decidir("pantalla_produccion", largo=True)["permitido"], "nivel 2: encadena")
ok(not c.decidir("datos_seguridad_plata_terceros")["permitido"], "datos/seguridad/plata/terceros: siempre al dueño")
ok(not c.decidir("inventada")["permitido"] and c.decidir("inventada")["categoria"] == "datos_seguridad_plata_terceros", "categoría desconocida: la más restrictiva")
foto(2)
ok(not c.decidir("datos_seguridad_plata_terceros", largo=True)["permitido"], "aunque la foto subiera todo, lo sensible no se promueve")
foto(nivel=0)
ok(not c.decidir("servidor_produccion")["permitido"], "nivel 0: propone")
foto(1, hace=c.VIDA_MAX)
ok(c.decidir("servidor_produccion")["permitido"], "justo en el límite de vida todavía vale")
foto(1, hace=c.VIDA_MAX + 1)
d = c.decidir("servidor_produccion")
ok(not d["permitido"] and d["nivel"] == 0, "foto vieja: se asume el nivel más bajo")
foto(1, hace=-30)
ok(not c.decidir("servidor_produccion")["permitido"], "foto con fecha del futuro: no vale")
foto(crudo="{no es json")
ok(not c.decidir("servidor_produccion")["permitido"], "foto rota: nivel más bajo")
foto(crudo=json.dumps({"generado": date.today().isoformat(), "categorias": {"servidor_produccion": {"nivel": "x"}}}))
ok(not c.decidir("servidor_produccion")["permitido"], "nivel ilegible: nivel 0")
(D / "foto.json").unlink()
ok(not c.decidir("servidor_produccion")["permitido"] and not c.decidir("pantalla_produccion")["permitido"], "sin foto: todo en nivel 0")
for texto, esperado in (("Revisá los logs y hacé un resumen", "servidor_produccion"), ("avisame a las 9 que estudie", "servidor_produccion"),
                        ("página borrador de la tienda", "servidor_produccion"), ("comprobá que anden los tests", "servidor_produccion"),
                        ("Borrá los respaldos viejos", c.RESTRICTIVA), ("Pagá la cuenta de la luz", c.RESTRICTIVA),
                        ("Mandá un mensaje a Laura", c.RESTRICTIVA), ("Desplegá a producción", c.RESTRICTIVA), ("Editá el .env", c.RESTRICTIVA),
                        ("rotá la clave del servidor", c.RESTRICTIVA)):
    ok(c.categoria_de_texto(texto) == esperado, "categoría de «%s»: %s" % (texto, c.categoria_de_texto(texto)))
# la foto real del repo la genera confianza.py exportar: tiene el formato que se lee acá
os.environ.pop("CONFIANZA_REGLAS_APP")
real = json.loads((Path(__file__).resolve().parent / "confianza_reglas.json").read_text(encoding="utf-8"))
ok(real["version"] == 1 and real["categorias"]["datos_seguridad_plata_terceros"]["siempre_dueno"] is True and date.fromisoformat(real["generado"]), "confianza_reglas.json del repo: formato válido")
print("CONFIANZA-APP-OK" if not fallas else "CONFIANZA-APP-FALLA (%d)" % len(fallas))
sys.exit(1 if fallas else 0)
