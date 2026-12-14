# Página estática de reconocimiento facial

La cabecera identifica el trabajo con la Maestría en Inteligencia Artificial de la UNI. Usa el escudo institucional publicado por el portal CRIS-UNI y los colores del manual de identidad: granate `#711610`, gris `#9A999D` y beige arena `#E6D9AA`.

Prototipo de reconocimiento en vivo con YuNet + SFace. Al pulsar **Iniciar captura**, el navegador:

1. Consulta una vez la galería de embeddings a la API Python.
2. Carga los modelos ONNX de `assets/models/` y OpenCV.js.
3. Solicita acceso a la cámara y procesa fotogramas localmente.
4. Compara cada embedding con las muestras cargadas usando similitud coseno y umbral `0.363`.

Al final de la página se muestra la lista de integrantes del equipo.

Los fotogramas nunca se envían a la API. La URL configurada es solo el endpoint de lectura de muestras; no pongas credenciales de Neon en esta carpeta estática.

## Iniciar captura

El botón **Iniciar captura** consulta la galería en la API de Azure y luego activa la cámara y el reconocimiento local en el navegador.

## Ejecutar en local

Desde esta carpeta:

```powershell
python -m http.server 8000
```

Abre `http://localhost:8000` en Chrome o Edge y permite el acceso a la cámara. OpenCV.js se carga desde `https://docs.opencv.org/5.x/opencv.js`; por eso el primer inicio requiere Internet. Los modelos YuNet y SFace están incluidos en `assets/models/`.

## Contrato del endpoint de galería

Por defecto, el frontend hace un `GET` a `https://programacionmia-fqdubdbvhqhchtbd.eastus2-01.azurewebsites.net/api/muestras`. La API debe habilitar CORS para el origen de la página y devolver las plantillas como valores numéricos JSON, por ejemplo:

```json
{
  "muestras": [
    {
      "persona_id": 12,
      "nombre": "Nombre de ejemplo",
      "embedding": [0.01, -0.02, 0.03]
    }
  ]
}
```

Cada `embedding` debe contener **128 valores `float32`** decodificados desde el `bytea` de Neon. La API debe devolver todas las muestras para el modelo `opencv_sface_2021dec`; el navegador normaliza cada vector antes de compararlo. No devuelvas `ruta_imagen`, DNI ni otros datos que no sean necesarios. Una respuesta de galería completa debe tener `embedding` con 128 valores por muestra.

La tabla guarda varias muestras por persona. El cliente calcula la similitud contra cada una y presenta el mejor resultado que alcance el umbral.

## Compatibilidad del runtime

La compilación de OpenCV.js debe incluir `FaceDetectorYN` y DNN (`cv.readNet`). El código comprueba `FaceDetectorYN` al iniciar; si el archivo publicado por OpenCV no lo incluye, habrá que servir una compilación propia con esa API habilitada. La alineación facial de cinco puntos replica el procedimiento de SFace y las muestras registradas en el proyecto Python.

El endpoint `/api/muestras` aún debe implementarse en Azure Functions para consultar Neon y convertir el contenido `bytea` a listas de 128 números. La web estática no consulta Neon directamente.
