/**
 * Orquestador modular de procesamiento en vivo para un polígono nuevo (<= 500 ha).
 * Divide el trabajo en pasos cortos apoyándose en stac_cog_service y spectral_math.
 */

import { loadAgronomyConfig } from "../config/region_pilot.js";
import {
  ensureArgentineUtmDefs,
  searchSentinelCandidates,
  selectCleanestCandidate,
  readNativeCogWindowWithRetry
} from "./stac_cog_service.js";
import {
  isBadSclClass,
  describeObservedCanopy,
  buildPolygonRasterMask,
  dilateBinaryMask,
  sampleBandBilinear,
  sampleBandNearest,
  sampleColorRamp,
  summarizeIndexSemaphore,
  detectAgronomicAnomalies
} from "../domain/spectral_math.js";

function renderIndexWebp(arr, validMask, w, h, vmin, vmax, ramp) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  const imgData = ctx.createImageData(w, h);
  const data = imgData.data;
  const span = Math.max(1e-5, vmax - vmin);

  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (!validMask[i]) {
      data[o + 3] = 0;
      continue;
    }
    const [r, g, b] = sampleColorRamp((arr[i] - vmin) / span, ramp);
    data[o] = r;
    data[o + 1] = g;
    data[o + 2] = b;
    data[o + 3] = 238;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL("image/webp", 0.92);
}

async function downloadSevenSpectralBands(assets, utmBbox) {
  const [b02, b03, b04] = await Promise.all([
    readNativeCogWindowWithRetry(assets.blue.href, utmBbox),
    readNativeCogWindowWithRetry(assets.green.href, utmBbox),
    readNativeCogWindowWithRetry(assets.red.href, utmBbox)
  ]);
  const [b05, b08, b8a, b11] = await Promise.all([
    readNativeCogWindowWithRetry(assets.rededge1.href, utmBbox),
    readNativeCogWindowWithRetry(assets.nir.href, utmBbox),
    readNativeCogWindowWithRetry(assets.nir08.href, utmBbox),
    readNativeCogWindowWithRetry(assets.swir16.href, utmBbox)
  ]);
  return { b02, b03, b04, b05, b08, b8a, b11 };
}

function projectAndComputeIndices({
  bands,
  dilSclObj,
  scale,
  offset,
  insidePoly,
  totalPolyPx,
  dstBounds,
  outW,
  outH,
  epsg
}) {
  const proj4 = window.proj4;
  const nPx = outW * outH;
  const ndvi = new Float32Array(nPx);
  const msavi2 = new Float32Array(nPx);
  const ndre = new Float32Array(nPx);
  const ndmi = new Float32Array(nPx);
  const ndwiW = new Float32Array(nPx);
  const valid = new Uint8Array(nPx);

  const rgbCanvas = document.createElement("canvas");
  rgbCanvas.width = outW;
  rgbCanvas.height = outH;
  const rgbCtx = rgbCanvas.getContext("2d");
  const rgbImg = rgbCtx.createImageData(outW, outH);
  const rgbData = rgbImg.data;

  let validCount = 0;
  for (let r = 0; r < outH; r++) {
    const lat = dstBounds[3] - ((r + 0.5) / outH) * (dstBounds[3] - dstBounds[1]);
    for (let c = 0; c < outW; c++) {
      const idx = r * outW + c;
      if (!insidePoly[idx]) continue;

      const lon = dstBounds[0] + ((c + 0.5) / outW) * (dstBounds[2] - dstBounds[0]);
      const [ux, uy] = proj4("EPSG:4326", epsg, [lon, lat]);

      const dn04 = sampleBandBilinear(bands.b04, ux, uy);
      const dn08 = sampleBandBilinear(bands.b08, ux, uy);
      if (dn04 <= 0 || dn08 <= 0) continue;

      const r02 = Math.max(0.0001, Math.min(1, sampleBandBilinear(bands.b02, ux, uy) * scale + offset));
      const r03 = Math.max(0.0001, Math.min(1, sampleBandBilinear(bands.b03, ux, uy) * scale + offset));
      const r04 = Math.max(0.0001, Math.min(1, dn04 * scale + offset));
      const r05 = Math.max(0.0001, Math.min(1, sampleBandBilinear(bands.b05, ux, uy) * scale + offset));
      const r08 = Math.max(0.0001, Math.min(1, dn08 * scale + offset));
      const r8a = Math.max(0.0001, Math.min(1, sampleBandBilinear(bands.b8a, ux, uy) * scale + offset));
      const r11 = Math.max(0.0001, Math.min(1, sampleBandBilinear(bands.b11, ux, uy) * scale + offset));

      const o4 = idx * 4;
      rgbData[o4] = Math.round(Math.pow(Math.min(1, r04 * 2.85), 1 / 1.85) * 255);
      rgbData[o4 + 1] = Math.round(Math.pow(Math.min(1, r03 * 2.85), 1 / 1.85) * 255);
      rgbData[o4 + 2] = Math.round(Math.pow(Math.min(1, r02 * 2.85), 1 / 1.85) * 255);
      rgbData[o4 + 3] = 248;

      if (!sampleBandNearest(dilSclObj, ux, uy)) {
        valid[idx] = 1;
        validCount++;
      }

      ndvi[idx] = (r08 - r04) / (r08 + r04 + 1e-6);
      const rad = Math.max(0, Math.pow(2 * r08 + 1, 2) - 8 * (r08 - r04));
      msavi2[idx] = (2 * r08 + 1 - Math.sqrt(rad)) / 2;
      ndre[idx] = (r8a - r05) / (r8a + r05 + 1e-6);
      ndmi[idx] = (r8a - r11) / (r8a + r11 + 1e-6);
      ndwiW[idx] = (r03 - r08) / (r03 + r08 + 1e-6);
    }
  }

  const cleanPct = Math.round((validCount / Math.max(1, totalPolyPx)) * 1000) / 10;
  if (validCount < totalPolyPx * 0.15) {
    for (let i = 0; i < nPx; i++) {
      if (insidePoly[i] && rgbData[i * 4 + 3] > 0) valid[i] = 1;
    }
  }

  rgbCtx.putImageData(rgbImg, 0, 0);
  return {
    rgbDataUrl: rgbCanvas.toDataURL("image/webp", 0.92),
    arrays: { ndvi, msavi2, ndre, ndmi, ndwiW },
    valid,
    cleanPct
  };
}

export async function processLivePolygon(feature, areaHa, lotName, onProgress) {
  ensureArgentineUtmDefs();
  const agroCfg = await loadAgronomyConfig();
  const proj4 = window.proj4;
  const geom = feature.geometry;

  const bbox = window.turf.bbox(feature);
  const padLon = (bbox[2] - bbox[0]) * 0.05;
  const padLat = (bbox[3] - bbox[1]) * 0.05;
  const dstBounds = [bbox[0] - padLon, bbox[1] - padLat, bbox[2] + padLon, bbox[3] + padLat];

  const [ux0, uy0] = proj4("EPSG:4326", "EPSG:32720", [dstBounds[0], dstBounds[1]]);
  const [ux1, uy1] = proj4("EPSG:4326", "EPSG:32720", [dstBounds[2], dstBounds[3]]);
  const spanXm = Math.abs(ux1 - ux0);
  const spanYm = Math.abs(uy1 - uy0);
  const maxGridPx = 360;
  const stepM = Math.max(6.0, Math.max(spanXm, spanYm) / maxGridPx);
  const outW = Math.max(140, Math.min(maxGridPx, Math.round(spanXm / stepM)));
  const outH = Math.max(140, Math.min(maxGridPx, Math.round(spanYm / stepM)));

  const { insidePoly, totalPolyPx } = buildPolygonRasterMask(geom, dstBounds, outW, outH);
  const windows = agroCfg.pheno_windows;
  const cutsOut = [];
  let prevNdmiMed = null;

  for (let wIdx = 0; wIdx < windows.length; wIdx++) {
    const win = windows[wIdx];
    if (onProgress) {
      onProgress({
        step: wIdx + 1,
        total: windows.length,
        message: `Corte ${wIdx + 1}/${windows.length} (${win.label}): descargando recorte limpio Sentinel-2...`
      });
    }

    try {
      const candidates = await searchSentinelCandidates(feature, win);
      if (!candidates.length) continue;

      const { chosenFeat, chosenSclObj, chosenUtmBbox } =
        await selectCleanestCandidate(candidates, dstBounds);

      const epsg = `EPSG:${chosenFeat.properties["proj:epsg"] || 32720}`;
      const assets = chosenFeat.assets;
      const bands = await downloadSevenSpectralBands(assets, chosenUtmBbox);

      const badNative = new Uint8Array(chosenSclObj.w * chosenSclObj.h);
      for (let i = 0; i < chosenSclObj.data.length; i++) {
        if (isBadSclClass(chosenSclObj.data[i])) badNative[i] = 1;
      }
      const dilRadiusPx = Math.max(1, Math.round(60 / chosenSclObj.resX));
      const dilSclObj = {
        ...chosenSclObj,
        data: dilateBinaryMask(badNative, chosenSclObj.w, chosenSclObj.h, dilRadiusPx)
      };

      const rb = (assets.red["raster:bands"] && assets.red["raster:bands"][0]) || {};
      const computed = projectAndComputeIndices({
        bands,
        dilSclObj,
        scale: rb.scale ?? 0.0001,
        offset: rb.offset ?? -0.1,
        insidePoly,
        totalPolyPx,
        dstBounds,
        outW,
        outH,
        epsg
      });

      const layers = { rgb: computed.rgbDataUrl };
      const stats = {};

      for (const key of ["ndvi", "msavi2", "ndre", "ndmi"]) {
        const spec = agroCfg.indices[key];
        const ramp = agroCfg.ramps[spec.ramp];
        const arr = computed.arrays[key];
        const { p5, p95, stats: idxStats } = summarizeIndexSemaphore(arr, computed.valid, areaHa, spec);

        layers[`${key}_abs`] = renderIndexWebp(arr, computed.valid, outW, outH, spec.abs_min, spec.abs_max, ramp);
        layers[`${key}_lupa`] = renderIndexWebp(arr, computed.valid, outW, outH, p5, p95, ramp);
        stats[key] = idxStats;
      }

      const anomalies = detectAgronomicAnomalies({
        ndviArr: computed.arrays.ndvi,
        ndviMean: stats.ndvi.mean,
        ndwiWaterArr: computed.arrays.ndwiW,
        validMask: computed.valid,
        areaHa,
        curNdmiMedian: stats.ndmi.median,
        prevNdmiMedian: prevNdmiMed,
        thresholds: agroCfg.anomalies
      });
      prevNdmiMed = stats.ndmi.median;

      cutsOut.push({
        cut_number: wIdx + 1,
        window_code: win.code,
        label: win.label,
        stage: describeObservedCanopy(stats.ndvi.mean),
        date: chosenFeat.properties.datetime.slice(0, 10),
        scene_id: chosenFeat.id,
        clean_pct: computed.cleanPct,
        layers,
        stats,
        anomalies
      });
    } catch (winErr) {
      console.warn(`Ventana ${win.code} omitida tras reintentos:`, winErr.message || winErr);
    }
  }

  const c = window.turf.centroid(feature).geometry.coordinates;
  return {
    id: `custom_${Date.now()}`,
    name: lotName || "Mi Lote en Río Cuarto",
    zone: "Lote Dibujado en Vivo • Dpto. Río Cuarto",
    area_ha: Math.round(areaHa * 10) / 10,
    centroid: [Math.round(c[0] * 100000) / 100000, Math.round(c[1] * 100000) / 100000],
    image_coordinates: [
      [dstBounds[0], dstBounds[3]],
      [dstBounds[2], dstBounds[3]],
      [dstBounds[2], dstBounds[1]],
      [dstBounds[0], dstBounds[1]]
    ],
    geometry: geom,
    cuts: cutsOut,
    is_custom: true
  };
}
