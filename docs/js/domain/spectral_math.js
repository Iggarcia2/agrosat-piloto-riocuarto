/**
 * Dominio Puro: Geometría Raster, Índices Espectrales, Percentiles, Semáforo en ha y Observaciones.
 * Sin llamadas a fetch ni manipulación de nodos del DOM.
 */

export function isBadSclClass(v) {
  return v === 0 || v === 1 || v === 2 || v === 3 || v === 8 || v === 9 || v === 10 || v === 11;
}

/**
 * Describe objetivamente el nivel de cobertura vegetal verde medido por NDVI en el lote,
 * sin asumir qué cultivo o labor agronómica había en el campo.
 */
export function describeObservedCanopy(ndviMean) {
  if (!Number.isFinite(ndviMean)) return "Sin medición de vigor";
  if (ndviMean >= 0.65) return "Cobertura vegetal densa";
  if (ndviMean >= 0.45) return "Cobertura vegetal activa";
  if (ndviMean >= 0.28) return "Cobertura vegetal baja / parcial";
  return "Suelo descubierto o rastrojo";
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInPolygonGeom(lon, lat, geom) {
  if (geom.type === "Polygon") {
    if (!pointInRing(lon, lat, geom.coordinates[0])) return false;
    for (let k = 1; k < geom.coordinates.length; k++) {
      if (pointInRing(lon, lat, geom.coordinates[k])) return false;
    }
    return true;
  }
  if (geom.type === "MultiPolygon") {
    return geom.coordinates.some((polyCoords) =>
      pointInPolygonGeom(lon, lat, { type: "Polygon", coordinates: polyCoords })
    );
  }
  return false;
}

export function buildPolygonRasterMask(geom, dstBounds, outW, outH) {
  const insidePoly = new Uint8Array(outW * outH);
  let totalPolyPx = 0;
  for (let r = 0; r < outH; r++) {
    const lat = dstBounds[3] - ((r + 0.5) / outH) * (dstBounds[3] - dstBounds[1]);
    for (let c = 0; c < outW; c++) {
      const lon = dstBounds[0] + ((c + 0.5) / outW) * (dstBounds[2] - dstBounds[0]);
      if (pointInPolygonGeom(lon, lat, geom)) {
        insidePoly[r * outW + c] = 1;
        totalPolyPx++;
      }
    }
  }
  return { insidePoly, totalPolyPx };
}

export function dilateBinaryMask(mask, w, h, radiusPx) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      const y0 = Math.max(0, y - radiusPx);
      const y1 = Math.min(h - 1, y + radiusPx);
      const x0 = Math.max(0, x - radiusPx);
      const x1 = Math.min(w - 1, x + radiusPx);
      for (let yy = y0; yy <= y1; yy++) {
        const rowOff = yy * w;
        for (let xx = x0; xx <= x1; xx++) {
          out[rowOff + xx] = 1;
        }
      }
    }
  }
  return out;
}

export function sampleBandBilinear(bandObj, utmX, utmY) {
  const fx = (utmX - bandObj.winMinX) / bandObj.resX - 0.5;
  const fy = (bandObj.winMaxY - utmY) / bandObj.absResY - 0.5;
  const x0 = Math.max(0, Math.min(bandObj.w - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(bandObj.h - 1, Math.floor(fy)));
  const x1 = Math.min(bandObj.w - 1, x0 + 1);
  const y1 = Math.min(bandObj.h - 1, y0 + 1);
  const dx = Math.max(0, Math.min(1, fx - x0));
  const dy = Math.max(0, Math.min(1, fy - y0));

  const d = bandObj.data;
  const v00 = d[y0 * bandObj.w + x0];
  const v10 = d[y0 * bandObj.w + x1];
  const v01 = d[y1 * bandObj.w + x0];
  const v11 = d[y1 * bandObj.w + x1];
  if (v00 === 0 || v10 === 0 || v01 === 0 || v11 === 0) return v00;
  return (1 - dy) * ((1 - dx) * v00 + dx * v10) + dy * ((1 - dx) * v01 + dx * v11);
}

export function sampleBandNearest(bandObj, utmX, utmY) {
  const x = Math.max(0, Math.min(bandObj.w - 1, Math.floor((utmX - bandObj.winMinX) / bandObj.resX)));
  const y = Math.max(0, Math.min(bandObj.h - 1, Math.floor((bandObj.winMaxY - utmY) / bandObj.absResY)));
  return bandObj.data[y * bandObj.w + x];
}

export function sampleColorRamp(normVal, ramp) {
  const t = Math.max(0, Math.min(1, normVal));
  for (let i = 0; i < ramp.length - 1; i++) {
    const [t0, c0] = ramp[i];
    const [t1, c1] = ramp[i + 1];
    if (t >= t0 && t <= t1) {
      const f = (t - t0) / Math.max(1e-6, t1 - t0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f)
      ];
    }
  }
  return ramp[ramp.length - 1][1];
}

export function percentileSorted(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = (p / 100) * (sortedArr.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedArr[lo];
  return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * (idx - lo);
}

export function summarizeIndexSemaphore(arr, validMask, areaHa, spec) {
  const { abs_min: absMin, abs_max: absMax, low_th: lowTh, high_th: highTh } = spec;
  const vals = [];
  let sum = 0, cLow = 0, cHigh = 0;

  for (let i = 0; i < arr.length; i++) {
    if (!validMask[i]) continue;
    const v = arr[i];
    vals.push(v);
    sum += v;
    if (v < lowTh) cLow++;
    else if (v >= highTh) cHigh++;
  }

  vals.sort((a, b) => a - b);
  let p5 = vals.length ? percentileSorted(vals, 5) : absMin;
  const p50 = vals.length ? percentileSorted(vals, 50) : (absMin + absMax) / 2;
  let p95 = vals.length ? percentileSorted(vals, 95) : absMax;
  const mean = vals.length ? sum / vals.length : 0;
  if (p95 - p5 < 0.04) {
    p5 = Math.max(-0.5, p50 - 0.04);
    p95 = Math.min(0.95, p50 + 0.04);
  }

  const nV = Math.max(1, vals.length);
  const rLow = cLow / nV;
  const rHigh = cHigh / nV;
  const haBajo = Math.round(areaHa * rLow * 10) / 10;
  const haAlto = Math.round(areaHa * rHigh * 10) / 10;
  const haMedio = Math.round(Math.max(0, areaHa - haBajo - haAlto) * 10) / 10;

  return {
    p5,
    p95,
    stats: {
      mean: Math.round(mean * 1000) / 1000,
      median: Math.round(p50 * 1000) / 1000,
      p5: Math.round(p5 * 1000) / 1000,
      p95: Math.round(p95 * 1000) / 1000,
      ha_alto: haAlto,
      ha_medio: haMedio,
      ha_bajo: haBajo,
      pct_alto: Math.round(rHigh * 100),
      pct_medio: Math.max(0, 100 - Math.round(rLow * 100) - Math.round(rHigh * 100)),
      pct_bajo: Math.round(rLow * 100)
    }
  };
}

export function detectAgronomicAnomalies({
  ndviArr,
  ndviMean,
  ndwiWaterArr,
  validMask,
  areaHa,
  curNdmiMedian,
  prevNdmiMedian,
  thresholds
}) {
  const vegMin = thresholds.patch_veg_ndvi_min ?? 0.30;
  let patchVegPx = 0, waterPx = 0, vTot = 0;
  for (let i = 0; i < validMask.length; i++) {
    if (!validMask[i]) continue;
    vTot++;
    if (ndviArr[i] > vegMin) patchVegPx++;
    if (ndwiWaterArr[i] > thresholds.flood_ndwi_min) waterPx++;
  }

  const anomalies = [];
  const patchRatio = vTot > 0 ? patchVegPx / vTot : 0;
  if (
    vTot > 0 &&
    ndviMean < (thresholds.patch_veg_lot_mean_max ?? 0.35) &&
    patchRatio >= (thresholds.patch_veg_area_ratio_min ?? 0.08) &&
    patchRatio <= (thresholds.patch_veg_area_ratio_max ?? 0.45)
  ) {
    const wha = Math.round(areaHa * patchRatio * 10) / 10;
    anomalies.push({
      type: "barbecho_malezas",
      severity: "warn",
      title: `Vegetación verde focalizada (${wha} ha)`,
      detail: `Sectores con NDVI > ${vegMin.toFixed(2).replace(".", ",")} dentro de un lote mayormente sin cobertura activa.`
    });
  }

  const floodHa = vTot > 0 ? Math.round(areaHa * (waterPx / vTot) * 10) / 10 : 0;
  if (floodHa >= thresholds.flood_min_ha) {
    anomalies.push({
      type: "anegamiento",
      severity: "alert",
      title: `Agua superficial detectada (${floodHa} ha)`,
      detail: "Sectores bajos con índice NDWI de agua libre positivo (> 0,12)."
    });
  }

  if (
    prevNdmiMedian !== null &&
    ndviMean >= 0.45 &&
    prevNdmiMedian - curNdmiMedian > thresholds.ndmi_drop_min
  ) {
    anomalies.push({
      type: "estres_hidrico",
      severity: "warn",
      title: "Descenso marcado de humedad foliar",
      detail: `La mediana de NDMI bajó de ${prevNdmiMedian.toFixed(2)} a ${curNdmiMedian.toFixed(2)} respecto al registro previo.`
    });
  }
  return anomalies;
}
