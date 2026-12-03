/**
 * Servicio de lectura y validación de archivos vectoriales de usuario (KML y GeoJSON).
 * Soporta tanto lotes individuales como múltiples lotes (habilitados con Plan Plus).
 */

function parseKmlPolygons(xmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, "text/xml");
  const placemarks = Array.from(doc.getElementsByTagName("Placemark"));
  const items = [];

  if (placemarks.length > 0) {
    placemarks.forEach((pm, idx) => {
      const poly = pm.getElementsByTagName("Polygon")[0];
      if (!poly) return;
      const coordsNode = poly.getElementsByTagName("coordinates")[0];
      if (!coordsNode) return;
      const ring = extractValidRing(coordsNode.textContent);
      if (!ring) return;
      const nameNode = pm.getElementsByTagName("name")[0];
      items.push({
        name: nameNode?.textContent?.trim() || `Lote KML #${idx + 1}`,
        feature: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }
      });
    });
  } else {
    const polys = Array.from(doc.getElementsByTagName("Polygon"));
    polys.forEach((poly, idx) => {
      const coordsNode = poly.getElementsByTagName("coordinates")[0];
      if (!coordsNode) return;
      const ring = extractValidRing(coordsNode.textContent);
      if (!ring) return;
      items.push({
        name: `Lote KML #${idx + 1}`,
        feature: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }
      });
    });
  }

  if (!items.length) {
    throw new Error("No se encontraron polígonos válidos en el archivo KML.");
  }

  return {
    isMultiLot: items.length > 1,
    items
  };
}

function extractValidRing(rawCoordsText) {
  const ring = rawCoordsText
    .trim()
    .split(/\s+/)
    .map((item) => {
      const parts = item.split(",");
      return [parseFloat(parts[0]), parseFloat(parts[1])];
    })
    .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));

  if (ring.length < 3) return null;
  if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) {
    ring.push([...ring[0]]);
  }
  return ring;
}

export async function parseUploadedLotFile(file) {
  const txt = await file.text();
  const lower = file.name.toLowerCase();
  const baseName = file.name.replace(/\.[^.]+$/, "");

  if (lower.endsWith(".kml")) {
    return parseKmlPolygons(txt);
  }

  const gj = JSON.parse(txt);
  const items = [];

  if (gj.type === "FeatureCollection") {
    (gj.features || []).forEach((feat, idx) => {
      if (feat?.geometry && (feat.geometry.type === "Polygon" || feat.geometry.type === "MultiPolygon")) {
        items.push({
          name: feat.properties?.name || feat.properties?.nombre || `${baseName} #${idx + 1}`,
          feature: feat
        });
      }
    });
  } else if (gj.type === "Feature" && (gj.geometry?.type === "Polygon" || gj.geometry?.type === "MultiPolygon")) {
    items.push({
      name: gj.properties?.name || gj.properties?.nombre || baseName,
      feature: gj
    });
  } else if (gj.type === "Polygon" || gj.type === "MultiPolygon") {
    items.push({
      name: baseName,
      feature: { type: "Feature", properties: {}, geometry: gj }
    });
  }

  if (!items.length) {
    throw new Error("El archivo debe contener al menos un polígono válido.");
  }

  if (items.length === 1 && items[0].name.endsWith(" #1")) {
    items[0].name = baseName;
  }

  return {
    isMultiLot: items.length > 1,
    items
  };
}
