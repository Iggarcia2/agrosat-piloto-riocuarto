# Surcovista — Piloto Departamento Río Cuarto (Córdoba)

Plataforma web interactiva de monitoreo satelital agrícola (**modelo Ad-Supported gratuito hasta 500 ha por lote + Informe Técnico PDF Pago + Plan Plus**), enfocada en el **Departamento Río Cuarto, Córdoba, Argentina**.

🌐 **Demo en vivo (GitHub Pages):** https://iggarcia2.github.io/agrosat-piloto-riocuarto/

## ✨ Funcionalidades Principales

- **Corralito Departamental Oficial:** Contorno del Departamento Río Cuarto (~1,85 millones de ha) con localidades de referencia y máscara exterior.
- **Lotes Reales Pre-procesados + Dibujo Interactivo con Lupa ×3:**
  - Arranca limpio con *Establecimiento La Aguada* (`347,67 ha`) y permite sumar 2 lotes adicionales de ejemplo para testear informes multi-lote.
  - Herramienta de dibujo con **vértices arrastrables** y **lupa óptica circular `×3` con cruz reticular** para ajuste fino sobre esquineros.
- **Procesamiento en Vivo (`≤ 500 ha`):** Descarga directa de ventanas nativas `COG` Sentinel-2 L2A (`10 m`, `HTTP 206 Partial Content`) desde AWS Earth Search para las 6 ventanas fenológicas del año, con máscara `SCL` dilatada y calibración `Offset -1000`.
- **Herramientas Agronómicas Integradas:**
  - Capas: *Vista Real (`RGB`)*, *Vigor y Malezas (`NDVI`)*, *Emergencia (`MSAVI2`)*, *Nutrición (`NDRE`)* y *Agua en Planta (`NDMI`)*.
  - **Lupa de Ambientes (`P₅–P₉₅`)** vs. **Escala Fija** y **Cortina Comparadora (*Antes vs. Ahora*)**.
  - **Semáforo Automático en Hectáreas**, detector de anomalías y **Pluviómetro Virtual + Semáforo `Delta-T` de Pulverización** (Open-Meteo + fórmula de Stull).
- **Informe Técnico Multi-Lote PDF (Simulación de Pago) y Ficha Rápida PNG:**
  - Dossier A4 apaisado con portada consolidada, croquis satelital real Esri (`EPSG:3857`), ambientación suavizada en 3 zonas productivas, **Carta de Suelos Oficial 1:50.000 INTA/IDECOR** y lámina de nutrición `NDRE` + historial de los 6 registros.

## 🏗️ Arquitectura Modular (ES6 Nativo Zero-Build)

```text
docs/
├── index.html
├── css/
│   ├── base.css                 # Variables, layout general, barra superior y botones
│   ├── map-tools.css            # Visor dual, cortina Swipe, lupa ×3 y HUD de dibujo
│   └── panels-modals.css        # Línea de tiempo, sidebar diagnóstico/clima/sponsor y modales
├── data/
│   ├── agronomy_config.json     # Fuente única de verdad (ventanas, rampas y umbrales; compartida con Python)
│   ├── riocuarto_depto.geojson
│   ├── localidades_riocuarto.json
│   └── presets/
└── js/
    ├── main.js                  # Bootstrapper de inicialización
    ├── config/region_pilot.js   # Región activa, endpoints, cuotas y precios
    ├── state/store.js           # Estado centralizado reactivo liviano
    ├── domain/                  # Lógica matemática pura (sin DOM ni red)
    │   ├── spectral_math.js     # Máscaras, muestreo bilineal, rampas, percentiles y semáforo
    │   ├── zoning_nutrition.js  # Suavizado gaussiano, 3 ambientes y diagnóstico NDRE
    │   ├── weather_math.js      # Bulbo húmedo Stull, Delta-T y acumulados hídricos
    │   └── anti_scraping.js     # Regla de 500 ha, cooldown 75 s y detector de damero
    ├── services/                # Entrada/salida externa con timeouts explícitos (AbortController)
    │   ├── http_client.js
    │   ├── stac_cog_service.js
    │   ├── live_lot_pipeline.js
    │   ├── weather_service.js
    │   ├── soil_imagery_service.js
    │   └── lot_file_parser.js
    ├── reports/                 # Composición gráfica Canvas y PDF
    │   ├── report_canvases.js
    │   ├── pdf_composer.js
    │   └── whatsapp_card.js
    └── ui/                      # Controladores desacoplados de interfaz
        ├── map_viewer.js
        ├── polygon_drawer.js
        ├── sidebar_timeline.js
        ├── modals_controller.js
        └── toast.js
```

## 🚀 Ejecución Local

```powershell
# Servir el visor web estático en 127.0.0.1:8790
python -m http.server 8790 --bind 127.0.0.1 --directory docs

# (Opcional) Re-generar los presets con el motor Python (consume docs/data/agronomy_config.json)
.\.venv\Scripts\python.exe scripts\generar_presets_riocuarto.py
```
