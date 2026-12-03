/**
 * Controlador de Barra de Lotes, Línea de Tiempo Fenológica (6 cortes), Leyenda,
 * Panel de Diagnóstico (Semáforo en ha), Agrometeorología y Sponsor Zonal.
 */

import { LAYER_META } from "../config/region_pilot.js";
import { describeObservedCanopy } from "../domain/spectral_math.js";
import { getState, updateState, pickContextualSponsor } from "../state/store.js";
import { fetchFieldWeather } from "../services/weather_service.js";
import { downloadWhatsAppCard } from "../reports/whatsapp_card.js";
import { toggleSwipeMode, zoomToDepartment } from "./map_viewer.js";
import { showToast } from "./toast.js";

let lotCallbacks = {
  onSelectLot: null,
  onDeleteLot: null,
  onRestoreLots: null,
  onClearAllLots: null
};

export function renderPresetBar() {
  const state = getState();
  const bar = document.getElementById("preset-bar");
  if (!bar) return;
  bar.innerHTML = "";

  if (state.fields.length === 0) {
    const restoreBtn = document.createElement("button");
    restoreBtn.className = "preset-btn";
    restoreBtn.textContent = "🔄 Restaurar lote de ejemplo";
    restoreBtn.addEventListener("click", () => lotCallbacks.onRestoreLots?.());
    bar.appendChild(restoreBtn);
    return;
  }

  state.fields.forEach((f) => {
    const btn = document.createElement("button");
    btn.className = "preset-btn" + (state.activeField?.id === f.id ? " active" : "");

    const lbl = document.createElement("span");
    lbl.textContent = `${f.is_custom ? "📌" : "🌾"} ${f.name} (${f.area_ha} ha)`;

    const del = document.createElement("span");
    del.className = "preset-del";
    del.title = "Borrar este polígono";
    del.textContent = "✕";
    del.addEventListener("click", (ev) => {
      ev.stopPropagation();
      lotCallbacks.onDeleteLot?.(f.id);
    });

    btn.appendChild(lbl);
    btn.appendChild(del);
    btn.addEventListener("click", () => lotCallbacks.onSelectLot?.(f.id, true));
    bar.appendChild(btn);
  });
}

function renderEmptyPanelsState() {
  const delCardBtn = document.getElementById("btn-del-active-card");
  if (delCardBtn) delCardBtn.style.display = "none";

  const timeline = document.getElementById("timeline-bar");
  if (timeline) {
    timeline.innerHTML =
      `<div class="timeline-empty-msg">Mapa limpio sin polígonos activos. Hacé clic en <strong>"✏️ Dibujar mi lote (≤ 500 ha)"</strong> para trazar tu campo.</div>`;
  }
  document.getElementById("lot-name").textContent = "Sin lote seleccionado";
  document.getElementById("lot-zone").textContent = "Dibujá un polígono nuevo o restaurá el ejemplo";
  document.getElementById("lot-ha-pill").textContent = "0 ha";
  document.getElementById("ha-alto").textContent = "-- ha";
  document.getElementById("ha-medio").textContent = "-- ha";
  document.getElementById("ha-bajo").textContent = "-- ha";
  document.getElementById("pct-alto").textContent = "--%";
  document.getElementById("pct-medio").textContent = "--%";
  document.getElementById("pct-bajo").textContent = "--%";
  document.getElementById("anomalies-wrap").innerHTML = "";
}

function renderLegend(cut) {
  const state = getState();
  const meta = LAYER_META[state.activeLayer];
  const titleEl = document.getElementById("legend-title-text");
  const modeEl = document.getElementById("legend-mode-badge");
  const gradEl = document.getElementById("legend-gradient");
  const minEl = document.getElementById("legend-min");
  const maxEl = document.getElementById("legend-max");

  titleEl.textContent = meta.title;
  if (state.activeLayer === "rgb") {
    modeEl.textContent = "Óptico 10 m";
    gradEl.style.display = "none";
    minEl.textContent = "Color verdadero mejorado";
    maxEl.textContent = "Sin nubes";
    return;
  }

  gradEl.style.display = "block";
  gradEl.className = "legend-gradient" + (meta.ramp === "water" ? " water" : "");
  const st = cut.stats[state.activeLayer] || cut.stats.ndvi;
  if (state.isLupa) {
    modeEl.textContent = "Lupa P₅–P₉₅";
    minEl.textContent = `P₅: ${st.p5.toFixed(2)} (Bajo lote)`;
    maxEl.textContent = `P₉₅: ${st.p95.toFixed(2)} (Tope lote)`;
  } else {
    modeEl.textContent = "Escala Fija";
    minEl.textContent = meta.minLbl;
    maxEl.textContent = meta.maxLbl;
  }
}

function renderTimelineBar(field) {
  const state = getState();
  const container = document.getElementById("timeline-bar");
  container.innerHTML = "";

  field.cuts.forEach((cut, idx) => {
    const card = document.createElement("div");
    let cls = "cut-card";
    if (idx === state.activeCutIdx) cls += " active";
    else if (state.isSwipe && idx === state.compareLeftCutIdx) cls += " compare-left";
    card.className = cls;

    const ndviMean = cut.stats.ndvi?.mean ?? 0;
    const obsText = `${describeObservedCanopy(ndviMean)} (NDVI ${ndviMean.toFixed(2)})`;
    const fillPct = Math.round(Math.max(8, Math.min(100, (ndviMean / 0.88) * 100)));

    card.innerHTML = `
      <div class="cut-top">
        <span>${cut.label}</span>
        <span>☀️ ${cut.clean_pct}%</span>
      </div>
      <div class="cut-date">${cut.date}</div>
      <div class="cut-stage" title="${obsText}">${obsText}</div>
      <div class="cut-mini-bar"><div class="cut-mini-fill" style="width:${fillPct}%"></div></div>
    `;

    card.addEventListener("click", (ev) => {
      const st = getState();
      if (st.isSwipe && ev.shiftKey) {
        updateState({ compareLeftCutIdx: idx });
      } else {
        const nextCompare = st.isSwipe && idx === st.compareLeftCutIdx ? st.activeCutIdx : st.compareLeftCutIdx;
        updateState({ activeCutIdx: idx, compareLeftCutIdx: nextCompare });
      }
    });
    container.appendChild(card);
  });
}

function renderDiagnosisAndSponsor(field, cut) {
  const state = getState();
  const delCardBtn = document.getElementById("btn-del-active-card");
  if (delCardBtn) delCardBtn.style.display = "inline-flex";

  document.getElementById("lot-name").textContent = field.name;
  document.getElementById("lot-zone").textContent = `${field.zone} • Corte ${cut.date}`;
  document.getElementById("lot-ha-pill").textContent = `${field.area_ha} ha`;

  const statKey = state.activeLayer === "rgb" ? "ndvi" : state.activeLayer;
  const st = cut.stats[statKey] || cut.stats.ndvi;
  document.getElementById("sem-index-label").textContent =
    `${LAYER_META[statKey].title} • Promedio: ${st.mean.toFixed(2)}`;

  document.getElementById("bar-alto").style.width = `${st.pct_alto}%`;
  document.getElementById("bar-medio").style.width = `${st.pct_medio}%`;
  document.getElementById("bar-bajo").style.width = `${st.pct_bajo}%`;

  document.getElementById("ha-alto").textContent = `${st.ha_alto} ha`;
  document.getElementById("pct-alto").textContent = `${st.pct_alto}% del lote`;
  document.getElementById("ha-medio").textContent = `${st.ha_medio} ha`;
  document.getElementById("pct-medio").textContent = `${st.pct_medio}% del lote`;
  document.getElementById("ha-bajo").textContent = `${st.ha_bajo} ha`;
  document.getElementById("pct-bajo").textContent = `${st.pct_bajo}% del lote`;

  const anomWrap = document.getElementById("anomalies-wrap");
  anomWrap.innerHTML = "";
  if (cut.anomalies?.length) {
    cut.anomalies.forEach((a) => {
      const div = document.createElement("div");
      div.className = "anomaly-box";
      div.innerHTML = `<strong>⚠️ ${a.title}:</strong> ${a.detail}`;
      anomWrap.appendChild(div);
    });
  }

  const sponsor = pickContextualSponsor(cut.anomalies);
  document.getElementById("sp-brand").textContent = sponsor.brand;
  document.getElementById("sp-text").textContent = sponsor.headline;
  document.getElementById("sp-cta-text").textContent = sponsor.ctaText;
}

export function renderPanelsFromState() {
  renderPresetBar();
  const state = getState();
  const field = state.activeField;
  if (!field || !field.cuts?.length) {
    renderEmptyPanelsState();
    return;
  }

  const cut = field.cuts[state.activeCutIdx] || field.cuts[0];
  renderLegend(cut);
  renderTimelineBar(field);
  renderDiagnosisAndSponsor(field, cut);
}

export async function refreshWeatherPanel(field) {
  const wBox = document.getElementById("weather-content");
  if (!wBox) return;
  if (!field?.centroid) {
    wBox.innerHTML = `<div class="meta-line">Seleccioná un lote para consultar lluvia y condiciones de aplicación.</div>`;
    return;
  }

  const [lon, lat] = field.centroid;
  wBox.innerHTML = `<div class="meta-line">Consultando lluvia y Delta-T en (${lat.toFixed(3)}, ${lon.toFixed(3)})...</div>`;

  try {
    const summary = await fetchFieldWeather(lon, lat);
    getState().weatherTextForCard = summary.cardSummary;

    wBox.innerHTML = `
      <div class="weather-grid">
        <div class="w-stat">
          <div class="w-lbl">Lluvia últimos 7 días</div>
          <div class="w-val">${summary.rain7Past.toFixed(1)} mm</div>
        </div>
        <div class="w-stat">
          <div class="w-lbl">Acumulado 30 días</div>
          <div class="w-val">${summary.rain30.toFixed(0)} mm</div>
        </div>
        <div class="w-stat">
          <div class="w-lbl">Pronóstico próx. 7 días</div>
          <div class="w-val">${summary.rain7Next.toFixed(1)} mm</div>
        </div>
        <div class="w-stat">
          <div class="w-lbl">Actual en el lote</div>
          <div class="w-val">${summary.tempC.toFixed(1)}°C • ${summary.windKmh.toFixed(0)} km/h</div>
        </div>
      </div>
      <div class="spray-banner ${summary.spray.statusClass}">
        <span>${summary.spray.title}</span>
        <span class="spray-detail-text">${summary.spray.detail}</span>
      </div>
    `;
  } catch (err) {
    console.warn("Weather fetch failed:", err);
    wBox.innerHTML = `<div class="meta-line">Clima temporalmente sin conexión.</div>`;
  }
}

export function initSidebarAndToolbar(callbacks) {
  lotCallbacks = { ...lotCallbacks, ...callbacks };

  document.querySelectorAll(".layer-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".layer-pill").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      updateState({ activeLayer: btn.dataset.layer });
    });
  });

  const btnLupa = document.getElementById("btn-lupa");
  btnLupa?.addEventListener("click", () => {
    const nextLupa = !getState().isLupa;
    btnLupa.classList.toggle("active", nextLupa);
    btnLupa.textContent = nextLupa ? "🔍 Lupa Ambientes: ACTIVA" : "🔍 Lupa Ambientes: OFF";
    updateState({ isLupa: nextLupa });
  });

  document.getElementById("btn-swipe")?.addEventListener("click", () => toggleSwipeMode());

  document.getElementById("opacity-slider")?.addEventListener("input", (e) => {
    updateState({ opacity: parseInt(e.target.value, 10) / 100 });
  });

  document.getElementById("btn-sponsor-cta")?.addEventListener("click", () => {
    const st = getState();
    const areaTxt = st.activeField ? `${st.activeField.area_ha} ha` : "consulta zonal";
    showToast(`📲 [Demo Lead B2B Registrado]: Consulta enviada a "${st.currentSponsor.brand}" por lote (${areaTxt}) en Río Cuarto.`);
  });

  document.getElementById("btn-whatsapp-card")?.addEventListener("click", async () => {
    const st = getState();
    const field = st.activeField;
    const cut = field?.cuts?.[st.activeCutIdx];
    if (!field || !cut) return;
    showToast("🖼️ Generando Ficha Resumen de alta resolución lista para WhatsApp...");
    try {
      await downloadWhatsAppCard({
        field,
        cut,
        layerKey: st.activeLayer,
        layerTitle: LAYER_META[st.activeLayer].title,
        isLupa: st.isLupa,
        weatherSummary: st.weatherTextForCard,
        sponsor: st.currentSponsor
      });
    } catch (err) {
      console.error(err);
      showToast("❌ No se pudo generar la ficha PNG.");
    }
  });

  document.getElementById("btn-clear-all")?.addEventListener("click", () => lotCallbacks.onClearAllLots?.());
  document.getElementById("btn-del-active-card")?.addEventListener("click", () => {
    const active = getState().activeField;
    if (active) lotCallbacks.onDeleteLot?.(active.id);
  });
  document.getElementById("btn-zoom-depto")?.addEventListener("click", zoomToDepartment);
}
