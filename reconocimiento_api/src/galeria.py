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
# Credencial local opcional: pega aquí tu URL completa de Neon entre las comillas.
URL_NEON_EN_CODIGO = "xxxxxxxxxxxxxxxx"


# Representa fallos de conexión o consulta al acceder a Neon.
class ErrorGaleria(Exception):
    """Error entendible por el cliente al consultar la galería."""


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

    # Crea o actualiza a la persona y guarda sus embeddings en una transacción.
    def guardar_registro(
        self, nombre: str, dni: str, embeddings: list[np.ndarray]
    ) -> int:
        """Crea o actualiza a la persona e inserta embeddings en una transacción."""
        conexion = None
        try:
            conexion = psycopg2.connect(self.url)
            with conexion:
                with conexion.cursor() as cursor:
                    cursor.execute(
                        """
                        INSERT INTO personas (dni, nombre)
                        VALUES (%s, %s)
                        ON CONFLICT (dni) DO UPDATE
                        SET nombre = EXCLUDED.nombre
                        """,
                        (dni, nombre),
                    )
                    for embedding in embeddings:
                        vector_bytes = np.asarray(embedding, dtype="<f4").reshape(-1).tobytes()
                        cursor.execute(
                            """
                            INSERT INTO muestras_faciales (persona_dni, modelo, embedding)
                            VALUES (%s, %s, %s)
                            """,
                            (dni, MODELO_FACIAL, psycopg2.Binary(vector_bytes)),
                        )
            return len(embeddings)
        except psycopg2.Error as error:
            raise ErrorGaleria("No se pudo guardar el registro en Neon.") from error
        finally:
            if conexion is not None:
                conexion.close()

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
