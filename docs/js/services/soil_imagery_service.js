/**
 * Servicio de Carta de Suelos Oficial (IDECOR / INTA Córdoba) y Recorte Satelital Esri (EPSG:3857).
 * Solo expone atributos efectivamente retornados por el servidor WFS oficial (sin valores inventados).
 */

import { ENDPOINTS } from "../config/region_pilot.js";
import { fetchJsonWithTimeout, loadImageCors } from "./http_client.js";

const ORIGIN_SHIFT = 20037508.342789244;

export function lonLatTo3857(lon, lat) {
  const x = (lon * ORIGIN_SHIFT) / 180.0;
  let y = Math.log(Math.tan(((90.0 + lat) * Math.PI) / 360.0)) / (Math.PI / 180.0);
  y = (y * ORIGIN_SHIFT) / 180.0;
  return [x, y];
}

export async function fetchEsriSatelliteCanvas(minLon, minLat, maxLon, maxLat, widthPx, heightPx, marginFactor = 0.22) {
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
    `${ENDPOINTS.esriExport}?bbox=${boxMinX.toFixed(2)},${boxMinY.toFixed(2)},${boxMaxX.toFixed(2)},${boxMaxY.toFixed(2)}` +
    `&bboxSR=3857&imageSR=3857&size=${widthPx},${heightPx}&format=jpg&f=image`;

  let satImg = null;
  try {
    satImg = await loadImageCors(url, 15000);
  } catch (err) {
    console.warn("Fondo satelital Esri no disponible temporalmente:", err.message);
  }

  const toXY = (lon, lat) => {
    const [mx, my] = lonLatTo3857(lon, lat);
    return [((mx - boxMinX) / spanX) * widthPx, ((boxMaxY - my) / spanY) * heightPx];
  };

  const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
  const pxPerMeter = widthPx / Math.max(1, spanX * Math.cos(midLatRad));
  return { satImg, toXY, pxPerMeter };
}

export async function fetchIntaSoilForPoint(lon, lat) {
  const cql = encodeURIComponent(`INTERSECTS(geom,POINT(${lon} ${lat}))`);
  const url50k =
    `${ENDPOINTS.idecorWfs}?service=WFS&version=1.0.0&request=GetFeature` +
    `&typeName=idecor:carta_suelo_50mil_2025&outputFormat=application/json&maxFeatures=1&cql_filter=${cql}`;
  const url500k =
    `${ENDPOINTS.idecorWfs}?service=WFS&version=1.0.0&request=GetFeature` +
    `&typeName=idecor:carta_suelo_500mil_completa_2024&outputFormat=application/json&maxFeatures=1&cql_filter=${cql}`;

  let p50 = null;
  let p500 = null;
  const [r50, r500] = await Promise.allSettled([
    fetchJsonWithTimeout(url50k, {}, 10000),
    fetchJsonWithTimeout(url500k, {}, 10000)
  ]);
  if (r50.status === "fulfilled" && r50.value?.features?.length) {
    p50 = r50.value.features[0].properties;
  }
  if (r500.status === "fulfilled" && r500.value?.features?.length) {
    p500 = r500.value.features[0].properties;
  }

  if (!p50 && !p500) {
    return {
      available: false,
      simbolo: "No informado",
      tipoSuelo: "Sin datos retornados por el servicio WFS oficial (IDECOR / INTA) en esta coordenada",
      capUso: "No informado",
      ip: null,
      au2m: "No informado",
      descripcion: "No se obtuvo cartografía edáfica oficial para este punto en el momento de la consulta.",
      manejo: "Fuente consultada: WFS IDECOR / INTA Córdoba."
    };
  }

  const pct1 = p500?.["1_porcentaje"] ? ` (${p500["1_porcentaje"]}%)` : "";
  const tipoSuelo =
    p50?.nombre ||
    (p500?.componen_1
      ? `${p500.unidad || "Unidad cartográfica"}: ${p500.componen_1}${pct1}`
      : p500?.unidad || "Unidad cartográfica sin nombre detallado en carta");

  const capUso = p50?.cu || p500?.cap_uso || "No informado";
  const rawIp = p50?.ip ?? p500?.ip ?? null;
  const ip = rawIp !== null && rawIp !== "" ? rawIp : null;
  const au2m = p50?.au_2m ? `${p50.au_2m} mm (a 2 m)` : "No informado en carta";
  const simbolo = p50?.simbolo || p500?.simbolo || "No informado";
  const escalaFuente = p50 ? "Carta 1:50.000 (2025)" : "Carta 1:500.000 (2024)";

  const descParts = [];
  if (p500?.paisaje) descParts.push(`Paisaje: ${p500.paisaje}.`);
  if (p500?.pendiente) descParts.push(`Pendiente: ${p500.pendiente}.`);
  if (p500?.text_super) {
    const subTex = p500.text_subsu ? ` y subsuperficial ${p500.text_subsu.toLowerCase()}` : "";
    descParts.push(`Textura superficial ${p500.text_super.toLowerCase()}${subTex}.`);
  }
  if (p500?.drenaje_1) descParts.push(`Drenaje: ${p500.drenaje_1.toLowerCase()}.`);
  const descripcion = descParts.length
    ? descParts.join(" ")
    : "Atributos físicos detallados no informados en la unidad cartográfica consultada.";

  const sub = String(p50?.subclase || p500?.subclase || (capUso !== "No informado" ? capUso : "")).toLowerCase();
  const limitantes = [];
  if (sub.includes("e")) limitantes.push("limitante por susceptibilidad a erosión (subclase 'e')");
  if (sub.includes("s")) limitantes.push("limitante edáfica en zona radicular/retención hídrica (subclase 's')");
  if (sub.includes("w")) limitantes.push("limitante por exceso hídrico o drenaje lento (subclase 'w')");
  if (sub.includes("c")) limitantes.push("limitante climática zonal (subclase 'c')");

  const manejo = limitantes.length
    ? `Limitantes registradas en carta oficial: ${limitantes.join("; ")}. Fuente: ${escalaFuente} — IDECOR / INTA Córdoba.`
    : `Fuente oficial consultada: ${escalaFuente} — IDECOR / INTA Córdoba.`;

  return {
    available: true,
    simbolo,
    tipoSuelo,
    capUso,
    ip,
    au2m,
    descripcion,
    manejo
  };
}
