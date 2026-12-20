# API de reconocimiento facial

La Function `obtener_muestras` expone `GET /api/muestras`. Consulta en Neon las filas de `muestras_faciales` cuyo modelo es `opencv_sface_2021dec`, valida el `bytea` y devuelve cada embedding como 128 números JSON.

La Function `obtener_personas` expone `GET /api/personas`. Devuelve DNI, nombre, cantidad de muestras del modelo SFace y fecha de registro para la tabla de la web.

La Function `registrar_fotos` expone `POST /api/registrar_fotos`. Recibe `multipart/form-data` con `nombre`, `dni` y uno o más archivos bajo el campo `fotos`. YuNet busca el rostro mayor de cada imagen y SFace calcula el embedding. Las imágenes se procesan en memoria y no se guardan; Neon recibe la persona, las muestras faciales y dos huellas de cada foto. El registro se rechaza con HTTP 409 si el DNI o el nombre ya existen. La comparación del nombre ignora mayúsculas, tildes en vocales y espacios repetidos; `n` y `ñ` siguen siendo diferentes.

Antes de insertar, la API calcula SHA-256 de los bytes del archivo y un dHash de 64 bits de sus píxeles. SHA-256 detecta el mismo archivo; el dHash omite fotos visualmente muy parecidas cuando su distancia de Hamming es de hasta 4 bits. Las huellas se comparan con Neon y entre las fotos de la misma solicitud. La respuesta incluye `duplicadas` y `detalle_duplicadas`, con el archivo, el tipo de coincidencia y un código para cada foto.

Si el DNI o el nombre ya existe, el endpoint responde HTTP 409 con `codigo: "PERSONA_DUPLICADA"` y una lista `detalle` que identifica el campo (`dni` o `nombre`) y su código específico. Cuando no hay colisión de persona pero sí fotos duplicadas, devuelve la cantidad y el detalle de esas fotos junto con las muestras nuevas registradas.

## Esquema de Neon

Los tres handlers usan el esquema de `schema.sql`: `personas.dni` es la clave primaria y `muestras_faciales.persona_dni` es su clave foránea. El esquema no conserva la ruta ni el archivo original. Para una base nueva, ejecuta `schema.sql`.

`GET /api/personas` devuelve, por ejemplo, `{ "cantidad": 1, "personas": [{ "dni": "73248916", "nombre": "Pedro Vargas", "cantidad_muestras": 2, "creado_en": "2026-12-12T02:34:18+00:00" }] }`.

## Estructura

- `function_app.py`: ruta HTTP y formato de respuesta.
- `src/galeria.py`: acceso a Neon, consulta y persistencia de embeddings.
- `src/registro.py`: validación de formulario y procesamiento de archivos.
- `src/rostros.py`: YuNet/SFace para calcular embeddings.
- `models/`: modelos ONNX YuNet y SFace requeridos por la Function.
- `schema.sql`: tablas sin almacenamiento de fotos originales.
- `src/json_utils.py`: conversión recursiva de valores NumPy a tipos JSON.
- `requirements.txt`: dependencias necesarias para ejecutar la Function.

La conexión se toma de `URL_NEON_EN_CODIGO` en `src/galeria.py`; si la dejas vacía, se usa `NEON_DATABASE_URL` o `DATABASE_URL` del entorno.

## Temas del curso aplicados

- **Estructuras de control:** validación de tamaños, valores finitos y filas inválidas.
- **Cadenas:** lectura de variables de entorno, limpieza de nombres y mensajes JSON.
- **Funciones:** handlers HTTP, conversión JSON, validación y preparación de embeddings.
- **Tuplas, listas y diccionarios:** filas SQL, colección de muestras y contrato de respuesta.
- **Aliasing, mutabilidad y clones:** `ndarray.copy()` separa el vector mutable del buffer binario original.
- **Recursividad:** `convertir_a_json` convierte estructuras anidadas de diccionarios, listas, tuplas y arreglos NumPy.
- **Excepciones:** errores de configuración, consulta y validación se convierten en respuestas HTTP controladas.
- **Programación orientada a objetos:** `RepositorioNeon`, `ServicioGaleria`, `ServicioRegistro` y `MotorFacial` separan sus responsabilidades.
- **NumPy:** decodifica, valida y representa los embeddings como `float32`.

Pandas, Matplotlib y Seaborn son útiles en el notebook para análisis y visualización, pero no forman parte de esta API: el endpoint solo consulta Neon y responde JSON.
