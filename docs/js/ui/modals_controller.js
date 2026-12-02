/**
 * Controlador de Modales:
 * - Procesamiento Satelital en Vivo (Sponsored Loader) + Importador KML/GeoJSON
 * - Modal Comercial Plan Plus (> 500 ha / Carga Masiva)
 * - Configurador y Checkout Simulado de Informe Técnico Multi-Lote PDF
 */

import { QUOTAS_AND_PRICING, ROTATION_OPTIONS } from "../config/region_pilot.js";
import { validateLotEligibility, evaluateAntiScrapingGuards } from "../domain/anti_scraping.js";
import { processLivePolygon } from "../services/live_lot_pipeline.js";
import { parseUploadedLotFile } from "../services/lot_file_parser.js";
import { generatePaidMultiLotPdf } from "../reports/pdf_composer.js";
import { sleepMs } from "../services/http_client.js";
import {
  getState,
  registerLiveProcessedField,
  appendExtraPresetsInState
} from "../state/store.js";
import { cancelDrawingMode } from "./polygon_drawer.js";
import { flyToField } from "./map_viewer.js";
import { refreshWeatherPanel } from "./sidebar_timeline.js";
import { showToast } from "./toast.js";

const formatArs = (amount) => "ARS $" + Math.round(amount).toLocaleString("es-AR");

export function openPlusModal(detectedHa = null) {
  const msgEl = document.getElementById("plus-dynamic-msg");
  if (msgEl) {
    if (detectedHa) {
      msgEl.textContent =
        `Tu polígono mide ${detectedHa.toFixed(1)} ha y supera el límite gratuito de ` +
        `${QUOTAS_AND_PRICING.maxFreeHa} ha por operación individual. Podés dividirlo manualmente en lotes menores sin costo, o activar el Plan Plus:`;
      msgEl.style.display = "block";
    } else {
      msgEl.style.display = "none";
    }
  }
  document.getElementById("plus-modal").style.display = "flex";
}

export async function executePolygonAnalysis(polyFeat, customName) {
  const state = getState();
  const deptoFeat = state.deptoGeojson.features[0];

  const check = validateLotEligibility(polyFeat, deptoFeat, QUOTAS_AND_PRICING);
  if (!check.ok) {
    if (check.reason === "requires_plus") {
      openPlusModal(check.areaHa);
    } else if (check.message) {
      showToast(check.message);
    }
    return;
  }

  const guard = evaluateAntiScrapingGuards({
    polyFeat,
    areaHa: check.areaHa,
    lastProcessTs: state.lastLiveProcessTs,
    dailyCount: state.dailyCount,
    rectHistory: state.customRectHistory,
    quotas: QUOTAS_AND_PRICING
  });
  if (!guard.allowed) {
    showToast(guard.message);
    return;
  }

  cancelDrawingMode();

  const modal = document.getElementById("loader-modal");
  const fill = document.getElementById("loader-progress");
  const stepTxt = document.getElementById("loader-step-text");
  modal.style.display = "flex";
  fill.style.width = "10%";

  try {
    const lotNumber = state.fields.filter((f) => f.is_custom).length + 1;
    const name = customName || `Lote Propio #${lotNumber}`;
    const newField = await processLivePolygon(polyFeat, check.areaHa, name, ({ step, total, message }) => {
      const pct = Math.round((step / total) * 92) + 5;
      fill.style.width = `${pct}%`;
      stepTxt.textContent = message;
    });

    if (!newField.cuts.length) {
      throw new Error("No se encontraron escenas Sentinel-2 disponibles para ese sector.");
    }

    modal.style.display = "none";
    registerLiveProcessedField(newField, guard.trackRectangular ? polyFeat : null);
    flyToField(newField);
    refreshWeatherPanel(newField);
    showToast(`✅ ¡Listo! Se procesaron en vivo las ${newField.cuts.length} ventanas satelitales de ${newField.name} (${newField.area_ha} ha).`);
  } catch (err) {
    console.error(err);
    modal.style.display = "none";
    showToast(`❌ Error procesando lote en vivo: ${err.message || "revisá tu conexión a internet"}`);
  }
}

function getReportEligibleFields() {
  return getState().fields.filter((f) => f.cuts && f.cuts.length);
}

function updateReportPriceSummary() {
  const { reportSelection } = getState();
  const chosen = getReportEligibleFields().filter((f) => reportSelection.has(f.id));
  const n = chosen.length;
  const ha = chosen.reduce((acc, f) => acc + f.area_ha, 0);
  const price = n
    ? QUOTAS_AND_PRICING.reportPriceFirstArs + (n - 1) * QUOTAS_AND_PRICING.reportPriceExtraArs
    : 0;

  const summaryEl = document.getElementById("rep-price-summary");
  if (summaryEl) {
    summaryEl.textContent = n
      ? `${n} lote${n > 1 ? "s" : ""} (${ha.toFixed(1)} ha) — Arancel: ${formatArs(price)}`
      : "Seleccioná al menos un lote";
  }
  const payBtn = document.getElementById("btn-pay-and-generate");
  if (payBtn) payBtn.disabled = n === 0;
  return price;
}

function renderReportLotsList() {
  const state = getState();
  const list = document.getElementById("rep-lots-list");
  if (!list) return;
  list.innerHTML = "";

  const eligible = getReportEligibleFields();
  [...state.reportSelection].forEach((id) => {
    if (!eligible.some((f) => f.id === id)) state.reportSelection.delete(id);
  });
  if (!state.reportSelectionInitialized) {
    eligible.forEach((f) => state.reportSelection.add(f.id));
    state.reportSelectionInitialized = true;
  }

  eligible.forEach((f) => {
    const row = document.createElement("div");
    row.className = "rep-lot-row";

    const label = document.createElement("label");
    label.className = "rep-lot-label";

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "rep-lot-checkbox";
    cb.checked = state.reportSelection.has(f.id);
    cb.addEventListener("change", () => {
      if (cb.checked) {
        if (state.reportSelection.size >= QUOTAS_AND_PRICING.reportMaxLots) {
          cb.checked = false;
          showToast(`El informe admite hasta ${QUOTAS_AND_PRICING.reportMaxLots} lotes.`);
          return;
        }
        state.reportSelection.add(f.id);
      } else {
        state.reportSelection.delete(f.id);
      }
      updateReportPriceSummary();
    });

    const txt = document.createElement("span");
    txt.className = "rep-lot-name-txt";
    txt.textContent = `${f.name} (${f.area_ha} ha)`;
    label.appendChild(cb);
    label.appendChild(txt);

    const sel = document.createElement("select");
    sel.className = "r-input rep-rotation-select";
    ROTATION_OPTIONS.forEach((r) => {
      const opt = document.createElement("option");
      opt.value = r;
      opt.textContent = r;
      sel.appendChild(opt);
    });
    sel.value = state.reportRotations[f.id] || ROTATION_OPTIONS[0];
    state.reportRotations[f.id] = sel.value;
    sel.addEventListener("change", () => {
      state.reportRotations[f.id] = sel.value;
    });

    row.appendChild(label);
    row.appendChild(sel);
    list.appendChild(row);
  });

  updateReportPriceSummary();
}

function openReportModal() {
  if (!getReportEligibleFields().length) {
    showToast("Primero cargá o dibujá al menos un lote para poder generar el informe.");
    return;
  }
  renderReportLotsList();
  const statusEl = document.getElementById("rep-status-msg");
  if (statusEl) statusEl.style.display = "none";
  document.getElementById("report-modal").style.display = "flex";
}

async function payAndGenerateReport() {
  const state = getState();
  const selected = getReportEligibleFields().filter((f) => state.reportSelection.has(f.id));
  if (!selected.length) return;

  const price = updateReportPriceSummary();
  const btn = document.getElementById("btn-pay-and-generate");
  const msg = document.getElementById("rep-status-msg");
  btn.disabled = true;
  msg.style.display = "block";
  msg.classList.remove("is-error");
  msg.textContent = "💳 Procesando pago simulado...";

  await sleepMs(850);
  const ref = "SIM-" + Math.random().toString(36).slice(2, 8).toUpperCase();
  msg.textContent = `✅ Pago simulado aprobado (ref. ${ref}) por ${formatArs(price)}. Generando informe...`;

  try {
    await generatePaidMultiLotPdf({
      selectedFields: selected,
      farmName: document.getElementById("rep-farm-name").value.trim(),
      localityName: document.getElementById("rep-locality").value.trim(),
      advisorName: document.getElementById("rep-advisor").value.trim(),
      advisorContact: document.getElementById("rep-contact").value.trim(),
      rotationsByLot: state.reportRotations,
      onStatus: (statusTxt) => {
        msg.textContent = "📄 " + statusTxt;
      }
    });
    msg.textContent = `✅ Informe descargado. Pago simulado ${ref}: no se realizó ningún cargo real.`;
  } catch (err) {
    console.error(err);
    msg.classList.add("is-error");
    msg.textContent = `❌ No se pudo generar el PDF: ${err.message || err}`;
  } finally {
    btn.disabled = false;
  }
}

export function initModalsAndImporter() {
  // Importador KML / GeoJSON
  const fileInput = document.getElementById("file-import-input");
  document.getElementById("btn-import-file")?.addEventListener("click", () => fileInput?.click());
  fileInput?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const parsed = await parseUploadedLotFile(file);
      if (parsed.requiresPlusMultiLot) {
        openPlusModal(null);
        showToast("⭐ La importación masiva de múltiples lotes juntos requiere Plan Plus.");
        return;
      }
      await executePolygonAnalysis(parsed.feature, parsed.name);
    } catch (err) {
      showToast(`❌ No se pudo leer el archivo: ${err.message}`);
    }
  });

  // Modal Plan Plus
  document.getElementById("btn-open-plus")?.addEventListener("click", () => openPlusModal(null));
  document.getElementById("btn-close-plus")?.addEventListener("click", () => {
    document.getElementById("plus-modal").style.display = "none";
  });
  document.getElementById("btn-sim-plus")?.addEventListener("click", () => {
    document.getElementById("plus-modal").style.display = "none";
    showToast("💳 Demo Piloto Río Cuarto: En producción este botón abre Mercado Pago (Pase Campo Grande o Abono Asesor).");
  });

  // Modal Informe PDF Multi-Lote
  document.getElementById("btn-open-report")?.addEventListener("click", openReportModal);
  document.getElementById("btn-sidebar-report")?.addEventListener("click", openReportModal);
  document.getElementById("btn-close-report")?.addEventListener("click", () => {
    document.getElementById("report-modal").style.display = "none";
  });
  document.getElementById("btn-pay-and-generate")?.addEventListener("click", payAndGenerateReport);
  document.getElementById("btn-load-demo-multi")?.addEventListener("click", () => {
    const added = appendExtraPresetsInState();
    renderReportLotsList();
    showToast(added ? `➕ Se sumaron ${added} lotes de ejemplo al informe.` : "Los lotes de ejemplo ya están cargados.");
  });
}
