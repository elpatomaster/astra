"""UI Automation de la PC (solo Windows): leer los controles de una ventana y actuar sobre ellos por nombre.

`uiautomation` se importa perezoso: el server carga este módulo para la política y solo la PC lo usa de verdad.
Cada función pública abre su propio `UIAutomationInitializerInThread` (las órdenes llegan en hilos del HTTP).
Referencia de diseño (MIT, se puede copiar con una línea de fuente): CursorTouch/Windows-MCP y Jeomon/Windows-Use.
"""
import re
import threading
import time
import unicodedata

FALTA = "Falta uiautomation en esta PC (pip install --user uiautomation comtypes)."

INTERACTIVOS = {
    "Button", "Edit", "CheckBox", "ComboBox", "ListItem", "MenuItem", "TabItem", "Hyperlink",
    "RadioButton", "TreeItem", "Slider", "SplitButton",
}

RIESGO = re.compile(  # palabra entera al principio: "Postres" o "Sendero" no son riesgosos
    r"\b(?:borrar|eliminar|delete|remove|enviar|send|comprar|pagar|pago|pay|buy|confirmar|publicar|publish|post|postear|"
    r"aceptar|instalar|desinstalar|formatear|apagar|cerrar sesion|sign out|transferir|vaciar)s?\b")

_ULTIMA = {"ventana": "", "ids": {}}  # la última lectura: ids e1, e2... -> control
_ULTIMA_LOCK = threading.Lock()


def _auto():
    """Carga uiautomation recién cuando hace falta: el server nunca la importa."""
    import importlib
    return importlib.import_module("uiautomation")


def _norm(texto):
    """Minúsculas y sin tildes, para comparar nombres de controles y ventanas."""
    t = unicodedata.normalize("NFKD", str(texto or ""))
    return "".join(c for c in t if not unicodedata.combining(c)).lower().strip()


def es_riesgoso(texto):
    """True si el nombre o el texto del control puede borrar, enviar o pagar algo."""
    return bool(RIESGO.search(_norm(texto)))


def _proceso(pid):
    """Nombre del ejecutable de un proceso (consola-smoke.exe), con ctypes: stdlib."""
    try:
        import ctypes
        from ctypes import wintypes
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.OpenProcess.restype = wintypes.HANDLE
        k.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        k.QueryFullProcessImageNameW.restype = wintypes.BOOL
        k.CloseHandle.restype = wintypes.BOOL
        k.CloseHandle.argtypes = [wintypes.HANDLE]
        h = k.OpenProcess(0x1000, False, int(pid))  # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return ""
        try:
            n = wintypes.DWORD(1024)
            buf = ctypes.create_unicode_buffer(1024)
            if k.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(n)):
                return buf.value.rsplit("\\", 1)[-1]
        finally:
            k.CloseHandle(h)
    except Exception:
        pass
    return ""


def _elegir(auto, titulo=None):
    """Sin título, la ventana al frente; con título, la primera de nivel superior visible que lo contiene."""
    if not titulo:
        try:
            return auto.GetForegroundControl().GetTopLevelControl()
        except Exception:
            return None
    objetivo = _norm(titulo)
    try:
        for v in auto.GetRootControl().GetChildren():
            try:
                if not v.IsTopLevel() or v.IsOffscreen:
                    continue
                if objetivo and objetivo in _norm(v.Name):
                    return v
            except Exception:
                continue
    except Exception:
        pass
    return None


def elegir_ventana(titulo=None):
    """El control de la ventana pedida (o la del frente). Devuelve None si no la encuentra."""
    try:
        auto = _auto()
    except ImportError:
        return FALTA
    with auto.UIAutomationInitializerInThread():
        return _elegir(auto, titulo)


def _tipo(ctrl):
    """"Button" de "ButtonControl" (uiautomation agrega el sufijo)."""
    n = str(ctrl.ControlTypeName or "")
    return n[:-7] if n.endswith("Control") else n


def _interesante(ctrl):
    """True si es un control interactivo, con nombre y dentro de pantalla."""
    try:
        return (_tipo(ctrl) in INTERACTIVOS and not ctrl.IsOffscreen
                and bool((ctrl.Name or "").strip()))
    except Exception:
        return False


def _interactivos(auto, v, tope_s=6.0, max_nodos=4000):
    """Recorre la ventana y va devolviendo los controles interactivos con nombre (con tope de tiempo y nodos)."""
    inicio = time.time()
    nodos = 0
    for ctrl, _depth in auto.WalkControl(v, maxDepth=25):
        nodos += 1
        if nodos > max_nodos or time.time() - inicio > tope_s:
            return
        if _interesante(ctrl):
            yield ctrl


def _valor(ctrl):
    """El valor de un Edit o ComboBox, recortado; None si no tiene."""
    if _tipo(ctrl) not in ("Edit", "ComboBox"):
        return None
    try:
        p = ctrl.GetPattern(_auto().PatternId.ValuePattern)
        valor = str(p.Value or "").strip() if p is not None else ""
    except Exception:
        return None
    return valor[:60] or None


def formatear(ventana, proceso, elementos, cortado=0):
    """Función pura: el texto que lee el agente. `elementos` = dicts {"id", "tipo", "nombre", "valor"}."""
    lineas = [f"Ventana: {ventana} [{proceso}]"]
    for e in elementos:
        linea = f"{e['id']} {e['tipo']}: {e['nombre']}"
        if e.get("valor"):
            linea += " = " + str(e["valor"])[:60]
        lineas.append(linea)
    if cortado:
        lineas.append(f"(... cortado: {cortado} elementos más)" if cortado > 0 else "(... cortado por tiempo)")
    return "\n".join(lineas)


def leer_ventana(titulo=None, max_elem=80, tope_s=4.0):
    """Lista los controles con nombre de una ventana, con ids para actuar después."""
    try:
        auto = _auto()
    except ImportError:
        return FALTA
    with auto.UIAutomationInitializerInThread():
        v = _elegir(auto, titulo)
        if v is None:
            return f"No encontré la ventana {titulo!r}." if titulo else "No encontré la ventana al frente."
        try:
            nombre, proceso = str(v.Name or ""), _proceso(v.ProcessId)
        except Exception:
            nombre, proceso = "", ""
        elementos, ids, cortado = [], {}, 0
        inicio, nodos = time.time(), 0
        try:
            for ctrl, _depth in auto.WalkControl(v, maxDepth=25):
                nodos += 1
                if nodos > 3000 or time.time() - inicio > tope_s:
                    cortado = cortado or -1
                    break
                if not _interesante(ctrl):
                    continue
                if len(elementos) >= max_elem:
                    cortado += 1
                    continue
                eid = f"e{len(elementos) + 1}"
                elementos.append({"id": eid, "tipo": _tipo(ctrl),
                                  "nombre": ctrl.Name.strip(), "valor": _valor(ctrl)})
                ids[eid] = ctrl
        except Exception:
            cortado = cortado or -1
        with _ULTIMA_LOCK:
            _ULTIMA["ventana"], _ULTIMA["ids"] = nombre, ids
        return formatear(nombre, proceso or "?", elementos, cortado)


def _firma(auto, v):
    """Firma barata de la ventana: título + nombres de los primeros 400 nodos (un resultado nuevo cambia un nombre)."""
    nombres = []
    try:
        for ctrl, _depth in auto.WalkControl(v, maxDepth=25):
            nombres.append(str(ctrl.Name or ""))
            if len(nombres) >= 400:
                break
    except Exception:
        pass
    return (str(v.Name or ""), hash(tuple(nombres)))


def _de_la_ventana(v):
    """True si el caché de la última lectura es de esta ventana."""
    try:
        with _ULTIMA_LOCK:
            ventana = _ULTIMA["ventana"]
        return _norm(ventana) == _norm(v.Name)
    except Exception:
        return False


def _del_cache(v, nombre, id):
    """El control por id, solo si el caché es de esta ventana y el nombre coincide."""
    if not id or not _de_la_ventana(v):
        return None
    with _ULTIMA_LOCK:
        ctrl = _ULTIMA["ids"].get(str(id))
    try:
        if ctrl is not None and _norm(ctrl.Name) == _norm(nombre):
            return ctrl
    except Exception:
        pass
    return None


def _buscar(auto, v, nombre):
    """Un control con ese nombre exacto o, si no hay, el único que lo contiene; si hay varios, el texto."""
    objetivo = _norm(nombre)
    iguales, contienen = [], []
    for ctrl in _interactivos(auto, v):
        n = _norm(ctrl.Name)
        if n == objetivo:
            iguales.append(ctrl)
        elif objetivo and objetivo in n:
            contienen.append(ctrl)
    if iguales:
        return iguales[0]
    if len(contienen) == 1:
        return contienen[0]
    if contienen:
        nombres = ", ".join(f"«{str(c.Name).strip()}»" for c in contienen[:6])
        return f"Hay {len(contienen)} controles con «{nombre}»: {nombres}. Pasame el id de leer_ventana."
    return f"No encontré un control «{nombre}» en la ventana."


def _clic(auto, ctrl):
    p = ctrl.GetPattern(auto.PatternId.InvokePattern)
    if p is not None:
        p.Invoke()
        return
    p = ctrl.GetPattern(auto.PatternId.TogglePattern)
    if p is not None:
        p.Toggle()
        return
    p = ctrl.GetPattern(auto.PatternId.SelectionItemPattern)
    if p is not None:
        p.Select()
        return
    ctrl.Click()


def _escribir(auto, ctrl, texto):
    texto = "" if texto is None else str(texto)
    p = ctrl.GetPattern(auto.PatternId.ValuePattern)
    if p is not None:
        try:
            p.SetValue(texto)
            return
        except Exception:
            pass
    ctrl.Click()
    ctrl.SendKeys(texto)


def _una_linea(e):
    return (str(e).splitlines() or [""])[0][:120]


def actuar(accion, nombre, id=None, texto=None, titulo=None):
    """Hace clic o escribe en el control que se llama `nombre` (o el `id` de la última lectura)."""
    if accion not in ("clic", "escribir"):
        return "Acción desconocida: usá clic o escribir."
    try:
        auto = _auto()
    except ImportError:
        return FALTA
    with auto.UIAutomationInitializerInThread():
        v = _elegir(auto, titulo)
        if v is None:
            return f"No encontré la ventana {titulo!r}." if titulo else "No encontré la ventana al frente."
        antes = _firma(auto, v)
        ctrl = _del_cache(v, nombre, id) or _buscar(auto, v, nombre)
        if isinstance(ctrl, str):
            return ctrl
        try:
            if accion == "clic":
                _clic(auto, ctrl)
            else:
                _escribir(auto, ctrl, texto)
        except Exception as e:
            return f"No pude {accion} en «{nombre}»: {_una_linea(e)}"
        time.sleep(0.3)
        cambio = _firma(auto, v) != antes
        return f"Hecho: {accion} en «{nombre}»." + (" La ventana cambió." if cambio else " No vi cambios en la ventana.")


MARCO = r"""
import ctypes, sys, tkinter as tk
try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)  # mismas coordenadas físicas que UI Automation
except Exception:
    pass
x, y, w, h, seg = (int(a) for a in sys.argv[1:6])
r = tk.Tk(); r.overrideredirect(True); r.attributes("-topmost", True)
r.attributes("-transparentcolor", "magenta")  # lo transparente deja pasar los clics
r.geometry(f"{w + 12}x{h + 12}+{x - 6}+{y - 6}")
c = tk.Canvas(r, bg="magenta", highlightthickness=0); c.pack(fill="both", expand=True)
c.create_rectangle(3, 3, w + 9, h + 9, outline="#ff3b30", width=5)
r.after(seg * 1000, r.destroy); r.mainloop()
"""


def senalar(nombre, id=None, titulo=None, segundos=4):
    """Marca en pantalla, con un recuadro rojo por unos segundos, el control que se llama `nombre`. No hace clic."""
    import subprocess
    import sys
    try:
        auto = _auto()
    except ImportError:
        return FALTA
    with auto.UIAutomationInitializerInThread():
        v = _elegir(auto, titulo)
        if v is None:
            return f"No encontré la ventana {titulo!r}." if titulo else "No encontré la ventana al frente."
        ctrl = _del_cache(v, nombre, id) or _buscar(auto, v, nombre)
        if isinstance(ctrl, str):
            return ctrl
        try:
            r = ctrl.BoundingRectangle
            x, y, w, h = r.left, r.top, r.right - r.left, r.bottom - r.top
        except Exception as e:
            return f"No pude ubicar «{nombre}»: {_una_linea(e)}"
    if w <= 0 or h <= 0:
        return f"«{nombre}» no está visible en pantalla."
    subprocess.Popen([sys.executable, "-c", MARCO, str(x), str(y), str(w), str(h), str(int(segundos))],
                     creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    return f"Le marqué «{str(ctrl.Name).strip() or nombre}» en la pantalla con un recuadro rojo ({x}, {y})."
