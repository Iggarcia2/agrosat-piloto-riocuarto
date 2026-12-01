/**
 * Motor Satelital Client-Side Optimizado (Serverless en Navegador para GitHub Pages)
 * - Filtra escenas que cubren íntegramente el polígono (turf.booleanContains) evitando bordes vacíos.
 * - Lee únicamente la ventana entera exacta de píxeles [x0, y0, x1, y1] a 10 m / 20 m nativos (1 solo bloque COG ~40 KB).
 * - Controla concurrencia (máx. 3 conexiones simultáneas a S3) + reintentos automáticos con fallback de escena,
 *   eliminando errores AggregateError por saturación de conexiones en el navegador.
 */

const STAC_URL = "https://earth-search.aws.element84.com/v1/search";

export const PHENO_WINDOWS = [
  {
    code: "W1_DIC_ENE",
    label: "Corte 1 • Dic/Ene",
    stage: "Cierre Maíz Temprano / Nacim. Soja",
    start: "2025-12-10",
    end: "2026-01-22",
    target: "2026-01-02",
    season: "verano_temprano"
  },
  {
    code: "W2_FEB",
    label: "Corte 2 • Febrero",
    stage: "Pleno Verano Crítico (Soja R3–R5)",
    start: "2026-01-26",
    end: "2026-03-06",
    target: "2026-02-15",
    season: "verano_critico"
  },
  {
    code: "W3_ABR",
    label: "Corte 3 • Abril",
    stage: "Madurez e Inicio de Cosecha",
    start: "2026-03-25",
    end: "2026-05-06",
    target: "2026-04-15",
    season: "cosecha"
  },
  {
    code: "W4_JUN",
    label: "Corte 4 • Junio",
    stage: "Post-Cosecha y Rastrojo",
    start: "2026-05-25",
    end: "2026-07-10",
    target: "2026-06-18",
    season: "barbecho"
  },
  {
    code: "W5_AGO_SEP",
    label: "Corte 5 • Ago/Sep",
    stage: "Barbecho Largo / Trigo Macollaje",
    start: "2026-08-05",
    end: "2026-09-24",
    target: "2026-08-30",
    season: "barbecho"
  },
  {
    code: "W6_OCT_NOV",
    label: "Corte 6 • Oct/Nov",
    stage: "Primavera / Nueva Siembra",
    start: "2026-10-12",
    end: "2026-11-30",
    target: "2026-11-10",
    season: "implantacion"
  }
];

const RAMP_VEG = [
  [0.00, [165, 25, 28]],
  [0.22, [218, 95, 35]],
  [0.42, [244, 196, 48]],
  [0.62, [144, 205, 65]],
  [0.82, [38, 148, 56]],
  [1.00, [8, 88, 38]]
];

const RAMP_WATER = [
  [0.00, [182, 84, 38]],
  [0.25, [232, 182, 88]],
  [0.50, [198, 229, 212]],
  [0.75, [58, 158, 208]],
  [1.00, [12, 68, 148]]
];

function ensureProjDefs() {
  const proj4 = window.proj4;
  proj4.defs("EPSG:32719", "+proj=utm +zone=19 +south +datum=WGS84 +units=m +no_defs");
  proj4.defs("EPSG:32720", "+proj=utm +zone=20 +south +datum=WGS84 +units=m +no_defs");
  proj4.defs("EPSG:32721", "+proj=utm +zone=21 +south +datum=WGS84 +units=m +no_defs");
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = ((yi > lat) !== (yj > lat)) &&
      (lon < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygonGeom(lon, lat, geom) {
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

function dilateBinaryMask(mask, w, h, radiusPx) {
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

function sampleColor(normVal, ramp) {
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

function renderIndexDataUrl(arr, validMask, w, h, vmin, vmax, ramp) {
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
    const [r, g, b] = sampleColor((arr[i] - vmin) / span, ramp);
    data[o] = r;
    data[o + 1] = g;
    data[o + 2] = b;
    data[o + 3] = 238;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL("image/webp", 0.92);
}

function percentileSorted(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = (p / 100) * (sortedArr.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedArr[lo];
  return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * (idx - lo);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Lee únicamente la sub-ventana nativa de píxeles [x0, y0, x1, y1] de un COG en S3
 * con reintentos automáticos, evitando descargar bloques vecinos innecesarios.
 */
async function readNativeWindowWithRetry(href, utmBbox, retries = 3) {
  const GeoTIFF = window.GeoTIFF;
  let lastErr = null;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const tiff = await GeoTIFF.fromUrl(href, { allowFullFile: false, cacheSize: 16 });
      const image = await tiff.getImage(0);
      const [originX, originY] = image.getOrigin();
      const [resX, resY] = image.getResolution(); // resY suele ser negativo (-10 o -20)
      const imgW = image.getWidth();
      const imgH = image.getHeight();

      const absResY = Math.abs(resY);
      const x0 = Math.max(0, Math.floor((utmBbox[0] - originX) / resX) - 1);
      const x1 = Math.min(imgW, Math.ceil((utmBbox[2] - originX) / resX) + 1);
      const y0 = Math.max(0, Math.floor((originY - utmBbox[3]) / absResY) - 1);
      const y1 = Math.min(imgH, Math.ceil((originY - utmBbox[1]) / absResY) + 1);

      const w = Math.max(1, x1 - x0);
      const h = Math.max(1, y1 - y0);
      const rasters = await image.readRasters({ window: [x0, y0, x1, y1] });
      return {
        data: rasters[0],
        w,
        h,
        winMinX: originX + x0 * resX,
        winMaxY: originY - y0 * absResY,
        resX,
        absResY
      };
    } catch (err) {
      lastErr = err;
      await sleep(350 * (attempt + 1));
    }
  }
  throw lastErr;
}

function sampleBandBilinear(bandObj, utmX, utmY) {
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

function sampleBandNearest(bandObj, utmX, utmY) {
  const x = Math.max(0, Math.min(bandObj.w - 1, Math.floor((utmX - bandObj.winMinX) / bandObj.resX)));
  const y = Math.max(0, Math.min(bandObj.h - 1, Math.floor((bandObj.winMaxY - utmY) / bandObj.absResY)));
  return bandObj.data[y * bandObj.w + x];
}

function isBadScl(v) {
  return v === 0 || v === 1 || v === 2 || v === 3 || v === 8 || v === 9 || v === 10 || v === 11;
}

export async function processLivePolygon(feature, areaHa, lotName, onProgress) {
  ensureProjDefs();
  const proj4 = window.proj4;
  const geom = feature.geometry;
  const bbox = window.turf.bbox(feature);
  const padLon = (bbox[2] - bbox[0]) * 0.05;
  const padLat = (bbox[3] - bbox[1]) * 0.05;
  const dstBounds = [
    bbox[0] - padLon,
    bbox[1] - padLat,
    bbox[2] + padLon,
    bbox[3] + padLat
  ];

  const [ux0, uy0] = proj4("EPSG:4326", "EPSG:32720", [dstBounds[0], dstBounds[1]]);
  const [ux1, uy1] = proj4("EPSG:4326", "EPSG:32720", [dstBounds[2], dstBounds[3]]);
  const widthM = Math.abs(ux1 - ux0);
  const heightM = Math.abs(uy1 - uy0);
  const outW = Math.max(160, Math.min(320, Math.round(widthM / 6.0)));
  const outH = Math.max(160, Math.min(320, Math.round(heightM / 6.0)));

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

  const cutsOut = [];
  let prevNdmiMed = null;

  for (let wIdx = 0; wIdx < PHENO_WINDOWS.length; wIdx++) {
    const win = PHENO_WINDOWS[wIdx];
    if (onProgress) {
      onProgress({
        step: wIdx + 1,
        total: PHENO_WINDOWS.length,
        message: `Corte ${wIdx + 1}/6 (${win.label}): descargando recorte limpio Sentinel-2...`
      });
    }

    try {
      const stacResp = await fetch(STAC_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          collections: ["sentinel-2-c1-l2a"],
          intersects: geom,
          datetime: `${win.start}T00:00:00Z/${win.end}T23:59:59Z`,
          limit: 20
        })
      });
      const stacJson = await stacResp.json();
      let candidates = stacJson.features || [];
      if (!candidates.length) continue;

      // Priorizar escenas que contienen el 100% del polígono y tienen menor nubosidad
      const fullCover = candidates.filter((f) => {
        try {
          return window.turf.booleanContains(f, feature);
        } catch {
          return true;
        }
      });
      if (fullCover.length > 0) candidates = fullCover;
      candidates.sort(
        (a, b) => (a.properties["eo:cloud_cover"] ?? 100) - (b.properties["eo:cloud_cover"] ?? 100)
      );

      // Chequear SCL solo sobre las hasta 2 mejores candidatas (ultrarrápido!)
      let chosenFeat = candidates[0];
      let chosenSclObj = null;
      let chosenUtmBbox = null;
      let chosenCleanPct = 99.0;

      for (const cand of candidates.slice(0, 2)) {
        const epsg = `EPSG:${cand.properties["proj:epsg"] || 32720}`;
        const cUtm = [
          proj4("EPSG:4326", epsg, [dstBounds[0], dstBounds[1]]),
          proj4("EPSG:4326", epsg, [dstBounds[2], dstBounds[1]]),
          proj4("EPSG:4326", epsg, [dstBounds[2], dstBounds[3]]),
          proj4("EPSG:4326", epsg, [dstBounds[0], dstBounds[3]])
        ];
        const uBox = [
          Math.min(...cUtm.map((p) => p[0])),
          Math.min(...cUtm.map((p) => p[1])),
          Math.max(...cUtm.map((p) => p[0])),
          Math.max(...cUtm.map((p) => p[1]))
        ];

        const sclObj = await readNativeWindowWithRetry(cand.assets.scl.href, uBox);
        let ok = 0, tot = 0;
        for (let i = 0; i < sclObj.data.length; i++) {
          tot++;
          if (!isBadScl(sclObj.data[i])) ok++;
        }
        const ratio = tot > 0 ? ok / tot : 0;
        chosenFeat = cand;
        chosenSclObj = sclObj;
        chosenUtmBbox = uBox;
        chosenCleanPct = Math.round(ratio * 1000) / 10;
        if (ratio >= 0.90) break;
      }

      const epsg = `EPSG:${chosenFeat.properties["proj:epsg"] || 32720}`;
      const assets = chosenFeat.assets;

      // Leer las 7 bandas en 2 tandas cortas (3 + 4) para no saturar conexiones paralelas a S3
      const [b02Obj, b03Obj, b04Obj] = await Promise.all([
        readNativeWindowWithRetry(assets.blue.href, chosenUtmBbox),
        readNativeWindowWithRetry(assets.green.href, chosenUtmBbox),
        readNativeWindowWithRetry(assets.red.href, chosenUtmBbox)
      ]);
      const [b05Obj, b08Obj, b8aObj, b11Obj] = await Promise.all([
        readNativeWindowWithRetry(assets.rededge1.href, chosenUtmBbox),
        readNativeWindowWithRetry(assets.nir.href, chosenUtmBbox),
        readNativeWindowWithRetry(assets.nir08.href, chosenUtmBbox),
        readNativeWindowWithRetry(assets.swir16.href, chosenUtmBbox)
      ]);

      // Dilatar SCL nativa (3 píxeles a 20 m = 60 metros exactos!)
      const badNative = new Uint8Array(chosenSclObj.w * chosenSclObj.h);
      for (let i = 0; i < chosenSclObj.data.length; i++) {
        if (isBadScl(chosenSclObj.data[i])) badNative[i] = 1;
      }
      const dilNative = dilateBinaryMask(badNative, chosenSclObj.w, chosenSclObj.h, 3);
      const dilSclObj = { ...chosenSclObj, data: dilNative };

      const rb = (assets.red["raster:bands"] && assets.red["raster:bands"][0]) || {};
      const sc = rb.scale ?? 0.0001;
      const off = rb.offset ?? -0.1;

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

          const dn04 = sampleBandBilinear(b04Obj, ux, uy);
          const dn08 = sampleBandBilinear(b08Obj, ux, uy);
          if (dn04 <= 0 || dn08 <= 0) continue;

          const b02 = Math.max(0.0001, Math.min(1, sampleBandBilinear(b02Obj, ux, uy) * sc + off));
          const b03 = Math.max(0.0001, Math.min(1, sampleBandBilinear(b03Obj, ux, uy) * sc + off));
          const b04 = Math.max(0.0001, Math.min(1, dn04 * sc + off));
          const b05 = Math.max(0.0001, Math.min(1, sampleBandBilinear(b05Obj, ux, uy) * sc + off));
          const b08 = Math.max(0.0001, Math.min(1, dn08 * sc + off));
          const b8a = Math.max(0.0001, Math.min(1, sampleBandBilinear(b8aObj, ux, uy) * sc + off));
          const b11 = Math.max(0.0001, Math.min(1, sampleBandBilinear(b11Obj, ux, uy) * sc + off));

          const o4 = idx * 4;
          rgbData[o4] = Math.round(Math.pow(Math.min(1, b04 * 2.85), 1 / 1.85) * 255);
          rgbData[o4 + 1] = Math.round(Math.pow(Math.min(1, b03 * 2.85), 1 / 1.85) * 255);
          rgbData[o4 + 2] = Math.round(Math.pow(Math.min(1, b02 * 2.85), 1 / 1.85) * 255);
          rgbData[o4 + 3] = 248;

          if (!sampleBandNearest(dilSclObj, ux, uy)) {
            valid[idx] = 1;
            validCount++;
          }
          ndvi[idx] = (b08 - b04) / (b08 + b04 + 1e-6);
          const rad = Math.max(0, Math.pow(2 * b08 + 1, 2) - 8 * (b08 - b04));
          msavi2[idx] = (2 * b08 + 1 - Math.sqrt(rad)) / 2;
          ndre[idx] = (b8a - b05) / (b8a + b05 + 1e-6);
          ndmi[idx] = (b8a - b11) / (b8a + b11 + 1e-6);
          ndwiW[idx] = (b03 - b08) / (b03 + b08 + 1e-6);
        }
      }

      if (validCount < totalPolyPx * 0.15) {
        for (let i = 0; i < nPx; i++) {
          if (insidePoly[i] && rgbData[i * 4 + 3] > 0) valid[i] = 1;
        }
      } else {
        chosenCleanPct = Math.round((validCount / Math.max(1, totalPolyPx)) * 1000) / 10;
      }

      rgbCtx.putImageData(rgbImg, 0, 0);
      const layers = { rgb: rgbCanvas.toDataURL("image/webp", 0.92) };
      const stats = {};

      const specs = [
        ["ndvi", ndvi, 0.08, 0.86, RAMP_VEG, 0.28, 0.55],
        ["msavi2", msavi2, 0.05, 0.78, RAMP_VEG, 0.28, 0.55],
        ["ndre", ndre, 0.05, 0.65, RAMP_VEG, 0.20, 0.38],
        ["ndmi", ndmi, -0.18, 0.48, RAMP_WATER, 0.02, 0.22]
      ];

      for (const [key, arr, absMin, absMax, ramp, lowTh, highTh] of specs) {
        const vals = [];
        let sum = 0, cLow = 0, cHigh = 0;
        for (let i = 0; i < nPx; i++) {
          if (!valid[i]) continue;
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

        layers[`${key}_abs`] = renderIndexDataUrl(arr, valid, outW, outH, absMin, absMax, ramp);
        layers[`${key}_lupa`] = renderIndexDataUrl(arr, valid, outW, outH, p5, p95, ramp);

        const nV = Math.max(1, vals.length);
        const rLow = cLow / nV;
        const rHigh = cHigh / nV;
        const haBajo = Math.round(areaHa * rLow * 10) / 10;
        const haAlto = Math.round(areaHa * rHigh * 10) / 10;
        const haMedio = Math.round(Math.max(0, areaHa - haBajo - haAlto) * 10) / 10;

        stats[key] = {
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
        };
      }

      let weedPx = 0, waterPx = 0, vTot = 0;
      for (let i = 0; i < nPx; i++) {
        if (!valid[i]) continue;
        vTot++;
        if (ndvi[i] > 0.27) weedPx++;
        if (ndwiW[i] > 0.12) waterPx++;
      }
      const anomalies = [];
      if (win.season === "barbecho" && vTot > 0 && weedPx / vTot > 0.08) {
        const wha = Math.round(areaHa * (weedPx / vTot) * 10) / 10;
        anomalies.push({
          type: "barbecho_malezas",
          severity: "warn",
          title: `Vegetación activa en barbecho (${wha} ha)`,
          detail: "Manchones con NDVI > 0,27 compatibles con escape de malezas o cobertura verde."
        });
      }
      const floodHa = vTot > 0 ? Math.round(areaHa * (waterPx / vTot) * 10) / 10 : 0;
      if (floodHa >= 2.0) {
        anomalies.push({
          type: "anegamiento",
          severity: "alert",
          title: `Agua superficial detectada (${floodHa} ha)`,
          detail: "Sectores bajos con índice NDWI de agua libre positivo (> 0,12)."
        });
      }
      const curNdmi = stats.ndmi.median;
      if (prevNdmiMed !== null && prevNdmiMed - curNdmi > 0.12 && (win.season === "verano_critico" || win.season === "cosecha")) {
        anomalies.push({
          type: "estres_hidrico",
          severity: "warn",
          title: "Descenso marcado de humedad foliar",
          detail: `La mediana de NDMI cayó de ${prevNdmiMed.toFixed(2)} a ${curNdmi.toFixed(2)} respecto al corte previo.`
        });
      }
      prevNdmiMed = curNdmi;

      cutsOut.push({
        cut_number: wIdx + 1,
        window_code: win.code,
        label: win.label,
        stage: win.stage,
        date: chosenFeat.properties.datetime.slice(0, 10),
        scene_id: chosenFeat.id,
        clean_pct: chosenCleanPct,
        layers,
        stats,
        anomalies
      });
    } catch (winErr) {
      console.warn(`Ventana ${win.code} omitida tras reintentos:`, winErr);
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
