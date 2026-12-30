from unittest import mock

from django.db import OperationalError
from django.test import TestCase, override_settings


@override_settings(SECURE_SSL_REDIRECT=False)
class HealthCheckTests(TestCase):
    def test_ok_sans_authentification(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})
        self.assertIn("no-cache", response["Cache-Control"])

    def test_head_accepte(self):
        self.assertEqual(self.client.head("/health").status_code, 200)

    def test_post_refuse(self):
        self.assertEqual(self.client.post("/health").status_code, 405)

    def test_503_si_base_indisponible(self):
        with mock.patch("api.health._check_database", side_effect=OperationalError("connexion refusée")):
            with self.assertLogs("api.health", level="ERROR"):
                response = self.client.get("/health")
        self.assertEqual(response.status_code, 503)
        # Aucune erreur interne exposée.
        self.assertEqual(response.json(), {"status": "error"})
