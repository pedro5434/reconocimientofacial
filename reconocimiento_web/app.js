const DEFAULT_API_URL = "https://programacionmia-fqdubdbvhqhchtbd.eastus2-01.azurewebsites.net/api/muestras";
const MODEL_PATHS = {
  detector: "assets/models/yunet.onnx",
  recognizer: "assets/models/sface.onnx",
};
const SIMILARITY_THRESHOLD = 0.363;

const video = document.querySelector("#camera");
const stage = document.querySelector("#video-stage");
const frameCanvas = document.querySelector("#frame-canvas");
const overlayCanvas = document.querySelector("#overlay-canvas");
const startButton = document.querySelector("#start-button");
const stopButton = document.querySelector("#stop-button");
const note = document.querySelector("#camera-note");
const liveIndicator = document.querySelector("#live-indicator");
const frameBadge = document.querySelector("#frame-badge");
let cameraStream = null;
let analysisTimer = null;
let lastVideoTime = -1;
let cvRuntime = null;
let detector = null;
let recognizer = null;
let gallery = [];
let analysisInProgress = false;
// CAMBIO FUTURO: recordar qué DNI ya generaron una petición en esta sesión.
// const personasProcesadasEnSesion = new Set();

// CAMBIO FUTURO: la API debe exponer POST /api/registrar_reconocimiento.
// Ese endpoint guardaría el DNI identificado y la fecha/hora en Neon.
// const RECOGNITION_LOG_URL = "https://<tu-function-app>/api/registrar_reconocimiento";

// CAMBIO FUTURO: enviar la identificación sin bloquear analyzeFrame().
// async function reportarReconocimiento(persona) {
//   const dni = String(persona.id);
//   if (personasProcesadasEnSesion.has(dni)) return;
//   personasProcesadasEnSesion.add(dni); // Se marca antes del await para evitar peticiones concurrentes.
//   const response = await fetch(RECOGNITION_LOG_URL, {
//     method: "POST",
//     headers: { "Content-Type": "application/json" },
//     body: JSON.stringify({ dni }),
//   });
//   if (!response.ok) throw new Error(`La API respondió HTTP ${response.status}.`);
// }

function setMessage(message, isError = false) {
  note.textContent = message;
  note.classList.toggle("error", isError);
}

function setResult({ state = "ESPERANDO", label = "Sin análisis", name = "—", score = null, message = "", kind = "" } = {}) {
  const stateElement = document.querySelector("#result-state");
  stateElement.textContent = state;
  stateElement.className = `result-state ${kind}`.trim();
  document.querySelector("#result-label").textContent = label;
  document.querySelector("#result-name").textContent = name;
  document.querySelector("#result-score").textContent = Number.isFinite(score) ? `${Math.round(score * 100)}%` : "—";
  document.querySelector("#confidence-fill").value = Number.isFinite(score) ? Math.max(0, Math.min(score, 1) * 100) : 0;
  document.querySelector("#result-message").textContent = message;
}

function decodeEmbedding(raw) {
  let values;
  if (Array.isArray(raw)) {
    values = raw;
  } else if (typeof raw === "string") {
    const hex = raw.charCodeAt(0) === 92 && raw[1] === "x" ? raw.slice(2) : raw;
    if (!/^[0-9a-f]+$/i.test(hex) || hex.length !== 512 * 2) return null;
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    const view = new DataView(bytes.buffer);
    values = Array.from({ length: 128 }, (_, i) => view.getFloat32(i * 4, true));
  } else {
    return null;
  }
  if (values.length !== 128 || !values.every(Number.isFinite)) return null;
  const norm = Math.hypot(...values);
  if (!norm) return null;
  return Float32Array.from(values, (value) => value / norm);
}

function prepareGallery(rows, people = []) {
  const nameById = new Map(people.map((person) => [String(person.id), person.nombre]));
  const parsed = rows.map((row) => {
    if (row.modelo && row.modelo !== "opencv_sface_2021dec") return null;
    // CAMBIO FUTURO: este identificador es el DNI y sirve como clave para deduplicar eventos.
    const personId = row.persona_id ?? row.person_id ?? row.id ?? null;
    const embedding = decodeEmbedding(row.embedding);
    if (!embedding) return null;
    return {
      id: personId,
      name: row.nombre ?? row.name ?? nameById.get(String(personId)) ?? "Persona registrada",
      embedding,
    };
  }).filter(Boolean);
  if (!parsed.length) {
    throw new Error("No se encontraron embeddings válidos de 128 valores.");
  }
  return parsed;
}

async function loadGallery() {
  const response = await fetch(DEFAULT_API_URL, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`La API de muestras respondió HTTP ${response.status}.`);
  const payload = await response.json();
  const rows = Array.isArray(payload) ? payload : (payload.muestras || payload.samples || []);
  return prepareGallery(rows, payload.personas || []);
}

function loadOpenCv() {
  if (cvRuntime?.FaceDetectorYN && cvRuntime?.Mat) return Promise.resolve({ cv: cvRuntime });
  return new Promise((resolve, reject) => {
    let finished = false;
    let timeout = null;
    const script = document.createElement("script");

    const getCvHandle = () => {
      // OpenCV.js can expose `cv` as a global lexical binding rather than window.cv.
      try {
        if (typeof cv !== "undefined") return cv;
      } catch { /* Usa la propiedad de window como alternativa. */ }
      return window.cv;
    };

    const cleanUp = () => {
      window.clearTimeout(timeout);
    };
    const fail = (error) => {
      if (finished) return;
      finished = true;
      cleanUp();
      reject(error);
    };
    const finishIfReady = (candidate = getCvHandle()) => {
      if (finished || !candidate) return;
      // The official OpenCV.js build has a `then` method but is not a Promise.
      // Only unwrap actual Promises; assimilating the official thenable never settles.
      if (candidate instanceof Promise) {
        candidate.then((resolved) => finishIfReady(resolved), fail);
        return;
      }
      if (!candidate.Mat || !candidate.FaceDetectorYN) return;
      finished = true;
      cleanUp();
      cvRuntime = candidate;
      // Wrap the module to prevent Promise resolution from assimilating its `then` method.
      resolve({ cv: candidate });
    };

    script.src = "https://docs.opencv.org/5.x/opencv.js";
    script.async = true;
    script.onload = () => {
      const candidate = getCvHandle();
      if (candidate instanceof Promise) finishIfReady(candidate);
    };
    script.onerror = () => fail(new Error("No se pudo descargar OpenCV.js."));

    const previousModule = window.Module || {};
    window.Module = {
      ...previousModule,
      onRuntimeInitialized: (...args) => {
        previousModule.onRuntimeInitialized?.(...args);
        finishIfReady();
      },
    };

    timeout = window.setTimeout(() => {
      const candidate = getCvHandle();
      if (candidate?.Mat && !candidate?.FaceDetectorYN) {
        fail(new Error("OpenCV.js cargó, pero esta compilación no incluye YuNet (FaceDetectorYN)."));
      } else if (candidate && !(candidate instanceof Promise)) {
        fail(new Error("OpenCV.js descargó el módulo, pero no se recibió la señal de inicialización de WebAssembly. Revisa la consola del navegador."));
      } else {
        fail(new Error("OpenCV.js no terminó de cargar WebAssembly. Revisa la consola del navegador y la carga de opencv_js.wasm."));
      }
    }, 60000);
    document.head.appendChild(script);
  });
}

async function putModelInVirtualFs(cv, path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`No se pudo cargar el modelo ${path}.`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const filename = path.split("/").pop();
  try { cv.FS_unlink(`/${filename}`); } catch { /* No existía en el FS. */ }
  cv.FS_createDataFile("/", filename, bytes, true, false, false);
  return `/${filename}`;
}

async function loadModels() {
  setMessage("Inicializando OpenCV.js…");
  const { cv } = await loadOpenCv();
  setMessage("OpenCV.js listo. Cargando modelo YuNet…");
  const detectorPath = await putModelInVirtualFs(cv, MODEL_PATHS.detector);
  setMessage("YuNet listo. Cargando modelo SFace (aprox. 39 MB)…");
  const recognizerPath = await putModelInVirtualFs(cv, MODEL_PATHS.recognizer);
  setMessage("Modelos listos. Solicitando permiso para usar la cámara…");
  detector = new cv.FaceDetectorYN(detectorPath, "", new cv.Size(320, 320), 0.6, 0.3, 5000);
  recognizer = cv.readNet(recognizerPath);
  if (!recognizer) throw new Error("OpenCV no pudo abrir el modelo SFace.");
}

function readCameraFrame(cv) {
  frameCanvas.width = video.videoWidth;
  frameCanvas.height = video.videoHeight;
  const context = frameCanvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(video, 0, 0, frameCanvas.width, frameCanvas.height);
  const rgba = cv.imread(frameCanvas);
  const bgr = new cv.Mat();
  cv.cvtColor(rgba, bgr, cv.COLOR_RGBA2BGR);
  rgba.delete();
  return bgr;
}

function alignFace(cv, image, faceRow) {
  const face = faceRow.data32F;
  const source = [];
  for (let index = 4; index < 14; index += 2) source.push([face[index], face[index + 1]]);
  const target = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
  const sourceMean = [0, 0];
  const targetMean = [56.0262, 71.9008];
  source.forEach((point) => { sourceMean[0] += point[0] / 5; sourceMean[1] += point[1] / 5; });
  let numeratorCos = 0;
  let numeratorSin = 0;
  let denominator = 0;
  for (let i = 0; i < 5; i += 1) {
    const sx = source[i][0] - sourceMean[0];
    const sy = source[i][1] - sourceMean[1];
    const tx = target[i][0] - targetMean[0];
    const ty = target[i][1] - targetMean[1];
    numeratorCos += sx * tx + sy * ty;
    numeratorSin += sx * ty - sy * tx;
    denominator += sx * sx + sy * sy;
  }
  if (!denominator) throw new Error("No se pudieron alinear los puntos faciales detectados.");
  const angle = Math.atan2(numeratorSin, numeratorCos);
  const scale = Math.hypot(numeratorCos, numeratorSin) / denominator;
  const a = scale * Math.cos(angle);
  const b = scale * Math.sin(angle);
  const tx = targetMean[0] - a * sourceMean[0] + b * sourceMean[1];
  const ty = targetMean[1] - b * sourceMean[0] - a * sourceMean[1];
  const transform = cv.matFromArray(2, 3, cv.CV_32FC1, [a, -b, tx, b, a, ty]);
  const aligned = new cv.Mat();
  cv.warpAffine(image, aligned, transform, new cv.Size(112, 112), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar());
  transform.delete();
  return aligned;
}

function extractEmbedding(cv, image, faceRow) {
  const aligned = alignFace(cv, image, faceRow);
  const blob = cv.blobFromImage(aligned, 1, new cv.Size(112, 112), new cv.Scalar(0, 0, 0, 0), true, false);
  recognizer.setInput(blob);
  const output = recognizer.forward();
  const values = Float32Array.from(output.data32F);
  aligned.delete();
  blob.delete();
  output.delete();
  if (values.length !== 128) throw new Error(`SFace devolvió ${values.length} valores; se esperaban 128.`);
  const norm = Math.hypot(...values);
  return Float32Array.from(values, (value) => value / (norm || 1));
}

function findBestMatch(query) {
  let best = null;
  for (const candidate of gallery) {
    let score = 0;
    for (let i = 0; i < query.length; i += 1) score += query[i] * candidate.embedding[i];
    if (!best || score > best.score) best = { ...candidate, score };
  }
  return best;
}

function drawFaces(cv, image, faces) {
  overlayCanvas.width = image.cols;
  overlayCanvas.height = image.rows;
  const ctx = overlayCanvas.getContext("2d");
  ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  for (const item of faces) {
    const [x, y, width, height] = item.box;
    const color = item.name ? "#b8f36b" : "#f0c977";
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, image.cols / 320);
    ctx.strokeRect(x, y, width, height);
    ctx.fillStyle = "#10141cdd";
    const text = item.name || "Desconocido";
    ctx.font = `${Math.max(13, image.cols / 42)}px sans-serif`;
    const textWidth = ctx.measureText(text).width;
    // The whole overlay canvas is mirrored with the video; counter-mirror only the label.
    ctx.save();
    ctx.translate(2 * x + width, 0);
    ctx.scale(-1, 1);
    ctx.fillRect(x, Math.max(0, y - 28), textWidth + 12, 25);
    ctx.fillStyle = color;
    ctx.fillText(text, x + 6, Math.max(17, y - 10));
    ctx.restore();
  }
}

function analyzeFrame() {
  if (!cameraStream || analysisInProgress || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
  analysisInProgress = true;
  let image = null;
  let faceMat = null;
  try {
    image = readCameraFrame(cvRuntime);
    detector.setInputSize(new cvRuntime.Size(image.cols, image.rows));
    faceMat = new cvRuntime.Mat();
    detector.detect(image, faceMat);
    const results = [];
    for (let row = 0; row < faceMat.rows; row += 1) {
      const face = faceMat.row(row);
      const box = [face.data32F[0], face.data32F[1], face.data32F[2], face.data32F[3]];
      const embedding = extractEmbedding(cvRuntime, image, face);
      const match = findBestMatch(embedding);
      if (match && match.score >= SIMILARITY_THRESHOLD) {
        results.push({ box, name: match.name, score: match.score });
        // CAMBIO FUTURO: conservar una sola llamada por persona en esta sesión.
        // void reportarReconocimiento(match).catch((error) => console.error("No se guardó el reconocimiento:", error));
      } else {
        results.push({ box, name: "", score: match?.score ?? null });
      }
      face.delete();
    }
    drawFaces(cvRuntime, image, results);
    if (!results.length) {
      setResult({ state: "BUSCANDO", label: "Sin rostro detectado", message: "Centra el rostro frente a la cámara." });
    } else {
      const best = results.reduce((winner, item) => (item.score ?? -1) > (winner.score ?? -1) ? item : winner);
      if (best.name) setResult({ state: "IDENTIFICADA", label: "Coincidencia encontrada", name: best.name, score: best.score, message: "Comparación realizada localmente.", kind: "matched" });
      else setResult({ state: "SIN COINCIDENCIA", label: "No identificada", name: "Desconocido", score: best.score, message: "No se encontró una coincidencia suficiente.", kind: "unknown" });
    }
  } catch (error) {
    setResult({ state: "ERROR", label: "Falló el análisis", message: error.message, kind: "unknown" });
    setMessage(error.message, true);
  } finally {
    if (faceMat) faceMat.delete();
    if (image) image.delete();
    analysisInProgress = false;
  }
}

function processVideoFrames() {
  if (!cameraStream) return;
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    analyzeFrame();
  }
  analysisTimer = window.requestAnimationFrame(processVideoFrames);
}

async function startCapture() {
  startButton.disabled = true;
  // CAMBIO FUTURO: reiniciar el control para una sesión de cámara nueva.
  // personasProcesadasEnSesion.clear();
  setMessage("Cargando las personas registradas desde la API…");
  try {
    gallery = await loadGallery();
    const personCount = new Set(gallery.map((sample) => String(sample.id))).size;
    setMessage(`Se cargaron ${gallery.length} muestras de ${personCount} personas. Inicializando YuNet y SFace en este navegador…`);
    await loadModels();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("La cámara requiere HTTPS o abrir la página desde localhost.");
    cameraStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } } });
    video.srcObject = cameraStream;
    await video.play();
    stage.classList.add("has-video");
    liveIndicator.classList.add("active");
    liveIndicator.innerHTML = "<span></span> EN VIVO";
    frameBadge.hidden = false;
    stopButton.disabled = false;
    setMessage(`Cámara activa. ${gallery.length} muestras de ${personCount} personas; análisis local en curso.`);
    lastVideoTime = -1;
    processVideoFrames();
  } catch (error) {
    startButton.disabled = false;
    setMessage(error.message, true);
    setResult({ state: "NO INICIADA", label: "Captura no iniciada", message: error.message, kind: "unknown" });
  }
}

function stopCapture() {
  if (analysisTimer !== null) window.cancelAnimationFrame(analysisTimer);
  analysisTimer = null;
  if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop());
  cameraStream = null;
  video.srcObject = null;
  stage.classList.remove("has-video");
  overlayCanvas.getContext("2d").clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  liveIndicator.classList.remove("active");
  liveIndicator.innerHTML = "<span></span> INACTIVA";
  frameBadge.hidden = true;
  startButton.disabled = false;
  stopButton.disabled = true;
  gallery = [];
  setMessage("Captura detenida. Puedes volver a iniciar para cargar la galería desde la API.");
  setResult({ state: "ESPERANDO", label: "Sin análisis", message: "Pulsa Iniciar captura para cargar las muestras y activar la cámara." });
}

startButton.addEventListener("click", startCapture);
stopButton.addEventListener("click", stopCapture);
window.addEventListener("pagehide", stopCapture);
