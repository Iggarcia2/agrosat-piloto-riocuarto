import { processLivePolygon } from "./live_processor.js?v=6";
import { generatePaidMultiLotPdf } from "./pdf_report.js?v=6";
import { downloadWhatsAppCard } from "./card_export.js?v=6";

const COOLDOWN_SECONDS = 75;
const MAX_FREE_HA = 500.0;
const MAX_DAILY_FREE = 10;

const LAYER_META = {
  rgb: { title: "Vista Real (RGB)", minLbl: "Color natural", maxLbl: "10 m Sentinel-2", ramp: "none" },
  ndvi: { title: "Vigor y Malezas (NDVI)", minLbl: "0,08 Suelo/Bajo", maxLbl: "0,86 Máx. Vigor", ramp: "veg" },
  msavi2: { title: "Emergencia Inicial (MSAVI2)", minLbl: "0,05 Suelo", maxLbl: "0,78 Cobertura", ramp: "veg" },
  ndre: { title: "Nutrición y Clorofila (NDRE)", minLbl: "0,05 Bajo N", maxLbl: "0,65 Óptimo N", ramp: "veg" },
  ndmi: { title: "Agua en Planta (NDMI)", minLbl: "-0,18 Seco", maxLbl: "+0,48 Turgente", ramp: "water" }
};

// Sponsors simulados hiper-segmentados para la Demo Departamento Río Cuarto
const SPONSORS_RIO_CUARTO = {
  default: {
    brand: "AgroSur Insumos & Semillas • Río Cuarto",
    headline: "Híbridos de maíz y fiscalizadas de soja adaptadas al sur de Córdoba. Atención técnica en Ruta A005 y Ruta 35.",
    ctaText: "💬 Contactar asesor zonal",
    impressions: 1420
  },
  barbecho_malezas: {
    brand: "FitoQuímica Río Cuarto • Protección",
    headline: "Vegetación activa detectada en barbecho. Programas pre-emergentes para rama negra y yuyo colorado.",
    ctaText: "💬 Consultar receta en Río Cuarto",
    impressions: 890
  },
  estres_hidrico: {
    brand: "Seguros Agrícolas del Sur • Río Cuarto",
    headline: "Cobertura contra granizo, vientos y déficit hídrico estival con tasación satelital directa.",
    ctaText: "🛡️ Cotizar seguro de este lote",
    impressions: 640
  }
};

const state = {
  deptoGeojson: null,
  localidades: [],
  initialPresets: [],
  fields: [],
  activeField: null,
  activeCutIdx: 1,       // 0-based: arrancamos en Febrero (Corte 2, índice 1 = pleno verano!)
  compareLeftCutIdx: 3,  // Corte 4 Junio (invierno) para contraste brutal Antes/Ahora
  activeLayer: "ndvi",
  isLupa: true,
  isSwipe: false,
  swipePct: 50,
  opacity: 0.9,
  weatherTextForCard: "",
  currentSponsor: SPONSORS_RIO_CUARTO.default,
  // Dibujo interactivo
  drawing: false,
  drawPts: [],
  lastLiveProcessTs: 0,
  dailyCount: 0,
  customRectHistory: []
};

let mapMain = null;
let mapCompare = null;
let syncingMaps = false;
let lotCornerMarkers = [];

function getTopRightCorner(geom) {
  let ring = [];
  if (geom.type === "Polygon") {
    ring = geom.coordinates[0] || [];
  } else if (geom.type === "MultiPolygon") {
    ring = (geom.coordinates[0] && geom.coordinates[0][0]) || [];
  }
  if (!ring.length) return [-64.35, -33.13];
  // Vértice real más arriba y a la derecha (mayor longitud + latitud = esquina Noreste del lote)
  return ring.reduce((best, pt) => (pt[0] + pt[1] > best[0] + best[1] ? pt : best), ring[0]);
}

function clearLotCornerMarkers() {
  lotCornerMarkers.forEach((m) => m.remove());
  lotCornerMarkers = [];
}

function renderLotCornerMarkers() {
  clearLotCornerMarkers();
  if (!mapMain || state.drawing) return;

  // Actualizar contornos de todos los lotes cargados (nuevos o de ejemplo)
  const allPolyFeats = state.fields.map((f) => ({
    type: "Feature",
    properties: { id: f.id, isActive: state.activeField?.id === f.id },
    geometry: f.geometry
  }));
  mapMain.getSource("all-lots-outline")?.setData({
    type: "FeatureCollection",
    features: allPolyFeats
  });

  // Colocar cruz ✕ arriba a la derecha de CADA lote (nuevo o de ejemplo) sobre el mapa
  state.fields.forEach((f) => {
    const corner = getTopRightCorner(f.geometry);
    const el = document.createElement("div");
    el.className = "lot-corner-del-marker";
    el.title = `Borrar lote "${f.name}"`;
    el.textContent = "✕";
    el.addEventListener("click", (ev) => {
      ev.stopPropagation();
      deleteField(f.id);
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

function createBaseStyle() {
  return {
    version: 8,
    sources: {
      esri_sat: {
        type: "raster",
        tiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
        ],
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

function showToast(msg, duration = 4800) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.style.display = "block";
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    el.style.display = "none";
  }, duration);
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

async function initDataAndMaps() {
  const [deptoRes, locRes, manRes] = await Promise.all([
    fetch("data/riocuarto_depto.geojson"),
    fetch("data/localidades_riocuarto.json"),
    fetch("data/presets/manifest.json")
  ]);
  state.deptoGeojson = await deptoRes.json();
  state.localidades = await locRes.json();
  const manifest = await manRes.json();
  // Arrancar con UN SOLO lote de ejemplo limpio
  state.initialPresets = manifest.presets && manifest.presets.length > 0 ? [manifest.presets[0]] : [];
  state.fields = [...state.initialPresets];
  state.extraPresets = (manifest.presets || []).slice(1);

  mapMain = new window.maplibregl.Map({
    container: "map-main",
    style: createBaseStyle(),
    center: [-64.35, -33.28],
    zoom: 8.6,
    maxPitch: 0
  });
  mapMain.addControl(new window.maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

  mapCompare = new window.maplibregl.Map({
    container: "map-compare",
    style: createBaseStyle(),
    center: [-64.35, -33.28],
    zoom: 8.6,
    interactive: false
  });

  // Sincronización instantánea entre mapa principal y mapa comparador Antes/Ahora
  mapMain.on("move", () => {
    if (syncingMaps || !state.isSwipe) return;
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
  setupDrawingHandlers();
  setupUIEvents();

  renderPresetButtons();
  if (state.fields.length > 0) {
    selectField(state.fields[0].id, true);
  }
}

function setupDepartmentLayers(map, includeMarkers) {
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

  if (includeMarkers) {
    // Contornos secundarios clicables de todos los lotes cargados en sesión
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
      if (state.drawing) return;
      const clickedId = ev.features?.[0]?.properties?.id;
      if (clickedId && clickedId !== state.activeField?.id) {
        selectField(clickedId, true);
      }
    });

    // Etiquetas HTML limpias para localidades principales del Departamento Río Cuarto
    state.localidades.forEach((loc) => {
      const el = document.createElement("div");
      el.style.cssText =
        "background:rgba(11,24,17,0.82);border:1px solid rgba(134,239,172,0.4);color:#e2e8f0;padding:2px 7px;border-radius:99px;font-size:11px;font-weight:700;pointer-events:none;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.5);";
      el.textContent = `📍 ${loc.name}`;
      new window.maplibregl.Marker({ element: el, anchor: "bottom" })
        .setLngLat(loc.coords)
        .addTo(map);
    });
  }
}

function getRasterUrlForCut(cut) {
  if (!cut) return null;
  if (state.activeLayer === "rgb") return cut.layers.rgb;
  const suffix = state.isLupa ? "lupa" : "abs";
  return cut.layers[`${state.activeLayer}_${suffix}`] || cut.layers.rgb;
}

function updateRasterOnMap(map, sourceId, layerId, url, coords, opacity) {
  if (!url || !coords) return;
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

function clearActiveMapVisuals() {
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

function refreshMapLayers() {
  renderLotCornerMarkers();
  const delCardBtn = document.getElementById("btn-del-active-card");
  const field = state.activeField;
  if (!field || !field.cuts.length) {
    if (delCardBtn) delCardBtn.style.display = "none";
    clearActiveMapVisuals();
    document.getElementById("timeline-bar").innerHTML =
      `<div style="grid-column:1/-1;text-align:center;color:#94a3b8;font-size:12.5px;padding:10px">Mapa limpio sin polígonos activos. Hacé clic en <strong>"✏️ Dibujar mi lote (≤ 500 ha)"</strong> para trazar tu campo.</div>`;
    document.getElementById("lot-name").textContent = "Sin lote seleccionado";
    document.getElementById("lot-zone").textContent = "Dibujá un polígono nuevo o restaurá el ejemplo";
    document.getElementById("lot-ha-pill").textContent = "0 ha";
    document.getElementById("ha-alto").textContent = "-- ha";
    document.getElementById("ha-medio").textContent = "-- ha";
    document.getElementById("ha-bajo").textContent = "-- ha";
    document.getElementById("anomalies-wrap").innerHTML = "";
    return;
  }
  if (delCardBtn) delCardBtn.style.display = "inline-flex";

  const mainCut = field.cuts[state.activeCutIdx] || field.cuts[0];
  const mainUrl = getRasterUrlForCut(mainCut);
  updateRasterOnMap(mapMain, "sat-main-src", "sat-main-lyr", mainUrl, field.image_coordinates, state.opacity);

  const outlineGeo = {
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: {}, geometry: field.geometry }]
  };
  mapMain.getSource("active-lot-outline")?.setData(outlineGeo);
  mapCompare.getSource("active-lot-outline")?.setData(outlineGeo);

  if (state.isSwipe) {
    const leftCut = field.cuts[state.compareLeftCutIdx] || field.cuts[0];
    const leftUrl = getRasterUrlForCut(leftCut);
    updateRasterOnMap(mapCompare, "sat-comp-src", "sat-comp-lyr", leftUrl, field.image_coordinates, state.opacity);

    document.getElementById("swipe-tag-left").textContent = `◀ ANTES: ${leftCut.label} (${leftCut.date})`;
    document.getElementById("swipe-tag-right").textContent = `AHORA: ${mainCut.label} (${mainCut.date}) ▶`;
  }

  updateLegendUI(mainCut);
  updateTimelineUI();
  updateSidebarUI(mainCut);
}

function updateLegendUI(cut) {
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

function updateTimelineUI() {
  const container = document.getElementById("timeline-bar");
  container.innerHTML = "";
  const field = state.activeField;
  if (!field) return;

  field.cuts.forEach((cut, idx) => {
    const card = document.createElement("div");
    let cls = "cut-card";
    if (idx === state.activeCutIdx) cls += " active";
    else if (state.isSwipe && idx === state.compareLeftCutIdx) cls += " compare-left";
    card.className = cls;

    const ndviMean = cut.stats.ndvi?.mean ?? 0;
    const fillPct = Math.round(Math.max(8, Math.min(100, (ndviMean / 0.88) * 100)));

    card.innerHTML = `
      <div class="cut-top">
        <span>${cut.label}</span>
        <span>☀️ ${cut.clean_pct}%</span>
      </div>
      <div class="cut-date">${cut.date}</div>
      <div class="cut-stage" title="${cut.stage}">${cut.stage}</div>
      <div class="cut-mini-bar"><div class="cut-mini-fill" style="width:${fillPct}%"></div></div>
    `;

    card.addEventListener("click", (ev) => {
      if (state.isSwipe && ev.shiftKey) {
        state.compareLeftCutIdx = idx;
      } else {
        if (state.isSwipe && idx === state.compareLeftCutIdx) {
          state.compareLeftCutIdx = state.activeCutIdx;
        }
        state.activeCutIdx = idx;
      }
      refreshMapLayers();
    });
    container.appendChild(card);
  });
}

function updateSidebarUI(cut) {
  const field = state.activeField;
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
  if (cut.anomalies && cut.anomalies.length > 0) {
    cut.anomalies.forEach((a) => {
      const div = document.createElement("div");
      div.className = "anomaly-box";
      div.innerHTML = `<strong>⚠️ ${a.title}:</strong> ${a.detail}`;
      anomWrap.appendChild(div);
    });
    const firstType = cut.anomalies[0].type;
    state.currentSponsor = SPONSORS_RIO_CUARTO[firstType] || SPONSORS_RIO_CUARTO.default;
  } else {
    state.currentSponsor = SPONSORS_RIO_CUARTO.default;
  }

  // Actualizar tarjeta de Sponsor Zonal Contextual
  state.currentSponsor.impressions += 1;
  document.getElementById("sp-brand").textContent = state.currentSponsor.brand;
  document.getElementById("sp-text").textContent = state.currentSponsor.headline;
  document.getElementById("sp-cta-text").textContent = state.currentSponsor.ctaText;
  const impEl = document.getElementById("sp-imp-counter");
  if (impEl) impEl.textContent = `${state.currentSponsor.impressions.toLocaleString("es-AR")} vistas`;
}

async function fetchWeatherForField(field) {
  const [lon, lat] = field.centroid;
  const wBox = document.getElementById("weather-content");
  wBox.innerHTML = `<div class="meta-line">Consultando lluvia y Delta-T en (${lat.toFixed(3)}, ${lon.toFixed(3)})...</div>`;
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&current=temperature_2m,relative_humidity_2m,wind_speed_10m` +
      `&daily=precipitation_sum&past_days=30&forecast_days=7&timezone=America%2FArgentina%2FCordoba`;
    const resp = await fetch(url);
    const data = await resp.json();

    const dailyRain = data.daily?.precipitation_sum || [];
    // Primeros 30 días son pasados, últimos 7 son pronóstico
    const rain30 = dailyRain.slice(0, 30).reduce((a, b) => a + (b || 0), 0);
    const rain7Past = dailyRain.slice(23, 30).reduce((a, b) => a + (b || 0), 0);
    const rain7Next = dailyRain.slice(30, 37).reduce((a, b) => a + (b || 0), 0);

    const T = data.current?.temperature_2m ?? 22;
    const RH = data.current?.relative_humidity_2m ?? 55;
    const wind = data.current?.wind_speed_10m ?? 12;

    // Aproximación psicrométrica de Stull (2011) para temperatura de bulbo húmedo y Delta-T
    const Tw =
      T * Math.atan(0.151977 * Math.sqrt(RH + 8.313659)) +
      Math.atan(T + RH) -
      Math.atan(RH - 1.676331) +
      0.00391838 * Math.pow(RH, 1.5) * Math.atan(0.023101 * RH) -
      4.686035;
    const deltaT = Math.max(0, T - Tw);

    let sprayCls = "spray-ok";
    let sprayTitle = "🟢 VENTANA ÓPTIMA DE PULVERIZACIÓN";
    let sprayDesc = `Delta-T: ${deltaT.toFixed(1)} °C (ideal 2–8 °C) • Viento: ${wind.toFixed(0)} km/h`;

    if (deltaT > 9.5 || wind > 20) {
      sprayCls = "spray-bad";
      sprayTitle = "🔴 NO PULVERIZAR AHORA (Alta Evaporación / Viento)";
      sprayDesc = `Delta-T: ${deltaT.toFixed(1)} °C • Viento: ${wind.toFixed(0)} km/h (riesgo pérdida de gota o deriva)`;
    } else if (deltaT < 2.0 || deltaT > 8.0 || wind > 15 || wind < 3) {
      sprayCls = "spray-warn";
      sprayTitle = "🟡 PRECAUCIÓN AL APLICAR (Revisar boquillas/antideriva)";
      sprayDesc = `Delta-T: ${deltaT.toFixed(1)} °C • Viento: ${wind.toFixed(0)} km/h • Humedad: ${RH}%`;
    }

    state.weatherTextForCard =
      `Lluvia últ. 7d: ${rain7Past.toFixed(1)} mm | 30d: ${rain30.toFixed(0)} mm | Delta-T actual: ${deltaT.toFixed(1)} °C`;

    wBox.innerHTML = `
      <div class="weather-grid">
        <div class="w-stat">
          <div class="w-lbl">Lluvia últimos 7 días</div>
          <div class="w-val">${rain7Past.toFixed(1)} mm</div>
        </div>
        <div class="w-stat">
          <div class="w-lbl">Acumulado 30 días</div>
          <div class="w-val">${rain30.toFixed(0)} mm</div>
        </div>
        <div class="w-stat">
          <div class="w-lbl">Pronóstico próx. 7 días</div>
          <div class="w-val">${rain7Next.toFixed(1)} mm</div>
        </div>
        <div class="w-stat">
          <div class="w-lbl">Actual en el lote</div>
          <div class="w-val">${T.toFixed(1)}°C • ${wind.toFixed(0)} km/h</div>
        </div>
      </div>
      <div class="spray-banner ${sprayCls}">
        <span>${sprayTitle}</span>
        <span style="font-weight:500;opacity:0.92">${sprayDesc}</span>
      </div>
    `;
  } catch (e) {
    wBox.innerHTML = `<div class="meta-line">Clima temporalmente sin conexión.</div>`;
  }
}

function deleteField(fieldId) {
  state.fields = state.fields.filter((f) => f.id !== fieldId);
  if (state.activeField?.id === fieldId) {
    state.activeField = state.fields[0] || null;
  }
  renderPresetButtons();
  if (state.activeField) {
    selectField(state.activeField.id, false);
  } else {
    if (state.isSwipe) toggleSwipeMode(false);
    refreshMapLayers();
  }
  showToast("🗑️ Polígono eliminado del visor.");
}

function clearAllFields() {
  if (state.isSwipe) toggleSwipeMode(false);
  state.fields = [];
  state.activeField = null;
  renderPresetButtons();
  refreshMapLayers();
  showToast("🧹 Todos los polígonos fueron borrados. El mapa quedó limpio para dibujar tu lote.");
}

function restorePresets() {
  state.fields = [...state.initialPresets];
  state.extraPresets = (manifest.presets || []).slice(1);
  renderPresetButtons();
  if (state.fields.length > 0) {
    selectField(state.fields[0].id, true);
  }
  showToast("🌾 Se restauró el lote de ejemplo.");
}

function renderPresetButtons() {
  const bar = document.getElementById("preset-bar");
  bar.innerHTML = "";
  if (state.fields.length === 0) {
    const restoreBtn = document.createElement("button");
    restoreBtn.className = "preset-btn";
    restoreBtn.textContent = "🔄 Restaurar lote de ejemplo";
    restoreBtn.addEventListener("click", restorePresets);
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
      deleteField(f.id);
    });

    btn.appendChild(lbl);
    btn.appendChild(del);
    btn.addEventListener("click", () => selectField(f.id, true));
    bar.appendChild(btn);
  });
}

function selectField(fieldId, fly = true) {
  const found = state.fields.find((f) => f.id === fieldId);
  if (!found) return;
  state.activeField = found;
  // Seleccionar Febrero (índice 1) por defecto si existe
  state.activeCutIdx = found.cuts.length > 1 ? 1 : 0;
  state.compareLeftCutIdx = found.cuts.length > 3 ? 3 : 0;

  renderPresetButtons();
  refreshMapLayers();
  fetchWeatherForField(found);

  if (fly) {
    const bbox = window.turf.bbox({ type: "Feature", geometry: found.geometry });
    mapMain.fitBounds(
      [
        [bbox[0], bbox[1]],
        [bbox[2], bbox[3]]
      ],
      { padding: 75, duration: 1100 }
    );
  }
}

function updateSwipeSplit(pct) {
  state.swipePct = Math.max(5, Math.min(95, pct));
  const compEl = document.getElementById("map-compare");
  const divEl = document.getElementById("swipe-divider");
  compEl.style.clipPath = `inset(0 ${100 - state.swipePct}% 0 0)`;
  divEl.style.left = `${state.swipePct}%`;
}

function toggleSwipeMode(forceVal) {
  state.isSwipe = typeof forceVal === "boolean" ? forceVal : !state.isSwipe;
  const btn = document.getElementById("btn-swipe");
  const compEl = document.getElementById("map-compare");
  const divEl = document.getElementById("swipe-divider");
  const tagL = document.getElementById("swipe-tag-left");
  const tagR = document.getElementById("swipe-tag-right");

  btn.classList.toggle("active", state.isSwipe);
  if (state.isSwipe) {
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
  refreshMapLayers();
}

/* ==================== DIBUJO INTERACTIVO + NODOS ARRASTRABLES + LUPA DE VÉRTICE ==================== */
let mapLoupe = null;
let loupeLoaded = false;
let vertexLoupeEnabled = true;
let drawVertexMarkers = [];
let isDraggingVertex = false;
let hoveredVertexIdx = -1;
let suppressMapClickUntil = 0;

function ensureLoupeMap() {
  if (mapLoupe) return;
  mapLoupe = new window.maplibregl.Map({
    container: "map-loupe",
    style: createBaseStyle(),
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
  const loupeEl = document.getElementById("vertex-loupe");
  if (!loupeEl || !state.drawing || !vertexLoupeEnabled) {
    hideVertexLoupe();
    return;
  }
  ensureLoupeMap();

  const wrapRect = document.getElementById("maps-wrapper").getBoundingClientRect();
  const relX = clientX - wrapRect.left;
  const relY = clientY - wrapRect.top;
  const size = 168;

  // Ubicar la lupa arriba a la derecha del cursor, invirtiendo de lado si choca con los bordes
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

function setupDrawingHandlers() {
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
    if (!state.drawing || isDraggingVertex || hoveredVertexIdx !== -1) return;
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
    if (!state.drawing || isDraggingVertex || Date.now() < suppressMapClickUntil) return;
    const pt = [e.lngLat.lng, e.lngLat.lat];
    const deptoFeat = state.deptoGeojson.features[0];
    if (!window.turf.booleanPointInPolygon(window.turf.point(pt), deptoFeat)) {
      showToast("📍 Punto fuera del límite: esta Mini Demo opera únicamente dentro del Departamento Río Cuarto.");
      return;
    }
    state.drawPts.push(pt);
    refreshDrawPreview();
  });
}

function getDrawnPolygonFeature() {
  if (state.drawPts.length < 3) return null;
  const ring = [...state.drawPts, state.drawPts[0]];
  return {
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: [ring] }
  };
}

function updateDrawGeometryOnly() {
  const feats = [];
  const hud = document.getElementById("draw-hud");
  const countEl = document.getElementById("draw-ha-text");
  const analyzeBtn = document.getElementById("btn-run-draw");

  const polyFeat = getDrawnPolygonFeature();
  if (polyFeat) {
    const areaHa = window.turf.area(polyFeat) / 10000.0;
    const over = areaHa > MAX_FREE_HA;
    polyFeat.properties.overLimit = over;
    feats.push(polyFeat);

    hud.classList.toggle("over-limit", over);
    if (over) {
      countEl.textContent = `🔴 ${areaHa.toFixed(1)} ha — Supera tope gratis (${MAX_FREE_HA} ha)`;
      analyzeBtn.textContent = "⭐ Requiere Plan Plus";
    } else {
      countEl.textContent = `🟢 ${areaHa.toFixed(1)} ha / máx. 500 ha gratis`;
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
  mapMain.getSource("draw-preview")?.setData(fc);
  if (loupeLoaded && mapLoupe) {
    mapLoupe.getSource("loupe-draw-preview")?.setData(fc);
  }
}

function refreshDrawPreview() {
  updateDrawGeometryOnly();
  clearDrawVertexMarkers();
  if (!state.drawing) return;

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

    el.addEventListener("click", (ev) => {
      ev.stopPropagation();
    });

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

function startDrawingMode() {
  if (state.isSwipe) toggleSwipeMode(false);
  state.drawing = true;
  clearLotCornerMarkers();
  clearActiveMapVisuals();
  state.drawPts = [];
  ensureLoupeMap();
  mapMain.getCanvas().style.cursor = "crosshair";
  document.getElementById("draw-hud").style.display = "flex";
  refreshDrawPreview();
  showToast("✏️ Marcá las esquinas de tu lote con la Lupa activa. Antes de analizar, podés arrastrar cualquier nodo para clavarlo en el esquinero.");
}

function cancelDrawingMode() {
  state.drawing = false;
  isDraggingVertex = false;
  hoveredVertexIdx = -1;
  state.drawPts = [];
  clearDrawVertexMarkers();
  hideVertexLoupe();
  mapMain.getCanvas().style.cursor = "";
  document.getElementById("draw-hud").style.display = "none";
  const emptyFc = { type: "FeatureCollection", features: [] };
  mapMain.getSource("draw-preview")?.setData(emptyFc);
  if (loupeLoaded && mapLoupe) {
    mapLoupe.getSource("loupe-draw-preview")?.setData(emptyFc);
  }
  refreshMapLayers();
}

function checkAntiBotGuards(polyFeat, areaHa) {
  const nowSec = Date.now() / 1000;
  const elapsed = nowSec - state.lastLiveProcessTs;
  if (state.lastLiveProcessTs > 0 && elapsed < COOLDOWN_SECONDS) {
    const waitLeft = Math.ceil(COOLDOWN_SECONDS - elapsed);
    showToast(`🛡️ Escudo Anti-IA activo: esperá ${waitLeft} s antes de procesar otro lote gratuito (o activá Plan Plus sin espera).`);
    return false;
  }
  if (state.dailyCount >= MAX_DAILY_FREE) {
    showToast(`🛡️ Alcanzaste el tope gratuito de ${MAX_DAILY_FREE} lotes nuevos por día.`);
    return false;
  }

  // Detector geométrico de barrido en damero (rectángulos contiguos repetitivos)
  const bboxPoly = window.turf.bboxPolygon(window.turf.bbox(polyFeat));
  const bboxAreaHa = window.turf.area(bboxPoly) / 10000.0;
  const rectangularity = areaHa / Math.max(0.1, bboxAreaHa);
  if (rectangularity > 0.97 && areaHa > 450) {
    const adjacentHits = state.customRectHistory.filter((oldFeat) => {
      const d = window.turf.distance(window.turf.centroid(oldFeat), window.turf.centroid(polyFeat), { units: "kilometers" });
      return d < 3.2;
    });
    if (adjacentHits.length >= 2) {
      showToast("🛡️ Guardia PostGIS Anti-Scraping: se detectó patrón de barrido sistemático en grilla rectangular.");
      return false;
    }
    state.customRectHistory.push(polyFeat);
  }
  return true;
}

async function executePolygonAnalysis(polyFeat, customName) {
  const deptoFeat = state.deptoGeojson.features[0];
  const cPt = window.turf.centroid(polyFeat);
  if (!window.turf.booleanPointInPolygon(cPt, deptoFeat)) {
    showToast("📍 Ese polígono está fuera del Departamento Río Cuarto. Probá dentro del área delimitada en verde.");
    return;
  }

  const areaHa = window.turf.area(polyFeat) / 10000.0;
  if (areaHa < 1.0) {
    showToast("⚠️ El polígono es demasiado pequeño (< 1 ha). Dibujá un potrero más amplio.");
    return;
  }
  if (areaHa > MAX_FREE_HA) {
    openPlusModal(areaHa);
    return;
  }

  if (!checkAntiBotGuards(polyFeat, areaHa)) return;

  cancelDrawingMode();

  // Abrir Modal de Espera Patrocinada mientras descarga los COGs reales de AWS
  const modal = document.getElementById("loader-modal");
  const fill = document.getElementById("loader-progress");
  const stepTxt = document.getElementById("loader-step-text");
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

    state.lastLiveProcessTs = Date.now() / 1000;
    state.dailyCount += 1;
    state.fields.push(newField);
    modal.style.display = "none";
    selectField(newField.id, true);
    showToast(`✅ ¡Listo! Se procesaron en vivo las ${newField.cuts.length} ventanas satelitales de ${newField.name} (${newField.area_ha} ha).`);
  } catch (err) {
    console.error(err);
    modal.style.display = "none";
    showToast(`❌ Error procesando lote en vivo: ${err.message || "revisá tu conexión a internet"}`);
  }
}

function openPlusModal(detectedHa = null) {
  const msgEl = document.getElementById("plus-dynamic-msg");
  if (detectedHa) {
    msgEl.textContent = `Tu polígono mide ${detectedHa.toFixed(1)} ha y supera el límite gratuito de 500 ha por operación individual. Podés dividirlo manualmente en lotes menores a 500 ha sin costo, o activar el Plan Plus:`;
    msgEl.style.display = "block";
  } else {
    msgEl.style.display = "none";
  }
  document.getElementById("plus-modal").style.display = "flex";
}

function parseKmlPolygon(xmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, "text/xml");
  const polys = doc.getElementsByTagName("Polygon");
  if (polys.length > 1) {
    openPlusModal(null);
    showToast("⭐ La carga masiva de múltiples lotes en un solo archivo KML corresponde al Plan Plus.");
    return null;
  }
  const coordsNode = doc.getElementsByTagName("coordinates")[0];
  if (!coordsNode) throw new Error("No se encontraron coordenadas de polígono en el KML.");
  const rawPairs = coordsNode.textContent.trim().split(/\s+/);
  const ring = rawPairs
    .map((item) => {
      const parts = item.split(",");
      return [parseFloat(parts[0]), parseFloat(parts[1])];
    })
    .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (ring.length < 3) throw new Error("Polígono KML inválido.");
  if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) {
    ring.push([...ring[0]]);
  }
  const nameNode = doc.getElementsByTagName("name")[0];
  return {
    name: nameNode ? nameNode.textContent.trim() : "Lote Importado KML",
    feature: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }
  };
}

function setupUIEvents() {
  // Botones de capa espectral
  document.querySelectorAll(".layer-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".layer-pill").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.activeLayer = btn.dataset.layer;
      refreshMapLayers();
    });
  });

  // Lupa P5-P95
  const btnLupa = document.getElementById("btn-lupa");
  btnLupa.addEventListener("click", () => {
    state.isLupa = !state.isLupa;
    btnLupa.classList.toggle("active", state.isLupa);
    btnLupa.textContent = state.isLupa ? "🔍 Lupa Ambientes: ACTIVA" : "🔍 Lupa Ambientes: OFF";
    refreshMapLayers();
  });

  // Cortina Antes / Ahora
  document.getElementById("btn-swipe").addEventListener("click", () => toggleSwipeMode());

  // Arrastre de la cortina (Mouse + Touch móvil)
  const divEl = document.getElementById("swipe-divider");
  const wrapper = document.getElementById("maps-wrapper");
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

  // Opacidad
  document.getElementById("opacity-slider").addEventListener("input", (e) => {
    state.opacity = parseInt(e.target.value, 10) / 100;
    refreshMapLayers();
  });

  // Dibujo de lote nuevo + Lupa de Vértice
  document.getElementById("btn-draw-lot").addEventListener("click", startDrawingMode);
  const btnVL = document.getElementById("btn-vertex-loupe");
  btnVL.addEventListener("click", () => {
    vertexLoupeEnabled = !vertexLoupeEnabled;
    btnVL.classList.toggle("active", vertexLoupeEnabled);
    btnVL.textContent = vertexLoupeEnabled ? "🔎 Lupa Vértice: ON" : "🔎 Lupa Vértice: OFF";
    if (!vertexLoupeEnabled) hideVertexLoupe();
  });
  document.getElementById("btn-undo-pt").addEventListener("click", () => {
    state.drawPts.pop();
    refreshDrawPreview();
  });
  document.getElementById("btn-cancel-draw").addEventListener("click", cancelDrawingMode);
  document.getElementById("btn-run-draw").addEventListener("click", () => {
    const polyFeat = getDrawnPolygonFeature();
    const customInput = document.getElementById("draw-lot-name");
    const typedName = customInput ? customInput.value.trim() : "";
    if (polyFeat) {
      if (customInput) customInput.value = "";
      executePolygonAnalysis(polyFeat, typedName || null);
    }
  });

  // Importar archivo KML / GeoJSON
  const fileInput = document.getElementById("file-import-input");
  document.getElementById("btn-import-file").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const txt = await file.text();
      if (file.name.toLowerCase().endsWith(".kml")) {
        const parsed = parseKmlPolygon(txt);
        if (parsed) executePolygonAnalysis(parsed.feature, parsed.name);
      } else {
        const gj = JSON.parse(txt);
        let feat = gj;
        if (gj.type === "FeatureCollection") {
          if (gj.features.length > 1) {
            openPlusModal(null);
            showToast("⭐ La importación masiva de múltiples lotes juntos requiere Plan Plus.");
            return;
          }
          feat = gj.features[0];
        } else if (gj.type === "Polygon") {
          feat = { type: "Feature", properties: {}, geometry: gj };
        }
        executePolygonAnalysis(feat, file.name.replace(/\.[^.]+$/, ""));
      }
    } catch (err) {
      showToast(`❌ No se pudo leer el archivo: ${err.message}`);
    }
  });

  // Botón Plan Plus y cierre de modales
  document.getElementById("btn-open-plus").addEventListener("click", () => openPlusModal(null));
  document.getElementById("btn-close-plus").addEventListener("click", () => {
    document.getElementById("plus-modal").style.display = "none";
  });

  // CTA Sponsor Demo
  document.getElementById("btn-sponsor-cta").addEventListener("click", () => {
    const field = state.activeField;
    showToast(`📲 [Demo Lead B2B Registrado]: Consulta enviada a "${state.currentSponsor.brand}" por lote de ${field.area_ha} ha en Río Cuarto.`);
  });

  // Descargar Ficha para WhatsApp
  document.getElementById("btn-whatsapp-card").addEventListener("click", async () => {
    const field = state.activeField;
    const cut = field?.cuts[state.activeCutIdx];
    if (!field || !cut) return;
    showToast("🖼️ Generando Ficha Resumen de alta resolución lista para WhatsApp...");
    await downloadWhatsAppCard({
      field,
      cut,
      layerKey: state.activeLayer,
      layerTitle: LAYER_META[state.activeLayer].title,
      isLupa: state.isLupa,
      weatherSummary: state.weatherTextForCard,
      sponsor: state.currentSponsor
    });
  });

  // Botón ver departamento entero y limpiar lotes
  document.getElementById("btn-clear-all").addEventListener("click", clearAllFields);
  document.getElementById("btn-del-active-card").addEventListener("click", () => {
    if (state.activeField) deleteField(state.activeField.id);
  });
  document.getElementById("btn-zoom-depto").addEventListener("click", () => {
    const bbox = window.turf.bbox(state.deptoGeojson);
    mapMain.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 30, duration: 1000 });
  });
}

/* ==================== INFORME PDF MULTI-LOTE (PAGO SIMULADO) ==================== */
const ROTATIONS = [
  "Soja / Maíz",
  "Maíz / Soja",
  "Soja 1ª / Trigo-Soja 2ª",
  "Maní / Maíz",
  "Pastura / Verdeo",
  "Sin definir"
];
const REPORT_PRICE_FIRST = 16500; // ARS, valor ilustrativo para la simulación
const REPORT_PRICE_EXTRA = 9000;
const REPORT_MAX_LOTS = 10;
const reportSelection = new Set();
const reportRotations = {};
let reportSelectionInitialized = false;

const fmtARS = (n) => "ARS $" + Math.round(n).toLocaleString("es-AR");

function reportEligibleFields() {
  return state.fields.filter((f) => f.cuts && f.cuts.length);
}

function updateReportPrice() {
  const chosen = reportEligibleFields().filter((f) => reportSelection.has(f.id));
  const n = chosen.length;
  const ha = chosen.reduce((a, f) => a + f.area_ha, 0);
  const price = n ? REPORT_PRICE_FIRST + (n - 1) * REPORT_PRICE_EXTRA : 0;
  document.getElementById("rep-price-summary").textContent = n
    ? `${n} lote${n > 1 ? "s" : ""} (${ha.toFixed(1)} ha) — Arancel: ${fmtARS(price)}`
    : "Seleccioná al menos un lote";
  document.getElementById("btn-pay-and-generate").disabled = n === 0;
  return price;
}

function renderReportLotsList() {
  const list = document.getElementById("rep-lots-list");
  list.innerHTML = "";
  const eligible = reportEligibleFields();

  // Limpiar selecciones de lotes ya borrados
  [...reportSelection].forEach((id) => {
    if (!eligible.some((f) => f.id === id)) reportSelection.delete(id);
  });
  if (!reportSelectionInitialized) {
    eligible.forEach((f) => reportSelection.add(f.id));
    reportSelectionInitialized = true;
  }

  eligible.forEach((f) => {
    const row = document.createElement("div");
    row.className = "rep-lot-row";

    const label = document.createElement("label");
    label.style.cssText =
      "display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;color:#f1f5f9;cursor:pointer;flex:1;min-width:0";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = reportSelection.has(f.id);
    cb.style.accentColor = "#22c55e";
    cb.addEventListener("change", () => {
      if (cb.checked) {
        if (reportSelection.size >= REPORT_MAX_LOTS) {
          cb.checked = false;
          showToast(`El informe admite hasta ${REPORT_MAX_LOTS} lotes.`);
          return;
        }
        reportSelection.add(f.id);
      } else {
        reportSelection.delete(f.id);
      }
      updateReportPrice();
    });
    const txt = document.createElement("span");
    txt.style.cssText = "white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
    txt.textContent = `${f.name} (${f.area_ha} ha)`;
    label.appendChild(cb);
    label.appendChild(txt);

    const sel = document.createElement("select");
    sel.className = "r-input";
    sel.style.cssText = "width:170px;padding:5px 8px;font-size:12px";
    ROTATIONS.forEach((r) => {
      const opt = document.createElement("option");
      opt.value = r;
      opt.textContent = r;
      opt.style.color = "#111";
      sel.appendChild(opt);
    });
    sel.value = reportRotations[f.id] || ROTATIONS[0];
    reportRotations[f.id] = sel.value;
    sel.addEventListener("change", () => {
      reportRotations[f.id] = sel.value;
    });

    row.appendChild(label);
    row.appendChild(sel);
    list.appendChild(row);
  });
  updateReportPrice();
}

function openReportModal() {
  if (!reportEligibleFields().length) {
    showToast("Primero cargá o dibujá al menos un lote para poder generar el informe.");
    return;
  }
  renderReportLotsList();
  const st = document.getElementById("rep-status-msg");
  st.style.display = "none";
  document.getElementById("report-modal").style.display = "flex";
}

async function payAndGenerateReport() {
  const selected = reportEligibleFields().filter((f) => reportSelection.has(f.id));
  if (!selected.length) return;
  const price = updateReportPrice();
  const btn = document.getElementById("btn-pay-and-generate");
  const msg = document.getElementById("rep-status-msg");
  btn.disabled = true;
  msg.style.display = "block";
  msg.style.borderColor = "#4ade80";
  msg.style.color = "#bbf7d0";
  msg.textContent = "💳 Procesando pago simulado...";

  await new Promise((r) => setTimeout(r, 900));
  const ref = "SIM-" + Math.random().toString(36).slice(2, 8).toUpperCase();
  msg.textContent = `✅ Pago simulado aprobado (ref. ${ref}) por ${fmtARS(price)}. Generando informe...`;

  try {
    await generatePaidMultiLotPdf({
      selectedFields: selected,
      farmName: document.getElementById("rep-farm-name").value.trim(),
      localityName: document.getElementById("rep-locality").value.trim(),
      advisorName: document.getElementById("rep-advisor").value.trim(),
      advisorContact: document.getElementById("rep-contact").value.trim(),
      rotationsByLot: reportRotations,
      onStatus: (t) => {
        msg.textContent = "📄 " + t;
      }
    });
    msg.textContent = `✅ Informe descargado. Pago simulado ${ref}: no se realizó ningún cargo real.`;
  } catch (err) {
    console.error(err);
    msg.style.borderColor = "#f87171";
    msg.style.color = "#fecaca";
    msg.textContent = `❌ No se pudo generar el PDF: ${err.message || err}`;
  } finally {
    btn.disabled = false;
  }
}

document.getElementById("btn-open-report").addEventListener("click", openReportModal);
document.getElementById("btn-sidebar-report").addEventListener("click", openReportModal);
document.getElementById("btn-close-report").addEventListener("click", () => {
  document.getElementById("report-modal").style.display = "none";
});
document.getElementById("btn-pay-and-generate").addEventListener("click", payAndGenerateReport);
document.getElementById("btn-load-demo-multi").addEventListener("click", () => {
  let added = 0;
  (state.extraPresets || []).forEach((p) => {
    if (!state.fields.some((f) => f.id === p.id)) {
      state.fields.push(p);
      reportSelection.add(p.id);
      added++;
    }
  });
  renderPresetButtons();
  renderReportLotsList();
  showToast(added ? `➕ Se sumaron ${added} lotes de ejemplo al informe.` : "Los lotes de ejemplo ya están cargados.");
});

initDataAndMaps().catch((err) => {
  console.error("Init error:", err);
  showToast("Error cargando datos iniciales de la demo.");
});
