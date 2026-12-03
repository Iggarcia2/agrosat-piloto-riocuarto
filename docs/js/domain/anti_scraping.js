/**
 * Dominio Puro: Validaciones Geográficas, Regla de Fricción Inteligente (500 ha) y Escudo Anti-Scraping.
 */

export function getTopRightCorner(geom) {
  let ring = [];
  if (geom.type === "Polygon") {
    ring = geom.coordinates[0] || [];
  } else if (geom.type === "MultiPolygon") {
    ring = (geom.coordinates[0] && geom.coordinates[0][0]) || [];
  }
  if (!ring.length) return [-64.35, -33.13];
  return ring.reduce((best, pt) => (pt[0] + pt[1] > best[0] + best[1] ? pt : best), ring[0]);
}

export function validateLotEligibility(polyFeat, deptoFeature, quotas, isPlusActive = false) {
  const turf = window.turf;
  const centroidPt = turf.centroid(polyFeat);
  if (!turf.booleanPointInPolygon(centroidPt, deptoFeature)) {
    return {
      ok: false,
      reason: "outside_region",
      message: "📍 Ese polígono está fuera del Departamento Río Cuarto. Probá dentro del área delimitada en verde."
    };
  }

  const areaHa = turf.area(polyFeat) / 10000.0;
  if (areaHa < quotas.minLotHa) {
    return {
      ok: false,
      reason: "too_small",
      areaHa,
      message: "⚠️ El polígono es demasiado pequeño (< 1 ha). Dibujá un potrero más amplio."
    };
  }
  if (!isPlusActive && areaHa > quotas.maxFreeHa) {
    return {
      ok: false,
      reason: "requires_plus",
      areaHa
    };
  }
  const maxPlus = quotas.plusMaxLotHa || 60000.0;
  if (isPlusActive && areaHa > maxPlus) {
    return {
      ok: false,
      reason: "exceeds_plus_cap",
      areaHa,
      message: `⚠️ El polígono mide ${areaHa.toFixed(0)} ha. Para procesarlo en el navegador mantenelo por debajo de ${maxPlus.toLocaleString("es-AR")} ha.`
    };
  }
  return { ok: true, areaHa };
}

export function evaluateAntiScrapingGuards({
  polyFeat,
  areaHa,
  lastProcessTs,
  dailyCount,
  rectHistory,
  quotas,
  isPlusActive = false
}) {
  if (isPlusActive) {
    return { allowed: true, trackRectangular: false };
  }

  const turf = window.turf;
  const nowSec = Date.now() / 1000;
  const elapsed = nowSec - lastProcessTs;

  if (lastProcessTs > 0 && elapsed < quotas.cooldownSeconds) {
    const waitLeft = Math.ceil(quotas.cooldownSeconds - elapsed);
    return {
      allowed: false,
      requiresPlusCooldown: true,
      message: `🛡️ Espera de ${waitLeft} s entre lotes gratuitos (o simulá Plan Plus para analizar sin espera).`
    };
  }

  if (dailyCount >= quotas.maxDailyFreeLots) {
    return {
      allowed: false,
      message: `🛡️ Alcanzaste el tope gratuito de ${quotas.maxDailyFreeLots} lotes nuevos por día (o activá Plan Plus).`
    };
  }

  const bboxPoly = turf.bboxPolygon(turf.bbox(polyFeat));
  const bboxAreaHa = turf.area(bboxPoly) / 10000.0;
  const rectangularity = areaHa / Math.max(0.1, bboxAreaHa);

  if (rectangularity > 0.97 && areaHa > 450) {
    const adjacentHits = rectHistory.filter((oldFeat) => {
      const d = turf.distance(turf.centroid(oldFeat), turf.centroid(polyFeat), { units: "kilometers" });
      return d < 3.2;
    });
    if (adjacentHits.length >= 2) {
      return {
        allowed: false,
        message: "🛡️ Guardia Anti-Scraping: se detectó patrón de barrido sistemático en grilla rectangular."
      };
    }
    return { allowed: true, trackRectangular: true };
  }

  return { allowed: true, trackRectangular: false };
}
