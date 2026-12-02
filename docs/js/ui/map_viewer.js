/**
 * Controlador del Visor Cartográfico Dual (MapLibre Principal + Comparador Cortina Antes/Ahora).
 * Maneja capas departamentales, rasters de índices, contornos clicables y marcadores ✕ por lote.
 */

import { ENDPOINTS, REGION_PILOT } from "../config/region_pilot.js";
import { getTopRightCorner } from "../domain/anti_scraping.js";
import { getState, updateState } from "../state/store.js";
import { showToast } from "./toast.js";

let mapMain = null;
let mapCompare = null;
let syncingMaps = false;
let lotCornerMarkers = [];

let onSelectLotCallback = null;
let onDeleteLotCallback = null;

export function createSatelliteBaseStyle() {
  return {
    version: 8,
    sources: {
      esri_sat: {
        type: "raster",
        tiles: [ENDPOINTS.esriTiles],
        tileSize: 256,
        maxzoom: 18,
        attribution: "© Esri World Imagery • Contiene datos Copernicus Sentinel (2025–2026)"
      }
    },
    layers: [
      {
        id: "esri-sat-layer",
        type: "raster",
        source: "esri_sat",
        minzoom: 0,
        maxzoom: 20
      }
    ]
  };
}

function buildWorldMaskWithHole(deptoFeature) {
  const outerWorld = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85]
  ];
  const geom = deptoFeature.geometry;
  const holes = [];
  if (geom.type === "Polygon") {
    holes.push(geom.coordinates[0]);
  } else if (geom.type === "MultiPolygon") {
    geom.coordinates.forEach((p) => holes.push(p[0]));
  }
  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [outerWorld, ...holes]
    }
  };
}

function setupDepartmentLayers(map, isInteractiveMain) {
  const state = getState();
  const deptoFeat = state.deptoGeojson.features[0];
  const worldMask = buildWorldMaskWithHole(deptoFeat);

  map.addSource("world-mask", { type: "geojson", data: worldMask });
  map.addLayer({
    id: "outside-riocuarto-veil",
    type: "fill",
    source: "world-mask",
    paint: {
      "fill-color": "#050d08",
      "fill-opacity": 0.64
    }
  });

  map.addSource("depto-border", { type: "geojson", data: state.deptoGeojson });
  map.addLayer({
    id: "depto-border-glow",
    type: "line",
    source: "depto-border",
    paint: {
      "line-color": "#4ade80",
      "line-width": 2.5,
      "line-opacity": 0.85
    }
  });

  map.addSource("active-lot-outline", {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] }
  });
  map.addLayer({
    id: "active-lot-line",
    type: "line",
    source: "active-lot-outline",
    paint: {
      "line-color": "#ffffff",
      "line-width": 2.5
    }
  });

  if (!isInteractiveMain) return;

  map.addSource("all-lots-outline", {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] }
  });
  map.addLayer({
    id: "all-lots-fill-hit",
    type: "fill",
    source: "all-lots-outline",
    paint: {
      "fill-color": "#4ade80",
      "fill-opacity": ["case", ["get", "isActive"], 0.0, 0.12]
    }
  });
  map.addLayer({
    id: "all-lots-dashed-line",
    type: "line",
    source: "all-lots-outline",
    paint: {
      "line-color": "#86efac",
      "line-width": ["case", ["get", "isActive"], 0, 2],
      "line-dasharray": [2, 2]
    }
  });

  map.on("click", "all-lots-fill-hit", (ev) => {
    const st = getState();
    if (st.drawing) return;
    const clickedId = ev.features?.[0]?.properties?.id;
    if (clickedId && clickedId !== st.activeField?.id && onSelectLotCallback) {
      onSelectLotCallback(clickedId, true);
    }
  });

  state.localidades.forEach((loc) => {
    const el = document.createElement("div");
    el.className = "locality-marker-pill";
    el.textContent = `📍 ${loc.name}`;
    new window.maplibregl.Marker({ element: el, anchor: "bottom" })
      .setLngLat(loc.coords)
      .addTo(map);
  });
}

function setupSwipeDragEvents() {
  const divEl = document.getElementById("swipe-divider");
  const wrapper = document.getElementById("maps-wrapper");
  if (!divEl || !wrapper) return;

  let draggingSwipe = false;
  const onMoveSwipe = (clientX) => {
    if (!draggingSwipe) return;
    const rect = wrapper.getBoundingClientRect();
    const pct = ((clientX - rect.left) / rect.width) * 100;
    updateSwipeSplit(pct);
  };

  divEl.addEventListener("mousedown", () => { draggingSwipe = true; });
  window.addEventListener("mouseup", () => { draggingSwipe = false; });
  window.addEventListener("mousemove", (e) => onMoveSwipe(e.clientX));
  divEl.addEventListener("touchstart", () => { draggingSwipe = true; }, { passive: true });
  window.addEventListener("touchend", () => { draggingSwipe = false; });
  window.addEventListener("touchmove", (e) => {
    if (e.touches[0]) onMoveSwipe(e.touches[0].clientX);
  }, { passive: true });
}

export async function initMaps({ onSelectLot, onDeleteLot }) {
  onSelectLotCallback = onSelectLot;
  onDeleteLotCallback = onDeleteLot;

  mapMain = new window.maplibregl.Map({
    container: "map-main",
    style: createSatelliteBaseStyle(),
    center: REGION_PILOT.initialCenter,
    zoom: REGION_PILOT.initialZoom,
    maxPitch: 0
  });
  mapMain.addControl(new window.maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

  mapCompare = new window.maplibregl.Map({
    container: "map-compare",
    style: createSatelliteBaseStyle(),
    center: REGION_PILOT.initialCenter,
    zoom: REGION_PILOT.initialZoom,
    interactive: false
  });

  mapMain.on("move", () => {
    const st = getState();
    if (syncingMaps || !st.isSwipe) return;
    syncingMaps = true;
    mapCompare.jumpTo({
      center: mapMain.getCenter(),
      zoom: mapMain.getZoom(),
      bearing: mapMain.getBearing(),
      pitch: mapMain.getPitch()
    });
    syncingMaps = false;
  });

  await Promise.all([
    new Promise((res) => mapMain.on("load", res)),
    new Promise((res) => mapCompare.on("load", res))
  ]);

  setupDepartmentLayers(mapMain, true);
  setupDepartmentLayers(mapCompare, false);
  setupSwipeDragEvents();

  return { mapMain, mapCompare };
}

export function getMainMap() {
  return mapMain;
}

export function clearLotCornerMarkers() {
  lotCornerMarkers.forEach((m) => m.remove());
  lotCornerMarkers = [];
}

export function renderLotCornerMarkers() {
  clearLotCornerMarkers();
  const state = getState();
  if (!mapMain || state.drawing) return;

  const allPolyFeats = state.fields.map((f) => ({
    type: "Feature",
    properties: { id: f.id, isActive: state.activeField?.id === f.id },
    geometry: f.geometry
  }));
  mapMain.getSource("all-lots-outline")?.setData({
    type: "FeatureCollection",
    features: allPolyFeats
  });

  state.fields.forEach((f) => {
    const corner = getTopRightCorner(f.geometry);
    const el = document.createElement("div");
    el.className = "lot-corner-del-marker";
    el.title = `Borrar lote "${f.name}"`;
    el.textContent = "✕";
    el.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (onDeleteLotCallback) onDeleteLotCallback(f.id);
    });
    const marker = new window.maplibregl.Marker({
      element: el,
      anchor: "center",
      offset: [6, -6]
    })
      .setLngLat(corner)
      .addTo(mapMain);
    lotCornerMarkers.push(marker);
  });
}

export function clearActiveMapVisuals() {
  [
    [mapMain, "sat-main-lyr", "sat-main-src"],
    [mapCompare, "sat-comp-lyr", "sat-comp-src"]
  ].forEach(([m, lyr, src]) => {
    if (!m) return;
    if (m.getLayer(lyr)) m.removeLayer(lyr);
    if (m.getSource(src)) m.removeSource(src);
  });
  const emptyFc = { type: "FeatureCollection", features: [] };
  mapMain?.getSource("active-lot-outline")?.setData(emptyFc);
  mapMain?.getSource("all-lots-outline")?.setData(emptyFc);
  mapCompare?.getSource("active-lot-outline")?.setData(emptyFc);
}

function getRasterUrlForCut(cut, activeLayer, isLupa) {
  if (!cut) return null;
  if (activeLayer === "rgb") return cut.layers.rgb;
  const suffix = isLupa ? "lupa" : "abs";
  return cut.layers[`${activeLayer}_${suffix}`] || cut.layers.rgb;
}

function upsertRasterLayer(map, sourceId, layerId, url, coords, opacity) {
  if (!map || !url || !coords) return;
  const existing = map.getSource(sourceId);
  if (existing) {
    existing.updateImage({ url, coordinates: coords });
    if (map.getLayer(layerId)) {
      map.setPaintProperty(layerId, "raster-opacity", opacity);
    }
  } else {
    map.addSource(sourceId, {
      type: "image",
      url,
      coordinates: coords
    });
    map.addLayer(
      {
        id: layerId,
        type: "raster",
        source: sourceId,
        paint: {
          "raster-opacity": opacity,
          "raster-fade-duration": 0
        }
      },
      "active-lot-line"
    );
  }
}

export function renderMapState() {
  const state = getState();
  renderLotCornerMarkers();

  const field = state.activeField;
  if (!field || !field.cuts?.length) {
    clearActiveMapVisuals();
    return;
  }

  const mainCut = field.cuts[state.activeCutIdx] || field.cuts[0];
  const mainUrl = getRasterUrlForCut(mainCut, state.activeLayer, state.isLupa);
  upsertRasterLayer(mapMain, "sat-main-src", "sat-main-lyr", mainUrl, field.image_coordinates, state.opacity);

  const outlineGeo = {
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: {}, geometry: field.geometry }]
  };
  mapMain?.getSource("active-lot-outline")?.setData(outlineGeo);
  mapCompare?.getSource("active-lot-outline")?.setData(outlineGeo);

  if (state.isSwipe) {
    const leftCut = field.cuts[state.compareLeftCutIdx] || field.cuts[0];
    const leftUrl = getRasterUrlForCut(leftCut, state.activeLayer, state.isLupa);
    upsertRasterLayer(mapCompare, "sat-comp-src", "sat-comp-lyr", leftUrl, field.image_coordinates, state.opacity);

    const tagL = document.getElementById("swipe-tag-left");
    const tagR = document.getElementById("swipe-tag-right");
    if (tagL) tagL.textContent = `◀ ANTES: ${leftCut.label} (${leftCut.date})`;
    if (tagR) tagR.textContent = `AHORA: ${mainCut.label} (${mainCut.date}) ▶`;
  }
}

export function updateSwipeSplit(pct) {
  const clamped = Math.max(5, Math.min(95, pct));
  getState().swipePct = clamped;
  const compEl = document.getElementById("map-compare");
  const divEl = document.getElementById("swipe-divider");
  if (compEl) compEl.style.clipPath = `inset(0 ${100 - clamped}% 0 0)`;
  if (divEl) divEl.style.left = `${clamped}%`;
}

export function toggleSwipeMode(forceVal) {
  const state = getState();
  const nextVal = typeof forceVal === "boolean" ? forceVal : !state.isSwipe;

  const btn = document.getElementById("btn-swipe");
  const compEl = document.getElementById("map-compare");
  const divEl = document.getElementById("swipe-divider");
  const tagL = document.getElementById("swipe-tag-left");
  const tagR = document.getElementById("swipe-tag-right");

  btn?.classList.toggle("active", nextVal);
  if (nextVal) {
    compEl.style.display = "block";
    divEl.style.display = "block";
    tagL.style.display = "block";
    tagR.style.display = "block";
    mapCompare.resize();
    mapCompare.jumpTo({
      center: mapMain.getCenter(),
      zoom: mapMain.getZoom(),
      bearing: mapMain.getBearing(),
      pitch: mapMain.getPitch()
    });
    updateSwipeSplit(state.swipePct);
    showToast("💡 Cortina activa: arrastrá el divisor central. (Shift + Clic en una fecha abajo cambia el lado 'ANTES').");
  } else {
    compEl.style.display = "none";
    divEl.style.display = "none";
    tagL.style.display = "none";
    tagR.style.display = "none";
  }

  updateState({ isSwipe: nextVal });
}

export function flyToField(field) {
  if (!mapMain || !field) return;
  const bbox = window.turf.bbox({ type: "Feature", geometry: field.geometry });
  mapMain.fitBounds(
    [
      [bbox[0], bbox[1]],
      [bbox[2], bbox[3]]
    ],
    { padding: 75, duration: 1100 }
  );
}

export function zoomToDepartment() {
  const state = getState();
  if (!mapMain || !state.deptoGeojson) return;
  const bbox = window.turf.bbox(state.deptoGeojson);
  mapMain.fitBounds(
    [
      [bbox[0], bbox[1]],
      [bbox[2], bbox[3]]
    ],
    { padding: 30, duration: 1000 }
  );
}
