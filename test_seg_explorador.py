"""Revisión de seguridad (2026-11-14) C1 y C3: el explorador de archivos. Vision no baja nada; subir y bajar piden la huella (sesión de terminal)."""
import os
import tempfile
from pathlib import Path

base = Path(tempfile.mkdtemp())
os.environ.update(DB_PATH=str(base / "t.db"), CLIPS_COLA=str(base / "cola"), AGENTE_TOKEN="tok", APP_DOMINIO="astra.test",
                  APP_ORIGEN="https://astra.test", APP_DIR=str(Path(__file__).resolve().parent / "app"))   # antes de importar
import app_web


class H:
    headers = {"Content-Length": "10", "Content-Type": "multipart/form-data; boundary=x"}


def codigo(f, *a):
    try:
        f(*a)
    except app_web.Error as e:
        return e.codigo if hasattr(e, "codigo") else e.args[0]
    return None


assert ("GET", "/api/code/fs_bajar") not in app_web.RUTAS_VISION, "vision no puede llegar a fs_bajar (doble candado)"
vision = {"usuario": "v", "alcance": {"permiso": "vision"}}
assert codigo(app_web.r_fs_bajar, H(), vision, {"ruta": ["/x"]}, "/api/code/fs_bajar") == 403, "vision: 403 al bajar"
sin_huella = {"usuario": "dueno", "alcance": {"permiso": "todo"}, "credencial": None}
assert codigo(app_web.r_fs_subir, H(), sin_huella, {}, "/api/code/fs_subir") == 403, "subir sin huella: 403"
assert codigo(app_web.r_fs_bajar, H(), sin_huella, {"ruta": ["/x"]}, "/api/code/fs_bajar") == 403, "bajar sin huella: 403"
assert codigo(app_web.r_code_adjuntar, H(), sin_huella, {}, "/api/code/adjuntar") == 403, "adjuntar sin huella: 403"
# adjuntar con huella: el multipart llega al puente como base64 y vuelve su ruta
import io
cuerpo = (b'--x\r\nContent-Disposition: form-data; name="id"\r\n\r\nSES\r\n--x\r\nContent-Disposition: form-data; name="archivo"; filename="a b.zip"\r\n'
          b'Content-Type: application/zip\r\n\r\nPK123\r\n--x--\r\n')
class HM:
    headers = {"Content-Length": str(len(cuerpo)), "Content-Type": "multipart/form-data; boundary=x"}
    rfile = io.BytesIO(cuerpo)
    salida = None
    def _json(self, o): self.salida = o
llamado = {}
app_web._exigir_terminal = lambda s: None
app_web._code = lambda op, d, al=None: llamado.update(op=op, d=d) or {"ruta": "/r/a b.zip", "nombre": d["nombre"], "tam": 5}
hm = HM(); app_web.r_code_adjuntar(hm, sin_huella, {}, "/api/code/adjuntar")
import base64
assert llamado["op"] == "adjuntar" and llamado["d"]["id"] == "SES" and llamado["d"]["nombre"] == "a b.zip" and base64.b64decode(llamado["d"]["datos"]) == b"PK123", llamado
assert hm.salida["ruta"] == "/r/a b.zip"
big = H(); big.headers = {"Content-Length": str(52 * 1024 * 1024 + 1), "Content-Type": "multipart/form-data; boundary=x"}
assert codigo(app_web.r_code_adjuntar, big, sin_huella, {}, "/api/code/adjuntar") == 400, "más de 50 MB: 400"
print("SEG-EXPLORADOR-OK")
