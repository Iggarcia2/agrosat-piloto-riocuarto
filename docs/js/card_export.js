/**
 * Generador Client-Side de "Ficha Resumen para WhatsApp" (PNG vertical 1080x1480 de alta nitidez).
 * Combina Foto Color Real + Capa de Índice Activa + Semáforo en Hectáreas + Clima + Sponsor Zonal Río Cuarto.
 */

function loadImg(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function downloadWhatsAppCard({
  field,
  cut,
  layerKey,
  layerTitle,
  isLupa,
  weatherSummary,
  sponsor
}) {
  const W = 1080;
  const H = 1480;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  // Fondo general oscuro-agrícola elegante
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, "#0b1911");
  bgGrad.addColorStop(1, "#12261a");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Encabezado verde esmeralda
  roundRect(ctx, 40, 38, W - 80, 155, 22);
  const headGrad = ctx.createLinearGradient(40, 38, W - 40, 193);
  headGrad.addColorStop(0, "#14532d");
  headGrad.addColorStop(1, "#166534");
  ctx.fillStyle = headGrad;
  ctx.fill();

  ctx.fillStyle = "#86efac";
  ctx.font = "700 22px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.fillText("🛰️ AGROSAT • PILOTO DEPARTAMENTO RÍO CUARTO", 74, 84);

  ctx.fillStyle = "#ffffff";
  ctx.font = "800 40px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.fillText(field.name, 74, 134);

  ctx.fillStyle = "#d1fae5";
  ctx.font = "500 23px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.fillText(`${field.zone}  •  Superficie: ${field.area_ha} ha  •  Fecha imagen: ${cut.date}`, 74, 172);

  // Sub-barra de etapa fenológica
  roundRect(ctx, 40, 214, W - 80, 68, 14);
  ctx.fillStyle = "#1a3324";
  ctx.fill();
  ctx.fillStyle = "#fde047";
  ctx.font = "700 23px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.fillText(`${cut.label}: ${cut.stage}`, 68, 256);
  ctx.fillStyle = "#a7f3d0";
  ctx.textAlign = "right";
  ctx.fillText(`Cielo limpio en lote: ${cut.clean_pct}%`, W - 68, 256);
  ctx.textAlign = "left";

  // Cargar imágenes RGB y Capa de Índice
  const rgbSrc = cut.layers.rgb;
  const idxMapKey = layerKey === "rgb"
    ? (isLupa ? "ndvi_lupa" : "ndvi_abs")
    : `${layerKey}_${isLupa ? "lupa" : "abs"}`;
  const idxSrc = cut.layers[idxMapKey] || cut.layers.ndvi_lupa;

  const [imgRgb, imgIdx] = await Promise.all([loadImg(rgbSrc), loadImg(idxSrc)]);

  const boxW = 482;
  const boxH = 482;
  const boxY = 306;

  // Caja Izquierda: RGB
  roundRect(ctx, 40, boxY, boxW, boxH + 58, 18);
  ctx.fillStyle = "#09130d";
  ctx.fill();
  ctx.strokeStyle = "#2b4c38";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "700 23px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.fillText("📷 Vista Color Real (10 m)", 64, boxY + 38);

  const drawContained = (img, x, y, w, h) => {
    const scale = Math.min((w - 28) / img.width, (h - 28) / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  };
  drawContained(imgRgb, 40, boxY + 52, boxW, boxH);

  // Caja Derecha: Índice
  const rightX = W - 40 - boxW;
  roundRect(ctx, rightX, boxY, boxW, boxH + 58, 18);
  ctx.fillStyle = "#09130d";
  ctx.fill();
  ctx.strokeStyle = "#2b4c38";
  ctx.stroke();

  const effKey = layerKey === "rgb" ? "ndvi" : layerKey;
  const effLabel = layerKey === "rgb" ? "Vigor y Malezas (NDVI)" : layerTitle;
  ctx.fillStyle = "#86efac";
  ctx.fillText(`🌿 ${effLabel} ${isLupa ? "(Lupa)" : ""}`, rightX + 24, boxY + 38);
  drawContained(imgIdx, rightX, boxY + 52, boxW, boxH);

  // Bloque Semáforo en Hectáreas
  const semY = 876;
  roundRect(ctx, 40, semY, W - 80, 250, 18);
  ctx.fillStyle = "#162d20";
  ctx.fill();

  const st = cut.stats[effKey] || cut.stats.ndvi;
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 26px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.fillText(`Semáforo de Superficie en Hectáreas — Promedio lote: ${st.mean.toFixed(2)}`, 68, semY + 46);

  // Barra apilada horizontal
  const barX = 68, barY = semY + 72, barW = W - 136, barH = 34;
  roundRect(ctx, barX, barY, barW, barH, 10);
  ctx.save();
  ctx.clip();
  const wAlto = (st.pct_alto / 100) * barW;
  const wMedio = (st.pct_medio / 100) * barW;
  const wBajo = Math.max(0, barW - wAlto - wMedio);

  ctx.fillStyle = "#22c55e";
  ctx.fillRect(barX, barY, wAlto, barH);
  ctx.fillStyle = "#eab308";
  ctx.fillRect(barX + wAlto, barY, wMedio, barH);
  ctx.fillStyle = "#ef4444";
  ctx.fillRect(barX + wAlto + wMedio, barY, wBajo, barH);
  ctx.restore();

  // Tres columnas de métricas en ha
  const cols = [
    ["🟢 ESTADO ALTO", `${st.ha_alto} ha (${st.pct_alto}%)`, "#4ade80"],
    ["🟡 ESTADO MEDIO", `${st.ha_medio} ha (${st.pct_medio}%)`, "#facc15"],
    ["🔴 BAJO / REVISAR", `${st.ha_bajo} ha (${st.pct_bajo}%)`, "#f87171"]
  ];
  cols.forEach(([lbl, val, col], i) => {
    const cx = 68 + i * 325;
    ctx.fillStyle = col;
    ctx.font = "700 21px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.fillText(lbl, cx, semY + 152);
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 34px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.fillText(val, cx, semY + 198);
  });

  // Línea agrometeorológica si está cargada
  if (weatherSummary) {
    ctx.fillStyle = "#bbf7d0";
    ctx.font = "500 21px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.fillText(`🌧️ ${weatherSummary}`, 68, semY + 234);
  }

  // Bloque Patrocinador Zonal Río Cuarto
  const spY = 1152;
  roundRect(ctx, 40, spY, W - 80, 232, 20);
  ctx.fillStyle = "#fefce8";
  ctx.fill();
  ctx.strokeStyle = "#facc15";
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = "#854d0e";
  ctx.font = "800 20px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.fillText("ESPACIO PATROCINADO EXCLUSIVO • NODO DEPARTAMENTO RÍO CUARTO", 72, spY + 42);

  ctx.fillStyle = "#1c1917";
  ctx.font = "800 32px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.fillText(sponsor.brand, 72, spY + 90);

  ctx.fillStyle = "#44403c";
  ctx.font = "500 23px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.fillText(sponsor.headline, 72, spY + 132);

  ctx.fillStyle = "#15803d";
  ctx.font = "700 24px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.fillText(`📲 ${sponsor.ctaText}`, 72, spY + 182);

  // Pie legal exigido por ESA Copernicus
  ctx.fillStyle = "#94a3b8";
  ctx.font = "400 18px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(
    "Contiene datos modificados de Copernicus Sentinel (2025–2026) • Generado gratis en AgroSat Piloto Río Cuarto",
    W / 2,
    1436
  );

  // Descargar PNG listo para reenviar por WhatsApp
  const link = document.createElement("a");
  const safeName = field.name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  link.download = `ficha_${safeName}_${cut.date}.png`;
  link.href = canvas.toDataURL("image/png");
  document.body.appendChild(link);
  link.click();
  link.remove();
}
