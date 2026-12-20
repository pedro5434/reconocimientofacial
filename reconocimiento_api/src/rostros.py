"""Extracción en memoria de embeddings SFace mediante YuNet y OpenCV."""

from __future__ import annotations

import hashlib
from functools import lru_cache
from pathlib import Path
from threading import Lock

import cv2
import numpy as np


# Calcula una huella exacta y otra visual sin conservar el archivo recibido.
def calcular_huellas_imagen(contenido: bytes) -> tuple[str, str]:
    """Devuelve SHA-256 y dHash de 64 bits de los píxeles decodificados."""
    sha256 = hashlib.sha256(contenido).hexdigest()
    imagen = cv2.imdecode(np.frombuffer(contenido, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
    if imagen is None:
        raise ValueError("OpenCV no pudo leer la imagen para calcular sus huellas.")

    reducida = cv2.resize(imagen, (9, 8), interpolation=cv2.INTER_AREA)
    bits = (reducida[:, 1:] > reducida[:, :-1]).reshape(-1)
    valor = 0
    for bit in bits:
        valor = (valor << 1) | int(bit)
    return sha256, f"{valor:016x}"


# [CURSO: PROGRAMACIÓN ORIENTADA A OBJETOS] El motor agrupa detección y extracción facial.
# Carga los modelos y calcula embeddings a partir de imágenes recibidas.
class MotorFacial:
    """Detecta el rostro mayor de una foto y genera su vector SFace."""

    # Localiza y carga YuNet y SFace desde la carpeta de modelos.
    def __init__(self, carpeta_modelos: Path | None = None):
        """Carga los modelos YuNet y SFace y prepara el bloqueo para uso concurrente."""
        raiz = Path(__file__).resolve().parents[1]
        self.carpeta_modelos = carpeta_modelos or (raiz / "models")
        detector_path = self.carpeta_modelos / "yunet.onnx"
        recognizer_path = self.carpeta_modelos / "sface.onnx"
        if not detector_path.is_file() or not recognizer_path.is_file():
            raise FileNotFoundError("No se encontraron yunet.onnx y sface.onnx en models/.")

        self.detector = cv2.FaceDetectorYN_create(
            str(detector_path), "", (320, 320), 0.6, 0.3, 5000
        )
        self.recognizer = cv2.FaceRecognizerSF_create(str(recognizer_path), "")
        self.lock = Lock()

    # Detecta el rostro mayor y devuelve su embedding SFace normalizado.
    def generar_embedding(self, contenido: bytes) -> np.ndarray:
        """Devuelve un vector normalizado; falla si la imagen no tiene rostro válido."""
        # [CURSO: NUMPY] El contenido binario se convierte en una matriz de imagen.
        imagen = cv2.imdecode(np.frombuffer(contenido, dtype=np.uint8), cv2.IMREAD_COLOR)
        if imagen is None:
            raise ValueError("OpenCV no pudo leer la imagen.")

        alto, ancho = imagen.shape[:2]
        if ancho * alto > 32_000_000:
            raise ValueError("La imagen supera el máximo de 32 megapíxeles.")

        with self.lock:
            self.detector.setInputSize((ancho, alto))
            _, rostros = self.detector.detect(imagen)
            if rostros is None or len(rostros) == 0:
                raise ValueError("YuNet no detectó un rostro.")

            rostro = max(rostros, key=lambda fila: float(fila[2] * fila[3]))
            imagen_alineada = self.recognizer.alignCrop(imagen, rostro)
            caracteristicas = self.recognizer.feature(imagen_alineada)
            vector = cv2.normalize(caracteristicas, None, norm_type=cv2.NORM_L2)

        vector = np.asarray(vector, dtype="<f4").reshape(-1)
        if vector.size != 128 or not np.isfinite(vector).all():
            raise ValueError("SFace generó un embedding inválido.")
        return vector


# Devuelve una instancia compartida del motor para reutilizar los modelos cargados.
@lru_cache(maxsize=1)
def obtener_motor_facial() -> MotorFacial:
    """Carga los modelos una vez por proceso de Azure Functions."""
    return MotorFacial()
