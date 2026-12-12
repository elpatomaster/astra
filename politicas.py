"""Reglas de permisos para las herramientas de Astra (stdlib, sin dependencias).

La política vive en `permisos.json` junto a `bot.py`; si falta o está rota, se usan los
defaults de este módulo. `evaluar(tool, args, agente)` devuelve:
    {"efecto": "allow" | "ask" | "deny", "motivo": "..."}

Criterio:
- Las listas `PROTEGIDOS` (paths) y `PELIGROSOS` (comandos de PowerShell) dan `deny` siempre.
- Entre las reglas que matchean, gana `deny` > `ask` > `allow`.
- Para `powershell`, las reglas `tipo` reutilizan la misma lógica que `bot.pregunta`:
  `lectura` (allow), `borra`/`apaga` (ask) y `no_lectura` (ask).
- Sin regla: `allow` para las herramientas del server y `ask` para `powershell`.
"""
import json
import re
from pathlib import Path

import confianza_app
import uia_pc

LECTURA = re.compile(
    r"(get-\S+|test-path|select-string|measure-object|resolve-path|dir|ls|type|cat|where|"
    r"hostname|whoami|ipconfig|write-output|echo)", re.I)
FILTRO = re.compile(
    r"(select-object|sort-object|where-object|format-table|format-list|out-string|"
    r"measure-object|select-string|findstr)", re.I)
APAGA = re.compile(r"\b(stop-computer|restart-computer|shutdown|logoff)\b", re.I)
BORRA = re.compile(
    r"\b(remove-item|rm|ri|del|erase|rd|rmdir|clear-content|clear-recyclebin|format-volume|"
    r"rmtree|os\.remove|unlink)\b", re.I)

PROTEGIDOS = [
    (re.compile(r"(?i)\.env(?:$|[\s\\/\"'.:])"), "un archivo .env"),
    (re.compile(r"(?i)/etc/asistente\.env"), "/etc/asistente.env"),
    (re.compile(r"(?i)id_rsa"), "una clave SSH (id_rsa)"),
    (re.compile(r"(?i)\.ssh(?:[\\/]|$)"), "la carpeta .ssh"),
    (re.compile(r"(?i)\.pem(?:$|[\s\\/\"'.:])"), "un archivo .pem"),
    (re.compile(r"(?i)appdata(?:[\\/]roaming)?[\\/]microsoft[\\/]credentials(?:$|[\s\\/\"'.:])"),
     "credenciales de Windows"),
    (re.compile(r"(?i)appdata(?:[\\/]roaming)?[\\/]microsoft[\\/]protect(?:$|[\s\\/\"'.:])"),
     "la carpeta Protect de Windows"),
    (re.compile(r"(?i)[\\/]login data(?:$|[\s\\/\"'.:])"), "un archivo Login Data del navegador"),
    (re.compile(r"(?i)[\\/]cookies(?:$|[\s\\/\"'.:])"), "un archivo Cookies del navegador"),
    (re.compile(r"(?i)\.aws[\\/]"), "la carpeta .aws"),
    (re.compile(r"(?i)\.npmrc(?:$|[\s\\/\"'.:])"), "un archivo .npmrc"),
    (re.compile(r"(?i)\.git-credentials(?:$|[\s\\/\"'.:])"), "un archivo .git-credentials"),
    (re.compile(r"(?i)\.pfx(?:$|[\s\\/\"'.:])"), "un archivo .pfx"),
    (re.compile(r"(?i)\.p12(?:$|[\s\\/\"'.:])"), "un archivo .p12"),
    (re.compile(r"(?i)\.kdbx(?:$|[\s\\/\"'.:])"), "una base KeePass (.kdbx)"),
    (re.compile(r"(?i)[\\/]start menu[\\/]programs[\\/]startup(?:$|[\s\\/\"'.:])"), "la carpeta de inicio de Windows"),
    (re.compile(r"(?i)consolehost_history\.txt(?:$|[\s\\/\"'.:])"), "el historial de PowerShell"),
]

PELIGROSOS = [
    (re.compile(r"(?i)\b(?:powershell|pwsh)(?:\.exe)?\b[^\n|;&]*?\s-(?:enc|encodedcommand|ec)(?=\s|$)"),
     "un comando codificado (-enc)"),
    (re.compile(r"(?is)(?=.*\b(?:iex|invoke-expression)\b)(?=.*\b(?:iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring|downloadfile|curl|wget|start-bitstransfer)\b)"),
     "descargar y ejecutar un script"),
    (re.compile(r"(?is)\b(?:vssadmin|wbadmin)\b[^\n|;&]*?\bdelete\b|\b(?:bcdedit|diskpart)(?:\.exe)?\b|"
                r"\bformat-volume\b|\bformat(?:\.com)?\s+[a-z]:(?=\s|$)|\bcipher(?:\.exe)?\b[^\n|;&]*\s/w(?::|\s|$)"),
     "borrar copias de seguridad o tocar el arranque"),
    (re.compile(r"(?i)\bset-mppreference\b[^\n|;&]*?\s-disable"), "apagar las defensas"),
    (re.compile(r"(?i)\bset-executionpolicy\b[^\n|;&]*?\b(?:unrestricted|bypass)\b"),
     "abrir la política de ejecución"),
    (re.compile(r"(?i)\breg(?:\.exe)?\s+(?:add|delete)\b[^\n|;&]*?\bhklm\b|"
                r"\bremove-item\b[^\n|;&]*?\bhklm:"), "tocar el registro de la máquina (HKLM)"),
]

REGLAS = [
    {"tool": "powershell", "tipo": "lectura", "efecto": "allow", "motivo": "solo lectura"},
    {"tool": "powershell", "tipo": "borra", "efecto": "ask", "motivo": "borra archivos"},
    {"tool": "powershell", "tipo": "apaga", "efecto": "ask", "motivo": "apaga o reinicia la PC"},
    {"tool": "powershell", "tipo": "no_lectura", "efecto": "ask", "motivo": "puede cambiar algo en la PC"},
    {"tool": "actuar_app", "tipo": "riesgoso", "efecto": "ask", "motivo": "clic o texto que puede borrar, enviar o pagar"},
    {"tool": "borrar_prueba", "efecto": "ask", "motivo": "borra una prueba"},
    {"tool": "olvidar", "efecto": "ask", "motivo": "borra memoria"},
    {"tool": "skill_olvidar", "efecto": "ask", "motivo": "borra una skill"},
    {"tool": "pedido_cerrar", "efecto": "ask", "motivo": "descuenta stock"},
    {"tool": "fichas_borrar", "efecto": "ask", "motivo": "borra piezas, fichas o pedidos"},
    {"tool": "cancelar", "efecto": "ask", "motivo": "corta un encargo en curso"},
    {"tool": "programada_borrar", "efecto": "ask", "motivo": "borra una tarea programada y su historial"},
]


def solo_lectura(cmd):
    """True si el comando solo lee: cada tramo del pipe arranca con un verbo de lectura o filtro
    y no hay `$ { ( ; & > < \\``."""
    if re.search(r"[;&><`${}()]", cmd):
        return False
    tramos = [s.split(None, 1)[0] if s.split() else "" for s in cmd.split("|")]
    return bool(tramos[0]) and bool(LECTURA.fullmatch(tramos[0])) and all(
        t and (LECTURA.fullmatch(t) or FILTRO.fullmatch(t)) for t in tramos[1:])


def cargar(ruta=None):
    """La política del JSON (o los defaults). Devuelve {"reglas": [...], "protegidos": [...]|None}."""
    p = Path(ruta) if ruta else Path(__file__).with_name("permisos.json")
    try:
        datos = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"reglas": REGLAS, "protegidos": None}
    if not isinstance(datos, dict):
        return {"reglas": REGLAS, "protegidos": None}
    reglas = datos.get("reglas")
    protegidos = datos.get("protegidos")
    if not isinstance(reglas, list) or not reglas:
        reglas = REGLAS
    if not isinstance(protegidos, list) or not protegidos:
        protegidos = None
    return {"reglas": reglas, "protegidos": protegidos}


def _matchea(regla, tool, args):
    tipo = regla.get("tipo")
    if tipo:
        if tipo == "riesgoso":
            if tool != "actuar_app":
                return False
            return uia_pc.es_riesgoso(f"{args.get('nombre') or ''} {args.get('texto') or ''}")
        if tool != "powershell":
            return False
        cmd = str(args.get("comando") or "")
        if tipo == "lectura":
            return solo_lectura(cmd)
        if tipo == "borra":
            return bool(BORRA.search(cmd))
        if tipo == "apaga":
            return bool(APAGA.search(cmd))
        if tipo == "no_lectura":
            return not solo_lectura(cmd)
        return False
    patron = regla.get("patron")
    if not patron:
        return True
    texto = str(args.get("comando") or "") if tool == "powershell" else str(tool)
    try:
        return bool(re.search(str(patron), texto, re.I))
    except re.error:
        return False


def _protegidos(protegidos):
    if not protegidos:
        return PROTEGIDOS
    salida = []
    for item in protegidos:
        if isinstance(item, (tuple, list)) and len(item) == 2:
            rx, nombre = item
            salida.append((rx if hasattr(rx, "search") else re.compile(str(rx), re.I), str(nombre)))
        else:
            salida.append((re.compile(str(item), re.I), str(item)))
    return salida


ESTRUCTIVAS = {"borrar_prueba", "olvidar", "skill_olvidar", "pedido_cerrar", "fichas_borrar", "cancelar", "programada_borrar"}


def _confianza(tool, args, r):
    """Escalera de confianza (confianza_app.py): un `allow` configurado para algo que cambia cosas solo vale si la escalera lo habilita.
    Lo que toca datos, seguridad, plata o terceros pasa SIEMPRE por el dueño, y sin foto vigente se asume el nivel más bajo.
    Leer no sube escalones y las herramientas del asistente (recordatorios, memoria) no son trabajo de la escalera."""
    if r["efecto"] != "allow":
        return r
    if tool == "powershell":
        cmd = str((args or {}).get("comando") or "")
        if solo_lectura(cmd):
            return r
        cat = confianza_app.categoria_de_texto(cmd)
    elif tool in ESTRUCTIVAS:
        cat = confianza_app.RESTRICTIVA
    else:
        return r
    d = confianza_app.decidir(cat)
    return r if d["permitido"] else {"efecto": "ask", "motivo": "escalera de confianza: " + d["razon"]}


def evaluar(tool, args=None, agente=None, reglas=None, protegidos=None):
    """El efecto para una llamada: allow, ask o deny, con el motivo (y la escalera de confianza puede bajar un allow a ask)."""
    return _confianza(str(tool), args, _evaluar(tool, args, agente, reglas, protegidos))


def _evaluar(tool, args=None, agente=None, reglas=None, protegidos=None):
    args = args or {}
    tool = str(tool)
    if tool == "powershell":
        cmd = str(args.get("comando") or "")
        for rx, nombre in _protegidos(protegidos):
            if rx.search(cmd):
                return {"efecto": "deny", "motivo": f"toca un path protegido: {nombre}"}
        for rx, nombre in PELIGROSOS:
            if rx.search(cmd):
                return {"efecto": "deny", "motivo": f"comando bloqueado: {nombre}"}
    cfg = cargar() if reglas is None else {"reglas": reglas, "protegidos": protegidos}
    matches = []
    for regla in cfg["reglas"]:
        if not isinstance(regla, dict) or regla.get("tool") != tool:
            continue
        ag = regla.get("agente")
        if ag and ag != agente:
            continue
        if _matchea(regla, tool, args):
            matches.append(regla)
    for efecto in ("deny", "ask", "allow"):
        for regla in matches:
            if regla.get("efecto", "ask") == efecto:
                return {"efecto": efecto, "motivo": str(regla.get("motivo") or "")}
    return {"efecto": "allow" if tool != "powershell" else "ask", "motivo": "sin regla"}


def resumen(agente=None):
    """Las reglas en texto, para que el agente sepa qué le van a pedir o negar."""
    lineas = []
    for regla in cargar()["reglas"]:
        if regla.get("agente") and agente and regla["agente"] != agente:
            continue
        lineas.append(f"{regla.get('tool')}: {regla.get('efecto', 'ask')} - {regla.get('motivo', '')}")
    return "\n".join(lineas) or "Sin reglas."
