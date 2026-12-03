/**
 * Maquetador modular en jsPDF (A4 Horizontal) para el Informe Técnico Multi-Lote.
 * Divide cada plantilla de página en su propia función de responsabilidad única.
 */

import { fetchIntaSoilForPoint } from "../services/soil_imagery_service.js";
import { describeObservedCanopy } from "../domain/spectral_math.js";
import { buildNutritionDiagnosis } from "../domain/zoning_nutrition.js";
import {
  buildAmbientacionForField,
  renderNdviEvolutionChart,
  renderFarmOverviewCroquis
} from "./report_canvases.js";

const PW = 297;
const PH = 210;
const MARGIN = 14;
const CONTENT_W = PW - MARGIN * 2;

function drawFittedSingleLine(doc, text, x, y, maxWidthMm, startFontSize, minFontSize = 9.5) {
  let sz = startFontSize;
  doc.setFontSize(sz);
  while (sz > minFontSize && doc.getTextWidth(text) > maxWidthMm) {
    sz -= 0.5;
    doc.setFontSize(sz);
  }
  if (doc.getTextWidth(text) > maxWidthMm) {
    doc.text(doc.splitTextToSize(text, maxWidthMm)[0], x, y);
  } else {
    doc.text(text, x, y);
  }
}

function drawPageHeader(doc) {
  doc.setFillColor(246, 247, 245);
  doc.rect(0, 0, PW, PH, "F");
  doc.setFillColor(20, 83, 45);
  doc.rect(0, 0, PW, 15.5, "F");
  doc.setTextColor(220, 252, 231);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.text("SURCOVISTA  •  INFORME TÉCNICO DE AMBIENTACIÓN Y SUELOS", MARGIN, 10.2);
  doc.text(`Emisión: ${new Date().toLocaleDateString("es-AR")}`, PW - MARGIN, 10.2, { align: "right" });
}

function drawPageFooter(doc, topLine, bottomLine, pageNum, totalPages, topGreen = false) {
  doc.setDrawColor(203, 213, 225);
  doc.line(MARGIN, 185, PW - MARGIN, 185);
  doc.setFont("helvetica", "bold");
  if (topGreen) doc.setTextColor(22, 101, 52);
  else doc.setTextColor(15, 23, 42);
  drawFittedSingleLine(doc, topLine, MARGIN, 191.5, 215, 9.1, 8);

  doc.setFont("helvetica", "normal");
  doc.setTextColor(100, 116, 139);
  drawFittedSingleLine(doc, bottomLine, MARGIN, 197, 215, 8.4, 7.5);
  doc.setFontSize(8.5);
  doc.text(`Página ${pageNum} de ${totalPages}`, PW - MARGIN, 197, { align: "right" });
}

function drawCoverSummaryPage(doc, { enriched, croquisUrl, farmName, localityName, advisorName, advisorContact, totalPages }) {
  drawPageHeader(doc);

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  const coverHeading = farmName
    ? `INFORME DE AMBIENTACIÓN DE LOTES — ${farmName.toUpperCase()}`
    : "INFORME DE AMBIENTACIÓN DE LOTES";
  drawFittedSingleLine(
    doc,
    coverHeading,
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

  let tblY = 69;
  const colW = [56, 26, 26, 26, 26];
  const headers = ["Lote Analizado", "Baja (ha)", "Media (ha)", "Alta (ha)", "Total (ha)"];

  doc.setFillColor(22, 101, 52);
  doc.rect(MARGIN, tblY, LEFT_COL_W, 8, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  let cx = MARGIN;
  headers.forEach((h, idx) => {
    doc.text(h, idx === 0 ? cx + 3 : cx + colW[idx] - 2.5, tblY + 5.5, { align: idx === 0 ? "left" : "right" });
    cx += colW[idx];
  });
  tblY += 8;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.8);
  enriched.slice(0, 10).forEach(({ field, amb }, rIdx) => {
    doc.setFillColor(rIdx % 2 === 0 ? 255 : 241, rIdx % 2 === 0 ? 255 : 245, rIdx % 2 === 0 ? 255 : 249);
    doc.rect(MARGIN, tblY, LEFT_COL_W, 7.2, "F");
    doc.setDrawColor(203, 213, 225);
    doc.rect(MARGIN, tblY, LEFT_COL_W, 7.2, "S");

    doc.setTextColor(15, 23, 42);
    doc.text(doc.splitTextToSize(field.name, colW[0] - 5)[0], MARGIN + 3, tblY + 5);
    doc.text(amb.haBajo.toFixed(2), MARGIN + 56 + 23.5, tblY + 5, { align: "right" });
    doc.text(amb.haMedio.toFixed(2), MARGIN + 82 + 23.5, tblY + 5, { align: "right" });
    doc.text(amb.haAlto.toFixed(2), MARGIN + 108 + 23.5, tblY + 5, { align: "right" });
    doc.setFont("helvetica", "bold");
    doc.text(field.area_ha.toFixed(2), MARGIN + 134 + 23.5, tblY + 5, { align: "right" });
    doc.setFont("helvetica", "normal");
    tblY += 7.2;
  });

  doc.setFillColor(134, 239, 172);
  doc.rect(MARGIN, tblY, LEFT_COL_W, 8, "FD");
  doc.setFont("helvetica", "bold");
  doc.setTextColor(6, 78, 59);
  doc.text("TOTAL CAMPO (ha)", MARGIN + 3, tblY + 5.5);
  doc.text(sumBajo.toFixed(2), MARGIN + 56 + 23.5, tblY + 5.5, { align: "right" });
  doc.text(sumMedio.toFixed(2), MARGIN + 82 + 23.5, tblY + 5.5, { align: "right" });
  doc.text(sumAlto.toFixed(2), MARGIN + 108 + 23.5, tblY + 5.5, { align: "right" });
  doc.text(sumTot.toFixed(2), MARGIN + 134 + 23.5, tblY + 5.5, { align: "right" });
  tblY += 12.5;

  const pB = Math.round((sumBajo / Math.max(0.01, sumTot)) * 100);
  const pM = Math.round((sumMedio / Math.max(0.01, sumTot)) * 100);
  const pA = Math.max(0, 100 - pB - pM);
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  const distTxt = `Distribución productiva global: Baja ${pB}% (${sumBajo.toFixed(1)} ha)  •  Media ${pM}% (${sumMedio.toFixed(1)} ha)  •  Alta ${pA}% (${sumAlto.toFixed(1)} ha).`;
  doc.text(doc.splitTextToSize(distTxt, LEFT_COL_W), MARGIN, tblY);

  const mapRightX = 181;
  const mapRightW = PW - MARGIN - mapRightX;
  doc.addImage(croquisUrl, "JPEG", mapRightX, 44, mapRightW, 74);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  doc.text("Ubicación satelital de lotes analizados", mapRightX + mapRightW / 2, 122, { align: "center" });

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

  drawPageFooter(
    doc,
    advisorName || "Departamento Técnico Surcovista",
    advisorContact || "Informe generado con datos Sentinel-2 (ESA), Esri World Imagery y Carta de Suelos INTA / IDECOR",
    1,
    totalPages,
    false
  );
}

function drawLotZoningAndSoilPage(doc, item, { farmName, advisorName, pageNum, totalPages }) {
  const { field, amb, soil, nutri, rotation } = item;
  doc.addPage("a4", "landscape");
  drawPageHeader(doc);

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  drawFittedSingleLine(doc, `${field.name}  —  ${field.area_ha.toFixed(2)} has`, MARGIN, 26.5, CONTENT_W, 16, 11);

  doc.setFontSize(9.5);
  doc.setFont("helvetica", "bold");
  doc.text("Rotación declarada:", MARGIN, 33.5);
  doc.setFont("helvetica", "normal");
  const rotLabel = !rotation || rotation === "No declarada" ? "No declarada por el usuario" : rotation;
  doc.text(rotLabel, MARGIN + 35, 33.5);

  doc.setFont("helvetica", "bold");
  doc.text("Tipo de suelo (INTA):", MARGIN, 39.2);
  doc.setFont("helvetica", "normal");
  const soilLines = doc.splitTextToSize(soil.tipoSuelo, CONTENT_W - 37).slice(0, 2);
  doc.text(soilLines, MARGIN + 37, 39.2);
  const extraSoilOffset = soilLines.length > 1 ? 4.2 : 0;

  const ipLabel = soil.ip !== null && soil.ip !== undefined ? `${soil.ip}/100` : "No informado";
  doc.setFont("helvetica", "bold");
  doc.setTextColor(22, 101, 52);
  drawFittedSingleLine(
    doc,
    `Capacidad de Uso: ${soil.capUso}   •   Índice Productividad (IP): ${ipLabel}   •   Agua Útil: ${soil.au2m}   •   Unidad: ${soil.simbolo}`,
    MARGIN,
    45 + extraSoilOffset,
    CONTENT_W,
    9.3,
    8
  );

  const bodyTopY = 50 + extraSoilOffset;
  const mapH = 115 - extraSoilOffset;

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

  const rx = 147;
  const rightColW = PW - MARGIN - rx;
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

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.3);
  doc.setTextColor(30, 41, 59);
  doc.text(doc.splitTextToSize(soil.descripcion, 69).slice(0, 7), 213, ry + 4);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.3);
  doc.setTextColor(15, 23, 42);
  doc.text(doc.splitTextToSize(soil.manejo, rightColW).slice(0, 4), rx, ry + 34);

  const nbx = rx, nby = 114, nbh = 56;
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

  drawPageFooter(
    doc,
    `${farmName || "Establecimiento"}  •  ${field.name}`,
    advisorName || "Surcovista • Río Cuarto, Córdoba",
    pageNum,
    totalPages,
    true
  );
}

function drawLotSixCutsHistoryPage(doc, item, { farmName, advisorName, pageNum, totalPages }) {
  const { field, chartUrl, nutri } = item;
  doc.addPage("a4", "landscape");
  drawPageHeader(doc);

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  drawFittedSingleLine(doc, `${field.name} — Evolución y nutrición en los 6 registros`, MARGIN, 27, CONTENT_W, 15.5, 11);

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
    { h: "Cobertura observada (NDVI)", w: 91, a: "left" },
    { h: "NDVI", w: 20, a: "right" },
    { h: "NDRE", w: 20, a: "right" },
    { h: "NDRE bajo (ha)", w: 34, a: "right" },
    { h: "Medio (ha)", w: 28, a: "right" },
    { h: "Alto (ha)", w: 28, a: "right" }
  ];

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
    doc.setFillColor(rIdx % 2 === 0 ? 255 : 241, rIdx % 2 === 0 ? 255 : 245, rIdx % 2 === 0 ? 255 : 249);
    doc.rect(MARGIN, ty, CONTENT_W, 7.5, "F");
    doc.setDrawColor(203, 213, 225);
    doc.rect(MARGIN, ty, CONTENT_W, 7.5, "S");

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.6);
    doc.setTextColor(inactive ? 100 : 15, inactive ? 116 : 23, inactive ? 139 : 42);
    const obsCanopy = describeObservedCanopy(cut.stats.ndvi.mean);
    const stage = doc.splitTextToSize(obsCanopy + (inactive ? " *" : ""), cols[2].w - 5)[0];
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
      "* Registro con baja cobertura vegetal verde (NDVI < 0,50): el índice NDRE no es representativo de nutrición de cultivo.",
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
  const diagW = PW - MARGIN - dx;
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

  drawPageFooter(
    doc,
    `${farmName || "Establecimiento"}  •  ${field.name}`,
    advisorName || "Surcovista • Río Cuarto, Córdoba",
    pageNum,
    totalPages,
    true
  );
}

export async function generatePaidMultiLotPdf({
  selectedFields,
  farmName,
  localityName,
  advisorName,
  advisorContact,
  rotationsByLot,
  onStatus
}) {
  if (!window.jspdf?.jsPDF) {
    throw new Error("Librería jsPDF no cargada.");
  }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

  const enriched = [];
  for (let i = 0; i < selectedFields.length; i++) {
    const f = selectedFields[i];
    if (onStatus) {
      onStatus(`Procesando imagen satelital, ambientación y suelos INTA de "${f.name}" (${i + 1}/${selectedFields.length})...`);
    }
    const [amb, soil] = await Promise.all([
      buildAmbientacionForField(f),
      fetchIntaSoilForPoint(f.centroid[0], f.centroid[1])
    ]);
    enriched.push({
      field: f,
      amb,
      soil,
      chartUrl: renderNdviEvolutionChart(f.cuts),
      nutri: buildNutritionDiagnosis(f),
      rotation: rotationsByLot[f.id] || "No declarada"
    });
  }

  if (onStatus) {
    onStatus("Generando mapa satelital general de ubicación y ensamblando páginas PDF...");
  }
  const croquisUrl = await renderFarmOverviewCroquis(enriched);
  const totalPages = 1 + enriched.length * 2;

  drawCoverSummaryPage(doc, {
    enriched,
    croquisUrl,
    farmName,
    localityName,
    advisorName,
    advisorContact,
    totalPages
  });

  enriched.forEach((item, idx) => {
    drawLotZoningAndSoilPage(doc, item, {
      farmName,
      advisorName,
      pageNum: idx * 2 + 2,
      totalPages
    });
    drawLotSixCutsHistoryPage(doc, item, {
      farmName,
      advisorName,
      pageNum: idx * 2 + 3,
      totalPages
    });
  });

  const safeFarm = (farmName || "campo").toLowerCase().replace(/[^a-z0-9]+/g, "_");
  doc.save(`Informe_Ambientacion_${safeFarm}_${enriched.length}_lotes.pdf`);
}
