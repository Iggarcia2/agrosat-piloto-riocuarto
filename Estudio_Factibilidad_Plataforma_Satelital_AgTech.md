# Estudio de Factibilidad Técnica, Arquitectura Cloud GIS y Viabilidad Económica: Plataforma Web Gratuita de Monitoreo Satelital Agrícola (Modelo Ad-Supported)

---

## 1. Resumen Ejecutivo y Diagnóstico de Viabilidad Global

El desarrollo de una plataforma web gratuita donde productores agropecuarios y propietarios de tierras delimitan sus lotes y reciben **6 actualizaciones satelitales procesadas al año** es **técnicamente 100 % viable con costos marginales de infraestructura casi nulos**, pero presenta una **asimetría crítica en su modelo de monetización** que define el éxito o fracaso del producto.

> [!IMPORTANT]
> **Conclusión Central del Estudio:** La combinación de catálogos abiertos **STAC** (Sentinel-2 + Landsat 8/9 + Sentinel-1), recortes estrictos al polígono en formato **Cloud Optimized GeoTIFF (COG)** y almacenamiento sin costo de transferencia de salida (**Cloudflare R2**) permite operar **1.000 productores activos (~3.000 lotes / 1.500.000 ha monitoreadas) por menos de \$45 USD/mes** de servidor. Sin embargo, monetizar ese tráfico exclusivamente mediante **Google AdSense / programática abierta es financieramente inviable** (generaría ~\$15–\$30 USD/mes cada 1.000 usuarios por la baja frecuencia natural de sesiones). La viabilidad económica exige un **modelo publicitario directo e hiper-segmentado B2B AgTech** (patrocinios zonales, tarjetas contextuales vinculadas al estado del cultivo y auspicio de alertas por WhatsApp/Email) complementado con herramientas diarias de alta frecuencia (lluvias y ventanas de pulverización).

### Matriz Síntesis de Viabilidad por Dimensión

| Dimensión | Veredicto | Nivel de Riesgo | Fundamento Clave |
| :--- | :---: | :---: | :--- |
| **Física y Datos Satelitales** | **Alta Viabilidad** | Bajo | Constelación **Sentinel-2 (2A+2B+2C)** provee revisita de 2–5 días a 10 m gratis y con licencia comercial abierta; **Landsat 8/9** y **Sentinel-1 (1C+1D)** cubren baches nubosos. |
| **Pipeline de 6 Cortes Anuales** | **Alta Viabilidad** | Medio (Nubes) | Filtrar la máscara `SCL` a nivel de polígono dentro de **ventanas fenológicas móviles ($\pm 15$ días)** garantiza >92 % de éxito de escenas limpias en regiones templadas/subtropicales. |
| **Infraestructura Cloud GIS** | **Viabilidad Excepcional** | Muy Bajo | Recortar solo los píxeles del lote reduce un gránulo de 1 GB a **~250–500 KB por lote/fecha** (~9 GB/año cada 3.000 lotes). Costo de almacenamiento y *egress* prácticamente \$0. |
| **Monetización Solo AdSense** | **Inviable** | Crítico | Con 6 actualizaciones/año, el tráfico orgánico puro tiene pocas impresiones/mes y un CPM generalista en LATAM de \$0.80–\$2.50 USD. No cubre costos operativos ni comerciales. |
| **Monetización Directa B2B AgTech** | **Alta Viabilidad** | Medio (Comercial) | Conocer **ubicación + hectáreas + estadio fenológico + anomalía del cultivo** multiplica por 25x–80x el valor publicitario frente a portales de noticias rurales tradicionales. |

### El Segmento Oculto de Alto Valor: Dueños de Campos Arrendados
Además del productor activo (que suele usar plataformas pagas si hace agricultura de precisión intensiva), una cadencia de **6 radiografías anuales gratuitas** encaja de forma perfecta con **propietarios de campos alquilados (arrendadores)**, administradores patrimoniales y productores medianos/mixtos (ganadería + agricultura). El dueño que arrienda su tierra quiere verificar 6 veces al año si el inquilino sembró en fecha, mantuvo los barbechos limpios de malezas, sufrió inundaciones o rotó según contrato, sin pagar licencias SaaS de \$2–\$5 USD/ha/año.

---

## 2. Matriz Comparativa de Satélites Abiertos y Análisis Espectral

### 2.1 Catálogo de Misiones Abiertas y Estado Operativo Actual (2026)

El ecosistema público de observación terrestre atraviesa su momento de mayor robustez histórica gracias a la renovación orbital del programa europeo **Copernicus (ESA)** y la continuidad de **Landsat (NASA/USGS)**. Ambas fuentes poseen **licencia libre, gratuita e irrestricta para uso comercial y productos derivados**.

| Parámetro Técnico | Sentinel-2 (Constelación Extendida) | Landsat 8 y Landsat 9 | Sentinel-1 (Radar SAR Renovado) |
| :--- | :--- | :--- | :--- |
| **Agencia / Programa** | ESA / Unión Europea (Copernicus) | NASA / USGS (EE. UU.) | ESA / Unión Europea (Copernicus) |
| **Satélites Operativos (2026)** | **S-2B + S-2C** (nominales a 180°) + **S-2A** (campaña extendida a 36° hasta fines de 2027) | **Landsat 8** + **Landsat 9** (desfasados 180°) | **Sentinel-1C** (dic. 2024) + **Sentinel-1D** (abr. 2026; S-1A retirado en jun. 2026) |
| **Instrumento Principal** | MSI (MultiSpectral Instrument - Óptico pasivo) | OLI / OLI-2 (Óptico) + TIRS / TIRS-2 (Térmico) | C-SAR (Radar activo Banda C, $5.405\text{ GHz}$, $\lambda \approx 5.55\text{ cm}$) |
| **Resolución Espacial** | **10 m** (RGB, NIR), **20 m** (Red Edge, SWIR), 60 m (Atmósfera) | **30 m** (VNIR/SWIR), 15 m (Pan), 100 m $\to$ 30 m (Térmico) | **10 m** espaciado de píxel en modo IW GRD (~$20 \times 22\text{ m}$ res. efectiva) |
| **Revisita Orbital Efectiva** | **5 días** en ecuador (2 sat.) / **2 a 3 días** en latitudes agrícolas medias (3 sat.) | **8 días** combinados (16 días cada satélite) | **6 días** exactos globalmente (constelación 1C + 1D; 3–4 días con pasadas asc/desc) |
| **Resolución Radiométrica** | 12 bits nativos (4.096 niveles), entregados como `UInt16` BOA | 12 bits (L8) / **14 bits (L9, 16.384 niveles)**, entregados como `UInt16` | Amplitud/Intensidad `Float32` o `UInt16` calibrada a $\sigma^0$ o $\gamma^0$ (dB) |
| **Ancho de Barrido (Swath)** | **290 km** | **185 km** | **250 km** (modo *Interferometric Wide Swath* - IW) |
| **Nivel Analysis-Ready (ARD)** | **Level-2A (L2A):** Reflectancia en superficie (BOA) + máscara `SCL` | **Collection 2 Level-2:** Reflectancia de superficie (SR) + Temp. Superficial (ST) + `QA_PIXEL` | **GRD** / **RTC** (Radiometrically Terrain Corrected) en polarización dual `VV + VH` |
| **Rol en la Plataforma** | **Motor Primario (90 % de las capas):** máxima nitidez visual (10 m) y bandas Red Edge exclusivas. | **Motor de Respaldo Óptico y Térmico:** rellena huecos nubosos y aporta anomalías térmicas. | **Respaldo Todo-Tiempo (All-Weather):** estructura vegetal y humedad superficial bajo nubes. |

### 2.2 Métodos de Ingesta Programática Gratuita (Ecosistema STAC + COG)

Para mantener costos cercanos a cero, **jamás deben descargarse escenas completas** (un archivo `.SAFE` de Sentinel-2 pesa ~800 MB–1.1 GB en formato JPEG2000 y cubre $110 \times 110\text{ km}$). La ingesta moderna utiliza el estándar **STAC (SpatioTemporal Asset Catalog)** combinado con archivos **COG (Cloud Optimized GeoTIFF)**, que permiten leer mediante **HTTP Range Requests (`GET` parcial con cabecera `Range: bytes=...`)** exclusivamente los bloques internos (*internal tiles* de $512 \times 512$ px) que intersectan el campo del productor.

| Proveedor / Catálogo STAC | Endpoint API STAC | Formato Nativo | Autenticación / Límites Gratuitos | Recomendación Arquitectónica |
| :--- | :--- | :--- | :--- | :--- |
| **Element 84 Earth Search (AWS Open Data)** | `https://earth-search.aws.element84.com/v1` (`sentinel-2-c1-l2a`) | **COG nativo** en S3 (`us-west-2`) | **Sin token ni cuenta AWS** para Sentinel-2 L2A COGs (bucket público sin *Requester Pays*). *(Nota: Landsat S3 sí exige Requester Pays).* | **Fuente Primaria Recomendada** para Sentinel-2 L2A: velocidad de lectura parcial imbatible (~150–400 ms por banda recortada). |
| **Microsoft Planetary Computer (MPC)** | `https://planetarycomputer.microsoft.com/api/stac/v1` | **COG nativo** en Azure Blob Storage | **100 % gratuito y abierto** (el tier público se mantiene libre junto a MPC Pro). Requiere firmar URLs con tokens SAS efímeros vía SDK `planetary-computer`. | **Fuente Primaria para Landsat 8/9 y Sentinel-1 RTC** (ya corregido por terreno!) y **Failover automático** para Sentinel-2. |
| **Copernicus Data Space Ecosystem (CDSE)** | `https://stac.dataspace.copernicus.eu/v1` | `.SAFE` (**JPEG2000** `.jp2`) + APIs Sentinel Hub / openEO | Cuenta gratuita con cuotas mensuales de transferencia y créditos openEO/Sentinel Hub API gratuitos limitados. | **Respaldo Institucional Oficial:** evitar leer `.jp2` directos por HTTP Range (ineficiente frente a COG); útil si alguna escena reciente demora en replicarse a AWS/Azure. |

### 2.3 Física del Espectro Electromagnético y Viabilidad de Bandas

Comprender la interacción fotón-materia en cada región espectral evita construir productos engañosos y permite seleccionar solo las bandas con retorno agronómico real:

1. **Luz Visible (RGB: $440\text{--}680\text{ nm}$ | Sentinel-2 `B02`, `B03`, `B04` a 10 m):**
   - **Física:** Dominada por la absorción electrónica de pigmentos fotosintéticos en los cloroplastos. Las clorofilas *a* y *b* presentan picos intensos de absorción en el azul ($\sim 450\text{ nm}$) y rojo ($\sim 665\text{ nm}$), dejando una ventana de reflectancia relativa en el verde ($\sim 550\text{ nm}$, 10–15 % en vegetación sana).
   - **Utilidad de campo:** Generación de ortomosaicos en **Color Real Mejorado** (aplicando recorte de reflectancia BOA $0.0\text{--}0.30$, ganancia $\times 2.5$ y corrección gamma $\gamma = 1.8\text{--}2.2$ para evitar imágenes oscuras). Permite al productor reconocer visualmente alambrados, caminos internos, aguadas, montes, terrazas/curvas de nivel, escurrimientos hídricos, manchones salinos blancos y avance de cosecha o labranza.

2. **Infrarrojo Cercano (NIR: $780\text{--}900\text{ nm}$ | `B08` a 10 m, `B8A` a 20 m) y Borde Rojo (*Red Edge*: $700\text{--}783\text{ nm}$ | `B05`, `B06`, `B07` a 20 m):**
   - **Física:** En el NIR cesa abruptamente la absorción por clorofila y comienza la **dispersión múltiple de Mie/interfaces pared celular–espacios intercelulares de aire** en el parénquima esponjoso foliar. Una hoja turgente refleja el 45–55 % y transmite otro 40–45 % hacia hojas inferiores (*transmittancia aditiva*), permitiendo sensar varias capas de hojas apiladas (Índice de Área Foliar, $\text{IAF}$). La rampa abrupta entre $680\text{ nm}$ y $750\text{ nm}$ es el **Red Edge**: mayor concentración de clorofila ensancha el pozo de absorción roja y desplaza el punto de inflexión hacia longitudes de onda mayores (*red-shift*).
   - **Utilidad de campo:** `B08` (10 m) define bordes nítidos de vigor vegetativo; `B05` ($705\text{ nm}$) evita la saturación óptica que sufre el rojo en cultivos cerrados (maíz en floración, trigo encañado, soja R3–R5), siendo el estándar de oro satelital para diagnóstico de nitrógeno y clorofila.

3. **Infrarrojo de Onda Corta (SWIR: $1.550\text{--}2.300\text{ nm}$ | `B11` a $1.610\text{ nm}$ y `B12` a $2.190\text{ nm}$, 20 m):**
   - **Física:** Gobernado por las **vibraciones fundamentales y sobretonos del enlace hidroxilo ($\text{O–H}$) del agua líquida** contenida en el tejido foliar y en los poros superficiales del suelo (primeros milímetros), además de absorciones bioquímicas de **celulosa y lignina** cerca de $2.100\text{--}2.200\text{ nm}$. Cuando una planta pierde turgencia o el suelo superficial se seca, la absorción disminuye y la reflectancia en `B11` y `B12` **sube marcadamente**.
   - **Utilidad de campo:** Detección temprana de estrés hídrico (antes de que se degrade la clorofila y baje el NDVI), diferenciación entre barbecho húmedo vs. seco, mapeo de cicatrices de quema y estimación de cobertura de rastrojo seco sobre suelo desnudo.

4. **Inviabilidad Técnica y Física del Ultravioleta (UV: $100\text{--}400\text{ nm}$) desde Satélite:**
   > [!WARNING]
   > **Justificación Física de Exclusión del UV:** No debe ofrecerse ni prometerse monitoreo UV satelital para agricultura por cuatro barreras físicas e instrumentales insalvables desde órbita baja (LEO, ~700–800 km):
   > 1. **Dispersión Molecular de Rayleigh ($\sigma_s \propto \lambda^{-4}$):** La sección eficaz de dispersión atmosférica escala con la cuarta potencia inversa de la longitud de onda. A $\lambda = 325\text{ nm}$ (UV-A), la dispersión atmosférica es **$\sim 17.5$ veces más intensa** que en el rojo ($\lambda = 665\text{ nm}$). Más del 90 % de los fotones que llegan al sensor satelital provienen de radiancia dispersada por el aire (*path radiance* / bruma) y de píxeles vecinos (*efecto de adyacencia*), borrando por completo los límites de un lote agrícola.
   > 2. **Absorción por Ozono Estratosférico:** Las bandas de absorción de Hartley ($200\text{--}310\text{ nm}$) y Huggins ($310\text{--}340\text{ nm}$) extinguen el UV-C/UV-B y atenúan drásticamente la señal de ida y vuelta tierra-espacio.
   > 3. **Reflectancia Foliar Ínfima (< 2–3 %):** Las ceras epicuticulares y flavonoides epidérmicos de las hojas absorben casi todo el UV incidente para fotoprotección, arrojando una relación señal/ruido (SNR) nula a resoluciones decamétricas.
   > 4. **Ausencia de Sensores de Recursos Terrestres:** Ni Sentinel-2 MSI ni Landsat 8/9 OLI incluyen bandas UV (sus primeras bandas, `B01` a $443\text{ nm}$, están en el violeta/azul profundo para calibración de aerosoles a 60 m / 30 m). Los satélites con canal UV (ej. Sentinel-5P TROPOMI) tienen píxeles de **$3.5 \times 5.5\text{ km}$ ($1.925\text{ ha}$ por píxel)** orientados exclusivamente a gases traza atmosféricos ($\text{O}_3, \text{NO}_2, \text{SO}_2$).

5. **Radar de Apertura Sintética (SAR Banda C: $\lambda \approx 5.55\text{ cm}$ | Sentinel-1 `VV` y `VH` a 10 m):**
   - **Física:** El satélite emite sus propios pulsos de microondas coherentes y mide la potencia y polarización del eco retrodispersado ($\sigma^0$). A $5.55\text{ cm}$, la onda **atraviesa nubes densas, niebla, humo y lluvia ligera sin atenuación apreciable**, operando de día y de noche. Su respuesta depende de dos propiedades físicas del lote:
     - *Constante dieléctrica ($\varepsilon_r$):* El suelo seco tiene $\varepsilon_r \approx 3\text{--}4$, mientras que el agua líquida libre tiene $\varepsilon_r \approx 80$. Al llover, la permitividad del suelo sube y aumenta la retrodispersión co-polarizada `VV`.
     - *Dispersión volumétrica y despolarización:* Los tallos y hojas con tamaño comparable a $\sim 5\text{ cm}$ (maíz, girasol, soja desarrollada, trigo) rebotan la onda múltiples veces cambiando su plano de polarización de vertical a horizontal (`VH`).
   - **Utilidad práctica y precaución:** Ideal como **salvavidas en ventanas fenológicas bloqueadas > 25 días por nubosidad continua** mediante el **Radar Vegetation Index ($\text{RVI} = \frac{4 \cdot \sigma^0_{VH}}{\sigma^0_{VV} + \sigma^0_{VH}}$)**. Sin embargo, el radar sufre de *speckle* (ruido granular constructivo/destructivo) y confunde cambios de rugosidad por labranza con cambios de humedad. Por ello, debe procesarse con filtro espacial *Refined Lee* ($5 \times 5$ o $7 \times 7$) y entregarse suavizado por zonas homogéneas del lote, nunca en crudo.

### Tabla Resumen del Catálogo Espectral Operativo de la Plataforma

| Región Espectral | Bandas Seleccionadas | Longitud de Onda Central | Resolución Nativa | Fenómeno Biofísico Medido | Producto Visual en Plataforma |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **Visible (RGB)** | S2: `B04`, `B03`, `B02` <br> L8/9: `B4`, `B3`, `B2` | $665 / 560 / 490\text{ nm}$ | **10 m** (S2) <br> 30 m (L8/9) | Absorción de pigmentos, albedo de suelo, agua turbia, infraestructura | Mapa Color Real Mejorado (inspección general del campo) |
| **Red Edge (Borde Rojo)** | S2: `B05` (primaria), `B06`, `B07` | $705 / 740 / 783\text{ nm}$ | **20 m** (S2) <br> *(N/D en L8/9)* | Concentración de clorofila y nitrógeno en canopeos densos ($\text{IAF} > 3$) | Mapa de Nutrición / Clorofila (**NDRE**) |
| **Infrarrojo Cercano (NIR)** | S2: `B08` (ancha), `B8A` (angosta) <br> L8/9: `B5` | $842\text{ nm}$ (`B08`) <br> $865\text{ nm}$ (`B8A`/`B5`) | **10 m** (`B08`) <br> 20 m (`B8A`) | Dispersión celular interna en mesófilo esponjoso; biomasa verde viva | Mapa de Vigor Vegetativo (**NDVI** / **MSAVI2**) |
| **Infrarrojo Onda Corta (SWIR)** | S2: `B11`, `B12` <br> L8/9: `B6`, `B7` | $1.610 / 2.190\text{ nm}$ | **20 m** (S2) <br> 30 m (L8/9) | Contenido de agua foliar/edáfica superficial y lignina/celulosa (rastrojo) | Mapa de Humedad de Cultivo y Estrés Hídrico (**NDMI**) |
| **Microondas Activas (SAR)** | Sentinel-1: `VV`, `VH` | $5.55\text{ cm}$ ($5.405\text{ GHz}$) | **10 m** (grilla IW GRD) | Rugosidad superficial, humedad primeros $0\text{--}5\text{ cm}$ y estructura aérea | Indicador de Emergencia Climática / Biomasa bajo Nubes (**RVI**) |

---

## 3. Catálogo de Índices Agronómicos Accionables para el Campo

Para un productor o dueño de campo no especialista en teledetección, **mostrar siglas técnicas sin contexto genera abandono**. En la interfaz, cada índice debe presentarse con su nombre agronómico funcional (ej. *"Vigor del Cultivo"*, *"Agua en Planta"*, *"Emergencia Inicial"*), manteniendo el rigor matemático exacto en el motor de cálculo sobre reflectancias de superficie (**BOA**, escaladas en $[0, 1]$ aplicando el offset de línea base `BOA = (DN + BOA_ADD_OFFSET) / 10000` en Sentinel-2 Processing Baseline $\ge$ 04.00, donde `BOA_ADD_OFFSET = -1000`).

> [!CAUTION]
> **Detalle Crítico de Calibración en Sentinel-2 (Collection 1 / PB 04.00+):** Desde enero de 2022 (y reprocesado hacia atrás en `sentinel-2-c1-l2a`), la ESA sumó un desplazamiento radiométrico de `+1000` a los números digitales (`DN`) para no truncar reflectancias negativas sobre zonas oscuras. Si se calcula $\frac{B08 - B04}{B08 + B04}$ directamente sobre los enteros crudos sin restar `1000` primero, **todos los índices NDVI/NDRE/NDMI quedan artificialmente comprimidos y sesgados hasta en un 15–25 %**. Siempre aplicar: $\rho_i = \max\left(0.0001, \frac{\text{DN}_i - 1000}{10000}\right)$.

### 3.1 Fórmulas, Bandas y Guía de Interpretación Agronómica

#### 1. NDVI — *Normalized Difference Vegetation Index* ("Vigor y Biomasa General")
$$\text{NDVI} = \frac{\rho_{\text{NIR}} - \rho_{\text{Red}}}{\rho_{\text{NIR}} + \rho_{\text{Red}}}$$
- **Bandas:** Sentinel-2: $\frac{B08 - B04}{B08 + B04}$ (**10 m nativos**). Landsat 8/9: $\frac{B5 - B4}{B5 + B4}$ (30 m).
- **Interpretación numérica orientativa:**
  - $< 0.05$: Agua libre en superficie (lagunas, bajos anegados).
  - $0.08 \text{ a } 0.20$: Suelo desnudo o rastrojo seco limpio.
  - $0.22 \text{ a } 0.35$: **Alerta en barbecho** (manchones de malezas vivas escapadas) o cultivo recién emergido.
  - $0.40 \text{ a } 0.70$: Crecimiento vegetativo activo / pasturas en producción.
  - $0.75 \text{ a } 0.90$: Canopeo cerrado de alto vigor.
- **Limitación operativa:** Se satura asintóticamente cuando el cultivo supera un $\text{IAF} \approx 3.0\text{--}3.5$ (un maíz de 10 t/ha y uno de 14 t/ha en floración pueden medir ambos $0.86$ de NDVI).

#### 2. NDRE — *Normalized Difference Red Edge Index* ("Nutrición y Clorofila en Cultivo Cerrado")
$$\text{NDRE} = \frac{\rho_{\text{NIR}} - \rho_{\text{RedEdge}}}{\rho_{\text{NIR}} + \rho_{\text{RedEdge}}}$$
- **Bandas:** Sentinel-2: $\frac{B8A - B05}{B8A + B05}$ (**20 m nativos**, o remuestreado bilinealmente a 10 m junto con `B08` para consistencia visual). *No disponible en Landsat 8/9.*
- **Acción en campo:** Como la radiación de $705\text{ nm}$ (`B05`) penetra más profundamente en el estrato medio e inferior del canopeo que el rojo ($665\text{ nm}$), el NDRE mantiene sensibilidad lineal en estadios reproductivos densos. Permite prescribir **re-fertilización nitrogenada variable** (ej. maíz en V6–V10 o trigo en macollaje/encañazón) y detectar el inicio temprano de enfermedades foliares o vuelco antes de cosecha.

#### 3. NDMI / $\text{NDWI}_{\text{Gao}}$ — *Normalized Difference Moisture Index* ("Estado Hídrico del Cultivo") + $\text{NDWI}_{\text{McFeeters}}$ ("Anegamiento")
$$\text{NDMI} = \frac{\rho_{\text{NIR}} - \rho_{\text{SWIR1}}}{\rho_{\text{NIR}} + \rho_{\text{SWIR1}}} \qquad \text{y} \qquad \text{NDWI}_{\text{agua}} = \frac{\rho_{\text{Green}} - \rho_{\text{NIR}}}{\rho_{\text{Green}} + \rho_{\text{NIR}}}$$
- **Bandas:**
  - **NDMI (estrés hídrico en planta):** Sentinel-2 $\frac{B8A - B11}{B8A + B11}$ (20 m) | Landsat 8/9 $\frac{B5 - B6}{B5 + B6}$ (30 m).
  - **$\text{NDWI}_{\text{McFeeters}}$ (agua superficial / inundación):** Sentinel-2 $\frac{B03 - B08}{B03 + B08}$ (**10 m**).
- **Acción en campo:** Separar ambos conceptos evita confusiones graves:
  - El **NDMI** mide contenido de agua líquida en el follaje: caídas bruscas en sectores de loma arenosa o tosca somera delatan **estrés hídrico incipiente** varios días antes de que amarillee el cultivo.
  - El **$\text{NDWI}_{\text{agua}}$** (> $0.10$) cuantifica exactamente **cuántas hectáreas del lote están bajo agua o encharcadas** tras lluvias extraordinarias (dato crítico para reclamos ante aseguradoras o exenciones impositivas por emergencia hídrica).

#### 4. SAVI y MSAVI2 — *Modified Soil-Adjusted Vegetation Index* ("Implantación y Emergencia sin Ruido de Suelo")
$$\text{SAVI} = \frac{(\rho_{\text{NIR}} - \rho_{\text{Red}})(1 + L)}{\rho_{\text{NIR}} + \rho_{\text{Red}} + L} \quad (L = 0.5)$$
$$\text{MSAVI2} = \frac{2\rho_{\text{NIR}} + 1 - \sqrt{(2\rho_{\text{NIR}} + 1)^2 - 8(\rho_{\text{NIR}} - \rho_{\text{Red}})}}{2}$$
- **Bandas:** Sentinel-2 `B08` y `B04` (**10 m**). Landsat 8/9 `B5` y `B4` (30 m).
- **Por qué preferir MSAVI2 sobre SAVI:** SAVI exige fijar arbitrariamente $L = 0.5$ (cobertura intermedia), mientras que **MSAVI2 calcula iterativamente el factor de corrección edáfica píxel a píxel** sin parámetros empíricos. En estadios V1–V4 (donde el 70–85 % del píxel es tierra o rastrojo), evita confundir un bajo oscuro de suelo argiudol húmedo con "mayor crecimiento vegetal", aislando fallas reales de sembradora o planchado de suelo.

### 3.2 Matriz de Decisión Agronómica y Limitaciones de Escala (10 m vs. Drones)

| Índice / Capa | Nombre en UI para el Productor | Momento Fenológico Ideal | Escala / Rampa Visual Recomendada | Qué SÍ Detecta a 10 m ($100\text{ m}^2/\text{px}$) | Qué NO Detecta (Requiere Dron 2–5 cm o Campo) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **RGB Mejorado** | Vista Real del Lote | Todo el año (6 cortes) | Color natural con estiramiento dinámico | Caminos, aguadas, avance de cosecha, incendios, lagunas, salinidad | Insectos, estado de alambres, malezas individuales |
| **MSAVI2** | Emergencia e Implantación | Emergencia a V4 / Macollaje temprano | Marrón claro $\to$ Amarillo $\to$ Verde esmeralda | Fallas de cuerpo de siembra en franjas, planchado por lluvia en cabeceras | Conteo exacto de stand de plantas/metro lineal |
| **NDVI** | Vigor y Malezas en Barbecho | Barbecho y Crecimiento Vegetativo | Rojo/Naranja $\to$ Amarillo $\to$ Verde intenso *(+ modo Histograma Relativo del Lote)* | Ambientes de productividad, manchones de malezas $> 150\text{ m}^2$, deriva química | Plantas aisladas de rama negra/yuyo colorado ($< 5\text{ m}^2$) |
| **NDRE** | Nutrición y Potencial (Cierre) | Floración, Espigazón y Llenado temprano | Violeta/Rojo $\to$ Amarillo $\to$ Verde azulado | Franjas de mala aplicación de fertilizadora, deficiencia zonal de N, senescencia precoz | Pústulas iniciales de roya o mancha foliar en hojas basales |
| **NDMI** | Agua en Cultivo (Estrés Hídrico) | Pre-siembra a Llenado de Grano | Terracota seco $\to$ Celeste $\to$ Azul profundo | Lomas con déficit hídrico anticipado, capacidad de retención por ambiente | Potencial agua xilemático exacto o humedad a $1\text{ m}$ de profundidad |

> [!TIP]
> **Doble Modo de Visualización ("Escala Absoluta" vs. "Contraste Interno del Lote"):** Un truco de UX que enamora a los productores es ofrecer un interruptor simple. La **Escala Absoluta** ($0.0\text{ a }0.9$) permite comparar fechas entre sí; el **Contraste Interno (Percentiles $P_5\text{--}P_{95}$ del propio polígono)** estira toda la paleta de colores entre el 5 % más flojo y el 5 % mejor del lote en esa fecha, revelando al instante ambientes ocultos y franjas de maquinaria aunque todo el lote tenga un NDVI entre $0.78$ y $0.84$.

---

## 4. Flujo de Datos y Pipeline Automatizado para 6 Actualizaciones al Año

### 4.1 Ventanas Estacionales Fenológicas vs. Intervalos Rígidos (60 días)

Ejecutar un `cron` rígido cada 60 días calendario (ej. 1 de enero, 1 de marzo...) es un **error grave de diseño agronómico y satelital** por dos motivos:
1. **Desacople biológico:** Si una ventana cae 25 días antes y la siguiente 35 días después de la floración del maíz o el período crítico de soja (R3–R5), el productor **pierde la foto más valiosa de toda la campaña** (la de máxima correlación con el rendimiento final).
2. **Vulnerabilidad meteorológica:** Un día fijo tiene ~35–55 % de probabilidad de nubosidad en regiones agrícolas húmedas.

La arquitectura óptima define **6 Ventanas Fenológicas Móviles ($\pm 15$ días = ventana de búsqueda de 30 días)** adaptadas a la zona agroecológica del polígono (detectada automáticamente por latitud/longitud al crear el lote; ej. Zona Núcleo Pampeana / Doble Cultivo vs. Monocultivo Estival):

| Corte # | Ventana Sugerida (Hemisferio Sur Templado - Ej. Pampa Húmeda) | Hito Agronómico Objetivo | Capas Prioritarias a Resaltar en Alerta | Valor para el Productor / Dueño de Campo |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **Mediados Ago – Mediados Sep** | Salida de Invierno / Barbecho Largo / Macollaje Trigo | **NDVI** (malezas en barbecho / vigor fina) + **NDMI** (recarga perfil) | Detectar escapes de malezas antes de que semillen o evaluar fertilización en trigo. |
| **2** | **Octubre – Noviembre** | Pre-siembra Gruesa / Implantación Maíz Temprano / Espigazón Fina | **MSAVI2** (emergencia gruesa) + **NDRE** (potencial cosecha fina) + **$\text{NDWI}_{\text{agua}}$** | Controlar anegamientos primaverales, fecha efectiva de siembra y rinde esperado de trigo/cebada. |
| **3** | **Mediados Dic – Mediados Ene** | Cierre de Surco Maíz Temprano (VT–R1) / Implantación Soja y Tardíos | **NDRE** + **NDMI** (estrés termo-hídrico estival) + **MSAVI2** | Auditar el período crítico del maíz temprano y lograr buena implantación de soja de 1ª y 2ª. |
| **4** | **Febrero** | Pleno Verano: Período Crítico Soja (R3–R5) y Maíz Tardío (VT) | **NDVI** + **NDRE** + **NDMI** (Contraste Interno $P_5\text{--}P_{95}$) | **La imagen reina del año:** máxima biomasa estival, impacto de golpes de calor/sequía y ambientación de rinde. |
| **5** | **Abril** | Madurez Fisiológica / Inicio de Cosecha Gruesa | **RGB Mejorado** + **NDVI** (senescencia diferencial) | Estimar rinde relativo por ambientes, detectar vuelco/granizo y monitorear avance de trilla. |
| **6** | **Junio** | Post-Cosecha / Diagnóstico Invernal y Planificación | **RGB** + **SWIR/NDMI** + Resumen Anual de Variabilidad | Verificar fin de cosecha, cobertura de rastrojo, huellas de compactación y planificar arrendamientos/rotación. |

### 4.2 Algoritmo de Selección de la Mejor Escena Libre de Nubes (AOI-Level Scoring)

```mermaid
flowchart LR
    A["Scheduler Fenológico (6 ventanas/año por zona)"] --> B["Agrupación Espacial de Lotes por Tile MGRS Sentinel-2"]
    B --> C["Consulta STAC (Earth Search AWS) eo:cloud_cover < 80% en ventana de 30 días"]
    C --> D["HTTP Range Read SOLO banda SCL (20m) recortada al BBox de cada lote (~4 KB)"]
    D --> E{"¿Existe escena con Valid_Pixel_Score >= 95%?"}
    E -- "Sí (85-92% casos)" --> F["Elegir escena de mayor score y más cercana al centro fenológico"]
    E -- "No (Nubosidad parcial)" --> G{"¿2-3 escenas suman >= 90% píxeles limpios?"}
    G -- "Sí" --> H["Compuesto Mediano Libre de Nubes (Pixel-wise Composite)"]
    G -- "No (Temporal lluvioso)" --> I["Fallback: Consultar Landsat 8/9 (MPC) o Generar RVI Radar Sentinel-1"]
    F --> J["HTTP Range Read Bandas B02,B03,B04,B05,B08,B8A,B11 + Cálculo Índices"]
    H --> J
    I --> J
    J --> K["Guardar COG Cuantizado + JSON Estadísticas en Cloudflare R2 y PostGIS"]
    K --> L["Disparar Alerta Email / WhatsApp con Sponsor Zonal"]
```

#### Reglas Exactas de Enmascaramiento con la Capa `SCL` (Sentinel-2 L2A)
Nunca se debe filtrar usando únicamente el metadato `eo:cloud_cover` del gránulo entero ($12.100\text{ km}^2$): una escena con 65 % de nubes regionales puede estar **100 % despejada sobre el campo de 400 ha del usuario**, y viceversa.
1. **Agrupación por Gránulo MGRS:** Primero se agrupan todos los lotes registrados que caen en el mismo código de grilla MGRS (ej. `20HNH`), para consultar el catálogo STAC una sola vez por celda de $110 \times 110\text{ km}$.
2. **Evaluación ultra-liviana de `SCL`:** Para cada escena candidata dentro de la ventana de 30 días, se lee únicamente la ventana de píxeles de la banda `SCL` sobre el polígono:
   - **Clases Válidas:** `4` (*Vegetation*), `5` (*Not-vegetated / Bare soil*), `6` (*Water*), `7` (*Unclassified* — aceptable con precaución).
   - **Clases Inválidas (Enmascarar a `NoData`):** `0` (*No Data*), `1` (*Saturated/Defective*), `2` (*Dark Area / Topographic Shadow*), `3` (*Cloud Shadows* — **crítico**, pues oscurece NIR/Red de forma asimétrica y destruye los índices), `8` (*Cloud Medium Prob*), `9` (*Cloud High Prob*), `10` (*Thin Cirrus*), `11` (*Snow/Ice*).
3. **Dilatación Morfológica de Seguridad:** Los bordes semitransparentes de nubes y sombras suelen escapar al clasificador Sen2Cor. Se aplica una dilatación morfológica (`scipy.ndimage.binary_dilation`) de **3 píxeles a 20 m (60 metros)** alrededor de cualquier píxel clase `3, 8, 9, 10`.
4. **Función de Puntaje (`SceneRank`):**
   $$\text{Score} = 0.75 \cdot \left(\frac{N_{\text{válidos}}}{N_{\text{totales\_polígono}}}\right) + 0.25 \cdot \left(1 - \frac{|t_{\text{escena}} - t_{\text{óptimo}}|}{15\text{ días}}\right)$$
   Si una escena supera el **95 % de píxeles limpios post-dilatación**, se selecciona inmediatamente. Si ninguna supera el 95 % debido a semanas nubladas (ej. eventos *El Niño*), el worker construye un **mosaico mediano por píxel** combinando los píxeles limpios de las escenas disponibles en esos 30 días, o recurre en cascada a **Landsat 8/9** (`QA_PIXEL`) y **Sentinel-1 SAR (`RVI`)** notificando claramente al usuario.

### 4.3 Optimización Extrema de Cómputo y Almacenamiento (Recorte Estricto al Polígono)

Aquí reside la **llave maestra económica** de toda la arquitectura:

- Un campo agropecuario típico de **500 hectáreas** ($5\text{ km}^2$) equivale a exactamente **$50.000\text{ píxeles}$ a resolución de $10\text{ m}$** ($100\text{ m}^2/\text{px}$). Incluido su *bounding box* rectangular y un margen visual de $200\text{ m}$ alrededor del alambrado para dar contexto, la matriz raster mide apenas **$\sim 265 \times 265\text{ píxeles}$** ($70.225\text{ píxeles}$).
- En lugar de guardar índices en punto flotante `Float32` (4 bytes/píxel sin compresión eficiente por entropía de mantisa), cuantizamos matemáticamente cada índice del rango $[-1.00, +1.00]$ a **`UInt8` ($1\text{ a }255$, reservando `0 = NoData`)** con paso de cuantización $\Delta = 0.00787$, o **`Int16` ($\times 10.000$, reservando `-32768 = NoData`)** con compresión sin pérdida `DEFLATE` / `ZSTD` + `PREDICTOR=2`:

| Activo Generado por Lote (500 ha) por Actualización | Formato Optimizado | Peso en Disco Promedio | Peso Anual por Lote (6 Cortes) | Peso Anual para 1.000 Usuarios (3.000 Lotes) |
| :--- | :--- | :---: | :---: | :---: |
| **RGB Color Real Mejorado** (3 bandas + máscara Alpha) | COG `UInt8` (DEFLATE / WebP interno) | ~95 KB | ~570 KB | ~1.71 GB |
| **Pack Multicanal de 4 Índices** (`NDVI`, `NDRE`, `NDMI`, `MSAVI2`) | COG 4 bandas `Int16` (`PREDICTOR=2`, `DEFLATE`) | ~280 KB | ~1.68 MB | ~5.04 GB |
| **Miniatura PNG pre-renderizada** (para Email / WhatsApp / Cards) | PNG indexado 256 colores | ~45 KB | ~270 KB | ~0.81 GB |
| **Estadísticas Zonales e Histograma** ($P_5, P_{25}, P_{50}, P_{75}, P_{95}$, % nubes) | Fila JSONB en PostgreSQL | ~2 KB | ~12 KB | ~36 MB (en DB) |
| **TOTAL POR LOTE (500 ha)** | **Arquitectura Cloud-Native** | **~420 KB / fecha** | **~2.52 MB / año** | **~7.56 GB / año total** |

> [!NOTE]
> **Impacto Financiero del Recorte COG:** Almacenar toda una campaña anual de **3.000 campos (1.500.000 hectáreas)** ocupa apenas **~7.6 GB** —¡entra dentro de los **10 GB mensuales gratuitos** del tier perpetuo de Cloudflare R2! Cinco años completos de historia acumulada para 1.000 productores (~38 GB) cuestan exactamente **\$0.42 USD/mes** en almacenamiento.

---

## 5. Arquitectura Tecnológica del Visor Web y Servidor de Mapas

El principio rector para un servicio gratuito sostenido por publicidad es **eliminar servidores siempre encendidos ociosos (*idle compute*) y anular costos por transferencia de datos (*egress*)**, trasladando el renderizado interactivo a la GPU del navegador/teléfono del usuario mediante WebGL.

```mermaid
flowchart TD
    subgraph Cliente["Frontend Web / PWA Mobile-First (Cloudflare Pages - Gratis)"]
        UI["Next.js / Astro + React / Svelte"]
        Map["MapLibre GL JS (WebGL) + Terra Draw"]
        Parser["Importador Client-Side: shpjs / togeojson (KML, KMZ, SHP, GeoJSON)"]
        COGClient["Renderizador WebGL de COGs / PNGs Georreferenciados + Rampa Dinámica"]
    end

    subgraph StorageCDN["Capa de Datos Estáticos y Mapas (Cero Egress)"]
        R2["Cloudflare R2 Bucket (COGs por Lote + Miniaturas + PMTiles Base)"]
        CDN["Cloudflare Edge Cache (Cache-Control: immutable)"]
    end

    subgraph Backend["Backend Transaccional y Auth"]
        Supa["Supabase / PostgreSQL 16 + PostGIS 3.4"]
        AdEngine["Motor Ad-Server Propio Liviano (Segmentación Geográfica + Fenológica)"]
    end

    subgraph Batch["Motor Satelital Asíncrono (Ejecución 6x/año + Nuevos Lotes)"]
        Worker["Worker Python (pystac-client + rasterio + numpy + scipy)"]
        STAC1["AWS Earth Search STAC (Sentinel-2 L2A COGs)"]
        STAC2["Microsoft Planetary Computer (Landsat 8/9 & Sentinel-1 RTC)"]
        Notify["Servicio de Alertas (Resend/SES Email + WhatsApp Cloud API)"]
    end

    UI --> Supa
    UI --> AdEngine
    AdEngine --> Supa
    Map --> CDN
    COGClient --> CDN
    CDN --> R2
    Supa -- "Webhook al crear lote / Cron Fenológico" --> Worker
    Worker -- "HTTP Range Requests" --> STAC1
    Worker -- "Fallback Nubes" --> STAC2
    Worker -- "PutObject COG + PNG" --> R2
    Worker -- "Guarda Métricas e Histograma" --> Supa
    Worker --> Notify
```

### 5.1 Frontend Web GIS: Comparativa y Selección del Visor

Los productores consultan el lote tanto desde la PC de la oficina como desde el teléfono Android/iPhone en la camioneta con señal 3G/4G intermitente:

| Librería Frontend | Renderizado | Peso Bundle (Gzip) | Dibujo e Importación Vectorial | Rendimiento Móvil y Rampas Dinámicas | Veredicto |
| :--- | :---: | :---: | :--- | :--- | :---: |
| **MapLibre GL JS** | **WebGL2 / GPU** | ~215 KB | Excelente con `terra-draw` o `@mapbox/mapbox-gl-draw` | **Superior:** mueve miles de polígonos a 60 fps, soporta terreno 3D y aplica paletas de color sobre valores de píxel en shaders WebGL. | **Recomendado (Ganador)** |
| **Leaflet** | DOM / HTML5 Canvas | ~42 KB | Muy maduro (`Leaflet.PM` / `Geoman`) | Limitado al rotar mapas, sin WebGL nativo para recolorear rasters en vivo sin plugins adicionales (`georaster-layer-for-leaflet`). | Alternativa ultra-simple |
| **OpenLayers** | Canvas 2D + WebGL | ~180–250 KB | Completo de fábrica, soporte nativo de proyecciones UTM | Muy potente (`ol/layer/WebGLTile` lee COGs nativamente), pero con curva de aprendizaje más verbosa y ecosistema UI menos ágil. | Muy sólido (2º puesto) |

- **Ingesta de Polígonos 100 % en el Navegador:** Con `shpjs` (para `.zip` de Shapefiles exportados de monitores de cosecha John Deere / FieldView) y `@tmcw/togeojson` (para `.kml` / `.kmz` de Google Earth), el navegador convierte cualquier archivo a `GeoJSON EPSG:4326`, valida topología con `@turf/turf` (auto-intersecciones, cálculo inmediato de área en hectáreas geodésicas y límite máximo permitido por cuenta gratuita, ej. $\le 5.000\text{ ha}$) y envía solo un JSON limpio de pocos kilobytes al backend.
- **Mapa Base sin Peajes de Google Maps:** Google Maps Platform cobra \$7 USD cada 1.000 cargas de mapa dinámico (lo que destruiría un modelo gratuito). En su lugar, usar **MapLibre GL JS** sobre teselas vectoriales abiertas servidas desde un archivo **PMTiles** regional en Cloudflare R2 (vía **Protomaps**, \$0 de licencia y \$0 de egress) combinado como fondo visual general con la capa base aérea gratuita de Esri World Imagery (respetando atribuciones) o mosaicos anuales sin nubes Sentinel-2 Cloudless.

### 5.2 Estrategia de Servido de Capas Raster: ¿TiTiler vs. Lectura Directa desde R2?

Existen dos arquitecturas para mostrar los lotes procesados; **la combinación híbrida de ambas es imbatible en costo**:

1. **Modo Directo *Serverless-Zero-Compute* (Para el 95 % de los lotes $\le 3.000\text{ ha}$):**
   - Dado que el COG recortado de un lote de 500 ha pesa apenas ~280 KB ($265 \times 265\text{ px}$), **no hace falta ningún servidor TiTiler encendido 24/7 cortando teselas XYZ (`{z}/{x}/{y}.png`) en cada zoom**.
   - El frontend descarga los ~280 KB directamente desde la CDN de Cloudflare R2 (cacheado en el borde más cercano al usuario, ej. Buenos Aires, Córdoba, São Paulo), lo decodifica en milisegundos con `geotiff.js` en un *Web Worker* del navegador y lo inyecta como `ImageSource` / textura WebGL en MapLibre.
   - **Ventaja extraordinaria:** Cuando el productor cambia entre escala absoluta y contraste interno ($P_5\text{--}P_{95}$), o mueve el cursor sobre el mapa para leer *"NDVI en este punto: 0.74"*, todo ocurre instantáneamente a 60 fps en su propio dispositivo **con 0 peticiones adicionales al servidor**.

2. **Modo TiTiler On-Demand (Solo para campos gigantes $> 5.000\text{ ha}$ o integraciones externas WMS/XYZ):**
   - Un contenedor liviano **TiTiler** (FastAPI + `rio-tiler` + GDAL) desplegado en un VPS económico (ej. Hetzner Cloud CX22/CAX11 por ~\$4.50 USD/mes) o Google Cloud Run (*scale-to-zero*) que lee los COGs de R2 solo cuando un lote supera los $2.048 \times 2.048\text{ píxeles}$.

### 5.3 Comparativa de Almacenamiento de Objetos y Base de Datos Espacial

| Proveedor Object Storage | Almacenamiento | Egress (Salida a Internet) | Operaciones Lectura / Escritura | Veredicto para Visor GIS Ad-Supported |
| :--- | :---: | :---: | :--- | :--- |
| **Cloudflare R2** | **\$0.015 / GB-mes** *(10 GB gratis)* | **\$0.00 / GB (Ilimitado)** | 10M lecturas Clase B y 1M escrituras Clase A **gratis/mes** | **Ganador Absoluto:** elimina el riesgo financiero de viralización o tráfico alto de mapas. |
| **Wasabi** | \$0.0069 / GB-mes *(mínimo \$6.99/mes = 1 TB)* | \$0.00 *solo si egress mensual $\le$ volumen almacenado* | Gratis | **No apto aquí:** almacenamos pocos GB (~10 GB) pero servimos muchos GB a miles de visitas; violaría la política de uso justo de Wasabi. |
| **AWS S3 Standard** | \$0.023 / GB-mes | **\$0.09 / GB** *(tras 100 GB gratis)* | \$0.0004 / 1.000 GET, \$0.005 / 1.000 PUT | Riesgoso al escalar tráfico público de imágenes sin CDN agresiva delante. |

- **Base de Datos Geoespacial (PostgreSQL + PostGIS):**
  - En etapa MVP/Crecimiento inicial (hasta ~10.000 lotes): **Supabase** (Plan Free en prototipo y Plan Pro \$25 USD/mes en producción). Incluye **PostGIS nativo**, autenticación sin fricción (Magic Links por email / OAuth Google / OTP telefónico) y *Row Level Security (RLS)* para garantizar que cada usuario acceda únicamente a sus polígonos.
  - Índices espaciales `CREATE INDEX idx_fields_geom ON fields USING GIST (geom);` permiten cruzar en `< 2 ms` qué anuncio publicitario corresponde exactamente al polígono que el productor está mirando (`ST_Intersects(ad_campaign.target_zone, field.geom)`).

---

## 6. Análisis Económico: Costos de Servidor vs. Ingresos por Publicidad (AgTech)

### 6.1 Unit Economics de Infraestructura (1.000 / 10.000 / 50.000 Productores Activos)

Asumimos un promedio realista de **3 lotes por usuario activo** ($1.500\text{ ha}$ totales por cuenta) y **6 corridas batch al año** más el procesamiento histórico inmediato (últimos 2 cortes) al dar de alta un nuevo lote:

| Componente de Infraestructura | 1.000 Usuarios (3.000 lotes) | 10.000 Usuarios (30.000 lotes) | 50.000 Usuarios (150.000 lotes) | Notas de Dimensionamiento |
| :--- | :---: | :---: | :---: | :--- |
| **Hosting Frontend + CDN** (Cloudflare Pages) | \$0.00 | \$0.00 | \$20.00 | Estático/Edge con caché inmutable en assets satelitales. |
| **Object Storage + Egress** (Cloudflare R2) | \$0.00 *(~8 GB < 10 GB free)* | \$1.20 *(~90 GB acum.)* | \$8.50 *(~550 GB + Ops Clase B)* | Cero cargo de ancho de banda saliente en todas las escalas. |
| **Base de Datos PostGIS + Auth** (Supabase / VPS PG) | \$25.00 *(Supabase Pro)* | \$45.00 *(Supabase Pro + Compute)* | \$120.00 *(Servidor dedicado / RDS)* | Geometrías vectoriales + métricas JSONB pesan muy poco (~50 MB cada 10k lotes). |
| **Workers Batch Satelital + API** (VPS Hetzner / Cloud Run) | \$6.50 *(1 VPS ARM 4GB RAM)* | \$24.00 *(Cluster workers spot/VPS)* | \$95.00 *(Workers paralelos en AWS `us-west-2`)* | En 50k usuarios conviene correr workers EC2 Spot en `us-west-2` (misma región que Earth Search S3 = lectura interna gratuita a 10 Gbps). |
| **Alertas Email Bimestrales + Clima** (Resend / AWS SES) | \$1.00 *(~12k emails/mes)* | \$12.00 *(~120k emails/mes)* | \$60.00 *(~600k emails/mes)* | AWS SES cuesta \$0.10 cada 1.000 correos enviados. |
| **Subtotal Infraestructura Base (Email)** | **\$32.50 USD / mes** | **\$82.20 USD / mes** | **\$303.50 USD / mes** | **Costo anual por productor activo: \$0.39 $\to$ \$0.07 USD/año.** |
| *Opcional:* **Alertas WhatsApp Oficial** (Meta Utility API, 1 msg cada 2 meses) | *+\$20.00 USD / mes* | *+\$200.00 USD / mes* | *+\$1.000.00 USD / mes* | En Argentina/LATAM un template *Utility* cuesta ~\$0.03–\$0.04 USD ($\times 500$ envíos/mes para 1k usuarios bimestrales). **Ideal financiarlo con un Sponsor exclusivo del mensaje.** |

### 6.2 Ecosistema de Monetización: Por Qué Falla AdSense y Cómo Gana el Ad-Server Directo AgTech

En el mercado publicitario digital existen dos mundos radicalmente distintos para este producto:

1. **Redes Programáticas Generalistas (Google AdSense / Ad Exchange):**
   - Pagan por volumen bruto de impresiones de banners (`CPM` en LATAM entre **\$0.80 y \$2.80 USD**; en EE. UU./Europa entre \$4 y \$10 USD).
   - Un visor de mapas tiene **pocas recargas de página** (es una *Single Page Application* donde el usuario pasa 4 minutos mirando su campo en una sola pantalla) y **no puede taparse de banners intrusivos** sin arruinar la experiencia sobre el mapa.
   - Si 1.000 productores ingresan 2 veces al mes y ven 3 impresiones por sesión ($6.000$ impresiones mensuales totales), AdSense liquida **entre \$6 y \$17 USD al mes**. Ni siquiera con 10.000 productores activos AdSense permite vivir del proyecto.

2. **Publicidad Directa y Contextual B2B de Nicho AgTech (*First-Party Geo-Contextual Ads*):**
   - Para un semillero (DonMario, Bayer/Dekalb, Corteva/Pioneer, Nidera), agroquímica (Syngenta, UPL, Atanor), aseguradora de granizo (Sancor Seguros, La Segunda), concesionario oficial de maquinaria (John Deere, Case IH, Pla) o acopio/corredora de granos regional, **alcanzar al decisor dueño o productor de 500 ha en un partido específico en el momento exacto del ciclo agrícola tiene un valor comercial altísimo** (una sola compra de bolsa de semilla de maíz o seguro multirriesgo para 200 ha supera los \$15.000–\$40.000 USD de facturación para el anunciante).
   - La plataforma posee **4 llaves de segmentación ética *First-Party*** que Meta Ads y Google Ads **no tienen**:
     1. **Geografía exacta del establecimiento** (Departamento / Partido / Radio de cobertura del concesionario o agronomía local).
     2. **Escala productiva real** (segmentar productores de $> 300\text{ ha}$ vs. chacras intensivas de $20\text{ ha}$).
     3. **Momento fenológico actual** (ventana de barbecho, siembra, fertilización o cosecha).
     4. **Estado espectral detectado en el lote** (disparador contextual automático sin exponer datos privados a terceros).

#### Formatos Publicitarios Nativos de Alta Conversión para el Visor
- **Formato A — Patrocinio Territorial Exclusivo (*"Zonal Map Sponsor"*):** Un único distribuidor de insumos, acopio o concesionario patrocina todos los lotes ubicados dentro de su radio comercial (ej. radio de $80\text{ km}$ alrededor de Río Cuarto, Pergamino, Tandil o Soriano) con logo fijo en el encabezado lateral del visor y en el pie de exportación PDF. Tarifa plana accesible para una agronomía o empresa regional: **\$250 a \$600 USD/mes por nodo zonal**.
- **Formato B — Tarjeta de Recomendación Contextual (*In-Panel Action Card*):** Debajo del histograma del índice, una tarjeta limpia contextualizada al dato agronómico:
  - *Si `Ventana == Barbecho` y `%_pixeles_NDVI_mayor_025 > 10%`:* Mostrar pauta de herbicidas pre-emergentes o contratistas de pulverización selectiva zonal.
  - *Si `Ventana == Implantación/Floración`:* Mostrar pauta de seguro contra granizo/vientos ("Cotizá en 1 clic el seguro para las **342 ha** de este lote" — pasando el área ya calculada al formulario del cotizador, generando un **Lead Calificado / CPL valuado entre \$15 y \$45 USD**).
- **Formato C — Auspicio de la Alerta Bimestral (Email + WhatsApp):** *"🛰️ Nueva imagen satelital sin nubes de **Lote El Molino** presentada por **[Marca Semillero / Banco Agro]**"*. Tasa de apertura superior al 65 %; financia con creces el costo de WhatsApp y deja margen neto.

### 6.3 Proyección Financiera Comparativa (Escenarios Mensuales en USD)

Supuesto de tráfico con estrategias de retención activas (ver 6.4): **3 sesiones/usuario/mes** (36 visitas/año combinando las 6 alertas satelitales + consultas de lluvia/clima en el lote) y **4 impresiones publicitarias nativas por sesión** ($12\text{ impresiones/usuario/mes}$).

| Métrica Económica Mensual | Escenario Inicial: **1.000 Productores** (~1.5M ha) | Escenario Tracción: **5.000 Productores** (~7.5M ha) | Escenario Escala Regional: **25.000 Productores** (~37.5M ha) |
| :--- | :---: | :---: | :---: |
| **Impresiones Mensuales Totales** | 12.000 imp/mes | 60.000 imp/mes | 300.000 imp/mes |
| **Costo Total Infraestructura (c/ Email + WhatsApp)** | **\$52.50 USD** | **\$175.00 USD** | **\$780.00 USD** |
| **Opción 1: Ingreso 100 % Google AdSense** *(CPM \$2.00)* | \$24.00 USD *(Pérdida: -\$28.50)* | \$120.00 USD *(Pérdida: -\$55.00)* | \$600.00 USD *(Pérdida: -\$180.00)* |
| **Opción 2: Modelo Híbrido AgTech Directo** <br> *(Sponsors Zonales + CPM Directo \$35 + CPL Seguros/Insumos)* | 3 Sponsors Zonales (\$300 c/u) + 15 Leads (\$20 c/u) = **\$1.200 USD** | 12 Sponsors Zonales (\$400 c/u) + Campaña Nacional (\$1.500) + 60 Leads = **\$7.500 USD** | Red Nacional de 40 Nodos + Marcas Corporativas (Semillas/Bancos) + Leads = **\$32.000+ USD** |
| **Margen Bruto sobre Infraestructura (Opción 2)** | **+\$1.147 USD / mes (95.6 %)** | **+\$7.325 USD / mes (97.7 %)** | **+\$31.220 USD / mes (97.6 %)** |

> [!IMPORTANT]
> **Punto de Equilibrio (*Break-Even*):** El costo de nube es tan bajo que **con 1 solo anunciante local pagando \$100 USD/mes se cubren los servidores de 1.500 productores activos**. El verdadero costo del negocio no es AWS/Cloudflare, sino el **tiempo de desarrollo/mantenimiento y la gestión comercial B2B** para cerrar acuerdos con agronomías, aseguradoras y marcas de insumos. Por eso es vital acumular primero los primeros **500 a 1.000 campos registrados** (masa crítica de hectáreas demostrables en un mapa de calor comercial) antes de salir a vender patrocinios.

### 6.4 Estrategias de Retención: Cómo Multiplicar Visitas entre las 6 Imágenes Anuales

Si el usuario solo entra cada 60 días, olvida la marca y genera pocas impresiones. Para convertir un visor bimestral en una **herramienta de consulta quincenal/semanal sin gastar un centavo extra en satélites**:

1. **Pluviómetro Virtual y Ventana de Pulverización en el Polígono (Costo \$0 vía API Open-Meteo):**
   - Usando las coordenadas del centroide de cada lote, mostrar gratis en el mismo panel: **milímetros de lluvia caída estimada de los últimos 7 y 30 días**, pronóstico a 7 días, ráfagas de viento, humedad relativa y **Semáforo Delta-T de Pulverización hora por hora** para las próximas 48 horas. El productor y el dueño del campo lejano entrarán después de cada tormenta a ver cuánto llovió en su lote.
2. **Notificación "Antes vs. Ahora" con Magic Link Directo (Cero Login Fricción):**
   - Cuando el pipeline genera uno de los 6 cortes anuales, el correo o mensaje de WhatsApp muestra un GIF o imagen dividida (*Split-Screen*) comparando cómo estaba el lote hace 60 días vs. hoy, con un botón que abre directamente el visor en su lote mediante un token firmado de solo lectura (*sin pedir usuario ni contraseña*).
3. **Comparador Interanual ("¿Cómo estaba este lote en esta misma fecha el año pasado?"):**
   - Al dar de alta un lote por primera vez, un *job* inicial procesa automáticamente **sin cargo las 6 ventanas de la campaña anterior** (tarda ~12 segundos y ocupa 2.5 MB). Eso genera un **Efecto *Wow* instantáneo en el minuto 1** (el usuario no tiene que esperar 2 meses para ver valor: ya recibe la radiografía completa del último año de su campo!) y crea retención histórica a largo plazo.
4. **Reporte PDF de 1 Clic para Arrendadores / Socios:**
   - Botón *"Descargar Informe de Estado del Campo (PDF)"* listo para reenviar por WhatsApp al dueño de la tierra, socio o banco, llevando impreso el banner del Sponsor Zonal (viralidad orgánica B2B gratuita: cada PDF compartido trae nuevos dueños de campos a registrar sus lotes).

---

## 7. Ruta Crítica y Recomendaciones para un Producto Mínimo Viable (MVP)

### 7.1 Alcance Estricto del MVP (Qué Construir y Qué Descartar al Inicio)

- **SÍ incluir en el MVP (Día 1):**
  - Registro ultra-rápido (Google / Email Magic Link + teléfono WhatsApp opcional).
  - Dibujo de polígono sobre imagen aérea base e importación `KML / KMZ / Shapefile / GeoJSON` con límite gratuito de **hasta 2.500 ha por usuario** (evita abuso por megaconsultoras y habilita un futuro tier comercial para asesores si se desea).
  - **Sentinel-2 L2A vía Earth Search (AWS)** con 4 capas claras: *Vista Real (RGB)*, *Vigor y Malezas (NDVI)*, *Implantación (MSAVI2)* y *Nutrición/Agua (NDRE + NDMI)*, con interruptor de contraste interno ($P_5\text{--}P_{95}$).
  - *Backfill* instantáneo al crear el lote: generar en el acto las **últimas 6 ventanas históricas** para entregar valor inmediato desde la primera visita.
  - Panel meteorológico básico por lote (Open-Meteo) + espacios limpios preparados para **Sponsor Zonal** y **Tarjeta Contextual**.
- **NO incluir en el MVP (Postergar a Fase 2/3):**
  - Procesamiento SAR Sentinel-1 automatizado (en el MVP, si una ventana de 30 días está 100 % nublada en Sentinel-2, usar *fallback* simple a Landsat 8/9 y extender la ventana +10 días; integrar radar recién al validar tracción en zonas muy nubosas).
  - Prescripciones de siembra/fertilización variable exportables en `.shp` para monitores de maquinaria (eso complejiza el soporte agronómico; mantener el foco en diagnóstico visual claro).
  - Apps nativas iOS/Android en tiendas (una **PWA instalable** desde el navegador móvil ahorra meses de desarrollo y comisiones de tiendas).

### 7.2 Hoja de Ruta de Ejecución en 3 Fases (6 Meses)

| Fase | Horizonte | Hitos Técnicos y de Producto | Hitos Comerciales y Métricas Objetivo |
| :--- | :---: | :--- | :--- |
| **Fase 1: Motor & MVP Funcional** | **Meses 1–2** | Setup Supabase + PostGIS + Cloudflare R2; Worker Python STAC $\to$ COG (`SCL` masking + backfill de 6 cortes en `< 15 s`); Visor MapLibre GL JS con comparador *Swipe* (cortina Antes/Después) y clima Open-Meteo. | Validación técnica con 20 campos reales de conocidos; costo cloud `< $10 USD/mes`; precisión geométrica y radiométrica verificada. |
| **Fase 2: Lanzamiento Hiper-Local (Estrategia "Mancha de Aceite")** | **Meses 3–4** | En vez de lanzar disperso en todo un país, **concentrar la adquisición en 2 o 3 partidos/departamentos agrícolas contiguos** (ej. pauta en grupos rurales locales, radios agro y WhatsApp). Activar alertas automáticas de nueva imagen. | Alcanzar **200 a 400 productores concentrados en una misma cuenca agrícola (~150.000–300.000 ha mapeadas)** para salir a vender los **primeros 3 Sponsors Zonales** con densidad territorial real. |
| **Fase 3: Ad-Server Contextual y Escala Regional** | **Meses 5–6** | Incorporar reglas de anuncios contextuales por estadio/índice, reporte PDF patrocinado descargable, *fallback* Landsat/Sentinel-1 y métricas de clics/leads auditables para anunciantes. | Superar **1.000–2.500 usuarios activos**, facturación recurrente B2B `> $1.500–$3.000 USD/mes` y réplica del modelo comercial a nuevas zonas agrícolas mediante acuerdos con cooperativas y cámaras rurales. |

### 7.3 Salvaguardas Legales y de Confianza con el Productor
El productor agropecuario es altamente celoso de la privacidad de sus lotes (temor a organismos fiscales o filtración de rindes a competidores/arrendadores). Para garantizar adopción masiva:
1. **Compromiso explícito de Privacidad Geoespacial en el Onboarding:** Aclarar en lenguaje llano que **ningún anunciante ni tercero puede ver el polígono ni los mapas del productor**; la publicidad se asigna de manera automatizada y anónima dentro de la plataforma según región y época del año (igual que el pronóstico del tiempo).
2. **Atribución Legal de Datos Abiertos:** Incluir en el pie del mapa y reportes PDF las leyendas obligatorias exigidas por licencia: *"Contiene datos modificados de Copernicus Sentinel [Año]"* y *"Landsat courtesy of the U.S. Geological Survey"*, cumpliendo al 100 % los términos legales para explotación comercial derivada sin costo.
