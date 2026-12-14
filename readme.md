# Reconocimiento facial en tiempo real

**Trabajo final del curso Programación para Machine Learning**  
**Maestría en Inteligencia Artificial — UNI**  
**MIA, 1.er ciclo, sección B — 2026-2**  
**Profesor:** Dr. Ernesto Bringas Masgo

## Descripción

Este proyecto integra una API en Python y dos páginas web estáticas para registrar personas y reconocer rostros en video en vivo. La detección y el reconocimiento se ejecutan en el navegador con OpenCV.js. La API consulta y registra los datos en Neon.

## Proyectos

- **`reconocimiento_api/`**: API desarrollada con Azure Functions y Python. Expone endpoints para obtener muestras faciales, consultar personas y registrar nuevas fotos.
- **`reconocimiento_registro_web/`**: interfaz estática para registrar personas y sus fotos, y consultar la lista registrada.
- **`reconocimiento_web/`**: interfaz estática que accede a la cámara, detecta rostros y busca coincidencias con las muestras obtenidas desde la API.

## Tecnologías

- Python 3.11 y Azure Functions
- OpenCV.js, YuNet y SFace
- Neon y PostgreSQL
- HTML, CSS y JavaScript

## Integrantes

| Apellidos | Nombres | Profesión |
|---|---|---|
| Garcia Capcha | Roberto Santos | Ingeniero Geólogo |
| Molleapaza Chura | Rodrigo Nestor | Ingeniero de Industrias alimentarias |
| Pacheco Abregu | Erika | Ingeniera Industrial |
| Vargas Pablo | Pedro Emilio | Ingeniero de Sistemas |

## Configuración general

1. Configurar la conexión a Neon como una variable de entorno de la API.
2. Desplegar la API en Azure Functions y configurar CORS para permitir los dominios de las dos páginas web.
3. Revisar que las direcciones de la API configuradas en las páginas web correspondan al endpoint desplegado.
4. Publicar las páginas web en un servidor estático o ejecutarlas desde un servidor local. Para las pruebas locales, se puede usar `python -m http.server 8000` desde la carpeta de la página y abrir `http://localhost:8000`.

## Consideraciones

- El navegador solicitará permiso para usar la cámara.
- Las fotos se procesan para obtener muestras faciales; el proyecto no necesita guardar las imágenes originales.