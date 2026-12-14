# API de reconocimiento facial

La Function `obtener_muestras` expone `GET /api/muestras`. Consulta en Neon las filas de `muestras_faciales` cuyo modelo es `opencv_sface_2021dec`, valida el `bytea` y devuelve cada embedding como 128 números JSON.

La Function `obtener_personas` expone `GET /api/personas`. Devuelve DNI, nombre, cantidad de muestras del modelo SFace y fecha de registro para la tabla de la web.

La Function `registrar_fotos` expone `POST /api/registrar_fotos`. Recibe `multipart/form-data` con `nombre`, `dni` y uno o más archivos bajo el campo `fotos`. YuNet busca el rostro mayor de cada imagen y SFace calcula el embedding. Las imágenes se procesan en memoria y no se guardan; Neon recibe la persona y solo las muestras faciales válidas. Si el DNI ya existe, agrega las nuevas muestras a esa persona.

## Esquema de Neon

Los tres handlers usan el esquema nuevo de `schema.sql`: `personas.dni` es la clave primaria y `muestras_faciales.persona_dni` es su clave foránea. El esquema no conserva la ruta ni el archivo original. Después de eliminar manualmente las tablas anteriores en Neon, ejecuta `schema.sql` antes de iniciar el registro. El archivo no contiene instrucciones `DROP`.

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
