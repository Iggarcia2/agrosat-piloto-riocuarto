/**
 * Renderizadores gráficos en <canvas> para informes (Mapa de Ambientación 3 Zonas,
 * Croquis Satelital General y Curva Conjunta NDVI + NDRE).
 */

import { loadImageCors } from "../services/http_client.js";
import { fetchEsriSatelliteCanvas } from "../services/soil_imagery_service.js";
import {
  decodeVegScoreFromRgba,
  gaussianBlurMasked,
  classifyThreeProductivityZones
} from "../domain/zoning_nutrition.js";

const ZONE_RGB = {
  1: [228, 86, 52],   // Bajo / Malo
  2: [248, 234, 162], // Medio / Regular
  3: [34, 166, 58]    // Alto / Bueno
};

function drawNorthArrowBadge(ctx) {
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
}

function drawMetricScaleBar(ctx, widthPx, heightPx, pxPerMeter) {
  const niceSteps = [100, 200, 250, 500, 1000];
  let stepM = 250;
  for (const s of niceSteps) {
    if (s * pxPerMeter <= 115) stepM = s;
  }
  const stepPx = Math.round(stepM * pxPerMeter);
  const barCenterX = Math.round(widthPx / 2);
  const barY = heightPx - 14;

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
}

export async function buildAmbientacionForField(field) {
  const W = 560;
  const H = 480;

  const cutsToUse = field.cuts.filter((c) => (c.stats?.ndvi?.mean ?? 0) >= 0.30);
  const effectiveCuts = cutsToUse.length >= 2 ? cutsToUse : field.cuts;

  const coords = field.image_coordinates;
  const imgMinLon = coords[0][0], imgMaxLon = coords[1][0];
  const imgMinLat = coords[2][1], imgMaxLat = coords[0][1];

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
    const img = await loadImageCors(src);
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
      const sc = decodeVegScoreFromRgba(data[i * 4], data[i * 4 + 1]);
      accum[i] += sc * wCut;
      weightSum[i] += wCut;
    }
  }

  const meanScore = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (polyMask[i] && weightSum[i] > 0) meanScore[i] = accum[i] / weightSum[i];
  }

  const smooth = gaussianBlurMasked(meanScore, polyMask, W, H, 10);
  const zoning = classifyThreeProductivityZones(smooth, polyMask, field.area_ha);
  const { zoneMap } = zoning;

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
  const ZONE_ALPHA = 0.68;

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const idx = y * W + x;
      const z = zoneMap[idx];
      const o = idx * 4;

      if (z === 0) {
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
        const c = ZONE_RGB[z];
        d[o] = Math.round(c[0] * ZONE_ALPHA + d[o] * (1 - ZONE_ALPHA));
        d[o + 1] = Math.round(c[1] * ZONE_ALPHA + d[o + 1] * (1 - ZONE_ALPHA));
        d[o + 2] = Math.round(c[2] * ZONE_ALPHA + d[o + 2] * (1 - ZONE_ALPHA));
        d[o + 3] = 255;
      }
    }
  }
  ctx.putImageData(imgOut, 0, 0);

  drawNorthArrowBadge(ctx);
  drawMetricScaleBar(ctx, W, H, bg.pxPerMeter);

  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, H - 2);

  return {
    mapDataUrl: outCanvas.toDataURL("image/jpeg", 0.93),
    haBajo: zoning.haBajo,
    haMedio: zoning.haMedio,
    haAlto: zoning.haAlto,
    pctBajo: zoning.pctBajo,
    pctMedio: zoning.pctMedio,
    pctAlto: zoning.pctAlto
  };
}

export function renderNdviEvolutionChart(cuts) {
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

export async function renderFarmOverviewCroquis(enrichedLots) {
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
