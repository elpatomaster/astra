"""Código del autenticador (TOTP): vector de RFC 6238, ventana de +-30 s y un código no sirve dos veces."""
import base64
import unittest
from unittest import mock

import app_web

SECRETO = base64.b32encode(b"12345678901234567890").decode()


class TestTotp(unittest.TestCase):
    def test_vector_rfc6238(self):
        self.assertEqual(app_web.totp_codigo(SECRETO, 59 // 30), "287082")
        self.assertEqual(app_web.totp_codigo(SECRETO, 1111111109 // 30), "081804")

    def _con_kv(self):
        kv = {"totp:x": {"secreto": SECRETO, "activo": True, "ultimo": -1}}
        return kv, mock.patch.object(app_web.canal, "kv_leer", side_effect=lambda k, d=None: kv.get(k, d)), \
            mock.patch.object(app_web.canal, "kv_guardar", side_effect=lambda k, v: kv.__setitem__(k, v))

    def test_ventana_y_reuso(self):
        kv, leer, guardar = self._con_kv()
        with leer, guardar:
            self.assertTrue(app_web._totp_ok("x", "287 082", ahora=59))        # espacios tolerados
            self.assertFalse(app_web._totp_ok("x", "287082", ahora=59))        # ya usado
            self.assertFalse(app_web._totp_ok("x", "000000", ahora=59))
            self.assertFalse(app_web._totp_ok("x", "28708", ahora=59))
            self.assertTrue(app_web._totp_ok("x", "081804", ahora=1111111109 + 25))   # un paso adelante


if __name__ == "__main__":
    unittest.main()
