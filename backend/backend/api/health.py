"""Endpoint de santé pour la surveillance externe (UptimeRobot)."""
import logging

from django.db import connection, transaction
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_safe

logger = logging.getLogger(__name__)

# Délai maximal accordé à la requête de contrôle (PostgreSQL).
DB_STATEMENT_TIMEOUT_MS = 2000


def _check_database():
    with transaction.atomic():
        with connection.cursor() as cursor:
            if connection.vendor == "postgresql":
                cursor.execute(f"SET LOCAL statement_timeout = {DB_STATEMENT_TIMEOUT_MS}")
            cursor.execute("SELECT 1")
            cursor.fetchone()


@never_cache
@require_safe
def health(request):
    """200 {"status": "ok"} si l'application et la base répondent, sinon 503.

    Sans authentification ; ne révèle ni version, ni configuration, ni erreur.
    """
    try:
        _check_database()
    except Exception:
        logger.exception("Healthcheck : base de données indisponible")
        return JsonResponse({"status": "error"}, status=503)
    return JsonResponse({"status": "ok"})
