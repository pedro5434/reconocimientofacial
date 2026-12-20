"""Consulta Neon y prepara las muestras faciales para la web."""

from __future__ import annotations

import logging
import os
from datetime import datetime

import numpy as np
import psycopg2


MODELO_FACIAL = "opencv_sface_2021dec"
CANTIDAD_VALORES_EMBEDDING = 128
TAMANO_EMBEDDING_BYTES = CANTIDAD_VALORES_EMBEDDING * np.dtype("<f4").itemsize
UMBRAL_HASH_PERCEPTUAL = 4
# Credencial local opcional: pega aquí tu URL completa de Neon entre las comillas.
URL_NEON_EN_CODIGO = "xxxxxxxxxxxx"


# Representa fallos de conexión o consulta al acceder a Neon.
class ErrorGaleria(Exception):
    """Error entendible por el cliente al consultar la galería."""


# Indica que la solicitud intenta crear una persona con datos ya registrados.
class ErrorPersonaDuplicada(Exception):
    """Se lanza cuando el DNI o el nombre ya pertenecen a una persona."""

    # Conserva conflictos estructurados para que el handler los devuelva como JSON.
    def __init__(self, detalle: list[dict[str, str]]):
        """Guarda los campos duplicados y crea un mensaje general para logs."""
        self.detalle = detalle
        super().__init__("No se registró la persona porque el DNI o el nombre ya existen.")


# [CURSO: PROGRAMACIÓN ORIENTADA A OBJETOS] El repositorio encapsula el acceso a Neon.
# Ejecuta consultas y escrituras relacionadas con personas y muestras faciales.
class RepositorioNeon:
    """Responsable de obtener las filas de muestras desde PostgreSQL/Neon."""

    # Prepara la conexión con la URL recibida o la configuración del entorno.
    def __init__(self, url: str | None = None):
        """Configura la conexión a Neon desde el argumento o la configuración disponible."""
        # [CURSO: CADENAS] Se obtiene la URL de conexión desde la configuración del entorno.
        self.url = (
            url
            or URL_NEON_EN_CODIGO.strip()
            or os.getenv("NEON_DATABASE_URL")
            or os.getenv("DATABASE_URL")
        )
        if not self.url:
            raise ErrorGaleria("La conexión con Neon no está configurada.")

    # Recupera los embeddings del modelo activo junto con DNI y nombre.
    def consultar_muestras(self) -> list[tuple[str, str, bytes]]:
        # [CURSO: TUPLAS] Cada fila SQL se recibe como una tupla de campos relacionados.
        """Devuelve tuplas (DNI, nombre, embedding bytea) del modelo facial activo."""
        conexion = None
        try:
            conexion = psycopg2.connect(self.url)
            with conexion.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT p.dni, p.nombre, m.embedding
                    FROM muestras_faciales AS m
                    JOIN personas AS p ON p.dni = m.persona_dni
                    WHERE m.modelo = %s
                    ORDER BY p.nombre, m.id
                    """,
                    (MODELO_FACIAL,),
                )
                filas = cursor.fetchall()
            return filas
        except psycopg2.Error as error:
            raise ErrorGaleria(
                "No se pudieron obtener las muestras desde Neon."
            ) from error
        finally:
            if conexion is not None:
                conexion.close()

    # Crea o actualiza a la persona y guarda solo muestras nuevas en una transacción.
    def guardar_registro(
        self,
        nombre: str,
        dni: str,
        muestras: list[tuple[str, np.ndarray, str, str]],
    ) -> tuple[int, list[dict[str, str]]]:
        """Guarda (archivo, embedding, SHA-256, dHash) y devuelve las duplicadas."""
        conexion = None
        try:
            conexion = psycopg2.connect(self.url)
            with conexion:
                with conexion.cursor() as cursor:
                    # Serializa registros concurrentes para que la consulta de duplicados sea coherente.
                    cursor.execute(
                        "SELECT pg_advisory_xact_lock(hashtext('reconocimiento_muestras_dedup'))"
                    )
                    cursor.execute(
                        """
                        SELECT
                            EXISTS (SELECT 1 FROM personas WHERE dni = %s),
                            EXISTS (
                                SELECT 1 FROM personas
                                WHERE translate(
                                    lower(regexp_replace(btrim(nombre), '[[:space:]]+', ' ', 'g')),
                                    'áéíóúü', 'aeiouu'
                                ) = translate(
                                    lower(regexp_replace(btrim(%s), '[[:space:]]+', ' ', 'g')),
                                    'áéíóúü', 'aeiouu'
                                )
                            )
                        """,
                        (dni, nombre),
                    )
                    dni_existente, nombre_existente = cursor.fetchone()
                    conflictos = []
                    if dni_existente:
                        conflictos.append(
                            {
                                "campo": "dni",
                                "codigo": "DNI_YA_REGISTRADO",
                                "mensaje": "El DNI ya está registrado.",
                            }
                        )
                    if nombre_existente:
                        conflictos.append(
                            {
                                "campo": "nombre",
                                "codigo": "NOMBRE_YA_REGISTRADO",
                                "mensaje": "El nombre ya está registrado.",
                            }
                        )
                    if conflictos:
                        raise ErrorPersonaDuplicada(conflictos)

                    cursor.execute(
                        """
                        SELECT sha256, hash_perceptual
                        FROM muestras_faciales
                        WHERE sha256 IS NOT NULL OR hash_perceptual IS NOT NULL
                        """
                    )
                    huellas_conocidas = cursor.fetchall()
                    nuevas = []
                    duplicadas = []

                    # [CURSO: ESTRUCTURAS DE CONTROL] Compara cada archivo con Neon y el lote actual.
                    for nombre_archivo, embedding, sha256, hash_perceptual in muestras:
                        duplicado = None
                        for sha_existente, hash_existente in huellas_conocidas:
                            if sha_existente and sha_existente == sha256:
                                duplicado = (
                                    "sha256",
                                    "La foto ya fue registrada (contenido idéntico).",
                                )
                                break
                            if hash_existente and self._distancia_hamming(
                                hash_existente, hash_perceptual
                            ) <= UMBRAL_HASH_PERCEPTUAL:
                                duplicado = (
                                    "perceptual",
                                    "La foto es visualmente muy similar a una ya registrada.",
                                )
                                break

                        if duplicado:
                            duplicadas.append(
                                {
                                    "archivo": nombre_archivo,
                                    "tipo": duplicado[0],
                                    "codigo": (
                                        "FOTO_DUPLICADA_EXACTA"
                                        if duplicado[0] == "sha256"
                                        else "FOTO_VISUALMENTE_SIMILAR"
                                    ),
                                    "mensaje": duplicado[1],
                                }
                            )
                            continue

                        nuevas.append((embedding, sha256, hash_perceptual))
                        # Incluye fotos aceptadas del lote para evitar duplicados dentro de la solicitud.
                        huellas_conocidas.append((sha256, hash_perceptual))

                    if not nuevas:
                        return 0, duplicadas

                    cursor.execute(
                        "INSERT INTO personas (dni, nombre) VALUES (%s, %s)",
                        (dni, nombre),
                    )
                    for embedding, sha256, hash_perceptual in nuevas:
                        vector_bytes = np.asarray(embedding, dtype="<f4").reshape(-1).tobytes()
                        cursor.execute(
                            """
                            INSERT INTO muestras_faciales
                                (persona_dni, modelo, embedding, sha256, hash_perceptual)
                            VALUES (%s, %s, %s, %s, %s)
                            """,
                            (
                                dni,
                                MODELO_FACIAL,
                                psycopg2.Binary(vector_bytes),
                                sha256,
                                hash_perceptual,
                            ),
                        )
            return len(nuevas), duplicadas
        except psycopg2.Error as error:
            raise ErrorGaleria("No se pudo guardar el registro en Neon.") from error
        finally:
            if conexion is not None:
                conexion.close()

    # Cuenta bits distintos entre dos huellas dHash hexadecimales de 64 bits.
    @staticmethod
    def _distancia_hamming(primera: str, segunda: str) -> int:
        """Mide la diferencia entre dos dHash; valores pequeños indican similitud."""
        try:
            return (int(primera, 16) ^ int(segunda, 16)).bit_count()
        except (TypeError, ValueError):
            return 64

    # Recupera personas y cuenta sus muestras para la tabla de registro.
    def consultar_personas(self) -> list[tuple[str | None, str, int, datetime | None]]:
        """Devuelve DNI, nombre, número de muestras y fecha de registro."""
        conexion = None
        try:
            conexion = psycopg2.connect(self.url)
            with conexion.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT p.dni,
                           p.nombre,
                           COUNT(m.id)::INTEGER AS cantidad_muestras,
                           p.creado_en
                    FROM personas AS p
                    LEFT JOIN muestras_faciales AS m
                        ON m.persona_dni = p.dni
                       AND m.modelo = %s
                    GROUP BY p.dni, p.nombre, p.creado_en
                    ORDER BY p.nombre, p.dni
                    """,
                    (MODELO_FACIAL,),
                )
                filas = cursor.fetchall()
            return filas
        except psycopg2.Error as error:
            raise ErrorGaleria(
                "No se pudo obtener la lista de personas desde Neon."
            ) from error
        finally:
            if conexion is not None:
                conexion.close()


# [CURSO: PROGRAMACIÓN ORIENTADA A OBJETOS] El servicio aplica validaciones y arma la respuesta.
# Transforma las filas del repositorio al formato que consume la web.
class ServicioGaleria:
    """Valida y convierte los embeddings para que los use el navegador."""

    # Permite usar un repositorio existente o crear uno predeterminado.
    def __init__(self, repositorio: RepositorioNeon | None = None):
        """Usa el repositorio indicado o crea uno conectado a Neon."""
        self.repositorio = repositorio or RepositorioNeon()

    # Valida los embeddings y arma la respuesta de la galería facial.
    def obtener_muestras(self) -> dict:
        """Arma la respuesta JSON y omite embeddings corruptos o incompatibles."""
        # [CURSO: LISTAS Y DICCIONARIOS] Se acumulan muestras como lista de registros tipo diccionario.
        muestras = []
        omitidas = 0

        # [CURSO: ESTRUCTURAS DE CONTROL] El ciclo recorre las tuplas y salta las muestras inválidas.
        for persona_id, nombre, blob in self.repositorio.consultar_muestras():
            vector = self._decodificar_embedding(blob)
            if vector is None:
                omitidas += 1
                logging.warning("Se omitió una muestra inválida de persona_id=%s.", persona_id)
                continue

            muestras.append(
                {
                    "persona_id": persona_id,
                    "nombre": str(nombre).strip(),
                    # [CURSO: ALIASING, MUTABILIDAD Y CLONES] copy() separa el vector del buffer bytea.
                    "embedding": vector,
                }
            )

        return {
            "modelo": MODELO_FACIAL,
            "cantidad": len(muestras),
            "omitidas": omitidas,
            "muestras": muestras,
        }

    # Convierte las filas de personas en el resumen para la tabla web.
    def obtener_personas(self) -> dict:
        """Prepara las personas y el total de muestras para la tabla de registro."""
        personas = []
        # [CURSO: LISTAS Y DICCIONARIOS] Cada persona se representa como un diccionario JSON.
        for dni, nombre, cantidad_muestras, creado_en in self.repositorio.consultar_personas():
            personas.append(
                {
                    "dni": dni.strip() if dni else None,
                    "nombre": str(nombre).strip(),
                    "cantidad_muestras": int(cantidad_muestras),
                    "creado_en": creado_en.isoformat() if creado_en else None,
                }
            )

        return {"cantidad": len(personas), "personas": personas}

    # Decodifica y valida un embedding bytea como vector NumPy float32.
    @staticmethod
    def _decodificar_embedding(blob: bytes) -> np.ndarray | None:
        """Decodifica bytea como 128 float32; devuelve None si no es válido."""
        if blob is None or len(blob) != TAMANO_EMBEDDING_BYTES:
            return None

        # [CURSO: NUMPY] frombuffer interpreta el bytea como float32; copy() crea un clon modificable.
        vector = np.frombuffer(bytes(blob), dtype="<f4").copy()
        if vector.size != CANTIDAD_VALORES_EMBEDDING:
            return None
        if not np.isfinite(vector).all():
            return None
        return vector
