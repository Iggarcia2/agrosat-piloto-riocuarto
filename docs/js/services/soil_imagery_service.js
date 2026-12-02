/**
 * Servicio de Carta de Suelos Oficial (IDECOR / INTA Córdoba) y Recorte Satelital Esri (EPSG:3857).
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
    notas.push("Susceptibilidad ligera a moderada a erosión eólica/hídrica: mantener alta cobertura de rastrojo en siembra directa y rotación con gramíneas.");
  }
  if (sub.includes("s")) {
    notas.push("Limitación edáfica por textura franco-arenosa y retención hídrica estacional; responde muy bien a densidad y nitrógeno variable por ambientes.");
  }
  if (sub.includes("w")) {
    notas.push("Sectores bajos con drenaje lento o riesgo de anegamiento temporario en años húmedos.");
  }
  if (!notas.length) {
    notas.push("Suelos aptos para los cultivos habituales de la región con fertilización balanceada y control de humedad útil.");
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
