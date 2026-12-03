/**
 * Dominio Puro: Ambientación Productiva en 3 Zonas Suavizadas y Diagnóstico de Nutrición (NDRE).
 * Sin dependencias de red ni de DOM.
 */

export function decodeVegScoreFromRgba(r, g) {
  const total = r + g + 1;
  const greenRatio = (g - r) / total;
  return Math.max(0, Math.min(1, (greenRatio + 0.72) / 1.52));
}

export function gaussianBlurMasked(scores, mask, w, h, radius = 10) {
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

export function classifyThreeProductivityZones(smoothScores, polyMask, areaHa) {
  const validVals = [];
  for (let i = 0; i < smoothScores.length; i++) {
    if (polyMask[i]) validVals.push(smoothScores[i]);
  }
  validVals.sort((a, b) => a - b);

  const qLow = validVals.length ? validVals[Math.floor(validVals.length * 0.27)] : 0.35;
  const qHigh = validVals.length ? validVals[Math.floor(validVals.length * 0.67)] : 0.65;

  const zoneMap = new Uint8Array(smoothScores.length);
  let c1 = 0, c2 = 0, c3 = 0;
  for (let i = 0; i < smoothScores.length; i++) {
    if (!polyMask[i]) continue;
    if (smoothScores[i] < qLow) {
      zoneMap[i] = 1;
      c1++;
    } else if (smoothScores[i] < qHigh) {
      zoneMap[i] = 2;
      c2++;
    } else {
      zoneMap[i] = 3;
      c3++;
    }
  }

  const tot = Math.max(1, c1 + c2 + c3);
  const haBajo = Math.round(areaHa * (c1 / tot) * 100) / 100;
  const haMedio = Math.round(areaHa * (c2 / tot) * 100) / 100;
  const haAlto = Math.round(Math.max(0, areaHa - haBajo - haMedio) * 100) / 100;

  return {
    zoneMap,
    haBajo,
    haMedio,
    haAlto,
    pctBajo: Math.round((haBajo / areaHa) * 100),
    pctMedio: Math.round((haMedio / areaHa) * 100),
    pctAlto: Math.round((haAlto / areaHa) * 100)
  };
}

export function buildNutritionDiagnosis(field) {
  const active = field.cuts.filter((c) => (c.stats?.ndvi?.mean ?? 0) >= 0.5);
  if (!active.length) {
    return {
      label: "SIN COBERTURA DENSA",
      color: [100, 116, 139],
      activeCount: 0,
      ndreMean: null,
      text:
        "En ninguno de los 6 registros el lote superó NDVI medio 0,50, por lo que el índice NDRE no permite estimar estado nutricional de canopeo."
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
    reco = "Se sugiere muestreo dirigido en zonas de menor valor y evaluar fertilización variable.";
  } else if (pctBajo >= 10) {
    reco = "Conviene monitorear los sectores de menor valor antes de ajustar la fertilización.";
  } else {
    reco = "No se observan sectores extensos con bajo índice de clorofila en el lote.";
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
      `Cobertura verde activa (NDVI >= 0,50) en ${active.length} de 6 registros. NDRE medio: ${ndreMean.toFixed(2)} ` +
      `(máx. ${peak.stats.ndre.mean.toFixed(2)} el ${peak.date}). Promedio: ${haBajo.toFixed(1)} ha (${pctBajo}%) en rango bajo ` +
      `y ${haAlto.toFixed(1)} ha (${pctAlto}%) en rango alto. ${reco}`
  };
}
