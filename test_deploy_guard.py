"""Tests de app_dev/deploy_guard.py con un ejecutor falso (carpeta temporal que simula /opt/asistente). No toca el server."""
import datetime
import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "app_dev"))
import deploy_guard as dg  # noqa: E402

SERV = ["asistente", "code-puente"]


def escenario(base):
    """local: a.py (nuevo), b.py (cambiado), app/ con sw.js v6; remoto: b.py viejo, app con sw.js v5."""
    base = Path(base)
    loc, estado = base / "local", {"servicios": {"asistente": "active", "code-puente": "active"}}
    (loc / "app").mkdir(parents=True)
    (loc / "a.py").write_text("print('nuevo')\r\n", encoding="utf-8", newline="")     # CRLF a propósito: se compara sin CR
    (loc / "b.py").write_text("print('b v2')\n", encoding="utf-8")
    (loc / "app" / "index.html").write_text("<html>v6</html>\n", encoding="utf-8")
    (loc / "app" / "sw.js").write_text('var VERSION = "astra-v6";\n', encoding="utf-8")
    (loc / "app" / "manifest.json").write_text("{}\n", encoding="utf-8")
    (loc / "app" / "AGENTS.md").write_text("no se sirve\n", encoding="utf-8")
    exe = dg.EjecutorFalso(base / "srv", estado)
    opt = exe.opt
    (opt / "app").mkdir(parents=True)
    (opt / "b.py").write_text("print('b v1')\n", encoding="utf-8")
    (opt / "app" / "index.html").write_text("<html>v5</html>\n", encoding="utf-8")
    (opt / "app" / "sw.js").write_text('var VERSION = "astra-v5";\n', encoding="utf-8")
    (opt / "app" / "manifest.json").write_text("{}\n", encoding="utf-8")
    g = dg.Guardia(exe, exe, loc, reintentos=1, pausa=0, espera=0)
    return g, exe, loc, opt, estado


def desplegar(loc, opt):
    """Lo que hace desplegar.sh: copia los .py cambiados y la app."""
    for n in ("a.py", "b.py"):
        (opt / n).write_bytes((loc / n).read_bytes())
    for n in ("index.html", "sw.js", "manifest.json"):
        (opt / "app" / n).write_bytes((loc / "app" / n).read_bytes())


def ok(res):
    return all(o for o, _ in res)


def fallas(res):
    return " | ".join(m for o, m in res if not o)


with tempfile.TemporaryDirectory() as d:
    # 1. camino sano
    g, exe, loc, opt, est = escenario(Path(d) / "sano")
    r = g.snapshot(["a.py", "b.py"], SERV)
    assert ok(r) and (opt / "py.prev" / "b.py").read_text(encoding="utf-8") == "print('b v1')\n", r
    assert not (opt / "py.prev" / "a.py").exists()            # a.py era nuevo: no hay copia previa
    man = json.loads((opt / "py.prev" / "MANIFIESTO.json").read_text(encoding="utf-8"))
    assert man["version_prev"] == "astra-v5" and man["servicios"] == SERV
    assert [(e["nombre"], e["existia"]) for e in man["py"]] == [("a.py", False), ("b.py", True)], man
    desplegar(loc, opt)
    r = g.verificar("astra-v6", SERV, ["a.py", "b.py"])
    assert ok(r), fallas(r)
    assert any("sin fuente de errores" in m for _, m in r)        # no existe /var/lib/asistente/errores: no falla
    assert any("/api/sesion" in m and "401" in m for _, m in r)
    # AGENTS.md no se compara: aunque falte en el server, da OK
    assert not (opt / "app" / "AGENTS.md").exists()

    # 2. .py con hash distinto -> falla -> revertir restaura y verifica
    (opt / "b.py").write_text("print('corrupto')\n", encoding="utf-8")
    r = g.verificar("astra-v6", SERV, ["a.py", "b.py"])
    assert not ok(r) and "b.py distinto" in fallas(r), r
    (opt / "app" / "sw.js").write_text('var VERSION = "astra-v5";\n', encoding="utf-8")   # desplegar.sh restaura app/ antes
    r = g.revertir()
    assert ok(r), fallas(r)
    assert (opt / "b.py").read_text(encoding="utf-8") == "print('b v1')\n" and not (opt / "a.py").exists()
    assert est["reinicios"] == SERV, est["reinicios"]

    # 3. servicio no active tras el reinicio -> verificar falla; la vuelta (sin hook) sí verifica
    g, exe, loc, opt, est = escenario(Path(d) / "serv")
    g.snapshot(["a.py", "b.py"], SERV)
    desplegar(loc, opt)
    est["servicios"]["asistente"] = "failed"
    r = g.verificar("astra-v6", SERV, ["a.py", "b.py"])
    assert not ok(r) and "servicio asistente: failed" in fallas(r), r
    (opt / "app" / "sw.js").write_text('var VERSION = "astra-v5";\n', encoding="utf-8")   # desplegar.sh restaura app/ antes
    r = g.revertir()
    assert ok(r), fallas(r)

    # 4. sw.js con versión equivocada -> falla
    g, exe, loc, opt, est = escenario(Path(d) / "ver")
    g.snapshot(["b.py"], SERV)
    desplegar(loc, opt)
    r = g.verificar("astra-v7", SERV, ["b.py"])
    assert not ok(r) and "se esperaba astra-v7" in fallas(r), r

    # 5. la vuelta atrás tampoco verifica (el servicio sigue caído tras reiniciar) -> rc != 0
    g, exe, loc, opt, est = escenario(Path(d) / "vuelta")
    g.snapshot(["a.py", "b.py"], SERV)
    desplegar(loc, opt)
    est["hook"] = lambda n: est["servicios"].__setitem__(n, "failed")
    r = g.revertir()
    assert not ok(r) and "servicio asistente: failed" in fallas(r), r
    assert dg.imprimir(r) == 1
    # y si la copia previa se perdió, también falla (no da por buena una vuelta que no pudo restaurar)
    g, exe, loc, opt, est = escenario(Path(d) / "vuelta2")
    g.snapshot(["b.py"], SERV)
    desplegar(loc, opt)
    (opt / "py.prev" / "b.py").unlink()
    r = g.revertir()
    assert not ok(r) and "b.py" in fallas(r), r

    # 6. snapshot vacío: solo manifiesto; revertir no toca ningún .py y reinicia los servicios
    g, exe, loc, opt, est = escenario(Path(d) / "vacio")
    r = g.snapshot([], ["asistente"])
    assert ok(r) and any("sin .py a pisar" in m for _, m in r), r
    assert json.loads((opt / "py.prev" / "MANIFIESTO.json").read_text(encoding="utf-8"))["py"] == []
    r = g.revertir()
    assert ok(r) and est["reinicios"] == ["asistente"], (fallas(r), est["reinicios"])
    # sin snapshot previo, revertir lo dice y falla
    g, exe, loc, opt, est = escenario(Path(d) / "sinman")
    r = g.revertir()
    assert not ok(r) and "MANIFIESTO" in fallas(r), r

    # 7. errores nuevos: solo cuentan los posteriores al inicio del deploy
    g, exe, loc, opt, est = escenario(Path(d) / "err")
    g.snapshot(["b.py"], SERV)
    desplegar(loc, opt)
    carpeta = exe.var / "errores"
    carpeta.mkdir(parents=True)
    ahora = datetime.datetime.now()
    arch = carpeta / f"errores-{ahora:%Y-%m}.jsonl"
    vieja = {"ts": (ahora - datetime.timedelta(hours=2)).isoformat(timespec="seconds"), "servicio": "asistente",
             "tipo": "X", "mensaje": "viejo", "traceback": ""}
    arch.write_text(json.dumps(vieja) + "\nbasura que no es json\n", encoding="utf-8")
    r = g.verificar("astra-v6", SERV, ["b.py"])
    assert ok(r) and any("ninguno nuevo" in m for _, m in r), r
    nueva = dict(vieja, ts=(ahora + datetime.timedelta(seconds=30)).isoformat(timespec="seconds"), mensaje="boom")
    with open(arch, "a", encoding="utf-8") as f:
        f.write(json.dumps(nueva) + "\n")
    r = g.verificar("astra-v6", SERV, ["b.py"])
    assert not ok(r) and "1 nuevos" in fallas(r) and "boom" in fallas(r), r

    # 8. registro del deploy (contrato con F5)
    jl = Path(d) / "deploys.jsonl"
    dg.registrar("astra-v6", ["a.py", "app/sw.js"], "revertido", "servicio asistente: failed", ruta=jl)
    dg.registrar("astra-v7", [], "ok", ruta=jl)
    lin = [json.loads(x) for x in jl.read_text(encoding="utf-8").splitlines()]
    assert [x["resultado"] for x in lin] == ["revertido", "ok"] and set(lin[0]) == {"ts", "version", "cambiados", "resultado", "causa"}
    assert lin[0]["cambiados"] == ["a.py", "app/sw.js"]
    os.environ["DEPLOYS_JSONL"] = str(jl)
    assert dg.main(["registrar", "--version", "astra-v8", "--cambiados", "x.py y.py", "--resultado", "revertido_falló"]) == 0
    assert json.loads(jl.read_text(encoding="utf-8").splitlines()[-1])["cambiados"] == ["x.py", "y.py"]

print("ok deploy_guard")
