"""Conversión recursiva de tipos NumPy a tipos admitidos por JSON."""

from __future__ import annotations

import numpy as np


# Convierte valores anidados de Python y NumPy a tipos serializables como JSON.
def convertir_a_json(valor):
    """Convierte recursivamente diccionarios, listas y arreglos NumPy."""
    # [CURSO: RECURSIVIDAD Y DICCIONARIOS] La función se llama para cada valor anidado.
    if isinstance(valor, dict):
        return {str(clave): convertir_a_json(elemento) for clave, elemento in valor.items()}
    if isinstance(valor, (list, tuple)):
        return [convertir_a_json(elemento) for elemento in valor]
    if isinstance(valor, np.ndarray):
        return convertir_a_json(valor.tolist())
    if isinstance(valor, np.generic):
        return convertir_a_json(valor.item())
    return valor
