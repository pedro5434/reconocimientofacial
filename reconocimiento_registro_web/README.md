# Registro de personas con sus fotos

## Contenido

- Captura de nombre y DNI de 8 dígitos.
- Validación del nombre: de 2 a 30 caracteres, letras con tildes, espacios, guiones o apóstrofes.
- El DNI admite solo 8 dígitos y conserva ceros iniciales.
- Selección de una foto JPG, JPEG, PNG o BMP por registro.
- Tabla de personas desde Neon con numerador, DNI, nombre, cantidad de muestras faciales y fecha de registro.
- Carga de la lista al abrir la página y botón **Actualizar**.
- Ventana emergente para indicar resultado del proceso.

La página no guarda las imágenes. Las envía a la API para extraer las muestras faciales; el navegador no se conecta directamente a la BD Neon.

## Contrato esperado de la API

El frontend usa la base `https://programacionmia-fqdubdbvhqhchtbd.eastus2-01.azurewebsites.net/api`:

- `GET /personas`: JSON con `personas`, una lista de `{ "dni", "nombre", "cantidad_muestras", "creado_en" }`.
- `POST /registrar_fotos`: `multipart/form-data` con `nombre`, `dni` y un campo repetido `fotos` por cada archivo.

El POST solo registra personas nuevas. Si ya existe el DNI o el nombre, responde HTTP 409 con `codigo: "PERSONA_DUPLICADA"` y detalles por campo. Para fotos repetidas devuelve `duplicadas` y `detalle_duplicadas`; las fotos inválidas aparecen en `omitidas` y `detalle_omitidas`. El frontend presenta esos datos en una ventana emergente.

Estos dos endpoints deben estar implementados y desplegados en Azure Functions para que el formulario y el listado operen completamente. En el despliegue de Azure también se debe permitir en CORS el origen exacto de esta página estática.

## Ejecutar en local

Desde esta carpeta, abre PowerShell y ejecuta:

```powershell
python -m http.server 8000
```

Abre `http://localhost:8000`. La petición del navegador a Azure requiere que `http://localhost:8000` esté incluido en CORS de la Function App.
