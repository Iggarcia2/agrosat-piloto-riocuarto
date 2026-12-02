/**
 * Punto de entrada principal (Bootstrapper) de Surcovista — Piloto Departamento Río Cuarto.
 * Carga los catálogos iniciales, conecta el store reactivo e inicializa los módulos de UI.
 */

import { REGION_PILOT, loadAgronomyConfig } from "./config/region_pilot.js";
import { fetchJsonWithTimeout } from "./services/http_client.js";
import {
  getState,
  subscribe,
  initCatalogState,
  selectFieldInState,
  deleteFieldFromState,
  clearAllFieldsInState,
  restoreInitialFieldsInState
} from "./state/store.js";
import { initMaps, renderMapState, toggleSwipeMode, flyToField } from "./ui/map_viewer.js";
import { initSidebarAndToolbar, renderPanelsFromState, refreshWeatherPanel } from "./ui/sidebar_timeline.js";
import { initPolygonDrawer } from "./ui/polygon_drawer.js";
import { initModalsAndImporter, executePolygonAnalysis } from "./ui/modals_controller.js";
import { showToast } from "./ui/toast.js";

function handleSelectLot(fieldId, shouldFly = true) {
  const selected = selectFieldInState(fieldId);
  if (!selected) return;
  refreshWeatherPanel(selected);
  if (shouldFly) flyToField(selected);
}

function handleDeleteLot(fieldId) {
  const prevActiveId = getState().activeField?.id;
  const nextActive = deleteFieldFromState(fieldId);
  if (!nextActive && getState().isSwipe) {
    toggleSwipeMode(false);
  }
  if (nextActive && nextActive.id !== prevActiveId) {
    refreshWeatherPanel(nextActive);
  } else if (!nextActive) {
    refreshWeatherPanel(null);
  }
  showToast("🗑️ Polígono eliminado del visor.");
}

function handleClearAllLots() {
  if (getState().isSwipe) toggleSwipeMode(false);
  clearAllFieldsInState();
  refreshWeatherPanel(null);
  showToast("🧹 Todos los polígonos fueron borrados. El mapa quedó limpio para dibujar tu lote.");
}

function handleRestoreExampleLot() {
  const restored = restoreInitialFieldsInState();
  if (restored) {
    refreshWeatherPanel(restored);
    flyToField(restored);
  }
  showToast("🌾 Se restauró el lote de ejemplo.");
}

async function bootstrapApp() {
  const [deptoGeojson, localidades, manifest] = await Promise.all([
    fetchJsonWithTimeout(REGION_PILOT.boundaryPath),
    fetchJsonWithTimeout(REGION_PILOT.localitiesPath),
    fetchJsonWithTimeout(REGION_PILOT.presetsManifestPath),
    loadAgronomyConfig()
  ]);

  initCatalogState({ deptoGeojson, localidades, manifest });

  await initMaps({
    onSelectLot: handleSelectLot,
    onDeleteLot: handleDeleteLot
  });

  initSidebarAndToolbar({
    onSelectLot: handleSelectLot,
    onDeleteLot: handleDeleteLot,
    onClearAllLots: handleClearAllLots,
    onRestoreLots: handleRestoreExampleLot
  });

  initPolygonDrawer({
    onAnalyzePolygon: executePolygonAnalysis
  });

  initModalsAndImporter();

  subscribe(() => {
    renderMapState();
    renderPanelsFromState();
  });

  const initialField = getState().activeField;
  renderMapState();
  renderPanelsFromState();
  if (initialField) {
    refreshWeatherPanel(initialField);
    flyToField(initialField);
  }
}

bootstrapApp().catch((err) => {
  console.error("Bootstrap error:", err);
  showToast("❌ Error inicializando los datos base del visor.");
});
