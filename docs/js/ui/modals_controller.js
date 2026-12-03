/**
 * Controlador de Modales:
 * - Procesamiento Satelital en Vivo (Sponsored Loader) + Importador KML/GeoJSON (simple y multi-lote)
 * - Modal Comercial Plan Plus con Pasarela de Pago Simulada (> 500 ha / Carga Masiva / Sin espera)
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
  updateState,
  registerLiveProcessedField,
  appendExtraPresetsInState
} from "../state/store.js";
import { cancelDrawingMode, refreshDrawHudIfActive } from "./polygon_drawer.js";
import { flyToField } from "./map_viewer.js";
import { refreshWeatherPanel } from "./sidebar_timeline.js";
import { showToast } from "./toast.js";

const formatArs = (amount) => "ARS $" + Math.round(amount).toLocaleString("es-AR");

let pendingPlusAction = null;

function syncPlusHeaderUi() {
  const { isPlusActive } = getState();
  const plusBtn = document.getElementById("btn-open-plus");
  const drawBtn = document.getElementById("btn-draw-lot");
  const brandSub = document.querySelector(".brand-sub");
  const loaderSponsor = document.getElementById("loader-sponsor-box");

  if (plusBtn) {
    plusBtn.textContent = isPlusActive ? "⭐ Plan Plus: ACTIVO" : "⭐ Plan Plus";
    plusBtn.classList.toggle("btn-plus", isPlusActive);
    plusBtn.classList.toggle("btn-outline", !isPlusActive);
  }
  if (drawBtn) {
    drawBtn.textContent = isPlusActive
      ? "✏️ Dibujar mi lote (Sin tope ha)"
      : "✏️ Dibujar mi lote (≤ 500 ha)";
  }
  if (brandSub) {
    brandSub.textContent = isPlusActive
      ? "Plan Plus Activo (Simulación) • Sin tope de 500 ha ni espera de 75 s"
      : "6 imágenes satelitales por año • gratis hasta 500 ha por lote";
  }
  if (loaderSponsor) {
    loaderSponsor.style.display = isPlusActive ? "none" : "block";
  }
  refreshDrawHudIfActive();
}

export function openPlusModal(detectedHa = null, customReasonMsg = null) {
  const state = getState();
  const msgEl = document.getElementById("plus-dynamic-msg");
  const statusEl = document.getElementById("plus-status-msg");
  const checkoutBox = document.getElementById("plus-checkout-box");
  const activeBox = document.getElementById("plus-active-box");
  const simBtn = document.getElementById("btn-sim-plus");
  const priceEl = document.getElementById("plus-price-summary");

  if (statusEl) {
    statusEl.style.display = "none";
    statusEl.classList.remove("is-error");
  }

  if (priceEl) {
    priceEl.textContent = `Abono Plan Plus (Simulación): ${formatArs(QUOTAS_AND_PRICING.plusPlanPriceArs)}`;
  }

  if (msgEl) {
    if (customReasonMsg) {
      msgEl.textContent = customReasonMsg;
      msgEl.style.display = "block";
    } else if (detectedHa) {
      msgEl.textContent =
        `Tu polígono mide ${detectedHa.toFixed(1)} ha y supera el límite gratuito de ` +
        `${QUOTAS_AND_PRICING.maxFreeHa} ha por operación individual. Simulá el pago abajo para desbloquearlo y analizarlo ahora mismo:`;
      msgEl.style.display = "block";
    } else {
      msgEl.style.display = "none";
    }
  }

  if (state.isPlusActive) {
    if (checkoutBox) checkoutBox.style.display = "none";
    if (activeBox) activeBox.style.display = "block";
    const refSpan = document.getElementById("plus-active-ref");
    if (refSpan) refSpan.textContent = state.plusSimRef || "SIM-PLUS";
  } else {
    if (checkoutBox) checkoutBox.style.display = "block";
    if (activeBox) activeBox.style.display = "none";
    if (simBtn) {
      simBtn.disabled = false;
      if (pendingPlusAction?.type === "single_polygon" && detectedHa) {
        simBtn.textContent = `💳 Simular Pago y Analizar (${detectedHa.toFixed(0)} ha)`;
      } else if (pendingPlusAction?.type === "multi_polygons") {
        simBtn.textContent = `💳 Simular Pago e Importar ${pendingPlusAction.items.length} Lotes`;
      } else {
        simBtn.textContent = "💳 Simular Pago y Activar Plan Plus";
      }
    }
  }

  document.getElementById("plus-modal").style.display = "flex";
}

async function runSinglePolygonLive(polyFeat, areaHa, customName) {
  const state = getState();
  cancelDrawingMode();

  const modal = document.getElementById("loader-modal");
  const fill = document.getElementById("loader-progress");
  const stepTxt = document.getElementById("loader-step-text");
  const loaderSponsor = document.getElementById("loader-sponsor-box");
  if (loaderSponsor) loaderSponsor.style.display = state.isPlusActive ? "none" : "block";

  modal.style.display = "flex";
  fill.style.width = "10%";

  try {
    const lotNumber = state.fields.filter((f) => f.is_custom).length + 1;
    const name = customName || `Lote Propio #${lotNumber}`;
    const newField = await processLivePolygon(polyFeat, areaHa, name, ({ step, total, message }) => {
      const pct = Math.round((step / total) * 92) + 5;
      fill.style.width = `${pct}%`;
      stepTxt.textContent = message;
    });

    if (!newField.cuts.length) {
      throw new Error("No se encontraron escenas Sentinel-2 disponibles para ese sector.");
    }

    modal.style.display = "none";
    registerLiveProcessedField(newField, null);
    flyToField(newField);
    refreshWeatherPanel(newField);
    showToast(`✅ ¡Listo! Se procesaron en vivo las ${newField.cuts.length} ventanas satelitales de ${newField.name} (${newField.area_ha} ha).`);
    return newField;
  } catch (err) {
    console.error(err);
    modal.style.display = "none";
    showToast(`❌ Error procesando lote en vivo: ${err.message || "revisá tu conexión a internet"}`);
    return null;
  }
}

async function executeMultiPolygonBatch(items) {
  const state = getState();
  const deptoFeat = state.deptoGeojson.features[0];
  let okCount = 0;

  for (let i = 0; i < items.length; i++) {
    const { feature, name } = items[i];
    const check = validateLotEligibility(feature, deptoFeat, QUOTAS_AND_PRICING, true);
    if (!check.ok) {
      showToast(`⚠️ "${name}" omitido: ${check.message || "fuera de rango"}`);
      continue;
    }
    const created = await runSinglePolygonLive(feature, check.areaHa, name);
    if (created) okCount++;
  }

  if (okCount > 1) {
    showToast(`✅ Importación masiva completada: ${okCount} lotes procesados en vivo.`);
  }
}

export async function executePolygonAnalysis(polyFeat, customName) {
  const state = getState();
  const deptoFeat = state.deptoGeojson.features[0];

  const check = validateLotEligibility(polyFeat, deptoFeat, QUOTAS_AND_PRICING, state.isPlusActive);
  if (!check.ok) {
    if (check.reason === "requires_plus") {
      pendingPlusAction = { type: "single_polygon", polyFeat, customName };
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
    quotas: QUOTAS_AND_PRICING,
    isPlusActive: state.isPlusActive
  });
  if (!guard.allowed) {
    if (guard.requiresPlusCooldown) {
      pendingPlusAction = { type: "single_polygon", polyFeat, customName };
      openPlusModal(null, `${guard.message} Podés activar la simulación de Plan Plus acá mismo para continuar sin espera:`);
    } else {
      showToast(guard.message);
    }
    return;
  }

  const created = await runSinglePolygonLive(polyFeat, check.areaHa, customName);
  if (created && guard.trackRectangular) {
    state.customRectHistory.push(polyFeat);
  }
}

async function activatePlusAndResume() {
  const simBtn = document.getElementById("btn-sim-plus");
  const statusEl = document.getElementById("plus-status-msg");
  if (simBtn) simBtn.disabled = true;
  if (statusEl) {
    statusEl.style.display = "block";
    statusEl.classList.remove("is-error");
    statusEl.textContent = "💳 Procesando pago simulado en Mercado Pago...";
  }

  await sleepMs(750);
  const ref = "SIM-PLUS-" + Math.random().toString(36).slice(2, 7).toUpperCase();
  updateState({ isPlusActive: true, plusSimRef: ref });
  syncPlusHeaderUi();

  if (statusEl) {
    statusEl.textContent = `✅ Plan Plus activado (ref. ${ref}). Sin cargos reales realizados.`;
  }
  await sleepMs(450);

  document.getElementById("plus-modal").style.display = "none";
  const action = pendingPlusAction;
  pendingPlusAction = null;

  if (action?.type === "single_polygon") {
    await executePolygonAnalysis(action.polyFeat, action.customName);
  } else if (action?.type === "multi_polygons") {
    await executeMultiPolygonBatch(action.items);
  } else {
    showToast(`⭐ Plan Plus activado (${ref}): ya podés dibujar y analizar lotes sin tope de 500 ha ni espera de 75 s.`);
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
      if (parsed.isMultiLot && !getState().isPlusActive) {
        pendingPlusAction = { type: "multi_polygons", items: parsed.items };
        openPlusModal(
          null,
          `El archivo contiene ${parsed.items.length} polígonos. Simulá la activación del Plan Plus abajo para procesarlos juntos:`
        );
        return;
      }
      if (parsed.isMultiLot) {
        await executeMultiPolygonBatch(parsed.items);
      } else {
        await executePolygonAnalysis(parsed.items[0].feature, parsed.items[0].name);
      }
    } catch (err) {
      showToast(`❌ No se pudo leer el archivo: ${err.message}`);
    }
  });

  // Modal Plan Plus
  document.getElementById("btn-open-plus")?.addEventListener("click", () => {
    pendingPlusAction = null;
    openPlusModal(null);
  });
  document.getElementById("btn-close-plus")?.addEventListener("click", () => {
    pendingPlusAction = null;
    document.getElementById("plus-modal").style.display = "none";
  });
  document.getElementById("btn-close-plus-active")?.addEventListener("click", () => {
    document.getElementById("plus-modal").style.display = "none";
  });
  document.getElementById("btn-sim-plus")?.addEventListener("click", activatePlusAndResume);
  document.getElementById("btn-deactivate-plus")?.addEventListener("click", () => {
    updateState({ isPlusActive: false, plusSimRef: null });
    syncPlusHeaderUi();
    document.getElementById("plus-modal").style.display = "none";
    showToast("Modo gratuito (≤ 500 ha) restaurado.");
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
