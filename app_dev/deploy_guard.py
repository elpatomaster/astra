#!/usr/bin/env python3
"""Guardia del deploy de Astra: snapshot de los .py a pisar, verificación de lo desplegado y vuelta atrás.

Solo stdlib. La lógica (clase Guardia) está separada del transporte (Ejecutor): en producción el ejecutor habla
por ssh con el server; en los tests (test_deploy_guard.py) es una carpeta temporal que simula /opt/asistente.

Subcomandos (los llama el script de despliegue (no incluido en esta versión); una línea por paso, `OK ...` o `FALLA ...`; rc != 0 si algo falló):
  snapshot [--servicios a,b] [--local DIR] <.py...>
        guarda en /opt/asistente/py.prev/ la copia previa de cada .py a pisar y MANIFIESTO.json (nombres, hash sin CR,
        servicios a reiniciar, versión de sw.js servida y hora de inicio). Vacía py.prev antes: una sola vuelta atrás.
  verificar [--version astra-vN] [--archivos "a.py b.py"] [--servicios a,b] [--local DIR]
        hashes sin CR de TODO lo desplegado (--archivos + los del manifiesto + app/ salvo AGENTS.md) entre el árbol
        local y /opt/asistente; `systemctl is-active` de los servicios; humo contra http://127.0.0.1:8768 (`/` 200,
        `/sw.js` con la versión esperada, `/manifest.json` 200 y `/api/sesion` sin sesión = 401: no hay GET de API
        público de solo lectura, esa ruta prueba que el despachador y la base responden); errores nuevos en
        /var/lib/asistente/errores/errores-AAAA-MM.jsonl (líneas JSON con ts) posteriores al inicio del deploy. Si
        la carpeta no existe: "sin fuente de errores", sin fallar.
  revertir [--espera N] [--local DIR]
        restaura los .py de py.prev (los que no existían se borran), chmod a+r,o-w, reinicia los mismos servicios,
        espera y verifica contra el manifiesto (hashes previos, servicios, humo, errores desde la vuelta). rc != 0 si
        la vuelta no verifica. La app/ la restaura el script de despliegue (app.prev) ANTES de llamar a revertir.
  registrar --version V --cambiados "a b" --resultado ok|revertido|revertido_falló [--causa TXT]
        agrega una línea a ~/.local/state/astra/deploys.jsonl (env DEPLOYS_JSONL lo cambia).

Registro: ~/.local/state/astra/deploys.jsonl, una línea JSON por deploy real (no por --seco ni "sin cambios"):
  {"ts": "AAAA-MM-DDTHH:MM:SS" (hora local de quien despliega, naive), "version": "astra-vNNN",
   "cambiados": ["bot.py", "app/app.js", ...], "resultado": "ok" | "revertido" | "revertido_falló", "causa": "" o texto}
  revertido = falló algo, se restauró y la vuelta verificó; revertido_falló = la vuelta tampoco verificó (mirar a mano).

A mano: en el server, `cp -p /opt/asistente/py.prev/<archivo>.py /opt/asistente/` por cada .py (la lista y los hashes
previos están en py.prev/MANIFIESTO.json), `chmod a+r,o-w /opt/asistente/*.py` y reiniciar el servicio.
"""
import argparse
import datetime
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
from pathlib import Path

HOST = "100.x.y.z"
PUERTO = "22"
RAIZ = "/opt/asistente"
ERRORES = "/var/lib/asistente/errores"
URL = "http://127.0.0.1:8768"
# nombre -> (quién lo maneja, comando de systemctl)
SERVICIOS = {
    "asistente": ("s", "sudo -n systemctl {a} asistente"),
    "code-puente": ("d", "systemctl --user {a} code-puente"),
    "opencode-servicio": ("d", "systemctl --user {a} opencode-servicio"),
}


class Ejecutor:
    """Corre un comando de shell en el server. run(cmd) -> (rc, salida)."""

    def run(self, cmd):
        raise NotImplementedError


class EjecutorSSH(Ejecutor):
    def __init__(self, usuario, host=HOST, puerto=PUERTO, timeout=180):
        self.destino = f"{usuario}@{host}"
        self.puerto = puerto
        self.timeout = timeout

    def run(self, cmd):
        try:
            p = subprocess.run(["ssh", "-p", self.puerto, "-o", "ConnectTimeout=15", self.destino, cmd],
                               capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=self.timeout)
        except subprocess.TimeoutExpired:
            return 124, "timeout"
        return p.returncode, (p.stdout or "") + (p.stderr or "")


class EjecutorFalso(Ejecutor):
    """Simula el server en una carpeta temporal: /opt/asistente -> base/opt, /var/lib/asistente -> base/var.
    systemctl y curl se simulan con `estado`: {"servicios": {nombre: "active"}, "http": {ruta: (codigo, cuerpo)},
    "reinicios": [nombres], "hook": f(nombre) llamada en cada restart}. Sin `http` para una ruta, sirve el archivo de
    base/opt/app (`/` = index.html) y /api/sesion da 401."""

    def __init__(self, base, estado=None):
        self.base = Path(base)
        self.opt = self.base / "opt"
        self.var = self.base / "var"
        self.estado = estado if estado is not None else {}
        for k, v in (("servicios", {}), ("http", {}), ("reinicios", [])):
            self.estado.setdefault(k, v)

    def _http(self, ruta):
        ruta = ruta.split("?")[0]
        if ruta in self.estado["http"]:
            return self.estado["http"][ruta]
        if ruta == "/api/sesion":
            return 401, '{"error":"sin_sesion"}'
        f = self.opt / "app" / ("index.html" if ruta == "/" else ruta.lstrip("/"))
        if f.is_file():
            return 200, f.read_text(encoding="utf-8", errors="replace")
        return 404, "{}"

    def run(self, cmd):
        if "systemctl" in cmd:
            t = shlex.split(cmd)
            nombre = t[-1]
            if "is-active" in t:
                est = self.estado["servicios"].get(nombre, "inactive")
                return (0 if est == "active" else 3), est + "\n"
            if "restart" in t:
                self.estado["reinicios"].append(nombre)
                self.estado["servicios"][nombre] = "active"
                if self.estado.get("hook"):
                    self.estado["hook"](nombre)
                return 0, ""
        if cmd.lstrip().startswith("curl"):
            m = re.search(r"127\.0\.0\.1:8768(/[^\s'\"]*)", cmd)
            codigo, cuerpo = self._http(m.group(1) if m else "/")
            return 0, (str(codigo) if " -w " in cmd else cuerpo)
        c = cmd.replace(RAIZ, self.opt.as_posix()).replace("/var/lib/asistente", self.var.as_posix())
        p = subprocess.run([shutil.which("bash") or "bash", "-c", c], capture_output=True, text=True,
                           encoding="utf-8", errors="replace")
        return p.returncode, (p.stdout or "") + (p.stderr or "")


def hash_sin_cr(datos):
    import hashlib
    return hashlib.sha256(datos.replace(b"\r", b"")).hexdigest()


class Guardia:
    def __init__(self, exe_s, exe_d, local, raiz=RAIZ, errores=ERRORES, reintentos=5, pausa=2, espera=4):
        self.exe_s, self.exe_d = exe_s, exe_d
        self.local = Path(local)
        self.raiz, self.errores = raiz, errores
        self.reintentos, self.pausa, self.espera = reintentos, pausa, espera
        self.man_ruta = f"{raiz}/py.prev/MANIFIESTO.json"

    # ---------- utilidades ----------
    def _ex(self, svc):
        return self.exe_s if SERVICIOS[svc][0] == "s" else self.exe_d

    def _hash_local(self, nombre):
        f = self.local / nombre
        return hash_sin_cr(f.read_bytes()) if f.is_file() else None

    def _hashes_remotos(self, nombres):
        """{nombre: hash o None si no existe en el server}."""
        if not nombres:
            return {}
        lista = " ".join(shlex.quote(n) for n in nombres)
        cmd = (f"cd {self.raiz} && for f in {lista}; do if [ -f \"$f\" ]; then "
               "echo \"$(tr -d '\\r' < \"$f\" | sha256sum | cut -c1-64)  $f\"; else echo \"FALTA  $f\"; fi; done")
        rc, out = self.exe_s.run(cmd)
        res = {n: None for n in nombres}
        for ln in out.splitlines():
            h, _, n = ln.partition("  ")
            if n in res and h != "FALTA":
                res[n] = h
        return res

    def _archivos_app(self):
        base = self.local / "app"
        if not base.is_dir():
            return []
        return sorted(p.relative_to(self.local).as_posix() for p in base.rglob("*")
                      if p.is_file() and p.name != "AGENTS.md" and "__pycache__" not in p.parts)

    def _ahora_server(self):
        rc, out = self.exe_s.run("date +%s; date +%Y-%m-%dT%H:%M:%S")
        ls = out.split()
        return (int(ls[0]), ls[1]) if rc == 0 and len(ls) >= 2 else (int(time.time()), datetime.datetime.now().isoformat(timespec="seconds"))

    def _version_servida(self):
        rc, out = self.exe_s.run(f"grep -o 'astra-v[0-9]*' {self.raiz}/app/sw.js | head -1")
        return out.strip() if rc == 0 else ""

    def _manifiesto(self):
        rc, out = self.exe_s.run(f"cat {self.man_ruta}")
        if rc != 0:
            return None
        try:
            return json.loads(out)
        except ValueError:
            return None

    def _http(self, ruta):
        """(codigo, cuerpo) con reintentos mientras no conteste (servicio levantando)."""
        cod, cuerpo = "000", ""
        for i in range(self.reintentos):
            rc, out = self.exe_s.run(f"curl -s -m 10 -o /dev/null -w '%{{http_code}}' {URL}{ruta}")
            cod = out.strip()[-3:] if rc == 0 else "000"
            if cod not in ("000", ""):
                break
            if i < self.reintentos - 1:
                time.sleep(self.pausa)
        if cod in ("000", ""):
            return cod, ""
        rc, cuerpo = self.exe_s.run(f"curl -s -m 10 {URL}{ruta}")
        return cod, cuerpo

    # ---------- snapshot ----------
    def snapshot(self, pys, servicios=()):
        res = []
        pys = list(pys)
        rc, _ = self.exe_s.run(f"rm -rf {self.raiz}/py.prev && mkdir -p {self.raiz}/py.prev")
        if rc != 0:
            return [(False, "snapshot: no se pudo crear py.prev")]
        prev = self._hashes_remotos(pys)
        for n in pys:
            if prev[n] is not None:
                rc, _ = self.exe_s.run(f"cp -p {self.raiz}/{shlex.quote(n)} {self.raiz}/py.prev/{shlex.quote(n)}")
                if rc != 0:
                    return [(False, f"snapshot: no se pudo copiar {n}")]
        # lo copiado tiene que dar el mismo hash que el original
        copia = self._hashes_remotos([f"py.prev/{n}" for n in pys if prev[n] is not None])
        for n in pys:
            if prev[n] is not None and copia.get(f"py.prev/{n}") != prev[n]:
                return [(False, f"snapshot: la copia de {n} no coincide")]
        ts, iso = self._ahora_server()
        man = {"inicio_epoch": ts, "inicio_iso": iso, "version_prev": self._version_servida(),
               "servicios": list(servicios),
               "py": [{"nombre": n, "existia": prev[n] is not None, "hash_prev": prev[n]} for n in pys]}
        rc, _ = self.exe_s.run(f"printf '%s' {shlex.quote(json.dumps(man))} > {self.man_ruta}")
        if rc != 0 or self._manifiesto() != man:
            return [(False, "snapshot: no se pudo escribir MANIFIESTO.json")]
        nuevos = sum(1 for n in pys if prev[n] is None)
        if pys:
            res.append((True, f"snapshot: {len(pys) - nuevos} .py copiados a py.prev" + (f", {nuevos} nuevos" if nuevos else "")))
        else:
            res.append((True, "snapshot: sin .py a pisar (solo manifiesto)"))
        res.append((True, f"snapshot: manifiesto con servicios [{','.join(servicios)}] y versión previa {man['version_prev'] or '?'}"))
        return res

    # ---------- verificar ----------
    def _chk_hashes_deploy(self, archivos, man):
        nombres = sorted(set(archivos) | {e["nombre"] for e in (man or {}).get("py", [])} | set(self._archivos_app()))
        nombres = [n for n in nombres if (self.local / n).is_file()]
        rem = self._hashes_remotos(nombres)
        mal = []
        for n in nombres:
            if rem[n] is None:
                mal.append(f"{n} falta en el server")
            elif rem[n] != self._hash_local(n):
                mal.append(f"{n} distinto")
        if mal:
            return (False, "hashes: " + "; ".join(mal[:8]) + (f" (+{len(mal) - 8})" if len(mal) > 8 else ""))
        return (True, f"hashes: {len(nombres)} archivos iguales entre local y {self.raiz}")

    def _chk_hashes_vuelta(self, man):
        py = man.get("py", [])
        rem = self._hashes_remotos([e["nombre"] for e in py])
        mal = []
        for e in py:
            if e["existia"] and rem[e["nombre"]] != e["hash_prev"]:
                mal.append(f"{e['nombre']} no volvió al hash previo")
            if not e["existia"] and rem[e["nombre"]] is not None:
                mal.append(f"{e['nombre']} (nuevo) sigue en el server")
        if mal:
            return (False, "hashes de la vuelta: " + "; ".join(mal))
        return (True, f"hashes de la vuelta: {len(py)} .py como antes del deploy")

    def _chk_servicios(self, servicios):
        res = []
        for s in servicios:
            if s not in SERVICIOS:
                res.append((False, f"servicio {s}: desconocido"))
                continue
            _, cmd = SERVICIOS[s]
            cmd = cmd.replace("sudo -n ", "").format(a="is-active")
            rc, out = self._ex(s).run(cmd)
            est = out.strip().splitlines()[-1] if out.strip() else "?"
            res.append((est == "active", f"servicio {s}: {est}"))
        return res

    def _chk_humo(self, version):
        res = []
        cod, _ = self._http("/")
        res.append((cod == "200", f"humo /: {cod}"))
        cod, cuerpo = self._http("/sw.js")
        v = (re.search(r"astra-v\d+", cuerpo) or [None])[0] if cod == "200" else None
        if cod != "200":
            res.append((False, f"humo /sw.js: {cod}"))
        elif version and v != version:
            res.append((False, f"humo /sw.js: sirve {v} y se esperaba {version}"))
        else:
            res.append((True, f"humo /sw.js: {v}" + (" (la esperada)" if version else "")))
        cod, _ = self._http("/manifest.json")
        res.append((cod == "200", f"humo /manifest.json: {cod}"))
        cod, _ = self._http("/api/sesion")
        res.append((cod == "401", f"humo /api/sesion sin sesión: {cod} (se espera 401: la API y la base responden)"))
        return res

    @staticmethod
    def _posterior(ts, epoch, iso):
        try:
            if isinstance(ts, (int, float)):
                return ts > epoch
            t = datetime.datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
            if t.tzinfo is not None:
                return t.timestamp() > epoch
            return t > datetime.datetime.fromisoformat(iso)
        except (ValueError, TypeError):
            return False

    def _chk_errores(self, epoch, iso):
        rc, _ = self.exe_s.run(f"[ -d {self.errores} ]")
        if rc != 0:
            return (True, "errores: sin fuente de errores (no existe " + self.errores + ")")
        if epoch is None:
            return (True, "errores: sin hora de inicio, no se cuentan")
        meses = {iso[:7], self._ahora_server()[1][:7]}
        nuevos = []
        for m in sorted(meses):
            rc, out = self.exe_s.run(f"cat {self.errores}/errores-{m}.jsonl 2>/dev/null")
            for ln in out.splitlines():
                try:
                    d = json.loads(ln)
                except ValueError:
                    continue
                if isinstance(d, dict) and self._posterior(d.get("ts"), epoch, iso):
                    nuevos.append(d)
        if nuevos:
            u = nuevos[-1]
            return (False, f"errores: {len(nuevos)} nuevos desde {iso}; último {u.get('servicio')}/{u.get('tipo')}: {str(u.get('mensaje'))[:120]}")
        return (True, f"errores: ninguno nuevo desde {iso}")

    def verificar(self, version=None, servicios=(), archivos=()):
        man = self._manifiesto()
        res = [self._chk_hashes_deploy(archivos, man)]
        res += self._chk_servicios(servicios)
        res += self._chk_humo(version)
        res.append(self._chk_errores((man or {}).get("inicio_epoch"), (man or {}).get("inicio_iso")) if man
                   else (True, "errores: sin manifiesto de inicio, no se cuentan"))
        return res

    # ---------- revertir ----------
    def revertir(self):
        man = self._manifiesto()
        if not man:
            return [(False, "revertir: no hay py.prev/MANIFIESTO.json (nada que restaurar)")]
        res = []
        epoch, iso = self._ahora_server()
        for e in man["py"]:
            n = shlex.quote(e["nombre"])
            if e["existia"]:
                rc, _ = self.exe_s.run(f"cp -p {self.raiz}/py.prev/{n} {self.raiz}/{n}")
            else:
                rc, _ = self.exe_s.run(f"rm -f {self.raiz}/{n}")
            res.append((rc == 0, f"vuelta: {e['nombre']} " + ("restaurado" if e["existia"] else "quitado (era nuevo)")))
        rc, _ = self.exe_s.run(f"chmod a+r,o-w {self.raiz}/*.py")
        res.append((rc == 0, "vuelta: permisos a+r,o-w en los .py"))
        for s in man.get("servicios", []):
            if s not in SERVICIOS:
                continue
            rc, _ = self._ex(s).run(SERVICIOS[s][1].format(a="restart"))
            res.append((rc == 0, f"vuelta: reinicio de {s}"))
        if self.espera:
            time.sleep(self.espera)
        res.append(self._chk_hashes_vuelta(man))
        res += self._chk_servicios(man.get("servicios", []))
        res += self._chk_humo(man.get("version_prev") or None)
        res.append(self._chk_errores(epoch, iso))
        return res


def imprimir(res):
    for ok, msg in res:
        print(("OK " if ok else "FALLA ") + msg)
    return 0 if all(ok for ok, _ in res) else 1


def registrar(version, cambiados, resultado, causa="", ruta=None):
    ruta = Path(ruta or os.environ.get("DEPLOYS_JSONL") or Path.home() / ".local" / "state" / "astra" / "deploys.jsonl")
    ruta.parent.mkdir(parents=True, exist_ok=True)
    linea = {"ts": datetime.datetime.now().isoformat(timespec="seconds"), "version": version,
             "cambiados": cambiados, "resultado": resultado, "causa": causa}
    with open(ruta, "a", encoding="utf-8") as f:
        f.write(json.dumps(linea, ensure_ascii=False) + "\n")
    return linea


def _guardia(a):
    local = Path(a.local) if a.local else Path(__file__).resolve().parent.parent
    return Guardia(EjecutorSSH("servidor"), EjecutorSSH("dev"), local, espera=getattr(a, "espera", 4))


def _lista(s):
    return [x for x in re.split(r"[,\s]+", s or "") if x]


def main(argv=None):
    ap = argparse.ArgumentParser(description="Guardia del deploy de Astra")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("snapshot")
    p.add_argument("pys", nargs="*")
    p.add_argument("--servicios", default="")
    p.add_argument("--local")
    p = sub.add_parser("verificar")
    p.add_argument("--version")
    p.add_argument("--archivos", default="")
    p.add_argument("--servicios", default="")
    p.add_argument("--local")
    p = sub.add_parser("revertir")
    p.add_argument("--espera", type=int, default=4)
    p.add_argument("--local")
    p = sub.add_parser("registrar")
    p.add_argument("--version", default="")
    p.add_argument("--cambiados", default="")
    p.add_argument("--resultado", required=True, choices=["ok", "revertido", "revertido_falló"])
    p.add_argument("--causa", default="")
    a = ap.parse_args(argv)
    for f in (sys.stdout, sys.stderr):
        try:
            f.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    if a.cmd == "registrar":
        registrar(a.version, _lista(a.cambiados), a.resultado, a.causa)
        print("OK registrado en deploys.jsonl")
        return 0
    g = _guardia(a)
    if a.cmd == "snapshot":
        return imprimir(g.snapshot(a.pys, _lista(a.servicios)))
    if a.cmd == "verificar":
        return imprimir(g.verificar(a.version, _lista(a.servicios), _lista(a.archivos)))
    return imprimir(g.revertir())


if __name__ == "__main__":
    sys.exit(main())
