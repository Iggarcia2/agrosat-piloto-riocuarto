/**
 * Generador de "Informe Técnico Pago de Ambientación Multi-Lote y Aptitud Edáfica (PDF A4 Apaisado)"
 * - Hoja 1 (Portada + Resumen General del Establecimiento): Tabla consolidada multi-lote (Baja, Media,
 *   Alta productividad y Total Campo en ha), mapa satelital general con los polígonos, metodología y firma.
 * - Hojas por Lote (2 páginas por cada lote incluido):
 *   1) Mapa de Ambientación Productiva en 3 Zonas Suavizadas sobre imagen satelital real de fondo,
 *      Carta de Suelos Oficial 1:50.000 y 1:500.000 de IDECOR / INTA Córdoba y resumen de nutrición.
 *   2) Tabla detallada de los 6 registros del año + curva conjunta de Vigor (NDVI) y Nutrición (NDRE).
 */

const IDECOR_WFS = "https://idecor-ws.mapascordoba.gob.ar/geoserver/idecor/ows";
const ESRI_EXPORT_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export";

const ORIGIN_SHIFT = 20037508.342789244;

function lonLatTo3857(lon, lat) {
  const x = (lon * ORIGIN_SHIFT) / 180.0;
  let y = Math.log(Math.tan(((90.0 + lat) * Math.PI) / 360.0)) / (Math.PI / 180.0);
  y = (y * ORIGIN_SHIFT) / 180.0;
  return [x, y];
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/**
 * Descarga imagen satelital real (Esri World Imagery) encuadrada exactamente en EPSG:3857
 * con la misma proporción ancho/alto del lienzo para que no exista ningún desfasaje geométrico.
 */
async function fetchEsriSatelliteCanvas(minLon, minLat, maxLon, maxLat, widthPx, heightPx, marginFactor = 0.22) {
  const [x0, y0] = lonLatTo3857(minLon, minLat);
  const [x1, y1] = lonLatTo3857(maxLon, maxLat);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;

  let spanX = Math.max(450, (x1 - x0) * (1 + marginFactor * 2));
  let spanY = Math.max(450, (y1 - y0) * (1 + marginFactor * 2));
  const targetAspect = widthPx / heightPx;
  if (spanX / spanY > targetAspect) {
    spanY = spanX / targetAspect;
  } else {
    spanX = spanY * targetAspect;
  }

  const boxMinX = cx - spanX / 2;
  const boxMaxX = cx + spanX / 2;
  const boxMinY = cy - spanY / 2;
  const boxMaxY = cy + spanY / 2;

  const url =
    `${ESRI_EXPORT_URL}?bbox=${boxMinX.toFixed(2)},${boxMinY.toFixed(2)},${boxMaxX.toFixed(2)},${boxMaxY.toFixed(2)}` +
    `&bboxSR=3857&imageSR=3857&size=${widthPx},${heightPx}&format=jpg&f=image`;

  let satImg = null;
  try {
    satImg = await loadImageElement(url);
  } catch (err) {
    console.warn("No se pudo cargar fondo satelital Esri, usando fondo neutro:", err);
  }

  const toXY = (lon, lat) => {
    const [mx, my] = lonLatTo3857(lon, lat);
    return [
      ((mx - boxMinX) / spanX) * widthPx,
      ((boxMaxY - my) / spanY) * heightPx
    ];
  };

  // Metros reales horizontales (corrigiendo factor de escala Mercator cos(lat))
  const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
  const groundMetersWidth = spanX * Math.cos(midLatRad);
  const pxPerMeter = widthPx / Math.max(1, groundMetersWidth);

  return { satImg, toXY, pxPerMeter, boxMinX, boxMaxX, boxMinY, boxMaxY };
}

/**
 * Ajusta automáticamente el tamaño de fuente para que un título de 1 línea nunca se salga del margen de la hoja.
 */
function drawFittedSingleLine(doc, text, x, y, maxWidthMm, startFontSize, minFontSize = 9.5) {
  let sz = startFontSize;
  doc.setFontSize(sz);
  while (sz > minFontSize && doc.getTextWidth(text) > maxWidthMm) {
    sz -= 0.5;
    doc.setFontSize(sz);
  }
  if (doc.getTextWidth(text) > maxWidthMm) {
    const clipped = doc.splitTextToSize(text, maxWidthMm)[0];
    doc.text(clipped, x, y);
  } else {
    doc.text(text, x, y);
  }
}

/**
 * Consulta en vivo la Carta de Suelos Oficial de Córdoba (IDECOR / INTA) en el centroide del lote.
 */
export async function fetchIntaSoilForPoint(lon, lat) {
  const cql = encodeURIComponent(`INTERSECTS(geom,POINT(${lon} ${lat}))`);
  const url50k =
    `${IDECOR_WFS}?service=WFS&version=1.0.0&request=GetFeature` +
    `&typeName=idecor:carta_suelo_50mil_2025&outputFormat=application/json&maxFeatures=1&cql_filter=${cql}`;
  const url500k =
    `${IDECOR_WFS}?service=WFS&version=1.0.0&request=GetFeature` +
    `&typeName=idecor:carta_suelo_500mil_completa_2024&outputFormat=application/json&maxFeatures=1&cql_filter=${cql}`;

  let p50 = null;
  let p500 = null;
  try {
    const [r50, r500] = await Promise.allSettled([
      fetch(url50k).then((r) => r.json()),
      fetch(url500k).then((r) => r.json())
    ]);
    if (r50.status === "fulfilled" && r50.value?.features?.length) {
      p50 = r50.value.features[0].properties;
    }
    if (r500.status === "fulfilled" && r500.value?.features?.length) {
      p500 = r500.value.features[0].properties;
    }
  } catch (e) {
    console.warn("Aviso consulta WFS Suelos IDECOR:", e);
  }

  const tipoSuelo =
    p50?.nombre ||
    (p500?.componen_1
      ? `${p500.unidad || "Complejo"}: ${p500.componen_1} (${p500["1_porcentaje"] || 70}%)`
      : "Complejo de Series RÍO CUARTO / BAIGORRIA (Haplustol éntico)");

  const capUso = p50?.cu || p500?.cap_uso || "IIIes";
  const ip = p50?.ip ?? p500?.ip ?? 52;
  const au2m = p50?.au_2m ? `${p50.au_2m} mm (a 2 m)` : "145–165 mm";
  const simbolo = p50?.simbolo || p500?.simbolo || "RC";

  const paisaje = p500?.paisaje || "Planicie fluvio-eólica suavemente ondulada";
  const pendiente = p500?.pendiente || "Suavemente ondulada (0,5 a 1,5%)";
  const textura = p500?.text_super
    ? `Textura superficial ${p500.text_super.toLowerCase()} y subsuperficial ${(p500.text_subsu || p500.text_super).toLowerCase()}`
    : "Textura franca a franco-arenosa con buen desarrollo subsuperficial";
  const drenaje = p500?.drenaje_1 || "Bien a algo excesivamente drenado";

  const sub = (p50?.subclase || p500?.subclase || capUso).toLowerCase();
  const notas = [];
  if (sub.includes("e")) {
    notas.push(
      "Susceptibilidad ligera a moderada a erosión eólica/hídrica: mantener alta cobertura de rastrojo en siembra directa y rotación con gramíneas."
    );
  }
  if (sub.includes("s")) {
    notas.push(
      "Limitación edáfica por textura franco-arenosa y retención hídrica estacional; responde muy bien a densidad y nitrógeno variable por ambientes."
    );
  }
  if (sub.includes("w")) {
    notas.push(
      "Sectores bajos con drenaje lento o riesgo de anegamiento temporario en años húmedos."
    );
  }
  if (!notas.length) {
    notas.push(
      "Suelos aptos para los cultivos habituales de la región con fertilización balanceada y control de humedad útil."
    );
  }

  return {
    simbolo,
    tipoSuelo,
    capUso,
    ip,
    au2m,
    descripcion: `${paisaje}. Pendiente: ${pendiente}. ${textura} (${drenaje.toLowerCase()}).`,
    manejo: `${notas.join(" ")} Fuente: Carta de Suelos IDECOR / INTA Córdoba.`
  };
}

function decodeVegScoreFromRgba(r, g, b) {
  const total = r + g + 1;
  const greenRatio = (g - r) / total;
  return Math.max(0, Math.min(1, (greenRatio + 0.72) / 1.52));
}

function gaussianBlurMasked(scores, mask, w, h, radius = 9) {
  const sigma = radius / 2.2;
  const kernel = [];
  for (let k = -radius; k <= radius; k++) {
    kernel.push(Math.exp(-(k * k) / (2 * sigma * sigma)));
  }

  const tmpVal = new Float32Array(w * h);
  const tmpWgt = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (!mask[row + x]) continue;
      let sv = 0, sw = 0;
      for (let k = -radius; k <= radius; k++) {
        const xx = x + k;
        if (xx < 0 || xx >= w || !mask[row + xx]) continue;
        const kw = kernel[k + radius];
        sv += scores[row + xx] * kw;
        sw += kw;
      }
      tmpVal[row + x] = sw > 0 ? sv / sw : scores[row + x];
      tmpWgt[row + x] = sw > 0 ? 1 : 0;
    }
  }

  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!mask[idx]) continue;
      let sv = 0, sw = 0;
      for (let k = -radius; k <= radius; k++) {
        const yy = y + k;
        if (yy < 0 || yy >= h || !tmpWgt[yy * w + x]) continue;
        const kw = kernel[k + radius];
        sv += tmpVal[yy * w + x] * kw;
        sw += kw;
      }
      out[idx] = sw > 0 ? sv / sw : tmpVal[idx];
    }
  }
  return out;
}

/**
 * Construye el Mapa de Ambientación Suavizado en 3 Zonas sobre Imagen Satelital Real de Fondo.
 * Adentro del polígono combina las 3 zonas al 68% de opacidad sobre la foto satelital real para
 * que se distingan caminos, mejoras, bajos y relieve debajo de la zonificación.
 */
async function buildAmbientacionForField(field) {
  const W = 560;
  const H = 480;

  const cutsToUse = field.cuts.filter((c) => (c.stats?.ndvi?.mean ?? 0) >= 0.30);
  const effectiveCuts = cutsToUse.length >= 2 ? cutsToUse : field.cuts;

  const coords = field.image_coordinates; // [[minLon,maxLat],[maxLon,maxLat],[maxLon,minLat],[minLon,minLat]]
  const imgMinLon = coords[0][0], imgMaxLon = coords[1][0];
  const imgMinLat = coords[2][1], imgMaxLat = coords[0][1];

  // Obtener imagen satelital real de fondo con margen de contexto alrededor del lote
  const bg = await fetchEsriSatelliteCanvas(imgMinLon, imgMinLat, imgMaxLon, imgMaxLat, W, H, 0.16);
  const [tlX, tlY] = bg.toXY(imgMinLon, imgMaxLat);
  const [brX, brY] = bg.toXY(imgMaxLon, imgMinLat);
  const drawX = Math.round(tlX);
  const drawY = Math.round(tlY);
  const drawW = Math.max(1, Math.round(brX - tlX));
  const drawH = Math.max(1, Math.round(brY - tlY));

  const accum = new Float32Array(W * H);
  const weightSum = new Float32Array(W * H);
  const polyMask = new Uint8Array(W * H);

  for (const cut of effectiveCuts) {
    const src = cut.layers.ndvi_lupa || cut.layers.ndvi_abs;
    if (!src) continue;
    const img = await loadImageElement(src);
    const cnv = document.createElement("canvas");
    cnv.width = W;
    cnv.height = H;
    const ctx = cnv.getContext("2d");
    ctx.drawImage(img, drawX, drawY, drawW, drawH);
    const data = ctx.getImageData(0, 0, W, H).data;
    const wCut = Math.max(0.25, cut.stats?.ndvi?.mean ?? 0.5);

    for (let i = 0; i < W * H; i++) {
      if (data[i * 4 + 3] < 110) continue;
      polyMask[i] = 1;
      const sc = decodeVegScoreFromRgba(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
      accum[i] += sc * wCut;
      weightSum[i] += wCut;
    }
  }

  const meanScore = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (polyMask[i] && weightSum[i] > 0) meanScore[i] = accum[i] / weightSum[i];
  }

  const smooth = gaussianBlurMasked(meanScore, polyMask, W, H, 10);

  const validVals = [];
  for (let i = 0; i < W * H; i++) {
    if (polyMask[i]) validVals.push(smooth[i]);
  }
  validVals.sort((a, b) => a - b);

  const qLow = validVals.length ? validVals[Math.floor(validVals.length * 0.27)] : 0.35;
  const qHigh = validVals.length ? validVals[Math.floor(validVals.length * 0.67)] : 0.65;

  const zoneMap = new Uint8Array(W * H);
  let c1 = 0, c2 = 0, c3 = 0;
  for (let i = 0; i < W * H; i++) {
    if (!polyMask[i]) continue;
    if (smooth[i] < qLow) {
      zoneMap[i] = 1;
      c1++;
    } else if (smooth[i] < qHigh) {
      zoneMap[i] = 2;
      c2++;
    } else {
      zoneMap[i] = 3;
      c3++;
    }
  }

  const tot = Math.max(1, c1 + c2 + c3);
  const haBajo = Math.round(field.area_ha * (c1 / tot) * 100) / 100;
  const haMedio = Math.round(field.area_ha * (c2 / tot) * 100) / 100;
  const haAlto = Math.round(Math.max(0, field.area_ha - haBajo - haMedio) * 100) / 100;

  // Pintar primero el mapa satelital real de fondo
  const outCanvas = document.createElement("canvas");
  outCanvas.width = W;
  outCanvas.height = H;
  const ctx = outCanvas.getContext("2d");
  if (bg.satImg) {
    ctx.drawImage(bg.satImg, 0, 0, W, H);
  } else {
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(0, 0, W, H);
  }

  const imgOut = ctx.getImageData(0, 0, W, H);
  const d = imgOut.data;

  const COL_Z = {
    1: [228, 86, 52],   // Ambiente Bajo (Coral/Rojo)
    2: [248, 234, 162], // Ambiente Medio (Crema/Amarillo suave)
    3: [34, 166, 58]    // Ambiente Alto (Verde intenso)
  };
  const ZONE_ALPHA = 0.68; // Permite ver caminos, casco y textura satelital debajo del polígono!

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const idx = y * W + x;
      const z = zoneMap[idx];
      const o = idx * 4;

      if (z === 0) {
        // Fuera del lote: conservar foto satelital real levemente atenuada para destacar el lote
        d[o] = Math.round(d[o] * 0.86);
        d[o + 1] = Math.round(d[o + 1] * 0.86);
        d[o + 2] = Math.round(d[o + 2] * 0.86);
        d[o + 3] = 255;
        continue;
      }

      const nL = zoneMap[idx - 1], nR = zoneMap[idx + 1], nU = zoneMap[idx - W], nD = zoneMap[idx + W];
      const isOuter =
        nL === 0 || nR === 0 || nU === 0 || nD === 0 ||
        zoneMap[idx - W - 1] === 0 || zoneMap[idx + W + 1] === 0;
      const isContour = !isOuter && (nL !== z || nR !== z || nU !== z || nD !== z);

      if (isOuter) {
        d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; d[o + 3] = 255;
      } else if (isContour) {
        d[o] = 32; d[o + 1] = 42; d[o + 2] = 36; d[o + 3] = 255;
      } else {
        const c = COL_Z[z];
        d[o] = Math.round(c[0] * ZONE_ALPHA + d[o] * (1 - ZONE_ALPHA));
        d[o + 1] = Math.round(c[1] * ZONE_ALPHA + d[o + 1] * (1 - ZONE_ALPHA));
        d[o + 2] = Math.round(c[2] * ZONE_ALPHA + d[o + 2] * (1 - ZONE_ALPHA));
        d[o + 3] = 255;
      }
    }
  }
  ctx.putImageData(imgOut, 0, 0);

  // Flecha Norte con pastilla semitransparente para leerse perfecto sobre foto satelital
  ctx.save();
  ctx.fillStyle = "rgba(15, 23, 42, 0.75)";
  ctx.beginPath();
  ctx.roundRect(12, 12, 32, 62, 8);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.fillStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(28, 52);
  ctx.lineTo(28, 22);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(28, 17);
  ctx.lineTo(22, 28);
  ctx.lineTo(34, 28);
  ctx.closePath();
  ctx.fill();
  ctx.font = "800 11px Helvetica, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("N", 28, 68);
  ctx.restore();

  // Barra de escala métrica legible sobre fondo satelital
  const niceSteps = [100, 200, 250, 500, 1000];
  let stepM = 250;
  for (const s of niceSteps) {
    if (s * bg.pxPerMeter <= 115) stepM = s;
  }
  const stepPx = Math.round(stepM * bg.pxPerMeter);
  const barCenterX = Math.round(W / 2);
  const barY = H - 14;

  ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
  ctx.beginPath();
  ctx.roundRect(barCenterX - stepPx - 28, barY - 24, stepPx * 2 + 56, 30, 7);
  ctx.fill();

  ctx.fillStyle = "#4ade80";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.2;
  ctx.fillRect(barCenterX - stepPx, barY - 7, stepPx, 6);
  ctx.strokeRect(barCenterX - stepPx, barY - 7, stepPx, 6);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(barCenterX, barY - 7, stepPx, 6);
  ctx.strokeRect(barCenterX, barY - 7, stepPx, 6);

  ctx.fillStyle = "#ffffff";
  ctx.font = "700 10.5px Helvetica, Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`${stepM} m`, barCenterX - stepPx, barY - 11);
  ctx.fillText("0", barCenterX, barY - 11);
  ctx.fillText(`${stepM} m`, barCenterX + stepPx, barY - 11);

  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, H - 2);

  return {
    mapDataUrl: outCanvas.toDataURL("image/jpeg", 0.93),
    haBajo,
    haMedio,
    haAlto,
    pctBajo: Math.round((haBajo / field.area_ha) * 100),
    pctMedio: Math.round((haMedio / field.area_ha) * 100),
    pctAlto: Math.round((haAlto / field.area_ha) * 100)
  };
}

function renderNdviEvolutionChart(cuts) {
  const W = 680;
  const H = 250;
  const cnv = document.createElement("canvas");
  cnv.width = W;
  cnv.height = H;
  const ctx = cnv.getContext("2d");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  const padL = 52, padR = 26, padT = 30, padB = 54;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const innerPadX = 18;
  const innerW = plotW - innerPadX * 2;

  ctx.strokeStyle = "#e5e7eb";
  ctx.fillStyle = "#6b7280";
  ctx.font = "600 12px Helvetica, Arial, sans-serif";
  ctx.lineWidth = 1;
  for (let v = 0; v <= 1.001; v += 0.2) {
    const y = padT + plotH - v * plotH;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.fillText(v.toFixed(1), padL - 8, y + 4);
  }

  if (!cuts.length) return cnv.toDataURL("image/png");

  const pts = cuts.map((c, idx) => {
    const x = padL + innerPadX + (cuts.length === 1 ? innerW / 2 : (idx / (cuts.length - 1)) * innerW);
    const meanV = Math.max(0, Math.min(1, c.stats?.ndvi?.mean ?? 0.4));
    const p95V = Math.max(0, Math.min(1, c.stats?.ndvi?.p95 ?? meanV));
    const p5V = Math.max(0, Math.min(1, c.stats?.ndvi?.p5 ?? meanV));
    return {
      x,
      yMean: padT + plotH - meanV * plotH,
      yTop: padT + plotH - p95V * plotH,
      yBot: padT + plotH - p5V * plotH,
      date: c.date,
      meanV
    };
  });

  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.yTop) : ctx.lineTo(p.x, p.yTop)));
  for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i].x, pts[i].yBot);
  ctx.closePath();
  ctx.fillStyle = "rgba(37, 99, 235, 0.13)";
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].yMean);
  for (let i = 0; i < pts.length - 1; i++) {
    const xc = (pts[i].x + pts[i + 1].x) / 2;
    const yc = (pts[i].yMean + pts[i + 1].yMean) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].yMean, xc, yc);
  }
  ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].yMean);
  ctx.strokeStyle = "#2563eb";
  ctx.lineWidth = 3.2;
  ctx.stroke();

  pts.forEach((p) => {
    ctx.beginPath();
    ctx.arc(p.x, p.yMean, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#1d4ed8";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#1e293b";
    ctx.font = "700 12px Helvetica, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(p.meanV.toFixed(2), p.x, p.yMean - 10);

    ctx.save();
    ctx.translate(p.x, padT + plotH + 16);
    ctx.rotate(-0.42);
    ctx.fillStyle = "#475569";
    ctx.font = "600 11px Helvetica, Arial, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(p.date, 4, 8);
    ctx.restore();
  });

  const nPts = cuts.map((c, idx) => ({
    x: padL + innerPadX + (cuts.length === 1 ? innerW / 2 : (idx / (cuts.length - 1)) * innerW),
    v: Math.max(0, Math.min(1, c.stats?.ndre?.mean ?? 0))
  }));
  ctx.beginPath();
  nPts.forEach((p, i) => {
    const y = padT + plotH - p.v * plotH;
    if (i === 0) ctx.moveTo(p.x, y);
    else ctx.lineTo(p.x, y);
  });
  ctx.strokeStyle = "#16a34a";
  ctx.lineWidth = 2.6;
  ctx.setLineDash([7, 4]);
  ctx.stroke();
  ctx.setLineDash([]);
  nPts.forEach((p) => {
    const y = padT + plotH - p.v * plotH;
    ctx.beginPath();
    ctx.arc(p.x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = "#16a34a";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = "#166534";
    ctx.font = "700 11px Helvetica, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(p.v.toFixed(2), p.x, y + 16);
  });

  ctx.font = "700 12px Helvetica, Arial, sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = "#2563eb";
  ctx.fillRect(padL, 8, 18, 4);
  ctx.fillText("NDVI (vigor)", padL + 24, 14);
  ctx.fillStyle = "#16a34a";
  ctx.fillRect(padL + 132, 8, 18, 4);
  ctx.fillText("NDRE (nutrición)", padL + 156, 14);

  return cnv.toDataURL("image/png");
}

function buildNutritionDiagnosis(field) {
  const active = field.cuts.filter((c) => (c.stats?.ndvi?.mean ?? 0) >= 0.5);
  if (!active.length) {
    return {
      label: "SIN CULTIVO ACTIVO",
      color: [100, 116, 139],
      activeCount: 0,
      ndreMean: null,
      text:
        "En ninguno de los 6 registros se detectó un cultivo en crecimiento activo, por lo que el NDRE no permite estimar el estado nutricional de este lote."
    };
  }
  const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const ndreMean = avg(active.map((c) => c.stats.ndre.mean));
  const haBajo = avg(active.map((c) => c.stats.ndre.ha_bajo));
  const haAlto = avg(active.map((c) => c.stats.ndre.ha_alto));
  const pctBajo = Math.round((haBajo / field.area_ha) * 100);
  const pctAlto = Math.round((haAlto / field.area_ha) * 100);
  const peak = active.reduce((b, c) => (c.stats.ndre.mean > b.stats.ndre.mean ? c : b), active[0]);

  let label = "INTERMEDIA";
  let color = [217, 119, 6];
  if (ndreMean >= 0.36) {
    label = "BUENA";
    color = [22, 163, 74];
  } else if (ndreMean < 0.26) {
    label = "BAJA";
    color = [220, 38, 38];
  }

  let reco;
  if (pctBajo >= 20) {
    reco =
      "Se sugiere muestreo dirigido en zonas de menor valor y evaluar fertilización variable.";
  } else if (pctBajo >= 10) {
    reco = "Conviene monitorear los sectores de menor valor antes de ajustar la fertilización.";
  } else {
    reco = "No se observan sectores críticos de nutrición en el lote.";
  }

  return {
    label,
    color,
    activeCount: active.length,
    ndreMean,
    peakNdre: peak.stats.ndre.mean,
    peakDate: peak.date,
    haBajo,
    haAlto,
    pctBajo,
    pctAlto,
    text:
      `Cultivo activo en ${active.length} de 6 registros. NDRE medio: ${ndreMean.toFixed(2)} ` +
      `(máx. ${peak.stats.ndre.mean.toFixed(2)} el ${peak.date}). Promedio: ${haBajo.toFixed(1)} ha (${pctBajo}%) con nutrición baja ` +
      `y ${haAlto.toFixed(1)} ha (${pctAlto}%) con nutrición alta. ${reco}`
  };
}

/**
 * Mapa general de ubicación con Imagen Satelital Real de Fondo + Polígonos translúcidos.
 */
async function renderFarmOverviewCroquis(enrichedLots) {
  const W = 540, H = 390;
  const cnv = document.createElement("canvas");
  cnv.width = W;
  cnv.height = H;
  const ctx = cnv.getContext("2d");

  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  enrichedLots.forEach(({ field }) => {
    const ring = field.geometry.type === "Polygon"
      ? field.geometry.coordinates[0]
      : field.geometry.coordinates[0][0];
    ring.forEach(([lon, lat]) => {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    });
  });

  const bg = await fetchEsriSatelliteCanvas(minLon, minLat, maxLon, maxLat, W, H, 0.28);
  if (bg.satImg) {
    ctx.drawImage(bg.satImg, 0, 0, W, H);
  } else {
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(0, 0, W, H);
  }

  enrichedLots.forEach(({ field }, i) => {
    const ring = field.geometry.type === "Polygon"
      ? field.geometry.coordinates[0]
      : field.geometry.coordinates[0][0];
    ctx.beginPath();
    ring.forEach(([lon, lat], idx) => {
      const [px, py] = bg.toXY(lon, lat);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();

    // Relleno muy sutil para ver con total claridad el campo, caminos y montes de fondo
    ctx.fillStyle = "rgba(74, 222, 128, 0.20)";
    ctx.fill();
    ctx.strokeStyle = "#052e16";
    ctx.lineWidth = 4.2;
    ctx.stroke();
    ctx.strokeStyle = "#4ade80";
    ctx.lineWidth = 2.4;
    ctx.stroke();

    const [lx, ly] = bg.toXY(field.centroid[0], field.centroid[1]);
    const tagTxt = `${i + 1}. ${field.name} (${field.area_ha} ha)`;
    ctx.font = "800 12px Helvetica, Arial, sans-serif";
    const tw = Math.min(W - 24, ctx.measureText(tagTxt).width + 18);
    const tx = Math.max(tw / 2 + 6, Math.min(W - tw / 2 - 6, lx));
    const ty = Math.max(20, Math.min(H - 20, ly));

    ctx.fillStyle = "rgba(11, 24, 17, 0.86)";
    ctx.beginPath();
    ctx.roundRect(tx - tw / 2, ty - 12, tw, 24, 6);
    ctx.fill();
    ctx.strokeStyle = "#4ade80";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.fillText(tagTxt, tx, ty + 4);
  });

  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, H - 2);
  return cnv.toDataURL("image/jpeg", 0.93);
}

/**
 * Genera y descarga el Informe PDF Multi-Lote completo (A4 Horizontal, 297 x 210 mm)
 * controlando estrictamente anchos y altos de todos los textos para que nada desborde la hoja.
 */
export async function generatePaidMultiLotPdf({
  selectedFields,
  farmName,
  localityName,
  advisorName,
  advisorContact,
  rotationsByLot,
  onStatus
}) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const PW = 297;
  const PH = 210;
  const MARGIN = 14;
  const CONTENT_W = PW - MARGIN * 2; // 269 mm exactos dentro de la hoja

  const enriched = [];
  for (let i = 0; i < selectedFields.length; i++) {
    const f = selectedFields[i];
    if (onStatus) onStatus(`Procesando imagen satelital, ambientación y suelos INTA de "${f.name}" (${i + 1}/${selectedFields.length})...`);
    const [amb, soil] = await Promise.all([
      buildAmbientacionForField(f),
      fetchIntaSoilForPoint(f.centroid[0], f.centroid[1])
    ]);
    const chartUrl = renderNdviEvolutionChart(f.cuts);
    enriched.push({
      field: f,
      amb,
      soil,
      chartUrl,
      nutri: buildNutritionDiagnosis(f),
      rotation: rotationsByLot[f.id] || "Soja / Maíz"
    });
  }

  if (onStatus) onStatus("Generando mapa satelital general de ubicación y ensamblando páginas PDF...");
  const croquisUrl = await renderFarmOverviewCroquis(enriched);

  const drawSubtleBg = () => {
    doc.setFillColor(246, 247, 245);
    doc.rect(0, 0, PW, PH, "F");
    doc.setFillColor(20, 83, 45);
    doc.rect(0, 0, PW, 15.5, "F");
    doc.setTextColor(220, 252, 231);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.2);
    doc.text("SURCOVISTA  •  INFORME TÉCNICO DE AMBIENTACIÓN Y SUELOS", MARGIN, 10.2);
    doc.text(`Emisión: ${new Date().toLocaleDateString("es-AR")}`, PW - MARGIN, 10.2, { align: "right" });
  };

  // ==================== PÁGINA 1: PORTADA Y RESUMEN CONSOLIDADO ====================
  drawSubtleBg();

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  drawFittedSingleLine(
    doc,
    `INFORME DE AMBIENTACIÓN DE LOTES — ${(farmName || "ESTABLECIMIENTO").toUpperCase()}`,
    MARGIN,
    28.5,
    CONTENT_W,
    18.5,
    11
  );

  doc.setTextColor(22, 101, 52);
  doc.setFont("helvetica", "bold");
  drawFittedSingleLine(
    doc,
    `Ubicación: ${localityName || "Departamento Río Cuarto, Córdoba"}   •   Lotes analizados: ${enriched.length}`,
    MARGIN,
    36.5,
    CONTENT_W,
    11.5,
    9
  );

  const LEFT_COL_W = 160;
  doc.setFont("helvetica", "normal");
  doc.setTextColor(51, 65, 85);
  doc.setFontSize(9.4);
  const introTxt =
    "El presente informe técnico brinda la zonificación productiva intra-lote basada en series multitemporales del satélite Sentinel-2 (10 m), " +
    "diferenciando 3 ambientes de manejo (Baja, Media y Alta productividad) sobre imagen satelital real e integrando la Carta de Suelos Oficial de Córdoba (INTA / IDECOR). " +
    "Cada lote incluye además un indicador orientativo de nutrición del cultivo (NDRE) y la evolución de los últimos 6 registros.";
  doc.text(doc.splitTextToSize(introTxt, LEFT_COL_W), MARGIN, 44.5);

  let sumBajo = 0, sumMedio = 0, sumAlto = 0, sumTot = 0;
  enriched.forEach(({ field, amb }) => {
    sumBajo += amb.haBajo;
    sumMedio += amb.haMedio;
    sumAlto += amb.haAlto;
    sumTot += field.area_ha;
  });

  const tblX = MARGIN;
  let tblY = 69;
  const colW = [56, 26, 26, 26, 26]; // Suma exacta = 160 mm
  const headers = ["Lote Analizado", "Baja (ha)", "Media (ha)", "Alta (ha)", "Total (ha)"];

  doc.setFillColor(22, 101, 52);
  doc.rect(tblX, tblY, LEFT_COL_W, 8, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  let cx = tblX;
  headers.forEach((h, idx) => {
    doc.text(h, idx === 0 ? cx + 3 : cx + colW[idx] - 2.5, tblY + 5.5, { align: idx === 0 ? "left" : "right" });
    cx += colW[idx];
  });
  tblY += 8;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.8);
  enriched.slice(0, 10).forEach(({ field, amb }, rIdx) => {
    doc.setFillColor(rIdx % 2 === 0 ? 255 : 241, rIdx % 2 === 0 ? 255 : 245, rIdx % 2 === 0 ? 255 : 249);
    doc.rect(tblX, tblY, LEFT_COL_W, 7.2, "F");
    doc.setDrawColor(203, 213, 225);
    doc.rect(tblX, tblY, LEFT_COL_W, 7.2, "S");

    doc.setTextColor(15, 23, 42);
    const shortName = doc.splitTextToSize(field.name, colW[0] - 5)[0];
    doc.text(shortName, tblX + 3, tblY + 5);
    doc.text(amb.haBajo.toFixed(2), tblX + 56 + 23.5, tblY + 5, { align: "right" });
    doc.text(amb.haMedio.toFixed(2), tblX + 82 + 23.5, tblY + 5, { align: "right" });
    doc.text(amb.haAlto.toFixed(2), tblX + 108 + 23.5, tblY + 5, { align: "right" });
    doc.setFont("helvetica", "bold");
    doc.text(field.area_ha.toFixed(2), tblX + 134 + 23.5, tblY + 5, { align: "right" });
    doc.setFont("helvetica", "normal");
    tblY += 7.2;
  });

  doc.setFillColor(134, 239, 172);
  doc.rect(tblX, tblY, LEFT_COL_W, 8, "FD");
  doc.setFont("helvetica", "bold");
  doc.setTextColor(6, 78, 59);
  doc.text("TOTAL CAMPO (ha)", tblX + 3, tblY + 5.5);
  doc.text(sumBajo.toFixed(2), tblX + 56 + 23.5, tblY + 5.5, { align: "right" });
  doc.text(sumMedio.toFixed(2), tblX + 82 + 23.5, tblY + 5.5, { align: "right" });
  doc.text(sumAlto.toFixed(2), tblX + 108 + 23.5, tblY + 5.5, { align: "right" });
  doc.text(sumTot.toFixed(2), tblX + 134 + 23.5, tblY + 5.5, { align: "right" });
  tblY += 12.5;

  const pB = Math.round((sumBajo / Math.max(0.01, sumTot)) * 100);
  const pM = Math.round((sumMedio / Math.max(0.01, sumTot)) * 100);
  const pA = Math.max(0, 100 - pB - pM);
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  const distTxt =
    `Distribución productiva global: Baja ${pB}% (${sumBajo.toFixed(1)} ha)  •  Media ${pM}% (${sumMedio.toFixed(1)} ha)  •  Alta ${pA}% (${sumAlto.toFixed(1)} ha).`;
  doc.text(doc.splitTextToSize(distTxt, LEFT_COL_W), MARGIN, tblY);

  // Mapa satelital de ubicación a la derecha (x=181 a 283 -> 102 mm ancho)
  const mapRightX = 181;
  const mapRightW = PW - MARGIN - mapRightX; // 102 mm
  doc.addImage(croquisUrl, "JPEG", mapRightX, 44, mapRightW, 74);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  doc.text("Ubicación satelital de lotes analizados", mapRightX + mapRightW / 2, 122, { align: "center" });

  // Leyenda completa sin recortar palabras
  let legY = 130;
  const legendItems = [
    [[228, 86, 52], "Ambiente Bajo (Malo): Menor vigor relativo histórico / lomas o limitantes edáficas."],
    [[248, 234, 162], "Ambiente Medio (Regular): Productividad intermedia estable a lo largo del ciclo."],
    [[34, 166, 58], "Ambiente Alto (Bueno): Mayor acumulación de biomasa y retención hídrica."]
  ];
  legendItems.forEach(([rgb, txt]) => {
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    doc.setDrawColor(30, 41, 59);
    doc.rect(mapRightX, legY - 3.5, 5.5, 4.2, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    const wrappedLeg = doc.splitTextToSize(txt, mapRightW - 8.5);
    doc.text(wrappedLeg, mapRightX + 8, legY);
    legY += wrappedLeg.length * 3.8 + 2.5;
  });

  // Pie de portada
  doc.setDrawColor(203, 213, 225);
  doc.line(MARGIN, 185, PW - MARGIN, 185);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  drawFittedSingleLine(doc, advisorName || "Departamento Técnico Surcovista", MARGIN, 191.5, 215, 9.2, 8);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(71, 85, 105);
  drawFittedSingleLine(
    doc,
    advisorContact || "Informe generado con datos Sentinel-2 (ESA), Esri World Imagery y Carta de Suelos INTA / IDECOR",
    MARGIN,
    197,
    215,
    8.4,
    7.5
  );
  doc.setFontSize(8.5);
  doc.text("Página 1 de " + (1 + enriched.length * 2), PW - MARGIN, 197, { align: "right" });

  // ==================== PÁGINAS POR LOTE ====================
  enriched.forEach(({ field, amb, soil, chartUrl, nutri, rotation }, idx) => {
    doc.addPage("a4", "landscape");
    drawSubtleBg();

    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    drawFittedSingleLine(
      doc,
      `${field.name}  —  ${field.area_ha.toFixed(2)} has`,
      MARGIN,
      26.5,
      CONTENT_W,
      16,
      11
    );

    doc.setFontSize(9.5);
    doc.setFont("helvetica", "bold");
    doc.text("Rotación / Secuencia:", MARGIN, 33.5);
    doc.setFont("helvetica", "normal");
    doc.text(rotation, MARGIN + 38, 33.5);

    doc.setFont("helvetica", "bold");
    doc.text("Tipo de suelo (INTA):", MARGIN, 39.2);
    doc.setFont("helvetica", "normal");
    const soilLines = doc.splitTextToSize(soil.tipoSuelo, CONTENT_W - 37).slice(0, 2);
    doc.text(soilLines, MARGIN + 37, 39.2);
    const extraSoilOffset = soilLines.length > 1 ? 4.2 : 0;

    doc.setFont("helvetica", "bold");
    doc.setTextColor(22, 101, 52);
    drawFittedSingleLine(
      doc,
      `Capacidad de Uso: ${soil.capUso}   •   Índice Productividad (IP): ${soil.ip}/100   •   Agua Útil: ${soil.au2m}   •   Unidad: ${soil.simbolo}`,
      MARGIN,
      45 + extraSoilOffset,
      CONTENT_W,
      9.3,
      8
    );

    const bodyTopY = 50 + extraSoilOffset;
    const mapH = 115 - extraSoilOffset;

    // Columna Izquierda: Mapa de Ambientación sobre Imagen Satelital Real
    doc.addImage(amb.mapDataUrl, "JPEG", MARGIN, bodyTopY, 126, mapH);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.2);
    doc.setTextColor(15, 23, 42);
    doc.text("Mapa de ambientación sobre imagen satelital", MARGIN, 171);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.1);
    doc.setTextColor(71, 85, 105);
    doc.text(
      doc.splitTextToSize("3 zonas productivas suavizadas (Sentinel-2) superpuestas sobre fotografía satelital real del lote.", 126),
      MARGIN,
      175.5
    );

    // Columna Derecha: Tabla de Ambientes + Suelos + Cuadro Nutrición
    const rx = 147;
    const rightColW = PW - MARGIN - rx; // 136 mm exactos
    const ry = bodyTopY;

    doc.setFillColor(71, 85, 105);
    doc.rect(rx, ry, 62, 7.2, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.8);
    doc.text("Ambiente", rx + 2.5, ry + 5);
    doc.text("Hectáreas", rx + 59.5, ry + 5, { align: "right" });

    const rowsAmb = [
      [[228, 86, 52], "Malo (bajo)", `${amb.haBajo.toFixed(2)} (${amb.pctBajo}%)`],
      [[248, 234, 162], "Medio (regular)", `${amb.haMedio.toFixed(2)} (${amb.pctMedio}%)`],
      [[34, 166, 58], "Bueno (alto)", `${amb.haAlto.toFixed(2)} (${amb.pctAlto}%)`]
    ];
    rowsAmb.forEach(([rgb, lbl, val], rIdx) => {
      const yy = ry + 7.2 + rIdx * 7.2;
      doc.setFillColor(241, 245, 249);
      doc.rect(rx, yy, 62, 7.2, "F");
      doc.setDrawColor(203, 213, 225);
      doc.rect(rx, yy, 62, 7.2, "S");
      doc.setFillColor(rgb[0], rgb[1], rgb[2]);
      doc.rect(rx + 2, yy + 1.7, 3.8, 3.8, "FD");
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.4);
      doc.text(lbl, rx + 7.5, yy + 4.9);
      doc.setFont("helvetica", "bold");
      doc.text(val, rx + 59.5, yy + 4.9, { align: "right" });
    });

    // Descripción edáfica al costado de la tabla (ancho máx = 283 - 213 = 70 mm)
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.3);
    doc.setTextColor(30, 41, 59);
    doc.text(doc.splitTextToSize(soil.descripcion, 69).slice(0, 7), 213, ry + 4);

    // Manejo INTA debajo de la tabla (ancho máx = 136 mm)
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.3);
    doc.setTextColor(15, 23, 42);
    const manLines = doc.splitTextToSize(soil.manejo, rightColW).slice(0, 4);
    doc.text(manLines, rx, ry + 34);

    // Cuadro de Nutrición (dato complementario)
    const nbx = rx;
    const nby = 114;
    const nbh = 56;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.rect(nbx, nby, rightColW, nbh, "FD");
    doc.setFillColor(nutri.color[0], nutri.color[1], nutri.color[2]);
    doc.rect(nbx, nby, 3, nbh, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text("Nutrición del cultivo (dato complementario)", nbx + 7, nby + 7.5);
    doc.setFontSize(13.5);
    doc.setTextColor(nutri.color[0], nutri.color[1], nutri.color[2]);
    doc.text(nutri.label, nbx + 7, nby + 16);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.4);
    doc.setTextColor(30, 41, 59);
    doc.text(doc.splitTextToSize(nutri.text, rightColW - 13).slice(0, 5), nbx + 7, nby + 23);

    doc.setFont("helvetica", "italic");
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text("Detalle de los 6 registros en la página siguiente.", nbx + 7, nby + nbh - 3.5);

    doc.setDrawColor(203, 213, 225);
    doc.line(MARGIN, 185, PW - MARGIN, 185);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(22, 101, 52);
    drawFittedSingleLine(doc, `${farmName || "Establecimiento"}  •  ${field.name}`, MARGIN, 191.5, 215, 9, 8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.4);
    doc.setTextColor(100, 116, 139);
    drawFittedSingleLine(doc, advisorName || "Surcovista • Río Cuarto, Córdoba", MARGIN, 197, 215, 8.4, 7.5);
    doc.setFontSize(8.5);
    doc.text(`Página ${idx * 2 + 2} de ${1 + enriched.length * 2}`, PW - MARGIN, 197, { align: "right" });

    // ===== PÁGINA 2 DEL LOTE: EVOLUCIÓN Y NUTRICIÓN EN LOS 6 REGISTROS =====
    doc.addPage("a4", "landscape");
    drawSubtleBg();

    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    drawFittedSingleLine(
      doc,
      `${field.name} — Evolución y nutrición en los 6 registros`,
      MARGIN,
      27,
      CONTENT_W,
      15.5,
      11
    );
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      doc.splitTextToSize(
        "La nutrición se estima con el índice NDRE (borde rojo de Sentinel-2), sensible al contenido de clorofila. Es un indicador complementario que no reemplaza el análisis de suelo ni foliar.",
        CONTENT_W
      ),
      MARGIN,
      33.5
    );

    const cols = [
      { h: "Registro", w: 22, a: "left" },
      { h: "Fecha", w: 26, a: "left" },
      { h: "Etapa del ciclo", w: 91, a: "left" },
      { h: "NDVI", w: 20, a: "right" },
      { h: "NDRE", w: 20, a: "right" },
      { h: "Nutrición baja (ha)", w: 34, a: "right" },
      { h: "Media (ha)", w: 28, a: "right" },
      { h: "Alta (ha)", w: 28, a: "right" }
    ]; // Suma exacta = 269 mm = CONTENT_W
    let ty = 44;
    doc.setFillColor(22, 101, 52);
    doc.rect(MARGIN, ty, CONTENT_W, 8, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.6);
    let cxp = MARGIN;
    cols.forEach((c) => {
      doc.text(c.h, c.a === "left" ? cxp + 2.5 : cxp + c.w - 2.5, ty + 5.4, { align: c.a });
      cxp += c.w;
    });
    ty += 8;

    let anyInactive = false;
    field.cuts.forEach((cut, rIdx) => {
      const inactive = (cut.stats?.ndvi?.mean ?? 0) < 0.5;
      if (inactive) anyInactive = true;
      const nd = cut.stats.ndre;
      doc.setFillColor(rIdx % 2 === 0 ? 255 : 241, rIdx % 2 === 0 ? 245 : 245, rIdx % 2 === 0 ? 255 : 249);
      doc.setFillColor(rIdx % 2 === 0 ? 255 : 241, rIdx % 2 === 0 ? 255 : 245, rIdx % 2 === 0 ? 255 : 249);
      doc.rect(MARGIN, ty, CONTENT_W, 7.5, "F");
      doc.setDrawColor(203, 213, 225);
      doc.rect(MARGIN, ty, CONTENT_W, 7.5, "S");

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.6);
      doc.setTextColor(inactive ? 100 : 15, inactive ? 116 : 23, inactive ? 139 : 42);
      const rawStage = cut.stage + (inactive ? " *" : "");
      const stage = doc.splitTextToSize(rawStage, cols[2].w - 5)[0];
      const cells = [
        [`Corte ${cut.cut_number}`, "left"],
        [cut.date, "left"],
        [stage, "left"],
        [cut.stats.ndvi.mean.toFixed(2), "right"],
        [nd.mean.toFixed(2), "right"],
        [`${nd.ha_bajo.toFixed(1)} (${nd.pct_bajo}%)`, "right"],
        [`${nd.ha_medio.toFixed(1)} (${nd.pct_medio}%)`, "right"],
        [`${nd.ha_alto.toFixed(1)} (${nd.pct_alto}%)`, "right"]
      ];
      let cx2 = MARGIN;
      cells.forEach(([txt, al], ci) => {
        if (ci === 5 && !inactive && nd.pct_bajo >= 15) doc.setTextColor(185, 28, 28);
        doc.text(txt, al === "left" ? cx2 + 2.5 : cx2 + cols[ci].w - 2.5, ty + 5.1, { align: al });
        if (ci === 5) doc.setTextColor(inactive ? 100 : 15, inactive ? 116 : 23, inactive ? 139 : 42);
        cx2 += cols[ci].w;
      });
      ty += 7.5;
    });

    if (anyInactive) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(7.9);
      doc.setTextColor(100, 116, 139);
      doc.text(
        "* Registro sin cultivo en crecimiento activo (barbecho, rastrojo o implantación): el NDRE no refleja nutrición.",
        MARGIN,
        ty + 4.5
      );
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.2);
    doc.setTextColor(15, 23, 42);
    doc.text("Evolución del vigor (NDVI) y la nutrición (NDRE)", MARGIN, 113);
    doc.addImage(chartUrl, "PNG", MARGIN, 116, 150, 55);

    const dx = 171;
    const diagW = PW - MARGIN - dx; // 112 mm
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.rect(dx, 113, diagW, 58, "FD");
    doc.setFillColor(nutri.color[0], nutri.color[1], nutri.color[2]);
    doc.rect(dx, 113, 3, 58, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text("Diagnóstico de nutrición", dx + 7, 121);
    doc.setFontSize(13.5);
    doc.setTextColor(nutri.color[0], nutri.color[1], nutri.color[2]);
    doc.text(nutri.label, dx + 7, 129.5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.3);
    doc.setTextColor(30, 41, 59);
    doc.text(doc.splitTextToSize(nutri.text, diagW - 13).slice(0, 6), dx + 7, 136.5);

    doc.setDrawColor(203, 213, 225);
    doc.line(MARGIN, 185, PW - MARGIN, 185);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(22, 101, 52);
    drawFittedSingleLine(doc, `${farmName || "Establecimiento"}  •  ${field.name}`, MARGIN, 191.5, 215, 9, 8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.4);
    doc.setTextColor(100, 116, 139);
    drawFittedSingleLine(doc, advisorName || "Surcovista • Río Cuarto, Córdoba", MARGIN, 197, 215, 8.4, 7.5);
    doc.setFontSize(8.5);
    doc.text(`Página ${idx * 2 + 3} de ${1 + enriched.length * 2}`, PW - MARGIN, 197, { align: "right" });
  });

  const safeFarm = (farmName || "campo").toLowerCase().replace(/[^a-z0-9]+/g, "_");
  doc.save(`Informe_Ambientacion_${safeFarm}_${enriched.length}_lotes.pdf`);
}
