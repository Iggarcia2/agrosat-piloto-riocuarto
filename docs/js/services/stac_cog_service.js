/**
 * Servicio Satelital STAC + Lectura de Bloques COG en AWS S3 (Sentinel-2 Collection 1 L2A).
 * Incluye soporte para todas las fajas UTM de Argentina continental (zonas 18S a 22S)
 * y selección automática de pirámides COG (overviews) para campos grandes (> 5.000 ha).
 */

import { ENDPOINTS } from "../config/region_pilot.js";
import { fetchJsonWithTimeout, sleepMs } from "./http_client.js";
import { isBadSclClass } from "../domain/spectral_math.js";

export function ensureArgentineUtmDefs() {
  const proj4 = window.proj4;
  if (!proj4) throw new Error("Librería proj4 no cargada.");
  for (let zone = 18; zone <= 22; zone++) {
    proj4.defs(`EPSG:327${zone}`, `+proj=utm +zone=${zone} +south +datum=WGS84 +units=m +no_defs`);
  }
}

export function computeUtmBbox(dstBounds4326, epsgCode) {
  const proj4 = window.proj4;
  const corners = [
    proj4("EPSG:4326", epsgCode, [dstBounds4326[0], dstBounds4326[1]]),
    proj4("EPSG:4326", epsgCode, [dstBounds4326[2], dstBounds4326[1]]),
    proj4("EPSG:4326", epsgCode, [dstBounds4326[2], dstBounds4326[3]]),
    proj4("EPSG:4326", epsgCode, [dstBounds4326[0], dstBounds4326[3]])
  ];
  return [
    Math.min(...corners.map((p) => p[0])),
    Math.min(...corners.map((p) => p[1])),
    Math.max(...corners.map((p) => p[0])),
    Math.max(...corners.map((p) => p[1]))
  ];
}

export async function searchSentinelCandidates(feature, win) {
  const stacJson = await fetchJsonWithTimeout(
    ENDPOINTS.stacSearch,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        collections: ["sentinel-2-c1-l2a"],
        intersects: feature.geometry,
        datetime: `${win.start}T00:00:00Z/${win.end}T23:59:59Z`,
        limit: 20
      })
    },
    18000
  );

  let candidates = stacJson.features || [];
  if (!candidates.length) return [];

  const fullCover = candidates.filter((f) => {
    try {
      return window.turf.booleanContains(f, feature);
    } catch {
      return true;
    }
  });
  if (fullCover.length > 0) candidates = fullCover;

  return candidates.sort(
    (a, b) => (a.properties["eo:cloud_cover"] ?? 100) - (b.properties["eo:cloud_cover"] ?? 100)
  );
}

export async function readNativeCogWindowWithRetry(href, utmBbox, retries = 3, maxWindowPx = 900) {
  const GeoTIFF = window.GeoTIFF;
  if (!GeoTIFF) throw new Error("Librería GeoTIFF no cargada.");

  let lastErr = null;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const tiff = await GeoTIFF.fromUrl(href, { allowFullFile: false, cacheSize: 24 });
      const baseImage = await tiff.getImage(0);
      const [originX, originY] = baseImage.getOrigin();
      const [baseResX, baseResY] = baseImage.getResolution();
      const absBaseResY = Math.abs(baseResY);
      const baseW = baseImage.getWidth();
      const baseH = baseImage.getHeight();

      const estFullW = (utmBbox[2] - utmBbox[0]) / baseResX;
      const estFullH = (utmBbox[3] - utmBbox[1]) / absBaseResY;

      let targetImage = baseImage;
      if (Math.max(estFullW, estFullH) > maxWindowPx) {
        const imgCount = await tiff.getImageCount();
        for (let idx = 1; idx < imgCount; idx++) {
          const candImg = await tiff.getImage(idx);
          const scale = baseW / candImg.getWidth();
          targetImage = candImg;
          if (Math.max(estFullW, estFullH) / scale <= maxWindowPx) {
            break;
          }
        }
      }

      const imgW = targetImage.getWidth();
      const imgH = targetImage.getHeight();
      const resX = baseResX * (baseW / imgW);
      const absResY = absBaseResY * (baseH / imgH);

      const x0 = Math.max(0, Math.floor((utmBbox[0] - originX) / resX) - 1);
      const x1 = Math.min(imgW, Math.ceil((utmBbox[2] - originX) / resX) + 1);
      const y0 = Math.max(0, Math.floor((originY - utmBbox[3]) / absResY) - 1);
      const y1 = Math.min(imgH, Math.ceil((originY - utmBbox[1]) / absResY) + 1);

      const w = Math.max(1, x1 - x0);
      const h = Math.max(1, y1 - y0);
      const rasters = await targetImage.readRasters({ window: [x0, y0, x1, y1] });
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
      await sleepMs(350 * (attempt + 1));
    }
  }
  throw lastErr;
}

export async function selectCleanestCandidate(candidates, dstBounds4326) {
  let chosenFeat = candidates[0];
  let chosenSclObj = null;
  let chosenUtmBbox = null;
  let chosenCleanPct = 99.0;

  for (const cand of candidates.slice(0, 2)) {
    const epsg = `EPSG:${cand.properties["proj:epsg"] || 32720}`;
    const uBox = computeUtmBbox(dstBounds4326, epsg);
    const sclObj = await readNativeCogWindowWithRetry(cand.assets.scl.href, uBox);

    let ok = 0;
    for (let i = 0; i < sclObj.data.length; i++) {
      if (!isBadSclClass(sclObj.data[i])) ok++;
    }
    const ratio = sclObj.data.length > 0 ? ok / sclObj.data.length : 0;

    chosenFeat = cand;
    chosenSclObj = sclObj;
    chosenUtmBbox = uBox;
    chosenCleanPct = Math.round(ratio * 1000) / 10;
    if (ratio >= 0.90) break;
  }

  return { chosenFeat, chosenSclObj, chosenUtmBbox, chosenCleanPct };
}
