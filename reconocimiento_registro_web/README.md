# Registro de personas y fotos

Página estática con el perfil visual sobrio de la web de reconocimiento: escudo y datos de la UNI, paleta granate/gris/arena y formularios simples.

## Contenido

- Captura de nombre y DNI de 8 dígitos.
- Selección múltiple de imágenes JPG, JPEG, PNG o BMP, con vista previa y opción para quitar cada foto.
- Tabla de personas desde Neon con numerador, DNI, nombre, cantidad de muestras faciales y fecha de registro.
- Carga de la lista al abrir la página y botón **Actualizar**.
- Lista de integrantes al final de la página.

La página no guarda las imágenes. Las envía a la API para extraer las muestras faciales; el navegador no se conecta directamente a Neon.

## Contrato esperado de la API

El frontend usa la base `https://programacionmia-fqdubdbvhqhchtbd.eastus2-01.azurewebsites.net/api` y espera:

- `GET /personas`: JSON con `personas`, una lista de `{ "dni", "nombre", "cantidad_muestras", "creado_en" }`.
- `POST /registrar_fotos`: `multipart/form-data` con `nombre`, `dni` y un campo repetido `fotos` por cada archivo.

El POST debe crear la persona si el DNI es nuevo o agregar muestras si ya existe. Puede responder, por ejemplo, `{ "muestras_registradas": 2, "omitidas": 1 }`.

Estos dos endpoints deben estar implementados y desplegados en Azure Functions para que el formulario y el listado operen completamente. En el despliegue de Azure también se debe permitir en CORS el origen exacto de esta página estática.

## Ejecutar en local

Desde esta carpeta, abre PowerShell y ejecuta:

```powershell
python -m http.server 8000
```

Abre `http://localhost:8000`. La petición del navegador a Azure requiere que `http://localhost:8000` esté incluido en CORS de la Function App.
