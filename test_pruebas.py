import os
import tempfile
from datetime import date, datetime

os.environ.update(AGENTE_TOKEN="x", DB_PATH=os.path.join(tempfile.mkdtemp(), "t.db"))  # antes de importar pruebas: lee DB_PATH al importarse
from pruebas import vencidos

f = date(2026, 10, 15)
assert vencidos(f, 0, datetime(2026, 10, 8, 18, 59)) == 0
assert vencidos(f, 0, datetime(2026, 10, 8, 19, 0)) == 1
assert vencidos(f, 1, datetime(2026, 10, 8, 20, 0)) == 0  # ya enviado
assert vencidos(f, 0, datetime(2026, 10, 14, 19, 0)) == 1 | 2  # bot caído: manda los dos
assert vencidos(f, 1 | 2, datetime(2026, 10, 15, 7, 0)) == 4
assert vencidos(f, 7, datetime(2026, 10, 15, 23, 0)) == 0
print("ok")

from pruebas import agregar_recordatorio, recordatorios_pendientes

agregar_recordatorio("agua", datetime(2026, 10, 2, 18, 0))
assert recordatorios_pendientes(datetime(2026, 10, 2, 17, 59)) == []
assert recordatorios_pendientes(datetime(2026, 10, 2, 18, 0)) == ["agua"]
assert recordatorios_pendientes(datetime(2026, 10, 2, 19, 0)) == []  # no se repite
from pruebas import borrar_recordatorio, recordatorios_activos

agregar_recordatorio("dientes", datetime(2026, 10, 3, 10, 0), diario=True)
assert recordatorios_pendientes(datetime(2026, 10, 3, 10, 0)) == ["dientes"]
assert recordatorios_pendientes(datetime(2026, 10, 3, 11, 0)) == []  # ya se movió a mañana
assert recordatorios_pendientes(datetime(2026, 10, 7, 12, 0)) == ["dientes"]  # server caído: uno solo
assert recordatorios_activos()[0][2:4] == (datetime(2026, 10, 8, 10, 0), True)  # [4] es la regla
borrar_recordatorio(recordatorios_activos()[0][0])
assert recordatorios_activos() == []
from pruebas import despertar

assert despertar(datetime(2026, 10, 4, 7, 0), 10, "x")
assert not despertar(datetime(2026, 10, 4, 7, 30), 10, "x")  # una vez por día
assert recordatorios_pendientes(datetime(2026, 10, 4, 7, 9)) == []
assert recordatorios_pendientes(datetime(2026, 10, 4, 7, 10)) == ["x"]
assert despertar(datetime(2026, 10, 5, 7, 0), 10, "x")  # mañana sí
print("ok recordatorios")

