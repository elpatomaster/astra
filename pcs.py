"""Las PCs de el dueño vistas desde el server: señales, órdenes directas, prender y la corrida de clips.

Server: cada PC avisa su estado con POST /senal ("prendida", "apagando", "suspendida") y el server le manda las órdenes por HTTP
directo (`llamar`, POST <PCn_URL>/orden, 2 s de timeout): si no contesta, la marca apagada. Una corrida prende la PC si hace falta,
le manda `clips_llenar` por campana, y la apaga al terminar SOLO si la prendio el server. PC: `correr_orden` ejecuta las órdenes
(clips_llenar, apagar, suspender).
"""
import json
import os
import re
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import clips

PCS = ("pca", "pcb")
ESPERA_ORDEN = 2                                    # s para que la PC conteste una orden corta; si no, esta apagada
PUERTO_SSH = 22                                     # si Astra no contesta pero el sshd de la PC si, esta prendida
VIVA_TTL, APAGANDO_TTL = 15, 90                     # s que se confia en el ultimo estado conocido antes de volver a preguntarle
PC_CLIPS = os.environ.get("PC_CLIPS", "pcb")        # donde esta el material de las campanas
HORA_CORRIDA = int(os.environ.get("CLIPS_HORA", "4"))   # hora argentina de la corrida diaria
ESPERA_PRENDER, ESPERA_CLIPS, ESPERA_APAGAR = 600, 7200, 300
ESPERA_RESPUESTA = 1800                             # s que se espera el si/no del dueño cuando la PC ya esta prendida
NOMBRE_OK = r"[A-Za-z0-9_-]+"                       # carpeta de campana o nombre de trabajo: nunca una ruta
WOL_URL = os.environ.get("WOL_URL", "")             # pca: el Node-RED de su casa manda el magic packet
WOL_TOKEN = os.environ.get("WOL_TOKEN", "")
NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)

_lock = threading.RLock()
_estado = {}     # pc -> (viva, hasta): estado conocido y hasta cuando se confia
_visto = {}      # pc -> ultima vez que se la vio viva
corrida = None   # corrida en curso: {pc, op, n, motivo, prendio, fase, campanas{carpeta: dir}, hechas{dir: (ok, detalle)}, inicio, desde}
_preguntar = None   # fn(texto, botones) que manda la pregunta con botones a la app; la deja `tick`
_n_corrida = 0
al_cambiar = None   # app_web: fn() cuando cambia algo que muestra el panel (etiqueta de una PC o la corrida)
_etq = {}        # pc -> (encendida|apagada|suspendida|prendiendo, desde): lo que ve el panel
_corrida_vista = None


def log(msg):
    print(f"pcs: {msg}", file=sys.stderr, flush=True)


def _marcar(pc, estado, seguro=False):
    """Cambia la etiqueta de la PC y avisa si cambió. Lo que se deduce (`seguro` False) no pisa 'suspendida' (no contesta, pero
    no esta apagada) ni 'prendiendo' mientras dure la espera."""
    with _lock:
        previo, desde = _etq.get(pc, ("apagada", 0))
        if previo == estado or (not seguro and estado == "apagada" and
                                (previo == "suspendida" or (previo == "prendiendo" and time.time() - desde < ESPERA_PRENDER))):
            return
        _etq[pc] = (estado, time.time())
    if al_cambiar:
        al_cambiar()


def etiqueta(pc):
    """(estado, desde) que ve la app; `desde` en segundos epoch (0 si todavia no se sabe nada)."""
    with _lock:
        return _etq.get(pc, ("apagada", 0))


def _notar_corrida():
    global _corrida_vista
    with _lock:
        v = corrida and (corrida["fase"], len(corrida["hechas"]))
        cambio, _corrida_vista = v != _corrida_vista, v
    if cambio and al_cambiar:
        al_cambiar()


# ---------- server ----------
def senal(pc, estado):
    """La PC avisa 'prendida', 'apagando' o 'suspendida'."""
    if pc not in PCS or estado not in ("prendida", "apagando", "suspendida"):
        raise ValueError(f"señal invalida: {pc} {estado}")
    t = time.time()
    with _lock:
        if estado == "prendida":
            _estado[pc], _visto[pc] = (True, t + VIVA_TTL), t
        else:
            _estado[pc] = (False, t + APAGANDO_TTL)
    _marcar(pc, {"prendida": "encendida", "apagando": "apagada", "suspendida": "suspendida"}[estado], seguro=True)


def llamar(pc, orden, espera=ESPERA_ORDEN):
    """Manda la orden a la PC por HTTP directo. Devuelve lo que contesta, o None si no contesta (y entonces la marca apagada)."""
    url = os.environ.get(f"{pc.upper()}_URL", "") if pc in PCS else ""
    if not url:
        return None
    req = urllib.request.Request(url + "/orden", json.dumps(orden).encode(),
                                 {"Authorization": f"Bearer {os.environ.get('AGENTE_TOKEN', '')}"})
    try:
        with urllib.request.urlopen(req, timeout=espera) as r:
            out = r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError:   # contesto: esta prendida, pero rechazo la orden
        return None
    except (OSError, ValueError):
        if espera <= ESPERA_ORDEN:   # un comando lento que se pasa del timeout no significa PC apagada
            with _lock:
                _estado[pc] = (False, time.time() + VIVA_TTL)
            _marcar(pc, "apagada")
        return None
    t = time.time()
    with _lock:
        _estado[pc], _visto[pc] = (True, t + VIVA_TTL), t
    _marcar(pc, "encendida", seguro=True)
    return out


def viva(pc):
    with _lock:
        v, hasta = _estado.get(pc, (False, 0))
    if time.time() < hasta:
        return v
    return llamar(pc, {"op": "ping"}) is not None


def paquete_magico(mac):
    b = bytes.fromhex(re.sub(r"[^0-9A-Fa-f]", "", mac))
    if len(b) != 6:
        raise ValueError("MAC invalida")
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        s.sendto(b"\xff" * 6 + b * 16, ("255.255.255.255", 9))


def _ssh_abierto(pc):
    """La PC contesta en el puerto de SSH: esta prendida aunque Astra no corra (en pythonw se cae sin avisar)."""
    host = urllib.parse.urlsplit(os.environ.get(f"{pc.upper()}_URL", "")).hostname
    if not host:
        return False
    try:
        socket.create_connection((host, PUERTO_SSH), ESPERA_ORDEN).close()
        return True
    except OSError:
        return False


def _prender(pc):
    """(se_mando_la_señal, mensaje)"""
    if pc not in PCS:
        return False, f"No conozco la PC {pc}."
    if viva(pc):
        return False, f"{pc} ya esta prendida."
    if _ssh_abierto(pc):
        return False, f"{pc} ya esta prendida, pero Astra no corre ahi: no le llegan las ordenes."
    mac = os.environ.get(f"MAC_{pc.upper()}", "")
    if mac:   # pcb esta en la misma red que el server
        try:
            paquete_magico(mac)
        except (OSError, ValueError) as e:
            return False, f"No pude mandar la señal a {pc}: {e}"
    elif pc == "pca" and WOL_URL:
        try:
            urllib.request.urlopen(urllib.request.Request(WOL_URL, b"", {"Authorization": f"Bearer {WOL_TOKEN}"}), timeout=10).read()
        except (OSError, ValueError):
            return False, "No pude contactar el Node-RED que enciende la PC."
    else:
        return False, f"No tengo como prender {pc}: falta MAC_{pc.upper()} en /etc/asistente.env."
    _marcar(pc, "prendiendo", seguro=True)
    return True, f"Mandé la señal de encendido a {pc}. Puede tardar un minuto en despertar."


def prender(pc):
    return _prender(pc)[1]


def ordenar(pc, op, c=""):
    """Orden directa a la PC; si no contesta, esta apagada."""
    if pc not in PCS or op not in ("apagar", "suspender", "clips_llenar", "trabajo"):
        return "Orden desconocida."
    if llamar(pc, {"op": op, "c": c}) is None:
        return f"{pc} no esta prendida (no contesta)."
    return f"Orden '{op}' enviada a {pc}."


def hecha(pc, op, c, ok, detalle=""):
    """La PC avisa que termino una orden (clips_llenar o trabajo)."""
    with _lock:
        if corrida and op == corrida["op"] and pc == corrida["pc"]:
            corrida["hechas"][c] = (bool(ok), str(detalle)[:300])
    _notar_corrida()
    return "ok"


def _mandar_clips(c):
    for d in c["campanas"].values():
        if llamar(c["pc"], {"op": c["op"], "c": d}) is None:
            c["hechas"][d] = (False, "la PC no contestó")
    c["fase"], c["desde"] = "corriendo", time.time()


def hacer_clips(pc=None, carpetas=None):
    """Arranca una corrida. Sin `carpetas`: las campanas con autopiloto encendido que tienen la cola corta."""
    out = _hacer_clips(pc, carpetas)
    _notar_corrida()
    return out


def _hacer_clips(pc, carpetas):
    with _lock:
        if corrida:
            return "Ya hay una corrida de clips en curso."
        todas = {c["carpeta"]: c for c in clips.campanas() if c.get("dir")}
        elegidas = [todas[x] for x in carpetas if x in todas] if carpetas else \
            [c for c in todas.values() if c.get("automatica") and c["faltan"] > 0 and c["cuenta_lista"]]
        if not elegidas:
            return "No hay campañas para llenar (todas con la cola llena, apagadas o sin cuenta cargada)."
        return _arrancar(pc, "clips_llenar", {c["carpeta"]: c["dir"] for c in elegidas}, "llenar la cola de clips")


def trabajo(pc, nombre):
    """Corre `nombre` (un script de la carpeta de trabajos de la PC). Apagada: la prende, corre y la apaga; prendida: pregunta antes."""
    nombre = str(nombre or "")
    if not re.fullmatch(NOMBRE_OK, nombre):
        return "Nombre de trabajo inválido: solo letras, números, guion y guion bajo."
    pc = pc or PC_CLIPS
    if pc not in PCS:
        return f"No conozco la PC {pc}."
    with _lock:
        if corrida:
            return "Ya hay una corrida en curso."
        out = _arrancar(pc, "trabajo", {nombre: nombre}, f"correr el trabajo {nombre}")
    _notar_corrida()
    return out


def _arrancar(pc, op, campanas, motivo):
    """Con _lock tomado. Prende la PC si esta apagada; si esta prendida pregunta antes (nunca la usa sin permiso)."""
    global corrida, _n_corrida
    pc = pc or PC_CLIPS
    cosa = "corrida de clips" if op == "clips_llenar" else f"trabajo {', '.join(campanas)}"
    ya = viva(pc)
    aviso = ""
    if ya and not _preguntar:
        return f"No uso {pc}: está encendida y no tengo cómo preguntarle al dueño."
    if not ya:
        mandada, aviso = _prender(pc)
        if not mandada:
            return f"No arranco la {cosa}: {aviso}"
        aviso = " " + aviso
    t = time.time()
    _n_corrida += 1
    corrida = {"pc": pc, "op": op, "n": _n_corrida, "motivo": motivo, "prendio": not ya, "fase": "prendiendo", "inicio": t, "desde": t,
               "hechas": {}, "campanas": campanas}
    if ya:
        corrida["fase"] = "preguntando"
        try:
            _preguntar(f"{pc} está encendida; puede que la esté usando. ¿La uso para {motivo}? No la voy a apagar.",
                       [{"id": f"pcs:si:{_n_corrida}", "texto": "Sí, úsela", "estilo": "primario"},
                        {"id": f"pcs:no:{_n_corrida}", "texto": "No", "estilo": "fantasma"}])
        except Exception as e:  # noqa: BLE001  sin pregunta no hay permiso
            corrida = None
            return f"No pude preguntarle al dueño, así que no uso {pc}: {e}"
        return f"{pc} está encendida: le pregunté al dueño si puedo usarla para {motivo}."
    return f"{cosa[0].upper()}{cosa[1:]} en {pc}: {', '.join(campanas)}.{aviso}"


def responder(n, si):
    """El dueño contesto la pregunta de la corrida `n`. Con si, sigue sin apagar la PC; con no, cancela."""
    global corrida
    with _lock:
        try:
            n = int(n)
        except (TypeError, ValueError):
            n = -1
        if not corrida or corrida["fase"] != "preguntando" or corrida["n"] != n:
            return "Ya no hay nada pendiente."
        c = corrida
        if si:
            _mandar_clips(c)
            out = f"Listo, uso {c['pc']} para {c['motivo']}."
        else:
            corrida = None
            out = f"Entendido, no uso {c['pc']}."
    _notar_corrida()
    return out


def tick(ahora, decir, preguntar=None):
    """Server, en cada vuelta del loop: dispara la corrida diaria y avanza la que esta en curso. `ahora` en hora argentina.
    `preguntar(texto, botones)`: manda un mensaje con botones a la app (si la PC ya esta prendida, se pregunta antes de usarla)."""
    global _preguntar
    if preguntar:
        _preguntar = preguntar
    _tick(ahora, decir)
    _notar_corrida()


def _tick(ahora, decir):
    global corrida
    with _lock:
        c, t = corrida, time.time()
        if c is None:
            dia = ahora.strftime("%Y-%m-%d")
            if ahora.hour == HORA_CORRIDA and clips.BASE.is_dir() and clips._estado().get("corrida_dia") != dia:
                clips._guardar(corrida_dia=dia)   # una vez por dia, haga falta o no
                msg = hacer_clips()
                if corrida:
                    decir(f"Clips automaticos: {msg}")
            return
        cosa = "Clips" if c["op"] == "clips_llenar" else f"Trabajo {', '.join(c['campanas'])}"
        if c["fase"] == "preguntando":
            if t - c["desde"] > ESPERA_RESPUESTA:
                decir(f"No contestó: no uso {c['pc']}.")
                corrida = None
        elif c["fase"] == "prendiendo":
            if viva(c["pc"]):
                _mandar_clips(c)
            elif t - c["desde"] > ESPERA_PRENDER:
                decir(f"No pude prender {c['pc']} en {ESPERA_PRENDER // 60} min: se cancela: {cosa.lower()}.")
                corrida = None
        elif c["fase"] == "corriendo":
            if len(c["hechas"]) >= len(c["campanas"]):
                resumen = ", ".join(f"{d}: {'ok' if ok else 'FALLO ' + det}" for d, (ok, det) in c["hechas"].items())
                if c["prendio"]:
                    ordenar(c["pc"], "apagar")
                    c["fase"], c["desde"] = "apagando", t
                    decir(f"{cosa} listo en {c['pc']} ({resumen}). La apago en 1 min.")
                else:
                    decir(f"{cosa} listo en {c['pc']} ({resumen}). Estaba prendida de antes: la dejo prendida.")
                    corrida = None
            elif t - c["desde"] > ESPERA_CLIPS:
                decir(f"{cosa} en {c['pc']} paso de {ESPERA_CLIPS // 3600} h: la dejo prendida y la cancelo.")
                corrida = None
        elif c["fase"] == "apagando" and (not viva(c["pc"]) or t - c["desde"] > ESPERA_APAGAR):
            corrida = None


def estado():
    """Para el panel: {corrida: {...} | None}."""
    with _lock:
        t = time.time()
        return {"corrida": None if not corrida else {"pc": corrida["pc"], "fase": corrida["fase"],
                                                     "campanas": list(corrida["campanas"]), "hechas": list(corrida["hechas"]),
                                                     "min": round((t - corrida["inicio"]) / 60)}}


# ---------- PC ----------
_pc_lock = threading.Lock()   # una corrida de autopiloto a la vez en la PC


def _llenar(dir_, reportar):
    base = os.environ.get("CLIPS_DIR", "")
    script = os.path.join(base, "panel", "motor", "autopiloto.py")
    with _pc_lock:
        try:
            if not os.path.isfile(script):
                raise FileNotFoundError("falta CLIPS_DIR (carpeta del monorepo de clips) en el .env de la PC")
            r = subprocess.run([os.path.join(base, ".venv", "Scripts", "python.exe"), script, "--campana", dir_, "--llenar"],
                               capture_output=True, text=True, encoding="utf-8", errors="replace", cwd=base,
                               timeout=ESPERA_CLIPS - 600, creationflags=NOWIN)
            ok, detalle = r.returncode == 0, (r.stdout + r.stderr).strip()[-300:]
        except Exception as e:  # noqa: BLE001  se le avisa al server igual
            ok, detalle = False, f"{type(e).__name__}: {e}"
    reportar("clips_llenar", dir_, ok, detalle)


def _trabajo(nombre, reportar):
    """PC: corre <TRABAJOS_DIR>/<nombre>.ps1 o .py y reporta como termino."""
    base = os.environ.get("TRABAJOS_DIR") or os.path.join(os.path.expanduser("~"), "astra-trabajos")
    with _pc_lock:
        try:
            ps1, py = os.path.join(base, nombre + ".ps1"), os.path.join(base, nombre + ".py")
            if os.path.isfile(ps1):
                cmd = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1]
            elif os.path.isfile(py):
                exe = sys.executable
                if os.path.basename(exe).lower() == "pythonw.exe":   # la PC corre con pythonw: el script necesita python
                    exe = os.path.join(os.path.dirname(exe), "python.exe")
                cmd = [exe, py]
            else:
                raise FileNotFoundError(f"no existe {nombre}.ps1 ni {nombre}.py en {base}")
            r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", cwd=base,
                               timeout=ESPERA_CLIPS - 600, creationflags=NOWIN)
            ok, detalle = r.returncode == 0, (r.stdout + r.stderr).strip()[-300:]
        except Exception as e:  # noqa: BLE001  se le avisa al server igual
            ok, detalle = False, f"{type(e).__name__}: {e}"
    reportar("trabajo", nombre, ok, detalle)


def correr_orden(o, reportar):
    """PC: ejecuta una orden del server. `reportar(op, c, ok, detalle)` avisa el resultado de clips_llenar o trabajo."""
    op, c = o.get("op"), str(o.get("c") or "")
    if op == "apagar":
        subprocess.run(["shutdown", "/s", "/t", "60", "/c", "Astra: trabajo terminado (shutdown /a cancela)"], creationflags=NOWIN)
    elif op == "suspender":
        subprocess.run(["rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,0"], creationflags=NOWIN)
    elif op == "clips_llenar" and re.fullmatch(NOMBRE_OK, c):   # solo nombres de carpeta, nunca una ruta
        threading.Thread(target=_llenar, args=(c, reportar), daemon=True).start()
    elif op == "trabajo" and re.fullmatch(NOMBRE_OK, c):   # solo el nombre de un script de TRABAJOS_DIR, nunca una ruta
        threading.Thread(target=_trabajo, args=(c, reportar), daemon=True).start()
    else:
        log(f"orden ignorada: {o!r}")
