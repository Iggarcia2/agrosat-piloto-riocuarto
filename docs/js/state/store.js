/**
 * Contenedor de estado centralizado y liviano (sin librerías externas).
 * Separa los datos de sesión de la manipulación directa del DOM y de MapLibre.
 */

import { SPONSORS_CATALOG } from "../config/region_pilot.js";

const state = {
  deptoGeojson: null,
  localidades: [],
  initialPresets: [],
  extraPresets: [],
  fields: [],
  activeField: null,
  activeCutIdx: 1,       // Corte 2 (Febrero, pleno verano) por defecto
  compareLeftCutIdx: 3,  // Corte 4 (Junio, invierno) para contraste Antes/Ahora
  activeLayer: "ndvi",
  isLupa: true,
  isSwipe: false,
  swipePct: 50,
  opacity: 0.9,
  weatherTextForCard: "",
  currentSponsor: { ...SPONSORS_CATALOG.default },
  sponsorImpressions: {
    default: 1420,
    barbecho_malezas: 890,
    estres_hidrico: 640
  },
  // Dibujo interactivo
  drawing: false,
  drawPts: [],
  vertexLoupeEnabled: true,
  // Guardias anti-scraping de sesión
  lastLiveProcessTs: 0,
  dailyCount: 0,
  customRectHistory: [],
  // Selección del configurador PDF multi-lote
  reportSelection: new Set(),
  reportRotations: {},
  reportSelectionInitialized: false
};

const listeners = new Set();

export function getState() {
  return state;
}

export function updateState(patch) {
  Object.assign(state, patch);
  notifyListeners();
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notifyListeners() {
  listeners.forEach((fn) => fn(state));
}

export function initCatalogState({ deptoGeojson, localidades, manifest }) {
  const presets = manifest?.presets || [];
  state.deptoGeojson = deptoGeojson;
  state.localidades = localidades;
  state.initialPresets = presets.length > 0 ? [presets[0]] : [];
  state.extraPresets = presets.slice(1);
  state.fields = [...state.initialPresets];
  state.activeField = state.fields[0] || null;
}

export function selectFieldInState(fieldId) {
  const found = state.fields.find((f) => f.id === fieldId);
  if (!found) return null;
  state.activeField = found;
  state.activeCutIdx = found.cuts.length > 1 ? 1 : 0;
  state.compareLeftCutIdx = found.cuts.length > 3 ? 3 : 0;
  notifyListeners();
  return found;
}

export function deleteFieldFromState(fieldId) {
  state.fields = state.fields.filter((f) => f.id !== fieldId);
  state.reportSelection.delete(fieldId);
  if (state.activeField?.id === fieldId) {
    const next = state.fields[0] || null;
    state.activeField = next;
    if (next) {
      state.activeCutIdx = next.cuts.length > 1 ? 1 : 0;
      state.compareLeftCutIdx = next.cuts.length > 3 ? 3 : 0;
    }
  }
  notifyListeners();
  return state.activeField;
}

export function clearAllFieldsInState() {
  state.fields = [];
  state.activeField = null;
  notifyListeners();
}

export function restoreInitialFieldsInState() {
  state.fields = [...state.initialPresets];
  const first = state.fields[0] || null;
  state.activeField = first;
  if (first) {
    state.activeCutIdx = first.cuts.length > 1 ? 1 : 0;
    state.compareLeftCutIdx = first.cuts.length > 3 ? 3 : 0;
  }
  notifyListeners();
  return first;
}

export function appendExtraPresetsInState() {
  let added = 0;
  state.extraPresets.forEach((preset) => {
    if (!state.fields.some((f) => f.id === preset.id)) {
      state.fields.push(preset);
      state.reportSelection.add(preset.id);
      added++;
    }
  });
  if (added > 0) notifyListeners();
  return added;
}

export function registerLiveProcessedField(newField, polyFeatureToTrack = null) {
  state.lastLiveProcessTs = Date.now() / 1000;
  state.dailyCount += 1;
  if (polyFeatureToTrack) {
    state.customRectHistory.push(polyFeatureToTrack);
  }
  state.fields.push(newField);
  state.reportSelection.add(newField.id);
  return selectFieldInState(newField.id);
}

export function pickContextualSponsor(anomalies) {
  const key = anomalies && anomalies.length > 0 && SPONSORS_CATALOG[anomalies[0].type]
    ? anomalies[0].type
    : "default";
  state.sponsorImpressions[key] = (state.sponsorImpressions[key] || 500) + 1;
  state.currentSponsor = {
    ...SPONSORS_CATALOG[key],
    impressions: state.sponsorImpressions[key]
  };
  return state.currentSponsor;
}
