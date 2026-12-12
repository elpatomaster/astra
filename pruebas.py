import os
import re
import sqlite3
from datetime import date, datetime, time, timedelta

DB = os.environ.get("DB_PATH", os.path.join(os.path.dirname(__file__), "asistente.db"))
DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]

# bit -> (días antes de la prueba, hora del aviso)
AVISOS = {1: (7, time(19)), 2: (1, time(19)), 4: (0, time(7))}


class _Con(sqlite3.Connection):
    """`with` de sqlite solo hace commit; esta además cierra (si no, se filtran descriptores)."""
    def __exit__(self, *a):
        try:
            return super().__exit__(*a)
        finally:
            self.close()


def _db():
    c = sqlite3.connect(DB, factory=_Con)
    c.execute("CREATE TABLE IF NOT EXISTS pruebas (id INTEGER PRIMARY KEY, materia TEXT, "
              "fecha TEXT, enviados INTEGER DEFAULT 0)")
    c.execute("CREATE TABLE IF NOT EXISTS recordatorios (id INTEGER PRIMARY KEY, texto TEXT, "
              "cuando TEXT, enviado INTEGER DEFAULT 0)")
    for col in ("ALTER TABLE recordatorios ADD COLUMN diario INTEGER DEFAULT 0",
                "ALTER TABLE recordatorios ADD COLUMN repetir TEXT",
                "ALTER TABLE recordatorios ADD COLUMN sono TEXT"):
        try:  # migración de bases viejas
            c.execute(col)
        except sqlite3.OperationalError:
            pass
    return c


def vencidos(fecha, enviados, ahora):
    """Bitmask de avisos cuya hora ya pasó y todavía no se mandaron."""
    out = 0
    for bit, (dias, hora) in AVISOS.items():
        if not enviados & bit and ahora >= datetime.combine(fecha - timedelta(days=dias), hora):
            out |= bit
    return out


def fmt(fecha):
    return f"{DIAS[fecha.weekday()]} {fecha.day}/{fecha.month}"


def agregar(materia, fecha, ahora):
    # los avisos que ya pasaron al cargar se dan por enviados (no mandar el de 7 días atrasado)
    with _db() as c:
        c.execute("INSERT INTO pruebas (materia, fecha, enviados) VALUES (?,?,?)",
                  (materia, fecha.isoformat(), vencidos(fecha, 0, ahora)))


def listar(hoy):
    with _db() as c:
        rows = c.execute("SELECT id, materia, fecha FROM pruebas WHERE fecha >= ? ORDER BY fecha",
                         (hoy.isoformat(),)).fetchall()
    return [(i, m, date.fromisoformat(f)) for i, m, f in rows]


def buscar(materia, hoy):
    m = materia.lower()
    return [p for p in listar(hoy) if m in p[1].lower() or p[1].lower() in m]


def cambiar(id_, fecha, ahora):
    with _db() as c:
        c.execute("UPDATE pruebas SET fecha=?, enviados=? WHERE id=?",
                  (fecha.isoformat(), vencidos(fecha, 0, ahora), id_))


def borrar(id_):
    with _db() as c:
        c.execute("DELETE FROM pruebas WHERE id=?", (id_,))


def agregar_recordatorio(texto, cuando, diario=False, repetir=None):
    regla = repetir or ("diario" if diario else None)
    with _db() as c:
        c.execute("INSERT INTO recordatorios (texto, cuando, diario, repetir) VALUES (?,?,?,?)",
                  (texto, cuando.isoformat(), int(diario), regla))


_DIAS_NORM = {"lunes": 0, "martes": 1, "miercoles": 2, "jueves": 3, "viernes": 4,
              "sabado": 5, "domingo": 6}


def parse_repetir(texto):
    """Regla normalizada ('diario', 'laborables', 'dias:0,2,4', 'semanal', 'cada:N') o None.
    Tolera tildes y mayúsculas; ValueError si el texto no se entiende."""
    if texto is None:
        return None
    t = str(texto).lower().translate(str.maketrans("áéíóúü", "aeiouu")).strip()
    if not t:
        return None
    if t.startswith("cada"):
        resto = t[4:].strip()
        if resto in ("semana", "semanal", "7 dias"):
            return "semanal"
        if resto in ("hora", "una hora", "1 hora"):
            return "cada:1"
        m = re.match(r"(\d+)\s*horas?$", resto)
        if not m or int(m.group(1)) < 1:
            raise ValueError(f"no entiendo cada cuánto: {texto}")
        return f"cada:{int(m.group(1))}"
    if t in ("semanal", "semana"):
        return "semanal"
    for art in ("de ", "todos los ", "todas las "):
        if t.startswith(art):
            t = t[len(art):].strip()
    if t in ("diario", "dia", "dias", "los dias", "cada dia", "a diario"):
        return "diario"
    if t in ("laborables", "dias laborables", "entre semana", "lunes a viernes"):
        return "laborables"
    dias = _dias_de(t)
    if not dias:
        raise ValueError(f"no entiendo la frecuencia: {texto}")
    return "diario" if len(dias) == 7 else "dias:" + ",".join(str(d) for d in dias)


def _dias_de(texto):
    """[weekday] de 'lunes, miércoles y viernes' o 'los sábados y domingos'; None si no son días."""
    idx = []
    for parte in re.split(r"[,;]| y | e ", texto):
        p = parte.strip()
        for art in ("todos los ", "todas las ", "los ", "las ", "el ", "la "):
            if p.startswith(art):
                p = p[len(art):].strip()
        p = p[:-1] if p.endswith("s") and p[:-1] in _DIAS_NORM else p
        if p not in _DIAS_NORM:
            return None
        idx.append(_DIAS_NORM[p])
    return sorted(set(idx))


def regla_texto(regla):
    """La regla en castellano, para mostrarle al usuario."""
    if not regla:
        return ""
    if regla == "diario":
        return "todos los días"
    if regla == "laborables":
        return "de lunes a viernes"
    if regla == "semanal":
        return "todas las semanas"
    if regla.startswith("dias:"):
        ds = [DIAS[int(x)] for x in regla[5:].split(",")]
        return "los " + ds[0] if len(ds) == 1 else "los " + ", ".join(ds[:-1]) + " y " + ds[-1]
    if regla.startswith("cada:"):
        n = int(regla[5:])
        return "cada hora" if n == 1 else f"cada {n} horas"
    return ""


def _cumple(dia, regla, cuando):
    if regla == "diario":
        return True
    if regla == "laborables":
        return dia.weekday() < 5
    if regla == "semanal":
        return dia.weekday() == cuando.weekday()
    return dia.weekday() in [int(x) for x in regla[5:].split(",")]


def proxima(cuando, regla, ahora=None):
    """Primera ocurrencia de la regla estrictamente posterior a `cuando`, a la misma hora.
    Con `ahora`, sigue avanzando hasta quedar en el futuro (salta lo perdido)."""
    if regla.startswith("cada:"):
        paso = timedelta(hours=int(regla[5:]))
        sig = cuando + paso
        while ahora is not None and sig <= ahora:
            sig += paso
        return sig
    sig = cuando + timedelta(days=1)
    for _ in range(4000):
        if _cumple(sig, regla, cuando) and (ahora is None or sig > ahora):
            return sig
        sig += timedelta(days=1)
    raise ValueError(f"regla inválida: {regla}")


def despertar(ahora, minutos, texto):
    """Agenda el aviso de despertar, una sola vez por día. False si hoy ya hay uno."""
    with _db() as c:
        if c.execute("SELECT 1 FROM recordatorios WHERE texto=? AND cuando>=?",
                     (texto, ahora.date().isoformat())).fetchone():
            return False
    agregar_recordatorio(texto, ahora + timedelta(minutes=minutos))
    return True


def recordatorios_pendientes(ahora):
    """[texto] de recordatorios vencidos: cada uno avisa UNA vez; los que se repiten pasan a la
    próxima ocurrencia posterior a `ahora` (sin acumular) y los de una vez quedan enviados."""
    with _db() as c:
        rows = c.execute("SELECT id, texto, cuando, diario, repetir FROM recordatorios "
                         "WHERE enviado=0 AND cuando<=?", (ahora.isoformat(),)).fetchall()
        for i, _, cuando, diario, repetir in rows:
            regla = repetir or ("diario" if diario else None)
            if regla:
                sig = proxima(datetime.fromisoformat(cuando), regla, ahora)
                c.execute("UPDATE recordatorios SET cuando=?, sono=? WHERE id=?",
                          (sig.isoformat(), ahora.isoformat(), i))
            else:
                c.execute("UPDATE recordatorios SET enviado=1, sono=? WHERE id=?", (ahora.isoformat(), i))
    return [t for _, t, *_ in rows]


def recordatorios_activos():
    """[(id, texto, cuando, diario, repetir)] de los que todavía van a sonar. `repetir` es la regla efectiva."""
    with _db() as c:
        rows = c.execute("SELECT id, texto, cuando, diario, repetir FROM recordatorios WHERE enviado=0 ORDER BY cuando").fetchall()
    return [(i, t, datetime.fromisoformat(w), bool(d), r or ("diario" if d else None)) for i, t, w, d, r in rows]


def borrar_recordatorio(id_):
    with _db() as c:
        c.execute("DELETE FROM recordatorios WHERE id=?", (id_,))


def hacer_recordatorio(id_):
    """Lo da por hecho: uno de una vez deja de sonar; uno que se repite pasa a la próxima ocurrencia."""
    with _db() as c:
        f = c.execute("SELECT cuando, diario, repetir FROM recordatorios WHERE id=? AND enviado=0", (id_,)).fetchone()
        if not f:
            return
        regla = f[2] or ("diario" if f[1] else None)
        if regla:
            sig = proxima(datetime.fromisoformat(f[0]), regla)
            c.execute("UPDATE recordatorios SET cuando=? WHERE id=?", (sig.isoformat(), id_))
        else:
            c.execute("UPDATE recordatorios SET enviado=1 WHERE id=?", (id_,))


def posponer_recordatorio(id_, cuando):
    with _db() as c:
        c.execute("UPDATE recordatorios SET cuando=? WHERE id=? AND enviado=0", (cuando.isoformat(), id_))


def ultimo_sonado(ahora, ventana_min=30):
    """Id del último recordatorio que sonó dentro de la ventana, o None."""
    desde = (ahora - timedelta(minutes=ventana_min)).isoformat()
    with _db() as c:
        f = c.execute("SELECT id FROM recordatorios WHERE sono IS NOT NULL AND sono>=? AND sono<=? "
                      "ORDER BY sono DESC, id DESC LIMIT 1", (desde, ahora.isoformat())).fetchone()
    return f[0] if f else None


def posponer_ultimo(ahora, minutos):
    """Pospone el último que sonó: (texto, nuevo_cuando), o None si no hubo.
    Uno de una vez se reactiva; uno que se repite conserva su próxima ocurrencia y recibe una copia de una vez."""
    minutos = int(minutos)
    if not 1 <= minutos <= 1440:
        raise ValueError("los minutos tienen que ser entre 1 y 1440")
    id_ = ultimo_sonado(ahora)
    if id_ is None:
        return None
    nuevo = ahora + timedelta(minutes=minutos)
    with _db() as c:
        f = c.execute("SELECT texto, diario, repetir FROM recordatorios WHERE id=?", (id_,)).fetchone()
        if not f:
            return None
        texto, diario, repetir = f
        if repetir or diario:
            c.execute("INSERT INTO recordatorios (texto, cuando, diario, repetir) VALUES (?,?,0,?)",
                      (texto, nuevo.isoformat(), None))
            c.execute("UPDATE recordatorios SET sono=NULL WHERE id=?", (id_,))
        else:
            c.execute("UPDATE recordatorios SET enviado=0, cuando=?, sono=NULL WHERE id=?",
                      (nuevo.isoformat(), id_))
    return (texto, nuevo)


def avisos_pendientes(ahora):
    """[(id, texto)] de avisos para mandar ahora, ya marcados como enviados."""
    out = []
    with _db() as c:
        for i, m, f, env in c.execute("SELECT id, materia, fecha, enviados FROM pruebas").fetchall():
            fecha = date.fromisoformat(f)
            if fecha < ahora.date():
                continue
            due = vencidos(fecha, env, ahora)
            if due:
                c.execute("UPDATE pruebas SET enviados=? WHERE id=?", (env | due, i))
                out.append((i, f"Che, no te olvides de estudiar para la prueba de {m} ({fmt(fecha)})"))
    return out
