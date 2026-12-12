#!/usr/bin/env python3
"""Entrada mínima de Astra: levanta la app web (app_web.py) sin el resto del sistema.

El orquestador original (chat con modelos, herramientas, control de PCs) no está en esta versión pública;
aquí el "asistente" solo repite lo que escribís, para poder probar login, passkeys, push, avisos y el panel.
Variables: PANEL_HASH (obligatoria, ver `python3 panel_web.py`), APP_PUERTO (8768), APP_DOMINIO, DB_PATH.
"""
import threading

import app_web
import canal


def decir(texto, botones=False, teclado=None, chat=False, hilo="dia"):
    canal.avisar(texto, None, aviso=not chat, hilo=hilo)


def atender(texto, hilo="dia", humano=True):
    decir(f"Recibí: {texto}", chat=True, hilo=hilo)


def boton(m, boton_id):
    return {"texto": "Sin acciones en esta versión.", "estado": "ok"}


def vaciar(hilo="dia"):
    pass


def recuperar(hilo="dia"):
    pass


if __name__ == "__main__":
    app_web.iniciar(decir, atender, boton, vaciar, recuperar)
    threading.Event().wait()
