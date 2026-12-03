/**
 * Herramienta de Dibujo Interactivo de Polígonos con Nodos Arrastrables,
 * Lupa Óptica Circular ×3 con Cruz Reticular y Contador de Hectáreas en Vivo.
 */

import { QUOTAS_AND_PRICING } from "../config/region_pilot.js";
import { getState, updateState } from "../state/store.js";
import {
  getMainMap,
  createSatelliteBaseStyle,
  clearLotCornerMarkers,
  clearActiveMapVisuals,
  toggleSwipeMode,
  renderMapState
} from "./map_viewer.js";
import { renderPanelsFromState } from "./sidebar_timeline.js";
import { showToast } from "./toast.js";

let mapLoupe = null;
let loupeLoaded = false;
let drawVertexMarkers = [];
let isDraggingVertex = false;
let hoveredVertexIdx = -1;
let suppressMapClickUntil = 0;
let onAnalyzePolygonCallback = null;

function ensureLoupeMap() {
  if (mapLoupe) return;
  const mapMain = getMainMap();
  mapLoupe = new window.maplibregl.Map({
    container: "map-loupe",
    style: createSatelliteBaseStyle(),
    center: mapMain.getCenter(),
    zoom: Math.min(18.2, mapMain.getZoom() + 2.4),
    interactive: false,
    attributionControl: false
  });
  mapLoupe.on("load", () => {
    loupeLoaded = true;
    mapLoupe.addSource("loupe-draw-preview", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] }
    });
    mapLoupe.addLayer({
      id: "loupe-draw-fill",
      type: "fill",
      source: "loupe-draw-preview",
      filter: ["==", "$type", "Polygon"],
      paint: {
        "fill-color": ["case", ["get", "overLimit"], "#ef4444", "#22c55e"],
        "fill-opacity": 0.2
      }
    });
    mapLoupe.addLayer({
      id: "loupe-draw-line",
      type: "line",
      source: "loupe-draw-preview",
      paint: {
        "line-color": ["case", ["get", "overLimit"], "#f87171", "#4ade80"],
        "line-width": 2.2,
        "line-dasharray": [2, 2]
      }
    });
    updateDrawGeometryOnly();
  });
}

function hideVertexLoupe() {
  const el = document.getElementById("vertex-loupe");
  if (el) el.style.display = "none";
}

function showVertexLoupe(clientX, clientY, lngLat, badgeText = "LUPA ×3", snapped = false) {
  const state = getState();
  const loupeEl = document.getElementById("vertex-loupe");
  if (!loupeEl || !state.drawing || !state.vertexLoupeEnabled) {
    hideVertexLoupe();
    return;
  }
  ensureLoupeMap();

  const mapMain = getMainMap();
  const wrapRect = document.getElementById("maps-wrapper").getBoundingClientRect();
  const relX = clientX - wrapRect.left;
  const relY = clientY - wrapRect.top;
  const size = 168;

  let left = relX + 26;
  let top = relY - size - 20;
  if (left + size + 12 > wrapRect.width) left = relX - size - 26;
  if (top < 62) top = relY + 26;
  left = Math.max(8, Math.min(wrapRect.width - size - 8, left));
  top = Math.max(8, Math.min(wrapRect.height - size - 8, top));

  const wasHidden = loupeEl.style.display === "none" || !loupeEl.style.display;
  loupeEl.style.display = "block";
  loupeEl.style.left = `${left}px`;
  loupeEl.style.top = `${top}px`;
  loupeEl.classList.toggle("snapped-node", snapped);

  const badgeEl = document.getElementById("loupe-badge");
  if (badgeEl) badgeEl.textContent = badgeText;

  if (wasHidden) mapLoupe.resize();
  const targetZoom = Math.min(18.2, Math.max(15.3, mapMain.getZoom() + 2.45));
  mapLoupe.jumpTo({
    center: [lngLat.lng, lngLat.lat],
    zoom: targetZoom
  });
}

function clearDrawVertexMarkers() {
  drawVertexMarkers.forEach((m) => m.remove());
  drawVertexMarkers = [];
}

function getDrawnPolygonFeature() {
  const { drawPts } = getState();
  if (drawPts.length < 3) return null;
  const ring = [...drawPts, drawPts[0]];
  return {
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: [ring] }
  };
}

function updateDrawGeometryOnly() {
  const state = getState();
  const mapMain = getMainMap();
  const feats = [];
  const hud = document.getElementById("draw-hud");
  const countEl = document.getElementById("draw-ha-text");
  const analyzeBtn = document.getElementById("btn-run-draw");

  const polyFeat = getDrawnPolygonFeature();
  if (polyFeat) {
    const areaHa = window.turf.area(polyFeat) / 10000.0;
    const isPlus = state.isPlusActive;
    const over = !isPlus && areaHa > QUOTAS_AND_PRICING.maxFreeHa;
    polyFeat.properties.overLimit = over;
    feats.push(polyFeat);

    hud.classList.toggle("over-limit", over);
    if (over) {
      countEl.textContent = `🔴 ${areaHa.toFixed(1)} ha — Supera tope gratis (${QUOTAS_AND_PRICING.maxFreeHa} ha)`;
      analyzeBtn.textContent = "⭐ Simular Plan Plus y Analizar";
    } else if (isPlus) {
      countEl.textContent = `🟢 ${areaHa.toFixed(1)} ha • Plan Plus activo (sin tope)`;
      analyzeBtn.textContent = "🛰️ Analizar 6 Fechas en Vivo";
    } else {
      countEl.textContent = `🟢 ${areaHa.toFixed(1)} ha / máx. ${QUOTAS_AND_PRICING.maxFreeHa} ha gratis`;
      analyzeBtn.textContent = "🛰️ Analizar 6 Fechas en Vivo";
    }
    analyzeBtn.disabled = false;
  } else {
    if (state.drawPts.length === 2) {
      feats.push({
        type: "Feature",
        properties: { overLimit: false },
        geometry: { type: "LineString", coordinates: state.drawPts }
      });
    }
    hud.classList.remove("over-limit");
    countEl.textContent = `Marcá al menos 3 esquinas del lote (${state.drawPts.length}/3)...`;
    analyzeBtn.textContent = "🛰️ Analizar 6 Fechas en Vivo";
    analyzeBtn.disabled = true;
  }

  const fc = { type: "FeatureCollection", features: feats };
  mapMain?.getSource("draw-preview")?.setData(fc);
  if (loupeLoaded && mapLoupe) {
    mapLoupe.getSource("loupe-draw-preview")?.setData(fc);
  }
}

function refreshDrawPreview() {
  const state = getState();
  const mapMain = getMainMap();
  updateDrawGeometryOnly();
  clearDrawVertexMarkers();
  if (!state.drawing || !mapMain) return;

  const deptoFeat = state.deptoGeojson.features[0];

  state.drawPts.forEach((pt, idx) => {
    const el = document.createElement("div");
    el.className = "draw-vertex-handle";
    el.title = `Vértice #${idx + 1}: arrastrá para mover • clic derecho para borrar`;

    const marker = new window.maplibregl.Marker({
      element: el,
      draggable: true,
      anchor: "center"
    })
      .setLngLat(pt)
      .addTo(mapMain);

    el.addEventListener("mouseenter", () => {
      if (isDraggingVertex) return;
      hoveredVertexIdx = idx;
      const cur = state.drawPts[idx];
      const scr = mapMain.project(cur);
      const rect = mapMain.getContainer().getBoundingClientRect();
      showVertexLoupe(
        rect.left + scr.x,
        rect.top + scr.y,
        { lng: cur[0], lat: cur[1] },
        `NODO #${idx + 1} • ARRASTRÁ`,
        true
      );
    });

    el.addEventListener("mouseleave", () => {
      if (!isDraggingVertex) hoveredVertexIdx = -1;
    });

    el.addEventListener("click", (ev) => ev.stopPropagation());

    el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      hoveredVertexIdx = -1;
      state.drawPts.splice(idx, 1);
      refreshDrawPreview();
      showToast(`↩ Se quitó el vértice #${idx + 1}.`);
    });

    marker.on("dragstart", () => {
      isDraggingVertex = true;
      hoveredVertexIdx = idx;
      el.classList.add("dragging");
    });

    marker.on("drag", () => {
      const pos = marker.getLngLat();
      if (!window.turf.booleanPointInPolygon(window.turf.point([pos.lng, pos.lat]), deptoFeat)) {
        marker.setLngLat(state.drawPts[idx]);
        return;
      }
      state.drawPts[idx] = [pos.lng, pos.lat];
      updateDrawGeometryOnly();

      const scr = mapMain.project(pos);
      const rect = mapMain.getContainer().getBoundingClientRect();
      showVertexLoupe(
        rect.left + scr.x,
        rect.top + scr.y,
        pos,
        `AJUSTANDO VÉRTICE #${idx + 1}`,
        true
      );
    });

    marker.on("dragend", () => {
      isDraggingVertex = false;
      hoveredVertexIdx = -1;
      suppressMapClickUntil = Date.now() + 220;
      el.classList.remove("dragging");
    });

    drawVertexMarkers.push(marker);
  });
}

export function startDrawingMode() {
  const state = getState();
  const mapMain = getMainMap();
  if (!mapMain) return;

  if (state.isSwipe) toggleSwipeMode(false);
  state.drawing = true;
  state.drawPts = [];
  clearLotCornerMarkers();
  clearActiveMapVisuals();
  ensureLoupeMap();
  mapMain.getCanvas().style.cursor = "crosshair";
  document.getElementById("draw-hud").style.display = "flex";
  refreshDrawPreview();
  showToast("✏️ Marcá las esquinas de tu lote con la Lupa activa. Antes de analizar, podés arrastrar cualquier nodo para clavarlo en el esquinero.");
}

export function cancelDrawingMode() {
  const state = getState();
  const mapMain = getMainMap();
  state.drawing = false;
  isDraggingVertex = false;
  hoveredVertexIdx = -1;
  state.drawPts = [];
  clearDrawVertexMarkers();
  hideVertexLoupe();

  if (mapMain) {
    mapMain.getCanvas().style.cursor = "";
    const emptyFc = { type: "FeatureCollection", features: [] };
    mapMain.getSource("draw-preview")?.setData(emptyFc);
    if (loupeLoaded && mapLoupe) {
      mapLoupe.getSource("loupe-draw-preview")?.setData(emptyFc);
    }
  }
  document.getElementById("draw-hud").style.display = "none";
  renderMapState();
  renderPanelsFromState();
}

export function refreshDrawHudIfActive() {
  if (getState().drawing) {
    updateDrawGeometryOnly();
  }
}

export function initPolygonDrawer({ onAnalyzePolygon }) {
  onAnalyzePolygonCallback = onAnalyzePolygon;
  const mapMain = getMainMap();

  mapMain.addSource("draw-preview", {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] }
  });
  mapMain.addLayer({
    id: "draw-preview-fill",
    type: "fill",
    source: "draw-preview",
    filter: ["==", "$type", "Polygon"],
    paint: {
      "fill-color": ["case", ["get", "overLimit"], "#ef4444", "#22c55e"],
      "fill-opacity": 0.28
    }
  });
  mapMain.addLayer({
    id: "draw-preview-line",
    type: "line",
    source: "draw-preview",
    paint: {
      "line-color": ["case", ["get", "overLimit"], "#f87171", "#4ade80"],
      "line-width": 2.5,
      "line-dasharray": [2, 2]
    }
  });

  mapMain.on("mousemove", (e) => {
    const st = getState();
    if (!st.drawing || isDraggingVertex || hoveredVertexIdx !== -1) return;
    if (e.originalEvent) {
      showVertexLoupe(
        e.originalEvent.clientX,
        e.originalEvent.clientY,
        e.lngLat,
        "PUNTERO • LUPA ×3",
        false
      );
    }
  });

  mapMain.getContainer().addEventListener("mouseleave", () => {
    if (!isDraggingVertex) hideVertexLoupe();
  });

  mapMain.on("click", (e) => {
    const st = getState();
    if (!st.drawing || isDraggingVertex || Date.now() < suppressMapClickUntil) return;
    const pt = [e.lngLat.lng, e.lngLat.lat];
    const deptoFeat = st.deptoGeojson.features[0];
    if (!window.turf.booleanPointInPolygon(window.turf.point(pt), deptoFeat)) {
      showToast("📍 Punto fuera del límite: este Piloto opera dentro del Departamento Río Cuarto.");
      return;
    }
    st.drawPts.push(pt);
    refreshDrawPreview();
  });

  document.getElementById("btn-draw-lot")?.addEventListener("click", startDrawingMode);

  const btnVL = document.getElementById("btn-vertex-loupe");
  btnVL?.addEventListener("click", () => {
    const nextVal = !getState().vertexLoupeEnabled;
    updateState({ vertexLoupeEnabled: nextVal });
    btnVL.classList.toggle("active", nextVal);
    btnVL.textContent = nextVal ? "🔎 Lupa Vértice: ON" : "🔎 Lupa Vértice: OFF";
    if (!nextVal) hideVertexLoupe();
  });

  document.getElementById("btn-undo-pt")?.addEventListener("click", () => {
    getState().drawPts.pop();
    refreshDrawPreview();
  });

  document.getElementById("btn-cancel-draw")?.addEventListener("click", cancelDrawingMode);

  document.getElementById("btn-run-draw")?.addEventListener("click", () => {
    const polyFeat = getDrawnPolygonFeature();
    const customInput = document.getElementById("draw-lot-name");
    const typedName = customInput ? customInput.value.trim() : "";
    if (polyFeat && onAnalyzePolygonCallback) {
      if (customInput) customInput.value = "";
      onAnalyzePolygonCallback(polyFeat, typedName || null);
    }
  });
}
