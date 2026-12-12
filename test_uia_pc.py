"""Test de uia_pc.py: las partes puras (formatear, es_riesgoso) y que sin uiautomation avise sin levantar."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import uia_pc


def main():
    assert "uiautomation" not in sys.modules, "uia_pc no debe importar uiautomation al cargar"

    txt = uia_pc.formatear("Spotify", "chrome.exe", [
        {"id": "e1", "tipo": "Button", "nombre": "Reproducir", "valor": None},
        {"id": "e2", "tipo": "Edit", "nombre": "Buscar", "valor": "y" * 100}], 0)
    lineas = txt.splitlines()
    assert lineas[0] == "Ventana: Spotify [chrome.exe]", lineas
    assert lineas[1] == "e1 Button: Reproducir", lineas
    assert lineas[2] == "e2 Edit: Buscar = " + "y" * 60, lineas
    assert len(lineas) == 3, lineas

    solo = uia_pc.formatear("A", "a.exe", [], 0)
    assert solo == "Ventana: A [a.exe]", solo
    assert "7" in uia_pc.formatear("A", "a.exe", [], 7).splitlines()[-1]
    assert "cortado" in uia_pc.formatear("A", "a.exe", [], -1).splitlines()[-1]

    for r in ("Eliminar conversación", "Enviar", "Pagar ahora", "Cerrar sesión", "Delete",
              "Sign out", "Confirmar compra", "Transferir", "Publicar post"):
        assert uia_pc.es_riesgoso(r), r
    for s in ("Reproducir", "Siguiente", "Buscar", "Volver", "Me gusta", "", None):
        assert not uia_pc.es_riesgoso(s), s

    # sin uiautomation en la PC: las funciones públicas avisan y no levantan
    sys.modules["uiautomation"] = None  # `import uiautomation` levanta ImportError
    try:
        assert uia_pc.leer_ventana() == uia_pc.FALTA
        assert uia_pc.leer_ventana("spotify", max_elem=5, tope_s=1.0) == uia_pc.FALTA
        assert uia_pc.actuar("clic", "Reproducir") == uia_pc.FALTA
        assert uia_pc.actuar("escribir", "Buscar", id="e1", texto="hola") == uia_pc.FALTA
        assert uia_pc.elegir_ventana() == uia_pc.FALTA
        assert uia_pc.senalar("Siete") == uia_pc.FALTA
    finally:
        del sys.modules["uiautomation"]

    print("UIA-OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
