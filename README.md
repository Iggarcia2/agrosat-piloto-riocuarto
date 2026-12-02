# Surcovista — Piloto Departamento Río Cuarto (Córdoba)

Mini Demo interactiva de monitoreo satelital agrícola gratuito (**modelo Ad-Supported hasta 500 ha por lote + Plan Plus**), enfocada exclusivamente en el **Departamento Río Cuarto, Córdoba, Argentina**.

## ✨ Qué incluye esta Demo (100 % funcional en GitHub Pages)

- **Corralito Departamental Oficial:** Contorno del Departamento Río Cuarto (~1,85 millones de ha) con localidades de referencia y máscara exterior.
- **3 Establecimientos Reales Pre-procesados (Carga instantánea):**
  1. *Establecimiento La Aguada* — Alcira Gigena / Tegua (`347,7 ha`)
  2. *Lote San José* — Coronel Moldes (`412,9 ha`)
  3. *Campo Los Álamos* — Adelia María / Mackenna (`295,6 ha`)
- **6 Ventanas Fenológicas Reales (Campaña 2025–2026):** Escenas **Sentinel-2 L2A (10 m)** 100 % libres de nubes filtradas con máscara `SCL` + dilatación de seguridad de `60 m` y calibración `Offset -1000`.
- **Procesamiento en Vivo de Nuevos Lotes (`≤ 500 ha`):** Podés dibujar cualquier polígono nuevo dentro del Departamento Río Cuarto (o subir un `.kml`/`.geojson` individual) y el navegador descarga directamente los bloques `COG` desde AWS Earth Search (`HTTP 206 Partial Content`) calculando los 6 cortes reales en segundos.
- **5 Herramientas Agronómicas Integradas:**
  - Capas: *Vista Real (`RGB`)*, *Vigor y Malezas (`NDVI`)*, *Emergencia (`MSAVI2`)*, *Nutrición (`NDRE`)* y *Agua en Planta (`NDMI`)*.
  - Interruptor **Lupa de Ambientes (`P₅–P₉₅`)** vs. **Escala Fija**.
  - **Cortina Comparadora (*Swipe Antes vs. Ahora*)** deslizable.
  - **Semáforo Automático en Hectáreas** (`🟢 Alto / 🟡 Medio / 🔴 Revisar`) + detector de anomalías.
  - **Pluviómetro Virtual (7/30 días) y Semáforo `Delta-T` de Pulverización** en vivo vía `Open-Meteo`.
  - **Generador de Ficha Resumen en PNG para WhatsApp** con **Sponsor Zonal Río Cuarto** integrado.
- **Reglas de Negocio y Escudo Anti-IA:** Validación en vivo de `500 ha` (dispara modal *Plan Plus* si supera el tope), espera mínima de `75 s` entre altas gratuitas y detector geométrico contra barrido en damero.

## 🚀 Ejecución Local

```powershell
# Servir el visor web estático en localhost:8080
python -m http.server 8080 --directory docs

# (Opcional) Re-generar los presets con el motor Python (rasterio + scipy + numpy)
.\.venv\Scripts\python.exe scripts\generar_presets_riocuarto.py
```
