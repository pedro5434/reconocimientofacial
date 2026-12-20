"""Validación de fotos y registro de embeddings recibidos por HTTP."""

from __future__ import annotations

import re
from pathlib import Path

from src.galeria import RepositorioNeon
from src.rostros import MotorFacial, calcular_huellas_imagen, obtener_motor_facial


MAXIMO_CUERPO_BYTES = 30 * 1024 * 1024
MAXIMO_FOTO_BYTES = 10 * 1024 * 1024
MAXIMO_FOTOS = 10
EXTENSIONES_ADMITIDAS = {".jpg", ".jpeg", ".png", ".bmp"}


# Informa validaciones fallidas de la solicitud con el estado HTTP apropiado.
class ErrorSolicitudRegistro(Exception):
    """Error validable de la solicitud, con estado HTTP para el handler."""

    # Guarda el mensaje, el código de respuesta y datos adicionales del error.
    def __init__(self, mensaje: str, codigo_http: int = 400, datos: dict | None = None):
        """Guarda el mensaje, el estado HTTP y los datos adicionales de validación."""
        super().__init__(mensaje)
        self.codigo_http = codigo_http
        self.datos = datos or {}


# [CURSO: PROGRAMACIÓN ORIENTADA A OBJETOS] El servicio concentra el flujo de registro.
# Procesa los campos y fotos de la solicitud y delega el guardado.
class ServicioRegistro:
    """Valida el multipart, calcula embeddings y guarda solo datos faciales."""

    # Configura el repositorio y, opcionalmente, el motor facial.
    def __init__(
        self,
        repositorio: RepositorioNeon | None = None,
        motor: MotorFacial | None = None,
    ):
        """Prepara el acceso a Neon y acepta un motor facial alternativo si se proporciona."""
        self.repositorio = repositorio or RepositorioNeon()
        self.motor = motor

    # Valida cada foto, obtiene embeddings y registra solo los resultados válidos.
    def registrar(self, req) -> dict:
        """Procesa fotos en memoria y registra la persona y embeddings en Neon."""
        if len(req.get_body()) > MAXIMO_CUERPO_BYTES:
            raise ErrorSolicitudRegistro("La solicitud supera el límite de 30 MB.", 413)

        content_type = req.headers.get("Content-Type", "")
        if not content_type.lower().startswith("multipart/form-data"):
            raise ErrorSolicitudRegistro(
                "Envía nombre, DNI y fotos usando multipart/form-data.", 415
            )

        # [CURSO: CADENAS] strip() limpia espacios de los campos ingresados.
        nombre = (req.form.get("nombre") or "").strip()
        dni = (req.form.get("dni") or "").strip()
        # [CURSO: ESTRUCTURAS DE CONTROL] Las condiciones rechazan datos vacíos o fuera de formato.
        if not nombre:
            raise ErrorSolicitudRegistro("El nombre es obligatorio.")
        if len(nombre) > 160:
            raise ErrorSolicitudRegistro("El nombre no debe superar 160 caracteres.")
        if not re.fullmatch(r"\d{8}", dni):
            raise ErrorSolicitudRegistro("El DNI debe contener exactamente 8 dígitos.")

        archivos = req.files.getlist("fotos")
        if not archivos:
            raise ErrorSolicitudRegistro("Adjunta al menos una foto.")
        if len(archivos) > MAXIMO_FOTOS:
            raise ErrorSolicitudRegistro(
                f"Puedes enviar como máximo {MAXIMO_FOTOS} fotos por solicitud.", 413
            )

        motor = self.motor or obtener_motor_facial()
        muestras = []
        omitidas = []

        # [CURSO: LISTAS] archivos es una colección de imágenes seleccionadas por la persona.
        # [CURSO: ESTRUCTURAS DE CONTROL] El ciclo acepta o descarta cada archivo por separado.
        for archivo in archivos:
            nombre_archivo = Path(archivo.filename or "foto").name
            extension = Path(nombre_archivo).suffix.lower()
            if extension not in EXTENSIONES_ADMITIDAS:
                omitidas.append({"archivo": nombre_archivo, "motivo": "Formato no admitido."})
                continue

            contenido = archivo.read()
            if not contenido:
                omitidas.append({"archivo": nombre_archivo, "motivo": "El archivo está vacío."})
                continue
            if len(contenido) > MAXIMO_FOTO_BYTES:
                omitidas.append({"archivo": nombre_archivo, "motivo": "Supera 10 MB."})
                continue

            try:
                embedding = motor.generar_embedding(contenido)
                sha256, hash_perceptual = calcular_huellas_imagen(contenido)
                muestras.append((nombre_archivo, embedding, sha256, hash_perceptual))
            # [CURSO: EXCEPCIONES] Un archivo defectuoso no detiene el resto del lote.
            except ValueError as error:
                omitidas.append({"archivo": nombre_archivo, "motivo": str(error)})

        if not muestras:
            raise ErrorSolicitudRegistro(
                "No se pudo registrar ninguna muestra facial.",
                422,
                {
                    "estado": "rechazado",
                    "codigo": "SIN_MUESTRAS_VALIDAS",
                    "muestras_registradas": 0,
                    "omitidas": len(omitidas),
                    "duplicadas": 0,
                    "detalle_omitidas": omitidas,
                    "detalle_duplicadas": [],
                },
            )

        cantidad, duplicadas = self.repositorio.guardar_registro(nombre, dni, muestras)
        return {
            "estado": "completado_con_omisiones" if omitidas or duplicadas else "completado",
            "dni": dni,
            "nombre": nombre,
            "muestras_registradas": cantidad,
            "omitidas": len(omitidas),
            "duplicadas": len(duplicadas),
            "detalle_omitidas": omitidas,
            "detalle_duplicadas": duplicadas,
            "fotos_guardadas": False,
        }
