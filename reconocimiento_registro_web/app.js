const API_BASE_URL = "https://programacionmia-fqdubdbvhqhchtbd.eastus2-01.azurewebsites.net/api";
const PEOPLE_URL = `${API_BASE_URL}/personas`;
const REGISTER_URL = `${API_BASE_URL}/registrar_fotos`;
const ACCEPTED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".bmp"]);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = MAX_IMAGE_BYTES;
const MAX_PHOTOS = 1;
const NAME_PATTERN = /^[\p{L}\p{M}]+(?:[ '\u2019-][\p{L}\p{M}]+)*$/u;
const NAME_DISALLOWED_PATTERN = /[^\p{L}\p{M} '\u2019-]/gu;

const registrationForm = document.querySelector("#registration-form");
const nameInput = document.querySelector("#nombre");
const dniInput = document.querySelector("#dni");
const photoInput = document.querySelector("#fotos");
const photoList = document.querySelector("#photo-list");
const submitButton = document.querySelector("#submit-button");
const registrationStatus = document.querySelector("#registration-status");
const peopleStatus = document.querySelector("#people-status");
const peopleTableBody = document.querySelector("#people-table-body");
const refreshButton = document.querySelector("#refresh-button");
const resultDialog = document.querySelector("#result-dialog");
const resultKind = document.querySelector("#result-kind");
const resultTitle = document.querySelector("#result-title");
const resultMessage = document.querySelector("#result-message");
const resultDetails = document.querySelector("#result-details");
const closeResultButton = document.querySelector("#close-result");

let selectedPhotos = [];
const previewUrls = new Map();

function setStatus(element, message, kind = "") {
  element.textContent = message;
  element.className = `status-message ${kind}`.trim();
}

// Muestra un resultado de registro accesible y seguro en un cuadro emergente.
function showResultDialog(title, message, details = [], kind = "success") {
  resultDialog.dataset.kind = kind;
  resultKind.textContent = kind === "error" ? "Error" : kind === "warning" ? "Aviso" : "Correcto";
  resultTitle.textContent = title;
  resultMessage.textContent = message;
  resultDetails.replaceChildren();

  for (const detail of details) {
    const item = document.createElement("li");
    item.textContent = detail;
    resultDetails.append(item);
  }
  resultDetails.hidden = details.length === 0;

  if (typeof resultDialog.showModal === "function") {
    resultDialog.showModal();
  } else {
    window.alert(`${title}\n\n${message}${details.length ? `\n\n${details.join("\n")}` : ""}`);
  }
}

// Convierte detalles estructurados de la API en líneas legibles para el popup.
function formatApiDetails(rows = []) {
  return rows.map((row) => {
    if (row.campo) return `${row.campo.toUpperCase()}: ${row.mensaje || row.codigo}`;
    const origen = row.archivo ? `${row.archivo}: ` : "";
    return `${origen}${row.mensaje || row.motivo || row.codigo || "No se pudo procesar."}`;
  });
}

async function readJson(response) {
  let data = {};
  try {
    data = await response.json();
  } catch {
    // La respuesta podría no contener JSON si el servicio devolvió un error de plataforma.
  }
  if (!response.ok) {
    const error = new Error(data.error || data.mensaje || `La API respondió HTTP ${response.status}.`);
    error.payload = data;
    error.status = response.status;
    throw error;
  }
  return data;
}

function getExtension(filename) {
  const lastDot = filename.lastIndexOf(".");
  return lastDot < 0 ? "" : filename.slice(lastDot).toLowerCase();
}

function sameFile(first, second) {
  return first.name === second.name
    && first.size === second.size
    && first.lastModified === second.lastModified;
}

function renderPhotoList() {
  photoList.replaceChildren();

  for (const file of selectedPhotos) {
    const card = document.createElement("article");
    card.className = "photo-card";

    const preview = document.createElement("img");
    preview.src = previewUrls.get(file);
    preview.alt = `Vista previa de ${file.name}`;

    const footer = document.createElement("div");
    footer.className = "photo-card-footer";

    const filename = document.createElement("span");
    filename.className = "photo-name";
    filename.textContent = file.name;
    filename.title = file.name;

    const removeButton = document.createElement("button");
    removeButton.className = "remove-photo";
    removeButton.type = "button";
    removeButton.textContent = "Quitar";
    removeButton.setAttribute("aria-label", `Quitar ${file.name}`);
    removeButton.addEventListener("click", () => removePhoto(file));

    footer.append(filename, removeButton);
    card.append(preview, footer);
    photoList.append(card);
  }
}

function removePhoto(file) {
  selectedPhotos = selectedPhotos.filter((photo) => photo !== file);
  URL.revokeObjectURL(previewUrls.get(file));
  previewUrls.delete(file);
  renderPhotoList();
}

function addSelectedPhotos(files) {
  const rejected = [];
  let added = 0;

  for (const file of files) {
    const extension = getExtension(file.name);
    if (!ACCEPTED_EXTENSIONS.has(extension)) {
      rejected.push(`${file.name}: formato no admitido`);
      continue;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      rejected.push(`${file.name}: supera 10 MB`);
      continue;
    }
    if (selectedPhotos.some((existing) => sameFile(existing, file))) continue;
    if (selectedPhotos.length >= MAX_PHOTOS) {
      rejected.push(`${file.name}: solo puedes seleccionar una foto por registro`);
      continue;
    }
    const totalActual = selectedPhotos.reduce((total, photo) => total + photo.size, 0);
    if (totalActual + file.size > MAX_TOTAL_IMAGE_BYTES) {
      rejected.push(`${file.name}: el total seleccionado supera 28 MB`);
      continue;
    }

    selectedPhotos.push(file);
    previewUrls.set(file, URL.createObjectURL(file));
    added += 1;
  }

  renderPhotoList();
  if (rejected.length) {
    setStatus(registrationStatus, `No se agregaron: ${rejected.join("; ")}.`, "error");
    showResultDialog("No se pudieron agregar algunas fotos", "Revisa estos archivos:", rejected, "error");
  } else if (added) {
    setStatus(registrationStatus, `${selectedPhotos.length} foto(s) listas para enviar.`);
  }
}

function clearSelectedPhotos() {
  for (const url of previewUrls.values()) URL.revokeObjectURL(url);
  previewUrls.clear();
  selectedPhotos = [];
  renderPhotoList();
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-PE", { dateStyle: "medium" }).format(date);
}

function renderPeople(personas) {
  peopleTableBody.replaceChildren();

  if (personas.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.textContent = "Aún no hay personas registradas.";
    row.append(cell);
    peopleTableBody.append(row);
    return;
  }

  personas.forEach((persona, index) => {
    const row = document.createElement("tr");
    const values = [
      index + 1,
      persona.dni ?? "—",
      persona.nombre ?? "—",
      persona.cantidad_muestras ?? persona.muestras ?? persona.total_muestras ?? 0,
      formatDate(persona.creado_en ?? persona.fecha_registro ?? persona.created_at),
    ];

    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = String(value);
      row.append(cell);
    }
    peopleTableBody.append(row);
  });
}

async function loadPeople() {
  refreshButton.disabled = true;
  setStatus(peopleStatus, "Cargando personas desde Neon…");
  try {
    const response = await fetch(PEOPLE_URL, { headers: { Accept: "application/json" } });
    const data = await readJson(response);
    const personas = Array.isArray(data) ? data : (data.personas || []);
    renderPeople(personas);
    setStatus(peopleStatus, `${personas.length} persona(s) registrada(s).`, "success");
  } catch (error) {
    renderPeople([]);
    setStatus(peopleStatus, `No se pudo cargar la lista: ${error.message}`, "error");
  } finally {
    refreshButton.disabled = false;
  }
}

async function submitRegistration(event) {
  event.preventDefault();
  const nombre = nameInput.value.trim().replace(/\s+/gu, " ");
  const dni = dniInput.value.trim();

  if (!nombre) {
    setStatus(registrationStatus, "Escribe el nombre de la persona.", "error");
    showResultDialog("Falta el nombre", "Escribe el nombre de la persona.", [], "error");
    return;
  }
  if (nombre.length < 2 || nombre.length > 30) {
    const message = "El nombre debe tener entre 2 y 30 caracteres.";
    setStatus(registrationStatus, message, "error");
    showResultDialog("Longitud de nombre no válida", message, [], "error");
    return;
  }
  if (!NAME_PATTERN.test(nombre)) {
    const message = "Usa solo letras, tildes, espacios, guiones o apóstrofes.";
    setStatus(registrationStatus, message, "error");
    showResultDialog("Caracteres no válidos", message, [], "error");
    return;
  }
  if (!/^\d{8}$/.test(dni)) {
    setStatus(registrationStatus, "El DNI debe tener exactamente 8 dígitos.", "error");
    showResultDialog("DNI no válido", "El DNI debe tener exactamente 8 dígitos.", [], "error");
    return;
  }
  if (selectedPhotos.length === 0) {
    setStatus(registrationStatus, "Selecciona al menos una foto válida.", "error");
    showResultDialog("Faltan fotos", "Selecciona al menos una foto válida.", [], "error");
    return;
  }

  const formData = new FormData();
  formData.append("nombre", nombre);
  formData.append("dni", dni);
  for (const photo of selectedPhotos) formData.append("fotos", photo, photo.name);

  submitButton.disabled = true;
  setStatus(registrationStatus, "Enviando fotos y procesando rostros…");
  try {
    const response = await fetch(REGISTER_URL, { method: "POST", body: formData });
    const result = await readJson(response);
    const registered = result.muestras_registradas ?? result.registradas ?? result.cantidad_registrada;
    const skipped = result.omitidas ?? result.no_detectadas ?? 0;
    const duplicates = Number(result.duplicadas ?? 0);
    const registeredCount = Number(registered ?? 0);
    const summary = Number.isFinite(registeredCount)
      ? `${registeredCount} muestra(s) nueva(s) registrada(s)`
      : "Registro completado";
    const notes = [];
    if (Number(skipped) > 0) notes.push(`${skipped} foto(s) no válida(s) o sin rostro`);
    if (duplicates > 0) notes.push(`${duplicates} foto(s) duplicada(s)`);
    const details = [
      ...formatApiDetails(result.detalle_duplicadas),
      ...formatApiDetails(result.detalle_omitidas),
    ];
    const kind = registeredCount === 0 ? "error" : notes.length ? "warning" : "success";
    const title = registeredCount === 0
      ? "No se registraron muestras nuevas"
      : notes.length
        ? "Registro completado con observaciones"
        : "Registro exitoso";
    const message = `${summary}${notes.length ? `. ${notes.join("; ")}` : "."}`;

    setStatus(registrationStatus, message, kind === "error" ? "error" : "success");
    showResultDialog(title, message, details, kind);
    if (registeredCount > 0) {
      registrationForm.reset();
      clearSelectedPhotos();
      await loadPeople();
    }
  } catch (error) {
    const message = error.message || "Ocurrió un error al comunicarse con la API.";
    const details = [
      ...formatApiDetails(error.payload?.detalle),
      ...formatApiDetails(error.payload?.detalle_omitidas),
      ...formatApiDetails(error.payload?.detalle_duplicadas),
    ];
    setStatus(registrationStatus, `No se pudo completar el registro: ${message}`, "error");
    showResultDialog(
      error.payload?.codigo === "PERSONA_DUPLICADA" ? "Persona ya registrada" : "No se pudo completar el registro",
      message,
      details,
      "error",
    );
  } finally {
    submitButton.disabled = false;
  }
}

photoInput.addEventListener("change", () => {
  addSelectedPhotos(photoInput.files);
  photoInput.value = "";
});

nameInput.addEventListener("input", () => {
  const original = nameInput.value;
  const cursor = nameInput.selectionStart ?? original.length;
  const clean = original.replace(NAME_DISALLOWED_PATTERN, "");
  if (clean === original) return;

  const cursorAfterClean = original.slice(0, cursor).replace(NAME_DISALLOWED_PATTERN, "").length;
  nameInput.value = clean;
  nameInput.setSelectionRange(cursorAfterClean, cursorAfterClean);
  setStatus(registrationStatus, "Se quitaron caracteres no permitidos del nombre.", "error");
});

dniInput.addEventListener("input", () => {
  const original = dniInput.value;
  const cursor = dniInput.selectionStart ?? original.length;
  const prefix = original.slice(0, cursor).replace(/\D/gu, "").slice(0, 8);
  const clean = original.replace(/\D/gu, "").slice(0, 8);
  if (clean === original) return;

  dniInput.value = clean;
  dniInput.setSelectionRange(prefix.length, prefix.length);
  setStatus(registrationStatus, "El DNI solo admite 8 dígitos numéricos.", "error");
});

registrationForm.addEventListener("submit", submitRegistration);
registrationForm.addEventListener("reset", () => {
  window.setTimeout(() => {
    clearSelectedPhotos();
    setStatus(registrationStatus, "Las fotos se procesarán para generar muestras faciales.");
  });
});
refreshButton.addEventListener("click", loadPeople);
closeResultButton.addEventListener("click", () => resultDialog.close());
resultDialog.addEventListener("click", (event) => {
  if (event.target === resultDialog) resultDialog.close();
});
window.addEventListener("pagehide", () => {
  for (const url of previewUrls.values()) URL.revokeObjectURL(url);
});

loadPeople();
