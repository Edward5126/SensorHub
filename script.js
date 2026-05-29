// Configuración de rutas del servidor central
const SERVER_URL = "http://192.168.43.129:5000";
const API_ALARMAS = `${SERVER_URL}/alarmas`;

const bentoDashboard = document.getElementById("bento-dashboard");
const tableBody = document.getElementById("alarms-body");
const modal = document.getElementById("alarm-modal");
const form = document.getElementById("alarm-form");
const btnNew = document.getElementById("btn-new-alarm");
const btnCancel = document.getElementById("btn-cancel");
const btnSave = document.getElementById("btn-save");
const toastContainer = document.getElementById("toast-container");
const connectionStatus = document.getElementById("connection-status");
const btnTheme = document.getElementById("btn-theme");

let alarmasConfig = [];
const chartsConfig = {};
const maxDataPoints = 20;

const watchdogs = {};
const TIMEOUT_SENSOR = 2500;

function showToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <span>${message}</span>
    <button type="button" onclick="this.parentElement.remove()" style="background:transparent; border:none; cursor:pointer; font-size:1.1rem; color:inherit;">&times;</button>
  `;
  toastContainer.appendChild(toast);

  setTimeout(() => {
    if (toastContainer.contains(toast)) {
      toast.remove();
    }
  }, 4000);
}

function initTheme() {
  const isDark = localStorage.getItem("theme") === "dark";
  if (isDark) document.body.classList.add("dark-mode");
  updateThemeButtonLabel();
}

btnTheme.addEventListener("click", () => {
  document.body.classList.toggle("dark-mode");
  const isDark = document.body.classList.contains("dark-mode");
  localStorage.setItem("theme", isDark ? "dark" : "light");
  updateThemeButtonLabel();
  updateChartsTheme();
});

function updateThemeButtonLabel() {
  const isDark = document.body.classList.contains("dark-mode");
  btnTheme.textContent = isDark ? "Modo Claro" : "Modo Oscuro";
}

async function fetchAlarmas() {
  try {
    const response = await fetch(API_ALARMAS);
    if (!response.ok) throw new Error("Fallo en la comunicación");
    alarmasConfig = await response.json();
    renderTable();
  } catch (error) {
    showToast("Error al sincronizar las alarmas del servidor", "error");
  }
}

function renderTable() {
  tableBody.innerHTML = "";
  alarmasConfig.forEach((alarma) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${alarma.sensor_id}</strong></td>
      <td>${alarma.umbral_minimo}</td>
      <td>${alarma.umbral_maximo}</td>
      <td>
        <span class="status-badge ${alarma.activa ? "online" : "offline"}">
          ${alarma.activa ? "Activo" : "Inactivo"}
        </span>
      </td>
      <td>
        <button class="btn btn-secondary btn-sm" onclick="editAlarma(${alarma.id})">Editar</button>
        <button class="btn btn-secondary btn-sm" style="color: var(--danger); border-color: var(--danger);" onclick="deleteAlarma(${alarma.id})">Eliminar</button>
      </td>
    `;
    tableBody.appendChild(tr);
  });
}

async function saveAlarma(event) {
  event.preventDefault();

  btnSave.disabled = true;
  btnSave.classList.add("loading");
  btnSave.textContent = "Procesando...";

  const id = document.getElementById("alarm-id").value;
  const data = {
    sensor_id: document.getElementById("sensor-select").value,
    umbral_minimo: parseFloat(document.getElementById("umbral-min").value),
    umbral_maximo: parseFloat(document.getElementById("umbral-max").value),
    activa: document.getElementById("alarm-active").checked,
  };

  try {
    const method = id ? "PUT" : "POST";
    const url = id ? `${API_ALARMAS}/${id}` : API_ALARMAS;

    const response = await fetch(url, {
      method: method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    if (!response.ok) throw new Error("Fallo de escritura");

    showToast(
      id
        ? "Configuración de alarma modificada"
        : "Nueva alarma almacenada correctamente",
    );
    closeModal();
    fetchAlarmas();
  } catch (error) {
    showToast("Error al guardar los cambios en el servidor", "error");
  } finally {
    btnSave.disabled = false;
    btnSave.classList.remove("loading");
    btnSave.textContent = "Guardar Umbrales";
  }
}

async function deleteAlarma(id) {
  if (!confirm("¿Confirma la eliminación permanente de este registro?")) return;

  try {
    const response = await fetch(`${API_ALARMAS}/${id}`, { method: "DELETE" });
    if (!response.ok) throw new Error("Fallo de borrado");
    showToast("Registro eliminado del sistema");
    fetchAlarmas();
  } catch (error) {
    showToast("No se pudo completar la eliminación", "error");
  }
}

function openModal(id = null) {
  form.reset();
  document.getElementById("alarm-id").value = "";
  document.getElementById("modal-title").textContent = "Nueva Alarma";

  if (id) {
    const alarma = alarmasConfig.find((a) => a.id === id);
    if (alarma) {
      document.getElementById("alarm-id").value = alarma.id;
      document.getElementById("sensor-select").value = alarma.sensor_id;
      document.getElementById("umbral-min").value = alarma.umbral_minimo;
      document.getElementById("umbral-max").value = alarma.umbral_maximo;
      document.getElementById("alarm-active").checked = alarma.activa;
      document.getElementById("modal-title").textContent = "Editar Alarma";
    }
  }
  modal.showModal();
}

function closeModal() {
  modal.close();
}

function editAlarma(id) {
  openModal(id);
}

const socket = io(SERVER_URL);

socket.on("connect", () => {
  connectionStatus.textContent = "Conectado";
  connectionStatus.className = "status-badge online";
  showToast("Enlace establecido con el hub central");
});

socket.on("disconnect", () => {
  connectionStatus.textContent = "Desconectado";
  connectionStatus.className = "status-badge offline";
  showToast("Conexión perdida con el servidor de datos", "error");
});

socket.on("update_dashboard", (data) => {
  const timestamp = new Date().toLocaleTimeString();
  const alarmState = {};

  Object.entries(data).forEach(([sensorId, value]) => {
    if (!chartsConfig[sensorId]) {
      createBentoChartCell(sensorId);
    }

    resetWatchdog(sensorId);

    updateChartData(sensorId, value, timestamp);

    const isAlarming = verifyThresholds(sensorId, value);
    alarmState[sensorId] = isAlarming;

    const card = document.getElementById(`card-${sensorId}`);
    if (isAlarming) {
      card.classList.add("alert-active");
    } else {
      card.classList.remove("alert-active");
    }
  });

  socket.emit("alarm_state", alarmState);
});

function createBentoChartCell(sensorId) {
  const card = document.createElement("section");
  card.className = "bento-item sensor-card";
  card.id = `card-${sensorId}`;

  const headerContainer = document.createElement("div");
  headerContainer.style.display = "flex";
  headerContainer.style.justifyContent = "space-between";
  headerContainer.style.alignItems = "center";

  const title = document.createElement("h3");
  title.textContent = `Canal: ${sensorId.toUpperCase()}`;

  const stateBadge = document.createElement("span");
  stateBadge.id = `state-${sensorId}`;
  stateBadge.className = "status-badge online";
  stateBadge.textContent = "ACTIVO";

  headerContainer.appendChild(title);
  headerContainer.appendChild(stateBadge);

  const chartWrapper = document.createElement("div");
  chartWrapper.className = "chart-wrapper";

  const canvas = document.createElement("canvas");
  canvas.id = `chart-${sensorId}`;

  chartWrapper.appendChild(canvas);

  const valueDisplay = document.createElement("div");
  valueDisplay.id = `val-${sensorId}`;
  valueDisplay.className = "sensor-value-display";
  valueDisplay.textContent = "0";

  card.appendChild(headerContainer);
  card.appendChild(chartWrapper);
  card.appendChild(valueDisplay);
  bentoDashboard.appendChild(card);

  const ctx = canvas.getContext("2d");
  const isDark = document.body.classList.contains("dark-mode");
  const gridColor = isDark ? "#404040" : "#e2e8f0";
  const textColor = isDark ? "#a3a3a3" : "#64748b";

  chartsConfig[sensorId] = new Chart(ctx, {
    type: "line",
    data: {
      labels: [],
      datasets: [
        {
          label: "Señal",
          data: [],
          borderColor: "#047857",
          backgroundColor: "rgba(4, 120, 87, 0.05)",
          borderWidth: 2,
          tension: 0.2,
          fill: true,
          pointRadius: 0,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      scales: {
        y: {
          min: 0,
          max: 4095,
          grid: { color: gridColor },
          ticks: { color: textColor },
        },
        x: {
          grid: { color: gridColor },
          ticks: { color: textColor },
        },
      },
      plugins: { legend: { display: false } },
    },
  });
}

function updateChartData(sensorId, value, timestamp) {
  const chart = chartsConfig[sensorId];
  const valueDisplay = document.getElementById(`val-${sensorId}`);
  const stateBadge = document.getElementById(`state-${sensorId}`);

  valueDisplay.style.color = "";
  stateBadge.className = "status-badge online";
  stateBadge.textContent = "ACTIVO";

  chart.data.labels.push(timestamp);
  chart.data.datasets[0].data.push(value);

  if (chart.data.labels.length > maxDataPoints) {
    chart.data.labels.shift();
    chart.data.datasets[0].data.shift();
  }

  chart.update();
  valueDisplay.textContent = value;
}

function resetWatchdog(sensorId) {
  if (watchdogs[sensorId]) {
    clearTimeout(watchdogs[sensorId]);
  }

  watchdogs[sensorId] = setTimeout(() => {
    handleSensorDisconnection(sensorId);
  }, TIMEOUT_SENSOR);
}

function handleSensorDisconnection(sensorId) {
  const valueDisplay = document.getElementById(`val-${sensorId}`);
  const stateBadge = document.getElementById(`state-${sensorId}`);
  const card = document.getElementById(`card-${sensorId}`);
  const chart = chartsConfig[sensorId];

  if (valueDisplay && stateBadge) {
    valueDisplay.textContent = "ERR_SGNL";
    valueDisplay.style.color = "var(--text-muted)";
    stateBadge.className = "status-badge offline";
    stateBadge.textContent = "DESCONECTADO";
    card.classList.remove("alert-active");

    const timestamp = new Date().toLocaleTimeString();
    chart.data.labels.push(timestamp);
    chart.data.datasets[0].data.push(null);

    if (chart.data.labels.length > maxDataPoints) {
      chart.data.labels.shift();
      chart.data.datasets[0].data.shift();
    }
    chart.update();
  }
}

function updateChartsTheme() {
  const isDark = document.body.classList.contains("dark-mode");
  const gridColor = isDark ? "#404040" : "#e2e8f0";
  const textColor = isDark ? "#a3a3a3" : "#64748b";

  Object.values(chartsConfig).forEach((chart) => {
    chart.options.scales.x.grid.color = gridColor;
    chart.options.scales.x.ticks.color = textColor;
    chart.options.scales.y.grid.color = gridColor;
    chart.options.scales.y.ticks.color = textColor;
    chart.update();
  });
}

function verifyThresholds(sensorId, value) {
  const alarma = alarmasConfig.find(
    (a) => a.sensor_id === sensorId && a.activa,
  );
  if (!alarma) return false;
  return value < alarma.umbral_minimo || value > alarma.umbral_maximo;
}

btnNew.addEventListener("click", () => openModal());
btnCancel.addEventListener("click", closeModal);
form.addEventListener("submit", saveAlarma);

document.getElementById("btn-export").addEventListener("click", () => {
  window.open(`${SERVER_URL}/historial_sensores.csv`, "_blank");
});

initTheme();
fetchAlarmas();
