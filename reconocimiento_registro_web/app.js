const API_BASE_URL = "https://programacionmia-fqdubdbvhqhchtbd.eastus2-01.azurewebsites.net/api";
const PEOPLE_URL = `${API_BASE_URL}/personas`;
const REGISTER_URL = `${API_BASE_URL}/registrar_fotos`;
const ACCEPTED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".bmp"]);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 28 * 1024 * 1024;
const MAX_PHOTOS = 10;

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

let selectedPhotos = [];
const previewUrls = new Map();

function setStatus(element, message, kind = "") {
  element.textContent = message;
  element.className = `status-message ${kind}`.trim();
}

async function readJson(response) {
  let data = {};
  try {
    data = await response.json();
  } catch {
    // La respuesta podría no contener JSON si el servicio devolvió un error de plataforma.
  }
  if (!response.ok) {
    throw new Error(data.error || data.mensaje || `La API respondió HTTP ${response.status}.`);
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
      rejected.push(`${file.name}: máximo ${MAX_PHOTOS} fotos por envío`);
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
  const nombre = nameInput.value.trim();
  const dni = dniInput.value.trim();

  if (!nombre) {
    setStatus(registrationStatus, "Escribe el nombre de la persona.", "error");
    nameInput.focus();
    return;
  }
  if (!/^\d{8}$/.test(dni)) {
    setStatus(registrationStatus, "El DNI debe tener exactamente 8 dígitos.", "error");
    dniInput.focus();
    return;
  }
  if (selectedPhotos.length === 0) {
    setStatus(registrationStatus, "Selecciona al menos una foto válida.", "error");
    photoInput.focus();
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
    const summary = Number.isFinite(Number(registered))
      ? `${registered} muestra(s) registrada(s)`
      : "Registro completado";
    const skippedSummary = Number(skipped) > 0 ? `; ${skipped} foto(s) sin rostro válido` : "";

    setStatus(registrationStatus, `${summary}${skippedSummary}.`, "success");
    registrationForm.reset();
    clearSelectedPhotos();
    await loadPeople();
  } catch (error) {
    setStatus(registrationStatus, `No se pudo completar el registro: ${error.message}`, "error");
  } finally {
    submitButton.disabled = false;
  }
}

photoInput.addEventListener("change", () => {
  addSelectedPhotos(photoInput.files);
  photoInput.value = "";
});

registrationForm.addEventListener("submit", submitRegistration);
registrationForm.addEventListener("reset", () => {
  window.setTimeout(() => {
    clearSelectedPhotos();
    setStatus(registrationStatus, "Las fotos se procesarán para generar muestras faciales.");
  });
});
refreshButton.addEventListener("click", loadPeople);
window.addEventListener("pagehide", () => {
  for (const url of previewUrls.values()) URL.revokeObjectURL(url);
});

loadPeople();
