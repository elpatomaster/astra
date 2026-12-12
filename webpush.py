"""Web Push (RFC 8030 + VAPID RFC 8292 + cifrado aes128gcm RFC 8291). Solo server; usa `cryptography` (apt python3-cryptography),
importada recien cuando se manda un push. Variables en /etc/asistente.env: VAPID_PRIVADA, VAPID_PUBLICA, VAPID_SUB (mailto:...).
Generarlas:  python3 webpush.py
"""
import base64
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import canal

TTL = 86400


def _b64e(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _b64d(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def configurado():
    return all(os.environ.get(k) for k in ("VAPID_PRIVADA", "VAPID_PUBLICA", "VAPID_SUB"))


def clave_publica():
    return os.environ["VAPID_PUBLICA"]


def generar_claves():
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    k = ec.generate_private_key(ec.SECP256R1())
    pub = k.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return _b64e(k.private_numbers().private_value.to_bytes(32, "big")), _b64e(pub)


def _jwt(endpoint):
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
    u = urllib.parse.urlparse(endpoint)
    cuerpo = ".".join(_b64e(json.dumps(x, separators=(",", ":")).encode()) for x in (
        {"typ": "JWT", "alg": "ES256"},
        {"aud": f"{u.scheme}://{u.netloc}", "exp": int(time.time()) + 12 * 3600, "sub": os.environ["VAPID_SUB"]}))
    clave = ec.derive_private_key(int.from_bytes(_b64d(os.environ["VAPID_PRIVADA"]), "big"), ec.SECP256R1())
    r, s = decode_dss_signature(clave.sign(cuerpo.encode(), ec.ECDSA(hashes.SHA256())))
    return cuerpo + "." + _b64e(r.to_bytes(32, "big") + s.to_bytes(32, "big"))


def cifrar(payload, p256dh, auth):
    """Cuerpo aes128gcm (un solo registro) para la suscripcion del navegador. `p256dh` y `auth` en base64url."""
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF
    ua_pub = _b64d(p256dh)
    ef = ec.generate_private_key(ec.SECP256R1())
    mi_pub = ef.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    compartido = ef.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_pub))
    ikm = HKDF(hashes.SHA256(), 32, _b64d(auth), b"WebPush: info\0" + ua_pub + mi_pub).derive(compartido)
    sal = os.urandom(16)
    cek = HKDF(hashes.SHA256(), 16, sal, b"Content-Encoding: aes128gcm\0").derive(ikm)
    nonce = HKDF(hashes.SHA256(), 12, sal, b"Content-Encoding: nonce\0").derive(ikm)
    cifrado = AESGCM(cek).encrypt(nonce, payload + b"\x02", None)   # 0x02: delimitador del ultimo registro
    return sal + (4096).to_bytes(4, "big") + bytes([len(mi_pub)]) + mi_pub + cifrado


def _post(url, cabeceras, cuerpo):
    """Devuelve el codigo HTTP (0 si no hubo conexion)."""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, cuerpo, cabeceras, method="POST"), timeout=10) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except OSError:
        return 0


def _mandar(endpoint, p256dh, auth, payload):
    cabeceras = {"Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", "TTL": str(TTL),
                 "Authorization": f"vapid t={_jwt(endpoint)}, k={clave_publica()}"}
    codigo = _post(endpoint, cabeceras, cifrar(payload, p256dh, auth))
    if codigo in (404, 410):   # el navegador dio de baja la suscripcion
        with canal.db() as c:
            c.execute("DELETE FROM suscripciones WHERE endpoint=?", (endpoint,))
    return codigo


def enviar(titulo, texto, mensaje_id, aviso_id, sincrono=False, extra=None, usuarios=("dueno",)):
    """Push a los dispositivos suscriptos de esos usuarios (por defecto, el dueño). En segundo plano (un push lento no frena
    el aviso). `extra`: campos para sw.js (modo Code)."""
    payload = json.dumps({"titulo": titulo, "texto": texto, "mensaje": mensaje_id, "aviso": aviso_id, **(extra or {})}, ensure_ascii=False).encode()
    with canal.db() as c:
        subs = [(f["endpoint"], f["p256dh"], f["auth"]) for f in c.execute("SELECT * FROM suscripciones") if f["usuario"] in usuarios]

    def tarea():
        for e, p, a in subs:
            try:
                _mandar(e, p, a, payload)
            except Exception as ex:  # noqa: BLE001
                print(f"webpush: {e[:40]}: {ex!r}", file=sys.stderr, flush=True)

    if sincrono:
        tarea()
    elif subs:
        threading.Thread(target=tarea, daemon=True).start()


if __name__ == "__main__":
    priv, pub = generar_claves()
    print(f"VAPID_PRIVADA={priv}\nVAPID_PUBLICA={pub}\nVAPID_SUB=mailto:admin@example.com")
