/**
 * Configuración centralizada de región piloto, endpoints externos, límites de negocio y catálogo comercial.
 * Cambiar de departamento/provincia a futuro implica parametrizar este módulo sin tocar la lógica ni la UI.
 */

export const ENDPOINTS = {
  stacSearch: "https://earth-search.aws.element84.com/v1/search",
  openMeteo: "https://api.open-meteo.com/v1/forecast",
  idecorWfs: "https://idecor-ws.mapascordoba.gob.ar/geoserver/idecor/ows",
  esriTiles: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  esriExport: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export"
};

export const REGION_PILOT = {
  id: "cordoba_rio_cuarto",
  name: "Departamento Río Cuarto, Córdoba",
  timezone: "America/Argentina/Cordoba",
  initialCenter: [-64.35, -33.28],
  initialZoom: 8.6,
  boundaryPath: "data/riocuarto_depto.geojson",
  localitiesPath: "data/localidades_riocuarto.json",
  presetsManifestPath: "data/presets/manifest.json",
  agronomyConfigPath: "data/agronomy_config.json"
};

export const QUOTAS_AND_PRICING = {
  maxFreeHa: 500.0,
  minLotHa: 1.0,
  cooldownSeconds: 75,
  maxDailyFreeLots: 10,
  reportMaxLots: 10,
  reportPriceFirstArs: 16500,
  reportPriceExtraArs: 9000
};

export const LAYER_META = {
  rgb:    { title: "Vista Real (RGB)",            minLbl: "Color natural",   maxLbl: "10 m Sentinel-2", ramp: "none" },
  ndvi:   { title: "Vigor y Malezas (NDVI)",      minLbl: "0,08 Suelo/Bajo", maxLbl: "0,86 Máx. Vigor", ramp: "veg" },
  msavi2: { title: "Emergencia Inicial (MSAVI2)", minLbl: "0,05 Suelo",      maxLbl: "0,78 Cobertura",  ramp: "veg" },
  ndre:   { title: "Nutrición y Clorofila (NDRE)",minLbl: "0,05 Bajo N",     maxLbl: "0,65 Óptimo N",   ramp: "veg" },
  ndmi:   { title: "Agua en Planta (NDMI)",       minLbl: "-0,18 Seco",      maxLbl: "+0,48 Turgente",  ramp: "water" }
};

export const ROTATION_OPTIONS = [
  "Soja / Maíz",
  "Maíz / Soja",
  "Soja 1ª / Trigo-Soja 2ª",
  "Maní / Maíz",
  "Pastura / Verdeo",
  "Sin definir"
];

export const SPONSORS_CATALOG = {
  default: {
    brand: "AgroSur Insumos & Semillas • Río Cuarto",
    headline: "Híbridos de maíz y fiscalizadas de soja adaptadas al sur de Córdoba. Atención técnica en Ruta A005 y Ruta 35.",
    ctaText: "💬 Contactar asesor zonal"
  },
  barbecho_malezas: {
    brand: "FitoQuímica Río Cuarto • Protección",
    headline: "Vegetación activa detectada en barbecho. Programas pre-emergentes para rama negra y yuyo colorado.",
    ctaText: "💬 Consultar receta en Río Cuarto"
  },
  estres_hidrico: {
    brand: "Seguros Agrícolas del Sur • Río Cuarto",
    headline: "Cobertura contra granizo, vientos y déficit hídrico estival con tasación satelital directa.",
    ctaText: "🛡️ Cotizar seguro de este lote"
  }
};

let cachedAgronomyConfig = null;

export async function loadAgronomyConfig() {
  if (cachedAgronomyConfig) return cachedAgronomyConfig;
  const resp = await fetch(REGION_PILOT.agronomyConfigPath);
  if (!resp.ok) {
    throw new Error(`No se pudo cargar la configuración agronómica (HTTP ${resp.status})`);
  }
  cachedAgronomyConfig = await resp.json();
  return cachedAgronomyConfig;
}
