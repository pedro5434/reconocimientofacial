"""Punto de entrada HTTP de la API de reconocimiento facial."""

from __future__ import annotations

import json
import logging

import azure.functions as func

from src.galeria import ErrorGaleria, ErrorPersonaDuplicada, ServicioGaleria
from src.json_utils import convertir_a_json
from src.registro import ErrorSolicitudRegistro, ServicioRegistro


app = func.FunctionApp(http_auth_level=func.AuthLevel.ANONYMOUS)


# [CURSO: FUNCIONES] Encapsula la creación de respuestas JSON reutilizables.
# Convierte los datos de la aplicación en una respuesta HTTP con formato JSON.
def respuesta_json(datos: dict, codigo_http: int = 200) -> func.HttpResponse:
    """Convierte estructuras Python/NumPy en una respuesta JSON HTTP."""
    contenido = json.dumps(
        convertir_a_json(datos), ensure_ascii=False, allow_nan=False
    )
    return func.HttpResponse(
        contenido,
        status_code=codigo_http,
        mimetype="application/json",
        charset="utf-8",
    )


# Consulta embeddings de Neon para la web de reconocimiento.
@app.route(route="muestras", methods=["GET"])
def obtener_muestras(req: func.HttpRequest) -> func.HttpResponse:
    """Entrega la galería de embeddings que consume la página web."""
    del req  # Este endpoint GET no requiere parámetros.
    # [CURSO: ESTRUCTURAS DE CONTROL] try/except determina la respuesta según el resultado.
    # [CURSO: EXCEPCIONES] ErrorGaleria evita exponer detalles internos al cliente.
    try:
        datos = ServicioGaleria().obtener_muestras()
        return respuesta_json(datos)
    except ErrorGaleria as error:
        logging.exception("No se pudo preparar la obtención de muestras faciales.")
        return respuesta_json({"error": str(error)}, codigo_http=500)


# Consulta el resumen de personas para la página de registro.
@app.route(route="personas", methods=["GET"])
def obtener_personas(req: func.HttpRequest) -> func.HttpResponse:
    """Devuelve la lista resumida que muestra la página de registro."""
    del req
    try:
        datos = ServicioGaleria().obtener_personas()
        return respuesta_json(datos)
    except ErrorGaleria as error:
        logging.exception("No se pudo consultar la lista de personas.")
        return respuesta_json({"error": str(error)}, codigo_http=500)


# [CURSO: FUNCIONES] El handler recibe la solicitud y delega el registro al servicio.
# Valida una solicitud con fotos y devuelve el resultado del registro.
@app.route(route="registrar_fotos", methods=["POST"])
def registrar_fotos(req: func.HttpRequest) -> func.HttpResponse:
    """Registra una persona nueva y sus fotos como embeddings faciales."""
    try:
        datos = ServicioRegistro().registrar(req)
        codigo_http = 201 if datos["muestras_registradas"] else 200
        return respuesta_json(datos, codigo_http=codigo_http)
    except ErrorSolicitudRegistro as error:
        return respuesta_json(
            {"error": str(error), **error.datos}, codigo_http=error.codigo_http
        )
    except ErrorPersonaDuplicada as error:
        return respuesta_json(
            {
                "estado": "rechazado",
                "codigo": "PERSONA_DUPLICADA",
                "error": str(error),
                "detalle": error.detalle,
            },
            codigo_http=409,
        )
    except ErrorGaleria as error:
        logging.exception("No se pudo guardar el registro facial.")
        return respuesta_json({"error": str(error)}, codigo_http=500)
    except Exception:
        logging.exception("Error inesperado al procesar las fotos recibidas.")
        return respuesta_json(
            {"error": "Ocurrió un error interno al procesar las fotos."},
            codigo_http=500,
        )
