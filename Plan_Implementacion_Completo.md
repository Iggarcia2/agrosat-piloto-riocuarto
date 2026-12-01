# Plan de Implementación Completo: Plataforma Web de Monitoreo Satelital Agrícola (Ad-Supported + Plan Plus)

Este documento traduce el estudio de factibilidad y las reglas de negocio definidas en una **especificación de ingeniería ejecutable paso a paso**, diseñada para arrancar con **costo \$0 en desarrollo local** y escalar en producción por menos de **\$35–\$55 USD/mes** para los primeros 1.000 productores.

---

## 1. Reglas de Producto y Arquitectura Consolidadas

| Pilar | Regla Definida para la Implementación |
| :--- | :--- |
| **Modelo "Fricción Inteligente" (`500 ha`)** | **Plan Gratuito:** Polígonos individuales de hasta **`500 ha`**, repetibles sin límite pero cargados **manualmente de a 1 por vez**, con vista de 1 lote activo en pantalla y pausa publicitaria de procesamiento (`8–12 s`). <br> **Plan Plus (Pago):** Destraba polígonos `> 500 ha` de un trazo, importación masiva `.kml`/`.shp` multi-lote, vista mosaico simultánea de todo el establecimiento y reportes sin anuncios (o con logo propio). |
| **Cadencia de 6 Cortes + Efecto *Wow*** | Al registrar un lote se ejecutan en el acto las **últimas 6 ventanas fenológicas históricas** (*backfill* en `< 15 s`) para dar valor inmediato en la primera visita. Luego, un programador actualiza cada lote 6 veces al año en ventanas móviles de 30 días sin nubes. |
| **Escudo Anti-IA y Anti-Scraping** | 1) **Cloudflare Turnstile** invisible en cada alta; 2) **1 lote demo** sin registro y login verificado (Google / WhatsApp / Email no temporal) desde el 2º lote; 3) **Cooldown de `75 s`** entre procesamientos gratuitos + tope de **`4 lotes/hora` y `10 lotes/día`** por cuenta/IP; 4) **Detector PostGIS de barrido en grilla** (bloquea rectángulos contiguos en serie); 5) Entrega de imágenes visuales `.webp` con **URLs firmadas que caducan a los 15 min** (sin regalar GeoTIFFs crudos en el tier gratis). |
| **Retención Semanal (Costo \$0)** | Cada lote incluye en su panel lateral **lluvia estimada de los últimos 7/30 días**, pronóstico y **Semáforo de Pulverización (Delta-T + viento)** vía `Open-Meteo` para multiplicar visitas entre actualizaciones satelitales. |
| **Monetización Nativa B2B** | Motor propio de anuncios geoespaciales: **Sponsor Zonal** (radio en km desde una localidad), **Tarjeta Contextual** disparada por anomalía del índice (ej. malezas en barbecho o seguro en floración) y **Sponsor impreso en la Ficha WhatsApp/PDF**. |

---

## 2. Estructura del Proyecto (Monorepo Modular)

Todo el código vivirá ordenado dentro de `c:\Users\igarcia\Desktop\Antigravity\ANALISIS DE IMAGENES SATELITALES`:

```text
ANALISIS DE IMAGENES SATELITALES/
├── backend/                          # API y Motor Satelital (Python 3.12)
│   ├── app/
│   │   ├── main.py                   # Entrypoint FastAPI + CORS + Rutas
│   │   ├── config.py                 # Variables de entorno, cuotas y umbrales
│   │   ├── api/
│   │   │   ├── fields.py             # Alta de polígono (valida <= 500 ha), listado, borrado
│   │   │   ├── cuts.py               # Consulta de los 6 cortes y generación de Signed URLs
│   │   │   ├── weather.py            # Proxy cacheado a Open-Meteo (lluvias y Delta-T)
│   │   │   ├── ads.py                # Selección de Sponsor Zonal + registro de impresiones/clics
│   │   │   └── reports.py            # Descarga de Tarjeta Resumen PNG/PDF para WhatsApp
│   │   ├── satellite/                # NÚCLEO DE PROCESAMIENTO DE IMÁGENES
│   │   │   ├── windows.py            # Calendario de las 6 ventanas fenológicas por latitud
│   │   │   ├── stac_search.py        # Consulta STAC a Earth Search AWS + fallback MPC (Landsat)
│   │   │   ├── cloud_picker.py       # Lectura banda SCL (20m), dilatación 60m y ranking limpio
│   │   │   ├── indices.py            # Offset BOA (-1000), cálculo NumPy RGB/NDVI/MSAVI2/NDRE/NDMI
│   │   │   ├── renderer.py           # Escala fija vs. Lupa P5-P95, Semáforo ha y salida WebP RGBA
│   │   │   └── card_generator.py     # Armado con Pillow de la Ficha Compartible WhatsApp
│   │   ├── security/
│   │   │   ├── turnstile.py          # Verificación token Cloudflare Turnstile
│   │   │   ├── rate_limiter.py       # Cooldown 75s + cuotas 4/hora y 10/día
│   │   │   └── grid_guard.py         # Detector geométrico de barrido sistemático (bots)
│   │   └── storage/
│   │       └── object_store.py       # Adaptador dual: carpeta local (dev) / Cloudflare R2 (prod)
│   ├── worker.py                     # Consumidor de cola asíncrona para procesar sin trabar la API
│   └── requirements.txt
├── frontend/                         # Aplicación Web GIS Mobile-First (React + TypeScript + Vite)
│   ├── src/
│   │   ├── components/
│   │   │   ├── MapCanvas.tsx         # Visor MapLibre GL JS + capa aérea base gratuita
│   │   │   ├── PolygonDrawer.tsx     # Dibujo con cálculo de ha en vivo (alerta > 500 ha -> Plus)
│   │   │   ├── SwipeCompare.tsx      # Cortina deslizable Antes vs. Ahora sobre el lote
│   │   │   ├── Timeline6Cuts.tsx     # Selector visual de las 6 fechas del año + campaña previa
│   │   │   ├── HectareSemaphore.tsx  # Tarjeta 🟢 Alto / 🟡 Medio / 🔴 Bajo en hectáreas reales
│   │   │   ├── WeatherPanel.tsx      # Lluvias acumuladas y semáforo de pulverización 48h
│   │   │   └── SponsorSlot.tsx       # Pantalla de espera patrocinada + tarjeta lateral B2B
│   └── package.json
├── database/
│   └── migrations/
│       └── 001_schema_postgis.sql    # Tablas espaciales, índices GIST y políticas RLS
├── scripts/
│   └── poc_procesar_lote.py          # Fase 0: Script autónomo para probar un lote real en consola
└── docker-compose.yml                # Entorno local (PostGIS + Redis + Backend + Frontend)
```

---

## 3. Diseño de Base de Datos Espacial (PostgreSQL + PostGIS)

```mermaid
erDiagram
    USERS ||--o{ FIELDS : "registra"
    FIELDS ||--o{ SATELLITE_CUTS : "tiene 6/año"
    SPONSORS ||--o{ AD_CAMPAIGNS : "financia"
    AD_CAMPAIGNS ||--o{ AD_EVENTS : "registra"
    FIELDS ||--o{ AD_EVENTS : "contextualiza"

    USERS {
        uuid id PK
        text email
        text whatsapp_phone
        text plan_tier "free | plus"
        timestamptz last_process_at
        int daily_fields_count
    }

    FIELDS {
        uuid id PK
        uuid user_id FK
        text nombre_lote
        geometry geom_4326 "Polygon EPSG:4326"
        numeric area_ha "Check <= 500 si plan == free"
        numeric compactness_ratio "Para detectar rectangulos bot"
        text mgrs_tile "Ej: 20HNH (agrupa busquedas STAC)"
        timestamptz created_at
    }

    SATELLITE_CUTS {
        uuid id PK
        uuid field_id FK
        int window_index "1 a 6 (hito fenologico)"
        int campaign_year "Ej: 2026"
        date acquisition_date
        text sensor "S2_L2A | L89_L2"
        numeric valid_area_pct
        text storage_prefix "Ruta base en R2"
        jsonb metrics "Promedios, P5, P95, ha_alto, ha_medio, ha_bajo, anomalias"
    }

    AD_CAMPAIGNS {
        uuid id PK
        uuid sponsor_id FK
        text placement "loader | sidebar | whatsapp_card"
        geometry coverage_zone "MultiPolygon (partidos o radio km)"
        text target_anomaly "any | barbecho_malezas | estres_hidrico | floracion"
        text image_url
        text cta_url_or_wa
        boolean active
    }
```

### Consultas Espaciales Clave en PostGIS
1. **Validación Estricta de Superficie Real Geodésica en el Servidor** (nunca confiar solo en el frontend):
   `SELECT ST_Area(geom_4326::geography) / 10000.0 AS area_ha;` $\to$ Si `plan_tier = 'free'` y `area_ha > 500.0`, rechaza con código `402 Payment Required (Plan Plus)`.
2. **Detector Anti-Bot de Damero (`grid_guard.py`):**
   Calcula la rectangularidad de Polsby-Popper / *Minimum Bounding Rectangle* y cuenta cuántos lotes creados por el mismo usuario/IP en las últimas 24 h se tocan o están separados a distancia constante (`ST_DWithin(a.geom, b.geom, 0.0005)`). Si detecta $\ge 3$ celdas contiguas de grilla, bloquea la cola automáticamente.
3. **Emparejamiento Instantáneo de Sponsor Zonal (`ads.py`):**
   `SELECT * FROM ad_campaigns WHERE active = true AND ST_Intersects(coverage_zone, $field_centroid) ORDER BY priority DESC LIMIT 1;`

---

## 4. Especificación del Motor de Procesamiento de Imágenes (`backend/app/satellite/`)

```mermaid
sequenceDiagram
    actor U as Productor (Navegador)
    participant API as FastAPI + Guardias
    participant Q as Cola de Tareas
    participant W as Worker Python (Rasterio/NumPy)
    participant AWS as STAC Earth Search (AWS S3)
    participant R2 as Cloudflare R2 (Storage)

    U->>API: Dibuja lote (<= 500 ha) + Token Turnstile
    API->>API: Verifica Turnstile, Cooldown 75s, Area <= 500ha y Anti-Damero
    API->>U: Devuelve Job ID + Anuncio Sponsor Zonal (Pantalla de espera 8-12s)
    API->>Q: Encola backfill de las 6 ventanas fenológicas
    Q->>W: Toma tarea del lote
    W->>AWS: Busca escenas en las 6 ventanas (pystac-client)
    W->>AWS: Lee SOLO banda SCL recortada al lote (~4 KB/escena)
    W->>W: Elige las 6 fechas con >= 95% píxeles limpios (tras dilatar nubes 60m)
    W->>AWS: Descarga recortes B02,B03,B04,B05,B08,B8A,B11 de las 6 fechas
    W->>W: Aplica Offset (-1000), calcula RGB, NDVI, MSAVI2, NDRE, NDMI
    W->>W: Calcula Semáforo (ha Alto/Medio/Bajo) + Renderiza WebP Absoluto y Lupa P5-P95
    W->>R2: Sube imágenes WebP transparentes + Ficha Resumen WhatsApp
    W->>API: Marca Job completado y guarda JSON de métricas en PostGIS
    U->>API: Recibe URLs firmadas (15 min) + Coordenadas BBox + Semáforo en ha
```

### Detalle Técnico de Cada Paso de Procesamiento
1. **Calibración Radiométrica Exacta (`indices.py`):**
   - Conversión obligatoria de `DN` Sentinel-2 Collection 1 a reflectancia de superficie real:
     $$\rho_{\text{banda}} = \text{clip}\left(\frac{\text{DN} - 1000}{10000}, \, 0.0001, \, 1.0\right)$$
   - Remuestreo bilineal (`scipy.ndimage.zoom` de factor $2.0$) de `B05` ($20\text{ m}$), `B8A` ($20\text{ m}$) y `B11` ($20\text{ m}$) a la grilla exacta de $10\text{ m}$ de `B04`/`B08` antes de operar.
2. **Enmascaramiento Limpio al Alambrado:**
   - Todo píxel exterior al polígono del usuario y todo píxel marcado como nube/sombra dilatada recibe `Alpha = 0` (100 % transparente), logrando que sobre el mapa satelital base se vea **únicamente el interior exacto del potrero recortado con bordes suaves**.
3. **Generación de las 2 Variantes Visuales por Índice (`renderer.py`):**
   - `_{indice}_abs.webp`: Coloreado con rampa agronómica fija universal (permite comparar Diciembre contra Febrero sin engaños visuales).
   - `_{indice}_lupa.webp`: Coloreado estirando el mínimo y máximo entre los percentiles $P_5$ y $P_{95}$ de los píxeles válidos de ese lote en esa fecha (revela ambientes internos al instante).
4. **Cálculo del Semáforo en Hectáreas y Detección de Anomalías:**
   - Cada píxel válido a $10\text{ m}$ suma exactamente **$0.01\text{ ha}$** ($100\text{ m}^2$).
   - Se clasifican los píxeles válidos y se guarda en `metrics` JSONB la superficie exacta en hectáreas y porcentaje de cada franja, más banderas booleanas automáticas:
     - `alerta_maleza_barbecho`: activa si en ventana de barbecho hay `> 5 ha` (o `> 8 %` del lote) con $\text{NDVI} > 0.26$.
     - `alerta_anegamiento`: activa si hay `> 2 ha` con $\text{NDWI}_{\text{McFeeters}} > 0.12$.
     - `alerta_caida_hidrica`: activa si la mediana de $\text{NDMI}$ cae más de $0.12$ puntos respecto al corte previo en pleno ciclo vegetativo.

---

## 5. Plan de Ejecución por Fases (De Cero a Producción)

### Fase 0: Prototipo de Consola del Motor Satelital (Validación Inmediata — 1 a 2 días)
> [!TIP]
> **Por qué empezar por Fase 0:** Antes de dedicar semanas a pantallas de usuario, bases de datos y pagos, construimos el motor Python puro y lo probamos con **coordenadas reales de un campo de hasta `500 ha` que vos elijas**. En minutos vas a poder abrir en tu computadora las 6 fotos reales del año, los mapas de vigor, la lupa de ambientes, el cálculo de hectáreas y la Ficha para WhatsApp.

- **Entregables Fase 0:**
  - Configuración de entorno virtual Python en `backend/` e instalación de `pystac-client`, `rasterio`, `numpy`, `scipy`, `shapely`, `pyproj`, `Pillow`.
  - Desarrollo completo de `stac_search.py`, `cloud_picker.py`, `indices.py`, `renderer.py` y `card_generator.py`.
  - Script `scripts/poc_procesar_lote.py`: recibe un archivo `.geojson` / `.kml` (o coordenadas de prueba), descarga gratis desde AWS Earth Search los 6 hitos del último año y guarda todos los resultados listos para inspeccionar en `output_demo/`.
- **Criterio de éxito:** Tiempo total de ejecución para las 6 fechas `< 18 segundos`, 0 nubes en los recortes seleccionados, peso total en disco `< 2.5 MB` y ficha visual lista para celular.

### Fase 1: Backend API, Base de Datos PostGIS y Seguridad Anti-IA (Semana 1–2)
- **Entregables Fase 1:**
  - Esquema PostgreSQL + PostGIS (`001_schema_postgis.sql`) corriendo en Docker local o proyecto gratuito de Supabase.
  - Endpoints FastAPI para crear/listar lotes con validación geodésica estricta (`<= 500 ha` para plan `free`).
  - Implementación de `rate_limiter.py` (`cooldown 75 s`, `4/hora`, `10/día`), `turnstile.py` y `grid_guard.py` (detector de damero).
  - Cola asíncrona de trabajo y adaptador `object_store.py` con generación de URLs temporales firmadas.
  - Endpoint `/api/weather/{field_id}` integrado a `Open-Meteo` con caché de 1 hora (lluvias 7/30 días + semáforo de pulverización Delta-T).

### Fase 2: Visor Web GIS Interactivo y Experiencia Mobile-First (Semana 3–4)
- **Entregables Fase 2:**
  - Aplicación React + TailwindCSS + **MapLibre GL JS** optimizada para escritorio y teléfonos rurales.
  - Herramienta de dibujo poligonal e importador de un polígono `.kml`/`.geojson` con **contador de hectáreas flotante en vivo** (se pone verde hasta `500 ha`; si pasa de `500 ha`, muestra aviso claro con botón para recortar o desbloquear Plan Plus).
  - Barra inferior con las **6 ventanas del año**, selector simple de capas (*Vista Real*, *Emergencia*, *Vigor y Malezas*, *Nutrición*, *Agua en Planta*) e interruptor **Escala General / Lupa de Ambientes**.
  - Herramienta **Cortina Comparadora (*Swipe*)** para deslizar y comparar dos fechas cualesquiera sobre el lote.
  - Panel lateral con el **Semáforo en Hectáreas** y el **Clima / Ventana de Pulverización**.

### Fase 3: Ad-Server Geo-Contextual, Alertas y Ficha WhatsApp (Semana 5–6)
- **Entregables Fase 3:**
  - Tabla y panel de administración simple para dar de alta **Sponsors Zonales** (definir centro/radio en km o departamentos, subir logo, texto, condición agronómica y link directo al WhatsApp del vendedor de la agronomía/semillero).
  - **Pantalla de Carga Patrocinada** durante los segundos que tarda en procesarse un lote nuevo + **Tarjeta Contextual Lateral** + contador auditable de impresiones y clics por anunciante (reporte mensual para mostrarle al sponsor cuánto rindió su pauta).
  - Botón *"Compartir Ficha por WhatsApp / Descargar PDF"* con logo del Sponsor Zonal integrado.
  - Tarea programada (`cron` diario liviano) que verifica si se abrió una nueva ventana fenológica para los lotes registrados, procesa en segundo plano y envía el correo *"Antes vs. Ahora"* con acceso directo (*Magic Link*).

### Fase 4: Lanzamiento a Producción, Pasarela "Plus" y Piloto Zonal (Semana 7–8)
- **Entregables Fase 4:**
  - Despliegue del frontend en **Cloudflare Pages** (\$0), bucket en **Cloudflare R2** (\$0 hasta 10 GB, \$0 egress), base en **Supabase** y worker Python en VPS liviano (**Hetzner** ~\$6 USD/mes).
  - Integración de **Mercado Pago** (para cobros locales en pesos: *"Pase Campo Grande"* o suscripción mensual *"Plan Plus Asesor"*) que cambia automáticamente `plan_tier = 'plus'` habilitando polígonos `> 500 ha`, carga masiva `.zip`/`.kml` y vista mosaico completa.
  - Prueba piloto controlada en 1 cuenca agrícola inicial con los primeros 50–100 lotes reales.

---

## 6. Siguiente Acción Propuesta

Si estás de acuerdo con este plan de implementación, el primer paso concreto es ejecutar la **Fase 0** aquí mismo en tu carpeta de trabajo: armar la estructura inicial del motor en Python y correr una prueba real sobre un lote de hasta `500 ha` para que veas las 6 imágenes procesadas, la lupa de ambientes, el conteo de hectáreas y la ficha para WhatsApp funcionando de punta a punta.
